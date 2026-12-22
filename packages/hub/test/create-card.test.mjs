import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createCardInWorkspace, findProjectForWorkspace } from '../lib/cards.js'

/* hub_create_task 的落地实现：按工作区建卡。
 * 单测守住三条：正常建卡落待办、enqueue 直接入队、项目行缺失/标题为空时如实报错。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-r-analysis',
    rootPath: path.join(os.tmpdir(), 'r-card-workspace'),
    title: 'R 分析',
    now: 100,
  })
  return { db, project }
}

test('按工作区建卡：默认落 todo，需求缺省用标题', async () => {
  const { db, project } = setup()
  const result = await createCardInWorkspace(db, {
    workspaceId: 'ws-r-analysis',
    title: '把第四周 ADL 做成表',
  })
  assert.equal(result.ok, true)
  assert.equal(result.state, 'todo')
  assert.equal(result.workspace, project.rootPath)
  assert.ok(result.taskId)

  const row = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(result.taskId)
  assert.equal(row.title, '把第四周 ADL 做成表')
  assert.equal(row.workspace_id, 'ws-r-analysis')
  assert.equal(row.project_id, project.projectId)
  assert.equal(row.state, 'todo')
  const requirement = db.prepare('SELECT text FROM requirements WHERE task_id = ? AND version = 1').get(result.taskId)
  assert.equal(requirement.text, '把第四周 ADL 做成表')
})

test('建卡时带 requirement / note / priority / enqueue', async () => {
  const { db } = setup()
  const result = await createCardInWorkspace(db, {
    workspaceId: 'ws-r-analysis',
    title: '汇总结果',
    requirement: '把三次运行的结果汇总成一张表，导出 xlsx',
    note: '数据在 ~/.dsh/dsh-r/workspace',
    priority: 3,
    enqueue: true,
  })
  assert.equal(result.ok, true)
  assert.equal(result.state, 'queued')
  const row = db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(result.taskId)
  assert.equal(row.note, '数据在 ~/.dsh/dsh-r/workspace')
  assert.equal(row.priority, 3)
  const requirement = db.prepare('SELECT text FROM requirements WHERE task_id = ? AND version = 1').get(result.taskId)
  assert.equal(requirement.text, '把三次运行的结果汇总成一张表，导出 xlsx')
})

test('标题为空 / 工作区没登记项目：返回 ok:false，不抛异常', async () => {
  const { db } = setup()
  assert.deepEqual(await createCardInWorkspace(db, { workspaceId: 'ws-r-analysis', title: '   ' }),
    { ok: false, error: '卡片标题不能为空' })
  const missing = await createCardInWorkspace(db, { workspaceId: 'ws-nope', title: '有标题' })
  assert.equal(missing.ok, false)
  assert.match(missing.error, /没有在中枢登记项目/)
  assert.equal(findProjectForWorkspace(db, 'ws-nope'), null)
})

test('项目行缺失时会先调用 sync 再重试', async () => {
  const { db, project } = setup()
  let synced = 0
  const result = await createCardInWorkspace(db, {
    workspaceId: 'ws-slow',
    title: '延迟登记的工作区',
    sync: async () => {
      synced += 1
      // sync 之后项目才出现：模拟中枢第一次接触这个工作区
      registerProject(db, { workspaceId: 'ws-slow', rootPath: project.rootPath + '-slow', title: '慢登记', now: 200 })
    },
  })
  assert.equal(synced, 1)
  assert.equal(result.ok, true)
  assert.equal(result.state, 'todo')
})