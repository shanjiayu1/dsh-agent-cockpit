/**
 * 原因码表（Reason Codes）。
 *
 * 一份稳定词表同时服务三类写入方：
 *   - Decision.reason_code（准入/评估为什么接单或忽略）；
 *   - AssignmentReport.reason_code（执行方为什么阻塞/失败/放弃）；
 *   - 生命周期事件（租约过期、宿主重启、释放、取消）。
 *
 * 设计取舍：
 *   - 只做「归一 + 描述」，不做白名单拒绝。历史库可能已有任意字符串，
 *     读路径不能因为陌生码就报错；未知码统一归为 'other'，可再按原文排查。
 *   - 码值用 kebab-case，与官方 reason code 风格一致，客户端可直接做 i18n key。
 */

export const REASON_GROUPS = ['admission', 'report', 'verify', 'delivery', 'lifecycle', 'other']

export const REASON_CODES = Object.freeze({
  // ---------------------------------------------------------------- 准入 / 评估
  'no-admission-rule': {
    group: 'admission',
    label: '无准入规则',
    description: 'allowlist 未命中，确定性忽略，不调用模型'
  },
  'not-admissible': {
    group: 'admission',
    label: '不允许发起',
    description: '命中规则但 effect=ignore 或 mode=off'
  },
  accepted: {
    group: 'admission',
    label: '接单',
    description: '评估通过并建卡'
  },
  stopped: {
    group: 'admission',
    label: '停止',
    description: '评估判定不继续'
  },
  ignored: {
    group: 'admission',
    label: '忽略',
    description: '评估判定忽略'
  },
  unavailable: {
    group: 'admission',
    label: '不可用',
    description: '评估不可用，或超时重排超过上限'
  },
  'eval-timeout': {
    group: 'admission',
    label: '评估超时',
    description: '评估连续超时超过 REQUEUES'
  },
  'eval-error': {
    group: 'admission',
    label: '评估异常',
    description: '评估器抛错'
  },
  reopen: {
    group: 'admission',
    label: '重开',
    description: '对已结束任务重新发起'
  },

  // ---------------------------------------------------------------- 六类报告
  'report-progress': {
    group: 'report',
    label: '进行中',
    description: '本轮未结束，任务进入 idle'
  },
  'report-waiting': {
    group: 'report',
    label: '等待下一轮',
    description: '本轮结束但任务未完成，任务进入 idle'
  },
  'report-ready': {
    group: 'report',
    label: '待验收',
    description: '任务进入 review，等待人工验收'
  },
  'report-blocked': {
    group: 'report',
    label: '被阻塞',
    description: '任务进入 waiting/blocked，等人工处理'
  },
  'report-failed': {
    group: 'report',
    label: '失败',
    description: '任务进入 failed，按重试上限显式暴露'
  },
  'report-dropped': {
    group: 'report',
    label: '放弃',
    description: '终态，必须带原因'
  },
  'drop-reason-missing': {
    group: 'report',
    label: '缺少放弃原因',
    description: 'dropped 报告未给原因，命令被拒绝'
  },

  // ---------------------------------------------------------------- 人工验收
  'verify-pass': {
    group: 'verify',
    label: '验收通过',
    description: 'review 或运行中任务 → done'
  },
  'verify-reject': {
    group: 'verify',
    label: '驳回',
    description: 'review → todo，等待补充需求'
  },

  // ---------------------------------------------------------------- 投递
  'delivery-failed': {
    group: 'delivery',
    label: '投递失败',
    description: '派工消息未送达会话，只写 assignments.delivery_error，不改任务状态'
  },

  // ---------------------------------------------------------------- 生命周期
  'lease-expired': {
    group: 'lifecycle',
    label: '租约过期',
    description: '按重试上限回 queued，或落 failed/unavailable'
  },
  'host-restart': {
    group: 'lifecycle',
    label: '宿主重启',
    description: '重启时未收尾的派工统一 ended'
  },
  superseded: {
    group: 'lifecycle',
    label: '被新轮取代',
    description: 'claim 时兜底收尾上一轮未结束派工'
  },
  released: {
    group: 'lifecycle',
    label: '主动释放',
    description: 'running → queued'
  },
  cancelled: {
    group: 'lifecycle',
    label: '取消',
    description: '任务进入 cancelled 终态'
  },

  // ---------------------------------------------------------------- 兜底
  unspecified: {
    group: 'other',
    label: '未说明',
    description: '调用方未提供原因码'
  },
  other: {
    group: 'other',
    label: '其它',
    description: '未知原因码归一后的占位'
  }
})

const KNOWN_CODES = new Set(Object.keys(REASON_CODES))

/**
 * 归一化原因码：已知码原样返回（小写），未知/空值返回 fallback。
 * 读路径永远不抛错——历史数据里的陌生码只是显示为「其它」。
 *
 * @param {unknown} value
 * @param {string} [fallback]
 * @returns {string}
 */
export function normalizeReasonCode(value, fallback = 'unspecified') {
  if (value == null) return fallback
  const code = String(value).trim().toLowerCase()
  if (!code) return fallback
  return KNOWN_CODES.has(code) ? code : 'other'
}

/** 查询原因码描述；未知码返回 'other' 的条目，保证客户端总能拿到 label。 */
export function describeReasonCode(code) {
  return REASON_CODES[normalizeReasonCode(code, 'other')] ?? null
}

/** 按分组列出原因码，供看板下拉/文档生成；不传 group 返回全部。 */
export function listReasonCodes(group) {
  return Object.entries(REASON_CODES)
    .filter(([, meta]) => !group || meta.group === group)
    .map(([code, meta]) => ({ code, ...meta }))
}
