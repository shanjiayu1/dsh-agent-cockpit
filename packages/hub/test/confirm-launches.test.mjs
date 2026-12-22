import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createTask, getTask, listRequirements, enqueueTask } from '../lib/ledger.js'
import { ingestRequirement, resolvePending } from '../lib/ingress.js'

/* 落卡确认（confirm）后必须直接执行，而不是丢进待执行等人再点一次。
 * 2026-12-01 实测：看板/手机走 HTTP 的确认路由只建卡不启动，
 * 微信回编号那条（applyPendingInstruction）却会 launchTask —— 同一件事两个行为。
 * 这里锁住「新建卡」的判定：新建出来的卡必须能和 append 区分开，
 * 调用方据此决定要不要立刻启动。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-confirm', rootPath: path.join(os.tmpdir(), 'confirm-ws'), title: '确认测试', now: 100
  })
  return { db, project }
}

test('确认新建时，decision.action 不是 append（调用方据此启动）', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const ingested = ingestRequirement(db, {
    text: '落卡确认后应该直接执行',
    source: 'wechat',
    channel: 'wechat',
    sender: 'tester',
    now: 200
  })
  assert.ok(ingested.pending, '外部来源应先进入待确认')
  const pendingId = ingested.pending.id

  const result = resolvePending(db, {
    id: pendingId,
    action: 'confirm',
    projectId: project.projectId,
    now: 300
  })

  assert.ok(result.task, '确认后应建出卡')
  const action = result.decision && result.decision.action
  assert.notEqual(action, 'append', '新建不是追加，调用方必须据此走 launchTask 而不是只投递')
  const state = getTask(db, result.task.id).state
  assert.equal(state, 'queued', '确认等于已入队，可以直接 claim 启动（不是 todo 那种还要人排期）')
})

test('确认追加时，decision.action 是 append（只投递不启动）', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const existing = createTask(db, { projectId: project.projectId, title: '已有卡', requirement: '初版', now: 200 }).task
  enqueueTask(db, { taskId: existing.id, actor: 'test', now: 250 })

  const ingested = ingestRequirement(db, {
    text: '再补一条要求',
    source: 'wechat',
    channel: 'wechat',
    sender: 'tester',
    now: 300
  })
  const result = resolvePending(db, {
    id: ingested.pending.id,
    action: 'confirm',
    targetTaskId: existing.id,
    intent: 'append',
    now: 400
  })

  assert.equal(result.decision && result.decision.action, 'append', '追加的判定要保持 append')
  const reqs = listRequirements(db, existing.id)
  assert.equal(reqs.length, 2, '追加应多一版需求')
})

test('新建卡的需求就是确认的那段文本', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())

  const text = '把落卡确认框改好看点'
  const ingested = ingestRequirement(db, { text, source: 'wechat', channel: 'wechat', sender: 't', now: 200 })
  const result = resolvePending(db, { id: ingested.pending.id, action: 'confirm', projectId: project.projectId, now: 300 })

  const reqs = listRequirements(db, result.task.id)
  assert.equal(reqs.length, 1)
  assert.equal(reqs[0].text, text, '执行用的就是这段文本，启动后送进会话的也是它')
})