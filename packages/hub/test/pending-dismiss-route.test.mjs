import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { ingestRequirement, listPending, resolvePending } from '../lib/ingress.js'
import { rejectedPlacements } from '../lib/attribution-history.js'

/* 「已解决」是第三种收尾：用户自己处理掉了，不建卡，也不留驳回痕迹。
 * 2026-11-28 之前只有 confirm / reject 两条路，看板来源页没有这个按钮，
 * HTTP 路由也只放行 confirm/reject——虽然 resolvePending 里已经写好了 dismiss。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-panel',
    rootPath: path.join(os.tmpdir(), 'panel-dismiss'),
    title: '看板测试区',
    now: 100
  })
  return { db, project }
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
  assert.ok(listed.pending.length >= 1, '应写入待确认')
  return listed.pending[0]
}

test('resolvePending 支持 dismiss：不建卡、状态成 resolved', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const pending = queueOne(db, project, '这个基线ADL怎么会是0', 1000)
  const before = db.prepare('SELECT COUNT(*) c FROM tasks').get().c

  const result = resolvePending(db, { id: pending.id, action: 'dismiss', note: '看板已解决', now: 2000 })
  assert.equal(result.task, null, 'dismiss 不建卡')
  assert.equal(db.prepare('SELECT COUNT(*) c FROM tasks').get().c, before, '任务数不变')

  const row = db.prepare('SELECT status, note FROM ingress_pending WHERE pending_id = ?').get(pending.id)
  assert.equal(row.status, 'resolved')
  assert.equal(row.note, '看板已解决')
})

test('dismiss 不产生驳回证据，下次归口不被压分', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const text = '这个基线ADL怎么会是0'
  const pending = queueOne(db, project, text, 1000)
  resolvePending(db, { id: pending.id, action: 'dismiss', now: 2000 })

  assert.equal(rejectedPlacements(db, { query: text }).length, 0, '不应有驳回记录')
  const at = db.prepare("SELECT decided_by FROM ingress_attributions WHERE pending_id = ? AND task_id = ''").get(pending.id)
  assert.equal(at.decided_by, 'dismissed')
})

test('dismiss 与 reject 互不干扰：驳回仍留证据', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const text = '这个基线ADL怎么会是0'
  const pending = queueOne(db, project, text, 1000)
  resolvePending(db, { id: pending.id, action: 'reject', note: '不对', now: 2000 })
  assert.ok(rejectedPlacements(db, { query: text }).length >= 1, '驳回应留证据')
})

test('dismiss 不会误判成 confirm（不能顺手建卡）', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const pending = queueOne(db, project, '随便一条需求', 1000)
  const r = resolvePending(db, { id: pending.id, action: 'dismiss', now: 2000 })
  assert.ok(!r.task, 'dismiss 的返回值里不该有 task')
  const left = db.prepare("SELECT COUNT(*) c FROM ingress_pending WHERE status = 'pending'").get().c
  assert.equal(left, 0, '队列应清空')
})