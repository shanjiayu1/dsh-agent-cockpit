import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { getIngressModel, setIngressModel } from '../lib/attribution.js'
import { createTask, getTask } from '../lib/ledger.js'

/* 中枢输入框的「模型 + 推理强度」要落到卡片上，启动时由 launcher 交给宿主。
 * 2026-12-02 之前：card_meta.modelEffort 这个字段一直存在但没人写，
 * 中枢新建的卡一律跑模型的默认档位，界面上也无处可选。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-effort', rootPath: path.join(os.tmpdir(), 'effort-ws'), title: '强度测试', now: 100
  })
  return { db, project }
}

test('界面上选的强度会被记住，并能读回来', (t) => {
  const { db } = setup()
  t.after(() => db.close())

  const saved = setIngressModel(db, { provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash', effort: 'max' })
  assert.equal(saved.effort, 'max', '保存结果要带回强度')
  const read = getIngressModel(db)
  assert.equal(read.provider, 'qwen-token-plan-cn')
  assert.equal(read.model, 'deepseek-v4.1-flash')
  assert.equal(read.effort, 'max', '读回来也要有强度')
})

test('非法强度被丢掉，不会写进库传去 LLM', (t) => {
  const { db } = setup()
  t.after(() => db.close())

  /* 注意 off 是合法档位，这里只测真正的脏值。 */
  const saved = setIngressModel(db, { provider: 'p', model: 'm', effort: 'ultra' })
  assert.equal(saved.effort, undefined, '未知档位不该被保存')
  const read = getIngressModel(db)
  assert.equal(read.effort, undefined)
  assert.equal(read.provider, 'p')
})

test('off 是合法档位，不能被当成空值吃掉', (t) => {
  const { db } = setup()
  t.after(() => db.close())

  setIngressModel(db, { provider: 'p', model: 'm', effort: 'off' })
  assert.equal(getIngressModel(db).effort, 'off', 'off 表示不思考，是真实选择')
})

test('清空模型时强度一起清掉', (t) => {
  const { db } = setup()
  t.after(() => db.close())

  setIngressModel(db, { provider: 'p', model: 'm', effort: 'high' })
  const cleared = setIngressModel(db, { provider: '', model: '' })
  assert.equal(cleared, null, '清空后返回 null')
  assert.equal(getIngressModel(db), null, '整套选择都没了')
})

test('卡片能记下推理强度，启动时读得到', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const created = createTask(db, {
    projectId: project.projectId,
    title: '带强度的卡',
    requirement: '做事',
    modelProvider: 'qwen-token-plan-cn',
    modelId: 'deepseek-v4.1-flash',
    modelEffort: 'low',
    now: 200
  }).task

  const row = getTask(db, created.id)
  const meta = JSON.parse(
    db.prepare('SELECT card_meta FROM tasks WHERE task_id = ?').get(created.id).card_meta || '{}'
  )
  assert.equal(meta.modelProvider, 'qwen-token-plan-cn')
  assert.equal(meta.modelId, 'deepseek-v4.1-flash')
  assert.equal(meta.modelEffort, 'low', '强度必须真的写进 card_meta，否则启动时读不到')
  assert.ok(row, '卡建出来了')
})

test('不传强度时卡片里不出现该字段（跟随模型默认）', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const created = createTask(db, {
    projectId: project.projectId,
    title: '默认强度',
    requirement: '做事',
    modelProvider: 'p',
    modelId: 'm',
    now: 300
  }).task
  const meta = JSON.parse(
    db.prepare('SELECT card_meta FROM tasks WHERE task_id = ?').get(created.id).card_meta || '{}'
  )
  assert.equal(meta.modelEffort, undefined, '没选强度就不该写空串进去')
})