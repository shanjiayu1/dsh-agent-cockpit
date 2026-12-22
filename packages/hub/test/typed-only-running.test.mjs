import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createTask, enqueueTask, updateTaskMeta, appendRequirement, getTask, listRequirements } from '../lib/ledger.js'

/* 一个会话可以挂多张卡。以前的「自动记账」会把用户在对话里随手打的一句话
 * 记到该会话上「最近更新」的那张卡，于是排着队的定时追问卡被立刻发的追问顶掉
 * （2026-12-01 用户实测：定时追问的内容被立即追问修改）。
 * 正确语义：只有正在运行（running）的那张卡，才把用户补的话记成新一版需求；
 * 排队中 / 待执行的卡内容必须保持不变。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-multi', rootPath: path.join(os.tmpdir(), 'multi-card-ws'), title: '多卡会话', now: 100
  })
  return { db, project }
}

/* 模拟 recordTypedRequirement 的选择逻辑（与 index.js 保持一致）。 */
function pickRunningCard(db, sessionId) {
  return db.prepare("SELECT task_id, state FROM tasks WHERE assignment_session_id = ? AND state = 'running' ORDER BY updated_at DESC LIMIT 1").get(sessionId)
}

test('会话里有两张卡时，只挑 running 的那张，不动定时卡', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const scheduled = createTask(db, { projectId: project.projectId, title: '定时追问', requirement: '原始定时内容', now: 200 }).task
  db.prepare('UPDATE tasks SET assignment_session_id = ? WHERE task_id = ?').run('session-x', scheduled.id)
  enqueueTask(db, { taskId: scheduled.id, actor: 'test', now: 300 })
  updateTaskMeta(db, { taskId: scheduled.id, scheduleAt: Date.now() + 3600000, actor: 'user', now: 350 })

  const running = createTask(db, { projectId: project.projectId, title: '在跑的任务', requirement: '正在做的事', now: 400 }).task
  db.prepare("UPDATE tasks SET assignment_session_id = ?, state = 'running' WHERE task_id = ?").run('session-x', running.id)

  const picked = pickRunningCard(db, 'session-x')
  assert.ok(picked, '应挑到 running 那张')
  assert.equal(picked.task_id, running.id, '必须选 running 的卡，不能选排队的定时卡')

  /* 定时卡内容保持不变 */
  const schedReqs = listRequirements(db, scheduled.id)
  assert.equal(schedReqs.length, 1, '定时卡不该被追加需求')
  assert.equal(schedReqs[0].text, '原始定时内容')
})

test('会话里只有排队/定时的卡时，不记任何需求', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const scheduled = createTask(db, { projectId: project.projectId, title: '定时追问', requirement: '原始内容', now: 200 }).task
  db.prepare('UPDATE tasks SET assignment_session_id = ? WHERE task_id = ?').run('session-y', scheduled.id)
  updateTaskMeta(db, { taskId: scheduled.id, scheduleAt: Date.now() + 3600000, actor: 'user', now: 300 })

  assert.equal(pickRunningCard(db, 'session-y'), undefined, '没有 running 卡时应该什么都挑不到')
  const reqs = listRequirements(db, scheduled.id)
  assert.equal(reqs.length, 1, '定时卡的需求保持原样')
  assert.equal(reqs[0].text, '原始内容')
})

test('运行中补的话确实会记进 running 那张卡', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const running = createTask(db, { projectId: project.projectId, title: '在跑', requirement: '初版', now: 200 }).task
  db.prepare("UPDATE tasks SET assignment_session_id = ?, state = 'running' WHERE task_id = ?").run('session-z', running.id)

  const picked = pickRunningCard(db, 'session-z')
  assert.ok(picked)
  appendRequirement(db, { taskId: picked.task_id, text: '补充一句说明', actor: 'user', now: 300 })
  const reqs = listRequirements(db, running.id)
  assert.equal(reqs.length, 2, 'running 卡应当多一版')
  assert.equal(reqs[1].text, '补充一句说明')
})