import test from 'node:test'
import assert from 'node:assert/strict'
import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { activeAssignment, latestAssignment } from '../lib/assignments.js'
import { createTask, claimTask, acknowledgeTaskInput, appendRequirement, getTask, releaseTask,
  settleObservedExecution, sweepExpiredLeases } from '../lib/ledger.js'
import { ExecutionMonitor } from '../lib/execution-leases.js'
import { projectBoard } from '../lib/board.js'

function fixture(t, accepted = true) {
  const db = openHubDb()
  const p = registerProject(db, { workspaceId: 'w', rootPath: 'C:\\fake\\monitor', now: 100 })
  const task = createTask(db, { projectId: p.projectId, title: '会话执行', enqueue: true, now: 200 }).task
  const claim = claimTask(db, { taskId: task.id, actor: 'board:window', sessionId: 's', now: 1000 })
  if (accepted) acknowledgeTaskInput(db, { taskId: task.id, assignmentId: claim.assignment.id, fence: claim.task.fence, actor: 'board:window', requirementVersion: 1, now: 3000 })
  const runtime = { now: 40000, state: { cursor: 10, active: true, running: false, pendingInput: [], queue: [] }, activity: [],
    agent: { status: 'idle', whenIdle: () => Promise.resolve() },
    events: [{ type: 'user/message', seq: 8, time: 2000, data: { content: [{ type: 'text', text: '继续处理' }] } },
      { type: 'turn/end', seq: 9, time: 4000, data: { kind: 'completed' } }] }
  const ctx = { agents: { get: () => runtime.agent }, sessionController: {
    async state(_request, signal) { signal.throwIfAborted(); if (runtime.error) throw runtime.error; return { ...runtime.state } },
    async events(_request, signal) { signal.throwIfAborted(); return { cursor: runtime.state.cursor, records: runtime.events.map(event => ({ type: 'event', event })) } }
  }, waterfall: async (_event, _request, next) => { await next(); if (runtime.activityError) throw runtime.activityError; return runtime.activity } }
  const monitor = new ExecutionMonitor({ db, ctx, now: () => runtime.now, timeoutMs: 100 })
  t.after(async () => { await monitor.close(); db.close() })
  return { db, p, task, claim, runtime, ctx, monitor }
}

test('宿主连续确认空闲并无后台活动，自动结束执行轮次、释放锁，但不验收完成', async t => {
  const { db, p, task, runtime, monitor } = fixture(t)
  const first = await monitor.run()
  assert.equal(first.observations[0].status, 'idle')
  assert.equal(getTask(db, task.id).state, 'running')
  runtime.now = 71000
  const result = await monitor.run()
  assert.equal(result.observations[0].status, 'released')
  /* 四态模型：本轮收尾即回 queued（不再停在 idle 等下一轮）。 */
  assert.equal(getTask(db, task.id).state, 'queued')
  assert.equal(getTask(db, task.id).lease, null)
  assert.equal(latestAssignment(db, task.id).state, 'ended')
  assert.equal(latestAssignment(db, task.id).endedReason, 'host-quiescent')
  assert.equal(db.prepare('SELECT COUNT(*) n FROM project_locks').get().n, 0)
  assert.equal(db.prepare("SELECT COUNT(*) n FROM task_events WHERE kind='verify'").get().n, 0)
  const other = createTask(db, { projectId: p.projectId, title: '其他任务', enqueue: true, now: 72000 }).task
  assert.equal(claimTask(db, { taskId: other.id, actor: 'worker', now: 73000 }).task.state, 'running')
})

for (const pending of ['approval', 'question']) test(`等待${pending}不会误释放，界面显示待确认`, async t => {
  const { db, task, runtime, monitor } = fixture(t)
  runtime.state.pendingInput = [pending]
  await monitor.run()
  runtime.now = 400000
  const result = await monitor.run()
  assert.equal(result.observations[0].status, 'input-required')
  assert.equal(getTask(db, task.id).state, 'running')
  assert.ok(getTask(db, task.id).lease.expiresAt > runtime.now)
  const card = projectBoard(db).board.columns.flatMap(c => c.cards).find(c => c.id === task.id)
  assert.equal(card.executionStatus, 'input-required')
})

test('native 空闲但终端或 ACP 后台仍运行时保留并续租', async t => {
  const { db, task, runtime, monitor } = fixture(t)
  runtime.activity = [{ kind: 'terminal' }]
  await monitor.run()
  runtime.now = 400000
  const result = await monitor.run()
  assert.equal(result.observations[0].status, 'background')
  assert.equal(getTask(db, task.id).state, 'running')
  assert.ok(getTask(db, task.id).lease.expiresAt > runtime.now)
})

test('running 与排队输入各自保护执行，不依赖浏览器心跳', async t => {
  const { db, task, runtime, monitor } = fixture(t)
  runtime.state.running = true
  await monitor.run()
  runtime.state.running = false
  runtime.state.queue = [{ id: 'next' }]
  runtime.now = 400000
  await monitor.run()
  assert.equal(getTask(db, task.id).state, 'running')
  assert.ok(getTask(db, task.id).lease.expiresAt > runtime.now)
})

test('未知状态与后台查询失败不产生虚假续租，也不能被另一张卡抢锁', async t => {
  const { db, p, task, claim, runtime, monitor } = fixture(t)
  runtime.activityError = new Error('activity unavailable')
  await monitor.run()
  runtime.now = claim.lease.expiresAt + 1000
  await monitor.run()
  sweepExpiredLeases(db, runtime.now)
  assert.equal(getTask(db, task.id).lease.expiresAt, claim.lease.expiresAt)
  assert.equal(getTask(db, task.id).state, 'running')
  const other = createTask(db, { projectId: p.projectId, title: '其他任务', enqueue: true, now: runtime.now }).task
  assert.throws(() => claimTask(db, { taskId: other.id, actor: 'worker', now: runtime.now }), { code: 'PROJECT_BUSY' })
  assert.ok(db.prepare('SELECT * FROM project_locks WHERE task_id=?').get(task.id))
})

test('请求未投递且会话持续空闲，超过启动宽限才回 queued，要求保留且不增加失败次数', async t => {
  const { db, task, runtime, monitor } = fixture(t, false)
  runtime.events = []
  await monitor.run()
  runtime.now = 71000
  await monitor.run()
  assert.equal(getTask(db, task.id).state, 'running')
  runtime.now = 130000
  await monitor.run()
  assert.equal(getTask(db, task.id).state, 'queued')
  assert.equal(getTask(db, task.id).requirementVersion, 1)
  assert.equal(getTask(db, task.id).retryCount, 0)
})

test('明确 session/not-found 且没有 Agent 或后台活动才回收丢失会话', async t => {
  const { db, task, runtime, monitor } = fixture(t)
  runtime.agent = undefined
  runtime.error = Object.assign(new Error('missing'), { code: 'session/not-found' })
  runtime.now = 130000
  await monitor.run()
  runtime.now = 161000
  await monitor.run()
  assert.equal(getTask(db, task.id).state, 'queued')
})

test('普通状态读取错误不能误当作会话不存在', async t => {
  const { db, task, runtime, monitor } = fixture(t)
  runtime.agent = undefined
  runtime.error = new Error('network down')
  runtime.now = 130000
  await monitor.run()
  runtime.now = 161000
  await monitor.run()
  assert.equal(getTask(db, task.id).state, 'running')
})

test('观察期间追加的新要求不会被假定已处理，释放后仍 queued', async t => {
  const { db, task, runtime, monitor } = fixture(t)
  await monitor.run()
  appendRequirement(db, { taskId: task.id, text: '尚未送达的新要求', now: 50000 })
  runtime.now = 81000
  await monitor.run()
  assert.equal(getTask(db, task.id).state, 'queued')
  assert.equal(getTask(db, task.id).requirementVersion, 2)
})

test('旧 fence 的观察不能结束后续派工', t => {
  const { db, task, claim } = fixture(t)
  releaseTask(db, { taskId: task.id, actor: claim.assignment.owner, fence: claim.task.fence, now: 4000 })
  const next = claimTask(db, { taskId: task.id, actor: 'board:next', sessionId: 's', now: 5000 })
  assert.throws(() => settleObservedExecution(db, { taskId: task.id, assignmentId: claim.assignment.id,
    actor: claim.assignment.owner, fence: claim.task.fence, sessionId: 's', requirementVersion: 1, deliveredVersion: 1, now: 6000 }), { code: 'LEASE_LOST' })
  assert.equal(activeAssignment(db, task.id).id, next.assignment.id)
})

test('释放前出现新后台活动就停止回收，不能仅凭之前的 idle', async t => {
  const { db, task, runtime, ctx, monitor } = fixture(t)
  await monitor.run()
  let activityReads = 0
  ctx.waterfall = async () => (++activityReads >= 2 ? [{ kind: 'background-job' }] : [])
  runtime.now = 71000
  await monitor.run()
  assert.equal(getTask(db, task.id).state, 'running')
})

test('卡住的状态接口有硬超时，关闭时不向已关闭数据库写入', async t => {
  const { db, task, ctx, monitor } = fixture(t)
  ctx.sessionController.state = () => new Promise(() => {})
  const result = await monitor.run()
  assert.equal(result.observations[0].status, 'unknown')
  assert.equal(getTask(db, task.id).state, 'running')
  const pending = monitor.run()
  await monitor.close()
  await pending
})

test('没有页面回执时也可用持久化用户消息和回合结束核实投递，不需在要求正文加版本提示', async t => {
  const { db, task, runtime, monitor } = fixture(t, false)
  const initial = db.prepare('SELECT text FROM requirements WHERE task_id=? AND version=1').get(task.id).text
  runtime.events[0].data.content[0].text = initial
  await monitor.run()
  runtime.now = 71000
  await monitor.run()
  /* 四态模型：宿主确认空闲后本轮收尾，卡回 queued（不再停在 idle）。 */
  assert.equal(getTask(db, task.id).state, 'queued')
})
