import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createTask } from '../lib/ledger.js'
import { ingestRequirement, interpretPendingInstruction, listPending, resolvePending } from '../lib/ingress.js'

/* 允许不背编号，直接说「把这条放到 X 下新建任务」「追加到数据分析报告」。
 * 难点不是认出指令，而是**别把新需求误当成安排旧项**：
 * 一句「在MG研究数据里新建脚本分析风险表」如果被当成归属指令，
 * 待确认项的原文会被搬过去，而用户真正想说的话被丢掉。 */

function setup() {
  const db = openHubDb()
  const mg = registerProject(db, {
    workspaceId: 'ws-mg',
    rootPath: path.join(os.tmpdir(), 'nl-261023MG研究数据'),
    title: '261023MG研究数据',
    now: 100
  })
  const report = createTask(db, { projectId: mg.projectId, title: '数据分析报告', now: 110 }).task
  const other = registerProject(db, {
    workspaceId: 'ws-other',
    rootPath: path.join(os.tmpdir(), 'nl-论文撰写'),
    title: '论文撰写',
    now: 100
  })
  return { db, mg, report, other }
}

function queuePending(db, project) {
  try {
    ingestRequirement(db, {
      channel: 'wechat',
      text: '这个基线ADL怎么会是0，两个风险表再核对一下',
      sender: '鸿创 华西公卫',
      attribution: { action: 'new', projectId: project.projectId, confidence: 0.3, reason: '低置信' },
      now: 1000
    })
  } catch (error) {
    assert.equal(error.code, 'WORKSPACE_AMBIGUOUS')
  }
  const listed = listPending(db, { status: 'pending' })
  assert.ok(listed.pending.length >= 1)
  return listed.pending[0]
}

function interpret(db, text) {
  return interpretPendingInstruction(db, { source: 'wechat', sender: '鸿创 华西公卫', text, now: 2000 })
}

test('「放到 X 下新建」认出工作区并指向新建', (t) => {
  const { db, mg } = setup()
  t.after(() => db.close())
  queuePending(db, mg)
  const plan = interpret(db, '在261023MG研究数据下面新建任务')
  assert.ok(plan, '应识别为归属指令')
  assert.equal(plan.action, 'plan')
  assert.equal(plan.kind, 'project')
  assert.equal(plan.projectId, mg.projectId)
})

test('「追加到数据分析报告」认出具体卡片', (t) => {
  const { db, mg, report } = setup()
  t.after(() => db.close())
  queuePending(db, mg)
  const plan = interpret(db, '把这条追加到数据分析报告')
  assert.ok(plan)
  assert.equal(plan.action, 'plan')
  assert.equal(plan.kind, 'task')
  assert.equal(plan.taskId, report.id)
})

test('认不出工作区时返回 ask，好让上层重发选项卡', (t) => {
  const { db, mg } = setup()
  t.after(() => db.close())
  queuePending(db, mg)
  const plan = interpret(db, '把这条放到别的工作区去')
  assert.ok(plan, '仍应识别成指令（有动词、无正文）')
  assert.equal(plan.action, 'ask', '认不出就要选项，不能瞎猜')
  assert.ok(plan.reason)
})

test('带正文的新需求不能被当成归属指令', (t) => {
  const { db, mg } = setup()
  t.after(() => db.close())
  queuePending(db, mg)
  const cases = [
    '在261023MG研究数据里新建一个脚本分析风险表',
    '追加到数据分析报告里那个置信区间的问题再算一遍',
    '把这个基线ADL为0的情况新建一个核查任务处理一下'
  ]
  for (const text of cases) {
    assert.equal(interpret(db, text), null, `不该抢：「${text}」`)
  }
})

test('没有待确认项时不认任何指令', (t) => {
  const { db } = setup()
  t.after(() => db.close())
  assert.equal(interpret(db, '在261023MG研究数据下面新建任务'), null)
})

test('认出的 plan 能真的落卡', (t) => {
  const { db, mg } = setup()
  t.after(() => db.close())
  const pending = queuePending(db, mg)
  const plan = interpret(db, '在261023MG研究数据下面新建任务')
  const before = db.prepare('SELECT COUNT(*) c FROM tasks').get().c
  const result = resolvePending(db, {
    id: plan.pendingId,
    action: 'confirm',
    projectId: plan.projectId,
    now: 3000
  })
  assert.ok(result.task && result.task.id, '应建出卡片')
  assert.equal(db.prepare('SELECT COUNT(*) c FROM tasks').get().c, before + 1)
  const row = db.prepare('SELECT status FROM ingress_pending WHERE pending_id = ?').get(pending.id)
  assert.equal(row.status, 'resolved')
})

test('没有放置动词的短句不算指令', (t) => {
  const { db, mg } = setup()
  t.after(() => db.close())
  queuePending(db, mg)
  for (const text of ['261023MG研究数据', '数据分析报告', '好的']) {
    assert.equal(interpret(db, text), null, `「${text}」不该被当成指令`)
  }
})

/* ── 追问：只把话送进那张卡的会话，不建卡、不新增需求版本 ───────────── */

test('「追问到数据分析报告」认成 ask 而不是追加', (t) => {
  const { db, mg, report } = setup()
  t.after(() => db.close())
  queuePending(db, mg)
  const plan = interpret(db, '把这条追问到数据分析报告')
  assert.ok(plan, '应识别为指令')
  assert.equal(plan.action, 'plan')
  assert.equal(plan.kind, 'task')
  assert.equal(plan.intent, 'ask', '追问不能当成追加')
  assert.equal(plan.taskId, report.id)
})

test('只说「追问这条」时默认候选里唯一那张卡', (t) => {
  const db = openHubDb()
  t.after(() => db.close())
  const mg = registerProject(db, {
    workspaceId: 'ws-only',
    rootPath: path.join(os.tmpdir(), 'nl-only'),
    title: '261023MG研究数据',
    now: 100
  })
  const report = createTask(db, { projectId: mg.projectId, title: '数据分析报告', now: 110 }).task
  /* 手工造一条只有一张卡候选的待确认，避免别的候选干扰 */
  db.prepare(`INSERT INTO ingress_pending(source, external_id, request_hash, text, sender, candidates, reason, status, created_at)
    VALUES('wechat','only-ask','','这个基线ADL怎么会是0','鸿创 华西公卫',?,'low-confidence','pending',?)`)
    .run(JSON.stringify([{ kind: 'task', projectId: mg.projectId, workspaceId: mg.workspaceId, taskId: report.id, intent: 'append', title: '追加到：数据分析报告', rootPath: '', score: 0.2 }]), 2000)
  const plan = interpret(db, '追问这条')
  assert.ok(plan)
  assert.equal(plan.intent, 'ask')
  assert.equal(plan.taskId, report.id)
})

test('ask 收尾不建卡、不加需求版本、不留驳回', (t) => {
  const { db, mg, report } = setup()
  t.after(() => db.close())
  const pending = queuePending(db, mg)
  const plan = interpret(db, '把这条追问到数据分析报告')
  const tasksBefore = db.prepare('SELECT COUNT(*) c FROM tasks').get().c
  const versionBefore = db.prepare('SELECT requirement_version v FROM tasks WHERE task_id = ?').get(report.id).v
  const reqBefore = db.prepare('SELECT COUNT(*) c FROM requirements WHERE task_id = ?').get(report.id).c

  const closed = resolvePending(db, {
    id: plan.pendingId,
    action: 'ask',
    targetTaskId: plan.taskId,
    note: '微信追问',
    now: 3000
  })
  assert.equal(db.prepare('SELECT COUNT(*) c FROM tasks').get().c, tasksBefore, '不应新建卡片')
  assert.equal(db.prepare('SELECT requirement_version v FROM tasks WHERE task_id = ?').get(report.id).v, versionBefore, '需求版本不应变')
  assert.equal(db.prepare('SELECT COUNT(*) c FROM requirements WHERE task_id = ?').get(report.id).c, reqBefore, '不应新增需求记录')
  assert.equal(closed.decision.action, 'ask')

  const row = db.prepare('SELECT status, task_id FROM ingress_pending WHERE pending_id = ?').get(pending.id)
  assert.equal(row.status, 'resolved')
  assert.equal(row.task_id, report.id)

  /* 归口历史记成 confirm（人确认过的追问），不是 rejected */
  const at = db.prepare("SELECT decided_by, task_id FROM ingress_attributions WHERE pending_id = ?").get(pending.id)
  assert.equal(at.decided_by, 'confirm')
  assert.equal(at.task_id, report.id)
})