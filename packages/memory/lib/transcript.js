/**
 * 跨工作区「对话明细」只读入口（de_transcript）。
 *
 * 定位：`memory list from=<工作区>` 给的是**沉淀后的结论**（KEY / 项目日志）。
 * 用户要「需要时还可进一步查看对话明细」——即结论背后的原始对话。
 * 本模块只做这一步，且**只读**：不唤醒、不改任何会话状态。
 *
 * 为什么不直接复用 de_session：sessionEnabled 是整包开关，打开会连带注册
 * spawn / wake（有副作用的写操作）。用户要的只是「查」，所以单独一个开关
 * （transcriptReadEnabled），只注册这一个只读工具。
 *
 * 三个动作：
 *   list   —— 按工作区列出会话（工作区 → cwd → 会话目录反查）
 *   read   —— 读某个会话的对话正文（summary / messages / full）
 *   search —— 在某个工作区的全部会话里按关键字搜（跨会话 grep）
 *
 * 上下文成本：list 返回的是元信息（id/标题/时间），read 才取正文且有
 * limit 上限。模型按需逐层下钻，不会一次性灌入。
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { memoryHome } from './workspace-binding.js'
import {
  parseSessionEvents, buildTranscriptResult,
  READ_DEFAULT_LIMIT, READ_MAX_LIMIT,
} from './session-read.js'
import { ensureIndexFresh } from './transcript-index.js'

/** 会话索引目录名（DSH 持久化布局）。 */
const SESSIONS_DIR = 'sessions'

/** 按 251 字符截断，但绝不切断 ~XXXX 转义：切点落在转义中间就回退到该转义起点。 */
function truncateEscaped(text, limit = 251) {
  if (text.length <= limit) return text
  let cut = limit
  for (let i = cut - 5; i < cut; i++) {
    if (i < 0) continue
    if (text[i] !== '~') continue
    const tail = text.slice(i, cut)
    if (/^~[0-9A-F]{0,3}$/.test(tail) && tail.length < 5) {
      cut = i
      break
    }
  }
  return text.slice(0, cut)
}

/**
 * DSH 把 cwd 编码成会话目录名：`--<encoded>--`。
 *
 * 与宿主 projectKey 及 dsh-migrate.mjs escapeCwd 逐字对齐：
 *   - 安全字符集 `[A-Za-z0-9._-]` 原样保留（下划线与点安全）
 *   - `/ \ :` 折成 `-`，连续分隔符只折一次（separatorRun 标记，不误伤名字里的连字符）
 *   - `~` 及其他字符逐 UTF-16 码元（charCodeAt）转 `~XXXX`（4 位大写十六进制）
 *   - 去开头连续 `-`，空结果回落 `root`，按不切断 `~XXXX` 截断至 251 字符，前后包 `--`
 *
 * @param {string} cwd - 工作区绝对路径。
 * @returns {string} 目录名（含首尾 `--`）；空输入返回空串。
 */
export function encodeSessionDirName(cwd) {
  const raw = String(cwd ?? '')
  if (raw === '') return ''
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += `~${code.toString(16).toUpperCase().padStart(4, '0')}`
      separatorRun = false
    }
  }
  return `--${truncateEscaped(readable.replace(/^-+/, '')) || 'root'}--`
}

/**
 * 读中枢登记表，按名字/ID 找目标工作区节点。
 * 匹配顺序与 readPeerWorkspace 保持一致（精确 ID → 精确标题 → 包含 → 路径末段）。
 *
 * @param {string} wanted
 * @returns {{ok:true, node:object}|{ok:false, message:string, names?:string[]}}
 */
export function findWorkspaceNode(wanted) {
  const needle = String(wanted ?? '').trim().toLowerCase()
  if (needle === '') return { ok: false, message: '需要指定工作区名或 ID' }
  let nodes = []
  try {
    const raw = JSON.parse(readFileSync(join(memoryHome(), 'dsh-super-hub', 'workspaces.json'), 'utf8'))
    nodes = Array.isArray(raw?.nodes) ? raw.nodes : []
  } catch {
    return { ok: false, message: '工作区登记表不可读' }
  }
  const byId = nodes.find((n) => String(n?.workspaceId ?? '').toLowerCase() === needle)
  const byTitle = nodes.find((n) => String(n?.title ?? '').toLowerCase() === needle)
  const byTitleLoose = nodes.find((n) => String(n?.title ?? '').toLowerCase().includes(needle))
  const byPathLoose = nodes.find((n) => {
    const base = String(n?.path ?? '').replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? ''
    return base.toLowerCase().includes(needle)
  })
  const node = byId || byTitle || byTitleLoose || byPathLoose
  if (!node) {
    const names = nodes.slice(0, 15).map((n) => String(n?.title ?? '')).filter(Boolean)
    return { ok: false, message: `没有找到工作区「${wanted}」`, names }
  }
  return { ok: true, node }
}

/**
 * 列出某个 cwd 下已落盘的会话（读目录，不需要 agents 服务，离线会话也能列）。
 *
 * @param {string} cwd
 * @returns {Array<{sessionId:string, bytes:number, modifiedAt:number}>}
 */
export function listSessionDirs(cwd) {
  const name = encodeSessionDirName(cwd)
  if (name === '') return []
  const root = join(memoryHome(), SESSIONS_DIR, name)
  if (!existsSync(root)) return []
  const out = []
  let entries = []
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const dir = join(root, entry.name)
    // 会话文件有多个版本后缀（v4.jsonl.zstd 等），取最新的那个算规模。
    let bytes = 0
    let modifiedAt = 0
    try {
      for (const file of readdirSync(dir)) {
        const full = join(dir, file)
        try {
          const info = statSync(full)
          if (info.isFile()) {
            bytes += info.size
            // ⚠️ mtimeMs 是浮点（如 1795223542681.6753），而工具的 output schema
            // 把 modifiedAt 声明成 integer——浮点过不了校验，整个工具调用会以
            // 「returned invalid output」失败（本机 92 个会话文件里 91 个命中）。
            // 毫秒精度对「按最后活动时间排序」完全够用，取整即可。
            const mtime = Math.round(info.mtimeMs)
            if (mtime > modifiedAt) modifiedAt = mtime
          }
        } catch { /* 单个文件读不到不影响整目录 */ }
      }
    } catch {
      continue
    }
    out.push({ sessionId: entry.name, bytes, modifiedAt })
  }
  return out.sort((a, b) => b.modifiedAt - a.modifiedAt)
}

/**
 * 列出**全机所有**会话（跨全部工作区目录），供索引预热使用。
 *
 * 与 listSessionDirs(cwd) 的区别：那个按单个工作区定位，需要知道 cwd；
 * 这个直接遍历 `~/.dsh/sessions/` 下的每个工作区目录，无需 cwd。
 * 索引是全局的（一张表装所有工作区），预热必须走这条路径。
 *
 * @returns {Array<{sessionId:string, bytes:number, modifiedAt:number, dirName:string}>}
 */
export function listAllSessionDirs() {
  const root = join(memoryHome(), SESSIONS_DIR)
  if (!existsSync(root)) return []
  const out = []
  let workspaceDirs = []
  try {
    workspaceDirs = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory())
  } catch {
    return []
  }
  for (const ws of workspaceDirs) {
    const wsDir = join(root, ws.name)
    let sessionDirs = []
    try {
      sessionDirs = readdirSync(wsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    } catch {
      continue
    }
    for (const entry of sessionDirs) {
      const dir = join(wsDir, entry.name)
      let bytes = 0
      let modifiedAt = 0
      try {
        for (const file of readdirSync(dir)) {
          try {
            const info = statSync(join(dir, file))
            if (!info.isFile()) continue
            bytes += info.size
            // 同上：mtimeMs 是浮点，统一取整（schema/排序都按整数处理）。
            const mtime = Math.round(info.mtimeMs)
            if (mtime > modifiedAt) modifiedAt = mtime
          } catch { /* 单文件失败不影响整目录 */ }
        }
      } catch {
        continue
      }
      out.push({ sessionId: entry.name, bytes, modifiedAt, dirName: ws.name })
    }
  }
  return out.sort((a, b) => b.modifiedAt - a.modifiedAt)
}

/**
 * 会话 ID → 会话目录的路径缓存（进程内）。
 *
 * 为什么需要：read 的缓存命中判据是「文件 mtime 一致」，而 read 只给
 * sessionId、不给 cwd，要拿到 mtime 必须先找到文件。全盘扫一次 sessions
 * 目录（110 个）约几十毫秒，每次都扫会把缓存省下的时间吃回去。
 * 这里按 sessionId 记住目录，第二次起只 stat 那一个文件，O(1)。
 * 目录被删/会话迁移时 stat 会抛，届时清掉记录重新扫描即可。
 *
 * @type {Map<string, string>}
 */
const sessionDirCache = new Map()

/**
 * 找到某个会话的目录并返回它的最新 mtime（毫秒整数）。
 *
 * @param {string} sessionId
 * @returns {number|null} 找不到返回 null（调用方就不使用缓存）。
 */
export function sessionMtimeOf(sessionId) {
  const sid = String(sessionId ?? '').trim()
  if (sid === '') return null

  const cached = sessionDirCache.get(sid)
  if (cached) {
    try {
      let newest = 0
      for (const file of readdirSync(cached)) {
        try {
          const info = statSync(join(cached, file))
          if (info.isFile() && info.mtimeMs > newest) newest = info.mtimeMs
        } catch { /* 单文件失败不影响整目录 */ }
      }
      if (newest > 0) return Math.round(newest)
    } catch {
      sessionDirCache.delete(sid) // 目录没了：清掉记录，下面重新扫
    }
  }

  const root = join(memoryHome(), SESSIONS_DIR)
  if (!existsSync(root)) return null
  let workspaces = []
  try {
    workspaces = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory())
  } catch {
    return null
  }
  for (const ws of workspaces) {
    const dir = join(root, ws.name, sid)
    if (!existsSync(dir)) continue
    let newest = 0
    try {
      for (const file of readdirSync(dir)) {
        try {
          const info = statSync(join(dir, file))
          if (info.isFile() && info.mtimeMs > newest) newest = info.mtimeMs
        } catch { /* 单文件失败不影响整目录 */ }
      }
    } catch {
      continue
    }
    if (newest > 0) {
      sessionDirCache.set(sid, dir)
      return Math.round(newest)
    }
  }
  return null
}

/**
 * 按来源指纹（`[src:xxxxxxxx]`）反查会话 ID。
 *
 * 匹配规则：会话 ID 形如 `session-<8位hex>-…`，取第一段与指纹比对。
 * 前缀碰撞（同一工作区出现两个同前 8 位的会话）概率极低，但仍按
 * modifiedAt 倒序返回全部候选，由调用方决定；只有一个时直接返回它。
 *
 * @param {string} cwd - 工作区路径。
 * @param {string} src - 8 位 hex 来源指纹。
 * @returns {{ok: boolean, sessionId?: string, candidates?: string[], message?: string}}
 */
export function findSessionBySource(cwd, src) {
  const wanted = String(src ?? '').trim().toLowerCase()
  if (!/^[0-9a-f]{8}$/.test(wanted)) {
    return { ok: false, message: `来源指纹「${src}」格式不对（应为 8 位十六进制）` }
  }
  const dirs = listSessionDirs(cwd)
  const candidates = dirs
    .filter((item) => String(item.sessionId).toLowerCase().startsWith(`session-${wanted}`))
    .map((item) => item.sessionId)
  if (candidates.length === 0) {
    return { ok: false, message: `这个工作区里没有来源指纹为 ${wanted} 的会话（可能已删除或来自别的机器）` }
  }
  return { ok: true, sessionId: candidates[0], candidates }
}

/**
 * 读一个会话的对话正文（薄封装：统一错误形状 + 只读保证）。
 *
 * @param {object} persistence - ctx.sessionPersistence。
 * @param {string} sessionId
 * @param {{mode?:string, limit?:number, keyword?:string}} opts
 * @returns {Promise<object>}
 */
export async function readTranscript(persistence, sessionId, opts = {}) {
  if (!persistence || typeof persistence.open !== 'function') {
    return { ok: false, message: '会话持久化服务不可用，无法读取对话明细' }
  }
  const sid = String(sessionId ?? '').trim()
  const options = {
    mode: opts.mode,
    limit: opts.limit,
    keyword: opts.keyword,
    group: opts.group,
    sessionId: sid,
  }
  const index = opts.index
  const useCache = index && index.available === true && typeof index.cacheGet === 'function'

  // ── 缓存路径：命中就直接用解析结果，跳过 zstd 解压 + 事件遍历 ──
  // 命中判据是「文件 mtime 完全一致」。DSH 每轮写会话文件，所以运行中的
  // 会话 mtime 一直在变、缓存自然失效，不会读到旧内容还以为是新的。
  // 缓存存的是**未截断的全量 turns**，所以同一份缓存能服务任意
  // mode/limit/group——这是它比「按参数缓存」省地方的关键。
  let mtime = null
  if (useCache) {
    mtime = sessionMtimeOf(sid)
    if (mtime !== null) {
      const cached = index.cacheGet(sid, mtime)
      if (cached) {
        const built = buildTranscriptResult(cached, options)
        if (built.ok === true) return { ...built, cached: true }
      }
    }
  }

  // ── 未命中：读原文（与 readSessionTranscript 同一条路径，只有这里能拿到
  // 「未截断的 parsed」，回填缓存才有意义）──
  let events = []
  let errText2 = ''
  try {
    const handle = await persistence.open(sid, 'read')
    try {
      const slice = await handle.read(0, Number.MAX_SAFE_INTEGER)
      events = Array.isArray(slice?.events) ? slice.events : []
    } finally {
      // 只读句柄必须释放，否则会占着 storage 的 openHandles 记账。
      if (handle && typeof handle.close === 'function') {
        try { await handle.close() } catch { /* 释放失败不影响已读到的数据 */ }
      }
    }
  } catch (error) {
    errText2 = error instanceof Error ? error.message : String(error)
  }
  if (errText2 !== '') {
    return { ok: false, sessionId: sid, message: `读取会话失败：${errText2}` }
  }

  const parsed = parseSessionEvents(events)
  // 回填缓存：只有「拿到了 mtime」才写。mtime 拿不到（会话还没落盘/刚被删）
  // 时绝不能写，否则下次会用同一个无效 mtime 命中，把陈旧内容当真。
  if (useCache && mtime !== null && parsed.turns.length > 0) {
    try { index.cachePut(sid, mtime, parsed) } catch { /* 缓存写入失败不影响本次读取 */ }
  }
  return buildTranscriptResult(parsed, options)
}

/**
 * 把轮次里的 `time` 归一化成整数。
 *
 * 为什么必须做：DSH 的工具输出 schema 校验只接受**单一类型**（`type` 写成
 * `['integer','null']` 这种类型数组会直接让插件 fiber 进入 failed，整个插件
 * 不加载——2026-11-19 踩到）。而 session-read.js 的轮次时间在「该轮没有可
 * 解析时间戳」时确实是 null，所以 schema 声明 integer 后必须在出口兜底，
 * 否则单条 null 就会让整次工具调用校验失败。
 *
 * 兜底值用 0：语义是「时间未知」，前端按 0 显示为空即可，比丢弃整轮好。
 *
 * @param {Array<{time?:number|null, role:string, text:string, tools?:string[]}>|undefined} turns
 * @returns {Array<{time:number, role:string, text:string, tools?:string[]}>}
 */
function normalizeTurns(turns) {
  if (!Array.isArray(turns)) return []
  return turns.map((turn) => ({
    ...turn,
    time: Number.isFinite(turn?.time) ? Math.trunc(turn.time) : 0,
  }))
}

/**
 * 跨会话关键字搜索：在某个工作区的所有会话里找命中的轮次。
 *
 * 两条路径（2026-11-24 加索引后）：
 *   **索引优先**——若传入 `opts.index`（TranscriptIndex 实例）且可用，直接查
 *     FTS5。这是全量检索：不受 maxSessions 限制，一次覆盖该工作区所有会话。
 *     实测 107 个会话 / 168 MB 原文，索引里只有约 2.4 MB 正文，查询毫秒级。
 *   **线性扫描回退**——没有索引（首次启动尚未预热、FTS5 不可用、索引损坏）时
 *     退回旧行为：按目录列会话（新的优先），逐个读 summary 模式做子串过滤。
 *     这条路径受 maxSessions 上限约束，只覆盖最近若干会话。
 *
 * 两条路径返回同构结果，调用方无需区分。
 *
 * @param {object} persistence
 * @param {string} cwd
 * @param {{keyword:string, maxSessions?:number, limit?:number, index?:object}} opts
 * @returns {Promise<{ok:boolean, message?:string, hits?:Array, scanned?:number, source?:string}>}
 */
/**
 * 列出全库所有已登记工作区的落盘会话，并建立 sessionId → workspaceTitle 映射。
 * 供 `de_transcript search` 未指定 workspace 时跨工作区全库检索使用。
 */
function listAllWorkspaceSessions() {
  const sessions = []
  const bySession = new Map()
  let nodes = []
  try {
    const raw = JSON.parse(readFileSync(join(memoryHome(), 'dsh-super-hub', 'workspaces.json'), 'utf8'))
    nodes = Array.isArray(raw?.nodes) ? raw.nodes : []
  } catch {
    return { sessions, bySession }
  }
  const seen = new Set()
  for (const node of nodes) {
    const cwd = String(node?.path ?? '')
    const title = String(node?.title ?? '')
    if (cwd === '') continue
    for (const dir of listSessionDirs(cwd)) {
      if (seen.has(dir.sessionId)) continue
      seen.add(dir.sessionId)
      sessions.push(dir)
      if (title !== '') bySession.set(dir.sessionId, title)
    }
  }
  sessions.sort((a, b) => (b.modifiedAt || 0) - (a.modifiedAt || 0))
  return { sessions, bySession }
}

export async function searchTranscripts(persistence, cwd, opts = {}) {
  const keyword = String(opts.keyword ?? '').trim()
  if (keyword === '') return { ok: false, message: '需要提供关键字' }
  const isGlobal = String(cwd ?? '').trim() === ''
  const globalData = isGlobal ? listAllWorkspaceSessions() : null
  const dirs = isGlobal ? globalData.sessions : listSessionDirs(cwd)
  const bySession = isGlobal ? globalData.bySession : null
  if (dirs.length === 0) {
    return { ok: true, hits: [], message: isGlobal ? '全库没有已落盘的会话' : '该工作区没有已落盘的会话' }
  }
  const maxSessions = Number.isInteger(opts.maxSessions) && opts.maxSessions > 0
    ? Math.min(opts.maxSessions, 500)
    : 50
  const perLimit = Number.isInteger(opts.limit) && opts.limit > 0
    ? Math.min(opts.limit, READ_MAX_LIMIT)
    : READ_DEFAULT_LIMIT

  // ── 索引路径（全量、快）──
  const index = opts.index
  if (index && index.available === true) {
    const refresh = await ensureIndexFresh(index, persistence, dirs, { concurrency: 2 })
    const result = index.search(keyword, {
      sessionIds: isGlobal ? undefined : dirs.map((dir) => dir.sessionId),
      perSession: perLimit,
      maxSessions,
    })
    if (result.ok) {
      const hits = result.hits.map((hit) => {
        const entry = {
          sessionId: hit.sessionId,
          title: '',
          matched: hit.matched,
          turns: normalizeTurns(hit.turns),
        }
        const wsName = bySession?.get(hit.sessionId)
        if (wsName) entry.workspace = wsName
        return entry
      })
      const indexed = isGlobal ? index.count() : index.countOf(dirs.map((dir) => dir.sessionId))
      return {
        ok: true, hits, scanned: indexed,
        source: `index:${result.mode}`,
        refreshed: refresh.indexed,
        refreshFailed: refresh.failed,
      }
    }
    // 查询失败（索引损坏等）：静默回退线性扫描，不让搜索整体失败。
  }
  const hits = []
  // 回退路径沿用旧口径：最多扫 maxSessions 个（默认 50，不再是 10）。
  for (const item of dirs.slice(0, maxSessions)) {
    const result = await readTranscript(persistence, item.sessionId, {
      mode: 'summary',
      limit: perLimit,
      keyword,
    })
    if (result?.ok === true && Array.isArray(result.turns) && result.turns.length > 0) {
      const entry = {
        sessionId: item.sessionId,
        title: result.title ?? '',
        matched: result.turns.length,
        turns: normalizeTurns(result.turns),
      }
      const wsName = bySession?.get(item.sessionId)
      if (wsName) entry.workspace = wsName
      hits.push(entry)
    }
  }
  return { ok: true, hits, scanned: Math.min(dirs.length, maxSessions) }
}

/**
 * de_transcript 工具定义（只读：list / read / search）。
 *
 * 输出 schema 与返回值必须严格一致（additionalProperties:false）——
 * 少声明一个字段整次调用就会判为非法输出（本项目已踩过一次）。
 *
 * @param {object} deps - { getPersistence: () => sessionPersistence|null }
 * @returns {object} 工具定义。
 */
export function transcriptToolDefinition(deps) {
  const persistenceOf = () => {
    try {
      return deps?.getPersistence?.() ?? null
    } catch {
      return null
    }
  }

  return {
    name: 'de_transcript',
    description: '跨工作区查看对话明细（只读，独立于会话编排）。'
      + 'list：按工作区列出已落盘的会话（id/规模/最后活动时间）——先用它把「哪个会话」找出来；'
      + 'read：读指定会话的对话正文（mode=summary 只要提问与最终回复／messages 完整正文／full 再加每轮工具名；limit 取最后 N 条，默认 30 上限 200；keyword 关键字过滤；group=flat 每条消息一条（默认）／group=node 按需求节点分组，每条 user 消息一个节点、其后助手文本合并进 reply，与看板「修改节点」同口径——通读一整轮用它，limit 此时计节点数）。'
      + 'search：按关键字搜命中的轮次（支持空格分隔多词 AND，走 FTS5 全量索引；不传 workspace 则跨全库所有已登记工作区搜索，传 workspace 则限定该工作区）。'
      + '典型用法：memory list from=<工作区> 拿到沉淀结论 → 需要细节时 de_transcript list 找会话 → read 看原文。'
      + '**捷径**：**项目日志**条目里若有 `[src:xxxxxxxx]` 来源标记，直接 read 时传 src=<那 8 位> + workspace=<工作区>，不用先 list 找会话（key 轨不带此标记，追 KEY 出处去同日项目日志里找对应条目）。'
      + '只读：不唤醒会话、不改任何状态。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'read', 'search'],
          description: 'list=列会话；read=读对话正文；search=跨会话关键字搜索',
        },
        src: {
          type: 'string',
          description: 'read 可选（推荐）：条目里的 [src:xxxxxxxx] 来源指纹（8 位十六进制），配合 workspace 可直接定位会话，免去先 list',
        },
        workspace: {
          type: 'string',
          description: 'list 及 read 传 src 时必填；search 时可选（不传则跨全库搜索）：工作区名或 ID（中枢登记表里的名字，如 dsh-super-hub、im）',
        },
        sessionId: {
          type: 'string',
          description: 'read 必填：会话 ID（先用 list/search 查得，形如 session-xxxx）',
        },
        mode: {
          type: 'string',
          enum: ['summary', 'messages', 'full'],
          description: 'read 可选：summary=提问与最终回复（短，默认）；messages=完整正文；full=messages+每轮工具名',
        },
        limit: {
          type: 'integer',
          description: 'read/search 可选：最多返回多少轮（默认 30，上限 200；取最后 N 轮）',
        },
        keyword: {
          type: 'string',
          description: 'read/search 可选：关键字（大小写不敏感；search 时必填，支持空格分隔多词 AND）',
        },
        group: {
          type: 'string',
          enum: ['flat', 'node'],
          description: 'read 可选：flat=每条消息一条（默认，适合按句定位）；node=按需求节点分组——每条 user 消息一个节点，其后 assistant 文本合并进 reply，与看板「修改节点」同口径（适合通读一轮完整来龙去脉，信息更全）。node 模式下 limit 计的是节点数',
        },
        maxSessions: {
          type: 'integer',
          description: 'search 可选：最多返回多少个会话（默认 50，上限 500）。有索引时不限制扫描范围；无索引时同时限制扫描的会话数',
        },
      },
      required: ['action'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          message: { type: 'string' },
          action: { type: 'string' },
          workspace: { type: 'string' },
          workspaceId: { type: 'string' },
          cwd: { type: 'string' },
          sessions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                sessionId: { type: 'string' },
                bytes: { type: 'integer' },
                modifiedAt: { type: 'integer' },
              },
              required: ['sessionId', 'bytes', 'modifiedAt'],
            },
          },
          count: { type: 'integer' },
          sessionId: { type: 'string' },
          title: { type: 'string' },
          mode: { type: 'string' },
          group: { type: 'string' },
          turns: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                time: { type: 'integer' },
                role: { type: 'string' },
                text: { type: 'string' },
                // 轮次序号：索引行自带 turn，normalizeTurns 会原样透传。
                // 必须在这里声明——output schema 是 additionalProperties:false，
                // 漏一个字段会让整次 search 调用被判为非法输出（2026-11-25 实测
                // 踩过一次：hits[].turns[].turn 未声明，搜索直接报错）。
                turn: { type: 'integer' },
                // node 模式专属：该节点合并进来的助手正文与条数。
                reply: { type: 'string' },
                replies: { type: 'integer' },
                tools: { type: 'array', items: { type: 'string' } },
              },
              required: ['time', 'role', 'text'],
            },
          },
          eventCount: { type: 'integer' },
          turnCount: { type: 'integer' },
          messageCount: { type: 'integer' },
          truncated: { type: 'boolean' },
          // read 结果是否来自缓存（命中则跳过了 zstd 解压与事件解析）。
          // 必须声明：output schema 是 additionalProperties:false，
          // 返回里多一个未声明字段会让整次工具调用判为非法输出。
          cached: { type: 'boolean' },
          hits: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                sessionId: { type: 'string' },
                title: { type: 'string' },
                workspace: { type: 'string' },
                matched: { type: 'integer' },
                turns: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      time: { type: 'integer' },
                      role: { type: 'string' },
                      text: { type: 'string' },
                      // 索引行自带 turn，normalizeTurns 原样透传 → 必须声明
                      // （additionalProperties:false，漏声明 = 整次 search 报非法输出）
                      turn: { type: 'integer' },
                    },
                    required: ['time', 'role', 'text'],
                  },
                },
              },
              required: ['sessionId', 'title', 'matched', 'turns'],
            },
          },
          scanned: { type: 'integer' },
        },
        required: ['ok'],
      },
      render: (_args, value) => [{ type: 'text', text: renderTranscriptResult(value) }],
    },
    async execute(args) {
      const action = String(args?.action ?? '')
      if (action === 'list' || action === 'search') {
        const wantWs = String(args?.workspace ?? '').trim()
        let cwd = ''
        let workspaceTitle = '全库'
        let workspaceId = ''
        if (action === 'list' || wantWs !== '') {
          const found = findWorkspaceNode(args?.workspace)
          if (!found.ok) {
            return {
              ok: false,
              message: found.names?.length
                ? `${found.message}。可用的是：${found.names.join(' / ')}`
                : found.message,
              action,
            }
          }
          cwd = String(found.node.path ?? '')
          workspaceTitle = String(found.node.title ?? '')
          workspaceId = String(found.node.workspaceId ?? '')
        }

        if (action === 'list') {
          const dirs = listSessionDirs(cwd)
          return {
            ok: true,
            action,
            workspace: workspaceTitle,
            workspaceId,
            cwd,
            count: dirs.length,
            sessions: dirs,
            message: dirs.length === 0
              ? `「${workspaceTitle}」没有已落盘的会话`
              : `「${workspaceTitle}」共 ${dirs.length} 个会话（按最后活动时间倒序）`,
          }
        }

        // search（支持单工作区或跨全库）
        const persistence = persistenceOf()
        let index = null
        try {
          index = deps?.getIndex?.() ?? null
        } catch {
          index = null
        }
        const result = await searchTranscripts(persistence, cwd, {
          keyword: args?.keyword,
          maxSessions: args?.maxSessions,
          limit: args?.limit,
          index,
        })
        if (result.ok !== true) return { ok: false, action, message: result.message }
        const viaIndex = typeof result.source === 'string' && result.source.startsWith('index:')
        return {
          ok: true,
          action,
          workspace: workspaceTitle,
          workspaceId,
          cwd,
          hits: result.hits ?? [],
          count: (result.hits ?? []).length,
          scanned: result.scanned ?? 0,
          message: (result.hits ?? []).length === 0
            ? (viaIndex
                ? `在「${workspaceTitle}」已索引的 ${result.scanned ?? 0} 个会话里没找到「${args?.keyword}」`
                : `在「${workspaceTitle}」最近 ${result.scanned ?? 0} 个会话里没找到「${args?.keyword}」`)
            : `命中 ${(result.hits ?? []).length} 个会话${viaIndex ? '（全量索引）' : `（扫描 ${result.scanned ?? 0} 个）`}`,
        }
      }

      if (action === 'read') {
        let sessionId = String(args?.sessionId ?? '').trim()
        // 捷径：给了 src（条目里的 [src:xxxxxxxx]）+ workspace，直接反查会话 ID。
        const src = String(args?.src ?? '').trim()
        if (sessionId === '' && src !== '') {
          const found = findWorkspaceNode(args?.workspace)
          if (!found.ok) {
            return { ok: false, action, message: `${found.message}（用 src 定位时也要给 workspace）` }
          }
          const located = findSessionBySource(String(found.node.path ?? ''), src)
          if (located.ok !== true) return { ok: false, action, message: located.message }
          sessionId = located.sessionId
        }
        if (sessionId === '') return { ok: false, action, message: 'read 需要 sessionId 或 src（先用 list 或 search 查得）' }
        const result = await readTranscript(persistenceOf(), sessionId, {
          mode: args?.mode,
          limit: args?.limit,
          keyword: args?.keyword,
          group: args?.group,
          // 传入索引实例以启用 read 结果缓存（命中则跳过解压+解析）。
          index: (() => { try { return deps?.getIndex?.() ?? null } catch { return null } })(),
        })
        if (result.ok !== true) return { ok: false, action, sessionId, message: result.message }
        return {
          ok: true,
          action,
          sessionId,
          title: result.title ?? '',
          mode: result.mode ?? 'summary',
          group: result.group ?? 'flat',
          turns: normalizeTurns(result.turns),
          eventCount: result.eventCount ?? 0,
          turnCount: result.turnCount ?? 0,
          messageCount: result.messageCount ?? 0,
          truncated: result.truncated === true,
          cached: result.cached === true,
          message: result.group === 'node'
            ? `读取 ${sessionId}：${(result.turns ?? []).length} 个需求节点（原始 ${result.messageCount ?? 0} 条消息${result.cached === true ? '，来自缓存' : ''}）`
            : `读取 ${sessionId}：${(result.turns ?? []).length} 轮${result.cached === true ? '（来自缓存）' : ''}`,
        }
      }

      return { ok: false, message: `未知 action「${action}」（应为 list / read / search）` }
    },
  }
}

/**
 * 渲染工具结果给模型看（纯文本，逐层下钻时保持紧凑）。
 * @param {object} value
 * @returns {string}
 */
/**
 * 本地时间戳（`YYYY-MM-DD HH:mm`）。
 *
 * ⚠️ 刻意不用 `toISOString()`：它给的是 **UTC**。中文读者看到「2026-11-25 10:24」
 * 会以为那是当天上午，实际是本地 18:24——整整差 8 小时，直接毁掉「哪条会话是
 * 最近那次」的判断。2026-11-25 实测踩到：把 18:21 才结束的会话误当成“上午那次
 * 尝试”，于是基于错误前提做了一整轮复盘。
 */
function localStamp(ms) {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 本地时钟（`HH:mm`，同 localStamp 的理由）。 */
function localClock(ms) {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

export function renderTranscriptResult(value) {
  if (!value || value.ok !== true) return String(value?.message ?? '读取失败')
  const lines = []
  if (value.action === 'list') {
    lines.push(`「${value.workspace}」共 ${value.count} 个会话：`)
    for (const s of value.sessions ?? []) {
      const kb = Math.round((s.bytes ?? 0) / 1024)
      const when = s.modifiedAt ? localStamp(s.modifiedAt) : '未知时间'
      lines.push(`- ${s.sessionId}  ${kb}KB  ${when}`)
    }
    return lines.join('\n')
  }
  if (value.action === 'search') {
    if ((value.hits ?? []).length === 0) return String(value.message ?? '无命中')
    lines.push(`${value.message}（扫描 ${value.scanned} 个）`)
    for (const hit of value.hits ?? []) {
      const wsTag = hit.workspace ? `[${hit.workspace}] ` : ''
      lines.push(`\n${wsTag}【${hit.sessionId}】${hit.title || '(无标题)'} — 命中 ${hit.matched} 轮`)
      for (const turn of hit.turns ?? []) {
        lines.push(`  [${turn.role}] ${String(turn.text ?? '').slice(0, 300)}`)
      }
    }
    return lines.join('\n')
  }
  // read
  lines.push(`${value.sessionId}${value.title ? `（${value.title}）` : ''}：${(value.turns ?? []).length} ${value.group === 'node' ? '个需求节点' : '轮'}，模式 ${value.mode}`)
  for (const turn of value.turns ?? []) {
    const when = turn.time ? localClock(turn.time) : '--:--'
    if (value.group === 'node') {
      // 节点式：先给要求，再给它引出的一整串回复（合并成一段）。
      lines.push(`\n[${when}] 要求：${turn.text}`)
      if (turn.reply) lines.push(`  回复（${turn.replies} 条合并）：${turn.reply}`)
      if (Array.isArray(turn.tools) && turn.tools.length > 0) lines.push(`  工具：${turn.tools.join(', ')}`)
      continue
    }
    lines.push(`\n[${when} ${turn.role}] ${turn.text}`)
    if (Array.isArray(turn.tools) && turn.tools.length > 0) lines.push(`  工具：${turn.tools.join(', ')}`)
  }
  if (value.truncated) lines.push('\n（已截断：只返回最后若干轮，可调大 limit）')
  return lines.join('\n')
}
