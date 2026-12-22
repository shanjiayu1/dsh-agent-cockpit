/**
 * lib/memory-search.js — 记忆全局关键词检索（`memory action=search`）。
 *
 * 解决的问题（2026-11-25）：跨工作区读取本身是全互通的，但**发现层只有名字**。
 * 模型手上只有「34 个工作区名 + UUID」和寥寥几张身份卡；用户按主题说话
 * （「上次那个脑图配色的事」）时无从下手，只能猜名字或者反问用户。实测
 * 逐个排查的成本：KEY 需 13~23 次串行调用约 97KB，项目日志 478KB 不可行。
 *
 * 本模块给的是「先搜内容」而不是「先猜名字」：扫一遍 ~/.dsh/memories 下的
 * 全部记忆文件（58 个 / 734KB / 约 1,460 条），命中后回「哪个工作区、哪一轨、
 * 哪天、那句话长什么样」，模型再决定要不要 `list from=` 读全文。
 *
 * 为什么不上 FTS5（对话那边用了 trigram）：记忆只有 734KB，纯子串扫描实测
 * 9ms，比维护索引便宜；而且记忆每轮都在写（daily/project 追加），上索引等于
 * 主动引入「索引落后」这一类失效问题（对话索引刚因此修过一次）。
 *
 * 设计边界：
 *   - 只读，不碰 store、不写任何文件；
 *   - 不返回全文（要全文用 list from=），每条只给 ±30/+60 字的摘录；
 *   - 不做相关性打分（记忆条目本来就短，命中即相关），只按
 *     「轨优先级 → 日期倒序」排；
 *   - 归档文件（*-archive.md）、SUGGESTIONS.jsonl、plugin-state.json 一律不扫
 *     （冷存储/元数据，混进结果只会是噪声）。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ENTRY_DELIMITER, autoSummary, parseEntrySummary } from './store.js'
import { readWorkspaceProjection } from './workspace-binding.js'

/** 检索面：轨名 → 排序权重（小=先出现）。 */
export const TRACK_RANK = { key: 0, project: 1, daily: 2, user: 3, memory: 4 }

/** 五轨全名（target=all 时使用）。 */
export const ALL_TRACKS = ['key', 'project', 'daily', 'user', 'memory']

export const SEARCH_DEFAULT_LIMIT = 20
export const SEARCH_MAX_LIMIT = 100

const SNIPPET_BEFORE = 30
const SNIPPET_AFTER = 60
const IDENTITY_MAX = 60
const UNREGISTERED = '未登记'

/**
 * 读中枢登记表，建立「记忆目录 hex → 工作区」「工作区 ID → 节点」
 * 「母 ID → 子 ID 列表」三张表。
 * @param {string} home - 记忆根目录（通常 <home>/.dsh）。
 * @returns {{byDir: Map<string, object>, byId: Map<string, object>,
 *   childrenOf: Map<string, string[]>, nodes: object[]}}
 */
export function registryIndex(home) {
  const byDir = new Map()
  const byId = new Map()
  const childrenOf = new Map()
  let nodes = []
  try {
    const raw = readWorkspaceProjection(home)
    nodes = Array.isArray(raw?.nodes) ? raw.nodes : []
  } catch {
    return { byDir, byId, childrenOf, nodes }
  }
  for (const node of nodes) {
    const id = String(node?.workspaceId ?? '')
    if (id !== '') byId.set(id, node)
    const dir = String(node?.memoryDirName ?? '')
    if (dir !== '') byDir.set(dir, node)
  }
  for (const node of nodes) {
    const parent = String(node?.parentWorkspaceId ?? '')
    if (parent === '') continue
    const list = childrenOf.get(parent) ?? []
    list.push(String(node.workspaceId ?? ''))
    childrenOf.set(parent, list)
  }
  return { byDir, byId, childrenOf, nodes }
}

/**
 * 由近到远的「圈层」范围（progressive widening）：
 *   圈 0 = 本工作区子树
 *   圈 1 = 母工作区子树（含我与兄弟）
 *   圈 2 = 祖父子树 ……
 * 比祖先链最后一圈更外的，统一算「其余全部工作区」（兜底圈）。
 *
 * 为什么这样分：用户的检索直觉是「先看自己和同一母下的兄弟，不够再往上扩」，
 * 而全量平扫会把八竿子打不着的工作区与自己的条目平等排序。圈层让「够不够」
 * 成为一个可见的量，而不是靠运气。
 *
 * @param {object|undefined} selfNode - 当前工作区节点。
 * @param {Map<string, object>} byId - 工作区 ID → 节点。
 * @param {Map<string, string[]>} childrenOf - 母 ID → 子 ID 数组。
 * @returns {Array<{title: string, ids: Set<string>}>} 由近到远（圈 0 在前）。
 */
export function ringPlan(selfNode, byId, childrenOf) {
  const rings = []
  const seen = new Set()
  let cur = selfNode
  while (cur && !seen.has(String(cur.workspaceId))) {
    seen.add(String(cur.workspaceId))
    rings.push({
      title: String(cur.title ?? ''),
      ids: subtreeIds(new Set([String(cur.workspaceId)]), childrenOf),
    })
    cur = cur.parentWorkspaceId ? byId.get(String(cur.parentWorkspaceId)) : null
  }
  return rings
}

/**
 * 某工作区 + 它的全部子孙。workspace 范围限定用：说「在核心下面找」时，
 * 用户指的自然是整条分支，而不是只有「核心」那一个目录。
 * @param {Set<string>} roots - 命中的根工作区 ID。
 * @param {Map<string, string[]>} childrenOf - 母 ID → 子 ID 数组。
 * @returns {Set<string>} 含根与全部后代的 ID 集合。
 */
export function subtreeIds(roots, childrenOf) {
  const out = new Set()
  const queue = [...roots]
  while (queue.length > 0) {
    const id = queue.shift()
    if (out.has(id)) continue
    out.add(id)
    for (const child of childrenOf.get(id) ?? []) queue.push(child)
  }
  return out
}

/**
 * 从某工作区往上收集祖先标题（由近到远）。
 * @param {object|undefined} node - 起始工作区节点。
 * @param {Map<string, object>} byId - 工作区 ID → 节点。
 * @returns {Array<{title: string, id: string}>}
 */
export function ancestorNodes(node, byId) {
  const out = []
  const seen = new Set()
  let cur = node?.parentWorkspaceId ? byId.get(String(node.parentWorkspaceId)) : null
  while (cur && !seen.has(cur.workspaceId)) {
    seen.add(cur.workspaceId)
    out.push({ title: String(cur.title ?? ''), id: String(cur.workspaceId ?? '') })
    cur = cur.parentWorkspaceId ? byId.get(String(cur.parentWorkspaceId)) : null
  }
  return out
}

/**
 * 列出可检索的记忆文件（不含归档与元数据文件）。
 * @param {string} root - 记忆目录（~/.dsh/memories）。
 * @returns {Array<{path: string, track: string, dirHex: string, fileDate: string}>}
 */
export function collectMemoryFiles(root) {
  const out = []
  const push = (path, track, dirHex = '', fileDate = '') => {
    try {
      if (statSync(path).isFile()) out.push({ path, track, dirHex, fileDate })
    } catch {
      // 文件不存在：正常情况（多数项目没有 MEMORY.md/USER.md），跳过即可
    }
  }
  push(join(root, 'MEMORY.md'), 'memory')
  push(join(root, 'USER.md'), 'user')
  let dailyNames = []
  try {
    dailyNames = readdirSync(join(root, 'daily'))
  } catch {
    // 没有日报目录
  }
  for (const name of dailyNames) {
    if (!name.endsWith('.md') || name.includes('archive')) continue
    push(join(root, 'daily', name), 'daily', '', name.slice(0, 10))
  }
  let dirs = []
  try {
    dirs = readdirSync(join(root, 'projects'), { withFileTypes: true })
  } catch {
    // 没有项目目录
  }
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue
    push(join(root, 'projects', dir.name, 'KEY.md'), 'key', dir.name)
    push(join(root, 'projects', dir.name, 'MEMORY.md'), 'project', dir.name)
  }
  return out
}

/** 把条目正文压成单行（摘录里不需要保留换行）。 */
function oneLine(text) {
  return String(text).replace(/\s+/g, ' ').trim()
}

/** 从条目头部提取持久 8 位 ID（`[id:xxxxxxxx]`）。 */
function extractId(entry) {
  const m = /^\[id:([0-9a-f]{8})\]\s*/.exec(String(entry ?? ''))
  return m ? m[1] : ''
}

/** 从条目头部提取显式摘要（`[summary:...]`），无则取正文前 90 字。 */
function summarySnippetOf(entry) {
  const explicit = parseEntrySummary(entry)
  if (explicit !== null && explicit.trim() !== '') return oneLine(explicit)
  return oneLine(autoSummary(entry, 90))
}

/** 读取 <root>/relations.json，返回无向邻接表（手工边优先于策展边）。 */
export function loadRelationGraph(root) {
  const adj = new Map()
  if (!root) return adj
  let raw
  try {
    raw = JSON.parse(readFileSync(join(root, 'relations.json'), 'utf8'))
  } catch {
    return adj
  }
  const edges = Array.isArray(raw?.edges) ? raw.edges : []
  const addEdge = (a, b, label, source) => {
    if (!adj.has(a)) adj.set(a, [])
    adj.get(a).push({ peerId: b, label: String(label ?? ''), source: String(source ?? 'curated') })
  }
  for (const edge of edges) {
    const a = String(edge?.from ?? '').trim()
    const b = String(edge?.to ?? '').trim()
    if (!a || !b || a === b) continue
    addEdge(a, b, edge.label || edge.group || '', edge.source)
    addEdge(b, a, edge.label || edge.group || '', edge.source)
  }
  for (const list of adj.values()) {
    list.sort((x, y) => (x.source === 'manual' ? 0 : 1) - (y.source === 'manual' ? 0 : 1))
  }
  return adj
}

/** 从条目头部取日期/时间（项目轨 `[日期 时间]`，日报 `[HH:MM]`；先剥 `[id:…]` 并跳过 `[src:…]` / `[git …]`）。 */
function headOf(entry) {
  let clean = String(entry ?? '').replace(/^\[id:[0-9a-f]{8}\]\s*/, '')
  const timeMatch = /^\[([^\]]{1,32})\]\s*/.exec(clean)
  if (timeMatch === null) return { when: '', dailyWorkspace: '' }
  const when = String(timeMatch[1])
  clean = clean.slice(timeMatch[0].length)
  clean = clean.replace(/^\[src:[0-9a-f]{8}\]\s*/, '')
  while (/^\[git [^\]]+\]\s*/.test(clean)) {
    clean = clean.replace(/^\[git [^\]]+\]\s*/, '')
  }
  const wsMatch = /^\[([^\]]{1,32})\]\s*/.exec(clean)
  return { when, dailyWorkspace: wsMatch === null ? '' : String(wsMatch[1]) }
}

/** 截取命中位置附近的摘录。 */
function snippetOf(entry, at, length) {
  const start = Math.max(0, at - SNIPPET_BEFORE)
  const end = Math.min(entry.length, at + length + SNIPPET_AFTER)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < entry.length ? '…' : ''
  return `${prefix}${oneLine(entry.slice(start, end))}${suffix}`
}

/**
 * 全局检索记忆。
 *
 * @param {object} options
 * @param {string} options.root - 记忆目录（~/.dsh/memories）。
 * @param {string} options.home - 记忆根目录（~/.dsh，供读中枢登记表）。
 * @param {string} options.keyword - 关键词；空格分隔视为 AND（全部出现才命中）。
 * @param {string} [options.target] - 'all' 或单一轨名；缺省视为 'all'。
 * @param {string} [options.workspace] - 可选范围限定：工作区名/ID 的子串。
 * @param {number} [options.limit] - 返回上限（默认 20，上限 100）。
 * @param {string} [options.selfWorkspaceId] - 当前会话所属工作区 ID（标「本项目 / 已继承」）。
 * @returns {{ok: boolean, message: string, matches?: string[], hits?: object[],
 *   scanned?: {files: number, entries: number}, total?: number}}
 */
export function searchMemory(options = {}) {
  const keyword = String(options.keyword ?? '').trim()
  if (keyword === '') return { ok: false, message: 'search 需要 keyword（要搜的关键词）' }
  const tokens = keyword.toLowerCase().split(/\s+/).filter(Boolean)
  const first = tokens[0] ?? ''

  const target = String(options.target ?? 'all')
  const tracks = target === 'all' ? ALL_TRACKS : [target]
  if (target !== 'all' && !Object.hasOwn(TRACK_RANK, target)) {
    return { ok: false, message: `search 的 target 只支持 all / ${ALL_TRACKS.join(' / ')}` }
  }

  const reg = registryIndex(String(options.home ?? ''))
  const selfId = String(options.selfWorkspaceId ?? '')
  const selfNode = selfId !== '' ? reg.byId.get(selfId) : undefined
  // 「已在继承上下文」判据：命中来自我的祖先工作区的 KEY 轨（hierarchy 只继承 KEY）
  const inheritedIds = new Set(ancestorNodes(selfNode, reg.byId).map((a) => a.id))

  // 工作区范围限定（可选）：标题或 ID 的子串，命中多个则都在范围内。
  // 语义是「这条分支」：命中核心时，核心的子孙工作区一并算在范围内——
  // 用户说「在核心下面找」指的就是整条分支，而不是核心那一个目录。
  let scopeIds = null
  let scopeNames = []
  let scopeLabel = ''
  if (options.workspace !== undefined && String(options.workspace).trim() !== '') {
    const needle = String(options.workspace).trim().toLowerCase()
    const roots = new Set()
    for (const node of reg.nodes) {
      const id = String(node?.workspaceId ?? '')
      const title = String(node?.title ?? '')
      if (id.toLowerCase().includes(needle) || title.toLowerCase().includes(needle)) roots.add(id)
    }
    if (roots.size === 0) {
      const names = reg.nodes.slice(0, 15).map((n) => String(n?.title ?? '')).filter(Boolean)
      return { ok: false, message: `没有找到工作区「${options.workspace}」。可用的是：${names.join(' / ')}` }
    }
    scopeIds = subtreeIds(roots, reg.childrenOf)
    // 日报条目只带工作区标题，没有 ID：把范围内的标题先算好，逐条比对用
    scopeNames = [...scopeIds].map((id) => String(reg.byId.get(id)?.title ?? '')).filter(Boolean)
    const rootNames = [...roots].map((id) => String(reg.byId.get(id)?.title ?? id)).join('/')
    const extra = scopeIds.size - roots.size
    scopeLabel = extra > 0
      ? ` · 限定工作区 ${rootNames}（含 ${extra} 个子工作区）`
      : ` · 限定工作区 ${rootNames}`
  }

  const limit = Number.isInteger(options.limit) && options.limit > 0
    ? Math.min(options.limit, SEARCH_MAX_LIMIT)
    : SEARCH_DEFAULT_LIMIT

  // ── 圈层（progressive widening）──
  // 默认 expand：先自己子树、再母分支、再祖父分支……最后兜底到其余全部。
  // scope=all 或显式 workspace= 时不走圈层（前者等同旧的全量平扫，后者是用户指定范围）。
  const wantRings = String(options.scope ?? 'expand') !== 'all' && scopeIds === null && selfNode !== undefined
  const rings = wantRings ? ringPlan(selfNode, reg.byId, reg.childrenOf) : []
  // 日报条目只带工作区标题：建一张标题 → ID 的表，尽量把它归到正确的圈
  const titleToId = new Map()
  for (const node of reg.nodes) {
    const title = String(node?.title ?? '')
    if (title !== '' && !titleToId.has(title)) titleToId.set(title, String(node.workspaceId ?? ''))
  }
  /** 命中属于第几圈；不属于任何祖先分支的落最后一圈（「其余全部」）。 */
  const ringOf = (workspaceId) => {
    if (rings.length === 0) return 0
    for (let i = 0; i < rings.length; i += 1) {
      if (rings[i].ids.has(workspaceId)) return i
    }
    return rings.length
  }

  const files = collectMemoryFiles(String(options.root ?? ''))
  const relations = tracks.includes('key') ? loadRelationGraph(String(options.root ?? '')) : new Map()
  const keyIndex = new Map()
  const hits = []
  let filesScanned = 0
  let entriesScanned = 0

  for (const file of files) {
    if (!tracks.includes(file.track)) continue
    let text = ''
    try {
      text = readFileSync(file.path, 'utf8')
    } catch {
      continue
    }
    filesScanned += 1
    const node = file.dirHex !== '' ? reg.byDir.get(file.dirHex) : undefined
    const wsTitle = file.dirHex === ''
      ? ''
      : (node ? String(node.title ?? '') : `${UNREGISTERED} ${file.dirHex}`)
    const wsId = node ? String(node.workspaceId ?? '') : ''
    const identity = node ? oneLine(node.identity ?? '').slice(0, IDENTITY_MAX) : ''
    const chain = node ? ancestorNodes(node, reg.byId).map((a) => a.title).join('←') : ''
    for (const raw of text.split(ENTRY_DELIMITER)) {
      const entry = raw.trim()
      if (entry === '') continue
      entriesScanned += 1
      const entryId = file.track === 'key' ? extractId(entry) : ''
      if (entryId !== '' && relations.size > 0) {
        const h0 = headOf(entry)
        keyIndex.set(entryId, {
          entryId,
          track: 'key',
          workspace: wsTitle,
          workspaceId: wsId,
          ring: ringOf(wsId),
          when: h0.when,
          snippet: summarySnippetOf(entry),
          chain,
          identity,
          isSelf: wsId !== '' && wsId === selfId,
          inherited: wsId !== '' && inheritedIds.has(wsId),
        })
      }
      const low = entry.toLowerCase()
      if (!tokens.every((token) => low.includes(token))) continue
      const at = low.indexOf(first)
      const head = headOf(entry)
      // 日报是全工作区混排的流水账：工作区名在**第二个括号**里，日期在文件名
      const who = file.track === 'daily'
        ? (head.dailyWorkspace || '（日报）')
        : wsTitle
      const when = file.track === 'daily' && file.fileDate !== ''
        ? `${file.fileDate} ${head.when}`
        : head.when
      if (scopeIds !== null && file.track !== 'daily') {
        if (wsId === '' || !scopeIds.has(wsId)) continue
      }
      if (scopeIds !== null && file.track === 'daily') {
        if (!scopeNames.some((name) => who.includes(name))) continue
      }
      // 圈层归属：项目轨用自己的 ID；日报用标题反查（查不到就落最后一圈）
      const ringId = file.track === 'daily' ? (titleToId.get(who) ?? '') : wsId
      hits.push({
        entryId,
        track: file.track,
        workspace: who,
        workspaceId: wsId,
        ring: ringOf(ringId),
        when,
        snippet: snippetOf(entry, at, first.length),
        chain,
        identity,
        isSelf: wsId !== '' && wsId === selfId,
        inherited: file.track === 'key' && wsId !== '' && inheritedIds.has(wsId),
      })
    }
  }

  // 排序：圈层由近到远 → 轨优先级（key 先）→ 同轨按时间倒序（无日期垫底）
  hits.sort((a, b) => {
    const ga = a.ring ?? 0
    const gb = b.ring ?? 0
    if (ga !== gb) return ga - gb
    const ra = TRACK_RANK[a.track] ?? 99
    const rb = TRACK_RANK[b.track] ?? 99
    if (ra !== rb) return ra - rb
    if (a.when !== b.when) return a.when < b.when ? 1 : -1
    return 0
  })

  // ── 1-hop 语义关联扩展（relations.json）──
  // 取排在最前的至多 5 条直接命中的 KEY 为种子，沿 relations.json 走 1 步拉出强关联 KEY；
  // 限额最多占 limit 的 1/3（上限 6 条），既不挤掉头部直接命中，又保证跨区关联不被截断。
  const expanded = []
  if (relations.size > 0 && hits.length > 0) {
    const directIds = new Set(hits.map((h) => h.entryId).filter(Boolean))
    const seenExpand = new Set()
    const maxExpand = Math.min(6, Math.max(2, Math.floor(limit / 3)))
    const seeds = hits.filter((h) => h.track === 'key' && h.entryId).slice(0, 5)
    for (const seed of seeds) {
      const neighbors = relations.get(seed.entryId) ?? []
      for (const edge of neighbors) {
        if (expanded.length >= maxExpand) break
        if (directIds.has(edge.peerId) || seenExpand.has(edge.peerId)) continue
        const targetEntry = keyIndex.get(edge.peerId)
        if (!targetEntry) continue
        if (scopeIds !== null && (targetEntry.workspaceId === '' || !scopeIds.has(targetEntry.workspaceId))) continue
        seenExpand.add(edge.peerId)
        expanded.push({
          ...targetEntry,
          relatedFrom: seed.workspace || seed.entryId,
          relatedLabel: edge.label,
          relatedSource: edge.source,
        })
      }
      if (expanded.length >= maxExpand) break
    }
  }

  const directQuota = expanded.length > 0 ? Math.max(1, limit - expanded.length) : limit
  const directShown = hits.slice(0, directQuota)
  const shown = [...directShown, ...expanded]
  const more = hits.length > directShown.length ? `，另有 ${hits.length - directShown.length} 条未显示（可调 limit）` : ''
  const relNote = expanded.length > 0 ? `（含 ${expanded.length} 条 1-hop 关联 KEY）` : ''

  // 圈层说明：告诉模型「已经覆盖到哪一圈、外层还剩多少」——
  // 否则它会把「前 20 条里没有」误当成「全部没有」。
  let ringNote = ''
  if (rings.length > 0 && shown.length > 0) {
    const reached = shown.reduce((max, hit) => Math.max(max, hit.ring ?? 0), 0)
    const labels = []
    for (let i = 0; i <= reached; i += 1) {
      labels.push(i === 0 ? '本项目' : (i < rings.length ? `${rings[i].title}分支` : '其余全部'))
    }
    const outer = hits.filter((hit) => (hit.ring ?? 0) > reached).length
    ringNote = ` · 覆盖圈层 ${labels.join('→')}`
      + (outer > 0 ? `，更外层还有 ${outer} 条（scope=all 可一次取全）` : '')
  }

  const message = hits.length === 0
    ? `检索「${keyword}」没有命中（扫描 ${filesScanned} 个文件 / ${entriesScanned} 条${scopeLabel}）——换关键词，或换 target 轨`
    : `检索「${keyword}」命中 ${hits.length} 条（显示 ${shown.length}${relNote}${more}）· 扫描 ${filesScanned} 个文件 / ${entriesScanned} 条${scopeLabel}${ringNote}`
  return {
    ok: true,
    message,
    // 零命中时不带 matches（渲染层就不会多打一个空段落）
    ...(shown.length > 0 ? { matches: shown.map(formatSearchHit) } : {}),
    hits: shown,
    scanned: { files: filesScanned, entries: entriesScanned },
    total: hits.length,
  }
}

/**
 * 把一条命中渲染成展示文本（两行：来源行 + 摘录行）。
 * @param {object} hit - searchMemory 产生的命中。
 * @returns {string}
 */
export function formatSearchHit(hit) {
  const parts = [`【${hit.workspace || '（未登记）'} / ${hit.track}】`]
  if (hit.when !== '') parts.push(hit.when)
  if (hit.isSelf) parts.push('（本项目）')
  if (hit.chain !== '') parts.push(`母:${hit.chain}`)
  if (hit.identity !== '') parts.push(`职责:${hit.identity}`)
  if (hit.inherited) parts.push('（母级规则 · 已在继承上下文）')
  if (hit.relatedFrom) {
    const tag = hit.relatedLabel ? `${hit.relatedFrom} · ${hit.relatedLabel}` : hit.relatedFrom
    parts.push(`（关联 ← ${tag}）`)
  }
  return `${parts.join(' ')}\n   ${hit.snippet}`
}