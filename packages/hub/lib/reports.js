/**
 * 报告（Report）类型与校验。
 *
 * 照搬官方六类：progress / waiting / ready / blocked / failed / dropped。
 * 与官方唯一的硬差异：`dropped` 必须带原因，否则 400 DROP_REASON_REQUIRED；
 * 库层还有 CHECK 兜底，任何绕过本模块的写入都会被 SQLite 拒绝。
 */
import { HubError } from './errors.js'

export const REPORT_STATES = ['progress', 'waiting', 'ready', 'blocked', 'failed', 'dropped']

/**
 * 报告 → 任务持久状态。
 *
 * 四态模型下所有报告都收敛到 queued：一轮跑完（ready）、中途汇报（progress）、
 * 等人（waiting）、报阻塞（blocked）、报失败（failed）都不再切换状态，
 * 只结束本轮派工并把卡放回待派工队列，由人决定继续、归档还是终止。
 * 唯一的例外是 dropped（明确放弃），它等同于人工归档。
 */
export const REPORT_TO_STATE = {
  progress: 'queued',
  waiting: 'queued',
  ready: 'queued',
  blocked: 'queued',
  failed: 'queued',
  dropped: 'done'
}

const MAX_SUMMARY = 8000
const MAX_REASON = 4000
const MAX_ITEMS = 100
const MAX_ITEM_BYTES = 4000

function optionalText(value, name, max) {
  if (value == null) return null
  if (typeof value !== 'string') throw new HubError('VALIDATION', 400, `${name} 必须是字符串`)
  if (value.length > max) throw new HubError('VALIDATION', 400, `${name} 超长（上限 ${max}）`)
  return value
}

function normalizeItems(value, name) {
  if (value == null) return []
  if (!Array.isArray(value)) throw new HubError('VALIDATION', 400, `${name} 必须是数组`)
  if (value.length > MAX_ITEMS) {
    throw new HubError('VALIDATION', 400, `${name} 条目过多（上限 ${MAX_ITEMS}）`)
  }
  return value.map((item) => {
    const encoded = typeof item === 'string' ? item : JSON.stringify(item)
    if (encoded.length > MAX_ITEM_BYTES) throw new HubError('VALIDATION', 400, `${name} 单条超长`)
    if (typeof item === 'string' || (item && typeof item === 'object' && !Array.isArray(item))) return item
    throw new HubError('VALIDATION', 400, `${name} 条目必须是字符串或对象`)
  })
}

/**
 * 归一化一份报告。兼容 v1 的 outcome 别名：
 *   outcome='submitted' → ready；outcome='failed' → failed。
 * @returns {{state: string, summary: string|null, reasonText: string, artifacts: any[], evidence: any[]}}
 */
export function normalizeReport(input = {}) {
  const state = input.report
    ? String(input.report)
    : input.outcome === 'failed'
      ? 'failed'
      : 'ready'
  if (!REPORT_STATES.includes(state)) {
    throw new HubError('VALIDATION', 400, `report 必须是 ${REPORT_STATES.join(' / ')}`)
  }
  const summary = optionalText(input.summary, 'summary', MAX_SUMMARY)
  const reasonText = optionalText(input.reasonText ?? input.reason, 'reason', MAX_REASON) ?? ''
  if (state === 'dropped' && !reasonText.trim()) {
    throw new HubError('DROP_REASON_REQUIRED', 400, 'dropped 报告必须说明原因')
  }
  return {
    state,
    summary,
    reasonText,
    artifacts: normalizeItems(input.artifacts, 'artifacts'),
    evidence: normalizeItems(input.evidence, 'evidence')
  }
}

/** 报告行 → 对外结构。 */
export function projectReport(row) {
  if (!row) return null
  return {
    id: row.report_id,
    assignmentId: row.assignment_id,
    taskId: row.task_id,
    state: row.state,
    summary: row.summary,
    reasonCode: row.reason_code,
    reasonText: row.reason_text,
    question: row.question,
    askedBy: row.asked_by,
    answers: row.answers,
    payload: JSON.parse(row.payload || '{}'),
    at: row.at
  }
}
