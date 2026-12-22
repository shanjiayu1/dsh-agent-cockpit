import { HubError } from './errors.js'

/**
 * 来源登记（渠道身份）。
 *
 * 只解决「这条需求从哪来」：来源 key、展示名、渠道类别、启停。
 * 不涉及授权——能不能接单仍由 admission_rules 判定；也不做任何具体渠道适配。
 *
 * 约定：
 *   - tasks.source 受 CHECK('direct','wechat','import','followup') 约束，只表达入库类别；
 *   - tasks.channel / ingress_receipts.source 存具体渠道 key（direct/wechat/wecom/自定义），
 *     展示与查询都以它为准。
 *   - 表结构见 lib/schema.sql 的 sources（随 openHubDb 建库写入，内置渠道已 seed）。
 */

const MAX_KEY = 32
const KEY_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/

// 常见别名归一，避免同一个渠道写成多种 key。
const ALIASES = {
  wx: 'wechat',
  weixin: 'wechat',
  wechatwork: 'wecom',
  wework: 'wecom',
  qywx: 'wecom',
  'enterprise-wechat': 'wecom',
  board: 'direct',
  ui: 'direct',
  cli: 'direct'
}

export const BUILTIN_SOURCES = [
  { key: 'direct', label: '本机看板', kind: 'local' },
  { key: 'wechat', label: '微信', kind: 'external' },
  { key: 'wecom', label: '企业微信', kind: 'external' },
  { key: 'other', label: '其他渠道', kind: 'external' }
]

/** 来源 key 归一化；不合法直接拒绝（避免把任意文本写进渠道列）。 */
export function normalizeSourceKey(raw, fallback = 'direct') {
  const value = raw === undefined || raw === null || raw === '' ? fallback : String(raw).trim().toLowerCase()
  const key = ALIASES[value] || value
  if (!key) return fallback
  if (key.length > MAX_KEY || !KEY_RE.test(key)) {
    throw new HubError('VALIDATION', 400, '来源 key 只能是小写字母/数字/下划线/短横线，最长 32', { source: value })
  }
  return key
}

/** tasks.source 只能落在 CHECK 允许的集合里：微信单列，其余外部渠道按 direct 入库。 */
export function taskSourceEnum(channelKey) {
  return normalizeSourceKey(channelKey) === 'wechat' ? 'wechat' : 'direct'
}

function projectSource(row) {
  return {
    key: row.source_key,
    label: row.label,
    kind: row.kind,
    enabled: !!row.enabled,
    createMode: row.create_mode === 'auto' ? 'auto' : 'confirm',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function getSource(db, key) {
  const row = db.prepare('SELECT * FROM sources WHERE source_key = ?').get(normalizeSourceKey(key))
  return row ? projectSource(row) : null
}

/** 登记/更新一个来源。已存在时只在给了新 label 时改名，不覆盖启停状态。 */
export function registerSource(db, input = {}) {
  const key = normalizeSourceKey(input.key)
  const label = String(input.label || '').trim().slice(0, 40)
  const kind = input.kind === 'local' ? 'local' : 'external'
  const now = Number.isFinite(input.now) ? input.now : Date.now()
  const builtin = BUILTIN_SOURCES.find((item) => item.key === key)
  const finalLabel = label || (builtin ? builtin.label : key)
  db.prepare(
    `INSERT INTO sources(source_key, label, kind, enabled, create_mode, created_at, updated_at)
     VALUES(?, ?, ?, 1, 'confirm', ?, ?)
     ON CONFLICT(source_key) DO UPDATE SET
       label = CASE WHEN excluded.label <> '' THEN excluded.label ELSE sources.label END,
       updated_at = excluded.updated_at`
  ).run(key, finalLabel, kind, now, now)
  return getSource(db, key)
}

/** 来源清单 + 用量，供「能查询」和看板展示中文名。 */
export function listSources(db) {
  const rows = db.prepare('SELECT * FROM sources ORDER BY kind DESC, source_key').all()
  const channelCounts = new Map(
    db
      .prepare("SELECT channel, COUNT(*) AS n FROM tasks WHERE channel <> '' GROUP BY channel")
      .all()
      .map((row) => [row.channel, row.n])
  )
  const sourceCounts = new Map(
    db.prepare('SELECT source, COUNT(*) AS n FROM tasks GROUP BY source').all().map((row) => [row.source, row.n])
  )
  const receiptCounts = new Map(
    db
      .prepare('SELECT source, COUNT(*) AS n FROM ingress_receipts GROUP BY source')
      .all()
      .map((row) => [row.source, row.n])
  )
  return rows.map((row) => ({
    ...projectSource(row),
    tasks: channelCounts.get(row.source_key) || 0,
    // 没有 channel 的旧卡（导入/看板直建）按入库类别计数，避免来源用量全是 0。
    legacyTasks: sourceCounts.get(row.source_key) || 0,
    receipts: receiptCounts.get(row.source_key) || 0
  }))
}

/** 渠道 key → 展示名；未登记时回退成 key 本身。 */
export function sourceLabelOf(db, key) {
  if (!key) return ''
  const row = getSource(db, key)
  return row ? row.label : key
}

/**
 * 渠道配置写入：准入开关 + 建卡模式。
 *
 * 只改 sources 这一行，不动任何任务数据；返回旧值，界面可原样写回实现回退。
 * 两类改动都对下一次投递立即生效（ingestRequirement 每次重新读这一行）。
 */
export function patchSource(db, input = {}) {
  const key = normalizeSourceKey(input.key)
  const row = db.prepare('SELECT * FROM sources WHERE source_key = ?').get(key)
  if (!row) throw new HubError('SOURCE_NOT_FOUND', 404, '来源未登记', { source: key })

  const previous = {
    enabled: !!row.enabled,
    createMode: row.create_mode === 'auto' ? 'auto' : 'confirm'
  }
  let enabled = previous.enabled
  if (input.enabled !== undefined) enabled = !!input.enabled
  let createMode = previous.createMode
  if (input.createMode !== undefined) {
    const mode = String(input.createMode)
    if (mode !== 'auto' && mode !== 'confirm') {
      throw new HubError('VALIDATION', 400, 'createMode 只能是 auto 或 confirm', { createMode: input.createMode })
    }
    createMode = mode
  }

  const now = Number.isFinite(input.now) ? input.now : Date.now()
  db.prepare('UPDATE sources SET enabled = ?, create_mode = ?, updated_at = ? WHERE source_key = ?').run(
    enabled ? 1 : 0,
    createMode,
    now,
    key
  )
  return {
    source: getSource(db, key),
    previous,
    changed: previous.enabled !== enabled || previous.createMode !== createMode
  }
}
