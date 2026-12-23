import { HubError } from './errors.js'
import { attributeWithModel, getIngressModel, ingressModelInfo, setIngressModel } from './attribution.js'
import { listAttributionHistory, recordAttribution } from './attribution-history.js'
import { deliverRequirement } from './delivery.js'
import { activeAssignment } from './assignments.js'
import { projectBoard } from './board.js'
import { addProjectAlias, listProjectAliases, listProjects, rebindProjectPath, registerProject } from './identity.js'
import { appendMessage, batchDetail, flushDue, getCoalesceConfig, listOpenBatches, setCoalesceConfig } from './coalesce.js'
import { MODEL_AUTO_CONFIDENCE, ingestRequirement, listPending, quickPendingCommand, resolvePending } from './ingress.js'
import { createIngressTrace, getIngressTrace, normalizeTraceId, pushTraceStep } from './ingress-trace.js'
import { inspectLlmInjection, probeAttribution } from './llm-probe.js'
import * as ledger from './ledger.js'
import { getSource, listSources, normalizeSourceKey, patchSource } from './sources.js'
import { hasTaskFiles, placeFilesIntoWorkspace } from './workspace-suggest.js'
import { listWorkspaceAliases, setWorkspaceAlias } from './workspace-aliases.js'
import { listSessionClaims, setSessionClaim, reconcileSessionClaims } from './session-claims.js'
import { scanSkillCandidates } from './skill-catalog.js'
import {
  dshHome,
  resolveTaskSkills,
  setBindings,
  setTaskSkills,
  setWorkspaceSkills,
  skillIndex
} from './skills.js'

export const API_PREFIX = '/dsh-super-hub/api/v1'
const MAX_BODY_BYTES = 512 * 1024
const MAX_UPLOAD_BODY_BYTES = 32 * 1024 * 1024

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  })
  res.end(JSON.stringify(payload))
}

/* 工作区登记还在位时不要做全量同步：sync 会扫盘，追问路径上每次等它
 * 就是几秒的延迟。只有查不到行或状态不可用时才真正同步。 */
async function ensureWorkspaceRow(manager, workspaceId) {
  if (!manager) return null
  let row = null
  try {
    row = manager.row(workspaceId)
  } catch {
    row = null
  }
  if (!row || row.status !== 'available') await manager.sync()
  return row
}

function readJson(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new HubError('BODY_TOO_LARGE', 413, '请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new HubError('VALIDATION', 400, '请求体必须是 JSON 对象'))
          return
        }
        resolve(parsed)
      } catch {
        reject(new HubError('INVALID_JSON', 400, '请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
  })
}

function intOrUndefined(value) {
  // 注意：Number(null) === 0，直接判断会把「没传参数」当成 0，
  // 再被下游 clamp 成 limit=1，导致 /board 与 /tasks 默认只返回一条。
  if (value === null || value === undefined || value === '') return undefined
  const n = Number(value)
  return Number.isSafeInteger(n) ? n : undefined
}

/**
 * 读「已删除的卡」表：{ cardId: 删除时刻 ms }。
 *
 * 数据源是 tasks.deleted_at（2026-12-03 起）：删除是任务的属性，不再是独立
 * 一张表。这个函数只服务旧的 /dismissed-cards 接口，让还没升级的客户端继续能用。
 *
 * 读坏了就当空表——它只影响列表里少显示几条，
 * 不能因为它有问题就把整个 /board 或 /stats 拖垮。
 */
function readDismissedCards(db) {
  try {
    const rows = db.prepare('SELECT task_id, legacy_card_id, deleted_at FROM tasks WHERE deleted_at > 0').all()
    const map = {}
    for (const row of rows) {
      const cardId = String(row.legacy_card_id || row.task_id || '').slice(0, 64)
      if (!cardId) continue
      map[cardId] = Number(row.deleted_at) || 0
    }
    return map
  } catch {
    return {}
  }
}

/** 卡片 id（legacy_card_id 或 task_id）→ task_id；找不到返回空串。 */
function taskIdOfCard(db, cardId) {
  if (!cardId) return ''
  const row = db
    .prepare('SELECT task_id FROM tasks WHERE legacy_card_id = ? OR task_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(cardId, cardId)
  return row ? row.task_id : ''
}


/**
 * 命令接口 HTTP 适配器（与 DSH webServer 解耦，便于单测）。
 *
 * 路由（全部在 API_PREFIX 下）：
 *   GET  /board                     看板投影（只读）
 *   GET  /tasks                     任务列表
 *   GET  /tasks/:id                 单任务 + 需求版本
 *   GET  /tasks/:id/events          事件流
 *   GET  /tasks/:id/tree            串/并联树状态
 *   POST /projects                  注册身份映射
 *   POST /projects/:id/rebind       目录移动后重绑
 *   POST /projects/:id/aliases      添加项目别名（归口纠正）
 *   POST /ingress                   通用需求入口（source/channel 区分来源）
 *   GET  /ingress/history           归口历史（原文 / 判定方式 / 落到哪个工作区）
 *   GET  /ingress/model             归口模型选择（空 = 跟随宿主默认）
 *   PATCH /ingress/model            设置/清除归口模型
 *   POST /ingress/message           外部渠道逐条消息（按来源+会话攒批，静默冷却后合并）
 *   GET  /ingress/coalesce          合并冷却配置 + 正在攒的批次
 *   PATCH /ingress/coalesce         设置冷却时长（毫秒）
 *   POST /ingress/coalesce/flush    立即结算所有已过冷却的批次
 *   GET  /ingress/batches/:id       批次明细（每条原文 + 落卡回执）
 *   GET  /ingress/receipts          入口回执（哪条外部消息落到哪张卡）
 *   GET  /ingress/pending           待确认队列（原文、来源、候选、置信度）
 *   POST /ingress/pending/:id/confirm  一键落卡（可带 projectId 指定候选）
 *   POST /ingress/pending/:id/reject   驳回到队列外
 *   GET  /sources                   来源清单 + 各渠道用量
 *   PATCH /sources/:key             渠道配置（enabled / createMode，返回旧值可回退）
 *   GET  /skills                    技能绑定索引（全局 / 各工作区解析结果 / 卡片覆盖）
 *   PUT  /skills/global             全局技能（有序）
 *   GET  /skills/candidates         本机已安装技能候选（用户级：~/.dsh/skills、~/.agents/skills；扫描失败返回空）
 *   PUT  /workspaces/:id/skills     工作区技能绑定（有序，返回旧值可回退）
 *   GET  /workspace-aliases         工作区显示别名（按归一化路径）
 *   PUT  /workspace-aliases         设置/清除工作区显示别名（空值 = 回退登记标题）
 *   GET  /session-claims            会话归属声明（会话 → 工作区）
 *   PUT  /session-claims            迁移会话（含日志与执行目录，migrateFiles=false 可只改归属）
 *   PUT  /tasks/:id/skills          卡片覆盖（有序；空数组 = 跟随工作区）
 *   GET  /tasks/:id/skills          某张卡最终执行技能（覆盖 > 工作区 > 祖先 > 全局）
 *   POST /tasks                     建卡
 *   POST /tasks/:id/enqueue         入队
 *   POST /tasks/:id/claim           领取（租约 + 项目锁）
 *   POST /tasks/:id/heartbeat       续租
 *   POST /tasks/:id/acknowledge     本轮执行确认已接收的需求版本（assignmentId/fence/owner）
 *   POST /tasks/:id/append          追加要求（需求版本 +1）
 *   POST /tasks/:id/complete        提交报告（progress/waiting/ready/blocked/failed/dropped）
 *   POST /tasks/:id/verify          人工验收（pass → done / reject → todo；fromActive 支持运行中直验）
 *   POST /tasks/:id/column          看板列适配（DEPRECATED：done 翻译成 verify(pass)，不直写状态）
 *   POST /tasks/:id/request-info    结构化提问（→ waiting/answer，必须带 options）
 *   POST /questions/:id/answer      回答结构化问题（→ 追加需求并恢复 queued）
 *   POST /tasks/:id/move            归口纠正（整棵子树换项目）
 *   POST /tasks/:id/release         主动释放（→ queued）
 *   POST /tasks/:id/cancel          取消
 *   PATCH /tasks/:id/meta           修改标题/备注/优先级/计划时间
 *   POST /tasks/:id/reopen          重开已结束任务
 *   POST /tasks/:id/bind-session    把会话绑到当前派工
 *   POST /tasks/:id/launch-report   会话启动回执（成功/投递失败）
 *   GET  /diagnostics/llm           模型注入点体检（只读，不调模型）
 *   POST /diagnostics/llm-probe     最小实验：一次真实结构化判定调用
 */
export function createHttpHandler({
  db,
  ctx = null,
  logger = console,
  onIngressResult = null,
  onTaskCommand = null,
  notifyTest = null,
  now = () => Date.now(),
  memoriesRoot = null,
  source = 'hub',
  workspacesHome = null,
  workspaceManager = null,
  experienceManager = null,
  executionMonitor = null,
  launchTask = null,
  createWorkspace = null
}) {
  return async function handler(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      /* 记住本次请求的真实 origin：提炼完成后要把候选转发给记忆插件的
       * 建议队列，而中枢拿不到 webServer 的监听端口。请求自带的 Host 头
       * 是唯一可靠来源（换端口、反代都跟着走）。 */
      if (experienceManager && typeof experienceManager.noteOrigin === 'function') {
        experienceManager.noteOrigin(req)
      }
      if (!url.pathname.startsWith(API_PREFIX)) {
        sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: '未知路由' })
        return
      }
      const parts = url.pathname.slice(API_PREFIX.length).split('/').filter(Boolean)
      const method = (req.method || 'GET').toUpperCase()

      if(parts[0]==='experience') {
        if(!experienceManager) throw new HubError('EXPERIENCE_UNAVAILABLE',503,'经验审核服务未加载，请重启并检查中枢插件')
        if(method==='GET' && parts.length===1) {
          experienceManager.tick()
          sendJson(res,200,{ok:true,...experienceManager.list()});return
        }
        if(method==='POST' && parts.length===2 && parts[1]==='settings') {
          const body=await readJson(req)
          sendJson(res,200,{ok:true,...experienceManager.setEnabled(body.autoEnabled)});return
        }
        // 某个工作区已确认的 KEY 记忆：大脑页「待确认记忆」面板里替代掉
        // 原来的三个摆设控件，直接显示这个工作区已经攒下了哪些长期记忆。
        if(method==='GET' && parts.length===3 && parts[1]==='key') {
          sendJson(res,200,{ok:true,...experienceManager.keyOf(parts[2])});return
        }
        if(method==='POST' && parts.length===3 && parts[1]==='tasks') {
          const job=experienceManager.enqueue(parts[2],'manual')
          experienceManager.tick()
          sendJson(res,202,{ok:true,job});return
        }
        // 按工作区提炼：大脑页右键某个工作区时调用。原料是它整棵子树的会话 +
        // 日志，产出本工作区与母级工作区的 KEY 建议。
        if(method==='POST' && parts.length===3 && parts[1]==='workspaces') {
          const job=experienceManager.enqueueWorkspace(parts[2],'manual')
          experienceManager.tick()
          sendJson(res,202,{ok:true,job});return
        }
        if(method==='POST' && parts.length===3 && parts[1]==='proposals') {
          const result=await experienceManager.review(parts[2],await readJson(req))
          sendJson(res,200,{ok:true,...result});return
        }
      }

      if (parts[0] === 'workspaces' && parts.length === 3 && parts[2] === 'check-session' && method === 'POST') {
        if (!workspaceManager) throw new HubError('WORKSPACE_SERVICE_UNAVAILABLE',503,'宿主工作区服务不可用')
        const body = await readJson(req)
        await ensureWorkspaceRow(workspaceManager, parts[1])
        workspaceManager.assertSession(parts[1],body.sessionId)
        sendJson(res,200,{ok:true})
        return
      }

      if (parts[0] === 'workspaces' && parts.length === 1 && method === 'GET') {
        if (!workspaceManager) throw new HubError('WORKSPACE_SERVICE_UNAVAILABLE',503,'宿主工作区服务不可用')
        /* 只返回当前快照，同步放后台：全量 sync 会逐个 stat/递归扫描，49 个节点
         * 实测 49 秒，而脑图每 10 秒轮询一次。放在请求路径里会把串行队列堵死，
         * 后续拖拽请求排在队尾回不来（2026-11-29 实测：拖两个会话都没反应）。 */
        sendJson(res,200,{ok:true,...workspaceManager.snapshotFast()})
        return
      }
      /* 孤儿登记清理（目录已消失、0 会话、且另有存活同名条目）。
       * GET  = 只列出候选（安全，随时可看）
       * POST = 真删，走宿主 registry.delete（内存与落盘同时改，运行期也生效）
       * 判据全部在 workspaceManager.listOrphanRegistrations() 里，见其注释。 */
      if (parts[0] === 'workspaces' && parts.length === 2 && parts[1] === 'orphans') {
        if (!workspaceManager) throw new HubError('WORKSPACE_SERVICE_UNAVAILABLE',503,'宿主工作区服务不可用')
        if (method === 'GET') {
          sendJson(res,200,{ok:true,orphans:workspaceManager.listOrphanRegistrations()})
          return
        }
        if (method === 'POST') {
          const body = await readJson(req)
          const result = await workspaceManager.pruneOrphanRegistrations({ apply: body.apply === true })
          sendJson(res,200,{ok:true,...result})
          return
        }
      }
      if (parts[0] === 'workspaces' && parts.length === 3 && method === 'POST' && ['parent','locate','identity','permission'].includes(parts[2])) {
        if (!workspaceManager) throw new HubError('WORKSPACE_SERVICE_UNAVAILABLE',503,'宿主工作区服务不可用')
        const body = await readJson(req)
        // 身份卡：一句话职责说明（「你负责管理当前工作区下的所有文件…」）。
        // 存在中枢自己的库里、随 workspaces.json 投影给记忆插件每轮注入。
        if (parts[2] === 'identity') {
          sendJson(res,200,{ok:true,...workspaceManager.setIdentity(parts[1],body.identity ?? '')})
          return
        }
        // 默认对话权限：这个工作区开新会话时套用的 permission 预设，
        // 空 = 跟随母工作区。看板建会话时读它来决定要不要发 /permission。
        if (parts[2] === 'permission') {
          sendJson(res,200,{ok:true,...workspaceManager.setDefaultPermission(parts[1],body.permission ?? '')})
          return
        }
        const result = parts[2] === 'parent'
          ? await workspaceManager.setParent(parts[1],body.parentWorkspaceId ?? null,body.expectedRevision,{ moveOnDisk: body.moveOnDisk !== false, migrateMemory: body.migrateMemory !== false })
          : await workspaceManager.relocate(parts[1],body.path,body.expectedRevision)
        sendJson(res,200,{ok:true,...result})
        return
      }

      if (method === 'POST' && parts[0] === 'diagnostics' && parts[1] === 'notify' && parts.length === 2) {
        const body = await readJson(req)
        if (typeof notifyTest !== 'function') {
          sendJson(res, 503, { ok: false, error: '通知测试未接线' })
          return
        }
        sendJson(res, 200, { ok: true, ...(await notifyTest(String((body && body.text) || '中枢通知测试'))) })
        return
      }

      if (method === 'GET' && parts[0] === 'diagnostics' && parts[1] === 'llm' && parts.length === 2) {
        sendJson(res, 200, { ok: true, ...inspectLlmInjection(ctx) })
        return
      }

      if (method === 'GET' && parts[0] === 'diagnostics' && parts[1] === 'executions' && parts.length === 2) {
        sendJson(res, 200, { ok: true, monitor: 'host-quiescence-v1', available: !!executionMonitor,
          observations: db.prepare(`SELECT o.*,t.title,t.state AS task_state FROM execution_observations o
            JOIN tasks t ON t.task_id=o.task_id ORDER BY o.observed_at DESC LIMIT 100`).all() })
        return
      }

      if (method === 'POST' && parts[0] === 'diagnostics' && parts[1] === 'llm-probe' && parts.length === 2) {
        const body = await readJson(req)
        const result = await probeAttribution(ctx, body)
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      if (method === 'GET' && parts[0] === 'board' && parts.length === 1) {
        ledger.sweepExpiredLeases(db, now())
        const result = projectBoard(db, {
          mode: url.searchParams.get('mode') || undefined,
          projectId: url.searchParams.get('projectId') || undefined,
          limit: intOrUndefined(url.searchParams.get('limit')),
          since: intOrUndefined(url.searchParams.get('since')),
          // 回收站类界面才需要看到已删除的卡；默认不返回。
          includeDeleted: url.searchParams.get('includeDeleted') === '1'
        })
        sendJson(res, 200, { ok: true, source, ...result })
        return
      }

      if (method === 'GET' && parts[0] === 'tasks' && parts.length === 1) {
        const states = url.searchParams.get('state')
        const result = ledger.listTasks(db, {
          projectId: url.searchParams.get('projectId') || undefined,
          workspaceId: url.searchParams.get('workspaceId') || undefined,
          state: states ? states.split(',').filter(Boolean) : undefined,
          limit: intOrUndefined(url.searchParams.get('limit'))
        })
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      if (method === 'GET' && parts[0] === 'tasks' && parts[1] && parts.length === 2) {
        sendJson(res, 200, {
          ok: true,
          task: ledger.getTask(db, parts[1]),
          assignment: activeAssignment(db, parts[1]),
          question: ledger.getOpenQuestion(db, parts[1]),
          requirements: ledger.listRequirements(db, parts[1])
        })
        return
      }

      if (method === 'GET' && parts[0] === 'tasks' && parts[1] && parts[2] === 'events') {
        sendJson(res, 200, { ok: true, events: ledger.listEvents(db, parts[1], intOrUndefined(url.searchParams.get('limit'))) })
        return
      }

      if (method === 'GET' && parts[0] === 'tasks' && parts[1] && parts[2] === 'tree') {
        sendJson(res, 200, { ok: true, ...ledger.treeStatus(db, parts[1]) })
        return
      }

      if (method === 'GET' && parts[0] === 'projects' && parts.length === 1) {
        sendJson(res, 200, { ok: true, projects: listProjects(db) })
        return
      }

      if (method === 'GET' && parts[0] === 'projects' && parts[1] && parts[2] === 'aliases') {
        sendJson(res, 200, { ok: true, aliases: listProjectAliases(db, parts[1]) })
        return
      }

      if (method === 'POST' && parts[0] === 'projects' && parts[1] && parts[2] === 'aliases') {
        const body = await readJson(req)
        const result = addProjectAlias(db, {
          projectId: parts[1],
          alias: body.alias,
          actor: body.actor,
          now: now()
        })
        sendJson(res, 201, { ok: true, ...result })
        return
      }

      if (method === 'PATCH' && parts[0] === 'tasks' && parts[1] && parts[2] === 'meta') {
        const body = await readJson(req)
        const result = ledger.updateTaskMeta(db, {
          taskId: parts[1],
          title: body.title,
          note: body.note,
          priority: body.priority,
          scheduleAt: body.scheduleAt,
          // 旧板卡片配置：只写展示字段，不动状态。
          mode: body.mode,
          acpAgent: body.acpAgent,
          modelProvider: body.modelProvider,
          modelId: body.modelId,
          modelEffort: body.modelEffort,
          launchedAt: body.launchedAt,
          launchError: body.launchError,
          forkAtSeq: body.forkAtSeq,
          forkSourceSessionId: body.forkSourceSessionId,
          forkSourceStepId: body.forkSourceStepId,
          forkSourceNode: body.forkSourceNode,
          forkSourceIndex: body.forkSourceIndex,
          forkSourceAfterSeq: body.forkSourceAfterSeq,
          actor: body.actor,
          expectedRevision: intOrUndefined(body.expectedRevision),
          idempotencyKey: body.idempotencyKey,
          now: now()
        })
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      if (method === 'POST' && parts[0] === 'tasks' && parts[1] && parts[2] === 'requirements' && parts[3] && parts[4] === 'error') {
        const body = await readJson(req)
        const result = ledger.markRequirementError(db, {
          taskId: parts[1],
          requirementId: parts[3],
          message: body.message ?? body.error,
          actor: body.actor,
          now: now()
        })
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      if (method === 'POST' && parts[0] === 'projects' && parts.length === 1) {
        const body = await readJson(req)
        if (workspaceManager) {
          await workspaceManager.sync()
          const node = workspaceManager.rows().find(w => w.workspace_id === body.workspaceId || JSON.parse(w.native_ids).includes(body.workspaceId))
          if (node) {
            body.workspaceId = node.workspace_id
            body.rootPath = node.path
            /* 只在调用方没给父级时才回落到中枢当前记录。无条件覆盖会把
             * 「新建子工作区」这类显式带父级的注册静默退回顶层：客户端传了
             * parentWorkspaceId，这里却被 node.parent_id(null) 顶掉。 */
            if (body.parentWorkspaceId === undefined) body.parentWorkspaceId = node.parent_id
          }
        }
        const project = registerProject(db, {
          workspaceId: body.workspaceId,
          rootPath: body.rootPath,
          title: body.title,
          parentWorkspaceId: body.parentWorkspaceId ?? null,
          registrationKey: body.registrationKey ?? null,
          gitRemote: body.gitRemote ?? null,
          memoriesRoot,
          now: now()
        })
        /* registerProject 只维护 projects 表，画布读的是 workspace_nodes.parent_id。
         * 显式父级要在这里一并落到工作区节点，否则 /projects 看着「带父级」，
         * 中枢快照里仍是顶层。失败不阻断注册，客户端随后还会调 /parent。 */
        let parentApplied = false
        let parentError = null
        if (workspaceManager && body.parentWorkspaceId !== undefined) {
          const row = workspaceManager.rows().find(w => w.workspace_id === body.workspaceId)
          if (row && (row.parent_id || null) !== (body.parentWorkspaceId ?? null)) {
            try {
              /* 注册接口只写层级，不搬目录：/projects 是「登记」语义，用户没有
               * 在画布上拖拽，静默移动磁盘会让人找不到自己的文件夹。 */
              await workspaceManager.setParent(row.workspace_id, body.parentWorkspaceId ?? null, row.revision, { moveOnDisk: false })
              parentApplied = true
            } catch (error) {
              parentError = error?.message || String(error)
            }
          } else if (row) {
            parentApplied = true
          }
        }
        sendJson(res, 201, { ok: true, project, parentApplied, parentError })
        return
      }

      if (method === 'POST' && parts[0] === 'projects' && parts[1] && parts[2] === 'rebind') {
        const body = await readJson(req)
        const managed = workspaceManager?.rows().find(w => w.project_id === parts[1])
        if (managed) {
          const result = await workspaceManager.relocate(managed.workspace_id,body.newRootPath,body.expectedRevision)
          sendJson(res,200,{ok:true,...result})
          return
        }
        const result = rebindProjectPath(db, {
          projectId: parts[1],
          newRootPath: body.newRootPath,
          gitRemote: body.gitRemote ?? null,
          memoriesRoot,
          reason: body.reason ?? 'path-change',
          now: now()
        })
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      if (method === 'GET' && parts[0] === 'ingress' && parts[1] === 'history' && parts.length === 2) {
        sendJson(res, 200, { ok: true, history: listAttributionHistory(db, { limit: intOrUndefined(url.searchParams.get('limit')) }) })
        return
      }

      /* 归口模型：留空跟随宿主默认；只影响 /ingress 的归属判定。 */
      if (parts[0] === 'ingress' && parts[1] === 'model' && parts.length === 2 && (method === 'GET' || method === 'PATCH')) {
        if (method === 'PATCH') {
          const body = await readJson(req)
          const selection = setIngressModel(db, body)
          sendJson(res, 200, { ok: true, selection, ...ingressModelInfo(db, ctx) })
          return
        }
        sendJson(res, 200, { ok: true, ...ingressModelInfo(db, ctx) })
        return
      }

      if (method === 'GET' && parts[0] === 'ingress' && parts[1] === 'trace' && parts[2] && parts.length === 3) {
        const trace = getIngressTrace(decodeURIComponent(parts[2]))
        if (!trace) {
          sendJson(res, 404, { ok: false, error: { code: 'TRACE_NOT_FOUND', message: '未找到该请求的归口轨迹' } })
          return
        }
        sendJson(res, 200, { ok: true, trace })
        return
      }

      if (method === 'POST' && parts[0] === 'ingress' && parts.length === 1) {
        const body = await readJson(req, MAX_UPLOAD_BODY_BYTES)
        const traceId = normalizeTraceId(body.requestId || body.traceId || req.headers['x-ingress-trace-id'])
        if (traceId) createIngressTrace(traceId, { textPreview: body.text })
        /* 带文件任务选择「新建工作区并放入文件」：先建目录登记工作区并写入文件，再走显式落卡。 */
        let createdWorkspaceInfo = null
        let placedFilesResult = null
        if (body.createWorkspace && typeof body.createWorkspace === 'object' && !body.projectId && !body.workspaceId) {
          const explicitCreate = body.createWorkspace.explicit === true
          const hasFiles = hasTaskFiles(body.text, body.attachments) || (Array.isArray(body.uploadedFiles) && body.uploadedFiles.length > 0)
          if (!explicitCreate && !hasFiles) {
            throw new HubError('FILES_REQUIRED', 400, '只有携带文件的任务才允许通过中枢新建工作区')
          }
          if (typeof createWorkspace !== 'function') {
            throw new HubError('WORKSPACE_CREATE_UNAVAILABLE', 503, '宿主新建工作区能力不可用')
          }
          const created = await createWorkspace({
            path: body.createWorkspace.path,
            title: body.createWorkspace.title,
            parentWorkspaceId: body.createWorkspace.parentWorkspaceId || ''
          })
          if (!created || !created.ok || !created.path) {
            throw new HubError('WORKSPACE_CREATE_FAILED', 409, (created && created.error) || '新建工作区失败')
          }
          let targetProjectId = created.projectId || ''
          if (!targetProjectId && created.workspaceId) {
            const p = registerProject(db, {
              workspaceId: created.workspaceId,
              rootPath: created.path,
              title: created.title,
              parentWorkspaceId: body.createWorkspace.parentWorkspaceId || null,
              memoriesRoot,
              now: now()
            })
            targetProjectId = p.projectId
          }
          if (!targetProjectId) throw new HubError('WORKSPACE_CREATE_FAILED', 500, '工作区创建成功但未获取到项目身份')
          placedFilesResult = placeFilesIntoWorkspace(created.path, {
            text: body.text,
            attachments: body.attachments,
            uploadedFiles: body.uploadedFiles
          })
          body.projectId = targetProjectId
          createdWorkspaceInfo = { ...created, projectId: targetProjectId }
          if (placedFilesResult.placed.length) {
            const lines = placedFilesResult.placed.map((f) => `- ${f.name}（${f.path}）`).join('\n')
            body.text = `${String(body.text || '').trim()}\n\n[已放入工作区的文件]\n${lines}`
          }
        }
        /* 归口交给模型：给它各工作区最近接过的需求做画像，判得准直接落卡。
         * 追加/串并联已有目标卡时不调模型，项目由目标卡本身限定。
         * 模型不可用时保持原规则归口，不让入口因模型故障而不可用。 */
        let attribution = null
        let attributionRoute = null
        let modelError = ''
        if (!body.projectId && !body.workspaceId && !body.targetTaskId && String(body.text || '').trim()) {
          reconcileSessionClaims(db, { now: now() })
          const contextSource = normalizeSourceKey(body.source ?? body.channel ?? 'direct')
          const recentMessages = db.prepare("SELECT text FROM ingress_pending WHERE source = ? AND sender = ? ORDER BY created_at DESC LIMIT 6")
            .all(contextSource, body.sender || '').reverse().map((row) => row.text)
          const disconnect = new AbortController()
          const onClose = () => {
            if (!res.writableEnded) disconnect.abort(new Error('CLIENT_DISCONNECTED'))
          }
          res.once?.('close', onClose)
          let judged
          try {
            judged = await attributeWithModel(db, ctx, body.text, {
              source: contextSource,
              sender: body.sender || '',
              username: body.username || '',
              memoriesRoot,
              recentMessages,
              signal: disconnect.signal,
              onProgress: traceId ? (stage, patch) => pushTraceStep(traceId, stage, patch) : null
            })
          } finally {
            res.off?.('close', onClose)
          }
          if (judged.ok) {
            attribution = judged.attribution
            attributionRoute = judged.route
          } else {
            modelError = String(judged.error || '模型没有返回结果').slice(0, 200)
            if (traceId) {
              pushTraceStep(traceId, 'checking_rules', {
                label: '规则回落校验',
                detail: `模型未生效（${modelError.slice(0, 80)}），改走规则归口`,
                stepStatus: 'active'
              })
            }
            logger.warn?.(`[dsh-super-hub] 归口模型未生效，回落到规则：${modelError}`)
          }
        } else if (traceId && (body.projectId || body.workspaceId || body.targetTaskId)) {
          pushTraceStep(traceId, 'checking_rules', {
            label: '按显式目标校验',
            detail: body.targetTaskId ? `已指定目标任务 ${body.targetTaskId}` : `已指定工作区 ${body.projectId || body.workspaceId}`,
            stepStatus: 'active'
          })
        }
        /* 追问：仅 auto 渠道且模型置信度达标时允许直投已有会话；confirm 渠道或低置信度须进待确认队列。 */
        const reqSource = normalizeSourceKey(body.source ?? body.channel ?? 'direct')
        const reqChannel = getSource(db, reqSource)
        const allowDirectAsk = reqChannel?.createMode === 'auto'
        const askConfident = Number(attribution?.confidence || 0) >= MODEL_AUTO_CONFIDENCE
        if (allowDirectAsk && askConfident && attribution && attribution.action === 'ask' && attribution.targetTaskId) {
          const row = db.prepare('SELECT task_id, project_id, requirement_version FROM tasks WHERE task_id = ?').get(attribution.targetTaskId)
          if (row) {
            const delivery = await deliverRequirement(db, ctx, {
              taskId: row.task_id,
              text: body.text,
              requirementVersion: row.requirement_version,
              now: now()
            }).catch((error) => ({ delivered: false, reason: String((error && error.message) || error) }))
            const task = ledger.getTask(db, row.task_id)
            const project = listProjects(db).find((item) => item.projectId === row.project_id) || null
            try {
              recordAttribution(db, {
                text: body.text,
                source: reqSource,
                decidedBy: 'model',
                chosenProjectId: row.project_id,
                confidence: attribution.confidence,
                reason: attribution.reason || '追问已有任务',
                taskId: row.task_id,
                modelProvider: attributionRoute?.provider || '',
                model: attributionRoute?.model || '',
                now: now()
              })
            } catch { /* 历史记账失败不阻断追问投递 */ }
            if (traceId) {
              pushTraceStep(traceId, 'dispatched', {
                status: 'done',
                stepStatus: 'done',
                label: '已追问到会话',
                detail: (project && (project.title || project.rootPath)) || (task && task.title) || '',
                summary: {
                  action: 'ask',
                  projectTitle: (project && (project.title || project.rootPath)) || '',
                  taskTitle: (task && task.title) || '',
                  taskId: (task && task.id) || '',
                  sessionId: (delivery && delivery.sessionId) || (task && (task.assignmentSessionId || task.sessionId)) || '',
                  confidence: attribution.confidence ?? null,
                  reason: attribution.reason || ''
                }
              })
            }
            sendJson(res, 200, {
              ok: true,
              task,
              project,
              source: reqChannel || { key: reqSource },
              delivery,
              delivered: delivery,
              decision: {
                action: 'ask',
                confidence: attribution.confidence,
                attribution: { by: 'model', confidence: attribution.confidence, reason: attribution.reason || '' }
              }
            })
            return
          }
        }

        /* 微信回 yes / no：直接处理该来源最新待确认项，不再产生新需求。 */
        const quick = quickPendingCommand(db, {
          source: normalizeSourceKey(body.source ?? body.channel ?? 'direct'),
          sender: body.sender,
          text: body.text,
          now: now()
        })
        if (quick) {
          if (typeof onIngressResult === 'function') {
            try { onIngressResult(quick, body) } catch { /* 通知失败不影响指令 */ }
          }
          sendJson(res, 200, { ok: true, ...quick })
          return
        }
        let result
        try {
          /* 落卡用的模型与推理强度：中枢输入框里的选择直接落到卡片上，
           * 启动时由 launcher 的 agentOptionsOf 取出来用。
           * 优先用请求体显式给的值；没给就沿用「归口模型」那套选择
           * （界面上的模型/强度就是这个，中枢判定落卡走同一个设定）。
           * 都为空则跟随宿主默认模型 / 模型自己的默认档位。 */
          const savedRoute = getIngressModel(db) || {}
          const modelProvider = String(body.modelProvider || savedRoute.provider || '').trim()
          const modelId = String(body.modelId || savedRoute.model || '').trim()
          const modelEffort = String(body.modelEffort || savedRoute.effort || '').trim()
          result = ingestRequirement(db, {
            text: body.text,
            source: body.source ?? body.channel ?? 'direct',
            sourceLabel: body.sourceLabel,
            sender: body.sender,
            actor: body.actor,
            attachments: Array.isArray(body.attachments) ? body.attachments : undefined,
            projectId: body.projectId,
            workspaceId: body.workspaceId,
            targetTaskId: body.targetTaskId,
            intent: body.intent,
            title: body.title,
            enqueue: body.enqueue,
            sourceRef: body.sourceRef,
            idempotencyKey: body.idempotencyKey ?? req.headers['idempotency-key'],
            modelProvider: modelProvider || undefined,
            modelId: modelId || undefined,
            modelEffort: modelEffort || undefined,
            attribution,
            attributionRoute,
            now: now()
          })
        } catch (error) {
          /* 模型失败导致的规则歧义，要把原因带回界面，别让人以为规则就是全部。 */
          if (modelError && error && error.details) error.details.modelError = modelError
          if (traceId) {
            const isAmbig = error && (error.code === 'WORKSPACE_AMBIGUOUS' || error.code === 'NO_PROJECTS' || error.status === 409)
            pushTraceStep(traceId, isAmbig ? 'candidates_ready' : 'error', {
              status: isAmbig ? 'ambiguous' : 'error',
              stepStatus: isAmbig ? 'done' : 'error',
              label: isAmbig ? '待确认候选' : '归口失败',
              detail: String((error && error.message) || error).slice(0, 140),
              message: String((error && error.message) || error).slice(0, 140),
              summary: isAmbig && error && error.details ? {
                candidates: error.details.candidates || [],
                attribution: error.details.attribution || null,
                modelError: modelError || ''
              } : null,
              error: isAmbig ? '' : String((error && error.message) || error)
            })
          }
          throw error
        }
        if (traceId) {
          const act = (result && result.decision && result.decision.action) || (result && result.pending ? 'pending' : 'new')
          pushTraceStep(traceId, result && result.pending ? 'candidates_ready' : 'dispatched', {
            status: result && result.pending ? 'ambiguous' : 'done',
            stepStatus: 'done',
            label: result && result.pending ? '已入待确认队列' : (act === 'append' ? '已追加到会话' : '已落卡派工'),
            detail: result && result.project ? (result.project.title || result.project.rootPath || '') : (result && result.task ? result.task.title || '' : ''),
            summary: {
              action: act,
              projectTitle: (result && result.project && (result.project.title || result.project.rootPath)) || '',
              taskTitle: (result && result.task && result.task.title) || '',
              taskId: (result && result.task && result.task.id) || '',
              sessionId: (result && result.task && (result.task.assignmentSessionId || result.task.sessionId)) || '',
              confidence: (result && result.decision && result.decision.confidence) ?? null,
              reason: (result && result.decision && result.decision.attribution && result.decision.attribution.reason) || ''
            }
          })
        }
        /* 追加到已有卡片时，直接把这句话投进那张卡的会话。 */
        if (result.task && result.decision && result.decision.action === 'append') {
          try {
            result.delivery = await deliverRequirement(db, ctx, { taskId: result.task.id, text: body.text, requirementVersion: result.task.requirementVersion, now: now() })
          } catch (error) {
            result.delivery = { delivered: false, reason: String((error && error.message) || error) }
          }
        }
        /* 进了待确认队列：202 表示已收下但还没有建卡。 */
        if (typeof onIngressResult === 'function') {
          try { onIngressResult(result, body) } catch { /* 通知失败不影响入站 */ }
        }
        if (createdWorkspaceInfo) result.createdWorkspace = createdWorkspaceInfo
        if (placedFilesResult) result.placedFiles = placedFilesResult
        sendJson(res, result.pending ? 202 : result.created ? 201 : 200, { ok: true, ...result })
        return
      }

      // 外部渠道逐条消息：按来源+会话攒批，静默冷却后才合并成一条需求。
      if (method === 'POST' && parts[0] === 'ingress' && parts[1] === 'message' && parts.length === 2) {
        const body = await readJson(req)
        const result = appendMessage(db, { ...body, now: now() })
        sendJson(res, 202, { ok: true, ...result })
        return
      }

      // 合并配置 + 正在攒的批次。
      if (method === 'GET' && parts[0] === 'ingress' && parts[1] === 'coalesce' && parts.length === 2) {
        try {
          /* 打开页面时顺手结算已过冷却的批次，不依赖后台计时器还活着。 */
          flushDue(db, { now: now() })
        } catch (error) {
          /* 结算失败不影响读配置 */
        }
        sendJson(res, 200, { ok: true, ...getCoalesceConfig(db), ...listOpenBatches(db, { limit: intOrUndefined(url.searchParams.get('limit')) }) })
        return
      }

      if (method === 'PATCH' && parts[0] === 'ingress' && parts[1] === 'coalesce' && parts.length === 2) {
        const body = await readJson(req)
        sendJson(res, 200, { ok: true, ...setCoalesceConfig(db, { cooldownMs: body.cooldownMs, now: now() }) })
        return
      }

      if (method === 'POST' && parts[0] === 'ingress' && parts[1] === 'coalesce' && parts[2] === 'flush') {
        const body = await readJson(req)
        sendJson(res, 200, { ok: true, ...flushDue(db, { now: Number.isFinite(body.now) ? body.now : now() }) })
        return
      }

      if (method === 'GET' && parts[0] === 'ingress' && parts[1] === 'batches' && parts[2]) {
        sendJson(res, 200, { ok: true, ...batchDetail(db, parts[2]) })
        return
      }

      // 待确认队列：异步渠道没人守着界面，落库比浮层可靠。
      if (method === 'GET' && parts[0] === 'ingress' && parts[1] === 'pending' && parts.length === 2) {
        try {
          flushDue(db, { now: now() })
        } catch (error) {
          /* 结算失败不影响读队列 */
        }
        sendJson(res, 200, {
          ok: true,
          ...listPending(db, { status: url.searchParams.get('status'), limit: intOrUndefined(url.searchParams.get('limit')) })
        })
        return
      }

      if (method === 'POST' && parts[0] === 'ingress' && parts[1] === 'pending' && parts[3] && parts.length === 4) {
        const id = Number(parts[2])
        if (!Number.isFinite(id)) throw new HubError('VALIDATION', 400, '待确认项 id 必须是数字')
        const body = await readJson(req, MAX_UPLOAD_BODY_BYTES)
        const action = parts[3] === 'confirm' ? 'confirm'
          : parts[3] === 'reject' ? 'reject'
            : parts[3] === 'dismiss' ? 'dismiss'
              : ''
        if (!action) throw new HubError('VALIDATION', 400, '只支持 confirm / reject / dismiss')
        let createdWorkspaceInfo = null
        let placedFilesResult = null
        let resolvedProjectId = body.projectId
        let resolvedTargetTaskId = body.targetTaskId
        let resolvedIntent = body.intent
        const targetSessionId = String(body.targetSessionId || '').trim()
        if (action === 'confirm' && (body.createWorkspace || body.newWorkspace === true)) {
          const pendingRow = db.prepare('SELECT * FROM ingress_pending WHERE pending_id = ?').get(id)
          if (!pendingRow) throw new HubError('PENDING_NOT_FOUND', 404, '待确认项不存在', { id })
          let pCmd = {}
          let pCands = []
          try { pCmd = JSON.parse(pendingRow.command_json || '{}') || {} } catch { pCmd = {} }
          try { pCands = JSON.parse(pendingRow.candidates || '[]') || [] } catch { pCands = [] }
          const suggested = pCands.find((c) => c && c.kind === 'new-workspace') || null
          const reqWs = body.createWorkspace && typeof body.createWorkspace === 'object' ? body.createWorkspace : {}
          const targetPath = String(reqWs.path || (suggested && suggested.path) || '').trim()
          const targetTitle = String(reqWs.title || (suggested && suggested.title) || '').trim()
          const targetParent = String(reqWs.parentWorkspaceId || (suggested && suggested.parentWorkspaceId) || '').trim()
          const explicitCreate = reqWs.explicit === true
          const hasFiles = hasTaskFiles(pendingRow.text, pCmd.attachments) || (Array.isArray(body.uploadedFiles) && body.uploadedFiles.length > 0)
          if (!explicitCreate && !hasFiles) {
            throw new HubError('FILES_REQUIRED', 400, '只有携带文件的任务才允许通过中枢新建工作区')
          }
          if (!targetPath) {
            throw new HubError('VALIDATION', 400, '缺少新建工作区目录路径')
          }
          if (typeof createWorkspace !== 'function') {
            throw new HubError('WORKSPACE_CREATE_UNAVAILABLE', 503, '宿主新建工作区能力不可用')
          }
          const created = await createWorkspace({
            path: targetPath,
            title: targetTitle,
            parentWorkspaceId: targetParent
          })
          if (!created || !created.ok || !created.path) {
            throw new HubError('WORKSPACE_CREATE_FAILED', 409, (created && created.error) || '新建工作区失败')
          }
          let pid = created.projectId || ''
          if (!pid && created.workspaceId) {
            const p = registerProject(db, {
              workspaceId: created.workspaceId,
              rootPath: created.path,
              title: created.title,
              parentWorkspaceId: targetParent || null,
              memoriesRoot,
              now: now()
            })
            pid = p.projectId
          }
          if (!pid) throw new HubError('WORKSPACE_CREATE_FAILED', 500, '工作区创建成功但未获取到项目身份')
          placedFilesResult = placeFilesIntoWorkspace(created.path, {
            text: pendingRow.text,
            attachments: pCmd.attachments,
            uploadedFiles: body.uploadedFiles
          })
          if (placedFilesResult.placed.length) {
            const lines = placedFilesResult.placed.map((f) => `- ${f.name}（${f.path}）`).join('\n')
            const updatedText = `${String(pendingRow.text || '').trim()}\n\n[已放入工作区的文件]\n${lines}`
            db.prepare('UPDATE ingress_pending SET text = ? WHERE pending_id = ?').run(updatedText, id)
          }
          resolvedProjectId = pid
          createdWorkspaceInfo = { ...created, projectId: pid }
        }
        /* 若自定义选择器指定了已有会话 targetSessionId，优先复用该会话已绑定的活跃卡做 append；
         * 若该会话尚无中枢卡，则在确认建卡后直绑该会话并投递消息，不另开空白会话。 */
        let directDeliverSession = ''
        if (action === 'confirm' && targetSessionId && !resolvedTargetTaskId && !createdWorkspaceInfo) {
          const existingTask = db.prepare(
            `SELECT t.task_id, t.project_id
               FROM tasks t
              WHERE t.state <> 'done' AND COALESCE(t.deleted_at, 0) = 0
                AND (t.assignment_session_id = ? OR EXISTS (
                  SELECT 1 FROM assignments a WHERE a.task_id = t.task_id AND a.session_id = ?
                ))
              ORDER BY t.updated_at DESC
              LIMIT 1`
          ).get(targetSessionId, targetSessionId)
          if (existingTask && (!resolvedProjectId || existingTask.project_id === resolvedProjectId)) {
            resolvedTargetTaskId = existingTask.task_id
            resolvedProjectId = existingTask.project_id
            resolvedIntent = resolvedIntent || 'append'
          } else {
            directDeliverSession = targetSessionId
          }
        }
        const result = resolvePending(db, {
          id,
          action,
          projectId: resolvedProjectId,
          targetTaskId: resolvedTargetTaskId,
          intent: resolvedIntent,
          note: body.note,
          now: now()
        })
        if (createdWorkspaceInfo) result.createdWorkspace = createdWorkspaceInfo
        if (placedFilesResult) result.placedFiles = placedFilesResult
        if (result.task && directDeliverSession) {
          /* 将新落卡直接绑定到用户选中的已有会话，并立刻投递正文进入该会话。 */
          db.prepare('UPDATE tasks SET assignment_session_id = ?, updated_at = ? WHERE task_id = ?')
            .run(directDeliverSession, now(), result.task.id)
          result.task.assignmentSessionId = directDeliverSession
          try {
            result.delivery = await deliverRequirement(db, ctx, {
              taskId: result.task.id,
              text: result.pending && result.pending.text,
              now: now()
            })
          } catch (error) {
            result.delivery = { delivered: false, sessionId: directDeliverSession, reason: String((error && error.message) || error) }
          }
        } else if (result.task && result.decision && result.decision.action === 'append') {
          try {
            result.delivery = await deliverRequirement(db, ctx, {
              taskId: result.task.id,
              text: result.pending && result.pending.text,
              now: now()
            })
          } catch (error) {
            result.delivery = { delivered: false, reason: String((error && error.message) || error) }
          }
        }
        /* 新建卡的情况要立刻启动，和微信回编号确认保持一致。
         * 若已直投到用户指定的已有会话（directDeliverSession），不再额外 launchTask 建重复会话。 */
        const createdNew = result.task && !directDeliverSession && (!result.decision || result.decision.action !== 'append')
        if (createdNew && body.deferLaunch === true) {
          result.launch = { ok: false, deferred: true }
        } else if (createdNew && launchTask && result.task.id) {
          try {
            const launched = await launchTask({ taskId: result.task.id, source: 'pending-confirm' })
            result.launch = launched && launched.ok
              ? { ok: true, sessionId: launched.sessionId || '' }
              : { ok: false, error: String((launched && launched.error) || '启动失败') }
          } catch (error) {
            result.launch = { ok: false, error: String((error && error.message) || error) }
          }
        }
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      // 工作区 → 微信来源映射：Host 侧工具按会话 cwd 决定能读哪些会话。
      if (parts[0] === 'workspace-sources' && parts.length === 1) {
        if (method === 'GET') {
          let map = {}
          try {
            const raw = db.prepare("SELECT value FROM meta WHERE key = 'workspace_sources'").get()
            map = raw ? JSON.parse(raw.value) : {}
          } catch { map = {} }
          sendJson(res, 200, { ok: true, map: map && typeof map === 'object' && !Array.isArray(map) ? map : {} })
          return
        }
        if (method === 'PUT') {
          const body = await readJson(req)
          const map = body && body.map && typeof body.map === 'object' && !Array.isArray(body.map) ? body.map : {}
          db.prepare("INSERT INTO meta(key, value) VALUES('workspace_sources', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(map))
          sendJson(res, 200, { ok: true })
          return
        }
      }

      // 微信转发忽略表：由脑图来源页写入，Host 侧的微信转发在投递前读取。
      if (parts[0] === 'ingress' && parts[1] === 'ignored' && parts.length === 2) {
        if (method === 'GET') {
          let items = []
          try {
            const raw = db.prepare("SELECT value FROM meta WHERE key = 'ingress_ignored_sources'").get()
            items = raw ? JSON.parse(raw.value) : []
          } catch { items = [] }
          sendJson(res, 200, { ok: true, items: Array.isArray(items) ? items : [] })
          return
        }
        if (method === 'PUT') {
          const body = await readJson(req)
          const items = (Array.isArray(body.items) ? body.items : []).map(String).filter(Boolean).slice(0, 500)
          db.prepare("INSERT INTO meta(key, value) VALUES('ingress_ignored_sources', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(items))
          sendJson(res, 200, { ok: true, items })
          return
        }
      }

      /* 已删除的卡片（跨端共享）。
       *
       * 为什么放中枢：脑图原来把「删除哪张卡」只记在浏览器 localStorage，
       * 中枢没有硬删除接口（/cancel 只是把任务停回 queued）。结果是同一条记录
       * 在脑图里看不见、在手机端照常出现，两边「待执行/已执行」的数字永远差一条。
       *
       * 存储形状：{ "<cardId>": <删除时刻 ms> }。带时间戳是为了让「卡后来被重新
       * 跑过（launchedAt 变新）」自动重新出现，不会永久埋掉——这条语义必须保留，
       * 否则误删就再也救不回来。
       *
       * 合并而不是覆盖：脑图 PUT 时可能只是补一条，读的那端可能已经删过别的卡。
       */
      if (parts[0] === 'dismissed-cards' && parts.length === 1) {
        if (method === 'GET') {
          sendJson(res, 200, { ok: true, dismissed: readDismissedCards(db) })
          return
        }
        /* 兼容层（2026-12-03 起）：这个接口以前写 meta 里的一张独立表，
         * 中枢自己（定时扫描/claim/看板）完全不认它，删除是否生效全看各端
         * 有没有自觉先 /cancel。现在删除落在 tasks.deleted_at 上，这里改成
         * 转发到同一列，老客户端不用改也能删对。 */
        if (method === 'PUT' || method === 'POST') {
          const body = await readJson(req)
          const incoming = body && body.dismissed && typeof body.dismissed === 'object' && !Array.isArray(body.dismissed)
            ? body.dismissed : {}
          const stamp = now()
          let applied = 0
          for (const [cardId, at] of Object.entries(incoming)) {
            if (!cardId || cardId.length > 64) continue
            const taskId = taskIdOfCard(db, cardId)
            if (!taskId) continue // 孤儿标记：任务早没了，忽略
            const value = Number(at)
            /* 值可能是时间戳，也可能是早期路径写下的布尔 1（不是时刻）。
             * 布尔值按「就是现在」处理，避免落成 1970 年的时间戳。 */
            const deletedAt = Number.isFinite(value) && value > 1e12 ? value : stamp
            const changed = db
              .prepare('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE task_id = ? AND deleted_at = 0')
              .run(deletedAt, stamp, taskId)
            if (changed.changes) applied += 1
          }
          sendJson(res, 200, { ok: true, applied, dismissed: readDismissedCards(db) })
          return
        }
        if (method === 'DELETE') {
          /* 取消删除标记（「恢复这张卡」）。
           * 删除只是「列表里别再显示」，撤销就是把 deleted_at 清掉。
           * 注意：不恢复 schedule_at——那是删除时没动过的，恢复也不该替人定时。 */
          const body = await readJson(req)
          const cardId = String((body && body.cardId) || '')
          const taskId = taskIdOfCard(db, cardId)
          if (taskId) {
            db.prepare('UPDATE tasks SET deleted_at = 0, updated_at = ? WHERE task_id = ?').run(now(), taskId)
            db.prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'epoch'").run()
          }
          sendJson(res, 200, { ok: true, dismissed: readDismissedCards(db) })
          return
        }
      }

      // 来源登记：看板用它把 channel 显示成中文名，也能查各渠道用量。
      if (method === 'GET' && parts[0] === 'sources' && parts.length === 1) {
        sendJson(res, 200, { ok: true, sources: listSources(db) })
        return
      }

      // 准入开关 + 建卡模式：都对下一次投递立即生效；返回旧值便于回退。
      if (method === 'PATCH' && parts[0] === 'sources' && parts[1] && parts.length === 2) {
        const body = await readJson(req)
        const result = patchSource(db, {
          key: parts[1],
          enabled: body.enabled,
          createMode: body.createMode,
          now: now()
        })
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      // 技能绑定索引：工作区解析结果由中枢算好，客户端只负责显示与编辑。
      if (method === 'GET' && parts[0] === 'skills' && parts.length === 1) {
        sendJson(res, 200, { ok: true, ...skillIndex(db, { home: workspacesHome || dshHome() }) })
        return
      }

      // 本机技能候选：只扫 ~/.dsh/skills 与 ~/.agents/skills，失败时返回空列表而不是报错。
      if (method === 'GET' && parts[0] === 'skills' && parts[1] === 'candidates' && parts.length === 2) {
        sendJson(res, 200, { ok: true, ...scanSkillCandidates(db) })
        return
      }

      // 全局技能：母层没有绑定时用它。
      if (method === 'PUT' && parts[0] === 'skills' && parts[1] === 'global' && parts.length === 2) {
        const body = await readJson(req)
        const result = setBindings(db, { scope: 'global', skills: body.skills, now: now() })
        sendJson(res, 200, { ok: true, scope: 'global', ...result })
        return
      }

      // 工作区技能：顺序即优先级；空数组 = 本层不绑定，回到继承。
      if (method === 'PUT' && parts[0] === 'workspaces' && parts[2] === 'skills' && parts.length === 3) {
        const body = await readJson(req)
        const result = setWorkspaceSkills(db, {
          workspaceId: parts[1],
          skills: body.skills,
          home: workspacesHome || dshHome(),
          now: now()
        })
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      // 工作区显示别名：按路径映射，存在中枢侧，不碰宿主的工作区登记表。
      if (method === 'GET' && parts[0] === 'workspace-aliases' && parts.length === 1) {
        sendJson(res, 200, { ok: true, ...listWorkspaceAliases(db) })
        return
      }

      /* 改名 = 真的重命名文件夹，名称不再单独存成别名。
       * 别名优先级高于宿主标题，留着它会让画布显示一个磁盘上不存在的名字，
       * 正是「脑图名 ≠ 文件夹名」的根源，所以这里直接落盘并清掉历史别名。 */
      if (method === 'PUT' && parts[0] === 'workspace-aliases' && parts.length === 1) {
        const body = await readJson(req)
        if (!workspaceManager) throw new HubError('WORKSPACE_SERVICE_UNAVAILABLE', 503, '宿主工作区服务不可用')
        const name = String(body.alias == null ? '' : body.alias).trim()
        const result = name
          ? await workspaceManager.renameByPath(body.path, name)
          : setWorkspaceAlias(db, { path: body.path, alias: '', now: now() })
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      // 会话归属：默认连日志与执行目录一起迁移（migrateFiles=false 可只改归属）。
      if (method === 'GET' && parts[0] === 'session-claims' && parts.length === 1) {
        sendJson(res, 200, { ok: true, ...listSessionClaims(db) })
        return
      }

      if (method === 'PUT' && parts[0] === 'session-claims' && parts.length === 1) {
        const body = await readJson(req)
        if(workspaceManager) {
          /* 不能在请求路径里 await 全量 sync：那是一次几十秒的目录扫描，拖拽
           * 会因此看起来"毫无反应"。用内存里已有的节点判断即可，顺带把同步放后台。 */
          workspaceManager.kickSync()
          const agent=workspaceManager.agents?.get(body.sessionId)
          if(agent?.status==='running')throw new HubError('SESSION_BUSY',423,'会话正在运行，结束后再迁移')
          if(workspaceManager.activity && (await workspaceManager.activity(body.sessionId)).length)throw new HubError('SESSION_BUSY',423,'会话仍有后台活动，结束后再迁移')
          const target=workspaceManager.rows().find(n=>n.workspace_id===body.workspaceId || JSON.parse(n.native_ids).includes(body.workspaceId))
          if(!target)throw new HubError('WORKSPACE_NOT_FOUND',409,'目标工作区还没登记到中枢，请等一秒再拖一次（正在后台同步）')
          body.workspaceId=target.workspace_id
        }
        /* 真迁移：先把会话日志搬到目标工作区（改写首帧 cwd）并同步宿主登记，
         * 再写归属声明。顺序不能反：文件没搬成就不该改归属，否则会话留在旧目录。
         * migrateFiles=false 可只改归属（给特殊场景留后路）。 */
        let migration = null
        if (workspaceManager && body.migrateFiles !== false && body.workspaceId) {
          migration = await workspaceManager.migrateSessionToWorkspace(body.sessionId, body.workspaceId)
        }
        const result = setSessionClaim(db, {
          sessionId: body.sessionId,
          workspaceId: body.workspaceId,
          previousWorkspaceId: body.previousWorkspaceId,
          now: now()
        })
        if (migration) result.claim = { ...result.claim, migrated: !!migration.moved }
        if (workspaceManager && typeof workspaceManager.publish === 'function') workspaceManager.publish()
        sendJson(res, 200, { ok: true, ...result, migration })
        return
      }

      // 卡片覆盖：空数组即清除覆盖，回到跟随工作区。
      if (method === 'PUT' && parts[0] === 'tasks' && parts[2] === 'skills' && parts.length === 3) {
        const body = await readJson(req)
        const result = setTaskSkills(db, { taskId: parts[1], skills: body.skills, now: now() })
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      // 一张卡最终用哪些技能：覆盖 > 本层 > 最近祖先 > 全局。
      if (method === 'GET' && parts[0] === 'tasks' && parts[2] === 'skills' && parts.length === 3) {
        const result = resolveTaskSkills(db, { taskId: parts[1], home: workspacesHome || dshHome() })
        sendJson(res, 200, { ok: true, taskId: parts[1], ...result })
        return
      }

      // 入口回执查询：按来源/卡片查「这条需求从哪来」。
      if (method === 'GET' && parts[0] === 'ingress' && parts[1] === 'receipts' && parts.length === 2) {
        const limit = intOrUndefined(url.searchParams.get('limit')) ?? 50
        const where = []
        const args = []
        const sourceParam = url.searchParams.get('source') || url.searchParams.get('channel')
        if (sourceParam) {
          where.push('r.source = ?')
          args.push(normalizeSourceKey(sourceParam))
        }
        if (url.searchParams.get('taskId')) {
          where.push('r.task_id = ?')
          args.push(String(url.searchParams.get('taskId')))
        }
        const rows = db
          .prepare(
            `SELECT r.source, r.external_id, r.task_id, r.sender, r.batch_id, r.created_at,
                    (SELECT COUNT(*) FROM thread_batch_items i WHERE i.batch_id = r.batch_id) AS batch_items,
                    t.title AS task_title, t.legacy_card_id, t.state AS task_state
               FROM ingress_receipts r
               LEFT JOIN tasks t ON t.task_id = r.task_id
               ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
               ORDER BY r.created_at DESC, r.source LIMIT ?`
          )
          .all(...args, Math.min(Math.max(limit, 1), 500))
        sendJson(res, 200, {
          ok: true,
          receipts: rows.map((row) => ({
            source: row.source,
            externalId: row.external_id,
            taskId: row.task_id,
            /* 由消息合并而来时给出批次和原始条数，界面能回查“由哪几条组成”。 */
            batchId: row.batch_id || '',
            batchItems: Number(row.batch_items) || 0,
            /* 一并给出卡片信息，界面不用再逐个查任务。 */
            taskTitle: row.task_title || '',
            legacyCardId: row.legacy_card_id || '',
            taskState: row.task_state || '',
            sender: row.sender,
            createdAt: row.created_at
          }))
        })
        return
      }

      if (method === 'POST' && parts[0] === 'questions' && parts[1] && parts[2] === 'answer' && parts.length === 3) {
        const body = await readJson(req)
        const result = ledger.answerQuestion(db, {
          questionId: parts[1],
          optionId: body.optionId,
          answerText: body.answerText ?? body.text,
          actor: body.actor,
          idempotencyKey: body.idempotencyKey ?? req.headers['idempotency-key']
        })
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      if (method === 'POST' && parts[0] === 'tasks' && parts.length === 1) {
        const body = await readJson(req)
        const result = ledger.createTask(db, {
          projectId: body.projectId,
          title: body.title,
          note: body.note,
          requirement: body.requirement,
          source: body.source,
          sourceRef: body.sourceRef,
          enqueue: Boolean(body.enqueue),
          parentTaskId: body.parentTaskId,
          relation: body.relation,
          priority: intOrUndefined(body.priority),
          scheduleAt: intOrUndefined(body.scheduleAt),
          // 旧看板兼容：客户端卡 id、落列与列内锚点。
          legacyCardId: body.legacyCardId,
          boardColumn: body.boardColumn,
          beforeTaskId: body.beforeTaskId,
          boardOrder: Number.isFinite(Number(body.boardOrder)) ? Number(body.boardOrder) : undefined,
          sessionId: body.sessionId,
          mode: body.mode,
          acpAgent: body.acpAgent,
          modelProvider: body.modelProvider,
          modelId: body.modelId,
          modelEffort: body.modelEffort,
          launchedAt: intOrUndefined(body.launchedAt),
          launchError: body.launchError,
          forkAtSeq: intOrUndefined(body.forkAtSeq),
          forkSourceSessionId: body.forkSourceSessionId,
          forkSourceStepId: body.forkSourceStepId,
          forkSourceNode: body.forkSourceNode,
          forkSourceIndex: intOrUndefined(body.forkSourceIndex),
          forkSourceAfterSeq: intOrUndefined(body.forkSourceAfterSeq),
          actor: body.actor,
          idempotencyKey: body.idempotencyKey,
          now: now()
        })
        // 直接建在完成列：补一次归档，不绕过 done 只能由命令写入的约定。
        if (body.boardColumn === 'done' && result.task && result.task.state !== 'done') {
          const archived = ledger.verifyTask(db, {
            taskId: result.task.id,
            decision: 'pass',
            verifier: body.actor ? String(body.actor) : 'board',
            note: '创建于完成列',
            now: now()
          })
          sendJson(res, 201, { ok: true, ...archived, created: result.task })
          return
        }
        sendJson(res, 201, { ok: true, ...result })
        return
      }

      if (method === 'POST' && parts[0] === 'tasks' && parts[1] && parts[2]) {
        const body = await readJson(req)
        if (parts[2] === 'claim') await executionMonitor?.run()
        const common = {
          taskId: parts[1],
          actor: body.actor,
          expectedRevision: intOrUndefined(body.expectedRevision),
          idempotencyKey: body.idempotencyKey,
          now: now()
        }
        let result
        switch (parts[2]) {
          case 'delivery-receipt':
            result = ledger.recordTaskInputDelivery(db, { ...common, sessionId: body.sessionId,
              requirementVersion: body.requirementVersion, requestId: body.requestId })
            break
          case 'enqueue':
            result = ledger.enqueueTask(db, { ...common, scheduleAt: intOrUndefined(body.scheduleAt) })
            break
          case 'claim':
            if (workspaceManager) await ensureWorkspaceRow(workspaceManager, ledger.getTask(db, parts[1]).workspaceId)
            result = ledger.claimTask(db, {
              ...common,
              leaseMs: intOrUndefined(body.leaseMs),
              sessionId: body.sessionId
            })
            break
          case 'heartbeat':
            result = ledger.heartbeatTask(db, { ...common, fence: body.fence, leaseMs: intOrUndefined(body.leaseMs) })
            break
          case 'acknowledge':
            result = ledger.acknowledgeTaskInput(db, {
              ...common, fence: body.fence, assignmentId: body.assignmentId,
              requirementVersion: intOrUndefined(body.requirementVersion)
            })
            break
          case 'append':
            /* 只记账，不在这里投递。
             * ⚠️ 两个调用方语义不同：
             *  ① 看板追问框（hubSaveBrainFollow）：它自己会直接把话送进会话，
             *     这里再投一次就会**重复**，用户会看到自己发了两遍；
             *  ② 微信回编号确认「追加到某张卡」：那条链在 ingress 内部走
             *     resolvePending，需要 index.js 那边补投递。
             * 所以投递责任放在调用方，这个 HTTP 命令保持纯记账。
             * 2026-11-30 一度在这里加过 deliverRequirement，会造成追问框重复发送，已撤。 */
            result = ledger.appendRequirement(db, {
              ...common,
              text: body.text,
              sourceRef: body.sourceRef
            })
            break
          case 'complete':
            result = ledger.completeTask(db, {
              ...common,
              fence: body.fence,
              assignmentId: body.assignmentId,
              report: body.report,
              outcome: body.outcome,
              summary: body.summary,
              reasonText: body.reasonText ?? body.reason,
              reasonCode: body.reasonCode,
              artifacts: body.artifacts,
              evidence: body.evidence,
              processedRequirementVersion: intOrUndefined(body.processedRequirementVersion)
            })
            break
          case 'verify':
            result = ledger.verifyTask(db, {
              ...common,
              decision: body.decision,
              verifier: body.verifier,
              note: body.note,
              fromActive: Boolean(body.fromActive)
            })
            break
          case 'column':
            result = ledger.moveToColumn(db, {
              ...common,
              column: body.column,
              verifier: body.verifier,
              note: body.note
            })
            break
          case 'order':
            // 纯展示顺序：同列重排只发这一条命令，不触发任何状态翻译。
            result = ledger.setBoardOrder(db, {
              taskId: parts[1],
              column: body.column,
              beforeTaskId: body.beforeTaskId
            })
            break
          case 'request-info':
            result = ledger.requestInfo(db, {
              ...common,
              question: body.question ?? body.reason,
              options: body.options,
              allowCustom: body.allowCustom,
              reason: body.reason
            })
            break
          case 'move':
            result = ledger.moveTask(db, {
              ...common,
              targetProjectId: body.targetProjectId,
              reason: body.reason
            })
            break
          case 'release':
            result = ledger.releaseTask(db, { ...common, fence: body.fence, reason: body.reason })
            break
          case 'reopen':
            result = ledger.reopenTask(db, {
              ...common,
              reason: body.reason,
              enqueue: Boolean(body.enqueue)
            })
            break
          case 'bind-session':
            if (workspaceManager) {
              const task = ledger.getTask(db,parts[1])
              await ensureWorkspaceRow(workspaceManager, task.workspaceId)
              if (workspaceManager.rows().some(w => w.workspace_id === task.workspaceId)) workspaceManager.assertSession(task.workspaceId,body.sessionId)
            }
            result = ledger.bindSessionTask(db, {
              ...common,
              sessionId: body.sessionId,
              assignmentId: body.assignmentId
            })
            break
          case 'launch-report':
            if (workspaceManager && body.sessionId && body.status !== 'degraded' && body.ok !== false) {
              const task = ledger.getTask(db,parts[1])
              await ensureWorkspaceRow(workspaceManager, task.workspaceId)
              if (workspaceManager.rows().some(w => w.workspace_id === task.workspaceId)) workspaceManager.assertSession(task.workspaceId,body.sessionId)
            }
            result = ledger.launchReport(db, {
              ...common,
              assignmentId: body.assignmentId,
              sessionId: body.sessionId,
              status: body.status,
              ok: body.ok,
              launchedAt: intOrUndefined(body.launchedAt),
              error: body.error
            })
            break
          case 'cancel':
            result = ledger.cancelTask(db, { ...common, reason: body.reason })
            break
          /* 软删除（2026-12-03）：删除是任务的属性，不再是各端各自的隐藏表。
           * restore 保留：删除只是「列表里别再显示」，重新运行或显式恢复都要能回来。 */
          case 'delete':
            result = ledger.deleteTask(db, { ...common, reason: body.reason })
            break
          case 'restore':
            result = ledger.restoreTask(db, { ...common })
            break
          default:
            sendJson(res, 404, { ok: false, code: 'UNKNOWN_COMMAND', message: `未知命令 ${parts[2]}` })
            return
        }
        if (typeof onTaskCommand === 'function') {
          try { onTaskCommand(parts[1], parts[2], result, body) } catch { /* 通知失败不影响命令 */ }
        }
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: '未知路由或方法' })
    } catch (error) {
      if (error instanceof HubError) {
        sendJson(res, error.status, { ok: false, code: error.code, message: error.message, ...error.details })
        return
      }
      logger.warn?.(`[dsh-super-hub] 请求失败: ${String((error && error.stack) || error)}`)
      const message = String((error && error.message) || error || '内部错误').slice(0, 300)
      sendJson(res, 500, { ok: false, code: 'INTERNAL', message: '内部错误：' + message })
    }
  }
}
