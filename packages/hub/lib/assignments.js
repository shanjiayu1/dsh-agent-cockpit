/**
 * 派工（Assignment）：一次 claim 对应一轮执行，持有自己的 session 与状态。
 *
 * 官方 Ticket 1:N Assignment；我们照搬实体，但补两处本地约束：
 *   - 每轮带 fence 快照，迟到报告必须 assignmentId + fence 双匹配；
 *   - 宿主重启恢复用 recovered_from 串起来，不覆盖旧轮。
 *
 * 本模块只做数据操作，不开事务；调用方（ledger）负责包在 tx 里。
 */
import { randomUUID } from 'node:crypto'
import { HubError } from './errors.js'
import { normalizeReasonCode } from './reasons.js'
import { normalizeReport, projectReport } from './reports.js'

export const ASSIGNMENT_STATES = ['pending', 'running', 'ended']

export function projectAssignment(row) {
  if (!row) return null
  return {
    id: row.assignment_id,
    taskId: row.task_id,
    seq: row.seq,
    state: row.state,
    sessionId: row.session_id,
    owner: row.owner,
    fence: row.fence,
    requirementVersion: row.requirement_version,
    acknowledgedRequirementVersion: row.acknowledged_requirement_version,
    inputAcceptedAt: row.input_accepted_at ?? null,
    report: row.report_state
      ? { state: row.report_state, summary: row.report_summary, at: row.report_at }
      : null,
    delivery: row.delivery_error ? { error: row.delivery_error, at: row.delivery_at } : null,
    idleAt: row.idle_at,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    endedReason: row.ended_reason,
    recoveredFrom: row.recovered_from,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function getAssignment(db, assignmentId) {
  return projectAssignment(
    db.prepare('SELECT * FROM assignments WHERE assignment_id = ?').get(String(assignmentId))
  )
}

/** 任务的全部派工，按轮次升序。 */
export function listAssignments(db, taskId) {
  return db
    .prepare('SELECT * FROM assignments WHERE task_id = ? ORDER BY seq')
    .all(String(taskId))
    .map(projectAssignment)
}

/** 最新一轮（无论是否结束）；看板 sessionId 取它。 */
export function latestAssignment(db, taskId) {
  return projectAssignment(
    db.prepare('SELECT * FROM assignments WHERE task_id = ? ORDER BY seq DESC LIMIT 1').get(String(taskId))
  )
}

/** 未结束的一轮（pending/running）。 */
export function activeAssignment(db, taskId) {
  return projectAssignment(
    db
      .prepare(
        "SELECT * FROM assignments WHERE task_id = ? AND state IN ('pending', 'running') ORDER BY seq DESC LIMIT 1"
      )
      .get(String(taskId))
  )
}

/**
 * 开一轮派工。有 session 直接 running；没有则 pending，等 bind-session/launch-report。
 * 必须在事务内调用（seq 取 MAX+1）。
 */
export function openAssignment(db, input) {
  const now = input.now ?? Date.now()
  const taskId = String(input.taskId)
  const sessionId = input.sessionId ? String(input.sessionId) : null
  const state = input.state ?? (sessionId ? 'running' : 'pending')
  if (!ASSIGNMENT_STATES.includes(state)) {
    throw new HubError('VALIDATION', 400, `assignment state 非法：${state}`)
  }
  const seq = db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM assignments WHERE task_id = ?').get(taskId).next
  const assignmentId = randomUUID()
  db.prepare(
    `INSERT INTO assignments(assignment_id, task_id, seq, state, session_id, owner, fence,
                             started_at, recovered_from, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    assignmentId,
    taskId,
    seq,
    state,
    sessionId,
    input.owner ? String(input.owner) : null,
    Number(input.fence) || 0,
    state === 'running' ? now : null,
    input.recoveredFrom ? String(input.recoveredFrom) : null,
    now,
    now
  )
  const requirementVersion = db.prepare('SELECT requirement_version FROM tasks WHERE task_id = ?').get(taskId).requirement_version
  db.prepare('UPDATE assignments SET requirement_version = ?, acknowledged_requirement_version = ? WHERE assignment_id = ?')
    .run(requirementVersion, requirementVersion, assignmentId)
  return getAssignment(db, assignmentId)
}

/** 把 pending 轮绑定到会话（launch-report / bind-session 用）。 */
export function bindAssignmentSession(db, input) {
  const now = input.now ?? Date.now()
  const row = db.prepare('SELECT * FROM assignments WHERE assignment_id = ?').get(String(input.assignmentId))
  if (!row) throw new HubError('NOT_FOUND', 404, '派工不存在', { assignmentId: input.assignmentId })
  if (row.state === 'ended') {
    throw new HubError('ASSIGNMENT_ENDED', 409, '派工已结束，不能再绑定会话', {
      assignmentId: row.assignment_id
    })
  }
  db.prepare(
    `UPDATE assignments
        SET session_id = ?, owner = COALESCE(?, owner), state = 'running',
            started_at = COALESCE(started_at, ?), updated_at = ?
      WHERE assignment_id = ?`
  ).run(
    String(input.sessionId),
    input.owner ? String(input.owner) : null,
    now,
    now,
    row.assignment_id
  )
  db.prepare('UPDATE tasks SET assignment_session_id = ?, updated_at = ? WHERE task_id = ?').run(
    String(input.sessionId),
    now,
    row.task_id
  )
  return getAssignment(db, row.assignment_id)
}

/** 记录投递失败（阶段 person.delivery 的来源；不改任务状态）。 */
export function recordDeliveryFailure(db, input) {
  const now = input.now ?? Date.now()
  const error = String(input.error || 'delivery-failed').slice(0, 2000)
  db.prepare(
    `UPDATE assignments
        SET delivery_error = ?, delivery_at = ?, updated_at = ?
      WHERE assignment_id = ? AND state <> 'ended'`
  ).run(error, now, now, String(input.assignmentId))
  return getAssignment(db, input.assignmentId)
}

/** 投递成功，清掉失败标记。 */
export function clearDeliveryFailure(db, input) {
  const now = input.now ?? Date.now()
  db.prepare(
    "UPDATE assignments SET delivery_error = NULL, delivery_at = NULL, updated_at = ? WHERE assignment_id = ?"
  ).run(now, String(input.assignmentId))
  return getAssignment(db, input.assignmentId)
}

/**
 * 追加一份报告（append-only），并把最新报告冗余到 assignments 上。
 * 报告必须落在未结束的派工上；结束轮次的迟到报告由 ledger 先拒绝。
 */
export function appendReport(db, input) {
  const now = input.now ?? Date.now()
  const row = db.prepare('SELECT * FROM assignments WHERE assignment_id = ?').get(String(input.assignmentId))
  if (!row) throw new HubError('NOT_FOUND', 404, '派工不存在', { assignmentId: input.assignmentId })
  if (row.task_id !== String(input.taskId)) {
    throw new HubError('ASSIGNMENT_MISMATCH', 409, '派工不属于该任务', {
      assignmentId: row.assignment_id,
      taskId: input.taskId
    })
  }
  if (row.state === 'ended') {
    throw new HubError('ASSIGNMENT_ENDED', 409, '派工已结束，不能追加报告', {
      assignmentId: row.assignment_id
    })
  }

  const report = normalizeReport(input)
  const reportId = randomUUID()
  db.prepare(
    `INSERT INTO assignment_reports(report_id, assignment_id, task_id, state, summary,
                                    reason_code, reason_text, question, asked_by, answers, payload, at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    reportId,
    row.assignment_id,
    row.task_id,
    report.state,
    report.summary ?? '',
    input.reasonCode ? normalizeReasonCode(input.reasonCode) : null,
    report.reasonText,
    input.question ? String(input.question).slice(0, 4000) : null,
    input.askedBy ? String(input.askedBy) : null,
    input.answers ? JSON.stringify(input.answers).slice(0, 8000) : null,
    JSON.stringify({ artifacts: report.artifacts, evidence: report.evidence }).slice(0, 64000),
    now
  )
  db.prepare(
    `UPDATE assignments
        SET report_state = ?, report_summary = ?, report_at = ?,
            idle_at = ?, updated_at = ?
      WHERE assignment_id = ?`
  ).run(
    report.state,
    report.summary ?? '',
    now,
    report.state === 'progress' || report.state === 'waiting' ? now : row.idle_at,
    now,
    row.assignment_id
  )
  return projectReport(db.prepare('SELECT * FROM assignment_reports WHERE report_id = ?').get(reportId))
}

/** 结束一轮派工（幂等：已结束则原样返回）。 */
export function endAssignment(db, input) {
  const now = input.now ?? Date.now()
  db.prepare(
    `UPDATE assignments
        SET state = 'ended', ended_at = ?, ended_reason = ?, updated_at = ?
      WHERE assignment_id = ? AND state <> 'ended'`
  ).run(now, String(input.reason || 'ended').slice(0, 200), now, String(input.assignmentId))
  return getAssignment(db, input.assignmentId)
}

/**
 * 宿主重启恢复：running 但任务已不在 running 的派工，统一标 ended('host-restart')。
 * 任务若还需要继续，会由下一次 claim 开新轮（recovered_from 指向旧轮）。
 * @returns {number} 被收尾的派工数
 */
export function recoverStaleAssignments(db, now = Date.now()) {
  const stale = db
    .prepare(
      `SELECT a.assignment_id, a.task_id, t.state AS task_state
         FROM assignments a
         JOIN tasks t ON t.task_id = a.task_id
        WHERE a.state = 'running' AND t.state <> 'running'`
    )
    .all()
  for (const row of stale) {
    endAssignment(db, { assignmentId: row.assignment_id, reason: 'host-restart', now })
    db.prepare(
      "UPDATE tasks SET assignment_session_id = NULL, updated_at = ? WHERE task_id = ? AND state <> 'running'"
    ).run(now, row.task_id)
  }
  return stale.length
}
