/* 轻量内存态归口轨迹跟踪（不改 SQLite 表结构，不存完整对话正文）。
 * 前端提交 /ingress 时可选带 requestId，随后轮询 GET /ingress/trace/:requestId
 * 实时展示「检索卡片 → 读记忆/对话 → 模型判定 → 规则校验 → 落卡/待确认」全过程。 */

const MAX_TRACES = 60
const TRACE_TTL_MS = 10 * 60 * 1000
const traces = new Map()

function pruneTraces(now = Date.now()) {
  for (const [id, item] of traces) {
    if (!item || now - item.updatedAt > TRACE_TTL_MS) traces.delete(id)
  }
  while (traces.size > MAX_TRACES) {
    const oldest = traces.keys().next().value
    if (oldest === undefined) break
    traces.delete(oldest)
  }
}

export function normalizeTraceId(raw) {
  const s = String(raw || '').trim()
  if (!s || s.length > 80) return ''
  return /^[a-zA-Z0-9._:-]+$/.test(s) ? s : ''
}

export function createIngressTrace(rawId, meta = {}) {
  const id = normalizeTraceId(rawId)
  if (!id) return null
  const now = Date.now()
  pruneTraces(now)
  const record = {
    requestId: id,
    status: 'running',
    stage: 'received',
    message: '已接收需求，准备归口判定',
    startedAt: now,
    updatedAt: now,
    finishedAt: 0,
    elapsedMs: 0,
    steps: [
      {
        stage: 'received',
        status: 'done',
        label: '接收需求',
        detail: meta.textPreview ? String(meta.textPreview).slice(0, 60) : '',
        at: now,
        elapsedMs: 0
      }
    ],
    route: null,
    summary: null,
    error: ''
  }
  traces.set(id, record)
  return record
}

export function pushTraceStep(rawId, stage, patch = {}) {
  const id = normalizeTraceId(rawId)
  if (!id) return null
  const record = traces.get(id)
  if (!record) return null
  const now = Date.now()
  record.updatedAt = now
  record.elapsedMs = Math.max(0, now - record.startedAt)
  record.stage = stage
  if (patch.message) record.message = String(patch.message).slice(0, 160)
  if (patch.route) record.route = patch.route
  if (patch.summary) record.summary = patch.summary
  if (patch.status) record.status = patch.status
  if (patch.error) record.error = String(patch.error).slice(0, 240)
  if (patch.status === 'done' || patch.status === 'ambiguous' || patch.status === 'error') {
    record.finishedAt = now
  }

  const label = String(patch.label || stage).slice(0, 40)
  const detail = patch.detail ? String(patch.detail).slice(0, 180) : ''
  const stepStatus = patch.stepStatus || (patch.status === 'error' ? 'error' : 'active')
  const existing = record.steps.find((s) => s.stage === stage)
  if (existing) {
    existing.status = stepStatus
    if (patch.label) existing.label = label
    if (detail) existing.detail = detail
    existing.at = now
    existing.elapsedMs = record.elapsedMs
  } else {
    for (const prev of record.steps) {
      if (prev.status === 'active') prev.status = 'done'
    }
    record.steps.push({
      stage,
      status: stepStatus,
      label,
      detail,
      at: now,
      elapsedMs: record.elapsedMs
    })
  }
  if (stepStatus === 'done' && (patch.status === 'done' || patch.status === 'ambiguous')) {
    for (const prev of record.steps) {
      if (prev.status === 'active') prev.status = 'done'
    }
  }
  return record
}

export function getIngressTrace(rawId) {
  const id = normalizeTraceId(rawId)
  if (!id) return null
  pruneTraces()
  const record = traces.get(id)
  if (!record) return null
  return {
    requestId: record.requestId,
    status: record.status,
    stage: record.stage,
    message: record.message,
    startedAt: record.startedAt,
    updatedAt: record.updatedAt,
    finishedAt: record.finishedAt,
    elapsedMs: record.finishedAt ? record.finishedAt - record.startedAt : Date.now() - record.startedAt,
    steps: record.steps.slice(),
    route: record.route,
    summary: record.summary,
    error: record.error
  }
}
