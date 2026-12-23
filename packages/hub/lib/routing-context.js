import fs from 'node:fs'
import path from 'node:path'
import { isSessionArchived } from './archived-sessions.js'
import { routingScore, routingTerms } from './routing-relevance.js'

export function currentSessionLocation(db, sessionId, fallbackWorkspaceId) {
  if (!sessionId) return { workspaceId: fallbackWorkspaceId, source: 'task' }
  const claim = db.prepare('SELECT workspace_id FROM session_workspace_claims WHERE session_id = ?').get(sessionId)
  return { workspaceId: claim?.workspace_id || fallbackWorkspaceId, source: claim ? 'session-claim' : 'task' }
}

// Read bounded, local, workspace-specific memory. Never follow a link outside
// the configured memory root or send entire conversation transcripts.
function memoryText(root, directory, file, query, limit) {
  if (!root || !/^[a-f0-9]{12}$/.test(directory || '')) return ''
  let fd
  try {
    const base = fs.realpathSync(root)
    const target = fs.realpathSync(path.join(base, 'projects', directory, file))
    const relative = path.relative(base, target)
    if (relative.startsWith('..') || path.isAbsolute(relative)) return ''
    fd = fs.openSync(target, 'r')
    const stat = fs.fstatSync(fd)
    if (!stat.isFile()) return ''
    const buffer = Buffer.alloc(Math.min(stat.size, 24000))
    fs.readSync(fd, buffer, 0, buffer.length, file === 'MEMORY.md' ? Math.max(0, stat.size - buffer.length) : 0)
    /* KEY.md 与 MEMORY.md 的条目以 § 分隔（无空行）；同时兼容空行分段，避免整份文件被当成 1 块后截断丢掉末尾最新条目。 */
    const chunks = buffer.toString('utf8')
      .split(/\r?\n\s*§\s*\r?\n|\r?\n\s*\r?\n/)
      .map(s => s.trim())
      .filter(Boolean)
    const terms = Array.isArray(query) ? query : routingTerms(query)
    const ranked = chunks.map((text, index) => ({ text, index, score: routingScore(terms, text) }))
      .sort((a, b) => b.score - a.score || b.index - a.index)
    return ranked.slice(0, 3).map(item => item.text).join('\n').slice(0, limit)
  } catch { return '' } finally { if (fd !== undefined) fs.closeSync(fd) }
}

export function routingNodes(db, memoriesRoot, query) {
  const nodes = db.prepare('SELECT * FROM workspace_nodes').all()
  const terms = Array.isArray(query) ? query : routingTerms(query)
  return new Map(nodes.map(node => [node.workspace_id, {
    workspaceId: node.workspace_id, parentWorkspaceId: node.parent_id || '',
    status: node.status, title: node.title,
    identity: String(node.identity || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    key: memoryText(memoriesRoot, node.memory_dir_name, 'KEY.md', terms, 550),
    progress: memoryText(memoriesRoot, node.memory_dir_name, 'MEMORY.md', terms, 450)
  }]))
}

export function workspaceSkillsMap(db) {
  const map = new Map()
  try {
    const rows = db.prepare("SELECT scope_key, skill FROM skill_bindings WHERE scope = 'workspace' ORDER BY position ASC, skill ASC").all()
    for (const row of rows) {
      if (!row.scope_key || !row.skill) continue
      const list = map.get(row.scope_key) || []
      if (list.length < 10 && !list.includes(row.skill)) list.push(String(row.skill).slice(0, 60))
      map.set(row.scope_key, list)
    }
  } catch { /* 旧库可能尚未建表 */ }
  return map
}

export function workspaceSourcesMap(db) {
  const map = new Map()
  try {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'workspace_sources'").get()
    const parsed = row && row.value ? JSON.parse(row.value) : null
    if (!parsed || typeof parsed !== 'object') return map
    for (const [wsId, entries] of Object.entries(parsed)) {
      if (!Array.isArray(entries)) continue
      const list = entries
        .filter((e) => e && (e.name || e.username))
        .slice(0, 6)
        .map((e) => `${e.source || 'im'}:${String(e.name || e.username).slice(0, 40)}`)
      if (list.length) map.set(wsId, list)
    }
  } catch { /* 忽略格式异常 */ }
  return map
}

/**
 * 已归档（state = 'done'）卡片仅作工作区历史画像，不带 taskId，绝不作为 append 目标。
 */
export function archivedTopicsByProject(db, query, limitPerProject = 4) {
  const terms = routingTerms(query)
  const map = new Map()
  try {
    const rows = db.prepare(`SELECT task_id, project_id, title, note, updated_at FROM tasks
      WHERE state = 'done' AND COALESCE(deleted_at, 0) = 0
      ORDER BY updated_at DESC, task_id DESC LIMIT 240`).all()
    const grouped = new Map()
    for (const row of rows) {
      const initial = db.prepare('SELECT text FROM requirements WHERE task_id = ? ORDER BY version LIMIT 1').get(row.task_id)
      const title = String(row.title || '').replace(/\s+/g, ' ').trim().slice(0, 60)
      const brief = String(initial?.text || row.note || '').replace(/\s+/g, ' ').trim().slice(0, 80)
      const summary = brief && brief !== title && !title.startsWith(brief.slice(0, 20)) ? `${title}：${brief}` : (title || brief)
      if (!summary) continue
      const list = grouped.get(row.project_id) || []
      list.push({ summary: summary.slice(0, 140), score: routingScore(terms, summary), updatedAt: Number(row.updated_at) || 0 })
      grouped.set(row.project_id, list)
    }
    for (const [projectId, list] of grouped) {
      list.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
      map.set(projectId, list.slice(0, limitPerProject).map((item) => item.summary))
    }
  } catch { /* 忽略 */ }
  return map
}

export function retrieveRoutingCards(db, query, input = {}) {
  const terms = routingTerms(query)
  /* 四态模型：唯一的终态是 done，归档卡不参与归口候选。
   * 未到点启动的定时卡（schedule_at > 0 且 launchedAt = 0）同样不能被当成
   * 可追加目标：往它上面 append 会把原定时任务内容顶掉，且它仍留在待执行栏。 */
  const rows = db.prepare(`SELECT * FROM tasks WHERE state <> 'done' AND COALESCE(deleted_at, 0) = 0
    ORDER BY updated_at DESC, task_id DESC`).all()
  const cards = rows.map(row => {
    let meta = {}
    try { meta = JSON.parse(row.card_meta || '{}') || {} } catch { meta = {} }
    if (Number(row.schedule_at) > 0 && !(Number(meta.launchedAt) > 0)) return null
    const assignment = db.prepare('SELECT session_id FROM assignments WHERE task_id = ? ORDER BY seq DESC LIMIT 1').get(row.task_id)
    const sessionId = assignment?.session_id || row.assignment_session_id || ''
    /* 归档卡不参与归口候选。 */
    if (isSessionArchived(sessionId)) return null
    const location = currentSessionLocation(db, sessionId, row.workspace_id)
    const history = db.prepare('SELECT version,text FROM requirements WHERE task_id = ? ORDER BY version DESC LIMIT 8').all(row.task_id)
    const initial = db.prepare('SELECT text FROM requirements WHERE task_id = ? ORDER BY version LIMIT 1').get(row.task_id)
    const report = db.prepare('SELECT summary FROM assignment_reports WHERE task_id = ? ORDER BY at DESC LIMIT 1').get(row.task_id)
    const snippets = input.sessionEvidence?.[sessionId] || []
    const evidence = [row.title, row.note, initial?.text, ...history.map(item => item.text), report?.summary, ...snippets].filter(Boolean)
    const score = routingScore(terms, evidence.join('\n')) + routingScore(terms, row.title) * 2
    const recent = history.slice().sort((a, b) => routingScore(terms, b.text) - routingScore(terms, a.text) || b.version - a.version)
      .slice(0, 4).sort((a, b) => a.version - b.version).map(item => item.text.slice(0, 200))
    return { projectId: row.project_id, updatedAt: row.updated_at, score, card: {
      taskId: row.task_id, title: row.title.slice(0, 80), state: row.state,
      workspaceId: row.workspace_id, sessionId, sessionWorkspaceId: location.workspaceId,
      locationSource: location.source, locationConflict: !!sessionId && location.workspaceId !== row.workspace_id,
      brief: String(initial?.text || row.note || '').slice(0, 220), recent,
      progress: String(report?.summary || '').slice(0, 220),
      sessionEvidence: snippets.slice(0, 2).map(text => String(text).slice(0, 240))
    } }
  }).filter(Boolean).sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
  return { cards: cards.slice(0, 80), total: rows.length }
}

export async function searchRoutingSessions(ctx, query, signal, options = {}) {
  let controller
  try { controller = (typeof ctx?.get === 'function' ? ctx.get('sessionController') : null) || ctx?.sessionController } catch { return {} }
  if (typeof controller?.search !== 'function') return {}
  /* 中文关键词常常只有两个字（微信、插件、看板），不能按 3 字门槛过滤。 */
  const all = routingTerms(query)
    .filter((term) => /[一-龥]/.test(term) ? term.length >= 2 : term.length >= 3)
    .sort((a, b) => b.length - a.length)
  /* 长词命中更精确，但要额外带一个二字词，避免「微信插件」只搜长词漏掉标题「微信」。 */
  const short = all.find((term) => /[一-龥]/.test(term) && term.length === 2)
  const terms = all.slice(0, 3)
  if (short && !terms.includes(short)) terms.push(short)
  if (!terms.length) return {}
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 450
  const timer = new AbortController()
  const handle = setTimeout(() => timer.abort(new Error('ROUTING_SEARCH_TIMEOUT')), timeoutMs)
  const combined = signal ? AbortSignal.any([signal, timer.signal]) : timer.signal
  const evidence = {}
  try {
    // A hard deadline also protects against an older host ignoring AbortSignal.
    let finish
    const expired = new Promise(resolve => { finish = () => resolve([]); combined.addEventListener('abort', finish, { once: true }); if (combined.aborted) finish() })
    try {
      const results = await Promise.race([Promise.allSettled(terms.map(term => Promise.resolve().then(() => {
        combined.throwIfAborted()
        return controller.search({ query: term }, combined)
      }))), expired])
      for (const result of results) {
        if (result.status !== 'fulfilled') continue
        for (const item of (result.value?.items || []).slice(0, 20)) {
          if (typeof item.sessionId !== 'string' || typeof item.snippet !== 'string') continue
          const snippets = evidence[item.sessionId] ||= []
          if (snippets.length < 2 && !snippets.includes(item.snippet)) snippets.push(item.snippet.slice(0, 240))
        }
      }
    } finally { combined.removeEventListener('abort', finish) }
  } finally { clearTimeout(handle) }
  return evidence
}
