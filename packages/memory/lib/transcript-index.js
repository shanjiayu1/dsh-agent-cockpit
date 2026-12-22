/**
 * 会话全文索引（SQLite FTS5）——`de_transcript search` 的加速层。
 *
 * 为什么需要它（2026-11-24 实测）：原来的 searchTranscripts 是**纯线性扫描**——
 * 逐个会话 `persistence.open` + 读完整个事件流 + `text.includes(keyword)` 匹配。
 * 本机 107 个会话共 168.3 MB，默认 `maxSessions=10` 只覆盖 9.3%，调到上限 50
 * 也只有 46.7%。既不完整，又慢。
 *
 * 索引策略（这是全部设计的关键）：**只收「用户消息 + 每轮最后一条助手文本」**，
 * 跳过 tool/call 与 tool/result。实测单个会话里 tool 事件占 90% 以上体积，
 * 而它们对「搜当时聊了什么」几乎没有价值（要看清工具细节应该去 read，不是
 * search）。实测提取率约 1.4%——168 MB 的原文只留下约 2.4 MB 正文。
 * 「每轮最后一条」而不是全部 assistant/message：一轮里模型可能输出多条中间
 * 消息（含 reasoning 段），索引全部会让同一轮重复计数。
 *
 * 分词器：`trigram`。实测 `unicode61` 对中文**完全无效**（「布局」搜不到任何
 * 结果，因为中文没有空格分隔，整句被当作一个 token）；`trigram` 能正确支持
 * 中文子串搜索。代价是 trigram 的查询串必须 ≥ 3 个字符——2 字查询（「布局」）
 * 无法走 MATCH，由本模块自动回退到 LIKE 全表扫描（索引表只有几 MB，可接受）。
 *
 * 这个索引**不是 RAG**：没有 embedding、没有向量、没有语义相似度、没有 rerank。
 * 它就是一张倒排表，解决「字面检索要扫全库」的问题。
 */

import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { readSessionEvents } from './session-read.js'

/** 转义 LIKE 通配符（\ / % / _），配合 ESCAPE '\' 保持字面子串语义。 */
function escapeLike(term) {
  return String(term).replace(/[\\%_]/g, '\\$&')
}

/** trigram 分词器要求查询串至少这么长才能走 MATCH。 */
const TRIGRAM_MIN = 3

/** 单条正文入库上限：超长正文截断，避免个别巨型消息撑爆索引。 */
const ROW_CHAR_CAP = 8000

/**
 * 会话全文索引。
 *
 * 用法：
 *   const index = new TranscriptIndex(dbPath)
 *   if (index.available) { await index.refresh(persistence, sessions); index.search(kw, ids) }
 */
export class TranscriptIndex {
  /**
   * @param {string} dbPath - 索引数据库路径（放在 memoryDir 下）。
   */
  constructor(dbPath) {
    this.dbPath = String(dbPath ?? '')
    this.db = null
    this.available = false
    this.reason = ''
    this.fts = true
    if (this.dbPath === '') {
      this.reason = '索引路径为空'
      return
    }
    try {
      this.db = new DatabaseSync(this.dbPath)
      // 索引可能被主进程与 MCP 进程并发访问：设 busy_timeout 避免瞬时 SQLITE_BUSY。
      this.db.exec('PRAGMA busy_timeout = 5000')
      // 索引是纯派生物：丢了能重建，所以用 WAL + relaxed 同步换写入速度。
      this.db.exec('PRAGMA journal_mode = WAL')
      this.db.exec('PRAGMA synchronous = NORMAL')
      this.#ensureSchema()
      this.available = true
    } catch (error) {
      this.reason = error instanceof Error ? error.message : String(error)
      this.db = null
      this.available = false
    }
  }

  /** 建表。FTS5 不可用时把 fts 置 false，只保留元数据表（等同禁用）。 */
  #ensureSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS indexed_sessions (
        session_id TEXT PRIMARY KEY,
        mtime      INTEGER NOT NULL,
        turns      INTEGER NOT NULL,
        chars      INTEGER NOT NULL,
        indexed_at INTEGER NOT NULL
      )
    `)
    // read 解析结果缓存（2026-11-25）。与 FTS 索引是两件事：
    //   - FTS 只存「真人消息 + 每轮最后一条助手文本」，用于搜索；
    //   - 这张表存**解析后的全量对话**（含所有中间助手消息与工具名），
    //     专供 de_transcript read：命中时跳过 zstd 解压与事件解析。
    // 为什么不复用 turns_fts：那个口径为搜索做了裁剪（丢中间消息、无 tools），
    // 拿它重建 read 会丢 70% 的助手消息。
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS transcript_cache (
        session_id     TEXT PRIMARY KEY,
        mtime          INTEGER NOT NULL,
        turns          INTEGER NOT NULL,
        chars          INTEGER NOT NULL,
        payload        TEXT NOT NULL,
        cached_at      INTEGER NOT NULL
      )
    `)
    try {
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS turns_fts USING fts5(
          text,
          session_id UNINDEXED,
          turn       UNINDEXED,
          role       UNINDEXED,
          time       UNINDEXED,
          tokenize = 'trigram'
        )
      `)
    } catch (error) {
      // 没有 FTS5（或没有 trigram）：索引退化成不可用，调用方回退线性扫描。
      this.fts = false
      this.available = false
      this.reason = `FTS5 trigram 不可用：${error instanceof Error ? error.message : String(error)}`
    }
  }

  /**
   * 取缓存的解析结果。
   *
   * 失效判据是 **mtime 完全一致**：DSH 每轮都写会话文件，所以运行中的会话
   * mtime 一直在变，缓存自然失效——不会出现「读到几分钟前旧内容还以为是新的」。
   *
   * @param {string} sessionId
   * @param {number} mtime - 目标文件当前 mtime（由调用方 stat 得到）。
   * @returns {object|null} 解析结果；不命中返回 null。
   */
  cacheGet(sessionId, mtime) {
    if (!this.available) return null
    if (!Number.isFinite(Number(mtime)) || Number(mtime) <= 0) return null
    try {
      const row = this.db.prepare('SELECT mtime, payload FROM transcript_cache WHERE session_id = ?')
        .get(String(sessionId))
      if (!row) return null
      if (Number(row.mtime) !== Number(mtime)) return null
      const parsed = JSON.parse(String(row.payload))
      return parsed && Array.isArray(parsed.turns) ? parsed : null
    } catch {
      return null // 缓存损坏：当作未命中，让调用方读原文重建
    }
  }

  /**
   * 写入/更新缓存。payload 是 parseSessionEvents 的返回值（全量、未截断）。
   *
   * @param {string} sessionId
   * @param {number} mtime
   * @param {object} parsed
   * @returns {{ok:boolean, reason?:string}}
   */
  cachePut(sessionId, mtime, parsed) {
    if (!this.available) return { ok: false, reason: this.reason || '索引不可用' }
    if (!Number.isFinite(Number(mtime)) || Number(mtime) <= 0) {
      return { ok: false, reason: 'mtime 无效，不写缓存（否则下次会被误判为命中）' }
    }
    try {
      const turns = Array.isArray(parsed?.turns) ? parsed.turns : []
      const chars = turns.reduce((a, row) => a + String(row?.text ?? '').length, 0)
      const payload = JSON.stringify({
        turns,
        title: parsed?.title ?? '',
        cwd: parsed?.cwd ?? null,
        createdAt: parsed?.createdAt ?? null,
        lastActiveAt: parsed?.lastActiveAt ?? null,
        eventCount: parsed?.eventCount ?? 0,
      })
      this.db.prepare(`
        INSERT INTO transcript_cache (session_id, mtime, turns, chars, payload, cached_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          mtime = excluded.mtime, turns = excluded.turns, chars = excluded.chars,
          payload = excluded.payload, cached_at = excluded.cached_at
      `).run(String(sessionId), Number(mtime), turns.length, chars, payload, Date.now())
      return { ok: true }
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) }
    }
  }

  /** 缓存了多少个会话。 */
  cacheCount() {
    if (!this.available) return 0
    try {
      return Number(this.db.prepare('SELECT COUNT(*) AS n FROM transcript_cache').get()?.n ?? 0)
    } catch {
      return 0
    }
  }

  /**
   * 清掉过期/超量的缓存（LRU：按 cached_at 从旧到新删）。
   * read 缓存是纯加速层，删了只会慢一次，不会丢数据。
   *
   * @param {object} [options]
   * @param {number} [options.maxEntries=300] - 最多保留多少个会话的缓存。
   * @returns {number} 删掉的条数。
   */
  cacheTrim(options = {}) {
    if (!this.available) return 0
    const max = Number.isInteger(options.maxEntries) && options.maxEntries > 0 ? options.maxEntries : 300
    try {
      const n = Number(this.db.prepare('SELECT COUNT(*) AS n FROM transcript_cache').get()?.n ?? 0)
      if (n <= max) return 0
      const victims = this.db.prepare(
        'SELECT session_id FROM transcript_cache ORDER BY cached_at ASC LIMIT ?'
      ).all(n - max)
      for (const v of victims) {
        this.db.prepare('DELETE FROM transcript_cache WHERE session_id = ?').run(String(v.session_id))
      }
      return victims.length
    } catch {
      return 0
    }
  }

  /** 该会话是否已索引且未变化（mtime 一致）。 */
  isFresh(sessionId, mtime) {
    if (!this.available) return false
    try {
      const row = this.db.prepare('SELECT mtime FROM indexed_sessions WHERE session_id = ?').get(String(sessionId))
      return row != null && Number(row.mtime) === Number(mtime)
    } catch {
      return false
    }
  }

  /** 已索引的会话总数。 */
  count() {
    if (!this.available) return 0
    try {
      return Number(this.db.prepare('SELECT COUNT(*) AS n FROM indexed_sessions').get()?.n ?? 0)
    } catch {
      return 0
    }
  }

  /**
   * 给定会话里**已进索引**的有多少个（不是全库总数）。
   * `de_transcript search` 的「扫描 N 个」用它，避免索引未预热完时虚高。
   * @param {string[]} sessionIds
   * @returns {number}
   */
  countOf(sessionIds) {
    if (!this.available) return 0
    const list = Array.isArray(sessionIds) ? sessionIds.map((id) => String(id)) : []
    if (list.length === 0) return 0
    try {
      const placeholders = list.map(() => '?').join(',')
      return Number(
        this.db.prepare(`SELECT COUNT(*) AS n FROM indexed_sessions WHERE session_id IN (${placeholders})`).get(...list)?.n ?? 0
      )
    } catch {
      return 0
    }
  }

  /**
   * 写入/更新一个会话的索引。先删该会话旧行再插入，保证幂等。
   *
   * @param {string} sessionId - 会话 ID。
   * @param {number} mtime - 会话文件最后修改时间（毫秒）。
   * @param {Array<{turn:number, role:string, time:number|null, text:string}>} rows - 待索引的轮次。
   */
  put(sessionId, mtime, rows) {
    if (!this.available) return { ok: false, reason: this.reason || '索引不可用' }
    const sid = String(sessionId)
    const list = Array.isArray(rows) ? rows : []
    try {
      this.db.exec('BEGIN')
      this.db.prepare('DELETE FROM turns_fts WHERE session_id = ?').run(sid)
      const insert = this.db.prepare(
        'INSERT INTO turns_fts (text, session_id, turn, role, time) VALUES (?, ?, ?, ?, ?)'
      )
      let chars = 0
      for (const row of list) {
        const text = String(row?.text ?? '')
        if (text.trim() === '') continue
        const stored = text.length > ROW_CHAR_CAP ? text.slice(0, ROW_CHAR_CAP) : text
        chars += stored.length
        insert.run(stored, sid, Number(row?.turn ?? 0), String(row?.role ?? ''), Number(row?.time ?? 0))
      }
      this.db.prepare(`
        INSERT INTO indexed_sessions (session_id, mtime, turns, chars, indexed_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          mtime = excluded.mtime, turns = excluded.turns,
          chars = excluded.chars, indexed_at = excluded.indexed_at
      `).run(sid, Number(mtime) || 0, list.length, chars, Date.now())
      this.db.exec('COMMIT')
      return { ok: true, turns: list.length, chars }
    } catch (error) {
      try { this.db.exec('ROLLBACK') } catch { /* 回滚失败不掩盖原始错误 */ }
      return { ok: false, reason: error instanceof Error ? error.message : String(error) }
    }
  }

  /** 删掉索引里已不存在的会话（会话被删/归档）。 */
  prune(knownSessionIds) {
    if (!this.available) return 0
    const keep = new Set((knownSessionIds || []).map((id) => String(id)))
    let removed = 0
    try {
      const rows = this.db.prepare('SELECT session_id FROM indexed_sessions').all()
      for (const row of rows) {
        const sid = String(row.session_id)
        if (keep.has(sid)) continue
        this.db.prepare('DELETE FROM turns_fts WHERE session_id = ?').run(sid)
        this.db.prepare('DELETE FROM indexed_sessions WHERE session_id = ?').run(sid)
        removed += 1
      }
    } catch { /* 清理失败不影响查询 */ }
    return removed
  }

  /**
   * 搜索。
   *
   * @param {string} keyword - 关键字（子串语义，大小写不敏感）。
   * @param {object} [options]
   * @param {string[]} [options.sessionIds] - 限定会话范围（工作区过滤）；空=全库。
   * @param {number} [options.perSession] - 每会话最多返回几条（默认 20）。
   * @param {number} [options.maxSessions] - 最多返回多少个会话（默认 50）。
   * @returns {{ok:boolean, hits:Array, scanned:number, mode:string, reason?:string}}
   */
  search(keyword, options = {}) {
    if (!this.available) return { ok: false, hits: [], scanned: 0, mode: 'unavailable', reason: this.reason }
    const kw = String(keyword ?? '').trim()
    if (kw === '') return { ok: false, hits: [], scanned: 0, mode: 'empty', reason: '关键字为空' }
    const perSession = Number.isInteger(options.perSession) && options.perSession > 0
      ? Math.min(options.perSession, 200)
      : 20
    const maxSessions = Number.isInteger(options.maxSessions) && options.maxSessions > 0
      ? Math.min(options.maxSessions, 500)
      : 50
    const ids = Array.isArray(options.sessionIds) && options.sessionIds.length > 0
      ? options.sessionIds.map((id) => String(id))
      : null

    // 会话范围过滤：FTS5 的 UNINDEXED 列可以当普通条件用，但要写在 MATCH 的
    // 同一个 WHERE 里；IN 列表用占位符展开，避免把 ID 拼进 SQL 文本。
    const idClause = ids ? `AND session_id IN (${ids.map(() => '?').join(',')})` : ''

    // 多词空格 AND：把查询按空白切分，≥3 字的走 FTS5 trigram AND，1–2 字的补 LIKE。
    const terms = kw.split(/\s+/).filter(Boolean)
    const ftsTerms = terms.filter((t) => t.length >= TRIGRAM_MIN)
    const shortTerms = terms.filter((t) => t.length < TRIGRAM_MIN)

    let mode = 'fts'
    let rows = []
    try {
      if (ftsTerms.length > 0) {
        // trigram MATCH：每个词单独引号包起来用 AND 连接，避免 - / OR 等被当成语法。
        // 用窗口函数按 session_id 分组截断每会话前 perSession 条，防止单个超长会话垄断全局 LIMIT。
        const matchExpr = ftsTerms.map((t) => `"${t.replace(/"/g, '""')}"`).join(' AND ')
        const likeClauses = shortTerms.map(() => "AND text LIKE ? ESCAPE '\\'").join(' ')
        const sql = `SELECT session_id, turn, role, time, text
                     FROM (
                       SELECT session_id, turn, role, time, text,
                              ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY time DESC) AS rn
                       FROM turns_fts
                       WHERE turns_fts MATCH ? ${likeClauses} ${idClause}
                     )
                     WHERE rn <= ?
                     ORDER BY time DESC LIMIT ?`
        const params = [
          matchExpr,
          ...shortTerms.map((t) => `%${escapeLike(t)}%`),
          ...(ids || []),
          perSession,
          perSession * maxSessions,
        ]
        rows = this.db.prepare(sql).all(...params)
      } else {
        // 全部是 1–2 字查询：trigram 建不出词元，退回 LIKE AND。索引表只有几 MB，可接受。
        mode = 'like'
        const likeWhere = shortTerms.map(() => "text LIKE ? ESCAPE '\\'").join(' AND ')
        const sql = `SELECT session_id, turn, role, time, text
                     FROM (
                       SELECT session_id, turn, role, time, text,
                              ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY time DESC) AS rn
                       FROM turns_fts
                       WHERE ${likeWhere} ${idClause}
                     )
                     WHERE rn <= ?
                     ORDER BY time DESC LIMIT ?`
        const params = [
          ...shortTerms.map((t) => `%${escapeLike(t)}%`),
          ...(ids || []),
          perSession,
          perSession * maxSessions,
        ]
        rows = this.db.prepare(sql).all(...params)
      }
    } catch (error) {
      return {
        ok: false, hits: [], scanned: 0, mode: 'error',
        reason: error instanceof Error ? error.message : String(error),
      }
    }

    // 按会话分组，每会话最多 perSession 条，最多 maxSessions 个会话。
    const bySession = new Map()
    for (const row of rows) {
      const sid = String(row.session_id)
      let bucket = bySession.get(sid)
      if (!bucket) { bucket = []; bySession.set(sid, bucket) }
      if (bucket.length >= perSession) continue
      bucket.push({
        turn: Number(row.turn) || 0,
        role: String(row.role) || '',
        time: Number(row.time) || null,
        text: String(row.text) || '',
      })
    }
    const hits = []
    for (const [sid, turns] of bySession) {
      if (hits.length >= maxSessions) break
      hits.push({ sessionId: sid, matched: turns.length, turns })
    }
    return { ok: true, hits, scanned: this.count(), mode }
  }

  /** 索引统计（诊断用）。 */
  stats() {
    if (!this.available) return { available: false, reason: this.reason }
    try {
      const row = this.db.prepare('SELECT COUNT(*) AS n, SUM(chars) AS c FROM indexed_sessions').get()
      const size = existsSync(this.dbPath) ? null : null
      return {
        available: true,
        sessions: Number(row?.n ?? 0),
        chars: Number(row?.c ?? 0),
        path: this.dbPath,
        size,
      }
    } catch (error) {
      return { available: false, reason: error instanceof Error ? error.message : String(error) }
    }
  }

  /** 释放句柄。 */
  close() {
    try { this.db?.close() } catch { /* 已关闭 */ }
    this.db = null
    this.available = false
  }
}

/**
 * 从一个会话的事件流里抽出「要进索引的轮次」。
 *
 * 规则（刻意保守，宁可少收也不要污染）：
 *   ① user/message：只收 `source.kind === 'user'` 的真人输入——runtime-context
 *      快照、skill-catalog、审批策略变更等都是宿主注入的噪声，收进来会让
 *      每次搜「权限」「快照」都命中几十条无关结果。
 *   ② assistant/message：**每轮只收最后一条**有正文的。一轮里模型可能连发
 *      多条（step 消息），全收会让同一轮重复计数。
 *   ③ 都只取 content 里 type='text' 的块：reasoning 与 tool-call 不算对话。
 *
 * @param {Array<object>} events - 会话事件流。
 * @returns {Array<{turn:number, role:string, time:number|null, text:string}>}
 */
export function extractIndexRows(events) {
  const list = Array.isArray(events) ? events : []
  const out = []
  let turn = 0
  /** @type {Map<number, {turn:number, role:string, time:number|null, text:string}>} */
  const lastAssistant = new Map()

  for (const event of list) {
    if (event?.type === 'turn/start') {
      turn += 1
      continue
    }
    const time = typeof event?.time === 'number' ? event.time : null
    if (event?.type === 'user/message') {
      const kind = event?.data?.source?.kind
      if (kind !== 'user') continue
      const text = textOf(event?.data?.content)
      if (text === '') continue
      out.push({ turn, role: 'user', time, text })
    } else if (event?.type === 'assistant/message') {
      const text = textOf(event?.data?.message?.content)
      if (text === '') continue
      // 同一轮只保留最后一条：后来的覆盖先前的。
      lastAssistant.set(turn, { turn, role: 'assistant', time, text })
    }
  }
  for (const row of lastAssistant.values()) out.push(row)
  return out.sort((a, b) => (a.time ?? 0) - (b.time ?? 0))
}

/** 把 content 数组里的正文拼成纯文本（只取 type='text'）。 */
function textOf(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const item of content) {
    if (item && item.type === 'text' && typeof item.text === 'string' && item.text.trim() !== '') {
      parts.push(item.text.trim())
    }
  }
  return parts.join('\n').trim()
}

/**
 * 增量预热：把「已落盘但还没进索引」或「索引过期」的会话补进去。
 *
 * 由三处调用：插件启动后的空闲预热、`de_transcript search` 前的按需补建、
 * 以及诊断接口。**全程只读会话**（走 sessionPersistence 的只读句柄）。
 *
 * @param {TranscriptIndex} index - 索引实例。
 * @param {object} persistence - ctx.sessionPersistence。
 * @param {Array<{sessionId:string, modifiedAt:number}>} dirs - listSessionDirs 的结果。
 * @param {object} [options]
 * @param {number} [options.maxSessions] - 本次最多补多少个（默认不限）。
 * @param {number} [options.concurrency] - 并发读会话数（默认 3，别打满 IO）。
 * @param {boolean} [options.prune=true] - 是否清掉不在 dirs 里的会话索引。
 *   ⚠️ 局部补建（只传某个工作区的 dirs）必须传 false，否则会把其他工作区的
 *   索引当成「已不存在的会话」删光——2026-11-25 加按需补建时踩到的边界。
 * @returns {Promise<{indexed:number, skipped:number, failed:number}>}
 */
export async function refreshTranscriptIndex(index, persistence, dirs, options = {}) {
  const result = { indexed: 0, skipped: 0, failed: 0 }
  if (!index || index.available !== true) return result
  const list = Array.isArray(dirs) ? dirs : []
  const max = Number.isInteger(options.maxSessions) && options.maxSessions > 0
    ? options.maxSessions
    : list.length
  const concurrency = Number.isInteger(options.concurrency) && options.concurrency > 0
    ? Math.min(options.concurrency, 8)
    : 3

  const todo = []
  for (const dir of list) {
    if (!dir || typeof dir.sessionId !== 'string') continue
    if (index.isFresh(dir.sessionId, dir.modifiedAt)) { result.skipped += 1; continue }
    todo.push(dir)
    if (todo.length >= max) break
  }

  let cursor = 0
  async function worker() {
    while (cursor < todo.length) {
      const item = todo[cursor]
      cursor += 1
      try {
        const events = await readSessionEvents(persistence, item.sessionId)
        if (!Array.isArray(events) || events.length === 0) { result.failed += 1; continue }
        const rows = extractIndexRows(events)
        const put = index.put(item.sessionId, item.modifiedAt, rows)
        if (put.ok) result.indexed += 1
        else result.failed += 1
      } catch {
        result.failed += 1
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length || 1) }, worker))
  // 顺手清掉已不存在的会话（会话被删/换工作区）。
  // ⚠️ 只在「全量预热」时做；局部补建传 prune:false——否则会把别的工作区的
  // 索引全当成过期条目删掉（那些会话不在本次 dirs 里，但完全有效）。
  if (options.prune !== false) index.prune(list.map((dir) => dir.sessionId))
  return result
}

/**
 * 按需补建：在「要查之前」把这几个会话的索引补到最新。
 *
 * 为什么需要它（2026-11-25 实测出的真 bug）：索引原先只在启动后 15 秒预热
 * 一次，此后再不更新。实测 110 个会话里 98 个的索引落后于会话文件（最落后
 * 398 小时），本会话落后 0.6 小时——**search 搜不到刚聊完的内容**，而且
 * 用户完全看不出来（结果看起来正常，只是缺最新那段）。
 *
 * 与 refreshTranscriptIndex 的分工：那个是启动时的全量预热（会 prune），
 * 这个是查询前的局部补建（绝不 prune，只碰给定的会话）。查询路径调用它，
 * 索引新鲜时退化成每组一次 stat，几乎零成本。
 *
 * @param {TranscriptIndex} index
 * @param {object} persistence
 * @param {Array<{sessionId:string, modifiedAt:number}>} dirs - 只补这些
 * @param {object} [options] - { maxSessions, concurrency }
 * @returns {Promise<{indexed:number, skipped:number, failed:number}>}
 */
export async function ensureIndexFresh(index, persistence, dirs, options = {}) {
  return refreshTranscriptIndex(index, persistence, dirs, { ...options, prune: false })
}
