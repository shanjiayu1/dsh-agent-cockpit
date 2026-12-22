/**
 * dsh-memory — 零依赖 stdio MCP Server，让 ACP（NTR 模式）外部 Agent 原生接入 DSH 记忆系统。
 *
 * 复用 dsh-personal-memory 现有模块：
 *   - memory_context   : 全局 MEMORY/USER + 当前工作区职责卡 + 本项目与 5 层祖先 KEY 摘要
 *   - memory_search    : 圈层由近到远扩搜 + relations.json 1-hop 语义关联提权
 *   - memory_expand    : 按 8 位持久 [id:xxxxxxxx] 展开任意工作区 KEY 全文
 *   - memory_propose   : 提交候选 KEY 到待确认审核队列（优先走本地 DSH enqueue API，离线回退 SUGGESTIONS.jsonl）
 *   - transcript_search: 跨工作区 + 多词 AND 检索历史对话（复用 FTS5 trigram 索引）
 *
 * 协议：newline-delimited JSON-RPC 2.0 over stdio。stdout 仅输出协议帧，诊断走 stderr。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  MemoryStore,
  parseEntries,
  parseEntrySummary,
  autoSummary,
  SuggestionQueue,
} from '../lib/store.js'
import {
  memoryHome,
  memoryBinding,
  memorySuggestionAgent,
} from '../lib/workspace-binding.js'
import { enqueueSuggestion, findSimilarMemoryEntries } from '../lib/review.js'
import {
  renderAncestorBlock,
  readWorkspaces,
} from '../lib/hierarchy/hierarchy.js'
import {
  searchMemory,
  formatSearchHit,
  registryIndex,
} from '../lib/memory-search.js'
import { TranscriptIndex } from '../lib/transcript-index.js'
import { findWorkspaceNode, listSessionDirs } from '../lib/transcript.js'

export const SERVER_NAME = 'dsh-memory'
export const SERVER_VERSION = '1.0.0'
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
export const SERVER_INSTRUCTIONS = [
  'dsh-memory 提供 DSH 个人与项目记忆的渐进式读写能力：',
  '1. memory_context：开始新任务时先调用一次（传当前 cwd），读取全局 MEMORY/USER、当前工作区职责卡，以及本项目与 5 层母工作区的 KEY 摘要（每条带 8 位 ID）。',
  '2. memory_expand：从摘要或检索结果看到相关条目时，按 8 位 ID 展开单条 KEY 全文。',
  '3. memory_search：按关键词（支持空格多词 AND）由近到远扩搜全库记忆（可限定 key/project/daily/memory/user 轨道）。',
  '4. transcript_search：需要回忆历史对话细节时，跨工作区或按指定工作区检索历史会话正文。',
  '5. memory_log：完成有实质进展或变更的任务后，按需追加简明记录到今日 daily 与当前项目 project 日志（一次可同时写两轨）。',
  '6. memory_propose：仅在形成可复用的规则、关键决策或踩坑结论时提交候选 KEY 到待确认队列（附一句简明 summary），不要提交一次性过程流水账。',
].join('\n')

function getMemRoot() {
  return join(memoryHome(), 'memories')
}

function logStderr(msg) {
  process.stderr.write(`[dsh-memory] ${msg}\n`)
}

function extractEntryId(entry) {
  const m = String(entry ?? '').match(/^\[id:([0-9a-f]{8})\]/)
  return m ? m[1] : ''
}

function formatKeySummaryLine(entry) {
  const id = extractEntryId(entry)
  const summary = parseEntrySummary(entry) || autoSummary(entry, 100)
  return id ? `- [${id}] ${summary}` : `- ${summary}`
}

function safeReadText(filePath) {
  try {
    return existsSync(filePath) ? readFileSync(filePath, 'utf8') : ''
  } catch {
    return ''
  }
}

/** 1. memory_context: 装配全局记忆 + 当前工作区职责/KEY摘要 + 5层祖先继承摘要 */
export function toolMemoryContext(args = {}) {
  const home = memoryHome()
  const root = getMemRoot()
  const cwd = String(args.cwd || process.cwd()).trim()
  const binding = memoryBinding(cwd, root, home)
  const parts = []

  // 全局 MEMORY.md & USER.md
  const globalMem = parseEntries(safeReadText(join(root, 'MEMORY.md')))
  if (globalMem.length > 0) {
    parts.push('## 全局长期记忆 (MEMORY.md)\n' + globalMem.map((e) => `- ${e.trim()}`).join('\n'))
  }
  const userProfile = safeReadText(join(root, 'USER.md')).trim()
  if (userProfile) {
    parts.push('## 用户偏好 (USER.md)\n' + userProfile)
  }

  // 当前工作区信息 + 职责卡 + 本项目 KEY 摘要
  if (binding) {
    const title = binding.title || binding.memoryDirName
    const identity = String(binding.identity || '').trim()
    const header = [`## 当前工作区：${title} (${binding.workspaceId || binding.memoryDirName})`]
    if (identity) header.push(`职责：${identity}`)
    const keyEntries = parseEntries(safeReadText(join(binding.directory, 'KEY.md')))
    if (keyEntries.length > 0) {
      header.push(`本项目 KEY 共 ${keyEntries.length} 条（用 memory_expand 传 8 位 id 可读全文）：`)
      for (const e of keyEntries) header.push(formatKeySummaryLine(e))
    } else {
      header.push('本项目暂无 KEY。')
    }
    parts.push(header.join('\n'))
  } else {
    parts.push(`## 当前目录未绑定已登记工作区\ncwd: ${cwd}`)
  }

  // 祖先继承 KEY 摘要（复用 hierarchy.js 现行 5层/5000/10000 预算与倒序保最新逻辑）
  const ancestorBlock = renderAncestorBlock(
    cwd,
    { memoryDir: root, maxDepth: 5, layerBudget: 5000, totalBudget: 10000 }
  )
  if (ancestorBlock && ancestorBlock.trim()) {
    parts.push('## 母工作区继承 KEY\n' + ancestorBlock.trim())
  }

  return parts.join('\n\n')
}

/** 2. memory_search: 圈层扩搜 + relations.json 1-hop 提权 */
export function toolMemorySearch(args = {}) {
  const keyword = String(args.keyword ?? '').trim()
  if (!keyword) throw new Error('keyword 不能为空')
  const home = memoryHome()
  const root = getMemRoot()
  const cwd = String(args.cwd || process.cwd()).trim()
  const binding = memoryBinding(cwd, root, home)
  const target = String(args.target || 'all')
  const workspace = args.workspace ? String(args.workspace).trim() : undefined
  const limit = Number.isInteger(args.limit) && args.limit > 0 ? Math.min(args.limit, 50) : 20

  const res = searchMemory({
    root,
    home,
    keyword,
    target,
    workspace,
    limit,
    selfWorkspaceId: binding?.workspaceId || '',
    scope: workspace ? 'all' : 'expand',
  })
  if (!res.ok) return res.message || '搜索失败'
  if (!res.hits || res.hits.length === 0) {
    return res.message || `未找到「${keyword}」相关记忆`
  }
  const lines = [res.message || `命中 ${res.hits.length} 条记忆：`]
  for (const hit of res.hits) {
    lines.push(formatSearchHit(hit))
  }
  return lines.join('\n')
}

/** 3. memory_expand: 按 8 位持久 ID 展开单条 KEY 全文 */
export function toolMemoryExpand(args = {}) {
  const id = String(args.id ?? '').trim().toLowerCase().replace(/^\[id:|\]$/g, '')
  if (!/^[0-9a-f]{8}$/.test(id)) {
    throw new Error('id 必须是 8 位十六进制字符（如 db19cf1a）')
  }
  const home = memoryHome()
  const root = getMemRoot()
  const idx = registryIndex(home)

  // 先查全局 MEMORY.md
  for (const e of parseEntries(safeReadText(join(root, 'MEMORY.md')))) {
    if (extractEntryId(e) === id) {
      return `【全局 MEMORY.md | ${id}】\n${e}`
    }
  }

  // 扫所有 projects/*/KEY.md
  const projDir = join(root, 'projects')
  if (existsSync(projDir)) {
    for (const dirName of readdirSync(projDir)) {
      const keyPath = join(projDir, dirName, 'KEY.md')
      if (!existsSync(keyPath)) continue
      for (const e of parseEntries(safeReadText(keyPath))) {
        if (extractEntryId(e) === id) {
          const node = idx.byDir.get(dirName)
          const wsName = node?.title || dirName
          return `【${wsName} (${dirName}) | ${id}】\n${e}`
        }
      }
    }
  }
  return `未找到 id=${id} 对应的 KEY 条目。`
}

/** 读取本机 DSH 动态 HTTP 端口（优先 DSH_PORT 环境变量，再回退 dsh-mobile-bridge/config.json） */
function readDshPort(home) {
  const envPort = Number(process.env.DSH_PORT)
  if (Number.isInteger(envPort) && envPort > 0) return envPort
  try {
    const cfgPath = join(home, 'dsh-mobile-bridge', 'config.json')
    if (!existsSync(cfgPath)) return null
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'))
    const p = Number(cfg?.dshPort)
    return Number.isInteger(p) && p > 0 ? p : null
  } catch {
    return null
  }
}

function postJson(port, urlPath, bodyObj, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(bodyObj)
    const req = httpRequest({
      hostname: '127.0.0.1',
      port,
      path: urlPath,
      method: 'POST',
      timeout: timeoutMs,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload, 'utf8'),
      },
    }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve({ status: res.statusCode ?? 0, text })
      })
    })
    req.on('timeout', () => { req.destroy(new Error('timeout')) })
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

/** 4. memory_propose: 提交候选 KEY 到待确认审核队列 */
export async function toolMemoryPropose(args = {}) {
  let content = String(args.content ?? '').trim()
  if (!content) throw new Error('content 不能为空')
  if (content.includes('\n§\n')) throw new Error('content 不能包含条目分隔符 §')

  const rawSummary = String(args.summary ?? '').trim().replace(/[\[\]\r\n]/g, '')
  if (rawSummary && !content.includes('[summary:')) {
    content = `[summary:${rawSummary}] ${content}`
  }

  const home = memoryHome()
  const root = getMemRoot()
  const cwd = String(args.cwd || process.cwd()).trim()
  const workspaceId = args.workspaceId ? String(args.workspaceId).trim() : undefined
  const source = String(args.source || 'acp-mcp').trim()
  const agentShape = memorySuggestionAgent({ cwd, workspaceId }, null)
  const conflicts = findSimilarMemoryEntries(new MemoryStore(root), 'key', content, agentShape)
  const conflictNote = conflicts.length > 0
    ? '\n\n⚠️ 检测到同工作区存在相似或可能冲突的现有 KEY（审核时可选择「采纳并归档此旧条」）：\n'
      + conflicts.map((c) => `- ${c.id ? `[${c.id}] ` : ''}(${Math.round(c.score * 100)}%) ${c.summary || c.excerpt}`).join('\n')
    : ''

  // 优先走本地 DSH HTTP enqueue API（实时刷新工作台「待确认记忆」红点）
  const port = readDshPort(home)
  if (port) {
    try {
      const resp = await postJson(port, '/memory-evolve/api/suggestions/enqueue', {
        entries: [{ content, target: 'key', cwd, ...(workspaceId ? { workspaceId } : {}) }],
        source,
      })
      if (resp.status >= 200 && resp.status < 300) {
        return `已提交至 DSH 待确认记忆队列（HTTP ${resp.status}，端口 ${port}）：${resp.text}${conflictNote}`
      }
    } catch (err) {
      logStderr(`enqueue HTTP fallback (${err.message})`)
    }
  }

  // 离线兜底：直接经 SuggestionQueue + enqueueSuggestion 写入 SUGGESTIONS.jsonl
  const binding = memoryBinding(workspaceId ? { memoryWorkspaceId: workspaceId, session: { header: { cwd } } } : cwd, root, home)
  const resolvedWorkspaceId = workspaceId || binding?.workspaceId || ''
  const agent = memorySuggestionAgent({ cwd, workspaceId: resolvedWorkspaceId }, null)
  const queue = new SuggestionQueue(join(root, 'SUGGESTIONS.jsonl'))
  const reason = args.reason ? String(args.reason).trim() : null
  const outcome = enqueueSuggestion(queue, 'key', content, reason || null, agent, source)
  const deduped = typeof outcome.message === 'string' && outcome.message !== ''
  const baseMsg = deduped
    ? '队列中已存在相同候选条目（已去重）。'
    : `DSH 未响应 HTTP，已离线写入待确认队列 SUGGESTIONS.jsonl（工作区：${binding?.title || cwd}）。`
  return baseMsg + conflictNote
}

/** 5. memory_log: 受控追加 daily / project 过程日志（支持单次写两轨） */
export function toolMemoryLog(args = {}) {
  const daily = String(args.daily ?? '').trim()
  const project = String(args.project ?? '').trim()
  if (!daily && !project) {
    throw new Error('daily 和 project 至少需要提供一项非空内容')
  }
  const root = getMemRoot()
  const cwd = String(args.cwd || process.cwd()).trim()
  const workspaceId = args.workspaceId ? String(args.workspaceId).trim() : undefined
  const store = new MemoryStore(root)
  const agent = memorySuggestionAgent({ cwd, workspaceId }, null)
  const lines = []
  if (daily) {
    const out = store.add('daily', daily, agent)
    lines.push(`daily: ${out.message || (out.ok ? '已写入' : '写入失败')}`)
  }
  if (project) {
    const out = store.add('project', project, agent)
    lines.push(`project: ${out.message || (out.ok ? '已写入' : '写入失败')}`)
  }
  return lines.join('\n')
}

/** 5. transcript_search: 跨工作区 + 多词 AND 检索历史对话（FTS5 trigram） */
export function toolTranscriptSearch(args = {}) {
  const keyword = String(args.keyword ?? '').trim()
  if (!keyword) throw new Error('keyword 不能为空')
  const home = memoryHome()
  const root = getMemRoot()
  const dbPath = join(root, 'transcript-index.sqlite')
  if (!existsSync(dbPath)) {
    return '会话索引 transcript-index.sqlite 尚未生成，请先在 DSH 中打开一次。'
  }

  let sessionIds
  let scopeLabel = '全库'
  const wantWs = String(args.workspace ?? '').trim()
  if (wantWs) {
    const found = findWorkspaceNode(wantWs)
    if (!found.ok) return found.message
    scopeLabel = found.node.title || wantWs
    const dirs = listSessionDirs(String(found.node.path ?? ''))
    if (dirs.length === 0) return `「${scopeLabel}」没有已落盘会话`
    sessionIds = dirs.map((d) => d.sessionId)
  }

  // 建立 sessionId -> workspaceTitle 映射
  const bySession = new Map()
  for (const node of readWorkspaces(home)) {
    if (!node?.path || !node?.title) continue
    for (const d of listSessionDirs(node.path)) {
      if (!bySession.has(d.sessionId)) bySession.set(d.sessionId, node.title)
    }
  }

  const maxSessions = Number.isInteger(args.maxSessions) && args.maxSessions > 0
    ? Math.min(args.maxSessions, 50) : 15
  const perSession = Number.isInteger(args.limit) && args.limit > 0
    ? Math.min(args.limit, 20) : 5

  const index = new TranscriptIndex(dbPath)
  try {
    if (!index.available) return `会话索引不可用：${index.reason}`
    const res = index.search(keyword, { sessionIds, perSession, maxSessions })
    if (!res.ok) return `检索失败：${res.reason}`
    if (res.hits.length === 0) return `在「${scopeLabel}」(${res.scanned} 个已索引会话) 中未命中「${keyword}」`
    const lines = [`在「${scopeLabel}」命中 ${res.hits.length} 个会话（mode=${res.mode}，索引共 ${res.scanned} 个）：`]
    for (const hit of res.hits) {
      const ws = bySession.get(hit.sessionId)
      lines.push(`\n${ws ? `[${ws}] ` : ''}【${hit.sessionId}】命中 ${hit.matched} 轮`)
      for (const t of hit.turns) {
        lines.push(`  [T${t.turn} ${t.role}] ${String(t.text).slice(0, 260).replace(/\s+/g, ' ')}`)
      }
    }
    return lines.join('\n')
  } finally {
    index.close()
  }
}

export const TOOLS = [
  {
    name: 'memory_context',
    description: '读取 DSH 记忆上下文：全局 MEMORY/USER、当前工作区职责卡与本项目 KEY 摘要，以及 5 层母工作区继承 KEY 摘要。建议在开始新任务时优先调用一次。',
    inputSchema: {
      type: 'object',
      properties: {
        cwd: { type: 'string', description: '当前工作区绝对路径（可选，默认当前进程 cwd）' },
      },
    },
  },
  {
    name: 'memory_search',
    description: '按关键字搜索全库 DSH 记忆（支持空格多词 AND、由近到远圈层扩搜 + relations.json 1-hop 跨区语义关联提权）。',
    inputSchema: {
      type: 'object',
      required: ['keyword'],
      properties: {
        keyword: { type: 'string', description: '搜索关键词（支持空格分隔多词 AND）' },
        cwd: { type: 'string', description: '当前工作区路径（用于决定由近到远圈层中心）' },
        target: { type: 'string', enum: ['all', 'key', 'project', 'daily', 'memory', 'user'], description: '限定轨道，默认 all' },
        workspace: { type: 'string', description: '可选：限定工作区名称或 ID' },
        limit: { type: 'integer', description: '最多返回条数，默认 20，上限 50' },
      },
    },
  },
  {
    name: 'memory_expand',
    description: '按 8 位十六进制持久 ID 展开单条 KEY 的完整正文（支持跨工作区展开）。',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: '8 位十六进制 KEY ID，如 db19cf1a' },
      },
    },
  },
  {
    name: 'memory_propose',
    description: '将新发现的规则、决策或踩坑提交到 DSH 待确认记忆审核队列（target=key），不直接修改 KEY.md，由用户在工作台确认。',
    inputSchema: {
      type: 'object',
      required: ['content'],
      properties: {
        content: { type: 'string', description: '候选 KEY 正文（简明可执行约束，不含 § 分隔符）' },
        summary: { type: 'string', description: '可选：一句话摘要（≤100字，不要含方括号）' },
        cwd: { type: 'string', description: '归属工作区绝对路径（默认当前 cwd）' },
        workspaceId: { type: 'string', description: '可选：显式工作区 ID' },
        source: { type: 'string', description: '可选：来源标记，默认 acp-mcp' },
      },
    },
  },
  {
    name: 'memory_log',
    description: '追加今日全局日志（daily）或当前工作区项目日志（project），可一次同时写入两轨，用于 ACP 会话完成实质工作后的轻量留痕。',
    inputSchema: {
      type: 'object',
      properties: {
        daily: { type: 'string', description: '可选：追加到今日全局 daily 日志的简明内容' },
        project: { type: 'string', description: '可选：追加到当前工作区 project 日志的简明内容' },
        cwd: { type: 'string', description: '归属工作区绝对路径（默认当前 cwd）' },
        workspaceId: { type: 'string', description: '可选：显式工作区 ID' },
      },
    },
  },
  {
    name: 'transcript_search',
    description: '搜索 DSH 历史会话正文（FTS5 trigram 索引，支持空格多词 AND；省略 workspace 时跨全库所有工作区检索）。',
    inputSchema: {
      type: 'object',
      required: ['keyword'],
      properties: {
        keyword: { type: 'string', description: '搜索关键词（支持空格分隔多词 AND）' },
        workspace: { type: 'string', description: '可选：限定工作区名称或 ID，省略则搜全库' },
        maxSessions: { type: 'integer', description: '最多返回会话数，默认 15，上限 50' },
        limit: { type: 'integer', description: '每个会话最多返回轮数，默认 5，上限 20' },
      },
    },
  },
]

export async function handleToolCall(name, args = {}) {
  switch (name) {
    case 'memory_context':
      return toolMemoryContext(args)
    case 'memory_search':
      return toolMemorySearch(args)
    case 'memory_expand':
      return toolMemoryExpand(args)
    case 'memory_propose':
      return await toolMemoryPropose(args)
    case 'memory_log':
      return toolMemoryLog(args)
    case 'transcript_search':
      return toolTranscriptSearch(args)
    default:
      throw new Error(`未知工具：${name}`)
  }
}

export async function dispatchJsonRpc(msg) {
  if (!msg || typeof msg !== 'object') return null
  const { id, method, params } = msg
  const isRequest = id !== undefined && id !== null

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null
  }
  if (!isRequest) return null

  try {
    if (method === 'initialize') {
      const requested = params?.protocolVersion
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : SUPPORTED_PROTOCOL_VERSIONS[0]
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          instructions: SERVER_INSTRUCTIONS,
        },
      }
    }
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} }
    }
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } }
    }
    if (method === 'tools/call') {
      const toolName = String(params?.name ?? '')
      const toolArgs = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {}
      try {
        const text = await handleToolCall(toolName, toolArgs)
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: String(text) }], isError: false },
        }
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: `错误：${err instanceof Error ? err.message : String(err)}` }],
            isError: true,
          },
        }
      }
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    }
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
    }
  }
}

function startStdio() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on('line', async (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let msg
    try {
      msg = JSON.parse(trimmed)
    } catch {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n')
      return
    }
    const resp = await dispatchJsonRpc(msg)
    if (resp) {
      process.stdout.write(JSON.stringify(resp) + '\n')
    }
  })
}

const isEntry = (() => {
  try {
    return process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
  } catch {
    return false
  }
})()

if (isEntry) {
  startStdio()
}
