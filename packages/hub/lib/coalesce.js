/**
 * 外部渠道消息合并（静默冷却）。
 *
 * 外部渠道常常一条条连着发；同来源同会话的消息先攒进 thread_batches，
 * 每来一条就重置计时，静默超过冷却时长后再按时间顺序合并成一条需求去判定。
 * 这里复用建库时就有的 threads / thread_batches / thread_batch_items，
 * 不另起一套队列表。
 *
 * 本机入口（direct）不走这里：看板提交必须立即判定、立即返回。
 */
import { HubError } from './errors.js'
import { ingestRequirement } from './ingress.js'
import { getSource, normalizeSourceKey, registerSource } from './sources.js'

export const DEFAULT_COOLDOWN_MS = 5 * 60 * 1000
const COOLDOWN_KEY = 'ingress_cooldown_ms'
const MAX_ITEM_TEXT = 8000
const MAX_MERGED_TEXT = 8000

/** 冷却时长可配：meta 表里的 ingress_cooldown_ms，默认 5 分钟。 */
export function getCoalesceConfig(db) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(COOLDOWN_KEY)
  const value = Number(row && row.value)
  return {
    cooldownMs: Number.isFinite(value) && value >= 0 ? value : DEFAULT_COOLDOWN_MS
  }
}

export function setCoalesceConfig(db, input = {}) {
  const cooldownMs = Number(input.cooldownMs)
  if (!Number.isFinite(cooldownMs) || cooldownMs < 0 || cooldownMs > 24 * 60 * 60 * 1000) {
    throw new HubError('VALIDATION', 400, 'cooldownMs 必须是 0 ~ 86400000 之间的毫秒数', {
      cooldownMs: input.cooldownMs
    })
  }
  const now = Number.isFinite(input.now) ? input.now : Date.now()
  db.prepare(
    `INSERT INTO meta(key, value) VALUES(?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(COOLDOWN_KEY, String(Math.round(cooldownMs)))
  return { cooldownMs: Math.round(cooldownMs), now }
}

function projectBatch(row, cooldownMs) {
  return {
    batchId: row.batch_id,
    threadKey: row.thread_key,
    source: row.thread_key.split(':')[0],
    conversation: row.thread_key.slice(row.thread_key.indexOf(':') + 1),
    items: Number(row.items) || 0,
    status: row.status,
    taskId: row.task_id || '',
    projectId: row.project_id || '',
    createdAt: row.created_at,
    lastAt: row.updated_at,
    dueAt: row.updated_at + cooldownMs
  }
}

function nextBatchId(db, threadKey, seq, now) {
  return `bt-${now}-${seq}-${Math.random().toString(36).slice(2, 7)}`
}

/**
 * 收一条外部消息：追加到该来源+会话的开口批次，并把冷却计时重置到 now。
 * 同一外部消息 id 重放不重复入批，也不重置计时。
 */
export function appendMessage(db, input = {}) {
  const sourceKey = normalizeSourceKey(input.source || input.channel || '')
  const now = Number.isFinite(input.now) ? input.now : Date.now()
  let channel = getSource(db, sourceKey)
  if (!channel && input.sourceLabel) {
    channel = registerSource(db, { key: sourceKey, label: input.sourceLabel, now })
  }
  if (!channel) throw new HubError('SOURCE_NOT_FOUND', 404, '来源未登记', { source: sourceKey })
  if (channel.kind !== 'external' || channel.key === 'direct') {
    throw new HubError('VALIDATION', 400, '本机入口不参与消息合并，请直接调用 POST /ingress', {
      source: sourceKey
    })
  }
  if (!channel.enabled) {
    throw new HubError('SOURCE_DISABLED', 403, '该来源已被停用', { source: sourceKey })
  }

  const text = String(input.text || '').trim()
  if (!text) throw new HubError('VALIDATION', 400, '消息内容不能为空')
  const conversation =
    String(input.conversationId || input.conversation || input.sender || 'default')
      .trim()
      .slice(0, 120) || 'default'
  const threadKey = `${sourceKey}:${conversation}`
  const externalId = input.sourceRef ? String(input.sourceRef).slice(0, 200) : ''
  const { cooldownMs } = getCoalesceConfig(db)

  db.prepare(
    `INSERT OR IGNORE INTO threads(thread_key, source, source_ref, status, created_at, updated_at)
     VALUES(?, ?, ?, 'idle', ?, ?)`
  ).run(threadKey, sourceKey, conversation, now, now)

  let batch = db
    .prepare("SELECT * FROM thread_batches WHERE thread_key = ? AND status = 'queued' ORDER BY seq DESC LIMIT 1")
    .get(threadKey)
  let created = false
  if (!batch) {
    const seq =
      (db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM thread_batches WHERE thread_key = ?').get(threadKey).m || 0) + 1
    const batchId = nextBatchId(db, threadKey, seq, now)
    db.prepare(
      `INSERT INTO thread_batches(batch_id, thread_key, seq, status, created_at, updated_at)
       VALUES(?, ?, ?, 'queued', ?, ?)`
    ).run(batchId, threadKey, seq, now, now)
    batch = db.prepare('SELECT * FROM thread_batches WHERE batch_id = ?').get(batchId)
    created = true
  }

  if (externalId) {
    const dup = db
      .prepare('SELECT * FROM thread_batch_items WHERE batch_id = ? AND source_ref = ?')
      .get(batch.batch_id, externalId)
    if (dup) {
      return {
        batchId: batch.batch_id,
        itemId: dup.item_id,
        created: false,
        replayed: true,
        dueAt: batch.updated_at + cooldownMs,
        cooldownMs
      }
    }
  }

  const count = db.prepare('SELECT COUNT(*) AS n FROM thread_batch_items WHERE batch_id = ?').get(batch.batch_id).n
  const itemId = `bi-${batch.batch_id}-${count + 1}`
  db.prepare(
    'INSERT INTO thread_batch_items(item_id, batch_id, text, actor, source_ref, created_at) VALUES(?, ?, ?, ?, ?, ?)'
  ).run(itemId, batch.batch_id, text.slice(0, MAX_ITEM_TEXT), String(input.sender || '').slice(0, 120), externalId, now)
  /* 每来一条就重置计时：updated_at 就是“最后一条消息时间”。 */
  db.prepare('UPDATE thread_batches SET updated_at = ? WHERE batch_id = ?').run(now, batch.batch_id)
  db.prepare('UPDATE threads SET updated_at = ? WHERE thread_key = ?').run(now, threadKey)

  return {
    batchId: batch.batch_id,
    itemId,
    created,
    replayed: false,
    dueAt: now + cooldownMs,
    cooldownMs
  }
}

/** 还在攒的批次，按最后一条消息时间倒序。 */
export function listOpenBatches(db, input = {}) {
  const limit = Math.min(Math.max(Number(input.limit) || 20, 1), 100)
  const { cooldownMs } = getCoalesceConfig(db)
  const rows = db
    .prepare(
      `SELECT b.*,
              (SELECT COUNT(*) FROM thread_batch_items i WHERE i.batch_id = b.batch_id) AS items
         FROM thread_batches b
        WHERE b.status = 'queued'
        ORDER BY b.updated_at DESC, b.seq DESC
        LIMIT ?`
    )
    .all(limit)
  const threadKeys = [...new Set(rows.map((row) => row.thread_key))]
  const threads = new Map()
  for (const key of threadKeys) {
    const thread = db.prepare('SELECT * FROM threads WHERE thread_key = ?').get(key)
    if (thread) threads.set(key, thread)
  }
  return {
    cooldownMs,
    batches: rows.map((row) => ({ ...projectBatch(row, cooldownMs), thread: threads.get(row.thread_key) || null }))
  }
}

/** 单个批次 + 每条原文 + 落卡回执，用于追溯“这段需求由哪几条消息组成”。 */
export function batchDetail(db, batchId) {
  const row = db
    .prepare(
      `SELECT b.*, (SELECT COUNT(*) FROM thread_batch_items i WHERE i.batch_id = b.batch_id) AS items
         FROM thread_batches b WHERE b.batch_id = ?`
    )
    .get(String(batchId))
  if (!row) throw new HubError('BATCH_NOT_FOUND', 404, '批次不存在', { batchId })
  const { cooldownMs } = getCoalesceConfig(db)
  const items = db
    .prepare('SELECT * FROM thread_batch_items WHERE batch_id = ? ORDER BY created_at, item_id')
    .all(row.batch_id)
    .map((item) => ({
      itemId: item.item_id,
      text: item.text,
      actor: item.actor,
      sourceRef: item.source_ref || '',
      createdAt: item.created_at
    }))
  const receipt = db.prepare('SELECT * FROM ingress_receipts WHERE batch_id = ? ORDER BY created_at DESC LIMIT 1').get(row.batch_id)
  return {
    batch: projectBatch(row, cooldownMs),
    items,
    receipt: receipt
      ? {
          source: receipt.source,
          externalId: receipt.external_id,
          taskId: receipt.task_id,
          sender: receipt.sender,
          createdAt: receipt.created_at
        }
      : null
  }
}

function flushBatch(db, batchId, input) {
  const batch = db.prepare('SELECT * FROM thread_batches WHERE batch_id = ?').get(batchId)
  if (!batch) return { batchId, ok: false, error: 'BATCH_NOT_FOUND' }
  const items = db
    .prepare('SELECT * FROM thread_batch_items WHERE batch_id = ? ORDER BY created_at, item_id')
    .all(batchId)
  if (!items.length) {
    db.prepare("UPDATE thread_batches SET status = 'ignored', updated_at = ? WHERE batch_id = ?").run(input.now, batchId)
    return { batchId, ok: true, ignored: true }
  }
  const text = items
    .map((item) => item.text)
    .join('\n')
    .slice(0, MAX_MERGED_TEXT)
  const source = batch.thread_key.split(':')[0]
  try {
    const result = ingestRequirement(db, {
      text,
      channel: source,
      sender: items[0].actor,
      /* 合并后的需求用 batch:<id> 作外部 id，回执里随之记下 batch_id。 */
      sourceRef: `batch:${batchId}`,
      batchId,
      now: input.now
    })
    const taskId = result.task ? result.task.id : ''
    db.prepare(
      "UPDATE thread_batches SET status = 'accepted', task_id = ?, project_id = ?, updated_at = ? WHERE batch_id = ?"
    ).run(
      /* task_id 有外键；没落卡时必须是 NULL 而不是空串。 */
      taskId || null,
      result.project ? result.project.projectId : null,
      input.now,
      batchId
    )
    return {
      batchId,
      ok: true,
      items: items.length,
      taskId,
      pendingId: result.pending ? result.pending.id : ''
    }
  } catch (error) {
    /* 归属不明时需求已经进了待确认队列，这一批算处理完毕，不算失败。 */
    if (error instanceof HubError && error.details && error.details.pendingId) {
      db.prepare("UPDATE thread_batches SET status = 'accepted', updated_at = ? WHERE batch_id = ?").run(
        input.now,
        batchId
      )
      return { batchId, ok: true, items: items.length, pendingId: error.details.pendingId, code: error.code }
    }
    db.prepare("UPDATE thread_batches SET status = 'unavailable', updated_at = ? WHERE batch_id = ?").run(
      input.now,
      batchId
    )
    return {
      batchId,
      ok: false,
      items: items.length,
      error: (error && error.code) || 'ERROR',
      message: String((error && error.message) || error)
    }
  }
}

/** 把所有已过冷却的批次合并成需求；返回每一批的处理结果。 */
export function flushDue(db, input = {}) {
  const now = Number.isFinite(input.now) ? input.now : Date.now()
  const cooldownMs =
    input.cooldownMs !== undefined ? Number(input.cooldownMs) : getCoalesceConfig(db).cooldownMs
  const safeCooldown = Number.isFinite(cooldownMs) && cooldownMs >= 0 ? cooldownMs : DEFAULT_COOLDOWN_MS
  const rows = db
    .prepare("SELECT batch_id FROM thread_batches WHERE status = 'queued' AND updated_at <= ? ORDER BY updated_at LIMIT 50")
    .all(now - safeCooldown)
  const flushed = rows.map((row) => flushBatch(db, row.batch_id, { now }))
  return { flushed, cooldownMs: safeCooldown, now }
}
