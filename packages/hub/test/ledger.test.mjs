import assert from 'node:assert/strict'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import {
  appendRequirement,
  cancelTask,
  claimTask,
  completeTask,
  createTask,
  enqueueTask,
  getTask,
  heartbeatTask,
  listEvents,
  releaseTask,
  sweepExpiredLeases,
  verifyTask
} from '../lib/ledger.js'

function setup(options = {}) {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: options.workspaceId || 'w1',
    rootPath: options.rootPath || 'C:\\fake\\project-a',
    now: 500
  })
  return { db, project }
}

function newQueuedTask(db, project, title = '分析 A', now = 1000) {
  const created = createTask(db, { projectId: project.projectId, title, now })
  enqueueTask(db, { taskId: created.task.id, now: now + 50 })
  return created.task.id
}

test('状态机：todo → queued → running → queued → done，会话结束不自动完成', () => {
  const { db, project } = setup()
  const created = createTask(db, { projectId: project.projectId, title: '分析 A', now: 1000 })
  assert.equal(created.task.state, 'todo')
  assert.equal(created.task.revision, 1)

  const queued = enqueueTask(db, { taskId: created.task.id, now: 1100 })
  assert.equal(queued.task.state, 'queued')

  const claimed = claimTask(db, { taskId: created.task.id, actor: 'worker-1', leaseMs: 60_000, now: 1200 })
  assert.equal(claimed.task.state, 'running')
  assert.equal(claimed.lease.fence, 1)
  assert.equal(claimed.task.revision, 3)

  const completed = completeTask(db, {
    taskId: created.task.id,
    actor: 'worker-1',
    fence: 1,
    summary: '产物已生成',
    artifacts: ['产物/报告.xlsx'],
    now: 1300
  })
  /* 四态模型：跑完一轮回到 queued（不再进 review 等人验收）。 */
  assert.equal(completed.task.state, 'queued')
  assert.equal(completed.task.revision, 4)

  const verified = verifyTask(db, { taskId: created.task.id, decision: 'pass', verifier: 'user', now: 1400 })
  assert.equal(verified.task.state, 'done')
  assert.equal(verified.task.revision, 5)

  assert.throws(
    () => appendRequirement(db, { taskId: created.task.id, text: '再改一版', now: 1500 }),
    (error) => error.code === 'TASK_CLOSED'
  )

  const events = listEvents(db, created.task.id)
  assert.deepEqual(
    events.map((event) => event.kind),
    ['create', 'enqueue', 'claim', 'complete', 'verify']
  )
  db.close()
})

test('append 追加需求版本并拒绝过期 revision', () => {
  const { db, project } = setup()
  const taskId = newQueuedTask(db, project)
  const claimed = claimTask(db, { taskId, actor: 'worker-1', now: 1200 })
  assert.equal(claimed.task.revision, 3)

  assert.throws(
    () => appendRequirement(db, { taskId, text: '旧客户端追加', expectedRevision: 2, now: 1250 }),
    (error) => error.code === 'REVISION_CONFLICT' && error.details.currentRevision === 3
  )

  const appended = appendRequirement(db, { taskId, text: '补充口径：只统计访视 1', now: 1300 })
  assert.equal(appended.requirementVersion, 2)
  assert.equal(appended.task.revision, 4)
  assert.equal(appended.task.state, 'running')
  db.close()
})

test('旧执行的迟到 complete 不能覆盖新租约（fence 校验）', () => {
  const { db, project } = setup()
  const taskId = newQueuedTask(db, project)
  claimTask(db, { taskId, actor: 'worker-1', leaseMs: 60_000, now: 1200 })
  releaseTask(db, { taskId, actor: 'worker-1', fence: 1, now: 1300 })
  const reclaimed = claimTask(db, { taskId, actor: 'worker-2', leaseMs: 60_000, now: 1400 })
  assert.equal(reclaimed.lease.fence, 2)

  assert.throws(
    () =>
      completeTask(db, {
        taskId,
        actor: 'worker-1',
        fence: 1,
        summary: '迟到的旧报告',
        now: 1500
      }),
    (error) => error.code === 'LEASE_LOST' && error.details.currentFence === 2
  )

  const current = getTask(db, taskId)
  assert.equal(current.state, 'running')
  assert.equal(current.lease.owner, 'worker-2')
  db.close()
})

test('项目级执行锁：同项目第二个任务 claim 返回 PROJECT_BUSY', () => {
  const { db, project } = setup()
  const first = newQueuedTask(db, project, '任务 1', 1000)
  const second = newQueuedTask(db, project, '任务 2', 2000)

  claimTask(db, { taskId: first, actor: 'worker-1', leaseMs: 60_000, now: 3000 })
  assert.throws(
    () => claimTask(db, { taskId: second, actor: 'worker-1', leaseMs: 60_000, now: 3100 }),
    (error) => error.code === 'PROJECT_BUSY' && error.details.taskId === first
  )

  const claimed = claimTask(db, { taskId: second, actor: 'worker-2', leaseMs: 60_000, now: 64_000 })
  assert.equal(claimed.task.state, 'running')
  assert.equal(getTask(db, first).state, 'queued')
  db.close()
})

test('租约过期回收：running → queued 并释放项目锁', () => {
  const { db, project } = setup()
  const taskId = newQueuedTask(db, project)
  claimTask(db, { taskId, actor: 'worker-1', leaseMs: 100, now: 1200 })
  assert.equal(getTask(db, taskId).state, 'running')

  assert.equal(sweepExpiredLeases(db, 1400), 1)
  const task = getTask(db, taskId)
  assert.equal(task.state, 'queued')
  assert.equal(task.lease, null)
  assert.equal(db.prepare('SELECT * FROM project_locks WHERE task_id = ?').all(taskId).length, 0)
  assert.ok(listEvents(db, taskId).some((event) => event.kind === 'lease_expired'))
  db.close()
})

test('heartbeat 必须匹配 fence 与 owner，并延长租约', () => {
  const { db, project } = setup()
  const taskId = newQueuedTask(db, project)
  claimTask(db, { taskId, actor: 'worker-1', leaseMs: 1000, now: 1200 })

  assert.throws(
    () => heartbeatTask(db, { taskId, actor: 'worker-1', fence: 99, now: 1300 }),
    (error) => error.code === 'LEASE_LOST'
  )
  assert.throws(
    () => heartbeatTask(db, { taskId, actor: 'other', fence: 1, now: 1300 }),
    (error) => error.code === 'LEASE_LOST'
  )

  const beat = heartbeatTask(db, { taskId, actor: 'worker-1', fence: 1, leaseMs: 5000, now: 1400 })
  assert.equal(beat.lease.expiresAt, 6400)
  assert.throws(
    () => claimTask(db, { taskId, actor: 'worker-2', leaseMs: 1000, now: 2000 }),
    (error) => error.code === 'LEASE_HELD'
  )
  db.close()
})

test('幂等：同 key 同请求重放，同 key 不同请求拒绝', () => {
  const { db, project } = setup()
  const taskId = newQueuedTask(db, project)

  const first = appendRequirement(db, { taskId, text: '加图', idempotencyKey: 'k1', now: 1300 })
  const replay = appendRequirement(db, { taskId, text: '加图', idempotencyKey: 'k1', now: 1400 })
  assert.equal(replay.replayed, true)
  assert.equal(replay.requirementVersion, first.requirementVersion)
  assert.equal(getTask(db, taskId).requirementVersion, 2)

  assert.throws(
    () => appendRequirement(db, { taskId, text: '另一种要求', idempotencyKey: 'k1', now: 1500 }),
    (error) => error.code === 'IDEMPOTENCY_MISMATCH'
  )
  db.close()
})

test('取消后回到 queued 并标记 stopped，旧执行提交被拒绝', () => {
  const { db, project } = setup()
  const taskId = newQueuedTask(db, project)
  claimTask(db, { taskId, actor: 'worker-1', now: 1200 })
  cancelTask(db, { taskId, actor: 'user', reason: '需求撤销', now: 1300 })
  /* 四态模型：取消不是终态，卡回到 queued 并打 stopped 标记，可继续追问。 */
  const cancelled = getTask(db, taskId)
  assert.equal(cancelled.state, 'queued')
  assert.equal(cancelled.endReason, 'stopped')

  assert.throws(
    () => completeTask(db, { taskId, actor: 'worker-1', fence: 1, summary: '完成后才发现被取消', now: 1400 }),
    (error) => error.code === 'INVALID_TRANSITION'
  )
  db.close()
})

test('验收驳回回到 todo，可重新入队', () => {
  const { db, project } = setup()
  const taskId = newQueuedTask(db, project)
  claimTask(db, { taskId, actor: 'worker-1', now: 1200 })
  completeTask(db, { taskId, actor: 'worker-1', fence: 1, summary: '初稿', now: 1300 })
  const rejected = verifyTask(db, { taskId, decision: 'reject', verifier: 'user', note: '口径不对', now: 1400 })
  assert.equal(rejected.task.state, 'todo')

  const requeued = enqueueTask(db, { taskId, now: 1500 })
  assert.equal(requeued.task.state, 'queued')
  db.close()
})
