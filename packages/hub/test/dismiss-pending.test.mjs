import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createTask } from '../lib/ledger.js'
import { ingestRequirement, listPending, quickPendingCommand, resolvePending } from '../lib/ingress.js'
import { rejectedPlacements } from '../lib/attribution-history.js'

/* 「已解决」是中性收尾：用户在别处动手做完了。
 * 它必须和「驳回」区分开——驳回会写进 rejectedPlacements，变成下次调模型的负面证据，
 * 还会把同文本再次进来时的置信度压到 0.5（低于 0.75 阈值，必然再进待确认）。
 * 2026-11-23 用户提问：「我能不能回已解决来说明我已经解决了，相比驳回不会影响下次判断」。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-dismiss',
    rootPath: path.join(os.tmpdir(), 'dismiss-ws'),
    title: 'MG研究数据',
    now: 100
  })
  const task = createTask(db, { projectId: project.projectId, title: '数据分析报告', now: 110 }).task
  return { db, project, task }
}

function queueOne(db, project, text, now) {
  try {
    ingestRequirement(db, {
      channel: 'wechat',
      text,
      sender: '鸿创 华西公卫',
      attribution: { action: 'new', projectId: project.projectId, confidence: 0.3, reason: '低置信' },
      now
    })
  } catch (error) {
    assert.equal(error.code, 'WORKSPACE_AMBIGUOUS')
  }
  const listed = listPending(db, { status: 'pending' })
  assert.ok(listed.pending.length >= 1)
  return listed.pending[0]
}

test('回「已解决」被识别成 dismiss，不是当普通需求', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  queueOne(db, project, '这个基线ADL怎么会是0', 1000)
  for (const word of ['已解决', '解决了', '已处理', '处理过了', 'done']) {
    const fresh = queueOne(db, project, `测试文本 ${word}`, 2000)
    const cmd = quickPendingCommand(db, { source: 'wechat', sender: '鸿创 华西公卫', text: word, now: 3000 })
    assert.ok(cmd, `「${word}」应被识别为命令`)
    assert.equal(cmd.command, 'dismiss', `「${word}」应走 dismiss`)
    /* 收拾掉，避免影响下一个词 */
    db.prepare("DELETE FROM ingress_pending WHERE pending_id = ?").run(fresh.id)
  }
})

test('dismiss 后队列项变 resolved，且不建卡', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const pending = queueOne(db, project, '这个基线ADL怎么会是0', 1000)
  const before = db.prepare('SELECT COUNT(*) c FROM tasks').get().c

  const result = resolvePending(db, { id: pending.id, action: 'dismiss', note: '微信回复 已解决', now: 2000 })
  assert.equal(result.task, null, 'dismiss 不应建卡')
  assert.equal(db.prepare('SELECT COUNT(*) c FROM tasks').get().c, before, '任务数不应变化')

  const row = db.prepare('SELECT status, resolved_at FROM ingress_pending WHERE pending_id = ?').get(pending.id)
  assert.equal(row.status, 'resolved')
  assert.ok(row.resolved_at > 0)
})

test('dismiss 不产生驳回证据，下次判断不被压分', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const text = '这个基线ADL怎么会是0'
  const pending = queueOne(db, project, text, 1000)
  resolvePending(db, { id: pending.id, action: 'dismiss', now: 2000 })

  const rejected = rejectedPlacements(db, { query: text })
  assert.equal(rejected.length, 0, 'dispark 不应留下驳回记录')

  const row = db.prepare("SELECT decided_by FROM ingress_attributions WHERE pending_id = ? AND task_id = ''").get(pending.id)
  assert.equal(row.decided_by, 'dismissed')
})

test('驳回才留证据：对照组', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const text = '这个基线ADL怎么会是0'
  const pending = queueOne(db, project, text, 1000)
  resolvePending(db, { id: pending.id, action: 'reject', note: '不对', now: 2000 })

  const rejected = rejectedPlacements(db, { query: text })
  assert.ok(rejected.length >= 1, '驳回应留下负面证据')
  const row = db.prepare("SELECT decided_by FROM ingress_attributions WHERE pending_id = ? AND task_id = ''").get(pending.id)
  assert.equal(row.decided_by, 'rejected')
})

test('已解决不会把普通需求误判成命令', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  queueOne(db, project, '先垫一条', 1000)
  const cmd = quickPendingCommand(db, {
    source: 'wechat',
    sender: '鸿创 华西公卫',
    text: '这个数据核实一下，已解决的话告诉我',
    now: 2000
  })
  assert.equal(cmd, null, '带内容的句子不应被当成命令')
})