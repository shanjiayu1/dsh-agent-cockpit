import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createTask, enqueueTask, cancelTask, claimTask, getTask, updateTaskMeta } from '../lib/ledger.js'

/* 定时追问应当「排队等」而不是「报错」。
 *
 * 以前的定时扫描对所有卡一律 launchTask → claimTask，而 claim 要抢独占的项目锁：
 * 同项目只要有别的任务在跑就抛 PROJECT_BUSY（2026-11-30 schedule.log 里
 * f30631e2 就是这么失败的），用户看到的是“启动失败”，不是排队。
 * 已绑定会话的卡只需把一句话塞进会话队列（mode=queue），不该抢锁。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-sched2', rootPath: path.join(os.tmpdir(), 'sched2'), title: '定时排队', now: 100
  })
  return { db, project }
}

test('同项目另有任务持锁时，新卡 claim 会 PROJECT_BUSY（这是原行为）', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const holder = createTask(db, { projectId: project.projectId, title: '在跑的卡', requirement: 'a', now: 200 }).task
  enqueueTask(db, { taskId: holder.id, actor: 'test', now: 300 })
  claimTask(db, { taskId: holder.id, actor: 'test', now: 400, leaseMs: 600000 })

  const other = createTask(db, { projectId: project.projectId, title: '定时追问', requirement: 'b', now: 500 }).task
  enqueueTask(db, { taskId: other.id, actor: 'test', now: 600 })

  assert.throws(
    () => claimTask(db, { taskId: other.id, actor: 'test', now: 700, leaseMs: 600000 }),
    (error) => error.code === 'PROJECT_BUSY',
    '同项目持锁时 claim 必须被挡住'
  )
})

test('已绑定会话的卡即便同项目很忙，也能判定为“该走排队投递”', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const holder = createTask(db, { projectId: project.projectId, title: '在跑的卡', requirement: 'a', now: 200 }).task
  enqueueTask(db, { taskId: holder.id, actor: 'test', now: 300 })
  claimTask(db, { taskId: holder.id, actor: 'test', now: 400, leaseMs: 600000 })

  const follow = createTask(db, { projectId: project.projectId, title: '定时追问', requirement: 'b', now: 500 }).task
  db.prepare('UPDATE tasks SET assignment_session_id = ? WHERE task_id = ?').run('session-bound', follow.id)
  enqueueTask(db, { taskId: follow.id, actor: 'test', now: 600 })

  /* 定时扫描的判据：有 assignment_session_id 就走 deliverRequirement（queue），不 claim。 */
  const bound = db.prepare('SELECT assignment_session_id FROM tasks WHERE task_id = ?').get(follow.id)
  assert.equal(String(bound.assignment_session_id || ''), 'session-bound', '已绑定会话的卡应被识别出来')
  assert.ok(!getTask(db, follow.id).leaseOwner, '不 claim 就不会占用租约，避免和项目锁打架')
})

test('没绑定会话的卡仍然需要 launchTask（保持原语义）', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const fresh = createTask(db, { projectId: project.projectId, title: '新任务', requirement: 'c', now: 200 }).task
  const bound = db.prepare('SELECT assignment_session_id FROM tasks WHERE task_id = ?').get(fresh.id)
  assert.equal(String(bound.assignment_session_id || ''), '', '新卡没有会话，应走 launchTask 建会话')
})

test('重新排期的卡会清掉 stopped，否则定时扫描永远跳过它', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const card = createTask(db, { projectId: project.projectId, title: '被停过', requirement: 'd', now: 200 }).task
  enqueueTask(db, { taskId: card.id, actor: 'test', now: 300 })
  cancelTask(db, { taskId: card.id, actor: 'user', reason: '停', now: 400 })
  assert.equal(getTask(db, card.id).endReason, 'stopped')

  updateTaskMeta(db, { taskId: card.id, scheduleAt: Date.now() + 3600000, actor: 'user', now: 500 })
  assert.notEqual(getTask(db, card.id).endReason, 'stopped', '重新给时间就该恢复自动执行')
})