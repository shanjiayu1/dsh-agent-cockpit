import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_COOLDOWN_MS,
  appendMessage,
  batchDetail,
  flushDue,
  getCoalesceConfig,
  listOpenBatches,
  setCoalesceConfig
} from '../lib/coalesce.js'
import { openHubDb } from '../lib/db.js'
import { HubError } from '../lib/errors.js'
import { registerProject } from '../lib/identity.js'
import { listPending, resolvePending } from '../lib/ingress.js'
import { patchSource } from '../lib/sources.js'

function setup() {
  const db = openHubDb()
  registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\数据分析agent', title: '数据分析', now: 100 })
  registerProject(db, { workspaceId: 'w2', rootPath: 'C:\\fake\\示例项目B', title: '示例项目B', now: 100 })
  setCoalesceConfig(db, { cooldownMs: 60_000, now: 0 })
  return db
}

test('同来源同会话逐条攒批：每来一条重置计时，不同会话各自成批', () => {
  const db = setup()
  const first = appendMessage(db, {
    source: 'wechat',
    conversationId: 'alice',
    sender: 'alice',
    text: '第一句',
    now: 1000
  })
  assert.equal(first.created, true)
  assert.equal(first.cooldownMs, 60_000)

  const second = appendMessage(db, {
    source: 'wechat',
    conversationId: 'alice',
    sender: 'alice',
    text: '第二句',
    now: 2000
  })
  assert.equal(second.batchId, first.batchId)
  assert.equal(second.dueAt, 62_000, '计时被最后一条消息重置')

  const open = listOpenBatches(db)
  assert.equal(open.batches.length, 1)
  assert.equal(open.batches[0].threadKey, 'wechat:alice')
  assert.equal(open.batches[0].items, 2)
  assert.equal(open.batches[0].lastAt, 2000)
  assert.equal(open.batches[0].dueAt, 62_000)

  const other = appendMessage(db, { source: 'wechat', conversationId: 'bob', text: '另一个会话', now: 2500 })
  assert.notEqual(other.batchId, first.batchId)
  assert.equal(listOpenBatches(db).batches.length, 2)
})

test('冷却未到不结算；到期后按时间顺序合并成一条需求并落卡，回执可追溯每条原文', () => {
  const db = setup()
  patchSource(db, { key: 'wechat', createMode: 'auto' })
  const batch = appendMessage(db, {
    source: 'wechat',
    conversationId: 'g1',
    sender: 'alice',
    text: '整理示例项目B的数据',
    now: 1000
  })
  appendMessage(db, {
    source: 'wechat',
    conversationId: 'g1',
    sender: 'alice',
    text: '顺便看下缺失值',
    now: 2000
  })

  assert.equal(flushDue(db, { now: 3000 }).flushed.length, 0)
  assert.equal(flushDue(db, { now: 61_999 }).flushed.length, 0)

  const due = flushDue(db, { now: 62_000 })
  assert.equal(due.flushed.length, 1)
  const [result] = due.flushed
  assert.equal(result.ok, true)
  assert.equal(result.items, 2)
  assert.ok(result.taskId, '自动模式且判得准：直接落卡')

  const detail = batchDetail(db, batch.batchId)
  assert.equal(detail.batch.status, 'accepted')
  assert.equal(detail.batch.taskId, result.taskId)
  assert.deepEqual(
    detail.items.map((item) => item.text),
    ['整理示例项目B的数据', '顺便看下缺失值'],
    '合并顺序按消息时间'
  )
  assert.equal(detail.receipt.taskId, result.taskId)
  assert.ok(detail.receipt.externalId.indexOf('batch:') === 0, '回执用 batch:<id> 作外部 id')

  const receipt = db
    .prepare('SELECT * FROM ingress_receipts WHERE batch_id = ?')
    .get(batch.batchId)
  assert.equal(receipt.task_id, result.taskId, '回执记下了批次号')
})

test('建卡前确认：合并后进待确认队列；确认落卡后回执仍挂着批次', () => {
  const db = setup()
  const batch = appendMessage(db, {
    source: 'wecom',
    conversationId: 'g2',
    sender: 'bob',
    text: '整理示例项目B的数据',
    now: 1000
  })
  const due = flushDue(db, { now: 61_000 })
  assert.equal(due.flushed[0].ok, true)
  assert.equal(due.flushed[0].taskId, '')
  assert.ok(due.flushed[0].pendingId, '进待确认而不是直接落卡')

  const open = listPending(db, { status: 'pending' })
  assert.equal(open.count, 1)
  assert.equal(open.pending[0].reason, 'confirm')
  assert.equal(open.pending[0].externalId, `batch:${batch.batchId}`)
  assert.equal(batchDetail(db, batch.batchId).batch.status, 'accepted')

  const resolved = resolvePending(db, { id: open.pending[0].id, action: 'confirm', now: 62_000 })
  assert.ok(resolved.task.id)
  const receipt = db.prepare('SELECT * FROM ingress_receipts WHERE batch_id = ?').get(batch.batchId)
  assert.equal(receipt.task_id, resolved.task.id, '人确认后仍能追溯回合并批次')
})

test('本机入口不参与合并；停用渠道拒收；重放不重复入批也不重置计时', () => {
  const db = setup()

  assert.throws(
    () => appendMessage(db, { source: 'direct', conversationId: 'me', text: '看板提交', now: 1000 }),
    (error) => error instanceof HubError && error.code === 'VALIDATION' && error.status === 400
  )

  const batch = appendMessage(db, {
    source: 'wechat',
    conversationId: 'c1',
    text: '原消息',
    sourceRef: 'msg-1',
    now: 1000
  })
  const replay = appendMessage(db, {
    source: 'wechat',
    conversationId: 'c1',
    text: '原消息',
    sourceRef: 'msg-1',
    now: 5000
  })
  assert.equal(replay.replayed, true)
  assert.equal(replay.itemId, batch.itemId)
  assert.equal(replay.dueAt, 61_000, '重放不刷新计时')

  const open = listOpenBatches(db)
  assert.equal(open.batches[0].items, 1)
  assert.equal(open.batches[0].lastAt, 1000)

  patchSource(db, { key: 'other', enabled: false })
  assert.throws(
    () => appendMessage(db, { source: 'other', conversationId: 'c2', text: '停用渠道', now: 6000 }),
    (error) => error instanceof HubError && error.code === 'SOURCE_DISABLED' && error.status === 403
  )

  assert.throws(
    () => appendMessage(db, { source: 'unknown-channel', conversationId: 'c3', text: '没登记', now: 6000 }),
    (error) => error instanceof HubError && error.code === 'SOURCE_NOT_FOUND'
  )
})

test('冷却时长可配置：默认 5 分钟、可读写、非法值被拒', () => {
  const db = openHubDb()
  assert.equal(getCoalesceConfig(db).cooldownMs, DEFAULT_COOLDOWN_MS)
  assert.equal(DEFAULT_COOLDOWN_MS, 5 * 60 * 1000)

  setCoalesceConfig(db, { cooldownMs: 90_000, now: 10 })
  assert.equal(getCoalesceConfig(db).cooldownMs, 90_000)

  assert.throws(
    () => setCoalesceConfig(db, { cooldownMs: -1 }),
    (error) => error instanceof HubError && error.code === 'VALIDATION'
  )
  assert.throws(
    () => setCoalesceConfig(db, { cooldownMs: 25 * 60 * 60 * 1000 }),
    (error) => error instanceof HubError && error.code === 'VALIDATION'
  )
  assert.throws(
    () => setCoalesceConfig(db, { cooldownMs: 'abc' }),
    (error) => error instanceof HubError && error.code === 'VALIDATION'
  )
})
