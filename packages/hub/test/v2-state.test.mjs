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
  sweepExpiredLeases,
  verifyTask
} from '../lib/ledger.js'
import { classifyStage } from '../lib/stage.js'

function setup(options = {}) {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: options.workspaceId || 'w1',
    rootPath: options.rootPath || 'C:\\fake\\project-a',
    now: 500
  })
  return { db, project }
}

function queuedTask(db, project, patch = {}) {
  const created = createTask(db, { projectId: project.projectId, title: '分析 A', now: 1000, ...patch })
  enqueueTask(db, { taskId: created.task.id, now: 1050 })
  return created.task.id
}

/* 四态模型（2026-11-22）：todo / queued / running / done。
 * 验收（review）、两轮之间（idle）、等人（waiting）、失败（failed）、
 * 串联阻塞（blocked）、放弃（dropped）与终止（cancelled）全部取消。
 * 跑完一轮一律回到 queued，done 只由人工归档进入。 */

test('报告类型化：progress / waiting / ready 一律回到 queued', () => {
  const { db, project } = setup()
  const taskId = queuedTask(db, project)

  for (const [index, report] of ['progress', 'waiting', 'ready'].entries()) {
    // 每轮重新 claim：上一轮报告完卡已回到 queued，租约也释放了。
    const round = claimTask(db, { taskId, actor: 'worker-1', leaseMs: 60_000, now: 1100 + index * 100 })
    const done = completeTask(db, {
      taskId,
      actor: 'worker-1',
      fence: round.task.fence,
      report,
      summary: `报告 ${report}`,
      now: 1150 + index * 100
    })
    assert.equal(done.task.state, 'queued', `${report} 应回到 queued`)
    assert.equal(classifyStage({ state: done.task.state }).stage, 'working')
    assert.equal(done.task.lease, null, `${report} 后租约应释放`)
  }

  // 跑完一轮后追加要求仍然可用，且需求版本递增。
  const appended = appendRequirement(db, { taskId, text: '补充口径', now: 1500 })
  assert.equal(appended.task.state, 'queued')
  assert.equal(appended.task.requirementVersion, 2)
  db.close()
})

test('报告类型化：blocked / failed 不占状态位，卡仍在 queued', () => {
  const { db, project } = setup()
  const taskId = queuedTask(db, project)
  const claimed = claimTask(db, { taskId, actor: 'worker-1', leaseMs: 60_000, now: 1100 })

  const blocked = completeTask(db, {
    taskId,
    actor: 'worker-1',
    fence: claimed.task.fence,
    report: 'blocked',
    reasonText: '缺少上游数据',
    now: 1200
  })
  assert.equal(blocked.task.state, 'queued')
  assert.equal(blocked.task.endReason, 'blocked')
  // 阻塞事实记在 endReason 上，不再有 waitingKind 这类状态细分。
  assert.equal(blocked.task.waitingKind, null)

  // 追加要求即可继续，不需要先「解除等待」。
  const resumed = appendRequirement(db, { taskId, text: '上游数据已补', now: 1300 })
  assert.equal(resumed.task.state, 'queued')
  assert.equal(resumed.task.endReason, null)
  db.close()
})

test('dropped 报告直接归档为 done，且必须带原因', () => {
  const { db, project } = setup()
  const taskId = queuedTask(db, project)
  const claimed = claimTask(db, { taskId, actor: 'worker-1', leaseMs: 60_000, now: 1100 })

  assert.throws(
    () => completeTask(db, { taskId, actor: 'worker-1', fence: claimed.task.fence, report: 'dropped', now: 1200 }),
    (error) => error.code === 'DROP_REASON_REQUIRED'
  )

  const dropped = completeTask(db, {
    taskId,
    actor: 'worker-1',
    fence: claimed.task.fence,
    report: 'dropped',
    reasonText: '需求被撤销',
    now: 1200
  })
  assert.equal(dropped.task.state, 'done')
  assert.equal(dropped.task.endReason, '需求被撤销')
  assert.equal(classifyStage({ state: 'done' }).stage, 'ended')
  assert.throws(
    () => appendRequirement(db, { taskId, text: '再改一下', now: 1300 }),
    (error) => error.code === 'TASK_CLOSED'
  )
  db.close()
})

test('租约连续过期：每次都回到 queued，不再落 failed', () => {
  const { db, project } = setup()
  const taskId = queuedTask(db, project)

  for (let round = 1; round <= 3; round += 1) {
    claimTask(db, { taskId, actor: `worker-${round}`, leaseMs: 1000, now: 2000 + (round - 1) * 5000 })
    const reclaimed = sweepExpiredLeases(db, 2000 + (round - 1) * 5000 + 2000)
    assert.equal(reclaimed, 1)
    const task = getTask(db, taskId)
    assert.equal(task.retryCount, round)
    // 四态模型下没有 failed 态：过期回收一律回 queued，等人决定继续还是归档。
    assert.equal(task.state, 'queued')
    if (round <= 2) {
      assert.equal(task.failureKind, null)
    } else {
      // 重试预算耗尽只打标记（供人判断），状态仍是 queued。
      assert.equal(task.failureKind, 'unavailable')
      assert.equal(task.endReason, 'lease-expired')
    }
  }
  db.close()
})

test('同需求线串行：上一任务 running 时，同线第二张卡 claim 返回 THREAD_BUSY', () => {
  const { db, project } = setup()
  const first = queuedTask(db, project, { title: '第一条', sourceRef: 'thread-1' })
  const second = queuedTask(db, project, { title: '第二条', sourceRef: 'thread-1' })

  const claimed = claimTask(db, { taskId: first, actor: 'worker-1', leaseMs: 60_000, now: 2000 })
  assert.throws(
    () => claimTask(db, { taskId: second, actor: 'worker-2', leaseMs: 60_000, now: 2100 }),
    (error) => error.code === 'THREAD_BUSY'
  )

  // 第一张跑完回到 queued：这一轮结束了，这条线该放开。
  completeTask(db, {
    taskId: first,
    actor: 'worker-1',
    fence: claimed.task.fence,
    report: 'ready',
    summary: '第一轮完成',
    now: 2400
  })
  const secondClaim = claimTask(db, { taskId: second, actor: 'worker-2', leaseMs: 60_000, now: 2500 })
  assert.equal(secondClaim.task.state, 'running')
  db.close()
})

test('终止：卡回 queued 并标 stopped，可继续追问；归档后拒绝追问', () => {
  const { db, project } = setup()
  const taskId = queuedTask(db, project)
  const claimed = claimTask(db, { taskId, actor: 'worker-1', leaseMs: 60_000, now: 1100 })

  cancelTask(db, { taskId, actor: 'user', reason: 'user-stop', now: 1200 })
  const stopped = getTask(db, taskId)
  assert.equal(stopped.state, 'queued')
  assert.equal(stopped.endReason, 'stopped')
  // 会话已停，租约必须清掉，否则这张卡再也 claim 不到。
  assert.equal(stopped.lease, null)

  const resumed = appendRequirement(db, { taskId, text: '继续做', now: 1300 })
  assert.equal(resumed.task.state, 'queued')
  assert.equal(resumed.task.endReason, null)
  assert.equal(resumed.task.requirementVersion, 2)

  verifyTask(db, { taskId, decision: 'pass', verifier: 'user', now: 1400 })
  assert.equal(getTask(db, taskId).state, 'done')
  assert.throws(
    () => appendRequirement(db, { taskId, text: '还想改', now: 1500 }),
    (error) => error.code === 'TASK_CLOSED'
  )
  db.close()
})
