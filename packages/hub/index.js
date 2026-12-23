/**
 * dsh-super-hub — 个人超级 AI 中枢（Host 侧）
 *
 * 只挂载宿主 HTTP 命令接口，不注册客户端 UI，不读写旧看板 board.json。
 * 默认数据源为 hub；旧 board.json 作为迁移备份保留，本插件不写旧文件。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

import { flushDue } from './lib/coalesce.js'
import { openHubDb, readMetaNumber } from './lib/db.js'
import { createHttpHandler, API_PREFIX } from './lib/http.js'
import { ingestRequirement, interpretPendingInstruction, quickPendingCommand, resolvePending, supersedeLatestPending } from './lib/ingress.js'
import { attributeWithModel } from './lib/attribution.js'
import { deliverRequirement } from './lib/delivery.js'
import { consumeOutgoing } from './lib/echo-guard.js'
import { getSource } from './lib/sources.js'
import { isSessionArchived } from './lib/archived-sessions.js'
import { aliasKey } from './lib/workspace-aliases.js'
import { launchTask } from './lib/launcher.js'
import { emitTaskEvent } from './lib/task-events.js'
import * as ledger from './lib/ledger.js'
import { ExecutionMonitor } from './lib/execution-leases.js'
import { WorkspaceManager } from './lib/workspaces.js'
import { ExperienceManager } from './lib/experience.js'
import { reconcileSessionClaims } from './lib/session-claims.js'
import { createCardInWorkspace } from './lib/cards.js'
import { isInsideDir, resolveWorkspaceCreateAllowlist } from '../../lib/config.js'

const NS = 'dsh-super-hub'
/* 外部渠道攒批的兜底结算节奏；到期判定仍以 meta 里的冷却时长为准。 */
const COALESCE_TICK_MS = 15000

/* sessionPersistence：工作区维度提炼要读会话对话（会话才是「工作」的第一现场），
 * 没有它就只能退回读项目日志，提炼出来的东西与对话无关。 */
export const inject = ['webServer', 'agents', 'workspaceRegistry', 'sessionPersistence', 'tools', 'credentials', 'sessionController']

/**
 * 挂载中枢 HTTP 命令接口。数据目录：<DSH_HOME>/dsh-super-hub/hub.sqlite。
 * 自动登记工作区的稳定项目身份；不会自动导入 board.json 中的任务。
 *
 * 自检失败只降级本插件，不向 DSH 启动链抛错——旧看板必须照常工作。
 */
export function apply(ctx, rawConfig = {}) {
  const webServer = (typeof ctx.get === 'function' ? ctx.get('webServer') : undefined) || ctx.webServer
  const logger = (ctx && ctx.logger) || console
  if (!webServer || typeof webServer.register !== 'function') {
    logger.warn?.(`[${NS}] webServer 不可用，中枢接口未挂载`)
    return
  }

  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const dbFile = path.join(dshHome, NS, 'hub.sqlite')
  const memoriesRoot = path.join(dshHome, 'memories')
  const source = process.env.DSH_TASKBOARD_SOURCE === 'legacy' ? 'legacy' : 'hub'

  /* 记忆目录镜像目标：Obsidian 库下的中文名链接目录。留空则关闭该功能。
   * 相对路径按 DSH_HOME 解析；支持 ~ 前缀。 */
  let memoryLinkVault = null
  {
    const raw = rawConfig && typeof rawConfig === 'object' ? rawConfig.memoryLinkVault : null
    if (typeof raw === 'string' && raw.trim() !== '') {
      let value = raw.trim()
      if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) {
        value = path.join(os.homedir(), value.slice(1))
      }
      memoryLinkVault = path.isAbsolute(value) ? value : path.resolve(dshHome, value)
    }
  }

  let db
  try {
    db = openHubDb(dbFile)
  } catch (error) {
    logger.warn?.(`[${NS}] 任务库初始化失败，中枢接口未挂载：${String((error && error.message) || error)}`)
    return
  }

  let schemaVersion = 0
  try {
    schemaVersion = readMetaNumber(db, 'schema_version', 0)
  } catch {
    schemaVersion = 0
  }

  const registry = typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : ctx.workspaceRegistry
  const agents = typeof ctx.get === 'function' ? ctx.get('agents') : ctx.agents
  const workspaceManager = registry ? new WorkspaceManager({ db, home: dshHome, registry, agents, logger, ctx,
    memoryLinkVault,
    activity: typeof ctx.waterfall === 'function' ? sid => ctx.waterfall('workspace/session-activity',{sessionId:sid},() => Promise.resolve([])) : null }) : null
  if (workspaceManager) workspaceManager.sync().catch(error => logger.warn?.(`[${NS}] 工作区初始化：${error.message}`))
  const experienceManager = workspaceManager ? new ExperienceManager({db,home:dshHome,ctx,logger}) : null
  const executionMonitor = new ExecutionMonitor({ db, ctx })
  /* 供其它 Host 插件直接投递入站消息（微信转发用）：不经过 HTTP 鉴权，
   * 但忽略表由脑图来源页通过 HTTP 写入同一张 meta，所以行为一致。 */
  function readIgnoredSources() {
    try {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'ingress_ignored_sources'").get()
      const list = row ? JSON.parse(row.value) : []
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }
  if (typeof ctx.provide === 'function') {
    ctx.provide('superHubIngest', Object.freeze({
      contractVersion: 1,
      async ingest(input = {}) {
        const sourceKey = String(input.source || input.channel || 'wechat')
        const ignoredKey = sourceKey + ':' + String(input.username || '')
        /* 微信回 yes / no 优先于忽略表：否则被标「不作为来源」的会话就确认不了。 */
        const quick = quickPendingCommand(db, {
          source: sourceKey,
          sender: input.sender || '',
          text: input.text,
          now: Date.now()
        })
        if (quick) {
          try { notifyIngressResult(quick, { source: sourceKey, channel: sourceKey, sender: input.sender || '', text: input.text }) } catch { /* 忽略 */ }
          return { ok: true, ...quick }
        }
        if (isAcknowledgement(input.text)) return { ok: true, ignored: 'ack' }
        if (readIgnoredSources().indexOf(ignoredKey) >= 0) return { ok: true, skipped: 'ignored' }
        let attribution = null
        let attributionRoute = null
        if (String(input.text || '').trim() && !input.projectId) {
          try {
            const recent = db.prepare("SELECT text FROM ingress_pending WHERE source = ? AND sender = ? ORDER BY created_at DESC LIMIT 6")
              .all(sourceKey, input.sender || '').reverse().map((row) => row.text)
            const judged = await attributeWithModel(db, ctx, input.text, {
              source: sourceKey,
              sender: input.sender || '',
              username: input.username || '',
              recentMessages: recent,
              memoriesRoot
            })
            if (judged.ok) attribution = judged.attribution
            /* 记下这次判定实际用的线路，来源页才能看出「我改的模型生效了没」。 */
            if (judged.route) attributionRoute = judged.route
          } catch { /* 模型不可用时保留规则归口 */ }
        }
        /* 追问：模型判定 action=ask 时只投到卡片会话，不新增需求版本。
         * 外部渠道（微信/企微/手机）的 create_mode=confirm 必须守住：未经人确认
         * 一律不直投，否则一句「修改完了吗」就会静默钻进某个会话并执行，
         * 且不留任何 ingress 记录（2026-11-23 实测踩到）。
         * 只有 auto 渠道（本机看板）才允许模型判定直接投递。 */
        const askChannel = getSource(db, sourceKey)
        const askNeedsConfirm = !askChannel || askChannel.createMode !== 'auto'
        if (attribution && attribution.action === 'ask' && attribution.targetTaskId && !askNeedsConfirm) {
          const row = db.prepare('SELECT task_id, title, requirement_version FROM tasks WHERE task_id = ?').get(attribution.targetTaskId)
          if (row) {
            const delivered = await deliverRequirement(db, ctx, {
              taskId: row.task_id,
              text: input.text,
              requirementVersion: row.requirement_version,
              now: Date.now()
            }).catch((error) => ({ delivered: false, reason: String((error && error.message) || error) }))
            return { ok: true, task: { id: row.task_id, title: row.title }, delivered, decision: { action: 'ask' } }
          }
        }
        const result = ingestRequirement(db, {
          text: input.text,
          source: sourceKey,
          channel: sourceKey,
          sender: input.sender || '',
          attachments: Array.isArray(input.attachments) ? input.attachments : undefined,
          sourceRef: input.sourceRef || input.externalId,
          actor: 'wechat',
          attribution,
          attributionRoute,
          now: Date.now()
        })
        try {
          notifyIngressResult(result, { source: sourceKey, channel: sourceKey, sender: input.sender || '', text: input.text })
        } catch { /* 通知失败不影响投递 */ }
        return { ok: true, ...result }
      },
      ignoredSources: readIgnoredSources,
      /* 会话 cwd → 工作区已绑定的微信来源（脑图来源页同步到 meta 的映射）。 */
      sourcesForPath(cwd) {
        return sourcesForCwd(cwd)
      }
    }))
  }

  /* 工作区路径 → 最近的工作区节点（最长前缀匹配）。 */
  function workspaceForCwd(cwd) {
    if (!workspaceManager) return null
    const key = String(cwd || '').split(String.fromCharCode(92)).join('/').toLowerCase().replace(/\/+$/, '')
    if (!key) return null
    let best = null
    for (const row of workspaceManager.rows()) {
      const path = String(row.path || '').split(String.fromCharCode(92)).join('/').toLowerCase().replace(/\/+$/, '')
      if (!path) continue
      if (key === path || key.indexOf(path + '/') === 0) {
        if (!best || path.length > String(best.path || '').length) best = row
      }
    }
    return best
  }

  /* 工具参数里的工作区：目录路径（最长前缀）或工作区显示名。 */
  function workspaceForArg(value) {
    if (!workspaceManager) return null
    const wanted = String(value || '').trim()
    if (!wanted) return null
    const hit = workspaceForCwd(wanted)
    if (hit) return hit
    return workspaceManager.rows().find((row) => String(row.title || '') === wanted) || null
  }

  function readWorkspaceSources() {
    try {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'workspace_sources'").get()
      const value = row ? JSON.parse(row.value) : {}
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    } catch {
      return {}
    }
  }

  function sourcesForCwd(cwd) {
    const node = workspaceForCwd(cwd)
    if (!node) return []
    const map = readWorkspaceSources()
    const list = map[node.workspace_id]
    return Array.isArray(list) ? list : []
  }

  async function createWorkspaceAtPath(args = {}) {
    const raw = String((args && args.path) || '').trim()
    if (!raw || !path.isAbsolute(raw)) return { ok: false, error: '需要绝对路径' }
    const allowlist = resolveWorkspaceCreateAllowlist(dshHome)
    const normalize = (value) => path.resolve(value).split(String.fromCharCode(92)).join('/').toLowerCase()
    const target = normalize(raw)
    const inside = allowlist.roots.some((root) => isInsideDir(root, raw))
    if (!inside) {
      return {
        ok: false,
        error: allowlist.source === 'config'
          ? `只允许在中枢根工作目录（${allowlist.rootDir}）下创建工作区`
          : `尚未设置中枢根工作目录，当前只允许在用户主目录（${allowlist.roots[0]}）下创建工作区`,
      }
    }
    try {
      if (!fs.existsSync(raw)) {
        if (args && args.createIfMissing === true) fs.mkdirSync(raw, { recursive: true })
        else return { ok: false, error: '目录不存在；需要创建时传 createIfMissing=true' }
      }
      if (!fs.statSync(raw).isDirectory()) return { ok: false, error: '目标不是文件夹' }
      /* 同一路径已经登记过就直接返回，避免重复身份。 */
      const existing = workspaceManager.rows().find((row) => normalize(row.path || '') === target)
      if (existing) {
        return {
          ok: true,
          workspaceId: existing.workspace_id,
          projectId: existing.project_id || '',
          title: existing.title,
          path: existing.path,
          existing: true
        }
      }
      if (!registry || typeof registry.create !== 'function') return { ok: false, error: '宿主工作区服务不可用' }
      const title = String((args && args.title) || '').trim() || path.basename(raw)
      const native = await registry.create(raw, title)
      await workspaceManager.sync()
      const node = workspaceManager.rows().find((row) =>
        row.native_id === native.id || (Array.isArray(JSON.parse(row.native_ids || '[]')) && JSON.parse(row.native_ids || '[]').includes(native.id))
      )
      if (!node) return { ok: false, error: '工作区已创建但中枢未登记成功，请重试' }
      const parentId = String((args && args.parentWorkspaceId) || '').trim()
      if (parentId && workspaceManager.row(parentId)) {
        try { await workspaceManager.setParent(node.workspace_id, parentId, node.revision, { moveOnDisk: false }) } catch { /* 父级失败不影响创建 */ }
      }
      return {
        ok: true,
        workspaceId: node.workspace_id,
        projectId: node.project_id || '',
        title: node.title || title,
        path: node.path || raw
      }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  }

  if (ctx.tools && typeof ctx.tools.register === 'function') {
    const okOutput = (props) => ({
      schema: { type: 'object', additionalProperties: true, properties: Object.assign({ ok: { type: 'boolean' }, error: { type: 'string' } }, props) },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? {}, null, 2) }]
    })
    ctx.effect(() => ctx.tools.register({
      name: 'hub_recent_tasks',
      description: '读取当前工作区近期的任务卡（标题、状态、更新时间、最新需求版本）。用于了解这个工作区正在做什么、做到哪一步。',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', description: '返回条数，默认 10，最多 30' }
        }
      },
      output: okOutput({
        workspace: { type: 'string' },
        tasks: { type: 'array', items: { type: 'object', additionalProperties: true } }
      }),
      async execute(args, exec) {
        const cwd = exec && exec.agent && exec.agent.session && exec.agent.session.header ? exec.agent.session.header.cwd : ''
        const node = workspaceForCwd(cwd)
        if (!node) return { ok: false, error: '当前会话不属于任何已登记工作区' }
        const limit = Math.max(1, Math.min(30, Number(args && args.limit) || 10))
        const rows = db.prepare('SELECT task_id, title, state, requirement_version, updated_at, last_error FROM tasks WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT ?').all(node.workspace_id, limit)
        return {
          ok: true,
          workspace: node.title || node.path,
          tasks: rows.map((row) => ({
            id: row.task_id,
            title: row.title,
            state: row.state,
            requirementVersion: row.requirement_version,
            updatedAt: new Date(row.updated_at).toISOString(),
            lastError: row.last_error || ''
          }))
        }
      }
    }), 'dsh-super-hub: hub_recent_tasks')

    ctx.effect(() => ctx.tools.register({
      name: 'hub_recent_requirements',
      description: '读取当前工作区或指定任务的需求原文（含历次追加）。用于确认任务要求、对齐目标。',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: '任务 id（hub_recent_tasks 返回）；为空则读取最近任务的最新需求' },
          limit: { type: 'integer', description: '任务数或需求条数，默认 5，最多 20' }
        }
      },
      output: okOutput({
        workspace: { type: 'string' },
        requirements: { type: 'array', items: { type: 'object', additionalProperties: true } }
      }),
      async execute(args, exec) {
        const cwd = exec && exec.agent && exec.agent.session && exec.agent.session.header ? exec.agent.session.header.cwd : ''
        const node = workspaceForCwd(cwd)
        if (!node) return { ok: false, error: '当前会话不属于任何已登记工作区' }
        const limit = Math.max(1, Math.min(20, Number(args && args.limit) || 5))
        const taskId = String((args && args.taskId) || '')
        const rows = []
        if (taskId) {
          const task = db.prepare('SELECT task_id, title FROM tasks WHERE task_id = ? AND workspace_id = ?').get(taskId, node.workspace_id)
          if (!task) return { ok: false, error: '任务不存在或不属于当前工作区' }
          for (const req of db.prepare('SELECT version, text, created_at FROM requirements WHERE task_id = ? ORDER BY version DESC LIMIT ?').all(taskId, limit)) {
            rows.push({ taskId: task.task_id, title: task.title, version: req.version, text: req.text, at: new Date(req.created_at).toISOString() })
          }
        } else {
          const tasks = db.prepare('SELECT task_id, title, requirement_version FROM tasks WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT ?').all(node.workspace_id, limit)
          for (const task of tasks) {
            const req = db.prepare('SELECT version, text, created_at FROM requirements WHERE task_id = ? ORDER BY version DESC LIMIT 1').get(task.task_id)
            if (req) rows.push({ taskId: task.task_id, title: task.title, version: req.version, text: req.text, at: new Date(req.created_at).toISOString() })
          }
        }
        return { ok: true, workspace: node.title || node.path, requirements: rows }
      }
    }), 'dsh-super-hub: hub_recent_requirements')

    ctx.effect(() => ctx.tools.register({
      name: 'hub_create_workspace',
      description: '出现新项目时创建一个新的 DSH 工作区并登记到中枢（可在对话里直接建，不需要用户手点）。仅在确认是长期项目或用户明确要求时使用；临时脚本目录不要建成工作区。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '项目目录的绝对路径；目录不存在时配合 createIfMissing 新建' },
          title: { type: 'string', description: '工作区显示名；缺省用目录名' },
          parentWorkspaceId: { type: 'string', description: '可选：挂到哪个母工作区下' },
          createIfMissing: { type: 'boolean', description: '目录不存在时是否创建，默认 false' }
        },
        required: ['path']
      },
      output: {
        schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' }, error: { type: 'string' }, workspaceId: { type: 'string' }, title: { type: 'string' }, path: { type: 'string' } } },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? {}, null, 2) }]
      },
      async execute(args) {
        return createWorkspaceAtPath(args)
      }
    }), 'dsh-super-hub: hub_create_workspace')

    ctx.effect(() => ctx.tools.register({
      name: 'hub_create_task',
      description: '在当前会话所属的工作区（或用 workspace 指定工作区）新建一张中枢任务卡。默认落待办（state=todo），看板上能看到；传 enqueue=true 直接入队等待执行。适合把一段需求/分析计划落成可执行的卡；建卡本身不会立刻启动会话。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '卡片标题（必填，一句话说明要做什么）' },
          requirement: { type: 'string', description: '完整需求/背景，卡执行时用的就是它；不传时用标题' },
          note: { type: 'string', description: '补充说明（可选）' },
          workspace: { type: 'string', description: '可选：工作区目录路径或显示名；缺省取当前会话所在工作区' },
          enqueue: { type: 'boolean', description: 'true=建好直接入队等待执行；默认 false，只落待办' },
          priority: { type: 'integer', description: '优先级（可选，越大越优先）' }
        },
        required: ['title']
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          properties: {
            ok: { type: 'boolean' },
            error: { type: 'string' },
            taskId: { type: 'string' },
            title: { type: 'string' },
            state: { type: 'string' },
            workspace: { type: 'string' },
            requirementVersion: { type: 'number' }
          }
        },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value ?? {}, null, 2) }]
      },
      async execute(args, exec) {
        const header = exec && exec.agent && exec.agent.session && exec.agent.session.header ? exec.agent.session.header : {}
        const cwd = header.cwd || ''
        // 会话可能只带了 cwd（老写法），也可能只挂在某个工作区上（面板显式选工作区时）。
        // 两种情况都要能定位到工作区，否则「在对应工作区建卡」就成了空话。
        const headerWorkspaceId = header.workspaceId || header.workspace || ''
        let node = null
        if (args && String(args.workspace || '').trim()) {
          node = workspaceForArg(args.workspace)
          if (!node) return { ok: false, error: '找不到工作区：' + String(args.workspace) }
        } else {
          node = workspaceForCwd(cwd)
          // 只挂了工作区、没有 cwd（或 cwd 已经不在任何工作区里）：按会话头上的工作区兜底
          if (!node && headerWorkspaceId && workspaceManager) {
            node = workspaceManager.rows().find((row) => row.workspace_id === headerWorkspaceId) || null
          }
          if (!node) return { ok: false, error: '当前会话不属于任何已登记工作区；可以传 workspace（目录路径或工作区名）指定' }
        }
        const created = await createCardInWorkspace(db, {
          workspaceId: node.workspace_id,
          title: args && args.title,
          requirement: args && args.requirement,
          note: args && args.note,
          priority: args && args.priority,
          enqueue: Boolean(args && args.enqueue === true),
          source: 'direct',
          actor: 'agent',
          sync: workspaceManager ? () => workspaceManager.sync() : undefined
        })
        if (!created.ok) return created
        return { ...created, workspace: node.title || node.path || created.workspace }
      }
    }), 'dsh-super-hub: hub_create_task')

  }

  /* 新会话的默认权限（2026-11-25 改为数据驱动）：看板建会话时会发
   * /permission，手建对话可能走别的入口，所以 Host 侧每 10 秒再兜一层。
   * 取值顺序 = workspace_nodes.default_permission（空则沿 parent_id 继承）
   *           → 旧的硬编码 full access 规则（老库没迁移过时的兜底）。
   * ⚠️ 旧路径常量里混过一个反斜杠，而比较对象已全转正斜杠，所以它从来没命中。 */
  const LEGACY_FULL_ACCESS_ROOTS = []
  const LEGACY_FULL_ACCESS_TITLES = []
  function normalizedPath(value) {
    return String(value || '').split(String.fromCharCode(92)).join('/').toLowerCase().replace(/\/+$/, '')
  }
  function legacyFullAccess(cwd) {
    const key = normalizedPath(cwd)
    if (!key) return false
    for (const root of LEGACY_FULL_ACCESS_ROOTS) {
      if (key === root || key.indexOf(root + '/') === 0) return true
    }
    return false
  }
  /* cwd → 最具体的工作区节点（最长路径前缀）。 */
  function workspaceNodeForCwd(rows, cwd) {
    const key = normalizedPath(cwd)
    if (!key) return null
    let best = null
    let bestLength = -1
    for (const row of rows) {
      const p = normalizedPath(row.path)
      if (!p) continue
      if ((key === p || key.indexOf(p + '/') === 0) && p.length > bestLength) { best = row; bestLength = p.length }
    }
    return best
  }
  function effectivePermissionOf(rows, node) {
    let cursor = node
    let guard = 0
    while (cursor && guard++ < 32) {
      const value = String(cursor.default_permission || '').trim()
      if (value) return value
      const parentId = cursor.parent_id || ''
      cursor = parentId ? rows.find((row) => row.workspace_id === parentId) || null : null
    }
    return ''
  }
  function fullAccessSweep() {
    let presets = null
    let sessions = null
    try { presets = ctx.get('permissionPresets') } catch { presets = null }
    try { sessions = ctx.get('sessions') } catch { sessions = null }
    if (!presets || !sessions || typeof presets.set !== 'function' || typeof sessions.list !== 'function') return
    let list = []
    try { list = sessions.list() } catch { return }
    let rows = []
    try {
      rows = db.prepare('SELECT workspace_id, parent_id, path, title, default_permission FROM workspace_nodes').all()
    } catch { rows = [] }
    for (const session of list) {
      const header = session && (session.header || session)
      const cwd = header && header.cwd
      if (!cwd) continue
      const node = workspaceNodeForCwd(rows, cwd)
      let want = node ? effectivePermissionOf(rows, node) : ''
      if (!want && (legacyFullAccess(cwd) ||
          (node && LEGACY_FULL_ACCESS_TITLES.includes(String(node.title || ''))))) {
        want = 'danger-full-access'
      }
      if (!want) continue
      let current = ''
      try { current = typeof presets.current === 'function' ? String(presets.current(session) || '') : '' } catch { current = '' }
      if (current === want) continue
      try { presets.set(session, want) } catch { /* 会话可能已归档或 ACP 不支持 */ }
    }
  }
  /* ── 外部任务结束后推送建议回复 ────────────────────────────────
   * 只读会话，不改任务状态。每 20 秒看一次微信/企微来源的卡片会话，
   * 抓到「建议回复」段且连续两次一致（回合稳定）后推给用户。 */
  const suggestSeen = new Map()
  function readSuggestState() {
    try {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'suggest_notified'").get()
      return row ? JSON.parse(row.value) : {}
    } catch { return {} }
  }
  function writeSuggestState(state) {
    try {
      db.prepare("INSERT INTO meta(key, value) VALUES('suggest_notified', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(state))
    } catch { /* 通知去重失败不影响推送 */ }
  }
  function eventText(event) {
    const data = event && (event.data || event)
    const content = data && (data.content ?? data.text ?? (data.message && data.message.content))
    if (typeof content === 'string') return content
    if (Array.isArray(content)) return content.map((item) => typeof item === 'string' ? item : (item && item.text) || '').join('')
    return ''
  }
  async function readLastAssistant(sessionId) {
    let persistence = null
    try { persistence = ctx.get('sessionPersistence') } catch { persistence = null }
    if (!persistence || typeof persistence.open !== 'function') return ''
    let handle = null
    try {
      handle = await persistence.open(sessionId, 'read')
      const slice = await handle.read(0, Number.MAX_SAFE_INTEGER)
      const events = Array.isArray(slice && slice.events) ? slice.events : []
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const type = String((events[i] && events[i].type) || '')
        if (type !== 'assistant/message') continue
        const text = eventText(events[i]).trim()
        if (text) return text
      }
      return ''
    } catch {
      return ''
    } finally {
      if (handle && typeof handle.close === 'function') {
        try { await handle.close() } catch { /* ignore */ }
      }
    }
  }
  function extractSuggestion(text) {
    const index = text.search(/【?\s*建议回复\s*】?[：:]?/)
    if (index < 0) return ''
    const tail = text.slice(index).replace(/^【?\s*建议回复\s*】?[：:]?/, '').trim()
    const next = tail.search(/【[^】]+】/)
    return (next > 0 ? tail.slice(0, next) : tail).trim().slice(0, 1200)
  }
  let suggestBusy = false
  async function checkSuggestion(row) {
    if (!row || !row.assignment_session_id) return
    const text = await readLastAssistant(row.assignment_session_id)
    const draft = extractSuggestion(text)
    if (!draft) return
    const notified = readSuggestState()
    if (notified[row.task_id] === draft) return
    notified[row.task_id] = draft
    writeSuggestState(notified)
    sendImNotification('【建议回复草稿】' + String.fromCharCode(10) + draft)
  }
  async function suggestSweep() {
    if (suggestBusy) return
    suggestBusy = true
    try {
      const rows = db.prepare("SELECT task_id,title,assignment_session_id FROM tasks WHERE channel IN ('wechat','wecom') AND assignment_session_id <> '' AND state IN ('running','idle')").all()
      for (const row of rows) await checkSuggestion(row)
    } finally {
      suggestBusy = false
    }
  }

  /* 事件驱动：会话回合结束/助手消息落库后，等 2.5 秒去读最后一条回复。
   * 不依赖页面，也不改任务状态；轮询只留作 120 秒兜底。 */
  const suggestPending = new Map()
  function sessionIdOfEvent(args) {
    for (const item of args) {
      if (!item || typeof item !== 'object') continue
      const direct = item.sessionId || (item.session && item.session.id) || (item.session && item.session.sessionId)
      if (direct) return String(direct)
      const nested = item.event || item.data
      if (nested && typeof nested === 'object') {
        const id = nested.sessionId || (nested.session && nested.session.id)
        if (id) return String(id)
      }
      if (typeof item.id === 'string' && item.id.indexOf('session-') === 0) return item.id
    }
    return ''
  }
  function eventTypeOf(args) {
    for (const item of args) {
      if (!item || typeof item !== 'object') continue
      const type = item.type || (item.event && item.event.type)
      if (typeof type === 'string' && type) return type
    }
    return ''
  }
  /* ── 机器人私聊 → 中枢入站 ────────────────────────────────────
   * dsh-im 的会话落在 ~/.dsh/im，这里监听用户消息并转发成中枢需求。
   * 只做单向（进中枢）；机器人自己的回复不参与。 */
  function bridgeLog(line) {
    try { fs.appendFileSync(path.join(dshHome, NS, 'im-bridge.log'), new Date().toISOString() + ' ' + line + String.fromCharCode(10)) } catch { /* ignore */ }
  }
  function bridgeSeen() {
    try {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'im_bridge_seen'").get()
      const list = row ? JSON.parse(row.value) : []
      return Array.isArray(list) ? list : []
    } catch { return [] }
  }
  function bridgeMark(key) {
    try {
      const list = bridgeSeen()
      list.push(key)
      const trimmed = list.slice(-300)
      db.prepare("INSERT INTO meta(key, value) VALUES('im_bridge_seen', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(trimmed))
    } catch { /* ignore */ }
  }
  function sessionCwdOf(sessionId) {
    try {
      const sessions = ctx.get('sessions')
      const session = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : null
      return String((session && session.header && session.header.cwd) || '')
    } catch { return '' }
  }
  /* 用户在某个会话里直接打的一句话 → 记成那张卡的一版需求。
   * 只处理「有绑定卡」的会话；done 的卡不记（已归档，追加会被拒）。
   * appendRequirement 自带状态校验与版本号递增，失败一律吞掉。 */
  function recordTypedRequirement(sessionId, text) {
    const body = String(text || '').trim()
    if (!body || body.charAt(0) === '/') return
    let row = null
    /* 只记「正在运行」的那张卡。
     * 一个会话可能挂多张卡（实测有会话挂 4 张，其中常有排着队的定时追问卡）。
     * 以前这里是 ORDER BY updated_at DESC LIMIT 1 —— 刚设过时间的定时卡
     * 恰好最“新”，于是用户立刻发的一句追问就把定时追问的内容顶掉了
     * （2026-12-01 用户实测：定时追问的内容被立即追问改掉）。
     * 排队的/定时的卡不该被随手打的字改写；要给它们改内容走卡片编辑。
     * 也只有 running 时，「用户补一句话」才真的是在补充当前任务。 */
    try {
      row = db.prepare("SELECT task_id, state FROM tasks WHERE assignment_session_id = ? AND state = 'running' ORDER BY updated_at DESC LIMIT 1").get(sessionId)
    } catch { return }
    if (!row) return
    /* 认出「这是中枢自己投出去的 prompt 被回放」，别再记一版。
     * 中枢派发时会往需求前后拼运行上下文（skill 建议、微信来源、回复草稿说明），
     * 宿主把它回放成 user/message 后，如果被当成用户新说的话记下来，
     * 需求正文就被改坏了：2026-12-01 实测 19f6ef40 的 v1 是完整 9 行，
     * 回放记出的 v2 只剩第一行 + 系统提示，而启动送的正是最新一版，
     * 于是对话框收到的内容跟用户确认的不一样。
     * 两道判据：①出现中枢自己拼的固定标记；②开头与该卡当前最新需求重合。 */
    const SELF_PROMPT_MARKS = [
      '相关时优先参考 skill',
      '本工作区绑定的微信来源',
      '信息来源：',
      '已定位文件：',
      '未自动定位的文件：',
      '这条需求来自微信。请在结果末尾附上',
      '这条需求来自企业微信。请在结果末尾附上'
    ]
    if (SELF_PROMPT_MARKS.some((mark) => body.indexOf(mark) >= 0)) {
      bridgeLog('typed-skip-self-prompt session=' + String(sessionId).slice(0, 18))
      return
    }
    try {
      const latest = db.prepare('SELECT text FROM requirements WHERE task_id = ? ORDER BY version DESC LIMIT 1').get(row.task_id)
      const latestText = String((latest && latest.text) || '').trim()
      if (latestText.length >= 12) {
        const probe = latestText.replace(/\s+/g, ' ').trim().slice(0, 40)
        if (probe && body.replace(/\s+/g, ' ').indexOf(probe) >= 0) {
          bridgeLog('typed-skip-echo-of-latest session=' + String(sessionId).slice(0, 18))
          return
        }
      }
    } catch { /* 查不到就按新需求记 */ }
    /* 去重：看板追问框是「append 记账 + 自己直投会话」两步走，会话那边会回放
     * 一条 user/message。如果那条又被记一版，同一句话就会变成两版
     * （2026-11-30 实测：385cac91 的 v2/v3 就是同一句话，相隔 1 秒）。
     * 判据用数据库而不是内存里的 echo-guard：追问框的直投不经过
     * deliverRequirement，markOutgoing 根本不会被调用，内存表靠不住。
     * 这里查「本卡最近 90 秒内有没有同文本的 append」，有就说明刚记过。 */
    try {
      const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim()
      const recent = db.prepare(
        `SELECT version, text FROM requirements WHERE task_id = ? AND created_at >= ? ORDER BY version DESC`
      ).all(row.task_id, Date.now() - 90000)
      if (recent.some((r) => norm(r.text) === norm(body))) {
        bridgeLog('typed-skip-duplicate session=' + String(sessionId).slice(0, 18))
        return
      }
    } catch { /* 查不到就按新需求记 */ }
    try {
      ledger.appendRequirement(db, {
        taskId: row.task_id,
        text: body.slice(0, 8000),
        actor: 'user',
        sourceRef: 'typed:' + sessionId,
        now: Date.now()
      })
    } catch (error) {
      bridgeLog('typed-append-failed ' + String((error && (error.code || error.message)) || error))
    }
  }

  async function bridgeUserMessage(sessionId, text) {
    const trimmed = String(text || '').trim()
    if (!trimmed || trimmed.charAt(0) === '/') return
    const cwd = sessionCwdOf(sessionId)
    const roots = [path.join(dshHome, 'im'), path.join(dshHome, 'hub-gateway')]
    const key = String(cwd).split(String.fromCharCode(92)).join('/').toLowerCase()
    const inside = roots.some((item) => {
      const root = item.split(String.fromCharCode(92)).join('/').toLowerCase()
      return key === root || key.indexOf(root + '/') === 0
    })
    if (!cwd || !inside) return
    const dedupe = String(sessionId) + ':' + Math.floor(Date.now() / 2000) + ':' + trimmed.slice(0, 60)
    if (bridgeSeen().indexOf(dedupe) >= 0) return
    bridgeMark(dedupe)
    bridgeLog('forward session=' + sessionId + ' chars=' + trimmed.length)
    /* 机器人里回的 yes/no：确认最近一条 wechat 待确认，不再建新需求。 */
    const quick = quickPendingCommand(db, { source: 'wechat', sender: '', text: trimmed, sourceRef: 'bridge:' + sessionId + ':' + trimmed.slice(0, 20), now: Date.now() })
    if (quick && quick.command === 'duplicate') {
      bridgeLog('command=duplicate')
      return
    }
    if (quick) {
      writeActivePrompt(0)
      try { notifyIngressResult(quick, { source: 'wechat', channel: 'wechat', sender: '微信机器人', text: trimmed }) } catch { /* ignore */ }
      bridgeLog('command=' + quick.command)
      return
    }
    if (await applyPendingInstruction(interpretPendingInstruction(db, { source: 'wechat', sender: '', text: trimmed, now: Date.now() }), trimmed)) {
      bridgeLog('pending-instruction')
      return
    }
    let attribution = null
    let attributionRoute = null
    try {
      const judged = await attributeWithModel(db, ctx, trimmed, { memoriesRoot })
      if (judged.ok) attribution = judged.attribution
      if (judged.route) attributionRoute = judged.route
    } catch { /* 模型不可用时按规则归口 */ }
    const result = ingestRequirement(db, {
      text: trimmed,
      source: 'wechat',
      channel: 'wechat',
      sender: '微信机器人',
      sourceRef: 'im:' + sessionId + ':' + Date.now(),
      actor: 'wechat',
      attribution,
      attributionRoute,
      now: Date.now()
    })
    bridgeLog('ingested pending=' + (result.pending ? result.pending.id : '-'))
  }

  if (typeof ctx.on === 'function') {
    ctx.on('session/event', (...args) => {
      const bridgeType = eventTypeOf(args)
      if (bridgeType.indexOf('user/message') >= 0) {
        const bridgeSession = sessionIdOfEvent(args)
        let bridgeText = ''
        let bridgeSource = ''
        for (const item of args) {
          if (!item || typeof item !== 'object') continue
          const event = item.event || item
          const data = (event && event.data) || event || {}
          if (data && data.source && data.source.kind) bridgeSource = String(data.source.kind)
          const candidate = eventText(event)
          if (candidate) { bridgeText = candidate; break }
        }
        /* 只转发真实用户输入；time-context / system-reminder / runtime-context 都跳过。 */
        if (bridgeSource && bridgeSource !== 'user') return
        if (!bridgeSource) return
        if (!bridgeText || bridgeText.trim().charAt(0) === '<') return
        /* 中枢自己投进去的需求会被宿主回放成 user/message：吃掉，别再记一版。
         * 否则每投递一次版本号就 +1，需求和会话两套计数永远对不上。 */
        if (bridgeSession && consumeOutgoing(bridgeSession, bridgeText)) {
          bridgeLog('echo-consumed session=' + bridgeSession)
          return
        }
        /* 绑定了卡的会话里，用户直接打的字也算一版需求：
         * 以前只记「经中枢入口追加的」，于是同一个对话里
         * 「用户发了 49 句、中枢只记了 28 版」，两个计数永远对不上
         * （2026-11-30 实测 MG 卡差 22 条，全是对话窗口里直接说的）。
         * 这里补记一版，让「修改节点数」与「需求版本数」同源。
         * 失败只记日志，绝不影响用户正常发消息。 */
        if (bridgeSession && bridgeText) {
          recordTypedRequirement(bridgeSession, bridgeText)
          bridgeUserMessage(bridgeSession, bridgeText).catch(() => {})
        }
        return
      }
      const type = eventTypeOf(args)
      if (!type || (type.indexOf('assistant/message') < 0 && type.indexOf('turn/end') < 0 && type.indexOf('step/end') < 0)) return
      const sessionId = sessionIdOfEvent(args)
      if (!sessionId) return
      let row = null
      try {
        row = db.prepare("SELECT task_id,title,assignment_session_id FROM tasks WHERE assignment_session_id = ? AND channel IN ('wechat','wecom') LIMIT 1").get(sessionId)
      } catch { row = null }
      if (!row) return
      const taskId = String(row.task_id)
      if (suggestPending.has(taskId)) clearTimeout(suggestPending.get(taskId))
      suggestPending.set(taskId, setTimeout(() => {
        suggestPending.delete(taskId)
        checkSuggestion(row).catch(() => {})
      }, 2500))
      if (typeof suggestPending.get(taskId).unref === 'function') suggestPending.get(taskId).unref()
    })
  }

  /* 把 workspaceId 翻成脑图里的层级名，例如「研发 › 插件开发」。 */
  /* 脑图里的层级名：从根到当前工作区，只拼名称，不带磁盘路径。 */
  function workspaceChain(workspaceId) {
    const names = []
    let current = String(workspaceId || '')
    const seen = new Set()
    while (current && !seen.has(current) && names.length < 5) {
      seen.add(current)
      let node = null
      try { node = db.prepare('SELECT title, path, parent_id FROM workspace_nodes WHERE workspace_id = ?').get(current) } catch { node = null }
      if (!node) break
      /* 脑图的「星球名称」存在 workspace_aliases，按路径取；没有才用宿主标题。 */
      let name = String(node.title || '未命名')
      try {
        const alias = db.prepare('SELECT alias FROM workspace_aliases WHERE path_key = ?').get(aliasKey(node.path))
        if (alias && alias.alias) name = String(alias.alias)
      } catch { /* 保持原标题 */ }
      names.unshift(name)
      current = String(node.parent_id || '')
    }
    return names.join(' › ')
  }
  function plainTitle(value) {
    return String(value || '').replace(/^(追加到|串联后续|并联任务)[:：]\s*/, '')
  }
  /* 纯应答不建卡：可以的/好的/收到/谢谢 这类没有新交付物。
   * 只拦「毫无信息量的短应答」；问候语（你好/在吗）不在此列——
   * 模型侧的 ignore 规则本来就要处理闲聊，这里再拦一层会和模型判断打架。 */
  function isAcknowledgement(text) {
    const value = String(text || '').trim()
    if (!value || value.length > 12) return false
    return /^(可以(的|啊)?|好的?|行|嗯+|哦+|收到|了解|明白|谢谢|辛苦了|没问题|ok|okay)[。.!！?？,，~～\s]*$/i.test(value)
  }



  /* 待确认通知兜底：不管 pending 是 HTTP、转发服务还是攒批结算创建的，
   * 只要表里出现新的外部来源条目就推送；用 meta 记水位，重启不重复。 */
  function readPendingWatermark() {
    try {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'notify_pending_last'").get()
      return row ? Number(row.value) || 0 : 0
    } catch { return 0 }
  }
  function writePendingWatermark(id) {
    try {
      db.prepare("INSERT INTO meta(key, value) VALUES('notify_pending_last', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(id))
    } catch { /* ignore */ }
  }
  function readActivePrompt() {
    try {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'notify_active_pending'").get()
      return row ? Number(row.value) || 0 : 0
    } catch { return 0 }
  }
  function writeActivePrompt(id) {
    try {
      db.prepare("INSERT INTO meta(key, value) VALUES('notify_active_pending', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(id || 0))
    } catch { /* ignore */ }
  }
  function pendingMessage(row) {
    const text = String(row.text || '').replace(/\s+/g, ' ').slice(0, 160)
    const sender = String(row.sender || row.source || '外部')
    let options = []
    try { options = JSON.parse(row.candidates || '[]') } catch { options = [] }
    if (Array.isArray(options)) {
      const seen = new Set()
      options = options.filter((item) => {
        if (!item) return false
        if (item.kind === 'task' && item.taskId) {
          const taskRow = db.prepare('SELECT assignment_session_id FROM tasks WHERE task_id = ?').get(item.taskId)
          if (taskRow && isSessionArchived(taskRow.assignment_session_id)) return false
        }
        const key = String(item.taskId || item.workspaceId || item.path || item.title || '')
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
      })
    }
    const head = '【中枢】待确认 ' + row.pending_id + '｜' + text
    const items = []
    if (Array.isArray(options) && options.length) {
      options.slice(0, 6).forEach((item, index) => {
        const rawLabel = plainTitle(item && (item.title || item.projectTitle || item.taskTitle))
        const label = rawLabel.length > 22 ? rawLabel.slice(0, 22) + '…' : rawLabel
        let wsId = item && (item.workspaceId || item.parentWorkspaceId)
        if (item && item.kind === 'task' && item.taskId) {
          try {
            const row2 = db.prepare('SELECT workspace_id FROM tasks WHERE task_id = ?').get(item.taskId)
            if (row2 && row2.workspace_id) wsId = row2.workspace_id
          } catch { /* 保持原值 */ }
        }
        const where = workspaceChain(wsId)
        if (item && item.kind === 'new-workspace') {
          items.push(String(index + 1) + ') 新建工作区「' + label + '」→ ' + (where ? where + ' › ' : '') + label)
        } else if (item && item.kind === 'task') {
          items.push(String(index + 1) + ') 追加「' + label + '」→ ' + (where || '未分组'))
        } else {
          items.push(String(index + 1) + ') 新建卡片 → ' + (where || '未分组'))
        }
      })
      items.push('回编号确认；回 no 驳回；回 已解决 表示你在别处处理过了（不建卡、不留驳回记录）')
    } else {
      items.push('回 yes 确认；回 no 驳回；回 已解决 表示你在别处处理过了（不建卡、不留驳回记录）')
    }
    return [head].concat(items).join(String.fromCharCode(10))
  }

  async function pendingNotifySweep(seedOnly = false) {
    const last = readPendingWatermark()
    const rows = db.prepare("SELECT pending_id,source,sender,text,candidates FROM ingress_pending WHERE status = 'pending' AND source <> 'direct' ORDER BY pending_id ASC LIMIT 50").all()
    if (seedOnly) {
      const max = rows.reduce((n, row) => Math.max(n, Number(row.pending_id)), last)
      writePendingWatermark(max)
      writeActivePrompt(0)
      return
    }
    if (!rows.length) { writeActivePrompt(0); return }

    /* 新到的先报数量；一次只展开一个。 */
    const fresh = rows.filter((row) => Number(row.pending_id) > last)
    if (fresh.length) {
      writePendingWatermark(fresh.reduce((n, row) => Math.max(n, Number(row.pending_id)), last))
      // 跨插件语音播报：新进“落卡确认”的外部需求逐条通知 TTS 插件。
      for (const row of fresh) {
        try {
          emitTaskEvent({
            kind: 'pending-confirm',
            pendingId: Number(row.pending_id),
            text: String(row.text || '').slice(0, 300),
            source: String(row.source || ''),
            at: Date.now()
          })
        } catch { /* 播报失败不影响落卡确认 */ }
      }
    }

    const activeId = readActivePrompt()
    const active = rows.find((row) => Number(row.pending_id) === activeId)
    if (active) {
      if (fresh.some((row) => Number(row.pending_id) !== activeId)) {
        sendImNotification('【中枢】有新增待确认，已排队；先处理编号 ' + activeId + '，处理完会自动发下一条。')
      }
      return
    }

    const next = rows[0]
    writeActivePrompt(next.pending_id)
    sendImNotification(pendingMessage(next))
  }
  pendingNotifySweep(true).catch(() => {})
  const pendingTimer = setInterval(() => { pendingNotifySweep().catch(() => {}) }, 10000)
  if (typeof pendingTimer.unref === 'function') pendingTimer.unref()

  const suggestTimer = setInterval(() => { suggestSweep().catch(() => {}) }, 120000)
  if (typeof suggestTimer.unref === 'function') suggestTimer.unref()

  const fullAccessTimer = setInterval(fullAccessSweep, 10000)
  if (typeof fullAccessTimer.unref === 'function') fullAccessTimer.unref()

  /* ── 定时执行 ──────────────────────────────────────────────────
   * 看板上设的 schedule_at 以前只是排队门槛，没有任何东西在到点时启动它。
   * 这里补一个扫描：到点就启动。
   *  - 只认状态还在 todo/queued 的卡；
   *  - 跳过 end_reason='stopped'（用户手动停过的，不能被定时逻辑反复拉起来）；
   *  - 过期太久（6 小时以上，通常是关机错过）不补跑，只提醒，避免一开机被一堆旧卡围攻；
   *  - 启动前先把 schedule_at 清零，防止下一轮扫描重复触发；
   *  - 每轮最多 3 张，避免同一时刻攒一堆卡一起烧 token。
   * 想整体关掉：meta 写 schedule_auto=0。 */
  const SCHEDULE_TICK_MS = 30000
  const SCHEDULE_MAX_PER_SWEEP = 3
  const SCHEDULE_STALE_MS = 24 * 60 * 60 * 1000
  function scheduleAutoEnabled() {
    try {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'schedule_auto'").get()
      return !row || String(row.value) !== '0'
    } catch { return true }
  }
  /* 定时启动单独记一份本地日志：微信通知发不出去时（token 过期）至少还能查。
   * 2026-11-25 就是这样——到点启动了、失败通知也没发出去，用户什么都看不到。 */
  function scheduleLog(line) {
    try {
      fs.appendFileSync(
        path.join(os.homedir(), '.dsh', 'dsh-super-hub', 'schedule.log'),
        new Date().toISOString() + ' ' + line + '\n'
      )
    } catch { /* 忽略 */ }
  }
  const scheduleInFlight = new Set()
  /* 定时投递后的回头确认。
   *
   * 投递成功 ≠ 那一轮跑起来了。2026-12-08 22:46 实测：一条定时追问投递返回
   * delivered:true，紧接着 turn/start → turn/end(kind=error) 只隔 0.12 秒
   * （skill provider 抛 TypeError），AI 一个字都没干。可 launchedAt 已经写上，
   * 于是卡片在待执行面板里被 ranBefore 排除、在看板上又按 queued 留在「进行中」，
   * 成了一张「看着跑过、实际没跑、也不会再跑」的僵尸卡，用户以为它消失了。
   *
   * 这里在投递后等一小会儿，读会话事件看那一轮是怎么收的尾：
   *   · turn/end 是 error/失败 → 撤回 launchedAt、写 launchError，卡片回待执行可重试
   *   · turn/end 正常 / 还在跑 / 读不到事件 → 什么都不动（读不到就别乱改）
   * 只处理「这一轮」（事件时间不早于 firedAt），不碰历史轮次。 */
  const SCHEDULED_VERIFY_DELAY_MS = 6000
  function verifyScheduledTurn(taskId, sessionId, firedAt) {
    const timer = setTimeout(() => {
      try {
        const handle = agents && typeof agents.get === 'function' ? agents.get(sessionId) : null
        const live = handle && (handle.session || (handle.agent && handle.agent.session))
        if (!live || typeof live.ownEvents !== 'function') return
        const events = [...live.ownEvents()].slice(-300)
        if (!events.length) return
        const since = Number(firedAt) || 0
        const end = events.filter((event) => event && event.type === 'turn/end' && Number(event.time) >= since).at(-1)
        if (!end) return /* 还没收尾：可能真在跑，不动 */
        const reason = (end.data && end.data.reason) || {}
        const kind = String(reason.kind || '').toLowerCase()
        if (kind === 'completed' || kind === 'blocked') return
        const message = String((reason.error && reason.error.message) || reason.message || kind || '这一轮没有正常收尾')
        /* 撤回 launchedAt：卡片回待执行面板，用户可以再点运行。 */
        try {
          ledger.updateTaskMeta(db, { taskId, launchedAt: 0, launchError: message.slice(0, 300), actor: 'hub-auto', now: Date.now() })
        } catch (error) {
          logger.warn?.(`[${NS}] 定时失败回写 launchError 失败: ${String((error && error.message) || error)}`)
        }
        scheduleLog(`turn-error ${taskId} ${message.slice(0, 120)}`)
        sendImNotification('【中枢】定时任务没跑起来：' + message.slice(0, 80)
          + String.fromCharCode(10) + '已放回待执行，可点运行重试')
      } catch (error) {
        logger.warn?.(`[${NS}] 定时回合确认失败: ${String((error && error.message) || error)}`)
      }
    }, SCHEDULED_VERIFY_DELAY_MS)
    if (typeof timer.unref === 'function') timer.unref()
  }
  async function scheduleLaunchSweep() {
    if (!scheduleAutoEnabled()) return
    const now = Date.now()
    let rows = []
    try {
      rows = db.prepare(
        `SELECT task_id, title, schedule_at, deleted_at, card_meta FROM tasks
          WHERE schedule_at > 0 AND schedule_at <= ?
            AND state IN ('todo', 'queued')
            AND COALESCE(end_reason, '') <> 'stopped'
          ORDER BY schedule_at ASC LIMIT ?`
      ).all(now, SCHEDULE_MAX_PER_SWEEP)
      /* 删除判定必须和看板用同一套（isDeletedCard：deleted_at >= launchedAt）：
       * 定时卡 launchedAt=0，删了就永远不启动；
       * 已执行卡删掉之后又被重新跑过（launchedAt 变新），就不算删，能继续按新时间跑。
       * 只在 SQL 里写 deleted_at = 0 会把后一种卡漏掉。 */
      rows = rows.filter((row) => {
        const deletedAt = Number(row.deleted_at) || 0
        if (!(deletedAt > 0)) return true
        let launchedAt = 0
        try { launchedAt = Number(JSON.parse(row.card_meta || '{}').launchedAt) || 0 } catch { launchedAt = 0 }
        return deletedAt < launchedAt
      })
    } catch { return }
    for (const row of rows) {
      if (scheduleInFlight.has(row.task_id)) continue
      scheduleInFlight.add(row.task_id)
      try {
        /* 错过太久的卡不补跑：清掉时间戳，只提醒，别让开机瞬间冲出一堆旧任务。 */
        if (now - Number(row.schedule_at) > SCHEDULE_STALE_MS) {
          db.prepare('UPDATE tasks SET schedule_at = 0, updated_at = ? WHERE task_id = ?').run(Date.now(), row.task_id)
          scheduleLog(`skip-stale ${row.task_id} 晚了 ${((now - Number(row.schedule_at)) / 3600000).toFixed(1)}h ${String(row.title || '').slice(0, 40)}`)
          sendImNotification('【中枢】定时任务已错过一天以上，先不跑了：' + String(row.title || '').slice(0, 40)
            + String.fromCharCode(10) + '要跑的话在看板点启动，或重新设时间')
          continue
        }
        /* 先清时间戳再启动，启动耗时期间下一轮扫描不会重复触发。 */
        const cleared = db.prepare('UPDATE tasks SET schedule_at = 0, updated_at = ? WHERE task_id = ? AND schedule_at = ?')
          .run(Date.now(), row.task_id, row.schedule_at)
        if (!cleared.changes) continue
        scheduleLog(`fire ${row.task_id} ${String(row.title || '').slice(0, 40)}`)
        /* 已绑定会话的卡（定时追问就是这类）不走 launchTask：
         * launchTask 会 claimTask 申请独占的项目锁，同项目只要还有任务在跑就抛
         * PROJECT_BUSY 直接失败——可到点的本来只是「往那个会话说一句话」，
         * 应该像用户说的那样排队等，而不是报错。
         * 走 deliverRequirement 则用 mode='queue' 塞进会话队列，不抢锁、不打断。
         * 没绑会话的卡才是真·新开一轮，仍需 launchTask。 */
        const bound = db.prepare('SELECT assignment_session_id FROM tasks WHERE task_id = ?').get(row.task_id)
        const boundSession = String((bound && bound.assignment_session_id) || '')
        let launched
        if (boundSession) {
          const firedAt = Date.now()
          const delivered = await deliverRequirement(db, ctx, { taskId: row.task_id, now: firedAt })
            .catch((error) => ({ delivered: false, reason: String((error && error.message) || error) }))
          if (delivered && delivered.delivered) {
            /* 必须写 launchedAt：看板判「跑过没」靠的是 card.launchedAt > 0
             * （client.js 的 ranBefore）。定时路径在 Host 进程里跑，
             * 不像前端点「运行」那样会自己 patch 这个字段，
             * 于是投递成功了卡片却仍留在待执行面板里
             * （2026-12-07 实测：f42acbac / cc422814 执行完还在待执行）。 */
            try {
              ledger.updateTaskMeta(db, { taskId: row.task_id, launchedAt: firedAt, actor: 'hub-auto', now: firedAt })
            } catch (error) {
              logger.warn?.(`[${NS}] 定时回写 launchedAt 失败: ${String((error && error.message) || error)}`)
            }
            /* 但「投递成功」只等于消息进了会话队列，不等于那一轮真的跑起来了。
             * 2026-12-08 22:46 实测：deliverRequirement 返回 delivered:true，
             * 紧接着 turn/start → turn/end(kind=error) 只隔 0.12 秒，
             * AI 一个字都没干。卡片却已经写上 launchedAt，于是
             *   · 待执行面板按 ranBefore 把它排除（看不见了）
             *   · 看板 state=queued 又把它留在「进行中」列
             *   · 中枢 endReason/failureKind 全是空
             * 结果是一张「看着跑过、实际没跑、也不会再跑」的僵尸卡。
             * 所以投递完再回头确认一次：那一轮要是秒崩，就把 launchedAt
             * 撤回并记下 launchError，让卡片回到待执行面板里可以重试。 */
            verifyScheduledTurn(row.task_id, delivered.sessionId || boundSession, firedAt)
          }
          launched = delivered && delivered.delivered
            ? { ok: true, sessionId: delivered.sessionId || boundSession, queued: true }
            : { ok: false, error: String((delivered && delivered.reason) || '投递失败') }
        } else {
          launched = await launchTask({ db, ctx, ledger, taskId: row.task_id, logger, workspaces: workspaceManager })
        }
        if (launched && launched.ok) {
          scheduleLog(`ok ${row.task_id} session=${launched.sessionId || '-'}${launched.queued ? ' queued' : ''}`)
          sendImNotification(launched.queued
            ? '【中枢】定时追问已排进对话（前一轮跑完就接着做）：' + String(row.title || '').slice(0, 40)
            : '【中枢】定时任务已启动：' + String(row.title || '').slice(0, 40))
        } else {
          scheduleLog(`fail ${row.task_id} ${String((launched && launched.error) || '未知原因')}`)
          sendImNotification('【中枢】定时任务启动失败：' + String(row.title || '').slice(0, 30)
            + '｜' + String((launched && launched.error) || '未知原因'))
        }
      } catch (error) {
        logger.warn?.(`[${NS}] 定时启动失败: ${String((error && error.message) || error)}`)
      } finally {
        scheduleInFlight.delete(row.task_id)
      }
    }
  }
  const scheduleTimer = setInterval(() => { scheduleLaunchSweep().catch(() => {}) }, SCHEDULE_TICK_MS)
  if (typeof scheduleTimer.unref === 'function') scheduleTimer.unref()
  scheduleLaunchSweep().catch(() => {})

  /* 微信通知已移除（用户确认落卡确认只在 DSH 界面查看，无需外部推送）。
   * 保留 no-op 供调用点使用；如将来恢复，在此接入新的通知通道。 */
  function sendImNotificationDetailed() { return Promise.resolve({ ok: false, reason: 'disabled' }) }
  function sendImNotification() {}
  /**
   * 跨插件语音播报：任务真正开始运行（launch-report started）或提交结果
   * （complete 报告）时发事件给 dsh-plugin-tts。只发轻量数据，不阻塞命令。
   */
  function latestRequirementOfTask(taskId) {
    try {
      const items = ledger.listRequirements(db, taskId) || []
      for (let i = items.length - 1; i >= 0; i--) {
        const text = String((items[i] && items[i].text) || '').trim()
        if (text) return text.slice(0, 500)
      }
    } catch { /* 取不到就为空，由 TTS 端回退到标题 */ }
    return ''
  }

  function publishTaskBroadcast(command, result) {
    try {
      const task = result && result.task
      if (!task || !task.id) return
      if ((command === 'launch-report' && result.status === 'started') ||
          (command === 'bind-session' && result.claimed === true)) {
        emitTaskEvent({
          kind: 'task-start',
          taskId: task.id,
          title: String(task.title || ''),
          requirement: latestRequirementOfTask(task.id),
          assignmentId: String((result.assignment && result.assignment.id) || ''),
          at: Date.now()
        })
      } else if (command === 'complete' && result.report) {
        emitTaskEvent({
          kind: 'task-report',
          taskId: task.id,
          title: String(task.title || ''),
          requirement: latestRequirementOfTask(task.id),
          report: String(result.report.state || ''),
          summary: String(result.report.summary || '').slice(0, 1000),
          reasonText: String(result.report.reasonText || '').slice(0, 600),
          reportId: String(result.report.id || ''),
          assignmentId: String((result.assignment && result.assignment.id) || ''),
          at: Date.now()
        })
      }
    } catch { /* 通知失败不影响任务命令 */ }
  }

  function notifyTaskCommand(taskId, command, result, body) {
    publishTaskBroadcast(command, result)
    if (command !== 'complete') return
    const task = result && result.task
    const report = result && result.report
    if (!task || !report) return
    const channel = String(task.channel || task.source || '')
    if (!channel || channel === 'direct') return
    const state = String(report.state || '')
    if (state !== 'ready' && state !== 'blocked' && state !== 'failed') return
    const full = String(report.summary || '')
    const draftIndex = Math.max(full.indexOf('建议回复'), full.indexOf('建议回复：'))
    const head = (draftIndex >= 0 ? full.slice(0, draftIndex) : full).replace(/\s+/g, ' ').trim()
    const summary = head.slice(0, 300)
    const draft = draftIndex >= 0 ? full.slice(draftIndex).replace(/^建议回复[:：]?/, '').trim().slice(0, 1000) : ''
    const label = state === 'ready' ? '已完成' : state === 'blocked' ? '被阻塞' : '失败'
    sendImNotification('【中枢】任务' + label + '：' + String(task.title || '未命名').slice(0, 60) +
      (summary ? String.fromCharCode(10) + summary : '') + String.fromCharCode(10) + '打开大脑查看结果')
    if (draft) {
      setTimeout(() => {
        sendImNotification('【建议回复草稿】' + String.fromCharCode(10) + draft)
      }, 800)
    }
  }

  /* 自然语言安排待确认项的去处：认得出就直接落卡，认不出就把选项卡片再发一遍。
   * 返回 true 表示这条消息已经被当成「安排旧项」处理掉了，不该再当新需求入库。 */
  async function applyPendingInstruction(plan, text) {
    if (!plan) return false
    if (plan.action === 'ask') {
      const row = db.prepare('SELECT * FROM ingress_pending WHERE pending_id = ?').get(plan.pendingId)
      if (row) {
        sendImNotification('【中枢】' + plan.reason + '，按编号选：' + String.fromCharCode(10) + pendingMessage(row))
      }
      return true
    }
    try {
      /* 追问：只把这句话送进那张卡的会话，不建卡、不新增需求版本。 */
      if (plan.kind === 'task' && plan.intent === 'ask') {
        const row = db.prepare('SELECT * FROM ingress_pending WHERE pending_id = ?').get(plan.pendingId)
        const taskRow = db.prepare('SELECT task_id, title, requirement_version FROM tasks WHERE task_id = ?').get(plan.taskId)
        if (!row || !taskRow) {
          sendImNotification('【中枢】那张卡已经找不到了，可以回编号重选')
          return true
        }
        const delivered = await deliverRequirement(db, ctx, {
          taskId: taskRow.task_id,
          text: row.text,
          requirementVersion: taskRow.requirement_version,
          now: Date.now()
        }).catch((error) => ({ delivered: false, reason: String((error && error.message) || error) }))
        if (!delivered || delivered.delivered === false) {
          sendImNotification('【中枢】没送进去：' + String((delivered && delivered.reason) || '未知原因'))
          return true
        }
        const closed = resolvePending(db, {
          id: plan.pendingId,
          action: 'ask',
          targetTaskId: taskRow.task_id,
          note: '微信追问：' + String(text || '').trim().slice(0, 60),
          now: Date.now()
        })
        writeActivePrompt(0)
        sendImNotification('【中枢】已追问到「' + String(taskRow.title || '').slice(0, 30) + '」的会话，没建新卡'
          + (closed.pending && closed.pending.status === 'resolved' ? '' : String.fromCharCode(10) + '（队列项未关闭，请稍后确认）'))
        return true
      }
      const resolved = resolvePending(db, {
        id: plan.pendingId,
        action: 'confirm',
        projectId: plan.projectId || undefined,
        targetTaskId: plan.kind === 'task' ? plan.taskId : undefined,
        intent: plan.kind === 'task' ? 'append' : undefined,
        note: '微信指令：' + String(text || '').trim().slice(0, 60),
        now: Date.now()
      })
      writeActivePrompt(0)
      const title = String((resolved.task && resolved.task.title) || '').slice(0, 40)
      const appended = resolved.decision && resolved.decision.action === 'append'
      /* 追加：真的投进那张卡的会话；投不进去要如实报，不能只发了回执就完事。
       * 2026-11-30 实测，之前这里只发一句「已追加到…」，
       * 需求其实只写进 requirements 表，会话里什么都没收到。 */
      if (appended && resolved.task && resolved.task.id) {
        const pendingRow = db.prepare('SELECT text FROM ingress_pending WHERE pending_id = ?').get(plan.pendingId)
        const delivered = await deliverRequirement(db, ctx, {
          taskId: resolved.task.id,
          text: (pendingRow && pendingRow.text) || '',
          requirementVersion: resolved.task.requirementVersion,
          now: Date.now()
        }).catch((error) => ({ delivered: false, reason: String((error && error.message) || error) }))
        sendImNotification(delivered && delivered.delivered
          ? '【中枢】已追加到「' + plan.label + '」的会话'
          : '【中枢】需求已记下，但没送进会话：' + String((delivered && delivered.reason) || '未知原因')
            + String.fromCharCode(10) + '回「启动 ' + title.slice(0, 16) + '」可以让它跑一轮')
        return true
      }
      sendImNotification('【中枢】已按你说的放到「' + plan.label + '」：' + title)
      if (!appended && resolved.task && resolved.task.id) {
        launchTask({ db, ctx, ledger, taskId: resolved.task.id, logger, workspaces: workspaceManager }).then((launched) => {
          sendImNotification(launched.ok
            ? '【中枢】已启动：' + title
            : '【中枢】启动失败：' + String(launched.error || '未知原因'))
        }).catch(() => {})
      }
    } catch (error) {
      sendImNotification('【中枢】没办成：' + String((error && error.message) || error) + String.fromCharCode(10) + '可以回编号选，或回 已解决')
    }
    return true
  }

  function notifyIngressResult(result, body) {
    const source = String((body && (body.channel || body.source)) || '')
    if (!source || source === 'direct') return
    if (result && result.command) {
      const pending = result.pending || {}
      if (result.command === 'confirm') {
        const task = result.task || {}
        sendImNotification('【中枢】已确认落卡：' + String(task.title || pending.text || '待确认项').slice(0, 80) + String.fromCharCode(10) + '打开大脑查看任务')
      } else if (result.command === 'duplicate') {
        /* 同一条微信消息被两条入站通道都看到：后到的这次什么都不做，
         * 但要明确回一句，否则用户会以为机器人在重复落卡。 */
        sendImNotification('【中枢】这条已经处理过了，不再重复落卡' + String.fromCharCode(10) + '如果还有别的需求，直接发新的就好')
        return
      } else if (result.command === 'dismiss') {
        /* 中性收尾：不建卡、不留驳回记录，下次同类消息不受影响。 */
        sendImNotification('【中枢】已解决：' + String(pending.text || '').replace(/\s+/g, ' ').slice(0, 80) + String.fromCharCode(10) + '未建卡，也不会计入驳回')
      } else {
        sendImNotification('【中枢】已驳回：' + String(pending.text || '').replace(/\s+/g, ' ').slice(0, 80))
      }
      return
    }
    /* 待确认/已落卡统一交给 pendingNotifySweep，避免不同创建路径漏发或重复。 */
    if (result && (result.pending || result.created)) return
  }

  const handler = createHttpHandler({ db, ctx, logger, memoriesRoot, source, workspaceManager, experienceManager, executionMonitor, onIngressResult: notifyIngressResult, onTaskCommand: notifyTaskCommand, notifyTest: (text) => sendImNotificationDetailed(text),
    /* 落卡确认后要立刻跑：HTTP 入口自己没有 launchTask，这里注入宿主版的。 */
    launchTask: (options) => launchTask({ db, ctx, ledger, logger, workspaces: workspaceManager, ...options }),
    /* 带文件任务确认新建工作区时，复用与 hub_create_workspace 同一套白名单建目录+登记流程。 */
    createWorkspace: (options) => createWorkspaceAtPath({ ...options, createIfMissing: true }) })
  executionMonitor.run().catch(error => logger.warn?.(`[${NS}] 执行核实：${error.message}`))

  const dispose = webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    handler
  })

  /* 进程内直调通道：供同进程的 dsh-mobile-bridge / dsh-my-taskboard 直接调用中枢路由，
   * 不绕回 127.0.0.1:<dshPort> 触发宿主 webServer 401 鉴权。 */
  const SUPER_HUB_HTTP_KEY = Symbol.for('dsh.superHubHttp')
  const localHttp = Object.freeze({
    prefix: API_PREFIX,
    dispatch({ path: reqPath, method = 'GET', body, headers = {} } = {}) {
      return new Promise((resolve, reject) => {
        const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8')
        const req = Readable.from(payload ? [payload] : [])
        req.method = method
        req.url = reqPath
        req.headers = {
          accept: 'application/json',
          ...(payload ? { 'content-type': 'application/json', 'content-length': String(payload.length) } : {}),
          ...headers,
        }
        req.socket = { remoteAddress: '127.0.0.1' }
        let status = 200
        const resHeaders = {}
        const chunks = []
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          const text = Buffer.concat(chunks).toString('utf8')
          let parsed = null
          try { parsed = text ? JSON.parse(text) : null } catch { parsed = null }
          resolve({ status, payload: parsed, text, headers: resHeaders })
        }
        const res = {
          headersSent: false,
          setHeader(k, v) { resHeaders[String(k).toLowerCase()] = v },
          getHeader(k) { return resHeaders[String(k).toLowerCase()] },
          writeHead(code, hdrs) {
            status = code
            if (hdrs && typeof hdrs === 'object') {
              for (const [k, v] of Object.entries(hdrs)) resHeaders[k.toLowerCase()] = v
            }
            res.headersSent = true
            return res
          },
          write(chunk) {
            if (chunk !== undefined && chunk !== null) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'))
            }
            return true
          },
          end(chunk) {
            if (chunk !== undefined && chunk !== null) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'))
            }
            res.headersSent = true
            finish()
          },
        }
        Promise.resolve(handler(req, res)).then(() => {
          if (!settled) finish()
        }, (err) => {
          if (!settled) { settled = true; reject(err) }
        })
      })
    },
  })
  globalThis[SUPER_HUB_HTTP_KEY] = localHttp
  if (typeof ctx.provide === 'function') {
    try { ctx.provide('superHubHttp', localHttp) } catch { /* 已注册时忽略 */ }
  }

  logger.info?.(
    `[${NS}] mounted prefix=${API_PREFIX} schema=${schemaVersion} source=${source} db=${dbFile}`
  )
  logger.info?.(`[${NS}] legacy board /dsh-my-taskboard/board untouched`)

  /* ── 渠道新卡自动执行（2026-12-11）────────────────────────────────────
   * 用户要求：所有渠道「确认/建成卡」后都自动执行，不再停在待执行面板等人点运行。
   * 收敛到一个 DB 驱动的扫描器，覆盖所有建卡出口（HTTP /ingress、coalesce 攒批、
   * 网关、yes/no 快速确认）——它们最终都体现为「一张新卡」。判据刻意保守：
   *   · 外部渠道（channel != direct）；
   *   · state='queued'（建完即入队的卡，todo 的卡是用户没确认排期的，不动）；
   *   · 从未启动（card_meta.launchedAt 缺失或 0）且没有 launchError 和会话；
   *   · 未定时（schedule_at=0，定了时的卡等定时扫描去跑，不在这里抢跑）；
   *   · 创建后不超过 30 分钟（老历史卡不补跑，避免开机瞬间冲出一堆旧任务）。
   * 已经在别处显式 launch 的卡会写 launchedAt / 绑会话，下一轮自然被排除，
   * 因此这里和那些显式路径不会重复启动。暂时性失败（PROJECT_BUSY / 同项目串行
   * 有任务在跑）不写 launchError，下轮项目空了继续补跑；只有真失败才记
   * launchError、卡片回待执行面板可人工重试。 */
  const AUTO_LAUNCH_MAX_AGE_MS = 30 * 60 * 1000
  const autoLaunchInFlight = new Set()
  async function autoLaunchNewChannelCards() {
    let rows = []
    try {
      rows = db.prepare(
        `SELECT t.task_id, t.title, t.channel, t.created_at, t.card_meta
           FROM tasks t
          WHERE t.state = 'queued'
            AND COALESCE(t.deleted_at, 0) = 0
            AND t.schedule_at = 0
            AND COALESCE(t.assignment_session_id, '') = ''
            AND t.channel IS NOT NULL
            AND t.channel <> ''
            AND t.channel <> 'direct'
            AND t.created_at >= ?
          ORDER BY t.created_at ASC LIMIT 20`
      ).all(Date.now() - AUTO_LAUNCH_MAX_AGE_MS)
    } catch (error) {
      logger.warn?.(`[${NS}] 自动执行扫描失败: ${String((error && error.message) || error)}`)
      return
    }
    for (const row of rows) {
      if (autoLaunchInFlight.has(row.task_id)) continue
      let meta = {}
      try { meta = JSON.parse(row.card_meta || '{}') || {} } catch { meta = {} }
      if (Number(meta.launchedAt) > 0 || meta.launchError) continue
      autoLaunchInFlight.add(row.task_id)
      try {
        const launched = await launchTask({ db, ctx, ledger, taskId: row.task_id, logger, workspaces: workspaceManager })
        if (launched && launched.ok) {
          /* 必须回写 launchedAt：看板判「跑过没」靠 client.js 的 ranBefore
           * （sessionId && launchedAt>0），Host 路径不像前端点运行那样自己 patch，
           * 不写就会「已经在跑、却还赖在待执行面板里」（同定时路径 2026-12-07 的坑）。 */
          try {
            ledger.updateTaskMeta(db, { taskId: row.task_id, launchedAt: Date.now(), launchError: null, actor: 'hub-auto', now: Date.now() })
          } catch (error) {
            logger.warn?.(`[${NS}] 渠道新卡回写 launchedAt 失败: ${row.task_id} ${String((error && error.message) || error)}`)
          }
          logger.info?.(`[${NS}] 渠道新卡已自动启动: ${row.task_id} ${String(row.title || '').slice(0, 40)}`)
        } else {
          /* 记下 launchError，避免每个扫描周期都重试同一张卡。
           * 但先复查一次：如果这条失败其实是「另一条显式路径抢先启动了」
           * （claim 冲突、PROJECT_BUSY 之类），卡上已经有会话/已启动，
           * 就不能给它盖个 launchError 让它显示成失败。 */
          const reason = String((launched && launched.error) || '自动启动失败').slice(0, 300)
          let fresh = null
          try { fresh = db.prepare('SELECT assignment_session_id, card_meta FROM tasks WHERE task_id = ?').get(row.task_id) } catch { /* ignore */ }
          let freshMeta = {}
          try { freshMeta = JSON.parse((fresh && fresh.card_meta) || '{}') || {} } catch { freshMeta = {} }
          const alreadyRunning = String((fresh && fresh.assignment_session_id) || '') || Number(freshMeta.launchedAt) > 0
          /* PROJECT_BUSY / claim 冲突是「同项目还有任务在跑」的暂时状态，
           * 项目空下来就该自动补跑，绝不能写 launchError 把它永久挡在重试之外——
           * 该项目串行是设计（见 KEY e220e6be），失败一次不代表这张卡废了。 */
          const transient = /PROJECT_BUSY|claim 失败|INVALID_TRANSITION|CONFLICT|TASK_BUSY|锁/i.test(reason)
          if (alreadyRunning || transient) {
            logger.warn?.(`[${NS}] 渠道新卡自动启动暂缓（下轮重试）: ${row.task_id} ${reason}`)
          } else {
            try { ledger.updateTaskMeta(db, { taskId: row.task_id, launchError: reason, actor: 'hub-auto', now: Date.now() }) } catch { /* ignore */ }
            logger.warn?.(`[${NS}] 渠道新卡自动启动失败: ${row.task_id} ${reason}`)
          }
        }
      } catch (error) {
        logger.warn?.(`[${NS}] 渠道新卡自动启动异常: ${row.task_id} ${String((error && error.message) || error)}`)
      } finally {
        autoLaunchInFlight.delete(row.task_id)
      }
    }
  }

  /* 后台兜底结算：外部渠道静默到期后自动合并成需求，不依赖用户打开看板。 */
  const coalesceTimer = setInterval(() => {
    try {
      executionMonitor.run().catch(error => logger.warn?.(`[${NS}] 执行核实：${error.message}`))
      reconcileSessionClaims(db)
      flushDue(db, { now: Date.now() })
      autoLaunchNewChannelCards().catch(error => logger.warn?.(`[${NS}] 自动执行失败：${error.message}`))
      workspaceManager?.sync().catch(error => logger.warn?.(`[${NS}] 工作区检查：${error.message}`))
      experienceManager?.tick()
    } catch (error) {
      logger.warn?.(`[${NS}] 消息合并结算失败：${String((error && error.message) || error)}`)
    }
  }, COALESCE_TICK_MS)
  if (typeof coalesceTimer.unref === 'function') coalesceTimer.unref()

  const cleanupAll = () => {
    if (globalThis[SUPER_HUB_HTTP_KEY] === localHttp) delete globalThis[SUPER_HUB_HTTP_KEY]
    clearInterval(coalesceTimer)
    try { clearInterval(pendingTimer) } catch {}
    try { clearInterval(suggestTimer) } catch {}
    try { clearInterval(fullAccessTimer) } catch {}
    try { clearInterval(scheduleTimer) } catch {}
  }

  if (typeof dispose === 'function' && typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      cleanupAll()
      dispose()
      return executionMonitor.close().then(() => Promise.all([workspaceManager?.close(),experienceManager?.close()])).finally(() => db.close())
    })
  } else {
    ctx.effect?.(() => () => { cleanupAll(); return executionMonitor.close().finally(() => db.close()) })
  }
}

export { openHubDb } from './lib/db.js'
export { createHttpHandler, API_PREFIX } from './lib/http.js'
