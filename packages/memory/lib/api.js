/**
 * dsh-memory-evolve — Web GUI API.
 *
 * Serves the settings-panel data for the web half: the pending suggestion
 * queue (with approve/reject operations), the runtime-config view/update,
 * and the badge count. Registered dynamically through `ctx.inject` on the
 * `httpServer` service, so the plugin loads harmlessly on surfaces without
 * it (e.g. the TUI).
 *
 * Routes (prefix `/memory-evolve`):
 *   GET  /api/badge                        → { count }
 *   GET  /api/suggestions                  → { entries }
 *   POST /api/suggestions/enqueue         { entries, source } → report
 *   POST /api/suggestions/approve         { indices }     → report
 *   POST /api/suggestions/reject          { indices }     → report
 *   POST /api/suggestions/archive         { indices }     → report
 *   GET  /api/archive                      → { entries }
 *   POST /api/archive/promote            { target, match } → outcome
 *   POST /api/archive/delete             { target, match } → outcome
 *   POST /api/memory/key   { sessionId, content } → key-track add outcome
 *   POST /api/memory/delete { sessionId, target, match } → exact per-entry delete outcome
 *   POST /api/memory/archive { target, match } → main-track entry → archive file (memory/user)
 *   POST /api/suggestions/approve-all                      → report
 *   POST /api/suggestions/reject-all                       → report
 *   GET  /api/config                       → { config }
 *   POST /api/config                      { patch }       → { config }
 *
 * Zero runtime dependencies (node:http only).
 *
 * @module dsh-memory-evolve/api
 */

import { URL } from 'node:url'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { translate, getLocale, MISC2_DICT } from './i18n.js'

/** Translate through MISC2_DICT in the active host locale. */
const apit = (key, params) => translate(MISC2_DICT, key, params, getLocale())
import { approveSuggestions, archiveSuggestions, enqueueSuggestion, findSimilarMemoryEntries, promoteArchived, rejectSuggestions } from './review.js'
import { RUNTIME_KEYS, gitBranch, gitBranchList } from './index.js'
import { applyMemoryMigration, logMigration, planMemoryMigration } from './memory-migrate.js'
import { memoryBinding, memoryDirectoryOfWorkspace, memorySuggestionAgent, workspaceTitleOf } from './workspace-binding.js'
import { buildMemoryFiles } from './memory-tab.js'

/** Read the JSON request body (capped). */
async function readBody(req, maxBytes = 64 * 1024) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) throw new Error('body too large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Error('invalid JSON body')
  }
}

/** DSH 桌面端页面的 Origin（自定义 scheme，见 sameOriginGuard 注释）。 */
const DESKTOP_ORIGIN = 'dsh-app://app'
/** 桌面端页面的 Referer 前缀。 */
const DESKTOP_REFERER_PREFIX = 'dsh-app://app/'

/**
 * Referer 是否可信（仅在 Origin 被宿主删掉时使用）。
 * @param {string} referer - 请求的 referer 头。
 * @param {string} host - 请求的 host 头。
 * @returns {boolean} 桌面端页面或与 Host 同源时为 true。
 */
function isTrustedReferer(referer, host) {
  if (referer.startsWith(DESKTOP_REFERER_PREFIX)) return true
  try {
    return new URL(referer).host === host
  } catch {
    return false
  }
}

/**
 * 同源校验（保护本地写端点）：要求 Content-Type 精确为 JSON 媒体类型
 * （子串匹配会放过 text/plain;charset=json 之类，CodeX 复审 P1-5）；
 * 写操作要求请求来自本部署自己的 UI。返回错误文案或 null。
 *
 * 判定顺序（与宿主 `isTrustedApiRequest` 的模型一致：Origin 只是附带的
 * 同源检查，真正凭证是 SameSite=Strict 的签名 cookie）：
 *
 * 1. Origin 存在：必须与 Host 同源，或为桌面端 scheme。跨站直接拒绝。
 * 2. Origin 缺失：先看宿主 Connection 的准入结论（`admit`）。DSH 桌面端把
 *    UI 装在 `dsh-app://app` 自定义 scheme 下，页面请求经主进程
 *    `forwardWebRequest` 转发，该函数**主动删除 origin 头**（它自己已用
 *    `origin !== 'dsh-app://app'` 拦过跨站），于是插件侧恒缺 Origin。
 *    这类请求带的是主进程注入的 `dsh-auth-*` 签名 cookie——Connection 的
 *    `admit()` 正是用 `browserAuth.isAuthenticated` 验它，而该 cookie 是
 *    `HttpOnly; SameSite=Strict`，跨站页面既读不到也带不上，无法伪造。
 * 3. Connection 服务不可用（headless bundle / 测试）：退回 Referer 兜底，
 *    Referer 以 `dsh-app://app/` 开头或与 Host 同源即放行。
 *
 * @param {object} req - Node 请求对象（读 headers）。
 * @param {object} body - 已解析的 JSON 体。
 * @param {object} [connection] - 宿主 Connection 服务（可选，见上）。
 * @returns {string|null} 错误文案，或 null 表示放行。
 */
export function sameOriginGuard(req, body, connection) {
  const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    return '请求必须为 application/json'
  }
  const host = String(req.headers.host ?? '')
  const origin = String(req.headers.origin ?? '')
  if (origin !== '') {
    if (origin !== DESKTOP_ORIGIN) {
      let originHost = ''
      try {
        originHost = new URL(origin).host
      } catch {
        return '跨站请求已拒绝'
      }
      if (originHost !== host) return '跨站请求已拒绝'
    }
  } else if (!passesWithoutOrigin(req, connection)) {
    return '缺少 Origin 头，已拒绝（更新必须由 Web UI 发起）'
  }
  if (body === undefined || body === null || typeof body !== 'object' || Array.isArray(body)) {
    return '请求体必须是 JSON 对象'
  }
  return null
}

/**
 * Origin 缺失时的准入判定（见 sameOriginGuard 的 2/3 步）。
 * @param {object} req - Node 请求对象。
 * @param {object} [connection] - 宿主 Connection 服务。
 * @returns {boolean} 是否放行。
 */
function passesWithoutOrigin(req, connection) {
  // 宿主 Connection 在：用它自己的准入结论（验签名 cookie + Host 围栏）。
  if (connection && typeof connection.requestRejection === 'function') {
    try {
      // 已认证的浏览器/桌面端请求返回 undefined，其余返回 401/403。
      return connection.requestRejection(req) === undefined
    } catch {
      // 服务处于异常状态时不放行，交给下面的 Referer 兜底判断。
    }
  }
  const referer = String(req.headers.referer ?? '')
  return referer !== '' && isTrustedReferer(referer, String(req.headers.host ?? ''))
}

/** Send a JSON response with the given status. */
function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(text)
}

/** Parse `indices` from a request body; throws on invalid shapes. */
function parseIndices(body) {
  const raw = body?.indices
  if (!Array.isArray(raw) || raw.length === 0 || raw.some((n) => !Number.isInteger(n) || n < 1)) {
    throw new Error('indices must be a non-empty array of positive integers')
  }
  return raw
}

/** Resolve the session cwd from a request body (required for key-track ops). */
function resolveSessionCwd(body, deps) {
  const sessionId = String(body?.sessionId ?? '')
  const cwd = deps.resolveCwd?.(sessionId)
  if (!cwd) throw new Error('无法定位项目记忆：会话没有工作目录')
  return cwd
}

/**
 * Build the agent shape for a project-track write from the request body.
 *
 * Project-track endpoints used to accept only `sessionId` and resolve the
 * target through the session's cwd. That leaves callers which know the
 * WORKSPACE but not a session (the central hub's brain panel, which lists
 * KEY entries per workspace) unable to edit anything: they have a
 * workspaceId, and cwd-prefix matching would either fail or pick the wrong
 * workspace when several share a parent directory.
 *
 * `workspaceId` is pinned via `memoryWorkspaceId`, which memoryBinding
 * consults BEFORE any cwd matching —so the write always lands in the
 * requested workspace. `cwd` is still passed through because some code
 * paths (git branch tagging) read it opportunistically.
 *
 * Returns `undefined` when the body carries neither, letting each caller
 * keep its own error message for the "cannot locate" case.
 */
function projectAgentFrom(body, deps) {
  const workspaceId = String(body?.workspaceId ?? '').trim()
  if (workspaceId !== '') {
    return { memoryWorkspaceId: workspaceId, session: { header: { cwd: '' } } }
  }
  const cwd = deps.resolveCwd?.(String(body?.sessionId ?? ''))
  return cwd ? { session: { header: { cwd } } } : undefined
}

/**
 * Install the web API.
 * @param {object} ctx - a context with the `httpServer` service.
 * @param {object} deps - { store, archive, queue, getRuntime, updateRuntime }.
 * @returns {() => void} the httpServer registration disposer.
 */
export function installApi(ctx, deps) {
  const { store, archive, queue, getRuntime, updateRuntime } = deps
  const getSyncOps = () => (typeof deps.syncOps === 'function' ? deps.syncOps() : deps.syncOps)
  // 宿主 Connection 服务（可选）：桌面端请求经 forwardWebRequest 转发时
  // Origin 被删，靠它的 admit() 验主进程注入的签名 cookie 来判定可信。
  // headless bundle / 测试没有该服务，sameOriginGuard 退回 Referer 兜底。
  // 惰性解析（每次请求取一次）：connection 由别的插件提供，注册顺序不保证。
  const resolveConnection = typeof deps.resolveConnection === 'function'
    ? deps.resolveConnection
    : () => deps.connection ?? null

  /**
   * 组装搬迁预演所需的输入：旧目录按「上一个工作区 ID」解析，新目录按
   * 「当前工作区 ID」解析，会话事件走只读持久化。cwd 在迁移后不变，所以
   * 涓よ竟閮戒笉鑳介潬 cwd 鎺ㄦ柇銆?
   */
  const buildMigrationPlan = async (body) => {
    /** 统一的失败形状：`{ ok:false, ... }`，两个路由都直接当响应体发出去。 */
    const fail = (code, error, extra) => ({ ok: false, code, error, ...extra })
    const sessionId = String(body?.sessionId ?? '').trim()
    if (sessionId === '') return { ok: false, plan: fail('bad-request', 'sessionId 不能为空') }
    const fromWorkspaceId = String(body?.fromWorkspaceId ?? '').trim()
    const toWorkspaceId = String(body?.toWorkspaceId ?? '').trim()
    if (fromWorkspaceId === '' || toWorkspaceId === '') {
      return { ok: false, plan: fail('bad-request', 'fromWorkspaceId 与 toWorkspaceId 都要给') }
    }
    if (fromWorkspaceId === toWorkspaceId) {
      return { ok: false, plan: fail('same-workspace', '新旧工作区相同，无需搬迁') }
    }
    const fromDir = memoryDirectoryOfWorkspace(fromWorkspaceId)
    const toDir = memoryDirectoryOfWorkspace(toWorkspaceId)
    if (!fromDir || !toDir) {
      return { ok: false, plan: fail('workspace-not-found', '工作区未在中枢登记，无法定位记忆目录') }
    }
    // 没有原始事件通道时无法判断归属，如实拒绝（不猜、不整目录搬）。
    if (typeof deps.readEvents !== 'function') {
      return { ok: false, plan: fail('no-event-source', '宿主未提供会话事件读取通道，无法判断哪些记忆属于该会话') }
    }
    const events = await deps.readEvents(sessionId)
    const plan = planMemoryMigration({
      sessionId,
      fromDir,
      toDir,
      events,
      fromTitle: workspaceTitleOf(fromWorkspaceId),
      toTitle: workspaceTitleOf(toWorkspaceId),
    })
    if (plan.ok !== true) return { ok: false, plan }
    // events 只在本进程内传给 apply 用，绝不进 HTTP 响应：那是整个会话的
    // 原始事件，比搬迁结果大几个数量级，也含与搬迁无关的对话内容。
    return { ok: true, plan, events }
  }

  const handler = async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname
    const segments = path.split('/').filter(Boolean)
    try {
      if (req.method === 'POST' && path === '/memory-evolve/api/migrate/plan') {
        // 会话迁到别的工作区后，预演「这个会话写过的记忆」有多少条还留在旧
        // 目录。只读，不改任何文件——客户端拿到结果弹确认框。
        const body = await readBody(req)
        const built = await buildMigrationPlan(body)
        if (built.ok !== true) { sendJson(res, 400, built.plan); return }
        sendJson(res, 200, built.plan)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/migrate/apply') {
        // 用户在确认框里点了「搬迁」才走这里：把预演里的条目从旧目录移到新
        // 目录。必须带 plan 阶段的 only 列表（不传则搬全部非重复条目）。
        const body = await readBody(req)
        const built = await buildMigrationPlan(body)
        if (built.ok !== true) { sendJson(res, 400, built.plan); return }
        const { plan, events } = built
        const result = applyMemoryMigration({
          sessionId: plan.sessionId,
          fromDir: plan.fromDir,
          toDir: plan.toDir,
          fromTitle: plan.fromTitle,
          toTitle: plan.toTitle,
          events,
          only: Array.isArray(body?.only) ? body.only : undefined,
        })
        logMigration(deps.config.memoryDir, result)
        sendJson(res, 200, { ...result, plan: { total: plan.total, tracks: plan.tracks.map((t) => ({ track: t.track, matched: t.matched })) } })
        return
      }
      if (req.method === 'GET' && path === '/memory-evolve/api/badge') {
        const all = queue.read()
        const suggestions = all.filter((entry) => !entry.target.startsWith('todo-')).length
        const update = deps.updateOps ? await deps.updateOps.badgeUpdate() : 0
        sendJson(res, 200, { count: suggestions, suggestions, todoSuggestions: 0, skills: 0, update })
        return
      }
      // 鈥斺€?鐗堟湰妫€娴嬩笌鏇存柊锛坙ib/update.js锛屼竴鏈燂級鈥斺€?
      if (req.method === 'GET' && path === '/memory-evolve/api/update/status') {
        // 状态查询：?force=1 强制重检（「检查更新」按钮）；普通调用走
        // 24h 缂撳瓨/30min 澶辫触閫€閬匡紙Web UI 鎸傝浇鏃惰Е鍙戯級銆?
        if (!deps.updateOps) { sendJson(res, 422, { ok: false, code: 'unsupported', error: '版本检测模块未装配' }); return }
        try {
          const force = url.searchParams.get('force') === '1'
          const state = await deps.updateOps.status(force)
          // DTO 白名单：内部字段（repoPath/remoteUrl/headSha/latestSha 等）
          // 涓嶅鍙戯紙CodeX 澶嶅 P1-5锛夈€?
          sendJson(res, 200, {
            ok: true,
            status: state.status,
            latestTag: state.latestTag ?? null,
            localTag: state.localTag ?? null,
            noteCode: state.noteCode ?? '',
            lastSuccessAt: state.lastSuccessAt ?? null,
            lastAttemptAt: state.lastAttemptAt ?? null,
            lastError: state.lastError ? { kind: state.lastError.kind, message: state.lastError.message } : null,
            restartRequired: state.restartRequired === true,
            lastUpdated: state.lastUpdated ? { tag: state.lastUpdated.tag, at: state.lastUpdated.at, notes: state.lastUpdated.notes ?? '' } : null,
          })
        } catch {
          sendJson(res, 503, { ok: false, code: 'error', error: '版本检测服务内部错误' })
        }
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/update') {
        // 鎵嬪姩鏇存柊锛氬繀椤绘惡甯︾敤鎴风湅鍒扮殑 expectedTag锛汮SON 浣?+ 鍚屾簮鏍￠獙
        // 闃茶法绔欒〃鍗?鑴氭湰瑙﹀彂鏈湴 git 鍐欐搷浣溿€?
        if (!deps.updateOps) { sendJson(res, 422, { ok: false, code: 'unsupported', error: '版本检测模块未装配' }); return }
        let body
        try {
          body = await readBody(req)
        } catch {
          sendJson(res, 400, { ok: false, code: 'bad-request', error: '请求体不是合法 JSON' })
          return
        }
        const guard = sameOriginGuard(req, body, resolveConnection())
        if (guard) { sendJson(res, 400, { ok: false, code: 'bad-request', error: guard }); return }
        const expectedTag = String(body?.expectedTag ?? '')
        try {
          const outcome = await deps.updateOps.update(expectedTag)
          if (!outcome.ok) {
            const statusMap = { 'bad-request': 400, dirty: 409, busy: 409, 'target-changed': 409, untrusted: 422, unsupported: 422, error: 503 }
            sendJson(res, statusMap[outcome.code] ?? 500, { ok: false, code: outcome.code, error: outcome.error })
            return
          }
          sendJson(res, 200, { ok: true, tag: outcome.tag, sha: outcome.sha, releaseNotes: outcome.releaseNotes, restartRequired: outcome.restartRequired })
        } catch {
          sendJson(res, 503, { ok: false, code: 'error', error: '更新服务内部错误' })
        }
        return
      }
      if (req.method === 'GET' && path === '/memory-evolve/api/suggestions') {
        /* 每条建议补上「会写到哪里」：workspaceId 可能为空（AI 主动提的建议
         * 只带 cwd），光看 workspaceId 无法告诉用户目标是谁。这里统一解析出
         * 工作区标题与记忆目录，前端直接显示，不用自己猜。
         *
         * 解析不到（cwd 不在任何已登记工作区下）时显式返回 null，让 UI 显示
         * 「未归属」而不是含糊的「当前项目」。 */
        const entries = queue.read().map((entry) => {
          const agentShape = memorySuggestionAgent(entry, null)
          let binding = null
          try {
            binding = memoryBinding(agentShape)
          } catch { binding = null }
          const conflicts = findSimilarMemoryEntries(store, entry.target, entry.content, agentShape)
          return {
            ...entry,
            targetTitle: binding?.title || '',
            targetWorkspaceId: binding?.workspaceId || entry.workspaceId || '',
            targetMemoryDir: binding?.memoryDirName || '',
            conflicts,
          }
        })
        sendJson(res, 200, { entries })
        return
      }
      if (req.method === 'GET' && path === '/memory-evolve/api/config') {
        // Only the runtime-changeable keys are exposed (the panel echoes this
        // object back as a patch, and static config keys such as memoryDir are
        // not valid patch keys). `memoryTabEnabled` is read-only here: it is
        // NOT a runtime key anymore (the tab hosts the config panel itself, so
        // switching it off in the UI would be a self-hiding trap —it can only
        // be set through config.yaml), but the client still needs to know it
        // to decide whether to register the tab.
        const runtime = getRuntime()
        sendJson(res, 200, {
          config: {
            ...Object.fromEntries(RUNTIME_KEYS.map((key) => [key, runtime[key]])),
            memoryTabEnabled: runtime.memoryTabEnabled,
          },
        })
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/config') {
        const body = await readBody(req)
        const patch = body?.patch
        if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
          throw new Error('patch must be an object')
        }
        sendJson(res, 200, { config: updateRuntime(patch) })
        return
      }
      /* 外部来源入队（中枢「提炼记忆」用）：把提炼引擎产出的 KEY 建议写进
       * 同一个建议队列，用户在记忆 Tab / 大脑页一处确认。
       *
       * 与 AI 主动提建议（memory 工具 target=key）走同一条队列、同一套审核，
       * 区别只在 entry.source 标记来源。带 workspaceId 时必须能解析出记忆
       * 目录，否则批准时定位不到项目——宁可拒绝也不入队一条无法落盘的条目。
       */
      if (req.method === 'POST' && path === '/memory-evolve/api/suggestions/enqueue') {
        const body = await readBody(req)
        const entries = Array.isArray(body?.entries) ? body.entries : []
        if (entries.length === 0) throw new Error('entries 必须是非空数组')
        const source = String(body?.source ?? 'external').trim() || 'external'
        const report = { ok: true, queued: 0, added: 0, deduped: 0, rejected: [] }
        for (const raw of entries) {
          const content = String(raw?.content ?? '').trim()
          if (content === '') {
            report.rejected.push({ reason: '内容为空' })
            continue
          }
          const target = String(raw?.target ?? 'key')
          if (target !== 'key') {
            report.rejected.push({ reason: `不支持的轨：${target}` })
            continue
          }
          const workspaceId = String(raw?.workspaceId ?? '')
          const cwd = String(raw?.cwd ?? '')
          // 工作区维度的建议：必须能解析到记忆目录，否则批准时无处落盘
          if (workspaceId !== '' && memoryDirectoryOfWorkspace(workspaceId) === null) {
            report.rejected.push({ reason: `工作区未登记：${workspaceId}` })
            continue
          }
          const reason = String(raw?.reason ?? '').trim()
          const outcome = enqueueSuggestion(
            queue,
            'key',
            content,
            reason === '' ? null : reason,
            // 用 workspaceId/cwd 造出 approve 时需要的 agent 形状
            memorySuggestionAgent({ cwd, workspaceId }, null),
          )
          if (!outcome.ok) {
            report.rejected.push({ reason: outcome.message || '入队失败' })
            continue
          }
          // enqueueSuggestion 内部已按内容去重：命中去重时不新增条目，只加 hits。
          // 鍘婚噸鍒嗘敮杩斿洖 {ok,message,queued}锛堟棤 hits 瀛楁锛夛紝鏂板鍒嗘敮杩斿洖 {ok,queued}銆?
          // 两者靠 message 区分：只有去重分支带 message。
          const deduped = typeof outcome.message === 'string' && outcome.message !== ''
          if (deduped) report.deduped += 1
          else report.added += 1
          report.queued = outcome.queued
          /* 来源标记：入队后给这一条补 source（enqueueSuggestion 不认识这个字段，
           * 所以在这里回写）。按内容匹配最后写入的那条，避免误标历史条目。 */
          const normalized = content.replace(/\s+/g, ' ').trim()
          queue.mutate((list) => {
            for (let i = list.length - 1; i >= 0; i--) {
              const entry = list[i]
              if (entry.target !== 'key') continue
              if (String(entry.content ?? '').replace(/\s+/g, ' ').trim() !== normalized) continue
              entry.source = source
              if (workspaceId !== '') entry.workspaceId = workspaceId
              break
            }
            return list.length
          })
        }
        sendJson(res, 200, report)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/suggestions/approve') {
        const body = await readBody(req)
        const indices = parseIndices(body)
        const rawEdits = body?.contents
        let edits
        if (rawEdits !== undefined) {
          if (!Array.isArray(rawEdits) || rawEdits.length !== indices.length
            || rawEdits.some((c) => typeof c !== 'string')) {
            throw new Error('contents must be a string array aligned with indices')
          }
          edits = new Map(indices.map((index, i) => [index, rawEdits[i]]))
        }
        // Per-index target override: { "1": "key", "2": "user" } —re-classify
        // a fact into one of the three memory tracks; absent = the recommended
        // target. (Todo suggestions keep their track; the panel offers the
        // memory trio only.)
        const VALID_TARGETS = new Set(['memory', 'user', 'key'])
        const rawTargets = body?.targets
        let targets
        if (rawTargets !== undefined) {
          if (rawTargets === null || typeof rawTargets !== 'object' || Array.isArray(rawTargets)) {
            throw new Error('targets must be an object of index → target')
          }
          targets = new Map()
          for (const [key, value] of Object.entries(rawTargets)) {
            const index = Number(key)
            const target = String(value)
            if (!Number.isInteger(index) || index < 1) throw new Error(`无效的建议序号 "${key}"`)
            if (!VALID_TARGETS.has(target)) throw new Error(`无效的采纳目标 "${target}"`)
            targets.set(index, target)
          }
        }
        const rawReplace = body?.replaceMatches
        let replaceMatches
        if (rawReplace !== undefined) {
          if (rawReplace === null || typeof rawReplace !== 'object' || Array.isArray(rawReplace)) {
            throw new Error('replaceMatches must be an object of index → match')
          }
          replaceMatches = new Map()
          for (const [key, value] of Object.entries(rawReplace)) {
            const index = Number(key)
            const match = String(value ?? '').trim()
            if (!Number.isInteger(index) || index < 1) throw new Error(`无效的建议序号 "${key}"`)
            if (match !== '') replaceMatches.set(index, match)
          }
        }
        const report = approveSuggestions(store, null, queue, indices, undefined, edits, targets, { isTodoEnabled: () => false, archive, replaceMatches })
        sendJson(res, 200, report)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/suggestions/reject') {
        const body = await readBody(req)
        const report = rejectSuggestions(queue, parseIndices(body))
        sendJson(res, 200, report)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/suggestions/archive') {
        const body = await readBody(req)
        const report = archiveSuggestions(archive, queue, parseIndices(body))
        sendJson(res, 200, report)
        return
      }
      if (req.method === 'GET' && path === '/memory-evolve/api/archive') {
        const sessionId = url.searchParams.get('sessionId')
        const cwd = deps.resolveCwd?.(sessionId)
        const strip = (content) => content.replace(/^\[id:[0-9a-f]{8}\]\s*/, '')
        sendJson(res, 200, {
          entries: [
            ...archive.entriesOf('memory').map((content) => ({ target: 'memory', content: strip(content) })),
            ...archive.entriesOf('user').map((content) => ({ target: 'user', content: strip(content) })),
            ...(cwd ? archive.entriesOf('key', cwd).map((content) => ({ target: 'key', content: strip(content) })) : []),
          ],
        })
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/archive/promote') {
        const body = await readBody(req)
        const target = String(body?.target ?? '')
        const match = String(body?.match ?? '').trim()
        if (target !== 'memory' && target !== 'user' && target !== 'key') {
          throw new Error('target 必须是 memory / user / key')
        }
        if (!match) throw new Error('match 不能为空')
        const cwd = target === 'key' ? resolveSessionCwd(body, deps) : undefined
        const outcome = promoteArchived(store, null, archive, target, match, cwd)
        if (!outcome.ok) throw new Error(outcome.message)
        sendJson(res, 200, outcome)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/archive/delete') {
        const body = await readBody(req)
        const target = String(body?.target ?? '')
        const match = String(body?.match ?? '').trim()
        if (target !== 'memory' && target !== 'user' && target !== 'key') {
          throw new Error('target 必须是 memory / user / key')
        }
        if (!match) throw new Error('match 不能为空')
        const cwd = target === 'key' ? resolveSessionCwd(body, deps) : undefined
        const outcome = archive.remove(target, match, cwd)
        if (!outcome.ok) throw new Error(outcome.message)
        sendJson(res, 200, outcome)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/suggestions/approve-all') {
        const all = Array.from({ length: queue.read().length }, (_, i) => i + 1)
        sendJson(res, 200, approveSuggestions(store, null, queue, all, undefined, undefined, undefined, { isTodoEnabled: () => false }))
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/suggestions/reject-all') {
        const all = Array.from({ length: queue.read().length }, (_, i) => i + 1)
        sendJson(res, 200, rejectSuggestions(queue, all))
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/reveal') {
        const body = await readBody(req)
        const target = body?.target
        const resolved = deps.resolveRevealTarget?.(target)
        if (resolved === undefined) {
          throw new Error(`未知的打开目标 "${target}"`)
        }
        // revealPath rejects when no open command is available (e.g. WSL
        // without xdg-utils): surface that to the panel instead of silently
        // swallowing the click.
        await deps.revealPath(resolved)
        sendJson(res, 200, { ok: true, path: resolved })
        return
      }
      if (req.method === 'GET' && path === '/memory-evolve/memory-sync/status') {
        // 记忆同步状态（施工图 §6）：syncEnabled 时返回项目同步状态
        // （initialized/uncommitted/behind/conflicts/remoteBranch），
        // 未启用/未初始化如实返回（前端据此显示最小状态行）。
        const sessionId = url.searchParams.get('sessionId')
        const cwd = deps.resolveCwd?.(sessionId)
        const status = deps.syncStatus ? deps.syncStatus(cwd) : { enabled: false, initialized: false }
        // 附加迁移提示（旧目录可见性，migrate 命令的 UI 数据面）
        const syncOps = getSyncOps()
        if (status.enabled && cwd && syncOps) {
          status.migrateFrom = syncOps.migrate(cwd) // null = 无旧目录
        }
        sendJson(res, 200, status)
        return
      }
      if (path === '/memory-evolve/memory-sync/setup') {
        const body = await readBody(req)
        const sessionId = String(body?.sessionId ?? '')
        const cwd = deps.resolveCwd?.(sessionId)
        if (!cwd) { sendJson(res, 400, { ok: false, error: '无法定位会话工作目录' }); return }
        const url = typeof body?.url === 'string' && body.url.trim() !== '' ? body.url.trim() : undefined
        const outcome = await getSyncOps().setup(cwd, url)
        sendJson(res, 200, { ok: outcome.kind === 'success', text: outcome.text ?? '' })
        return
      }
      if (path === '/memory-evolve/memory-sync/sync') {
        const body = await readBody(req)
        const sessionId = String(body?.sessionId ?? '')
        const cwd = deps.resolveCwd?.(sessionId)
        if (!cwd) { sendJson(res, 400, { ok: false, error: '无法定位会话工作目录' }); return }
        const outcome = await getSyncOps().sync(cwd, body?.push === true)
        sendJson(res, 200, { ok: outcome.kind === 'success', text: outcome.text ?? '' })
        return
      }
      if (path === '/memory-evolve/memory-sync/off') {
        const body = await readBody(req)
        const sessionId = String(body?.sessionId ?? '')
        const cwd = deps.resolveCwd?.(sessionId)
        if (!cwd) { sendJson(res, 400, { ok: false, error: '无法定位会话工作目录' }); return }
        const outcome = await getSyncOps().off(cwd)
        sendJson(res, 200, { ok: outcome.kind === 'success', text: outcome.text ?? '' })
        return
      }
      if (path === '/memory-evolve/memory-sync/project-enabled') {
        const body = await readBody(req)
        const sessionId = String(body?.sessionId ?? '')
        const cwd = deps.resolveCwd?.(sessionId)
        if (!cwd) { sendJson(res, 400, { ok: false, error: '无法定位会话工作目录' }); return }
        const outcome = await getSyncOps().setProjectEnabled(cwd, body?.enabled === true)
        sendJson(res, 200, { ok: outcome.kind === 'success', text: outcome.text ?? '' })
        return
      }
      if (path === '/memory-evolve/memory-sync/track') {
        const body = await readBody(req)
        const sessionId = String(body?.sessionId ?? '')
        const cwd = deps.resolveCwd?.(sessionId)
        if (!cwd) { sendJson(res, 400, { ok: false, error: '无法定位会话工作目录' }); return }
        const outcome = getSyncOps().setTrack(cwd, body?.on === true)
        sendJson(res, 200, { ok: outcome.kind === 'success', text: outcome.text ?? '' })
        return
      }
      if (path === '/memory-evolve/memory-sync/conflicts') {
        const sessionId = url.searchParams.get('sessionId')
        const cwd = deps.resolveCwd?.(sessionId)
        const fileset = url.searchParams.get('fileset') ?? undefined
        sendJson(res, 200, { conflicts: cwd ? getSyncOps().conflicts(cwd, fileset) : [] })
        return
      }
      if (path === '/memory-evolve/memory-sync/resolve') {
        const body = await readBody(req)
        const sessionId = String(body?.sessionId ?? '')
        const cwd = deps.resolveCwd?.(sessionId)
        if (!cwd) { sendJson(res, 400, { ok: false, error: '无法定位会话工作目录' }); return }
        const index = Number(body?.index)
        const choice = String(body?.choice ?? '')
        const fileset = typeof body?.fileset === 'string' && body.fileset.trim() !== '' ? body.fileset.trim() : undefined
        if (!Number.isInteger(index) || index < 1 || !['ours', 'theirs', 'both'].includes(choice)) {
          sendJson(res, 400, { ok: false, error: 'index 必须为正整数，choice 必须为 ours/theirs/both' })
          return
        }
        const outcome = await getSyncOps().resolve(cwd, index, choice, fileset)
        sendJson(res, 200, { ok: outcome.kind === 'success', text: outcome.text ?? '', remaining: outcome.remaining ?? 0 })
        return
      }
      if (req.method === 'GET' && path === '/memory-evolve/memory-sync/global-status') {
        const syncOps = getSyncOps()
        const status = syncOps ? syncOps.globalStatus() : { initialized: false, url: '', tracks: {}, uncommitted: 0 }
        sendJson(res, 200, status)
        return
      }
      if (path === '/memory-evolve/memory-sync/global-track') {
        const body = await readBody(req)
        const track = String(body?.track ?? '')
        const syncOps = getSyncOps()
        const outcome = syncOps ? syncOps.setGlobalTrack(track, body?.on === true) : { kind: 'error', text: apit('api.syncNotAssembled') }
        sendJson(res, 200, { ok: outcome.kind === 'success', text: outcome.text ?? '' })
        return
      }
      if (path === '/memory-evolve/memory-sync/global-sync') {
        const body = await readBody(req)
        const syncOps = getSyncOps()
        if (!syncOps) { sendJson(res, 400, { ok: false, error: '同步模块未装配' }); return }
        const outcome = await syncOps.globalSync(body?.push === true)
        sendJson(res, 200, { ok: outcome.kind === 'success', text: outcome.text ?? '' })
        return
      }
      if (path === '/memory-evolve/memory-sync/global-remote') {
        const body = await readBody(req)
        const syncOps = getSyncOps()
        if (!syncOps) { sendJson(res, 400, { ok: false, error: '同步模块未装配' }); return }
        const outcome = await syncOps.setGlobalRemote(String(body?.url ?? ''), body?.enabled !== false)
        sendJson(res, 200, { ok: outcome.kind === 'success', text: outcome.text ?? '' })
        return
      }
      if (req.method === 'GET' && path === '/memory-evolve/api/memory-files') {
        const sessionId = url.searchParams.get('sessionId')
        const cwd = deps.resolveCwd?.(sessionId)
        sendJson(res, 200, {
          files: buildMemoryFiles(deps.config, deps.store, cwd),
          cwd: cwd ?? null,
          // Branch scope for the KEY tab: current branch + all local branches
          // ([] / null outside git —the tab then hides branch controls).
          branch: cwd ? gitBranch(cwd) ?? null : null,
          branches: cwd ? gitBranchList(cwd) : [],
        })
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/key/scope') {
        // Set the branch scope of one KEY entry from the memory tab. An
        // empty `branches` array means "鍏ㄩ儴" (the tag is removed —鍏ㄩ儴
        // wins over any branch selection).
        const body = await readBody(req)
        const sessionId = String(body?.sessionId ?? '')
        const cwd = deps.resolveCwd?.(sessionId)
        if (!cwd) throw new Error('无法定位项目关键记忆：会话没有工作目录')
        const match = String(body?.match ?? '').trim()
        if (!match) throw new Error('match 不能为空')
        const rawBranches = body?.branches
        if (rawBranches !== undefined && !Array.isArray(rawBranches)) throw new Error('branches 必须是字符串数组')
        const branches = (rawBranches ?? []).map((b) => String(b).trim()).filter((b) => b.length > 0)
        const outcome = store.setEntryBranches('key', match, branches, { session: { header: { cwd } } })
        if (!outcome.ok) throw new Error(outcome.message)
        sendJson(res, 200, outcome)
        return
      }
      if (req.method === 'POST' && (path === '/memory-evolve/api/memory/memory' || path === '/memory-evolve/api/memory/user')) {
        // 记忆 Tab 的手动全局轨写入（issue #30，2026-09-04）：用户在
        // MEMORY.md（全局事实）或 USER.md（用户档案）页签顶部输入一条
        // 长期记住的内容，宿主端盖戳追加到对应文件；下一次快照渲染即
        // 全局注入。与 KEY 端点不同：memory/user 是全局轨，不依赖会话
        // 工作目录（cwd），因此不需要 sessionId / branches / dshOnly。
        const body = await readBody(req)
        const content = String(body?.content ?? '').trim()
        if (!content) throw new Error('内容不能为空')
        const target = path.endsWith('/user') ? 'user' : 'memory'
        const outcome = store.add(target, content, {})
        if (!outcome.ok) throw new Error(outcome.message)
        sendJson(res, 200, outcome)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/memory/key') {
        // Manual project-KEY write from the memory tab: the user types a
        // durable project fact and the host stamps + appends it to the
        // project's KEY.md. The next snapshot render picks it up (the key
        // track is injected with live reads), so the fact reaches the model
        // context automatically. Optional `branches` (string[]; [] = 全部)
        // scopes the entry to specific git branches; optional `dshOnly`
        // (boolean) tags it with [dsh-only] —the entry then only reaches
        // DSH sessions, external executors (COI injection) skip it.
        const body = await readBody(req)
        const content = String(body?.content ?? '').trim()
        if (!content) throw new Error('内容不能为空')
        // 定位方式二选一：workspaceId（中枢/大脑页按工作区写）优先，
        // 否则退回 sessionId →cwd（记忆 Tab 的会话上下文）。
        const agent = projectAgentFrom(body, deps)
        if (!agent) throw new Error('无法定位项目关键记忆：会话没有工作目录')
        const rawBranches = body?.branches
        if (rawBranches !== undefined && !Array.isArray(rawBranches)) throw new Error('branches 必须是字符串数组')
        const branches = (rawBranches ?? []).map((b) => String(b).trim()).filter((b) => b.length > 0)
        // 严格保持槽位顺序：[branch:…] → [dsh-only] → [summary:…] / 正文
        const dshOnly = body?.dshOnly === true
        const prefix = []
        if (branches.length > 0) prefix.push(`[branch:${branches.join(',')}]`)
        if (dshOnly) prefix.push('[dsh-only]')
        const finalContent = prefix.length > 0 ? `${prefix.join(' ')} ${content}` : content
        const outcome = store.add('key', finalContent, agent)
        if (!outcome.ok) throw new Error(outcome.message)
        sendJson(res, 200, outcome)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/memory/delete') {
        // Per-entry delete from the memory tab's pretty view. The UI sends
        // the FULL entry text (with its stamp) as `match`, and the host
        // deletes by exact whole-entry equality (removeExact) —never a
        // substring match, so deleting a short entry cannot wipe a longer
        // one that merely contains it. Archive rows map onto their track.
        const body = await readBody(req)
        const target = String(body?.target ?? '')
        const match = String(body?.match ?? '').trim()
        if (!match) throw new Error('match 不能为空')
        const ARCHIVE = { 'archive-memory': 'memory', 'archive-user': 'user', 'archive-key': 'key' }
        const TRACKS = new Set(['memory', 'user', 'daily', 'project', 'key', ...Object.keys(ARCHIVE)])
        if (!TRACKS.has(target)) throw new Error(`无效的记忆轨 "${target}"`)
        let outcome
        if (target in ARCHIVE) {
          const cwd = ARCHIVE[target] === 'key' ? resolveSessionCwd(body, deps) : undefined
          outcome = archive.removeExact(ARCHIVE[target], match, cwd)
        } else {
          // project/key 需要定位到具体项目：workspaceId 优先，其次 sessionId →cwd。
          const agent = projectAgentFrom(body, deps)
          if ((target === 'project' || target === 'key') && !agent) {
            throw new Error('无法定位项目记忆：会话没有工作目录')
          }
          outcome = store.removeExact(target, match, agent)
        }
        if (!outcome.ok) throw new Error(outcome.message)
        sendJson(res, 200, outcome)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/memory/update') {
        // Per-entry content edit from the memory tab's pretty view. The UI
        // sends the FULL entry text (with its stamp) as `match` —the host
        // locates it by exact whole-entry equality and rewrites only the
        // body, preserving the timestamp and every tag (git branch, branch
        // scope, daily project tag). The delimiter § is rejected, so the
        // §-split format can never be broken by an edit.
        const body = await readBody(req)
        const target = String(body?.target ?? '')
        const match = String(body?.match ?? '').trim()
        const content = String(body?.content ?? '')
        if (!match) throw new Error('match 不能为空')
        if (!content.trim()) throw new Error('内容不能为空')
        const TRACKS = new Set(['memory', 'user', 'daily', 'project', 'key'])
        if (!TRACKS.has(target)) throw new Error(`无效的记忆轨 "${target}"`)
        // project/key 需要定位到具体项目：workspaceId 优先，其次 sessionId →cwd。
        const agent = projectAgentFrom(body, deps)
        if ((target === 'project' || target === 'key') && !agent) {
          throw new Error('无法定位项目记忆：会话没有工作目录')
        }
        const outcome = store.updateEntryContent(target, match, content, agent)
        if (!outcome.ok) throw new Error(outcome.message)
        sendJson(res, 200, outcome)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/memory/dsh-only') {
        // 给一条目打/取消「仅 DSH」标记（[dsh-only]）：标记的条目仍注入 DSH
        // 自身会话，但注入外部执行器（COI 任务的 injectTracks 记忆注入）时
        // 整条跳过——用于存放只对 DSH 有意义的纪律/规则/架构类事实。整条
        // 绮剧‘鍖归厤锛堝悓 /api/memory/update锛夛紝memory/user/key 涓夎建鍙敤銆?
        const body = await readBody(req)
        const target = String(body?.target ?? '')
        const match = String(body?.match ?? '').trim()
        const on = body?.on !== false
        if (!match) throw new Error('match 不能为空')
        if (target !== 'memory' && target !== 'user' && target !== 'key') {
          throw new Error('target 必须是 memory / user / key')
        }
        const sessionId = String(body?.sessionId ?? '')
        const cwd = deps.resolveCwd?.(sessionId)
        const agent = cwd ? { session: { header: { cwd } } } : undefined
        if (target === 'key' && !cwd) throw new Error('无法定位项目关键记忆：会话没有工作目录')
        const outcome = store.setEntryDshOnly(target, match, on, agent)
        if (!outcome.ok) throw new Error(outcome.message)
        sendJson(res, 200, outcome)
        return
      }
      if (req.method === 'POST' && path === '/memory-evolve/api/memory/archive') {
        // Archive a main-track entry from the memory tab: the entry is
        // removed from MEMORY.md / USER.md / KEY.md by exact whole-entry
        // match and appended verbatim to the matching archive file.
        // Reversible —the archive tab can promote it back with
        // POST /api/archive/promote. Order: append to the archive FIRST,
        // then remove from the main track —a failed archive write must
        // never leave the entry deleted (data loss); a failed removal (the
        // entry was concurrently archived/deleted elsewhere) leaves one
        // extra archive entry the user can clean up manually, which is
        // recoverable. Trade-off: duplicates over data loss.
        const body = await readBody(req)
        const target = String(body?.target ?? '')
        const match = String(body?.match ?? '').trim()
        if (target !== 'memory' && target !== 'user' && target !== 'key') throw new Error('target 必须是 memory / user / key')
        if (!match) throw new Error('match 不能为空')
        const cwd = target === 'key' ? resolveSessionCwd(body, deps) : undefined
        const agent = cwd ? { session: { header: { cwd } } } : undefined
        // 先校验目标条目确实整条存在于主轨（read-only）——无效请求（子串、
        // 已删除条目）绝不把垃圾内容写进归档文件
        const peeked = store.peekExact(target, match, agent)
        if (!peeked.ok) throw new Error(peeked.message)
        const appended = archive.append(target, peeked.entry, cwd)
        if (!appended.ok) throw new Error(`归档写入失败：${appended.message ?? '未知错误'}（主轨未动，可重试）`)
        const outcome = store.removeExact(target, match, agent)
        if (!outcome.ok) {
          throw new Error(`已写入归档（现有 ${appended.total} 条）但主轨删除失败：${outcome.message}——归档里多出的那条可在归档页手动清理`)
        }
        sendJson(res, 200, { ok: true, message: apit('api.archivedOk', { target, count: appended.total, detail: outcome.message }) })
        return
      }
      sendJson(res, 404, { error: 'not found' })
    } catch (error) {
      sendJson(res, 400, { error: error?.message ?? String(error) })
    }
  }

  const PERSONAL_MEMORY_HTTP_KEY = Symbol.for('dsh.personalMemoryHttp')
  const localHttp = Object.freeze({
    prefix: '/memory-evolve',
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
  globalThis[PERSONAL_MEMORY_HTTP_KEY] = localHttp
  if (typeof ctx.provide === 'function') {
    try { ctx.provide('personalMemoryHttp', localHttp) } catch { /* 已注册时忽略 */ }
  }

  const disposeWeb = ctx.webServer.register({ kind: 'prefix', path: '/memory-evolve', handler })
  return () => {
    if (globalThis[PERSONAL_MEMORY_HTTP_KEY] === localHttp) delete globalThis[PERSONAL_MEMORY_HTTP_KEY]
    if (typeof disposeWeb === 'function') disposeWeb()
  }
}
