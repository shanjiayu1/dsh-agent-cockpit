/**
 * 无看板启动：中枢自己创建 DSH 会话并派发需求。
 * 只用于「用户已确认的落卡」和「显式追加」。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { isSessionArchived } from './archived-sessions.js'
import { markOutgoing } from './echo-guard.js'
import { resolveTaskSkills } from './skills.js'
import { emitTaskEvent } from './task-events.js'

const CHANNEL_LABELS = {
  wecom: '企业微信',
  wechat: '微信',
  direct: '工作台直连'
}

const FILE_EXT_RE = /\.(?:docx?|xlsx?|csv|pdf|pptx?|txt|md|rtf|zip|rar|7z|png|jpe?g|gif|webp|bmp|r|rmd|qmd|py|sas|sav|dta|json|xml|html?)$/i

function formatLocalTime(ms) {
  const n = Number(ms)
  if (!Number.isFinite(n) || n <= 0) return ''
  const d = new Date(n)
  const pad = (v) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 从需求正文中提取被提及的文件名（如 `[文件] xxx.docx` 或 `「引用 ...：[xxx.docx]」`）。 */
export function extractMentionedFilenames(text) {
  const raw = String(text || '')
  if (!raw) return []
  const found = []
  const seen = new Set()
  const add = (candidate) => {
    const clean = String(candidate || '').trim().replace(/^["'「『\[（(]+|["'」』\]）)]+$/g, '').trim()
    if (!clean || clean.length > 180 || /[\\/:*?"<>|\r\n]/.test(clean)) return
    if (!FILE_EXT_RE.test(clean)) return
    const key = clean.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    found.push(clean)
  }
  const fileTagRe = /\[(?:文件|附件)\]\s*([^\r\n]+)/g
  let m
  while ((m = fileTagRe.exec(raw)) !== null) {
    add(m[1])
  }
  const bracketFileRe = /\[([^\[\]\r\n]{2,180})\]/g
  while ((m = bracketFileRe.exec(raw)) !== null) {
    add(m[1])
  }
  return found.slice(0, 6)
}

function recentYearMonths() {
  const now = new Date()
  const out = []
  for (let offset = 0; offset < 2; offset++) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return out
}

function collectClientCacheDirs(channel) {
  const home = os.homedir()
  const docs = path.join(home, 'Documents')
  const months = recentYearMonths()
  const dirs = []
  const addDir = (dir) => {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) dirs.push(dir)
    } catch { /* ignore */ }
  }
  const addAccountSubdirs = (root, subParts) => {
    try {
      if (!fs.existsSync(root)) return
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const base = path.join(root, entry.name, ...subParts)
        for (const ym of months) addDir(path.join(base, ym))
        addDir(base)
      }
    } catch { /* ignore */ }
  }
  const ch = String(channel || '').toLowerCase()
  if (!ch || ch === 'wecom') {
    addAccountSubdirs(path.join(docs, 'WXWork'), ['Cache', 'File'])
    addAccountSubdirs('D:\\WXWork', ['Cache', 'File'])
  }
  if (!ch || ch === 'wechat') {
    addAccountSubdirs(path.join(docs, 'WeChat Files'), ['FileStorage', 'File'])
    addAccountSubdirs(path.join(docs, 'xwechat_files'), ['msg', 'file'])
    addAccountSubdirs('D:\\WeChat Files', ['FileStorage', 'File'])
    addAccountSubdirs('D:\\xwechat_files', ['msg', 'file'])
  }
  addDir(path.join(home, 'Downloads'))
  return dirs
}

const SKIP_SCAN_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', '.next', 'dist', 'build', '.gradle'])

/** 快速定位正文提及的文件（工作区目录 + 企微/微信近两月缓存 + Downloads），限时 250ms。 */
export function locateMentionedFiles(filenames, cwd, channel) {
  if (!Array.isArray(filenames) || !filenames.length) return { found: [], missing: [] }
  const deadline = Date.now() + 250
  const wanted = new Map()
  for (const name of filenames) wanted.set(name.toLowerCase(), { name, bestPath: '', bestMtime: -1 })

  const recordHit = (key, fullPath) => {
    const rec = wanted.get(key)
    if (!rec) return
    let mtime = 0
    try { mtime = fs.statSync(fullPath).mtimeMs || 0 } catch { mtime = 0 }
    if (!rec.bestPath || mtime > rec.bestMtime) {
      rec.bestPath = fullPath
      rec.bestMtime = mtime
    }
  }

  const scanDir = (dir, maxDepth, depth = 0) => {
    if (!dir || Date.now() > deadline) return
    let entries
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (Date.now() > deadline) return
      if (entry.isFile()) {
        const lower = entry.name.toLowerCase()
        if (wanted.has(lower)) recordHit(lower, path.join(dir, entry.name))
      } else if (entry.isDirectory() && depth < maxDepth && !SKIP_SCAN_DIRS.has(entry.name)) {
        scanDir(path.join(dir, entry.name), maxDepth, depth + 1)
      }
    }
  }

  /* 1) 先查常见聊天工具下载目录（单层，毫秒级） */
  for (const dir of collectClientCacheDirs(channel)) {
    scanDir(dir, 0, 0)
  }
  /* 2) 再查当前工作区（最多 3 层） */
  if (cwd) scanDir(cwd, 3, 0)

  const found = []
  const missing = []
  for (const rec of wanted.values()) {
    if (rec.bestPath) found.push({ name: rec.name, fullPath: rec.bestPath })
    else missing.push(rec.name)
  }
  return { found, missing }
}

function lookupSourceContext(db, task, latestReq) {
  const taskId = task.taskId || task.id || task.task_id
  const channel = String(task.channel || '').trim()
  let sender = ''
  let sourceRef = String((latestReq && latestReq.source_ref) || '').trim()
  let receivedAt = Number((latestReq && latestReq.created_at) || task.createdAt || 0)

  try {
    const pending = db.prepare(
      'SELECT source, sender, external_id, created_at FROM ingress_pending WHERE task_id = ? ORDER BY pending_id DESC LIMIT 1'
    ).get(taskId)
    if (pending) {
      if (pending.sender) sender = String(pending.sender).trim()
      if (!sourceRef && pending.external_id) sourceRef = String(pending.external_id).trim()
      if (pending.created_at) receivedAt = Number(pending.created_at)
    }
  } catch { /* ignore */ }

  let boundNames = []
  try {
    const wsId = String(task.workspaceId || '').trim()
    if (wsId) {
      const raw = db.prepare("SELECT value FROM meta WHERE key = 'workspace_sources'").get()
      const map = raw ? JSON.parse(raw.value) : null
      const list = map && Array.isArray(map[wsId]) ? map[wsId] : []
      boundNames = list.map((item) => item && item.name).filter(Boolean)
    }
  } catch { /* ignore */ }

  return { channel, sender, sourceRef, receivedAt, boundNames }
}

function newSessionId() {
  return `session-${randomUUID()}`
}

function userMessage(text) {
  return {
    role: 'user',
    id: randomUUID(),
    content: [{ type: 'text', text: String(text) }],
    source: { kind: 'user' }
  }
}

export function buildPrompt(db, task, cwd = '') {
  const taskId = task.taskId || task.id || task.task_id
  const latest = db.prepare('SELECT text, source_ref, created_at FROM requirements WHERE task_id = ? ORDER BY version DESC LIMIT 1').get(taskId)
  const mainText = latest && latest.text ? latest.text : String(task.title || '').trim()
  const note = String(task.note || '').trim()
  const lines = [
    /* 只发最新需求；标题通常就是初版需求，重复发会让会话像重新开始。 */
    mainText,
    note ? '补充说明：' + note : ''
  ].filter(Boolean)

  /* 信息来源与文件定位：让外部渠道落卡启动的会话能一步确认发送人、渠道、群/会话上下文与本地文件路径。 */
  const src = lookupSourceContext(db, task, latest)
  const isExternal = !!(src.channel && src.channel !== 'direct')
  if (isExternal || src.sender || src.sourceRef) {
    const chLabel = CHANNEL_LABELS[src.channel] || src.channel || '外部消息'
    const parts = [chLabel]
    if (src.sender) parts.push('发送人：' + src.sender)
    const timeText = formatLocalTime(src.receivedAt)
    if (timeText) parts.push('时间：' + timeText)
    if (src.sourceRef) parts.push('引用：' + src.sourceRef)
    lines.push('信息来源：' + parts.join(' · '))
  }

  const mentioned = extractMentionedFilenames(mainText + (note ? '\n' + note : ''))
  if (mentioned.length) {
    const located = locateMentionedFiles(mentioned, cwd, src.channel)
    if (located.found.length) {
      lines.push(
        '已定位文件：\n' +
        located.found.map((item) => `- ${item.name} -> ${item.fullPath}`).join('\n')
      )
    }
    if (located.missing.length) {
      lines.push(
        '未自动定位的文件：' + located.missing.join('、') +
        '（请先检查当前工作区目录或企业微信/微信本地缓存目录，如尚未下载可提示用户确认路径）'
      )
    }
  }

  if (src.boundNames.length) {
    lines.push('本工作区绑定的微信来源：' + src.boundNames.join('、') + '。需要看群/联系人消息时直接调用 wechat_recent_messages(chat="名称")，不要直接读数据库。')
  }

  if (src.channel === 'wechat' || src.channel === 'wecom') {
    const chLabel = CHANNEL_LABELS[src.channel] || '微信'
    lines.push(`这条需求来自${chLabel}。请在结果末尾附上「建议回复」草稿（可直接发回原会话），不要自动发送。`)
  }

  /* 技能提示：与浏览器看板 client.js 的 buildPrompt 保持同一形态。
   *
   * 以前只有浏览器端拼「相关时优先参考 skill：a → b」，而「落卡即运行」走的是
   * 这里（Host 进程 launcher.js），它只发需求原文 → 微信落卡/确认即运行的任务
   * 全都没有技能提示。解析逻辑复用中枢 skills.js（卡片覆盖 > 工作区 > 祖先 >
   * 全局），本层不再自己实现一遍。
   *
   * 措辞必须是 index.js 的 SELF_PROMPT_MARKS 里那条标记原文，宿主回放这条
   * user/message 时才会被认成「中枢自己投的」而不记成新需求版本。 */
  try {
    const resolved = resolveTaskSkills(db, { taskId })
    if (resolved && Array.isArray(resolved.skills) && resolved.skills.length) {
      lines.push('相关时优先参考 skill：' + resolved.skills.join(' → '))
    }
  } catch { /* 绑定解析失败不影响派发本体 */ }
  return lines.join('\n\n')
}

/**
 * 会话必须带 provider/model，否则宿主建得出 agent、却在第一轮就把
 * 「has no provider/model」当错误吐出来——会话文件只有几行、一条回复都没有。
 * 2026-11-25 实测：定时启动的卡就是这样“启动成功但运行失败”。
 * 取模型的顺序：卡片自己记的 → 宿主默认线路。
 */
function agentOptionsOf(ctx, task) {
  const out = {}
  /* 推理强度随卡片走：card_meta.modelEffort 有值就一并带进 agentOptions。
   * 宿主（dsh-agent-loop / dsh-subagent）都认这个字段，会写进会话选择、
   * 从下一次请求开始生效；留空则沿用模型自己的默认档位。 */
  const effortOf = (meta) => String(meta.modelEffort || meta.reasoningEffort || '').trim()
  try {
    const meta = JSON.parse(String(task.cardMeta || '{}'))
    const mode = String(meta.mode || '').trim()
    if (mode === 'acp') {
      const acpModel = String(meta.acpModel || meta.acpAgent || '').trim()
      const acpEffort = String(meta.acpEffort || '').trim()
      if (acpModel) {
        return acpEffort ? { provider: 'acp', model: acpModel, reasoningEffort: acpEffort } : { provider: 'acp', model: acpModel }
      }
      return out
    }
    const provider = String(meta.modelProvider || meta.provider || '').trim()
    const model = String(meta.modelId || meta.model || '').trim()
    const effort = effortOf(meta)
    if (provider && model) return effort ? { provider, model, reasoningEffort: effort } : { provider, model }
  } catch { /* 卡片没记模型 */ }
  try {
    const defaults = typeof ctx?.get === 'function' ? ctx.get('agentDefaultModel') : null
    const selection = defaults && typeof defaults.currentSelection === 'function' ? defaults.currentSelection() : null
    const provider = String((selection && selection.provider) || '').trim()
    const model = String((selection && selection.model) || '').trim()
    const effort = String((selection && selection.reasoningEffort) || '').trim()
    if (provider && model) return effort ? { provider, model, reasoningEffort: effort } : { provider, model }
  } catch { /* 拿不到宿主默认 */ }
  return out
}

/** 卡片上记的推理强度；没有就返回空串（= 跟随模型默认）。 */
function effortOfTask(task) {
  try {
    const meta = JSON.parse(String(task && task.cardMeta || '{}'))
    return String(meta.modelEffort || '').trim()
  } catch { return '' }
}

/**
 * 会话建好之后把它登记到工作区。
 * 定时/中枢派活走的是 ctx.agents.create，不经过宿主 registry 的 attachSession，
 * 所以 workspace.json 与 hub 的 sessionIds 都不会自动含这个会话；界面只能靠
 * 会话头里的 cwd 去匹配工作区兜底显示。目录一搬 cwd 失效，会话就整批掉到
 * 上层母工作区（2026-11-26 实测：三个定时任务会话就是这样丢的归属）。
 * 这里补齐两步，让它和看板手点启动的会话一样是「正式登记」。
 */
async function registerLaunchedSession({ db, workspaces, task, sessionId, logger = console }) {
  const workspaceId = String(task.workspaceId || '').trim()
  if (!workspaceId || !sessionId) return { attached: false, node: false }
  const out = { attached: false, node: false }
  try {
    if (workspaces && typeof workspaces.attachSessionNative === 'function') {
      /* row() 查不到会抛 WORKSPACE_NOT_FOUND，这里单独兜住：
       * 拿不到 native_id 就直接用 workspaceId 让 attachSessionNative 自己解析。 */
      let row = null
      try { row = typeof workspaces.row === 'function' ? workspaces.row(workspaceId) : null } catch { row = null }
      const target = row && row.native_id ? row.native_id : workspaceId
      const res = await workspaces.attachSessionNative(sessionId, target)
      out.attached = !!(res && res.attached)
    }
  } catch (error) {
    logger.warn?.(`[hub-launch] 会话挂到工作区失败: ${String((error && error.message) || error)}`)
  }
  try {
    if (workspaces && typeof workspaces.syncNodeSessions === 'function') {
      workspaces.syncNodeSessions(sessionId, workspaceId)
      out.node = true
    }
  } catch (error) {
    logger.warn?.(`[hub-launch] hub 节点登记失败: ${String((error && error.message) || error)}`)
  }
  return out
}

export async function launchTask({ db, ctx, ledger, taskId, logger = console, workspaces = null }) {
  const id = String(taskId || '').trim()
  if (!id) return { ok: false, error: 'taskId required' }
  const task = ledger.getTask(db, id)
  const project = db.prepare('SELECT root_path FROM projects WHERE project_id = ?').get(task.projectId)
  const cwd = project && project.root_path ? String(project.root_path) : ''
  if (!cwd) return { ok: false, error: '工作区路径未知' }

  const prompt = buildPrompt(db, task, cwd)
  if (!prompt) return { ok: false, error: '任务没有需求内容' }

  let claim
  /* 四态模型里 claim 只接受 queued。todo 的卡必须先入队，否则「待执行任务」里
   * 那些从没跑过的卡、以及刚确认落卡的新卡，一启动就抛 INVALID_TRANSITION，
   * 表现成“点了没反应 / 定时到点不跑”（2026-11-25 实测：定时卡停在 todo，
   * schedule_at 被清掉了却没留下任何 claim 事件）。 */
  if (String(task.state || '') !== 'queued' || String(task.endReason || '') === 'stopped') {
    try {
      ledger.enqueueTask(db, { taskId: id, actor: 'hub-auto', now: Date.now() })
    } catch (error) {
      const message = String((error && (error.code || error.message)) || error)
      /* 已经在队里就继续；running 交给下面的 lease 检查；其它错误如实报出。 */
      if (message.indexOf('INVALID_TRANSITION') < 0) {
        return { ok: false, error: '入队失败: ' + message, sessionId: '' }
      }
    }
  }
  try {
    claim = ledger.claimTask(db, { taskId: id, actor: 'hub-auto', leaseMs: 10 * 60 * 1000 })
  } catch (error) {
    return { ok: false, error: 'claim 失败: ' + String((error && error.message) || error) }
  }

  /* 优先复用卡片已有会话，让追加出现在原对话里；只有没有会话或已归档才新建。 */
  const existing = String(task.assignmentSessionId || '')
  const sessionId = existing && !isSessionArchived(existing) ? existing : newSessionId()
  let agent = null
  try {
    if (typeof ctx.agents.get === 'function') {
      const found = ctx.agents.get(sessionId)
      agent = found && found.agent ? found.agent : found || null
    }
  } catch { agent = null }
  try {
    let setup = null
    try {
      const presets = typeof ctx.get === 'function' ? ctx.get('agentPresets') : null
      if (presets && typeof presets.resolve === 'function' && typeof presets.mount === 'function') {
        const resolved = await presets.resolve(undefined)
        const presetId = String((resolved && resolved.id) || '').trim()
        if (presetId) setup = async (agentCtx) => { await presets.mount(agentCtx, presetId) }
      }
    } catch { /* 无预设时降级 */ }
    if (!agent) {
      /* 已有会话但当前进程没加载：走 resume，不能 create（会 already exists）。 */
      let handle
      const agentOptions = agentOptionsOf(ctx, task)
      if (existing && !isSessionArchived(existing) && typeof ctx.agents.resume === 'function') {
        handle = await ctx.agents.resume({
          resumeSessionId: existing,
          ...(Object.keys(agentOptions).length ? { agentOptions } : {}),
          ...(setup ? { setup } : {})
        })
      } else {
        handle = await ctx.agents.create({
          sessionId,
          ...(Object.keys(agentOptions).length ? { agentOptions } : {}),
          meta: { cwd },
          ...(setup ? { setup } : {})
        })
      }
      agent = handle && handle.agent ? handle.agent : handle
    }
  } catch (error) {
    try { ledger.releaseTask?.(db, { taskId: id, actor: 'hub-auto', fence: claim && claim.fence, reason: 'launch-failed' }) } catch { /* ignore */ }
    return { ok: false, error: '建会话失败: ' + String((error && error.message) || error) }
  }

  if (!agent || typeof agent.followup !== 'function') {
    try { ledger.releaseTask?.(db, { taskId: id, actor: 'hub-auto', fence: claim && claim.fence, reason: 'agent-unavailable' }) } catch { /* ignore */ }
    return { ok: false, error: '会话已恢复但拿不到 agent 句柄', sessionId }
  }
  try {
    /* 先登记「这条 prompt 是我们自己发出去的」。
     * 宿主会把它回放成一条 user/message，如果被当成「用户新说的话」再记一版需求，
     * 就会把需求内容改坏：2026-12-01 实测 19f6ef40 的 v1 是完整的 9 行，
     * 回放后记出的 v2 只剩第一行 + 一堆系统提示（skill 建议、微信来源、回复草稿说明），
     * 而 launchTask 送的又是「最新一版」，于是对话框收到的内容跟用户确认的不一致。 */
    markOutgoing(sessionId, prompt)
    agent.followup(userMessage(prompt))
  } catch (error) {
    try { ledger.releaseTask?.(db, { taskId: id, actor: 'hub-auto', fence: claim && claim.fence, reason: 'dispatch-failed' }) } catch { /* ignore */ }
    return { ok: false, error: '派发失败: ' + String((error && error.message) || error), sessionId }
  }

  let launchReceipt = null
  try {
    ledger.bindSessionTask(db, { taskId: id, sessionId, assignmentId: claim.assignmentId, actor: 'hub-auto' })
    launchReceipt = ledger.launchReport(db, { taskId: id, sessionId, assignmentId: claim.assignmentId, status: 'started', ok: true })
  } catch (error) {
    logger.warn?.(`[hub-launch] 绑定会话失败: ${String((error && error.message) || error)}`)
  }
  // 宿主自动启动路径（看板外）：不经过 HTTP onTaskCommand，这里补发语音播报事件。
  if (launchReceipt && launchReceipt.status === 'started') {
    let latestRequirement = ''
    try {
      const items = ledger.listRequirements(db, id) || []
      for (let i = items.length - 1; i >= 0; i--) {
        const text = String((items[i] && items[i].text) || '').trim()
        if (text) { latestRequirement = text.slice(0, 500); break }
      }
    } catch { /* 取不到则由 TTS 端回退到标题 */ }
    try {
      emitTaskEvent({
        kind: 'task-start',
        taskId: id,
        title: String((launchReceipt.task && launchReceipt.task.title) || task.title || ''),
        requirement: latestRequirement,
        assignmentId: String((launchReceipt.assignment && launchReceipt.assignment.id) || claim.assignmentId || ''),
        at: Date.now()
      })
    } catch { /* 播报失败不影响启动 */ }
  }

  /* 启动成功后回写 launchedAt（2026-12-14）。
   * 以前只有定时路径和渠道扫描器写这个标记，Host 自动启动的卡 launchedAt 一直是 0；
   * 看板判「跑过没」靠 client.js 的 ranBefore = sessionId && launchedAt>0，
   * 于是已经启动成功的卡被判成没跑过，一旦再被前端误写 launchError 就冒回待执行面板
   * （实测 da341fa8 / 35f016c4）。这里补写后 ranBefore 成立，卡不再假回炉。
   * 同时清掉可能残留的 launchError（上一轮失败的标记不该留到这一轮）。 */
  try {
    /* launchError 传 null（cardMetaPatch 把 null 清成空串；传 '' 会触发
     * 「非空字符串」校验抛错，连 launchedAt 一起写不进去）。 */
    ledger.updateTaskMeta(db, { taskId: id, launchedAt: Date.now(), launchError: null, actor: 'hub-auto', now: Date.now() })
  } catch (error) {
    logger.warn?.(`[hub-launch] 回写 launchedAt 失败: ${String((error && error.message) || error)}`)
  }

  /* 会话登记进工作区：放在 bind/launchReport 之后、返回之前。
   * 这一步失败不影响任务启动，只影响归属，所以不抛错。 */
  await registerLaunchedSession({ db, workspaces, task, sessionId, logger })

  return { ok: true, sessionId, taskId: id, title: task.title }
}
