import { createHash, randomUUID } from 'node:crypto'
import {
  activeAssignment,
  appendReport,
  bindAssignmentSession,
  clearDeliveryFailure,
  endAssignment,
  getAssignment,
  latestAssignment,
  openAssignment,
  recordDeliveryFailure
} from './assignments.js'
import { readMetaNumber, tx, writeMeta } from './db.js'
import { HubError } from './errors.js'
import { normalizeReport, REPORT_STATES, REPORT_TO_STATE } from './reports.js'
import { legacyColumnOf } from './stage.js'

export { REPORT_STATES, REPORT_TO_STATE }

/* stale_session_ids 是 TEXT 列，历史上有过被写成空串的记录（空串不是合法 JSON，
 * JSON.parse('') 抛 "Unexpected end of JSON input"）。这类脏数据会让整条
 * claim / release / launch-report 链路 500，表现为「新建任务启动不了」。
 * 语义上空串等价于「没有 stale 会话」，所以这里统一按 [] 处理，永不抛。 */
function staleIdsOf(workspace) {
  const raw = workspace && workspace.stale_session_ids
  if (!raw) return []
  try {
    const value = JSON.parse(raw)
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

/**
 * 任务状态机（v2，吸收官方 Super-agent 四条）：
 *
 *   blocked ──父卡 done──▶ queued ──claim──▶ running ──report(ready)──▶ review ──verify(pass)──▶ done
 *      ▲                     │                 │                          │
 *      │                     │                 ├──report(progress|waiting)▶ idle ──append──▶ queued
 *      │                     │                 ├──report(blocked)────────▶ waiting/blocked ──append──▶ queued
 *      │                     │                 ├──report(failed)─────────▶ failed ──enqueue──▶ queued
 *      │                     │                 ├──report(dropped)────────▶ dropped（必须带原因）
 *      │                     │                 └──release───────────────▶ queued
 *      │                     └──verify(reject) ◀─────────────────────────┘
 *      └── 串联子卡创建时父卡未完成
 *
 * 与 v1 的差异：
 *   - needs_input 拆开：待回答/被阻塞 → waiting + waiting_kind；
 *     失败 → failed；投递失败 → assignments.delivery_error（不占任务状态）。
 *   - 新增 idle：一轮执行结束但任务未验收（两轮之间空闲），区别于 running。
 *   - 新增 dropped：明确「不做了」，必须带 end_reason，是终态，不再重排。
 *   - 会话回合结束不等于任务完成；只有 report(ready) 才进入 review。
 *
 * 关键约定（四态模型，2026-11-22 定稿）：
 *   - 只有 4 个状态：todo / queued / running / done。
 *   - done 是唯一终态，且只由人工归档进入（verifyTask 现在只表示归档）。
 *   - 会话跑完一轮不等于任务结束：报告一律把卡放回 queued，由人决定继续、归档还是终止。
 *   - 「终止」不是状态，而是把卡放回 queued 并打 end_reason='stopped' 标记，随时可继续。
 *   - 归档后的卡不再接受追问（append 返回 TASK_CLOSED）。
 */
export const TASK_STATES = ['todo', 'queued', 'running', 'done']

export const WAITING_KINDS = ['answer', 'blocked']

/*
 * 四态模型（2026-11-22 定稿）：
 *   todo    待办，还没排
 *   queued  待派工：跑完一轮、被终止、被追问，都回到这里，随时可再跑
 *   running 执行中，持有项目锁
 *   done    已归档，只有人工归档才进入，归档后不再追问
 *
 * 验收（review）、两轮之间（idle）、等人（waiting）、失败（failed）、
 * 串联阻塞（blocked）、明确放弃（dropped）与终止（cancelled）全部取消：
 * 会话跑完一轮不等于任务结束，卡回到 queued 等人处置，
 * 「终止」也只是一种暂停（打 end_reason 标记），不再有单独的终止态。
 */
export const TRANSITIONS = {
  todo: ['queued', 'done'],
  queued: ['running', 'todo', 'done'],
  running: ['queued', 'done'],
  done: []
}

const APPENDABLE = new Set(['todo', 'queued', 'running'])
const TERMINAL = new Set(['done'])
// 归档是人工动作：任何活跃态都能直接归档。
const SETTLEABLE = new Set(['todo', 'queued', 'running'])

const MAX_TITLE = 500
const MAX_NOTE = 4000
const MAX_SUMMARY = 8000
const MAX_LIST_ITEMS = 100
const MAX_ITEM_BYTES = 4000
const MAX_PAYLOAD_BYTES = 64 * 1024

function assertTransition(from, to, taskId) {
  if (!TRANSITIONS[from]?.includes(to)) {
    throw new HubError('INVALID_TRANSITION', 409, `任务状态 ${from} 不能转为 ${to}`, {
      taskId,
      state: from,
      allowed: TRANSITIONS[from] || []
    })
  }
}

function text(value, name, max) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HubError('VALIDATION', 400, `${name} 必须是非空字符串`)
  }
  if (value.length > max) {
    throw new HubError('VALIDATION', 400, `${name} 超长（上限 ${max}）`)
  }
  return value
}

function optionalText(value, name, max) {
  if (value == null) return ''
  if (typeof value !== 'string') throw new HubError('VALIDATION', 400, `${name} 必须是字符串`)
  if (value.length > max) throw new HubError('VALIDATION', 400, `${name} 超长（上限 ${max}）`)
  return value
}

function normalizeItems(value, name) {
  if (value == null) return []
  if (!Array.isArray(value)) throw new HubError('VALIDATION', 400, `${name} 必须是数组`)
  if (value.length > MAX_LIST_ITEMS) {
    throw new HubError('VALIDATION', 400, `${name} 条目过多（上限 ${MAX_LIST_ITEMS}）`)
  }
  return value.map((item) => {
    if (typeof item === 'string') {
      if (item.length > MAX_ITEM_BYTES) throw new HubError('VALIDATION', 400, `${name} 单条超长`)
      return item
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const encoded = JSON.stringify(item)
      if (encoded.length > MAX_ITEM_BYTES) throw new HubError('VALIDATION', 400, `${name} 单条超长`)
      return item
    }
    throw new HubError('VALIDATION', 400, `${name} 条目必须是字符串或对象`)
  })
}

/**
 * 结构化提问的候选项：1–10 个，id 唯一，label 非空且 ≤ 200。
 * 不要求客户端自带 id；缺省按 a/b/c… 生成。是否允许「其它」由 allow_custom 控制，
 * 但默认必须留退路，避免问题只能从给定选项里选。
 */
function normalizeQuestionOptions(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HubError('VALIDATION', 400, 'options 必须是非空数组')
  }
  if (value.length > 10) throw new HubError('VALIDATION', 400, 'options 最多 10 项')
  const seen = new Set()
  return value.map((item, index) => {
    const fallbackId = String.fromCharCode(97 + index)
    const rawId = typeof item === 'string' ? fallbackId : item?.id ?? fallbackId
    const rawLabel = typeof item === 'string' ? item : item?.label
    const id = String(rawId).trim()
    const label = typeof rawLabel === 'string' ? rawLabel.trim() : ''
    if (!id || id.length > 40) throw new HubError('VALIDATION', 400, 'option.id 必须是 1–40 字符')
    if (!label || label.length > 200) throw new HubError('VALIDATION', 400, 'option.label 必须是 1–200 字符')
    if (seen.has(id)) throw new HubError('VALIDATION', 400, `option.id 重复：${id}`)
    seen.add(id)
    return { id, label }
  })
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

function requestHash(request) {
  return createHash('sha256').update(stableStringify(request)).digest('hex')
}

/** 任务行 → 对外结构（camelCase，隐藏内部列）。 */
export function projectTask(row) {
  return {
    id: row.task_id,
    legacyCardId: row.legacy_card_id,
    projectId: row.project_id,
    workspaceId: row.workspace_id,
    parentTaskId: row.parent_task_id,
    relation: row.relation,
    source: row.source,
    sourceRef: row.source_ref,
    channel: row.channel || '',
    threadKey: row.thread_key,
    title: row.title,
    note: row.note,
    decisionId: row.decision_id,
    mandateStrength: row.mandate_strength,
    waitingKind: row.waiting_kind,
    waitingReason: row.waiting_reason,
    waitingSince: row.waiting_since,
    waitingQuestionId: row.waiting_question_id,
    endReason: row.end_reason,
    retryCount: row.retry_count,
    maxRetries: row.max_retries,
    failureKind: row.failure_kind,
    lastError: row.last_error,
    state: row.state,
    priority: row.priority,
    scheduleAt: row.schedule_at || null,
    requirementVersion: row.requirement_version,
    revision: row.revision,
    fence: row.fence,
    lease: row.lease_owner
      ? { owner: row.lease_owner, expiresAt: row.lease_expires_at }
      : null,
    assignmentSessionId: row.assignment_session_id,
    boardOrder: Number.isFinite(row.board_order) ? row.board_order : 0,
    cardMeta: row.card_meta || '{}',
    /* 软删除时刻（Unix ms）：0 = 没删，>0 = 删除时刻。见 isDeletedCard。 */
    deletedAt: Number(row.deleted_at) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/**
 * 这张任务卡此刻是否应当被当作「已删除」隐藏。
 *
 * 规则：deleted_at > 0 且 deleted_at >= 这张卡最近一次启动时刻（launchedAt）。
 *
 * 这一条同时满足两种删除，不需要分开实现：
 *   - 定时卡（launchedAt=0）：删了就一直隐藏，到点也不会启动；
 *   - 已执行卡（launchedAt=T）：只隐藏「那一次执行」；同一个会话再跑一次，
 *     launchedAt 变新、超过 deleted_at，卡片就自己回到「已执行任务」里。
 *     这是产品明确要的语义（见 client.js「已执行任务」的两条必须显示规则），
 *     不是副作用——所以删除必须可被「重新运行」撤销。
 *
 * @param {{ deletedAt?: number, cardMeta?: string }} task projectTask 的结果
 * @returns {boolean}
 */
export function isDeletedCard(task) {
  const at = Number(task && task.deletedAt) || 0
  if (!(at > 0)) return false
  let launchedAt = 0
  try {
    const meta = JSON.parse((task && task.cardMeta) || '{}')
    launchedAt = Number(meta && meta.launchedAt) || 0
  } catch { launchedAt = 0 }
  return at >= launchedAt
}

function getTaskRow(db, taskId) {
  const row = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId)
  if (!row) throw new HubError('NOT_FOUND', 404, '任务不存在', { taskId })
  return row
}

function recordEvent(db, event) {
  const eventId = randomUUID()
  const payload = JSON.stringify(event.payload ?? {})
  if (payload.length > MAX_PAYLOAD_BYTES) {
    throw new HubError('VALIDATION', 400, '事件负载过大')
  }
  db.prepare(
    `INSERT INTO task_events(event_id, task_id, kind, actor, requirement_version, revision_before, revision_after, payload, at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    eventId,
    event.taskId,
    event.kind,
    event.actor,
    event.requirementVersion ?? null,
    event.revisionBefore,
    event.revisionAfter,
    payload,
    event.at
  )
  return eventId
}

function bumpEpoch(db) {
  db.prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'epoch'").run()
}

/**
 * 幂等包装：同一 key + 同一请求体只执行一次。
 * 宿主进程是单线程且 node:sqlite 同步，所以「先查后写」不会交错；若未来改成
 * 多进程写，必须把 idempotency 读写挪进同一个 BEGIN IMMEDIATE 事务。
 */
function idempotent(db, options, fn) {
  const key = options.idempotencyKey ? String(options.idempotencyKey) : null
  if (!key) return fn()

  const prior = db.prepare('SELECT * FROM idempotency WHERE key = ?').get(key)
  if (prior) {
    if (prior.request_hash !== options.hash) {
      throw new HubError('IDEMPOTENCY_MISMATCH', 409, '同一 idempotencyKey 被用于不同请求体')
    }
    return { ...JSON.parse(prior.response), replayed: true }
  }

  const result = fn()
  db.prepare(
    'INSERT INTO idempotency(key, command, task_id, request_hash, response, created_at) VALUES(?, ?, ?, ?, ?, ?)'
  ).run(key, options.command, options.taskId ?? null, options.hash, JSON.stringify(result), options.now)
  return result
}

function commandOptions(command, options, request) {
  return {
    command,
    idempotencyKey: options.idempotencyKey,
    taskId: options.taskId ?? request.taskId ?? null,
    hash: requestHash(request),
    now: options.now ?? Date.now()
  }
}

/** 当前投影代数；看板轮询时先比 epoch，再决定是否拉全量。 */
export function currentEpoch(db) {
  return readMetaNumber(db, 'epoch', 0)
}

/**
 * 迁移期卡片配置（旧看板 mode、acpAgent、模型、launch、fork 等展示字段）。
 *
 * 这些字段只用于展示与「下次启动用什么配置」，不参与状态机；因此放在
 * tasks.card_meta 一个 JSON 列里，而不是每次加字段都改表。
 */
const CARD_META_TEXT = {
  mode: 64,
  acpAgent: 128,
  acpModel: 128,
  acpEffort: 64,
  modelProvider: 128,
  modelId: 128,
  modelEffort: 64,
  launchError: 500,
  forkSourceSessionId: 128,
  forkSourceStepId: 128,
  forkSourceNode: 256
}
const CARD_META_NUMBER = ['launchedAt', 'forkSourceIndex', 'forkSourceAfterSeq', 'forkAtSeq']

function readCardMeta(row) {
  try {
    const value = JSON.parse(row.card_meta || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

/** 把请求里的卡片配置字段收敛成可写入的补丁；未提供的字段不出现。 */
function cardMetaPatch(input) {
  const patch = {}
  for (const [field, max] of Object.entries(CARD_META_TEXT)) {
    if (input[field] === undefined) continue
    patch[field] = input[field] === null ? '' : text(input[field], field, max)
  }
  for (const field of CARD_META_NUMBER) {
    if (input[field] === undefined) continue
    const value = Number(input[field])
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new HubError('VALIDATION', 400, `${field} 必须是非负整数`)
    }
    patch[field] = value
  }
  return patch
}

/** 列内排序：目标列内、插到 beforeTaskId 之前；不指定则追加到末尾。 */
function boardOrderFor(db, row, column, beforeId) {
  const rows = db
    .prepare('SELECT task_id, legacy_card_id, board_order, state FROM tasks WHERE project_id = ? ORDER BY board_order ASC, created_at ASC, task_id ASC')
    .all(row.project_id)
  const list = rows.filter((item) => item.task_id !== row.task_id && legacyColumnOf(item.state) === column)
  const index = beforeId
    ? list.findIndex((item) => item.legacy_card_id === beforeId || item.task_id === beforeId)
    : -1
  if (index < 0) {
    return list.length ? (Number(list[list.length - 1].board_order) || 0) + 1 : 1
  }
  const next = Number(list[index].board_order) || 0
  const prev = index > 0 ? Number(list[index - 1].board_order) || 0 : next - 2
  return (prev + next) / 2
}

function applyBoardOrder(db, row, column, beforeId) {
  const order = boardOrderFor(db, row, column, beforeId)
  db.prepare('UPDATE tasks SET board_order = ? WHERE task_id = ?').run(order, row.task_id)
  return order
}

/**
 * 回收一次过期租约。重试有上限（默认 2，照搬官方 REQUEUES）：
 *   - 未超限：回 queued，等下一次 claim；
 *   - 超限：落 failed + failure_kind='unavailable'，进「需要我」，不再自动重排。
 * @returns {*} 更新后的任务行
 */
function expireLease(db, row, now) {
  // A browser-owned or host-auto bound session may still be writing.
  // Only the host session observer can establish that it stopped. Never requeue it blindly.
  const isManagedOwner = row.lease_owner === 'board'
    || row.lease_owner?.startsWith('board:')
    || row.lease_owner === 'hub-auto'
    || row.lease_owner === 'hub-ingress'
  if (isManagedOwner && row.assignment_session_id) {
    // Expiry is not a heartbeat. Keep the safety fence without inventing a
    // fresh lease; the host monitor must establish quiescence or flag unknown.
    let changed = false
    const assignment = activeAssignment(db, row.task_id)
    if (assignment && !assignment.delivery) {
      recordDeliveryFailure(db, { assignmentId: assignment.id, error: '执行状态待核实：保留项目锁，禁止自动重派', now })
      recordEvent(db, { taskId: row.task_id, kind: 'execution-uncertain', actor: 'system',
        revisionBefore: row.revision, revisionAfter: row.revision, payload: {}, at: now })
      changed = true
    }
    return { row: getTaskRow(db, row.task_id), changed }
  }
  const retryCount = row.retry_count + 1
  const exhausted = retryCount > row.max_retries
  // 失败不再进 failed 态：重试预算耗尽也只是打上标记，卡留在 queued 等人处置。
  const nextState = 'queued'
  const revision = row.revision + 1
  db.prepare(
    `UPDATE tasks
        SET state = ?, lease_owner = NULL, lease_expires_at = NULL,
            retry_count = ?, failure_kind = ?, end_reason = ?, last_error = ?,
            revision = ?, updated_at = ?
      WHERE task_id = ? AND revision = ?`
  ).run(
    nextState,
    retryCount,
    exhausted ? 'unavailable' : null,
    exhausted ? 'lease-expired' : null,
    'lease-expired',
    revision,
    now,
    row.task_id,
    row.revision
  )
  db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ?').run(row.project_id, row.task_id)
  // 派工独立后，租约丢失也要把这一轮收尾，避免出现永远 running 的僵尸轮次。
  const active = activeAssignment(db, row.task_id)
  if (active) endAssignment(db, { assignmentId: active.id, reason: 'lease-expired', now })
  recordEvent(db, {
    taskId: row.task_id,
    kind: 'lease_expired',
    actor: 'system',
    revisionBefore: row.revision,
    revisionAfter: revision,
    payload: {
      previousOwner: row.lease_owner,
      previousFence: row.fence,
      retryCount,
      exhausted,
      nextState
    },
    at: now
  })
  return { row: getTaskRow(db, row.task_id), changed: true }
}

/**
 * 回收过期租约：running 且租约过期的任务回 queued；超过重试上限则落 failed。
 * 由 claim / GET board 前调用；返回实际发生状态/事件变更的任务数。
 */
export function sweepExpiredLeases(db, now = Date.now()) {
  const expired = db.prepare("SELECT * FROM tasks WHERE state = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?").all(now)
  if (expired.length === 0) return 0

  return tx(db, () => {
    let changed = 0
    for (const row of expired) {
      const outcome = expireLease(db, row, now)
      if (outcome.changed) changed += 1
    }
    if (changed > 0) bumpEpoch(db)
    return changed
  })
}

// ---------------------------------------------------------------- 命令

/** 递归收集子树 id（含自身）。 */
function subtreeTaskIds(db, rootId) {
  const ids = [String(rootId)]
  let frontier = [String(rootId)]
  while (frontier.length > 0) {
    const placeholders = frontier.map(() => '?').join(',')
    const rows = db.prepare(`SELECT task_id FROM tasks WHERE parent_task_id IN (${placeholders})`).all(...frontier)
    frontier = rows.map((row) => row.task_id)
    ids.push(...frontier)
  }
  return ids
}

/** 只收集串联后代（取消父卡时级联；并联分支不受影响）。 */
function serialDescendantIds(db, rootId) {
  const ids = []
  let frontier = [String(rootId)]
  while (frontier.length > 0) {
    const placeholders = frontier.map(() => '?').join(',')
    const rows = db
      .prepare(`SELECT task_id FROM tasks WHERE parent_task_id IN (${placeholders}) AND relation = 'serial'`)
      .all(...frontier)
    frontier = rows.map((row) => row.task_id)
    ids.push(...frontier)
  }
  return ids
}

/** 父卡 done 后，把仍 blocked 的串联子卡放入队列；返回被解锁数量。 */
function releaseSerialChildren(db, parentTaskId, now) {
  // 串联语义已取消：子卡建好即入队，这里只保留空实现兼容旧调用点。
  return 0
}


/** 需求线 key：调用方显式给，或 <source>:<sourceRef>；没有 sourceRef 则不归线。 */
export function threadKeyOf(source, sourceRef, explicit) {
  if (explicit) return String(explicit).slice(0, 200)
  if (sourceRef) return `${source || 'direct'}:${sourceRef}`.slice(0, 200)
  return null
}

/** 线程按需建行；同线程多轮需求共用一行，便于恢复与串行判定。 */
function ensureThread(db, threadKey, source, sourceRef, projectId, now) {
  const existing = db.prepare('SELECT * FROM threads WHERE thread_key = ?').get(threadKey)
  if (existing) return existing
  db.prepare(
    `INSERT INTO threads(thread_key, source, source_ref, project_id, status, created_at, updated_at)
     VALUES(?, ?, ?, ?, 'idle', ?, ?)`
  ).run(threadKey, source, String(sourceRef), projectId, now, now)
  return db.prepare('SELECT * FROM threads WHERE thread_key = ?').get(threadKey)
}

/** 同线程串行：同一需求线同时只允许一个任务处于 running（执行中）。 */
function assertThreadIdle(db, row) {
  if (!row.thread_key) return
  const other = db
    .prepare(
      `SELECT task_id, state, lease_owner FROM tasks
        WHERE thread_key = ? AND task_id <> ? AND state IN ('running')
        ORDER BY updated_at DESC LIMIT 1`
    )
    .get(row.thread_key, row.task_id)
  if (other) {
    throw new HubError('THREAD_BUSY', 423, '同一需求线已有任务在执行或等待下一轮', {
      threadKey: row.thread_key,
      taskId: other.task_id,
      state: other.state,
      owner: other.lease_owner
    })
  }
}

/** 创建任务。state 默认 todo；enqueue=true 时直接 queued。
 *
 * relation 表达卡片关系：
 *   root     独立需求；
 *   serial   串联子卡：父卡未 done 时 state=blocked，父卡 done 后自动 queued；
 *   parallel 并联子卡：创建即按 enqueue 入队，与父卡并行执行、互不等待。
 */
export function createTask(db, input) {
  const relation = input.relation === 'serial' || input.relation === 'parallel' ? input.relation : 'root'
  const boardColumn = ['todo', 'doing', 'done'].includes(input.boardColumn) ? input.boardColumn : null
  const options = commandOptions('createTask', input, {
    projectId: input.projectId,
    title: input.title,
    parentTaskId: input.parentTaskId ?? null,
    relation,
    boardColumn
  })
  return idempotent(db, options, () =>
    tx(db, () => {
      const project = db.prepare('SELECT * FROM projects WHERE project_id = ?').get(input.projectId)
      if (!project) throw new HubError('NOT_FOUND', 404, '项目不存在', { projectId: input.projectId })

      const title = text(input.title, 'title', MAX_TITLE)
      const requirement = optionalText(input.requirement, 'requirement', MAX_SUMMARY) || title
      const note = optionalText(input.note, 'note', MAX_NOTE)
      const taskId = input.taskId ? String(input.taskId) : randomUUID()
      if (db.prepare('SELECT 1 FROM tasks WHERE task_id = ?').get(taskId)) {
        throw new HubError('TASK_EXISTS', 409, 'taskId 已存在', { taskId })
      }
      if (input.legacyCardId) {
        const legacy = db.prepare('SELECT * FROM tasks WHERE legacy_card_id = ?').get(String(input.legacyCardId))
        if (legacy) {
          throw new HubError('LEGACY_CARD_EXISTS', 409, '迁移卡已存在', {
            taskId: legacy.task_id,
            legacyCardId: legacy.legacy_card_id
          })
        }
      }

      let parentTaskId = null
      let parent = null
      if (relation !== 'root') {
        parentTaskId = String(input.parentTaskId || '')
        if (!parentTaskId) throw new HubError('VALIDATION', 400, '串/并联任务必须提供 parentTaskId')
        parent = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(parentTaskId)
        if (!parent) throw new HubError('NOT_FOUND', 404, '父任务不存在', { parentTaskId })
        if (parent.project_id !== project.project_id) {
          throw new HubError('CROSS_PROJECT_LINK', 409, '父卡与子卡必须属于同一项目', {
            parentTaskId,
            parentProjectId: parent.project_id
          })
        }
        if (parent.state === 'done') {
          throw new HubError('PARENT_ARCHIVED', 409, '父任务已归档，不能再挂子卡', { parentTaskId })
        }
      }

      const now = input.now ?? Date.now()
      const source = input.source ? String(input.source) : 'direct'
      const sourceRef = input.sourceRef ? String(input.sourceRef) : null
      // 渠道只做展示/查询，不参与授权判定；长度截断避免脏值撑大行。
      const channel = input.channel ? String(input.channel).slice(0, 32) : ''
      const threadKey = threadKeyOf(source, sourceRef, input.threadKey)
      if (threadKey) ensureThread(db, threadKey, source, sourceRef, project.project_id, now)

      let state
      if (relation === 'serial') {
        // 串联语义随 blocked 一并取消：子卡建好就直接进队列，不再等父卡。
        state = 'queued'
      } else {
        state = input.enqueue ? 'queued' : 'todo'
      }
      // 旧看板新建卡会直接落在某一列；done 列不再是「新建即归档」，一律落回 todo。
      if (boardColumn && relation === 'root') {
        state = boardColumn === 'done' ? 'todo' : boardColumn === 'doing' ? 'queued' : 'todo'
      }
      const cardMeta = JSON.stringify(cardMetaPatch(input))
      // 顺序在插入前算好：目标列内插到 beforeTaskId 之前，否则追加到列尾。
      const boardOrder = boardColumn
        ? boardOrderFor(
            db,
            { project_id: project.project_id, task_id: taskId },
            boardColumn,
            input.beforeTaskId ? String(input.beforeTaskId) : null
          )
        : Number.isFinite(input.boardOrder)
          ? Number(input.boardOrder)
          : 0

      db.prepare(
        `INSERT INTO tasks(task_id, legacy_card_id, project_id, workspace_id, parent_task_id, relation,
                           source, source_ref, channel, thread_key, title, note, state,
                           priority, schedule_at, requirement_version, revision, fence,
                           assignment_session_id, board_order, card_meta, created_at, updated_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?, ?, ?, ?)`
      ).run(
        taskId,
        input.legacyCardId ? String(input.legacyCardId) : null,
        project.project_id,
        project.workspace_id,
        parentTaskId,
        relation,
        source,
        sourceRef,
        channel,
        threadKey,
        title,
        note,
        state,
        Number.isSafeInteger(input.priority) ? input.priority : 0,
        Number.isSafeInteger(input.scheduleAt) ? input.scheduleAt : 0,
        input.sessionId ? String(input.sessionId).slice(0, 200) : null,
        boardOrder,
        cardMeta,
        now,
        now
      )
      db.prepare(
        'INSERT INTO requirements(task_id, version, kind, text, source_ref, event_id, created_at) VALUES(?, 1, ?, ?, ?, NULL, ?)'
      ).run(taskId, 'initial', requirement, input.sourceRef ?? null, now)
      recordEvent(db, {
        taskId,
        kind: 'create',
        actor: input.actor ? String(input.actor) : 'user',
        requirementVersion: 1,
        revisionBefore: 0,
        revisionAfter: 1,
        payload: {
          source,
          state,
          legacyCardId: input.legacyCardId ?? null,
          parentTaskId,
          relation,
          threadKey
        },
        at: now
      })
      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, taskId)), epoch: currentEpoch(db) }
    })
  )
}

/** todo/failed → queued；已 queued 视为无副作用成功。 */
export function enqueueTask(db, input) {
  const options = commandOptions('enqueueTask', input, { taskId: input.taskId })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      if (row.state === 'queued') {
        /* 已在队里，但没有停止/失败痕迹、也没要求改时间：原样返回，不制造重复事件。 */
        const wantsSchedule = Number.isSafeInteger(input.scheduleAt) &&
          input.scheduleAt !== Number(row.schedule_at || 0)
        const dirty = row.end_reason === 'stopped' || Boolean(row.failure_kind) ||
          Boolean(row.last_error) || Number(row.retry_count) > 0 || wantsSchedule
        if (!dirty) return { task: projectTask(row), unchanged: true, epoch: currentEpoch(db) }
        /* 重新武装：这是一次显式重试。停过的卡本来就停在 queued，只是挂着
         * end_reason='stopped'，若直接走下面的 assertTransition 会被判无效，
         * 于是「重新启动」永远清不掉这个标记（2026-11-25 实测）。 */
        const rearmNow = input.now ?? Date.now()
        const rearmRev = row.revision + 1
        db.prepare(
          `UPDATE tasks
              SET end_reason = NULL, failure_kind = NULL, last_error = NULL,
                  retry_count = 0, schedule_at = ?, revision = ?, updated_at = ?
            WHERE task_id = ? AND revision = ?`
        ).run(
          Number.isSafeInteger(input.scheduleAt) ? input.scheduleAt : 0,
          rearmRev,
          rearmNow,
          row.task_id,
          row.revision
        )
        recordEvent(db, {
          taskId: row.task_id,
          kind: 'enqueue',
          actor: input.actor ? String(input.actor) : 'system',
          requirementVersion: row.requirement_version,
          revisionBefore: row.revision,
          revisionAfter: rearmRev,
          payload: { rearm: true, previousEndReason: row.end_reason, scheduleAt: Number.isSafeInteger(input.scheduleAt) ? input.scheduleAt : 0 },
          at: rearmNow
        })
        bumpEpoch(db)
        return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
      }
      assertTransition(row.state, 'queued', row.task_id)
      const now = input.now ?? Date.now()
      const revision = row.revision + 1
      // 人工重新入队 = 一次显式重试：重置重试预算与「已停止」标记。
      const retryReset = row.end_reason === 'stopped'
      db.prepare(
        `UPDATE tasks
            SET state = ?, schedule_at = ?, revision = ?, updated_at = ?,
                retry_count = ?, failure_kind = ?, end_reason = ?
          WHERE task_id = ? AND revision = ?`
      ).run(
        'queued',
        Number.isSafeInteger(input.scheduleAt) ? input.scheduleAt : 0,
        revision,
        now,
        retryReset ? 0 : row.retry_count,
        retryReset ? null : row.failure_kind,
        retryReset ? null : row.end_reason,
        row.task_id,
        row.revision
      )
      recordEvent(db, {
        taskId: row.task_id,
        kind: 'enqueue',
        actor: input.actor ? String(input.actor) : 'user',
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: { previousState: row.state },
        at: now
      })
      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
    })
  )
}

/**
 * 领取任务（队列 → 执行）。
 *
 * 并发语义：
 *   - 只允许 queued → running；
 *   - 每次 claim 使 fence +1；complete/heartbeat/release 必须带同一 fence；
 *   - 同一 project 同时只允许一个 running（project_locks），冲突返回 423；
 *   - 已有未过期租约返回 423 LEASE_HELD；过期租约在同一事务里回收为 queued。
 */
export function claimTask(db, input) {
  const options = commandOptions('claimTask', input, { taskId: input.taskId })
  return idempotent(db, options, () =>
    tx(db, () => {
      let row = getTaskRow(db, input.taskId)
      const now = input.now ?? Date.now()

      const workspace = db.prepare('SELECT status, notice, stale_session_ids FROM workspace_nodes WHERE workspace_id = ?').get(row.workspace_id)
      if (workspace && workspace.status !== 'available') {
        throw new HubError('WORKSPACE_UNAVAILABLE',423,workspace.notice || '工作区目录尚未定位，禁止启动', {workspaceId:row.workspace_id,status:workspace.status})
      }
      if (workspace && input.sessionId && staleIdsOf(workspace).includes(input.sessionId)) throw new HubError('SESSION_PATH_STALE',409,'该会话仍使用旧目录，请在新目录接续任务')

      if (input.expectedRevision != null && row.revision !== input.expectedRevision) {
        throw new HubError('REVISION_CONFLICT', 409, '任务已被其它操作修改', {
          taskId: row.task_id,
          currentRevision: row.revision,
          state: row.state
        })
      }

      if (row.state === 'running') {
        if (row.lease_expires_at && row.lease_expires_at > now) {
          throw new HubError('LEASE_HELD', 423, '任务已被领取且租约未过期', {
            taskId: row.task_id,
            owner: row.lease_owner,
            expiresAt: row.lease_expires_at,
            fence: row.fence
          })
        }
        row = expireLease(db, row, now)
      }

      /* 这里刻意**不**因为「已删除」而拒绝启动。
       * 删除是「列表里别再显示」，不是「这张卡永远不许跑」——已执行任务列表
       * 里删掉一条记录之后，同一个会话重新跑一次，它就该回到列表里。
       * 定时卡不会自己跑起来，是因为定时扫描的查询里带了 isDeletedCard 过滤，
       * 而不是因为 claim 拦着。 */

      if (row.state !== 'queued') {
        throw new HubError('INVALID_TRANSITION', 409, `任务状态 ${row.state} 不能 claim`, {
          taskId: row.task_id,
          state: row.state
        })
      }

      // 同需求线串行：上一张卡还在跑或处在两轮之间（idle）时，不允许同线再开一轮。
      assertThreadIdle(db, row)

      const lock = db.prepare('SELECT * FROM project_locks WHERE project_id = ?').get(row.project_id)
      if (lock && lock.task_id !== row.task_id) {
        if (lock.expires_at > now) {
          const holderTitle = db.prepare('SELECT title FROM tasks WHERE task_id = ?').get(lock.task_id)?.title || ''
          throw new HubError('PROJECT_BUSY', 423, `同一项目已有任务在执行${holderTitle ? '：“' + holderTitle + '”' : ''}；当前要求需等待该任务结束后重试`, {
            projectId: row.project_id,
            taskId: lock.task_id,
            taskTitle: holderTitle,
            owner: lock.owner,
            expiresAt: lock.expires_at
          })
        }
        // 锁过期说明原任务也失去了租约：按重试上限回收，不能让僵尸任务一直占着项目。
        const holder = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(lock.task_id)
        if (holder && holder.state === 'running' && (holder.lease_expires_at ?? 0) <= now) {
          expireLease(db, holder, now)
          const retained = db.prepare('SELECT * FROM project_locks WHERE project_id = ?').get(row.project_id)
          if (retained && retained.task_id !== row.task_id && getTaskRow(db, retained.task_id).state === 'running') {
            throw new HubError('PROJECT_BUSY', 423, '原执行状态尚未核实，不能重派；中枢正在检查会话及后台活动', { taskId: retained.task_id, executionUncertain: true })
          }
        }
        db.prepare('DELETE FROM project_locks WHERE project_id = ?').run(row.project_id)
      }

      const owner = input.actor ? String(input.actor) : 'scheduler'
      const leaseMs = Number.isSafeInteger(input.leaseMs) && input.leaseMs > 0 ? input.leaseMs : 5 * 60 * 1000
      const expiresAt = now + leaseMs
      const fence = row.fence + 1
      const revision = row.revision + 1
      const sessionId = input.sessionId ? String(input.sessionId) : null

      // 派工独立：每次 claim = 开一轮 Assignment；会话先落在派工上，
      // tasks.assignment_session_id 只是迁移期回填（看板仍需读）。
      // 正常流程上不会残留未结束的旧轮，这里兜底收尾，保证同一任务最多一个开放轮次。
      const lingering = activeAssignment(db, row.task_id)
      if (lingering) {
        endAssignment(db, { assignmentId: lingering.id, reason: 'superseded', now })
      }
      const assignment = openAssignment(db, {
        taskId: row.task_id,
        sessionId,
        owner,
        fence,
        now
      })

      const updated = db
        .prepare(
          `UPDATE tasks
              SET state = 'running', fence = ?, lease_owner = ?, lease_expires_at = ?,
                  assignment_session_id = COALESCE(?, assignment_session_id),
                  revision = ?, updated_at = ?
            WHERE task_id = ? AND revision = ?`
        )
        .run(fence, owner, expiresAt, sessionId, revision, now, row.task_id, row.revision)
      if (updated.changes !== 1) {
        throw new HubError('REVISION_CONFLICT', 409, '任务已被其它操作修改', { taskId: row.task_id })
      }

      db.prepare(
        `INSERT INTO project_locks(project_id, task_id, owner, fence, acquired_at, expires_at)
         VALUES(?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET
           task_id = excluded.task_id, owner = excluded.owner, fence = excluded.fence,
           acquired_at = excluded.acquired_at, expires_at = excluded.expires_at`
      ).run(row.project_id, row.task_id, owner, fence, now, expiresAt)

      recordEvent(db, {
        taskId: row.task_id,
        kind: 'claim',
        actor: owner,
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: {
          fence,
          leaseMs,
          sessionId,
          assignmentId: assignment.id,
          assignmentSeq: assignment.seq,
          assignmentState: assignment.state
        },
        at: now
      })
      bumpEpoch(db)
      return {
        task: projectTask(getTaskRow(db, row.task_id)),
        assignment,
        lease: { owner, fence, expiresAt },
        epoch: currentEpoch(db)
      }
    })
  )
}

/** 续租；不改 revision，也不写事件，避免长任务把事件流撑爆。 */
export function heartbeatTask(db, input) {
  return tx(db, () => {
    const row = getTaskRow(db, input.taskId)
    if (row.state !== 'running') {
      throw new HubError('INVALID_TRANSITION', 409, '只有 running 任务可以续租', {
        taskId: row.task_id,
        state: row.state
      })
    }
    if (Number(input.fence) !== row.fence || String(input.actor || '') !== row.lease_owner) {
      throw new HubError('LEASE_LOST', 409, '租约已失效（fence 或 owner 不匹配）', {
        taskId: row.task_id,
        state: row.state,
        currentFence: row.fence
      })
    }
    const now = input.now ?? Date.now()
    const leaseMs = Number.isSafeInteger(input.leaseMs) && input.leaseMs > 0 ? input.leaseMs : 5 * 60 * 1000
    const expiresAt = now + leaseMs
    db.prepare('UPDATE tasks SET lease_expires_at = ?, updated_at = ? WHERE task_id = ? AND fence = ?').run(
      expiresAt,
      now,
      row.task_id,
      row.fence
    )
    db.prepare('UPDATE project_locks SET expires_at = ? WHERE project_id = ? AND task_id = ? AND fence = ?').run(
      expiresAt,
      row.project_id,
      row.task_id,
      row.fence
    )
    return { task: projectTask(getTaskRow(db, row.task_id)), lease: { owner: row.lease_owner, fence: row.fence, expiresAt } }
  })
}

/**
 * 追加要求：新增一版需求，不改写旧版本。
 * done / cancelled 返回 TASK_CLOSED，调用方应建后续串行卡。
 */
export function appendRequirement(db, input) {
  const options = commandOptions('appendRequirement', input, { taskId: input.taskId, text: input.text })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      if (TERMINAL.has(row.state) || !APPENDABLE.has(row.state)) {
        throw new HubError('TASK_CLOSED', 409, '任务已结束，追加要求需另建后续卡', {
          taskId: row.task_id,
          state: row.state
        })
      }
      if (input.expectedRevision != null && row.revision !== input.expectedRevision) {
        throw new HubError('REVISION_CONFLICT', 409, '任务已被其它操作修改', {
          taskId: row.task_id,
          currentRevision: row.revision,
          state: row.state
        })
      }

      const requirement = text(input.text, 'text', MAX_SUMMARY)
      const now = input.now ?? Date.now()
      const version = row.requirement_version + 1
      const revision = row.revision + 1
      const eventId = randomUUID()
      /*
       * 追问一律开新一轮：跑完的卡、被终止的卡都停在 queued，补一条要求就回到 queued。
       * 正在 running 的卡保持 running（这条要求由派工方插进当前轮，见 needsSessionDelivery）。
       * todo 保持 todo，等人把它排进去。
       */
      const resume = row.state === 'queued'
      const nextState = row.state === 'running' ? 'running' : 'queued'
      if (row.waiting_question_id) {
        db.prepare(
          "UPDATE task_questions SET status = 'withdrawn', answer_text = ?, answered_by = ?, answered_at = ? WHERE question_id = ? AND status = 'open'"
        ).run(requirement.slice(0, 4000), input.actor ? String(input.actor) : 'user', now, row.waiting_question_id)
      }

      db.prepare(
        'INSERT INTO requirements(task_id, version, kind, text, source_ref, event_id, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)'
      ).run(row.task_id, version, 'followup', requirement, input.sourceRef ?? null, eventId, now)
      const updated = db
        .prepare(
          `UPDATE tasks
              SET requirement_version = ?, state = ?, end_reason = NULL,
                  waiting_kind = NULL, waiting_reason = NULL, waiting_since = NULL, waiting_question_id = NULL,
                  revision = ?, updated_at = ?
            WHERE task_id = ? AND revision = ?`
        )
        .run(version, nextState, revision, now, row.task_id, row.revision)
      if (updated.changes !== 1) {
        throw new HubError('REVISION_CONFLICT', 409, '任务已被其它操作修改', { taskId: row.task_id })
      }

      recordEvent(db, {
        taskId: row.task_id,
        kind: 'append',
        actor: input.actor ? String(input.actor) : 'user',
        requirementVersion: version,
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: {
          text: requirement,
          sourceRef: input.sourceRef ?? null,
          needsSessionDelivery: row.state === 'running',
          resumedFrom: resume ? row.state : null
        },
        at: now
      })
      bumpEpoch(db)
      return {
        task: projectTask(getTaskRow(db, row.task_id)),
        requirementVersion: version,
        epoch: currentEpoch(db)
      }
    })
  )
}

/**
 * 执行方提交结果。报告类型化（官方六类），落 assignment_reports 后把任务投影到下一状态。
 *
 * 派工约束：
 *   - 报告必须落在「未结束的这一轮」上（显式 assignmentId 或 activeAssignment）；
 *   - 迟到报告同时要过 tasks.fence 与 assignment.fence 两道校验；
 *   - 任何报告都结束本轮，任务回到 queued 等下一轮（下一轮由 claim 新开）。
 *
 * 必须携带最新 fence；旧执行的迟到报告会得到 409 LEASE_LOST，不能覆盖新状态。
 */
const ROUND_END_REPORTS = new Set(['ready', 'progress', 'waiting', 'blocked', 'failed', 'dropped'])

/** Execution transport confirms that this Assignment has consumed a requirement version. */
export function acknowledgeTaskInput(db, input) {
  return tx(db, () => {
    const row = getTaskRow(db, input.taskId)
    const assignment = activeAssignment(db, row.task_id)
    if (!assignment || (input.assignmentId && input.assignmentId !== assignment.id) ||
        Number(input.fence) !== row.fence || String(input.actor || '') !== assignment.owner) {
      throw new HubError('LEASE_LOST', 409, '执行轮次或所有者已变更')
    }
    const version = input.requirementVersion
    if (!Number.isSafeInteger(version) || version < 1 || version > row.requirement_version) {
      throw new HubError('VALIDATION', 400, '需求版本不存在')
    }
    const now = input.now ?? Date.now()
    db.prepare('UPDATE assignments SET acknowledged_requirement_version = MAX(acknowledged_requirement_version, ?), input_accepted_at = ?, updated_at = ? WHERE assignment_id = ?')
      .run(version, now, now, assignment.id)
    return { assignment: getAssignment(db, assignment.id) }
  })
}

/** Delivery receipt is bookkeeping, not permission to acquire execution locks. */
export function recordTaskInputDelivery(db, input) {
  return tx(db, () => {
    const row = getTaskRow(db, input.taskId)
    const version = input.requirementVersion
    if (!Number.isSafeInteger(version) || version < 1 || version > row.requirement_version) throw new HubError('VALIDATION', 400, '投递需求版本不存在')
    const sessionId = text(input.sessionId, 'sessionId', 200)
    db.prepare(`INSERT INTO task_input_deliveries(task_id,requirement_version,session_id,request_id,accepted_at)
      VALUES(?,?,?,?,?) ON CONFLICT(task_id,requirement_version,session_id) DO NOTHING`)
      .run(row.task_id, version, sessionId, String(input.requestId || '').slice(0, 200), input.now ?? Date.now())
    return { queued: true, taskId: row.task_id, sessionId, requirementVersion: version }
  })
}

export function completeTask(db, input) {
  const options = commandOptions('completeTask', input, {
    taskId: input.taskId,
    report: input.report ?? (input.outcome === 'failed' ? 'failed' : 'ready'),
    processedRequirementVersion: input.processedRequirementVersion ?? null
  })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      // 只接受执行中的报告：跑完就回 queued，不再有「两轮之间」的 idle 中间态。
      if (row.state !== 'running') {
        throw new HubError('INVALID_TRANSITION', 409, '只有 running 任务可以提交报告', {
          taskId: row.task_id,
          state: row.state
        })
      }
      if (Number(input.fence) !== row.fence) {
        throw new HubError('LEASE_LOST', 409, '租约已失效（fence 不匹配）', {
          taskId: row.task_id,
          state: row.state,
          currentFence: row.fence
        })
      }
      if (row.lease_owner && String(input.actor || '') !== row.lease_owner) {
        throw new HubError('LEASE_LOST', 409, '租约已失效（owner 不匹配）', {
          taskId: row.task_id,
          state: row.state,
          owner: row.lease_owner
        })
      }

      // 报告类型化（照搬官方六类）；v1 的 outcome=submitted/failed 作为兼容别名。
      const normalized = normalizeReport(input)
      const nextState = REPORT_TO_STATE[normalized.state]
      if (nextState !== row.state) assertTransition(row.state, nextState, row.task_id)

      const assignment = input.assignmentId
        ? getAssignment(db, input.assignmentId)
        : activeAssignment(db, row.task_id)
      if (!assignment) {
        throw new HubError('NO_ACTIVE_ASSIGNMENT', 409, '任务没有未结束的派工，报告不能写回', {
          taskId: row.task_id,
          state: row.state,
          fence: row.fence
        })
      }
      if (assignment.taskId !== row.task_id) {
        throw new HubError('ASSIGNMENT_MISMATCH', 409, '派工不属于该任务', {
          assignmentId: assignment.id,
          taskId: row.task_id
        })
      }
      if (assignment.fence !== 0 && assignment.fence !== row.fence) {
        throw new HubError('LEASE_LOST', 409, '派工栅栏与当前租约不一致', {
          taskId: row.task_id,
          assignmentFence: assignment.fence,
          currentFence: row.fence
        })
      }

      const processedVersion = input.processedRequirementVersion ?? assignment.requirementVersion
      if (normalized.state === 'ready' &&
          (!Number.isSafeInteger(processedVersion) || processedVersion !== row.requirement_version ||
           processedVersion > assignment.acknowledgedRequirementVersion)) {
        throw new HubError('REQUIREMENTS_UNPROCESSED', 409, '存在本轮尚未确认处理的新要求，不能提交验收', {
          requirementVersion: row.requirement_version,
          acknowledgedRequirementVersion: assignment.acknowledgedRequirementVersion,
          processedRequirementVersion: processedVersion
        })
      }

      const now = input.now ?? Date.now()
      const revision = row.revision + 1

      // 先 append-only 落报告，再改任务投影；同一事务，任一步失败一起回滚。
      const stored = appendReport(db, {
        assignmentId: assignment.id,
        taskId: row.task_id,
        report: normalized.state,
        summary: normalized.summary,
        reasonText: normalized.reasonText,
        reasonCode: input.reasonCode,
        artifacts: normalized.artifacts,
        evidence: normalized.evidence,
        now
      })

      const report = normalized.state
      const summary = normalized.summary ?? ''
      const reasonText = normalized.reasonText
      // 阻塞/失败不再占状态位：只把事实记进 end_reason，卡一律回 queued 等人处置。
      const retryCount = report === 'failed' ? row.retry_count + 1 : row.retry_count
      const failureKind =
        report === 'failed' ? (retryCount > row.max_retries ? 'unavailable' : 'error') : null
      const endReason =
        report === 'blocked'
          ? 'blocked'
          : report === 'failed'
            ? reasonText || 'failed'
            : report === 'dropped'
              ? reasonText || 'dropped'
              : null

      db.prepare(
        `UPDATE tasks
            SET state = ?, lease_owner = NULL, lease_expires_at = NULL,
                waiting_kind = NULL, waiting_reason = NULL, waiting_since = NULL, waiting_question_id = NULL,
                retry_count = ?, failure_kind = ?, end_reason = ?, last_error = ?,
                revision = ?, updated_at = ?
          WHERE task_id = ? AND revision = ? AND fence = ?`
      ).run(
        nextState,
        retryCount,
        failureKind,
        endReason,
        report === 'failed' ? reasonText || summary || null : row.last_error,
        revision,
        now,
        row.task_id,
        row.revision,
        row.fence
      )
      db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ? AND fence = ?').run(
        row.project_id,
        row.task_id,
        row.fence
      )

      const roundEnded = ROUND_END_REPORTS.has(report)
      if (roundEnded) {
        endAssignment(db, { assignmentId: assignment.id, reason: `report:${report}`, now })
      }

      recordEvent(db, {
        taskId: row.task_id,
        kind: 'complete',
        actor: String(input.actor),
        requirementVersion: row.requirement_version,
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: {
          report,
          outcome: input.outcome ?? null,
          previousState: row.state,
          nextState,
          summary,
          reasonText,
          failureKind,
          artifacts: normalized.artifacts,
          evidence: normalized.evidence,
          assignmentId: assignment.id,
          assignmentSeq: assignment.seq,
          reportId: stored.id,
          processedRequirementVersion: processedVersion,
          roundEnded
        },
        at: now
      })
      bumpEpoch(db)
      return {
        task: projectTask(getTaskRow(db, row.task_id)),
        assignment: getAssignment(db, assignment.id),
        report: stored,
        epoch: currentEpoch(db)
      }
    })
  )
}

/**
 * 人工直接收尾（DEPRECATED 适配层内部使用）。
 *
 * 旧板允许把 todo / queued 等未验收的卡直接拖进完成列。为了不改用户习惯，
 * 又不伪造 verify 结论，这里落 state=done 并记录 force_done 事件：
 * 只说明「人把它关掉了」，不产生 pass/reject。done 被拖回待办仍走 reopen。
 */
export function settleTask(db, input) {
  const options = commandOptions('settleTask', input, { taskId: input.taskId, reason: input.reason ?? null })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      if (row.state === 'done') return { task: projectTask(row), unchanged: true, epoch: currentEpoch(db) }
      if (!SETTLEABLE.has(row.state)) {
        throw new HubError('COLUMN_NOT_VERIFIABLE', 409, `状态 ${row.state} 不能直接收尾`, {
          taskId: row.task_id,
          state: row.state
        })
      }
      const now = input.now ?? Date.now()
      const actor = input.actor ? String(input.actor) : 'board'
      const revision = row.revision + 1
      db.prepare(
        `UPDATE tasks
            SET state = 'done', lease_owner = NULL, lease_expires_at = NULL,
                end_reason = ?, revision = ?, updated_at = ?
          WHERE task_id = ? AND revision = ?`
      ).run(String(input.reason || 'board-drag'), revision, now, row.task_id, row.revision)
      db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ?').run(row.project_id, row.task_id)

      // 收尾即结束这一轮派工（如果有），与 verifyTask 的收尾顺序一致。
      const active = activeAssignment(db, row.task_id)
      if (active) endAssignment(db, { assignmentId: active.id, reason: 'settled', now })

      recordEvent(db, {
        taskId: row.task_id,
        kind: 'force_done',
        actor,
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: {
          previousState: row.state,
          reason: input.reason ?? null,
          assignmentId: active?.id ?? null
        },
        at: now
      })
      // 父卡完成后解锁串联子卡，和 verify(pass) 保持同一收尾语义。
      releaseSerialChildren(db, row.task_id, now)
      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
    })
  )
}

/**
 * 归档（原 verifyTask）：把卡收进「已完成」，done 是唯一终态。
 *
 * 验收系统已整体取消，这个命令现在只剩一个语义：人工归档。
 * 任何活跃态（todo / queued / running）都能直接归档；
 * decision 保留兼容旧调用方：pass（默认）归档，reject 退回 todo。
 *
 * 归档后卡不再被追问（appendRequirement 会返回 TASK_CLOSED），
 * 也不再参与任何中枢判断。
 */
export function verifyTask(db, input) {
  const options = commandOptions('verifyTask', input, { taskId: input.taskId, decision: input.decision })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      const decision = input.decision === 'reject' ? 'reject' : 'pass'

      if (TERMINAL.has(row.state)) {
        // 已经归档过：重复归档视为幂等成功。
        if (decision === 'pass') {
          return { task: projectTask(row), unchanged: true, epoch: currentEpoch(db) }
        }
        throw new HubError('TASK_CLOSED', 409, '任务已归档', { taskId: row.task_id, state: row.state })
      }
      const verifier = text(input.verifier ?? 'user', 'verifier', 200)
      const note = optionalText(input.note, 'note', MAX_NOTE)
      const nextState = decision === 'pass' ? 'done' : 'todo'
      assertTransition(row.state, nextState, row.task_id)

      if (input.expectedRevision != null && row.revision !== input.expectedRevision) {
        throw new HubError('REVISION_CONFLICT', 409, '任务已被其它操作修改', {
          taskId: row.task_id,
          currentRevision: row.revision,
          state: row.state
        })
      }

      const now = input.now ?? Date.now()
      const revision = row.revision + 1
      db.prepare(
        `UPDATE tasks
            SET state = ?, lease_owner = NULL, lease_expires_at = NULL, revision = ?, updated_at = ?
          WHERE task_id = ? AND revision = ?`
      ).run(nextState, revision, now, row.task_id, row.revision)
      db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ?').run(row.project_id, row.task_id)

      // 归档即收尾：running 卡被直接归档时也要结束这一轮派工，避免僵尸轮次。
      const active = activeAssignment(db, row.task_id)
      if (active) {
        endAssignment(db, { assignmentId: active.id, reason: decision === 'pass' ? 'archived' : 'unarchived', now })
      }

      recordEvent(db, {
        taskId: row.task_id,
        kind: 'verify',
        actor: verifier,
        requirementVersion: row.requirement_version,
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: {
          decision,
          note,
          previousState: row.state,
          // 归档时这一轮是否还在跑（审计用：区分「跑完再归档」和「跑着就被归档」）。
          fromActive: row.state === 'running',
          assignmentId: active?.id ?? null
        },
        at: now
      })
      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
    })
  )
}

/**
 * 看板列适配（DEPRECATED，仅迁移期使用）。
 *
 * 旧三列看板只会发「把卡拖到某列」，不会发命令；这里做一次语义翻译，
 * 但状态仍只由中枢命令写入：
 *
 *   done   todo / queued / running  → verify(pass)，即归档
 *   doing  已归档                    → reopen(enqueue)
 *          todo                      → enqueue
 *   todo   已归档                    → reopen
 *          queued / running          → 退回待办（queued → todo，记 column 事件）
 *
 * @returns {{task: object, mappedTo: string, deprecated: true, epoch: number}}
 */
export function moveToColumn(db, input) {
  const column = String(input.column || '')
  // review 列随验收系统一起取消；旧客户端若还发 review，按 doing 处理。
  const normalizedColumn = column === 'review' ? 'doing' : column
  if (!['todo', 'doing', 'done'].includes(normalizedColumn)) {
    throw new HubError('VALIDATION', 400, 'column 必须是 todo / doing / done')
  }
  const options = commandOptions('moveToColumn', input, { taskId: input.taskId, column })
  return idempotent(db, options, () => {
    const row = getTaskRow(db, input.taskId)
    const actor = input.actor ? String(input.actor) : 'board'
    const verifier = input.verifier ? String(input.verifier) : actor
    const now = input.now ?? Date.now()
    const translated = (result, mappedTo) => ({ ...result, mappedTo, deprecated: true })
    const unchanged = (mappedTo = 'noop') =>
      translated({ task: projectTask(row), epoch: currentEpoch(db) }, mappedTo)

    if (normalizedColumn === 'done') {
      // 拖进「已完成」= 归档。
      if (row.state === 'done') return unchanged()
      return translated(
        verifyTask(db, { taskId: row.task_id, decision: 'pass', verifier, note: input.note, now }),
        'archive'
      )
    }

    if (normalizedColumn === 'doing') {
      if (row.state === 'queued' || row.state === 'running') return unchanged()
      if (TERMINAL.has(row.state)) {
        // 已归档的卡拖回进行中：重开并直接入队。
        return translated(
          reopenTask(db, { taskId: row.task_id, enqueue: true, reason: input.note || 'board-drag', actor, now }),
          'reopen'
        )
      }
      if (row.state === 'todo') {
        return translated(enqueueTask(db, { taskId: row.task_id, actor, now }), 'enqueue')
      }
      throw new HubError('COLUMN_NOT_MOVABLE', 409, `状态 ${row.state} 不能拖入进行中`, {
        taskId: row.task_id,
        state: row.state
      })
    }

    // todo
    if (row.state === 'todo') return unchanged()
    if (TERMINAL.has(row.state)) {
      // 已归档的卡拖回待办：内部走 reopen，保留事件与版本。
      return translated(
        reopenTask(db, { taskId: row.task_id, reason: input.note || 'board-drag', actor, now }),
        'reopen'
      )
    }
    if (row.state === 'queued' || row.state === 'running') {
      return tx(db, () => {
        const fresh = getTaskRow(db, row.task_id)
        if (fresh.state !== 'queued' && fresh.state !== 'running') {
          throw new HubError('INVALID_TRANSITION', 409, `任务状态 ${fresh.state} 不能退回待办`, {
            taskId: fresh.task_id,
            state: fresh.state
          })
        }
        const revision = fresh.revision + 1
        // 退回待办必须把这一轮彻底收尾：租约、项目锁、派工都要释放，
        // 否则这张卡再也 claim 不到（租约还在）且锁住整个项目。
        db.prepare(
          `UPDATE tasks
              SET state = 'todo', schedule_at = 0,
                  lease_owner = NULL, lease_expires_at = NULL,
                  revision = ?, updated_at = ?
            WHERE task_id = ? AND revision = ?`
        ).run(revision, now, fresh.task_id, fresh.revision)
        db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ?').run(
          fresh.project_id,
          fresh.task_id
        )
        const active = activeAssignment(db, fresh.task_id)
        if (active) endAssignment(db, { assignmentId: active.id, reason: 'board-todo', now })
        recordEvent(db, {
          taskId: fresh.task_id,
          kind: 'column',
          actor,
          revisionBefore: fresh.revision,
          revisionAfter: revision,
          payload: { column, mappedTo: 'todo', previousState: fresh.state },
          at: now
        })
        bumpEpoch(db)
        return translated({ task: projectTask(getTaskRow(db, fresh.task_id)), epoch: currentEpoch(db) }, 'todo')
      })
    }
    throw new HubError('COLUMN_NOT_MOVABLE', 409, `状态 ${row.state} 不能退回待办`, {
      taskId: row.task_id,
      state: row.state
    })
  })
}

/**
 * 仅更新列内展示顺序。
 *
 * 顺序不是任务状态：不 bump revision，但写投影事件以便增量看板同步。
 * 由 column 适配层在命令成功后单独调用，避免把展示字段混进状态机的写路径。
 */
export function setBoardOrder(db, input) {
  return tx(db, () => {
    const row = getTaskRow(db, input.taskId)
    const column = String(input.column || '')
    if (!['todo', 'doing', 'done'].includes(column)) {
      throw new HubError('VALIDATION', 400, 'column 必须是 todo / doing / done')
    }
    const order = boardOrderFor(db, row, column, input.beforeTaskId ? String(input.beforeTaskId) : null)
    db.prepare('UPDATE tasks SET board_order = ? WHERE task_id = ?').run(order, row.task_id)
    recordEvent(db, {
      taskId: row.task_id, kind: 'order', actor: input.actor || 'board',
      revisionBefore: row.revision, revisionAfter: row.revision,
      payload: { column, beforeTaskId: input.beforeTaskId || null, boardOrder: order },
      at: input.now ?? Date.now()
    })
    bumpEpoch(db)
    return { boardOrder: order, task: projectTask(getTaskRow(db, input.taskId)) }
  })
}

/**
 * 修改任务元数据（标题 / 备注 / 优先级 / 计划时间）。
 *
 * 只改展示与调度字段，不动 state 与 requirement_version：
 *   - 需求变更必须走 append（追加版本），不能借 meta 偷改；
 *   - 终态任务拒绝修改，避免「已验收的卡被悄悄改名」。
 */
export function updateTaskMeta(db, input) {
  const metaPatch = cardMetaPatch(input)
  const options = commandOptions('updateTaskMeta', input, {
    taskId: input.taskId,
    title: input.title ?? null,
    note: input.note ?? null,
    priority: input.priority ?? null,
    scheduleAt: input.scheduleAt ?? null,
    meta: metaPatch
  })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      if (TERMINAL.has(row.state)) {
        throw new HubError('TASK_CLOSED', 409, '任务已结束，不能修改元数据', {
          taskId: row.task_id,
          state: row.state
        })
      }
      if (input.expectedRevision != null && row.revision !== input.expectedRevision) {
        throw new HubError('REVISION_CONFLICT', 409, '任务已被其它操作修改', {
          taskId: row.task_id,
          currentRevision: row.revision,
          state: row.state
        })
      }

      const sets = []
      const params = []
      const changed = {}
      if (input.title !== undefined) {
        const title = text(input.title, 'title', MAX_TITLE)
        sets.push('title = ?')
        params.push(title)
        changed.title = title
      }
      if (input.note !== undefined) {
        const note = optionalText(input.note, 'note', MAX_NOTE)
        sets.push('note = ?')
        params.push(note)
        changed.note = note
      }
      if (input.priority !== undefined) {
        if (!Number.isSafeInteger(input.priority)) {
          throw new HubError('VALIDATION', 400, 'priority 必须是安全整数')
        }
        sets.push('priority = ?')
        params.push(input.priority)
        changed.priority = input.priority
      }
      if (input.scheduleAt !== undefined) {
        if (!Number.isSafeInteger(input.scheduleAt) || input.scheduleAt < 0) {
          throw new HubError('VALIDATION', 400, 'scheduleAt 必须是毫秒时间戳（>=0）')
        }
        sets.push('schedule_at = ?')
        params.push(input.scheduleAt)
        changed.scheduleAt = input.scheduleAt
        /* 重新排定时间 = 重新武装这张卡。
         * 被「停止」过的卡会带 end_reason='stopped'，而定时扫描明确跳过它，
         * 于是界面上显示着「定时 9:30」却永远不触发——用户只好手动发一次追问，
         * 看起来就像「定时和立刻发的冲突了」（2026-12-01 实测：5 张卡全中）。
         * 既然人已经重新给了时间，就该把停止标记一并清掉。 */
        if (input.scheduleAt > 0 && String(row.end_reason || '') === 'stopped') {
          sets.push('end_reason = NULL')
          changed.endReason = null
        }
        /* 重新排定时间 = 明确要它再跑，删除标记一并清掉。
         * 界面上「重设时间」是人的明确意图；留着删除标记会变成「显示定时 9:30
         * 却永不触发」——那正是 2026-12-01 踩过的坑（5 张卡全中）。
         * 删除只对「那一次执行」生效，重新给时间就是新的一次，该回来。 */
        if (input.scheduleAt > 0) {
          sets.push('deleted_at = 0')
          changed.deletedAt = 0
        }
      }
      if (Object.keys(metaPatch).length > 0) {
        sets.push('card_meta = ?')
        params.push(JSON.stringify({ ...readCardMeta(row), ...metaPatch }))
        changed.card = metaPatch
      }
      if (sets.length === 0) {
        throw new HubError('VALIDATION', 400, '至少提供 title / note / priority / scheduleAt / 卡片配置字段之一')
      }

      const now = input.now ?? Date.now()
      const revision = row.revision + 1
      sets.push('revision = ?', 'updated_at = ?')
      params.push(revision, now, row.task_id, row.revision)
      const updated = db
        .prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE task_id = ? AND revision = ?`)
        .run(...params)
      if (updated.changes !== 1) {
        throw new HubError('REVISION_CONFLICT', 409, '任务已被其它操作修改', { taskId: row.task_id })
      }

      recordEvent(db, {
        taskId: row.task_id,
        kind: 'meta',
        actor: input.actor ? String(input.actor) : 'user',
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: { changed, previousState: row.state },
        at: now
      })
      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
    })
  )
}

/**
 * 重开已结束任务（done / dropped / cancelled → todo / queued / blocked）。
 *
 * 典型场景：验收后发现有遗漏，不想另建新卡；放弃的任务重新想做。
 * 不删历史：需求版本、报告、事件全部保留，只把生命周期拉回可执行状态。
 */
export function reopenTask(db, input) {
  const options = commandOptions('reopenTask', input, {
    taskId: input.taskId,
    enqueue: Boolean(input.enqueue)
  })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      if (!TERMINAL.has(row.state)) {
        throw new HubError('INVALID_TRANSITION', 409, '只有已归档的任务可以取消归档', {
          taskId: row.task_id,
          state: row.state
        })
      }

      const nextState = input.enqueue ? 'queued' : 'todo'

      const now = input.now ?? Date.now()
      const revision = row.revision + 1
      const updated = db
        .prepare(
          `UPDATE tasks
              SET state = ?, end_reason = NULL, failure_kind = NULL, last_error = NULL,
                  retry_count = 0, lease_owner = NULL, lease_expires_at = NULL,
                  waiting_kind = NULL, waiting_reason = NULL, waiting_since = NULL,
                  waiting_question_id = NULL, revision = ?, updated_at = ?
            WHERE task_id = ? AND revision = ?`
        )
        .run(nextState, revision, now, row.task_id, row.revision)
      if (updated.changes !== 1) {
        throw new HubError('REVISION_CONFLICT', 409, '任务已被其它操作修改', { taskId: row.task_id })
      }
      db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ?').run(row.project_id, row.task_id)

      recordEvent(db, {
        taskId: row.task_id,
        kind: 'reopen',
        actor: input.actor ? String(input.actor) : 'user',
        requirementVersion: row.requirement_version,
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: {
          reason: input.reason ? String(input.reason).slice(0, 4000) : null,
          previousState: row.state,
          nextState,
          enqueue: Boolean(input.enqueue)
        },
        at: now
      })
      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
    })
  )
}

/** 解析一个仍然开放的派工：显式 id 优先，否则当前活跃轮。 */
function resolveOpenAssignment(db, row, assignmentId) {
  if (assignmentId) {
    const assignment = getAssignment(db, assignmentId)
    if (!assignment) throw new HubError('NOT_FOUND', 404, '派工不存在', { assignmentId })
    if (assignment.taskId !== row.task_id) {
      throw new HubError('ASSIGNMENT_MISMATCH', 409, '派工不属于该任务', {
        assignmentId: assignment.id,
        taskId: row.task_id
      })
    }
    if (assignment.state === 'ended') {
      throw new HubError('ASSIGNMENT_ENDED', 409, '派工已结束，不能再绑定或上报', {
        assignmentId: assignment.id
      })
    }
    return assignment
  }
  return activeAssignment(db, row.task_id)
}

/**
 * 把会话绑定到任务当前这一轮派工。
 *
 * 三种来源：
 *   1. 显式 assignmentId：校验归属与未结束；
 *   2. 当前活跃派工：claim 时没带 sessionId 的补绑；
 *   3. 都没有且任务 queued：直接复用 claim（开新轮 + 租约 + 项目锁）；
 *      任务 running/idle 却无派工属于异常残留，补开 pending 轮再绑定。
 *
 * tasks.assignment_session_id 会同步回填，旧看板过渡期仍能读到会话。
 */
export function bindSessionTask(db, input) {
  const sessionId = text(input.sessionId, 'sessionId', 200)
  const options = commandOptions('bindSessionTask', input, {
    taskId: input.taskId,
    sessionId,
    assignmentId: input.assignmentId ?? null
  })
  return idempotent(db, options, () => {
    const row = getTaskRow(db, input.taskId)
    const workspace = db.prepare('SELECT status, notice, stale_session_ids FROM workspace_nodes WHERE workspace_id = ?').get(row.workspace_id)
    if (workspace && workspace.status !== 'available') throw new HubError('WORKSPACE_UNAVAILABLE',423,workspace.notice || '工作区目录待定位')
    if (workspace && staleIdsOf(workspace).includes(sessionId)) throw new HubError('SESSION_PATH_STALE',409,'该会话仍使用旧目录，请在新目录接续任务')
    if (TERMINAL.has(row.state)) {
      throw new HubError('TASK_CLOSED', 409, '任务已结束，不能绑定会话', {
        taskId: row.task_id,
        state: row.state
      })
    }
    if (!['queued', 'running'].includes(row.state)) {
      throw new HubError('INVALID_TRANSITION', 409, `任务状态 ${row.state} 不能绑定会话`, {
        taskId: row.task_id,
        state: row.state
      })
    }

    const now = input.now ?? Date.now()
    const actor = input.actor ? String(input.actor) : 'session-binder'
    const existing = resolveOpenAssignment(db, row, input.assignmentId)

    if (!existing) {
      if (row.state === 'queued') {
        // 尚未 claim：绑定会话等同于带着 session 领取，复用 claim 的租约与项目锁。
        const claimed = claimTask(db, { taskId: row.task_id, sessionId, actor, now })
        return { task: claimed.task, assignment: claimed.assignment, epoch: claimed.epoch, claimed: true }
      }
      return tx(db, () => {
        const opened = openAssignment(db, {
          taskId: row.task_id,
          owner: actor,
          fence: row.fence,
          state: 'pending',
          now
        })
        const assignment = bindAssignmentSession(db, {
          assignmentId: opened.id,
          sessionId,
          owner: actor,
          now
        })
        recordEvent(db, {
          taskId: row.task_id,
          kind: 'bind_session',
          actor,
          revisionBefore: row.revision,
          revisionAfter: row.revision,
          payload: { assignmentId: assignment.id, assignmentSeq: assignment.seq, sessionId, opened: true },
          at: now
        })
        bumpEpoch(db)
        return {
          task: projectTask(getTaskRow(db, row.task_id)),
          assignment,
          epoch: currentEpoch(db)
        }
      })
    }

    return tx(db, () => {
      const assignment = bindAssignmentSession(db, {
        assignmentId: existing.id,
        sessionId,
        owner: actor,
        now
      })
      recordEvent(db, {
        taskId: row.task_id,
        kind: 'bind_session',
        actor,
        revisionBefore: row.revision,
        revisionAfter: row.revision,
        payload: { assignmentId: assignment.id, assignmentSeq: assignment.seq, sessionId, opened: false },
        at: now
      })
      bumpEpoch(db)
      return {
        task: projectTask(getTaskRow(db, row.task_id)),
        assignment,
        epoch: currentEpoch(db)
      }
    })
  })
}

/**
 * 会话启动回执（launch-report）。
 *
 * 只记录「这一轮有没有把消息送进会话」，不改任务生命周期：
 *   - ok：补绑 session（如果带了）并清掉投递失败标记；
 *   - 失败：写 assignments.delivery_error，任务状态不变，看板显示 person.delivery。
 */
export function launchReport(db, input) {
  // 旧板只发 status；保留 ok 兼容早期调用。degraded = 会话建了但消息没送达。
  const status = input.status === 'degraded' || input.status === 'started'
    ? input.status
    : input.ok === false ? 'degraded' : 'started'
  const ok = status === 'started'
  const options = commandOptions('launchReport', input, {
    taskId: input.taskId,
    assignmentId: input.assignmentId ?? null,
    status,
    sessionId: input.sessionId ?? null,
    error: input.error ?? null
  })
  return idempotent(db, options, () => {
    // claim/enqueue 各自带事务，必须在本次事务之外先完成；否则会嵌套 BEGIN。
    const before = getTaskRow(db, input.taskId)
    if (ok) {
      const workspace = db.prepare('SELECT status, notice, stale_session_ids FROM workspace_nodes WHERE workspace_id = ?').get(before.workspace_id)
      if (workspace && workspace.status !== 'available') throw new HubError('WORKSPACE_UNAVAILABLE',423,workspace.notice || '工作区目录待定位')
      if (workspace && input.sessionId && staleIdsOf(workspace).includes(input.sessionId)) throw new HubError('SESSION_PATH_STALE',409,'该会话仍使用旧目录，请在新目录接续任务')
    }
    const prepared = resolveOpenAssignment(db, before, input.assignmentId)
    if (!prepared && ok) {
      // started 必须先有派工：客户端顺序是 enqueue → claim → launch-report。
      // 不在这里自动 claim，否则会掩盖漏掉的 claim 步骤，出现第二条启动路径。
      throw new HubError('NO_ACTIVE_ASSIGNMENT', 409, '任务没有未结束的派工，无法记录启动回执', {
        taskId: before.task_id,
        state: before.state
      })
    }
    if (!prepared && !ok) {
      // degraded 且未 claim：仍然把「启动失败」落在卡上，让用户看到原因。
      return tx(db, () => {
        const row = getTaskRow(db, input.taskId)
        const now = input.now ?? Date.now()
        const metaPatch = { launchError: String(input.error || 'launch-failed').slice(0, 500) }
        if (input.launchedAt !== undefined) {
          const value = Number(input.launchedAt)
          if (!Number.isSafeInteger(value) || value < 0) {
            throw new HubError('VALIDATION', 400, 'launchedAt 必须是非负整数')
          }
          metaPatch.launchedAt = value
        }
        db.prepare('UPDATE tasks SET card_meta = ? WHERE task_id = ?').run(
          JSON.stringify({ ...readCardMeta(row), ...metaPatch }),
          row.task_id
        )
        recordEvent(db, {
          taskId: row.task_id,
          kind: 'launch_report',
          actor: 'launcher',
          revisionBefore: row.revision,
          revisionAfter: row.revision,
          payload: { status, ok: false, assignmentId: null, error: metaPatch.launchError },
          at: now
        })
        bumpEpoch(db)
        return { status, task: projectTask(getTaskRow(db, row.task_id)), assignment: null, epoch: currentEpoch(db) }
      })
    }
    return tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      const existing = prepared
      const now = input.now ?? Date.now()
      const actor = input.actor ? String(input.actor) : 'launcher'

      let assignment
      if (!ok) {
        assignment = recordDeliveryFailure(db, {
          assignmentId: existing.id,
          error: input.error || 'launch-failed',
          now
        })
      } else {
        const sessionId = input.sessionId ? text(input.sessionId, 'sessionId', 200) : null
        assignment = sessionId
          ? bindAssignmentSession(db, { assignmentId: existing.id, sessionId, owner: actor, now })
          : existing
        assignment = clearDeliveryFailure(db, { assignmentId: assignment.id, now })
      }

      // 旧板把「启动时间 / 启动失败原因」挂在这张卡上；它们只影响展示，写进 card_meta。
      const metaPatch = {}
      if (input.launchedAt !== undefined) {
        const value = Number(input.launchedAt)
        if (!Number.isSafeInteger(value) || value < 0) {
          throw new HubError('VALIDATION', 400, 'launchedAt 必须是非负整数')
        }
        metaPatch.launchedAt = value
      }
      metaPatch.launchError = ok ? '' : String(input.error || 'launch-failed').slice(0, 500)
      db.prepare('UPDATE tasks SET card_meta = ? WHERE task_id = ?').run(
        JSON.stringify({ ...readCardMeta(row), ...metaPatch }),
        row.task_id
      )

      recordEvent(db, {
        taskId: row.task_id,
        kind: 'launch_report',
        actor,
        revisionBefore: row.revision,
        revisionAfter: row.revision,
        payload: {
          assignmentId: assignment.id,
          assignmentSeq: assignment.seq,
          status,
          ok,
          sessionId: assignment.sessionId,
          error: ok ? null : assignment.delivery?.error ?? null
        },
        at: now
      })
      bumpEpoch(db)
      return {
        status,
        task: projectTask(getTaskRow(db, row.task_id)),
        assignment,
        epoch: currentEpoch(db)
      }
    })
  })
}

/** 主动释放：running → queued；必须带 fence，防止旧执行释放新租约。 */
export function releaseTask(db, input) {
  const options = commandOptions('releaseTask', input, { taskId: input.taskId })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      if (row.state !== 'running') {
        throw new HubError('INVALID_TRANSITION', 409, '只有 running 任务可以释放', {
          taskId: row.task_id,
          state: row.state
        })
      }
      if (Number(input.fence) !== row.fence || String(input.actor || '') !== row.lease_owner) {
        throw new HubError('LEASE_LOST', 409, '租约已失效（fence 或 owner 不匹配）', {
          taskId: row.task_id,
          state: row.state,
          currentFence: row.fence
        })
      }
      const now = input.now ?? Date.now()
      const revision = row.revision + 1
      db.prepare(
        "UPDATE tasks SET state = 'queued', lease_owner = NULL, lease_expires_at = NULL, revision = ?, updated_at = ? WHERE task_id = ? AND revision = ? AND fence = ?"
      ).run(revision, now, row.task_id, row.revision, row.fence)
      db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ? AND fence = ?').run(
        row.project_id,
        row.task_id,
        row.fence
      )
      const active = activeAssignment(db, row.task_id)
      if (active) endAssignment(db, { assignmentId: active.id, reason: 'released', now })
      recordEvent(db, {
        taskId: row.task_id,
        kind: 'release',
        actor: String(input.actor),
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: { reason: input.reason ? String(input.reason) : null },
        at: now
      })
      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
    })
  )
}

/** Release execution resources after positive host quiescence evidence.
 * This is progress, never ready/pass. A stale observation cannot end a new round. */
export function settleObservedExecution(db, input) {
  return tx(db, () => {
    const row = getTaskRow(db, input.taskId)
    const assignment = activeAssignment(db, row.task_id)
    if (row.state !== 'running' || row.fence !== input.fence || row.lease_owner !== input.actor ||
        !assignment || assignment.id !== input.assignmentId || assignment.sessionId !== input.sessionId ||
        row.requirement_version !== input.requirementVersion) {
      throw new HubError('LEASE_LOST', 409, '观察期间执行轮次或要求已变化，不能释放')
    }
    const now = input.now ?? Date.now()
    // 宿主确认本轮已停：统一回 queued（不再有 idle 中间态），由人决定是否继续。
    const nextState = 'queued'
    appendReport(db, { assignmentId: assignment.id, taskId: row.task_id, report: 'progress',
      summary: '宿主确认本轮执行已停止，已释放项目锁；任务回到待派工',
      evidence: [{ kind: 'host-quiescence', cursor: input.cursor, reason: input.reason }], now })
    db.prepare(`UPDATE tasks SET state=?,lease_owner=NULL,lease_expires_at=NULL,revision=revision+1,updated_at=?
      WHERE task_id=? AND fence=?`).run(nextState, now, row.task_id, row.fence)
    db.prepare('DELETE FROM project_locks WHERE task_id=? AND fence=?').run(row.task_id, row.fence)
    endAssignment(db, { assignmentId: assignment.id, reason: 'host-quiescent', now })
    recordEvent(db, { taskId: row.task_id, kind: 'execution-settled', actor: 'host-observer',
      revisionBefore: row.revision, revisionAfter: row.revision + 1,
      payload: { assignmentId: assignment.id, fence: row.fence, cursor: input.cursor,
        reason: input.reason, nextState, autoVerified: false }, at: now })
    bumpEpoch(db)
    return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
  })
}

export function storeExecutionObservation(db, input) {
  return tx(db, () => {
    const row = getTaskRow(db, input.taskId)
    const assignment = activeAssignment(db, row.task_id)
    if (row.state !== 'running' || row.fence !== input.fence || assignment?.id !== input.assignmentId ||
        assignment.sessionId !== input.sessionId || row.requirement_version !== input.requirementVersion) return false
    const old = db.prepare('SELECT * FROM execution_observations WHERE assignment_id=?').get(assignment.id)
    db.prepare(`INSERT INTO execution_observations(assignment_id,task_id,fence,session_id,status,reason,cursor,idle_since,observed_at)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(assignment_id) DO UPDATE SET status=excluded.status,reason=excluded.reason,
      cursor=excluded.cursor,idle_since=excluded.idle_since,observed_at=excluded.observed_at`)
      .run(assignment.id,row.task_id,row.fence,input.sessionId,input.status,input.reason,input.cursor ?? null,input.idleSince ?? null,input.now)
    if (!old || old.status !== input.status || old.reason !== input.reason) {
      recordEvent(db, { taskId: row.task_id, kind: 'execution-observed', actor: 'host-observer',
        revisionBefore: row.revision, revisionAfter: row.revision,
        payload: { assignmentId: assignment.id, status: input.status, reason: input.reason }, at: input.now })
      bumpEpoch(db)
    }
    return true
  })
}

/**
 * 终止：停掉这一轮执行，卡片回到 queued 并打上「已停止」标记。
 *
 * 旧实现把卡送进 cancelled 终态，结果「终止」成了唯一的收尾手段，
 * 27 张卡被丢进那个状态再也拿不回来。现在终止只是暂停：
 * 状态回到 queued（随时可继续、可追问），事实由 end_reason='stopped' 记录。
 */
export function cancelTask(db, input) {
  const options = commandOptions('cancelTask', input, { taskId: input.taskId })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      if (TERMINAL.has(row.state)) {
        throw new HubError('TASK_CLOSED', 409, '任务已归档', { taskId: row.task_id, state: row.state })
      }
      const now = input.now ?? Date.now()
      const revision = row.revision + 1
      db.prepare(
        `UPDATE tasks
            SET state = 'queued', end_reason = 'stopped', lease_owner = NULL, lease_expires_at = NULL,
                revision = ?, updated_at = ?
          WHERE task_id = ? AND revision = ?`
      ).run(revision, now, row.task_id, row.revision)
      db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ?').run(row.project_id, row.task_id)
      const active = activeAssignment(db, row.task_id)
      if (active) endAssignment(db, { assignmentId: active.id, reason: 'stopped', now })
      recordEvent(db, {
        taskId: row.task_id,
        kind: 'cancel',
        actor: input.actor ? String(input.actor) : 'user',
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: { reason: input.reason ? String(input.reason) : null, previousState: row.state },
        at: now
      })

      // 串联后代随父卡一起停下；并联分支是独立需求，不动。
      for (const childId of serialDescendantIds(db, row.task_id)) {
        const child = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(childId)
        if (!child || TERMINAL.has(child.state)) continue
        const childRevision = child.revision + 1
        db.prepare(
          `UPDATE tasks SET state = 'queued', end_reason = 'stopped', lease_owner = NULL,
                  lease_expires_at = NULL, revision = ?, updated_at = ? WHERE task_id = ? AND revision = ?`
        ).run(childRevision, now, child.task_id, child.revision)
        db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ?').run(child.project_id, child.task_id)
        const childActive = activeAssignment(db, child.task_id)
        if (childActive) endAssignment(db, { assignmentId: childActive.id, reason: 'stopped', now })
        recordEvent(db, {
          taskId: child.task_id,
          kind: 'cancel',
          actor: input.actor ? String(input.actor) : 'user',
          revisionBefore: child.revision,
          revisionAfter: childRevision,
          payload: { reason: 'cascade-from-parent', previousState: child.state, parentTaskId: row.task_id },
          at: now
        })
      }

      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
    })
  )
}

/**
 * 硬删除一张「还没跑过」的卡（定时卡 / 待办卡）。
 *
 * 为什么这类卡要真删而不是标记：用户点了删除，那张卡就不该再存在于任何地方——
 * 它没跑过，没有执行历史值得留，留在库里只会变成一堆看不见的垃圾行，
 * 还会在审计、统计、`includeDeleted` 里冒出来。已执行卡不同：那条记录背后有
 * 会话、有报告、有需求历史，删掉是「收起这次执行」，所以走软删除。
 *
 * 外键顺序（`PRAGMA foreign_keys = ON`，删错顺序会直接报错）：
 *   tasks 上有两处**循环引用**必须先断开——
 *     tasks.waiting_question_id → task_questions
 *     tasks.decision_id         → decisions
 *   否则删 task_questions / decisions 时会因为 tasks 还指着它而失败。
 *   其余按「孙子 → 子 → 父」顺序清。
 *
 * task_events 故意不删：它没有外键，是追加式审计流。留着它，增量看板才能
 * 通过那条 delete 事件里的 cardId 告诉客户端「这张卡没了」（见 board.js）。
 */
function hardDeleteTask(db, row, { actor, reason, now, cardId }) {
  const taskId = row.task_id

  /* 先留审计：这条事件在 tasks 行消失之后是唯一能说明「它去哪了」的记录。 */
  recordEvent(db, {
    taskId,
    kind: 'delete',
    actor,
    revisionBefore: row.revision,
    revisionAfter: row.revision + 1,
    payload: { reason: reason || null, previousState: row.state, cardId, hardDeleted: true },
    at: now
  })

  /* 断开 tasks 指向别人的两个循环外键 */
  db.prepare('UPDATE tasks SET waiting_question_id = NULL, decision_id = NULL WHERE task_id = ?').run(taskId)

  /* 孙子层：挂在 assignments 上的 */
  db.prepare('DELETE FROM assignment_reports WHERE task_id = ? OR assignment_id IN (SELECT assignment_id FROM assignments WHERE task_id = ?)').run(taskId, taskId)
  db.prepare('DELETE FROM execution_observations WHERE task_id = ? OR assignment_id IN (SELECT assignment_id FROM assignments WHERE task_id = ?)').run(taskId, taskId)
  db.prepare('DELETE FROM task_questions WHERE task_id = ?').run(taskId)

  /* 子层 */
  db.prepare('DELETE FROM task_input_deliveries WHERE task_id = ?').run(taskId)
  db.prepare('DELETE FROM assignments WHERE task_id = ?').run(taskId)
  db.prepare('DELETE FROM requirements WHERE task_id = ?').run(taskId)
  /* 经验提案挂在 job 上，job 挂在 task 上 */
  db.prepare('DELETE FROM experience_proposals WHERE job_id IN (SELECT job_id FROM experience_jobs WHERE task_id = ?)').run(taskId)
  db.prepare('DELETE FROM experience_jobs WHERE task_id = ?').run(taskId)
  db.prepare('DELETE FROM decisions WHERE task_id = ?').run(taskId)

  /* 只是「指向」这张卡的地方：置空，不要连坐删掉别人的东西 */
  db.prepare('UPDATE threads SET active_task_id = NULL WHERE active_task_id = ?').run(taskId)
  db.prepare('UPDATE thread_batches SET task_id = NULL WHERE task_id = ?').run(taskId)
  /* 子卡不跟着删：它是独立的任务，只是失去了父卡 */
  db.prepare("UPDATE tasks SET parent_task_id = NULL, relation = 'root' WHERE parent_task_id = ?").run(taskId)
  db.prepare('DELETE FROM project_locks WHERE task_id = ?').run(taskId)
  db.prepare("DELETE FROM skill_bindings WHERE scope = 'task' AND scope_key = ?").run(taskId)

  db.prepare('DELETE FROM tasks WHERE task_id = ?').run(taskId)
}

/**
 * 删除一张卡。
 *
 * 两种删除，按「跑没跑过」分：
 *   - **没跑过**（定时卡、待办卡，launchedAt=0）：真删，库里不留痕。
 *     这类卡没有执行历史，留着只是垃圾行。用户点删除就是想它消失。
 *   - **跑过**（已执行卡）：软删除（deleted_at），只收起「那一次执行」。
 *     它背后有会话、报告、需求历史，真删会把事实一起抹掉；而且产品要求
 *     「删掉之后重新跑一次要回到已执行列表」——那需要记录还在。
 *
 * 已执行卡的软删除**不停止正在跑的那一轮**：删除是「列表里别显示」，
 * 不是「终止执行」。要停执行走 /cancel。
 *
 * 已执行卡也**不清 schedule_at**：恢复后还要按原计划时刻跑。
 */
export function deleteTask(db, input) {
  const options = commandOptions('deleteTask', input, { taskId: input.taskId })
  return idempotent(db, options, () =>
    tx(db, () => {
      let row = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(input.taskId)
      if (!row && input.taskId) {
        row = db.prepare('SELECT * FROM tasks WHERE legacy_card_id = ?').get(String(input.taskId))
      }
      if (!row) throw new HubError('NOT_FOUND', 404, '任务不存在', { taskId: input.taskId })
      const now = input.now ?? Date.now()
      const actor = input.actor ? String(input.actor) : 'user'
      const reason = input.reason ? String(input.reason) : null
      const cardId = String(row.legacy_card_id || row.task_id).slice(0, 64)

      /* 「没跑过」的判定只看 launchedAt：定时卡和待办卡都是 0，
       * 追问卡虽然已绑会话但还没投递出去，也是 0——都算没跑过。 */
      const launchedAt = Number(readCardMeta(row).launchedAt) || 0
      if (!(launchedAt > 0)) {
        hardDeleteTask(db, row, { actor, reason, now, cardId })
        bumpEpoch(db)
        return {
          task: null,
          deleted: true,
          hardDeleted: true,
          cardId,
          epoch: currentEpoch(db)
        }
      }

      const revision = row.revision + 1
      db.prepare('UPDATE tasks SET deleted_at = ?, revision = ?, updated_at = ? WHERE task_id = ? AND revision = ?')
        .run(now, revision, now, row.task_id, row.revision)
      recordEvent(db, {
        taskId: row.task_id,
        kind: 'delete',
        actor,
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: { reason, previousState: row.state, cardId },
        at: now
      })
      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
    })
  )
}

/**
 * 恢复一张被删除的卡（撤销软删除）。
 *
 * 只清 deleted_at，不动 state / schedule_at——删除时没动过它们，恢复也不该替人
 * 重新定时或重新排队。要接着跑就点启动或重设时间。
 */
export function restoreTask(db, input) {
  const options = commandOptions('restoreTask', input, { taskId: input.taskId })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      const now = input.now ?? Date.now()
      const revision = row.revision + 1
      db.prepare('UPDATE tasks SET deleted_at = 0, revision = ?, updated_at = ? WHERE task_id = ? AND revision = ?')
        .run(revision, now, row.task_id, row.revision)
      recordEvent(db, {
        taskId: row.task_id,
        kind: 'restore',
        actor: input.actor ? String(input.actor) : 'user',
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: { previousDeletedAt: Number(row.deleted_at) || 0 },
        at: now
      })
      bumpEpoch(db)
      return { task: projectTask(getTaskRow(db, row.task_id)), epoch: currentEpoch(db) }
    })
  )
}

// ---------------------------------------------------------------- 补充需求 / 归口纠正 / 树状态

/**
 * 发起结构化提问：任务 → waiting/answer，并写入一个问题（含候选项）。
 * 取代 v1 的自由文本 needs_input_reason：
 *   - 问题必须带 1–10 个候选项，默认允许「其它」自定义答案；
 *   - 同一任务只保留一个开放问题，重复提问会撤回旧问题；
 *   - 选定答案后由 answerQuestion() 追加一版需求并恢复任务。
 */
export function requestInfo(db, input) {
  const options = commandOptions('requestInfo', input, { taskId: input.taskId, question: input.question })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      if (TERMINAL.has(row.state)) {
        throw new HubError('TASK_CLOSED', 409, '任务已结束，不能请求补充需求', {
          taskId: row.task_id,
          state: row.state
        })
      }
      const question = text(input.question, 'question', MAX_NOTE)
      const choices = normalizeQuestionOptions(input.options)
      const allowCustom = input.allowCustom !== false
      const reason = optionalText(input.reason, 'reason', MAX_NOTE)
      const now = input.now ?? Date.now()
      const revision = row.revision + 1
      const questionId = randomUUID()

      db.prepare(
        "UPDATE task_questions SET status = 'withdrawn', answered_at = ? WHERE task_id = ? AND status = 'open'"
      ).run(now, row.task_id)
      db.prepare(
        `INSERT INTO task_questions(question_id, task_id, assignment_id, question, options, allow_custom, status, asked_by, created_at)
         VALUES(?, ?, NULL, ?, ?, ?, 'open', ?, ?)`
      ).run(
        questionId,
        row.task_id,
        question,
        JSON.stringify(choices),
        allowCustom ? 1 : 0,
        input.actor ? String(input.actor) : 'system',
        now
      )
      // 提问不再占状态位：卡留在 queued（本轮派工已结束），问题挂在 waiting_question_id 上，
      // 回答后由 answerQuestion 追加需求并重新排队。
      // 注意：库里有 CHECK((state='waiting') = (waiting_kind IS NOT NULL))，
      // 状态不再是 waiting 时 waiting_kind 必须为 NULL。
      db.prepare(
        `UPDATE tasks
            SET state = 'queued', waiting_kind = NULL, waiting_reason = ?, waiting_since = ?,
                waiting_question_id = ?, lease_owner = NULL, lease_expires_at = NULL,
                revision = ?, updated_at = ?
          WHERE task_id = ? AND revision = ?`
      ).run(reason || question.slice(0, 500), now, questionId, revision, now, row.task_id, row.revision)
      db.prepare('DELETE FROM project_locks WHERE project_id = ? AND task_id = ?').run(row.project_id, row.task_id)
      const active = activeAssignment(db, row.task_id)
      if (active) endAssignment(db, { assignmentId: active.id, reason: 'waiting-answer', now })
      recordEvent(db, {
        taskId: row.task_id,
        kind: 'request_info',
        actor: input.actor ? String(input.actor) : 'system',
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: {
          questionId,
          question,
          options: choices,
          allowCustom,
          reason,
          previousState: row.state,
          releasedFence: row.fence
        },
        at: now
      })
      bumpEpoch(db)
      return {
        task: projectTask(getTaskRow(db, row.task_id)),
        question: getQuestion(db, questionId),
        epoch: currentEpoch(db)
      }
    })
  )
}

/**
 * 回答结构化问题：选定候选项（或自定义文本）后追加一版需求，任务恢复为 queued。
 * 与 appendRequirement 的区别：答案必须先匹配一个开放问题，避免答非所问。
 */
export function answerQuestion(db, input) {
  const options = commandOptions('answerQuestion', input, {
    questionId: input.questionId,
    optionId: input.optionId,
    answerText: input.answerText ?? input.text
  })
  return idempotent(db, options, () =>
    tx(db, () => {
      const questionRow = db.prepare('SELECT * FROM task_questions WHERE question_id = ?').get(input.questionId)
      if (!questionRow) {
        throw new HubError('NOT_FOUND', 404, '问题不存在', { questionId: input.questionId })
      }
      const row = getTaskRow(db, questionRow.task_id)
      if (questionRow.status === 'answered') {
        return {
          task: projectTask(row),
          question: projectQuestion(questionRow),
          duplicate: true,
          epoch: currentEpoch(db)
        }
      }
      if (questionRow.status !== 'open') {
        throw new HubError('QUESTION_CLOSED', 409, '问题已关闭', {
          questionId: questionRow.question_id,
          status: questionRow.status
        })
      }
      if (row.waiting_question_id !== questionRow.question_id) {
        throw new HubError('INVALID_TRANSITION', 409, '任务没有在等这个问题', {
          taskId: row.task_id,
          state: row.state,
          waitingQuestionId: row.waiting_question_id
        })
      }

      const choices = JSON.parse(questionRow.options || '[]')
      const optionId = input.optionId ? String(input.optionId) : null
      let answerText = optionalText(input.answerText ?? input.text, 'answerText', MAX_NOTE).trim()
      let label
      if (optionId) {
        const choice = choices.find((item) => item.id === optionId)
        if (!choice) {
          throw new HubError('UNKNOWN_OPTION', 400, '候选项不存在', {
            questionId: questionRow.question_id,
            optionId
          })
        }
        label = choice.label
        if (!answerText) answerText = label
      } else {
        if (!questionRow.allow_custom) {
          throw new HubError('CUSTOM_NOT_ALLOWED', 400, '这个问题不允许自定义答案')
        }
        if (!answerText) throw new HubError('ANSWER_REQUIRED', 400, '必须选择候选项或填写自定义答案')
        label = answerText
      }

      const now = input.now ?? Date.now()
      const version = row.requirement_version + 1
      const revision = row.revision + 1
      const nextState = 'queued'

      db.prepare(
        `UPDATE task_questions
            SET status = 'answered', answer_option_id = ?, answer_text = ?, answered_by = ?, answered_at = ?
          WHERE question_id = ? AND status = 'open'`
      ).run(optionId, answerText, input.actor ? String(input.actor) : 'user', now, questionRow.question_id)
      db.prepare(
        'INSERT INTO requirements(task_id, version, kind, text, source_ref, event_id, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)'
      ).run(
        row.task_id,
        version,
        'followup',
        `回答「${questionRow.question}」：${label}`,
        `question:${questionRow.question_id}`,
        randomUUID(),
        now
      )
      const updated = db
        .prepare(
          `UPDATE tasks
              SET requirement_version = ?, state = ?,
                  waiting_kind = NULL, waiting_reason = NULL, waiting_since = NULL, waiting_question_id = NULL,
                  revision = ?, updated_at = ?
            WHERE task_id = ? AND revision = ?`
        )
        .run(version, nextState, revision, now, row.task_id, row.revision)
      if (updated.changes !== 1) {
        throw new HubError('REVISION_CONFLICT', 409, '任务已被其它操作修改', { taskId: row.task_id })
      }
      recordEvent(db, {
        taskId: row.task_id,
        kind: 'answer',
        actor: input.actor ? String(input.actor) : 'user',
        requirementVersion: version,
        revisionBefore: row.revision,
        revisionAfter: revision,
        payload: {
          questionId: questionRow.question_id,
          optionId,
          label,
          previousState: row.state,
          nextState
        },
        at: now
      })
      bumpEpoch(db)
      return {
        task: projectTask(getTaskRow(db, row.task_id)),
        question: getQuestion(db, questionRow.question_id),
        requirementVersion: version,
        epoch: currentEpoch(db)
      }
    })
  )
}

/**
 * 归口纠正：把任务及其整棵子树移到另一个项目。
 * 运行中的任务必须先取消，避免项目锁与执行会话错位。
 */
export function moveTask(db, input) {
  const options = commandOptions('moveTask', input, { taskId: input.taskId, targetProjectId: input.targetProjectId })
  return idempotent(db, options, () =>
    tx(db, () => {
      const row = getTaskRow(db, input.taskId)
      const target = db.prepare("SELECT * FROM projects WHERE project_id = ? AND state <> 'retired'").get(input.targetProjectId)
      if (!target) throw new HubError('NOT_FOUND', 404, '目标项目不存在', { projectId: input.targetProjectId })
      if (target.project_id === row.project_id) {
        return { task: projectTask(row), moved: 0, unchanged: true, epoch: currentEpoch(db) }
      }

      const ids = subtreeTaskIds(db, row.task_id)
      const placeholders = ids.map(() => '?').join(',')
      const nodes = db.prepare(`SELECT * FROM tasks WHERE task_id IN (${placeholders})`).all(...ids)
      const running = nodes.filter((node) => node.state === 'running')
      if (running.length > 0) {
        throw new HubError('TASK_RUNNING', 409, '子树中存在运行中任务，先取消或结束后再移动', {
          taskIds: running.map((node) => node.task_id)
        })
      }

      const now = input.now ?? Date.now()
      for (const node of nodes) {
        const revision = node.revision + 1
        db.prepare(
          'UPDATE tasks SET project_id = ?, workspace_id = ?, revision = ?, updated_at = ? WHERE task_id = ? AND revision = ?'
        ).run(target.project_id, target.workspace_id, revision, now, node.task_id, node.revision)
        recordEvent(db, {
          taskId: node.task_id,
          kind: 'move',
          actor: input.actor ? String(input.actor) : 'user',
          revisionBefore: node.revision,
          revisionAfter: revision,
          payload: {
            fromProjectId: node.project_id,
            toProjectId: target.project_id,
            rootTaskId: row.task_id,
            reason: input.reason ? String(input.reason) : null
          },
          at: now
        })
      }
      bumpEpoch(db)
      return {
        moved: nodes.length,
        task: projectTask(getTaskRow(db, row.task_id)),
        epoch: currentEpoch(db)
      }
    })
  )
}

/**
 * 树状态：判断一棵串/并联树是否真正完成。
 *
 * 完成条件：
 *   - 根卡自身 done；
 *   - 树中所有节点都 done / cancelled / dropped；
 *   - 没有 blocked（串联等待）、waiting（等人）、failed 或 idle 的节点。
 * 并联子卡不阻塞父卡 done，但会阻塞「整棵树完成」。
 */
export function treeStatus(db, taskId) {
  const root = getTaskRow(db, taskId)
  const ids = subtreeTaskIds(db, root.task_id)
  const placeholders = ids.map(() => '?').join(',')
  const rows = db.prepare(`SELECT * FROM tasks WHERE task_id IN (${placeholders}) ORDER BY created_at, task_id`).all(...ids)
  const nodes = rows.map((row) => ({ ...projectTask(row), blockedBy: null }))
  const counts = {
    total: nodes.length,
    done: nodes.filter((node) => node.state === 'done').length,
    open: nodes.filter((node) => !TERMINAL.has(node.state)).length,
    blocked: 0,
    waiting: 0,
    waitingAnswer: 0,
    waitingBlocked: 0,
    idle: 0,
    failed: 0,
    unavailable: 0,
    dropped: 0,
    cancelled: 0
  }
  return {
    root: projectTask(root),
    nodes,
    // 四态模型下「整棵树完成」= 根卡已归档且所有节点都已归档。
    complete: root.state === 'done' && nodes.every((node) => TERMINAL.has(node.state)),
    waitingFor: [],
    counts
  }
}

// ---------------------------------------------------------------- 查询

/** 问题行 → 对外结构；options 反序列化，避免调用方自己 parse。 */
export function projectQuestion(row) {
  if (!row) return null
  return {
    id: row.question_id,
    taskId: row.task_id,
    assignmentId: row.assignment_id,
    question: row.question,
    options: JSON.parse(row.options || '[]'),
    allowCustom: Boolean(row.allow_custom),
    status: row.status,
    answerOptionId: row.answer_option_id,
    answerText: row.answer_text,
    askedBy: row.asked_by,
    answeredBy: row.answered_by,
    createdAt: row.created_at,
    answeredAt: row.answered_at
  }
}

export function getQuestion(db, questionId) {
  return projectQuestion(db.prepare('SELECT * FROM task_questions WHERE question_id = ?').get(String(questionId)))
}

/** 任务当前开放的问题；没有则 null。看板「需要我」用它渲染候选项。 */
export function getOpenQuestion(db, taskId) {
  return projectQuestion(
    db
      .prepare("SELECT * FROM task_questions WHERE task_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 1")
      .get(String(taskId))
  )
}

/** 单任务读取。 */
export function getTask(db, taskId) {
  return projectTask(getTaskRow(db, String(taskId)))
}

/**
 * 任务列表（看板投影与调试用）。按创建时间升序，最多 500 条。
 *
 * 默认排除已删除的卡（deleted_at > 0）；includeDeleted 只给回收站/审计用。
 */
export function listTasks(db, filter = {}) {
  const clauses = []
  const params = []
  if (filter.projectId) {
    clauses.push('project_id = ?')
    params.push(String(filter.projectId))
  }
  if (filter.state) {
    const states = Array.isArray(filter.state) ? filter.state : [filter.state]
    clauses.push(`state IN (${states.map(() => '?').join(',')})`)
    params.push(...states.map(String))
  }
  if (filter.workspaceId) {
    clauses.push('workspace_id = ?')
    params.push(String(filter.workspaceId))
  }
  if (!filter.includeDeleted) clauses.push('COALESCE(deleted_at, 0) = 0')
  const limit = Number.isSafeInteger(filter.limit) ? Math.min(Math.max(filter.limit, 1), 500) : 200
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = db
    .prepare(`SELECT * FROM tasks ${where} ORDER BY created_at ASC, task_id ASC LIMIT ?`)
    .all(...params, limit)
  return { tasks: rows.map(projectTask), epoch: currentEpoch(db) }
}

/** 需求版本历史（供卡片详情与迁移核对）。 */
export function listRequirements(db, taskId) {
  return db
    .prepare('SELECT version, kind, text, source_ref, event_id, error, created_at FROM requirements WHERE task_id = ? ORDER BY version')
    .all(String(taskId))
    .map((row) => ({
      version: row.version,
      kind: row.kind,
      text: row.text,
      sourceRef: row.source_ref,
      eventId: row.event_id,
      error: row.error || '',
      at: row.created_at
    }))
}

/**
 * 标记某条需求「发送失败」（旧板 history[].error）。
 *
 * 只改展示标记，不改任务状态：失败的是这一条消息的投递，不是需求本身。
 * requirementId 接受投影 id（req-<taskId>-<version>）或裸 version。
 */
export function markRequirementError(db, input) {
  const row = getTaskRow(db, input.taskId)
  const raw = String(input.requirementId ?? '')
  const match = /(\d+)$/.exec(raw)
  const version = match ? Number(match[1]) : NaN
  if (!Number.isSafeInteger(version)) {
    throw new HubError('VALIDATION', 400, 'requirementId 必须包含版本号', { requirementId: raw })
  }
  const requirement = db
    .prepare('SELECT * FROM requirements WHERE task_id = ? AND version = ?')
    .get(row.task_id, version)
  if (!requirement) throw new HubError('NOT_FOUND', 404, '需求版本不存在', { taskId: row.task_id, version })

  const message = String(input.message ?? '').slice(0, 500)
  return tx(db, () => {
    db.prepare('UPDATE requirements SET error = ? WHERE task_id = ? AND version = ?').run(message, row.task_id, version)
    recordEvent(db, {
      taskId: row.task_id,
      kind: 'requirement_error',
      actor: input.actor ? String(input.actor) : 'board',
      requirementVersion: version,
      revisionBefore: row.revision,
      revisionAfter: row.revision,
      payload: { version, message },
      at: input.now ?? Date.now()
    })
    bumpEpoch(db)
    return {
      requirement: { version, error: message },
      task: projectTask(getTaskRow(db, row.task_id)),
      epoch: currentEpoch(db)
    }
  })
}

/** 任务事件流（审计 / 恢复）。 */
export function listEvents(db, taskId, limit = 200) {
  const capped = Math.min(Math.max(Number(limit) || 200, 1), 1000)
  return db
    .prepare('SELECT * FROM task_events WHERE task_id = ? ORDER BY seq ASC LIMIT ?')
    .all(String(taskId), capped)
    .map((row) => ({
      seq: row.seq,
      eventId: row.event_id,
      kind: row.kind,
      actor: row.actor,
      requirementVersion: row.requirement_version,
      revisionBefore: row.revision_before,
      revisionAfter: row.revision_after,
      payload: JSON.parse(row.payload),
      at: row.at
    }))
}

export { writeMeta }
