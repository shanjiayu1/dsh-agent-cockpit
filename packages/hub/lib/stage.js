/**
 * 任务阶段判定（四态模型，2026-11-22 定稿）。
 *
 * 官方把「阶段」与「生命周期」分开：Ticket 只记 ended/assignment/report，
 * 阶段由 ticketStage() 现算。我们保留这个分层：
 *
 *   tasks.state     持久生命周期，命令的准入条件（queued 才能 claim 等）
 *   stage           现算的展示/调度阶段，不落库
 *
 * 与旧版（11 态）的差异：
 *   验收（review）、两轮之间（idle）、等人（waiting）、失败（failed）、
 *   串联阻塞（blocked）、放弃（dropped）与终止（cancelled）全部取消。
 *   现在只剩 4 个持久状态，阶段判定因此大幅简化：
 *
 *     done                          → ended
 *     running 且有派工             → working
 *     todo / queued / running 无派工 → working.queued
 *
 * 「等人」这类语义不再由状态承载：执行方报告 blocked/failed/waiting 后，
 * 卡回到 queued，事实记在 end_reason / last_error / reports 里供展示。
 */

const ENDED_STATES = new Set(['done'])

/**
 * 从持久状态兜底推导阶段（无派工实体时使用）。
 * @param {string} state
 * @returns {{stage:'working',action?:'queued'}|{stage:'working'}|{stage:'ended'}}
 */
export function stageFromState(state) {
  if (ENDED_STATES.has(state)) return { stage: 'ended' }
  // todo / queued 都是「还没开始跑」；running 无派工属于异常残留，仍算执行中。
  if (state === 'todo' || state === 'queued') return { stage: 'working', action: 'queued' }
  return { stage: 'working' }
}

/**
 * 现算任务阶段。
 *
 * @param {{
 *   state: string,
 *   delivery?: { error?: string, at?: number } | null,
 *   assignment?: { state: 'pending'|'running'|'ended', report?: { state: string, at?: number } } | null,
 *   report?: { state: string, at?: number } | null
 * }} snapshot
 */
export function classifyStage(snapshot = {}) {
  const { state } = snapshot
  if (ENDED_STATES.has(state)) return { stage: 'ended' }
  // 投递失败仍值得提示（会话没收到消息），但它不再是独立状态。
  if (snapshot.delivery?.error) return { stage: 'person', action: 'delivery' }

  // 没有派工实体时按持久状态兜底。
  if (!snapshot.assignment) return stageFromState(state)

  if (snapshot.assignment.state === 'pending') return { stage: 'working', action: 'queued' }
  if (snapshot.assignment.state === 'ended') return stageFromState(state)
  return { stage: 'working' }
}

/**
 * 旧看板三列投影：任务状态 → todo / doing / done。
 * board.js 与 ledger.js 必须共用这一份映射，否则拖拽后的归属会与投影不一致。
 */
export function legacyColumnOf(state) {
  if (state === 'todo') return 'todo'
  if (ENDED_STATES.has(state)) return 'done'
  return 'doing'
}

/** 是否可由人重试：只剩投递失败一种情况需要人介入。 */
export function canRetry(snapshot = {}) {
  if (ENDED_STATES.has(snapshot.state)) return false
  return Boolean(snapshot.delivery?.error)
}
