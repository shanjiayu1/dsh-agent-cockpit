import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createTask, listRequirements, getTask } from '../lib/ledger.js'
import { appendRequirement } from '../lib/ledger.js'
import { deliverRequirement, sessionIdForTask } from '../lib/delivery.js'

/* 「追加」必须真的投进会话，不能只写 requirements 表。
 * 2026-11-30 实测：MG「数据分析报告」v5~v28 共 24 版需求
 * 全部只落在库里，task_input_deliveries 一条都没有，
 * 用户在对话里完全看不到 —— 但中枢回执却说“已追加”。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-deliver', rootPath: path.join(os.tmpdir(), 'deliver-ws'), title: '投递测试', now: 100
  })
  return { db, project }
}

/* 最小 sessionController：记录 prompt 调用，可按需拒绝。 */
function controller(record, opts = {}) {
  return {
    async prompt(input, signal) {
      if (opts.reject) throw new Error(opts.reject)
      record.prompts.push(input)
      return { accepted: true }
    }
  }
}

function ctxWith(controllerSvc) {
  return { get: (name) => (name === 'sessionController' ? controllerSvc : null) }
}

test('追加后 deliverRequirement 会把需求真的送进会话', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '数据分析报告', requirement: '初版', now: 200 }).task
  /* 造一个 session 绑定，让 deliverRequirement 有目标 */
  db.prepare('UPDATE tasks SET assignment_session_id = ? WHERE task_id = ?').run('session-fake-1', created.id)
  assert.equal(sessionIdForTask(db, created.id), 'session-fake-1')

  const appended = appendRequirement(db, { taskId: created.id, text: '这里44周可以换成48周吗', actor: 'wechat', now: 300 })
  const versions = listRequirements(db, created.id)
  assert.ok(versions.length >= 2, '应新增一版需求')

  const record = { prompts: [] }
  const result = await deliverRequirement(db, ctxWith(controller(record)), {
    taskId: created.id, text: '这里44周可以换成48周吗', requirementVersion: appended.task.requirementVersion, now: 400
  })
  assert.equal(result.delivered, true, '应投递成功：' + (result.reason || ''))
  assert.equal(record.prompts.length, 1, '宿主应收到一次 prompt')
  const sent = JSON.stringify(record.prompts[0].content)
  assert.ok(sent.includes('44周'), '发出去的正文应包含新需求')
  assert.equal(record.prompts[0].sessionId, 'session-fake-1')
})

test('只有 append 没有 deliver 时，会话收不到（复现原 bug）', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '卡', requirement: '初版', now: 200 }).task
  db.prepare('UPDATE tasks SET assignment_session_id = ? WHERE task_id = ?').run('session-fake-2', created.id)

  appendRequirement(db, { taskId: created.id, text: '第二版需求', actor: 'user', now: 300 })
  /* 只写库、不投递：会话侧零记录 —— 这正是修复前的状态 */
  const delivered = db.prepare('SELECT COUNT(*) c FROM task_input_deliveries WHERE task_id = ?').get(created.id).c
  assert.equal(delivered, 0, '只 append 不会产生投递记录')
  assert.ok(listRequirements(db, created.id).length >= 2, '但需求版本确实是涨了')
})

test('会话投递失败要如实返回原因，不能假装成功', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '卡', requirement: 'x', now: 200 }).task
  db.prepare('UPDATE tasks SET assignment_session_id = ? WHERE task_id = ?').run('session-fake-3', created.id)
  appendRequirement(db, { taskId: created.id, text: '要投的内容', actor: 'user', now: 300 })

  const r = await deliverRequirement(db, ctxWith(controller({ prompts: [] }, { reject: '会话已经结束' })), {
    taskId: created.id, text: '要投的内容', now: 400
  })
  assert.equal(r.delivered, false)
  assert.ok(String(r.reason).includes('会话已经结束'), '原因要带出来')
})

test('没有绑定会话时明确提示先建会话', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '无会话卡', requirement: 'x', now: 200 }).task
  const r = await deliverRequirement(db, ctxWith(controller({ prompts: [] })), { taskId: created.id, text: 'y', now: 300 })
  assert.equal(r.delivered, false)
  assert.ok(String(r.reason).includes('还没有会话'))
})