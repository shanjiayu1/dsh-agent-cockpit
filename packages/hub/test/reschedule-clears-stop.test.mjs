import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createTask, cancelTask, enqueueTask, updateTaskMeta, getTask } from '../lib/ledger.js'

/* 「重新设定时间」必须把 stopped 标记一起清掉。
 * 2026-12-01 实测：5 张卡都显示着定时（schedule_at > 0），但 end_reason='stopped'
 * 让定时扫描跳过它们，到点永远不跑。用户等不到就手动再发一遍追问，
 * 表现为「定时追问和立刻发的追问冲突」。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-sched', rootPath: path.join(os.tmpdir(), 'sched-ws'), title: '排期测试', now: 100
  })
  return { db, project }
}

test('被停止过的卡重新设定时间时，stopped 标记被清掉', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '追问测试', requirement: '做点事', now: 200 }).task
  enqueueTask(db, { taskId: created.id, actor: 'test', now: 300 })
  cancelTask(db, { taskId: created.id, actor: 'user', reason: '手动停', now: 400 })
  assert.equal(getTask(db, created.id).endReason, 'stopped', '前提：已被标记停止')

  const when = Date.now() + 3600 * 1000
  updateTaskMeta(db, { taskId: created.id, scheduleAt: when, actor: 'user', now: 500 })
  const after = getTask(db, created.id)
  assert.equal(after.scheduleAt, when, '时间要写进去')
  assert.notEqual(after.endReason, 'stopped', '重新排期应清掉已停止标记，否则定时永不触发')
})

test('清除时间（设为 0）不动 stopped 标记', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '清时间', requirement: 'x', now: 200 }).task
  enqueueTask(db, { taskId: created.id, actor: 'test', now: 300 })
  cancelTask(db, { taskId: created.id, actor: 'user', reason: '停', now: 400 })

  updateTaskMeta(db, { taskId: created.id, scheduleAt: 0, actor: 'user', now: 500 })
  assert.equal(getTask(db, created.id).endReason, 'stopped', '取消定时不等于重新启用，停止标记要保留')
})

test('没有停止标记的卡设定时间不受影响', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '正常卡', requirement: 'y', now: 200 }).task
  const when = Date.now() + 7200 * 1000
  updateTaskMeta(db, { taskId: created.id, scheduleAt: when, actor: 'user', now: 300 })
  const after = getTask(db, created.id)
  assert.equal(after.scheduleAt, when)
  assert.ok(!after.endReason, '不该凭空产生 end_reason')
})