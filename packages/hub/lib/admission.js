/**
 * 准入控制（Admission）：确定性 allowlist 决定「谁有权发起」，模型只决定「接不接单」。
 *
 * 对照官方：
 *   - 官方 AdmissionCell 按 source 维护 listed/unlisted × addressed 三格矩阵；
 *   - 我方多工作区身份，所以规则键是 (source, actor, scope, scope_ref, addressed)，
 *     同一 actor 可以在 A 项目 explicit、在 B 项目 inferred。
 *   - 官方 stronger() 保证 explicit 不被模型降级；这里只允许模型在 strength 上限内选择。
 *   - 官方 REQUEUES=2：评估超时最多重排 2 次，第 3 次记 unavailable。
 *
 * 本模块不建卡、不写任务；只产出 Decision，由入口适配器决定是否调 createTask。
 */
import { randomUUID } from 'node:crypto'
import { tx } from './db.js'
import { HubError } from './errors.js'
import { normalizeReasonCode } from './reasons.js'

export const DECISION_KINDS = ['accept', 'stop', 'ignore', 'unavailable', 'reopen']
export const ADMISSION_EFFECTS = ['explicit', 'inferred', 'ignore']
export const ADMISSION_MODES = ['off', 'observe', 'auto']
export const REQUEUES = 2

const SCOPE_SCORE = { project: 3, workspace: 2, global: 1 }
const STRENGTH_SCORE = { ignore: 0, inferred: 1, explicit: 2 }

/** explicit 不被 inferred 覆盖（照搬官方 stronger）。 */
export function stronger(a, b) {
  return (STRENGTH_SCORE[a] ?? -1) >= (STRENGTH_SCORE[b] ?? -1) ? a : b
}

export function projectDecision(row) {
  if (!row) return null
  return {
    id: row.decision_id,
    evalId: row.eval_id,
    source: row.source,
    sourceRef: row.source_ref,
    actor: row.actor,
    projectId: row.project_id,
    taskId: row.task_id,
    kind: row.kind,
    strength: row.strength,
    reasonCode: row.reason_code,
    reasonText: row.reason_text,
    admissionRuleId: row.admission_rule_id,
    audit: JSON.parse(row.audit || '{}'),
    dismissed: Boolean(row.dismissed),
    at: row.at
  }
}

/**
 * 命中 allowlist：优先级 priority DESC，其次作用域 project > workspace > global，
 * 最后 rule_id 稳定排序。没有命中返回 null（调用方按 ignore 处理）。
 */
export function matchAdmissionRule(db, input) {
  const source = String(input.source || 'direct')
  const actor = String(input.actor || 'user')
  const addressed = input.addressed ? 1 : 0
  const projectId = input.projectId ? String(input.projectId) : ''
  const workspaceId = input.workspaceId ? String(input.workspaceId) : ''
  const candidates = db
    .prepare(
      `SELECT * FROM admission_rules
        WHERE enabled = 1 AND source = ? AND (actor = ? OR actor = '*') AND addressed = ?
        ORDER BY priority DESC, rule_id`
    )
    .all(source, actor, addressed)
  const matched = candidates
    .filter((rule) => {
      if (rule.scope === 'global') return true
      if (rule.scope === 'project') return rule.scope_ref === projectId
      if (rule.scope === 'workspace') return rule.scope_ref === workspaceId
      return false
    })
    .map((rule) => ({ rule, score: SCOPE_SCORE[rule.scope] ?? 0 }))
    .sort((a, b) => b.rule.priority - a.rule.priority || b.score - a.score || a.rule.rule_id.localeCompare(b.rule.rule_id))
  return matched[0] ?? null
}

export function getEval(db, evalId) {
  const row = db.prepare('SELECT * FROM evals WHERE eval_id = ?').get(String(evalId))
  if (!row) return null
  return {
    id: row.eval_id,
    source: row.source,
    sourceRef: row.source_ref,
    actor: row.actor,
    strength: row.strength,
    admissionRuleId: row.admission_rule_id,
    projectId: row.project_id,
    status: row.status,
    payload: JSON.parse(row.payload || '{}'),
    deliveredAt: row.delivered_at,
    deadlineAt: row.deadline_at,
    pausedAt: row.paused_at,
    expiredCount: row.expired_count,
    decisionId: row.decision_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** 开一条评估；status=pending。必须在事务内调用。 */
export function openEval(db, input) {
  const now = input.now ?? Date.now()
  const evalId = randomUUID()
  db.prepare(
    `INSERT INTO evals(eval_id, source, source_ref, actor, strength, admission_rule_id, project_id,
                       status, payload, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
  ).run(
    evalId,
    String(input.source),
    String(input.sourceRef || ''),
    String(input.actor),
    input.strength === 'explicit' ? 'explicit' : 'inferred',
    input.admissionRuleId ?? null,
    input.projectId ?? null,
    JSON.stringify(input.payload ?? {}).slice(0, 32000),
    now,
    now
  )
  return getEval(db, evalId)
}

/** 候选送达评估会话：deadline 从这一刻起算（照搬官方）。 */
export function markEvalDelivered(db, input) {
  const now = input.now ?? Date.now()
  const timeoutMs = Number.isSafeInteger(input.timeoutMs) && input.timeoutMs > 0 ? input.timeoutMs : 120_000
  db.prepare(
    "UPDATE evals SET status = 'delivered', delivered_at = ?, deadline_at = ?, updated_at = ? WHERE eval_id = ?"
  ).run(now, now + timeoutMs, now, String(input.evalId))
  return getEval(db, input.evalId)
}

/**
 * 评估超时：expired_count +1；超过 REQUEUES 才判 unavailable。
 * @returns {{eval: object, unavailable: boolean}}
 */
export function expireEval(db, input) {
  const now = input.now ?? Date.now()
  const row = db.prepare('SELECT * FROM evals WHERE eval_id = ?').get(String(input.evalId))
  if (!row) throw new HubError('NOT_FOUND', 404, '评估不存在', { evalId: input.evalId })
  const maxRequeues = Number.isSafeInteger(input.maxRequeues) ? input.maxRequeues : REQUEUES
  const expiredCount = row.expired_count + 1
  const unavailable = expiredCount > maxRequeues
  db.prepare(
    `UPDATE evals
        SET status = ?, deadline_at = NULL, expired_count = ?, updated_at = ?
      WHERE eval_id = ?`
  ).run(unavailable ? 'finished' : 'pending', expiredCount, now, row.eval_id)
  return { eval: getEval(db, row.eval_id), unavailable }
}

/** 记一条 Decision；必须能解释「明确要求还是推断」以及原因码。 */
export function recordDecision(db, input) {
  const now = input.now ?? Date.now()
  const kind = String(input.kind)
  if (!DECISION_KINDS.includes(kind)) {
    throw new HubError('VALIDATION', 400, `decision kind 非法：${kind}`)
  }
  const strength = input.strength === 'explicit' ? 'explicit' : 'inferred'
  const reasonCode = normalizeReasonCode(input.reasonCode)
  const decisionId = randomUUID()
  db.prepare(
    `INSERT INTO decisions(decision_id, eval_id, source, source_ref, actor, project_id, task_id,
                           kind, strength, reason_code, reason_text, admission_rule_id, audit, at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    decisionId,
    input.evalId ?? null,
    String(input.source || 'direct'),
    input.sourceRef ? String(input.sourceRef) : null,
    String(input.actor || 'user'),
    input.projectId ?? null,
    input.taskId ?? null,
    kind,
    strength,
    reasonCode,
    String(input.reasonText || '').slice(0, 4000),
    input.admissionRuleId ?? null,
    JSON.stringify(input.audit ?? {}).slice(0, 16000),
    now
  )
  return projectDecision(db.prepare('SELECT * FROM decisions WHERE decision_id = ?').get(decisionId))
}

export function listDecisions(db, filters = {}) {
  const limit = Math.min(Number(filters.limit) || 50, 200)
  if (filters.taskId) {
    return db
      .prepare('SELECT * FROM decisions WHERE task_id = ? ORDER BY at DESC LIMIT ?')
      .all(String(filters.taskId), limit)
      .map(projectDecision)
  }
  if (filters.projectId) {
    return db
      .prepare('SELECT * FROM decisions WHERE project_id = ? ORDER BY at DESC LIMIT ?')
      .all(String(filters.projectId), limit)
      .map(projectDecision)
  }
  return db.prepare('SELECT * FROM decisions ORDER BY at DESC LIMIT ?').all(limit).map(projectDecision)
}

function withTimeout(promise, timeoutMs) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error('eval timeout')
      error.code = 'EVAL_TIMEOUT'
      reject(error)
    }, timeoutMs)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function finishEval(db, input) {
  return tx(db, () => {
    const decision = recordDecision(db, input)
    if (input.evalId) {
      db.prepare("UPDATE evals SET status = 'finished', decision_id = ?, updated_at = ? WHERE eval_id = ?").run(
        decision.id,
        input.now ?? Date.now(),
        String(input.evalId)
      )
    }
    return { decision, eval: input.evalId ? getEval(db, input.evalId) : null }
  })
}

/**
 * 完整准入：allowlist → 评估（可注入 evaluator）→ Decision。
 *
 * @param {*} db
 * @param {{source, actor, sourceRef, projectId, workspaceId, addressed, payload, now}} input
 * @param {(payload: any) => any} evaluator  返回 {kind, reasonCode, reasonText, audit}，可 async
 * @param {{timeoutMs?: number, maxRequeues?: number}} options
 * @returns {Promise<{decision: object|null, eval: object|null, effective: boolean, retry?: boolean}>}
 */
export async function admitCandidate(db, input, evaluator, options = {}) {
  const now = input.now ?? Date.now()
  const match = matchAdmissionRule(db, input)
  const effect = match?.rule.effect ?? 'ignore'
  const mode = match?.rule.mode ?? 'off'
  const strength = effect === 'explicit' ? 'explicit' : 'inferred'
  const base = {
    source: input.source,
    sourceRef: input.sourceRef,
    actor: input.actor,
    projectId: input.projectId,
    admissionRuleId: match?.rule.rule_id ?? null,
    strength,
    now
  }

  // 确定性拒绝：没有规则、规则 effect=ignore、或 mode=off，一律不调用模型。
  if (effect === 'ignore' || mode === 'off') {
    const { decision } = finishEval(db, {
      ...base,
      kind: 'ignore',
      reasonCode: match ? 'not-admissible' : 'no-admission-rule',
      reasonText: match ? 'allowlist 判定为忽略' : '没有匹配的 allowlist 规则'
    })
    return { decision, eval: null, effective: false }
  }

  const timeoutMs = Number.isSafeInteger(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 120_000
  const evalRow = tx(db, () => markEvalDelivered(db, {
    evalId: openEval(db, {
      ...base,
      payload: input.payload
    }).id,
    timeoutMs,
    now
  }))

  let outcome
  try {
    outcome = await withTimeout(Promise.resolve(evaluator ? evaluator(input.payload) : null), timeoutMs)
  } catch (error) {
    if (error?.code === 'EVAL_TIMEOUT') {
      const { eval: expired, unavailable } = tx(db, () =>
        expireEval(db, { evalId: evalRow.id, maxRequeues: options.maxRequeues, now })
      )
      if (!unavailable) return { decision: null, eval: expired, effective: false, retry: true }
      const { decision } = finishEval(db, {
        ...base,
        evalId: expired.id,
        kind: 'unavailable',
        reasonCode: 'eval-timeout',
        reasonText: `评估连续超时 ${expired.expiredCount} 次`
      })
      return { decision, eval: getEval(db, expired.id), effective: false }
    }
    const { decision } = finishEval(db, {
      ...base,
      evalId: evalRow.id,
      kind: 'unavailable',
      reasonCode: 'eval-error',
      reasonText: String(error?.message || error).slice(0, 1000)
    })
    return { decision, eval: getEval(db, evalRow.id), effective: false }
  }

  const kind = outcome && DECISION_KINDS.includes(outcome.kind) ? outcome.kind : 'ignore'
  // 模型不得把 inferred 升级为 explicit（stronger 的本地实现）。
  const finalStrength = stronger(strength, outcome?.strength === 'explicit' ? 'inferred' : outcome?.strength)
  const { decision } = finishEval(db, {
    ...base,
    evalId: evalRow.id,
    strength: finalStrength,
    kind,
    reasonCode: outcome?.reasonCode || (kind === 'accept' ? 'accepted' : kind),
    reasonText: outcome?.reasonText || '',
    audit: outcome?.audit ?? {}
  })
  return {
    decision,
    eval: getEval(db, evalRow.id),
    // observe 只记录不接单
    effective: mode === 'auto' && kind === 'accept'
  }
}

export function createAdmissionRule(db, input) {
  const now = input.now ?? Date.now()
  const ruleId = input.ruleId ? String(input.ruleId) : randomUUID()
  db.prepare(
    `INSERT INTO admission_rules(rule_id, source, actor, scope, scope_ref, addressed, effect, mode,
                                 priority, enabled, note, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    ruleId,
    String(input.source),
    String(input.actor || '*'),
    String(input.scope || 'global'),
    String(input.scopeRef || ''),
    input.addressed ? 1 : 0,
    String(input.effect),
    String(input.mode || 'auto'),
    Number(input.priority) || 0,
    input.enabled === false ? 0 : 1,
    String(input.note || '').slice(0, 1000),
    now,
    now
  )
  return db.prepare('SELECT * FROM admission_rules WHERE rule_id = ?').get(ruleId)
}
