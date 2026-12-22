import assert from 'node:assert/strict'
import test from 'node:test'

import {
  activeAssignment,
  getAssignment,
  latestAssignment,
  listAssignments,
  recordDeliveryFailure,
  recoverStaleAssignments
} from '../lib/assignments.js'
import { importLegacyBoard, projectBoard } from '../lib/board.js'
import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import {
  claimTask,
  completeTask,
  createTask,
  enqueueTask,
  getTask,
  moveToColumn,
  verifyTask
} from '../lib/ledger.js'

function setup() {
  const db = openHubDb()
  const project = registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a', now: 500 })
  const other = registerProject(db, { workspaceId: 'w2', rootPath: 'C:\\fake\\project-b', now: 500 })
  return { db, project, other }
}

function queuedTask(db, projectId, title = '分析 A', now = 1000) {
  const created = createTask(db, { projectId, title, now })
  enqueueTask(db, { taskId: created.task.id, now: now + 50 })
  return created.task.id
}

test('claim 开一轮派工：会话落在 assignments 上，过渡列同步回填', () => {
  const { db, project, other } = setup()
  const taskId = queuedTask(db, project.projectId)
  const claimed = claimTask(db, { taskId, actor: 'worker-1', sessionId: 'sess-1', leaseMs: 60_000, now: 1200 })

  assert.equal(claimed.assignment.seq, 1)
  assert.equal(claimed.assignment.state, 'running')
  assert.equal(claimed.assignment.sessionId, 'sess-1')
  assert.equal(claimed.assignment.fence, 1)
  assert.equal(claimed.assignment.taskId, taskId)
  assert.equal(activeAssignment(db, taskId).id, claimed.assignment.id)
  // 过渡期回填：旧列仍读得到（v3 删除）
  assert.equal(getTask(db, taskId).assignmentSessionId, 'sess-1')

  // 没有 session 的 claim 开 pending 轮
  const second = queuedTask(db, other.projectId, '分析 B')
  const claimedWithoutSession = claimTask(db, { taskId: second, actor: 'worker-2', now: 1200 })
  assert.equal(claimedWithoutSession.assignment.state, 'pending')
  assert.equal(claimedWithoutSession.assignment.sessionId, null)
  db.close()
})

test('ready 报告：append-only 落库并结束本轮，任务进 review', () => {
  const { db, project } = setup()
  const taskId = queuedTask(db, project.projectId)
  const claimed = claimTask(db, { taskId, actor: 'worker-1', sessionId: 'sess-1', leaseMs: 60_000, now: 1200 })

  const completed = completeTask(db, {
    taskId,
    actor: 'worker-1',
    fence: claimed.task.fence,
    report: 'ready',
    summary: '产物已生成',
    artifacts: ['产物/报告.xlsx'],
    evidence: [{ kind: 'log', text: 'run ok' }],
    now: 1300
  })

  /* 四态模型：ready 报告后卡回到 queued（不再进 review 等验收）。 */
  assert.equal(completed.task.state, 'queued')
  assert.equal(completed.report.state, 'ready')
  assert.equal(completed.assignment.state, 'ended')
  assert.equal(completed.assignment.endedReason, 'report:ready')
  assert.equal(completed.assignment.report.state, 'ready')
  assert.equal(completed.assignment.report.summary, '产物已生成')

  const rows = db.prepare('SELECT * FROM assignment_reports WHERE task_id = ?').all(taskId)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].assignment_id, claimed.assignment.id)
  assert.deepEqual(JSON.parse(rows[0].payload).artifacts, ['产物/报告.xlsx'])

  const verified = verifyTask(db, { taskId, decision: 'pass', verifier: 'user', now: 1400 })
  assert.equal(verified.task.state, 'done')
  // 已结束的轮次不会被验收重复收尾
  assert.equal(latestAssignment(db, taskId).state, 'ended')
  db.close()
})

test('每轮报告都收尾：progress / ready 一律回 queued，需重新 claim 才能继续', () => {
  const { db, project } = setup()
  const taskId = queuedTask(db, project.projectId)
  const claimed = claimTask(db, { taskId, actor: 'worker-1', sessionId: 'sess-1', leaseMs: 60_000, now: 1200 })

  const progress = completeTask(db, {
    taskId,
    actor: 'worker-1',
    fence: claimed.task.fence,
    report: 'progress',
    summary: '跑了一半',
    now: 1300
  })
  /* 四态模型：progress / waiting / ready 都是「本轮结束」，卡一律回 queued。
   * 以前 progress/waiting 保持本轮开着（idle），现在每轮都收尾，靠重新 claim 继续。 */
  assert.equal(progress.task.state, 'queued')
  assert.equal(progress.assignment.state, 'ended')
  // 本轮已收尾，就没有「未结束的派工」了。
  assert.equal(activeAssignment(db, taskId), null)

  // 第二轮必须重新 claim：上一轮的 fence 已经作废。
  const second = claimTask(db, { taskId, actor: 'worker-1', sessionId: 'sess-1', leaseMs: 60_000, now: 1350 })
  const ready = completeTask(db, {
    taskId,
    actor: 'worker-1',
    fence: second.task.fence,
    report: 'ready',
    summary: '完成',
    now: 1400
  })
  assert.equal(ready.task.state, 'queued')
  assert.equal(ready.assignment.state, 'ended')
  assert.equal(activeAssignment(db, taskId), null)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assignment_reports WHERE task_id = ?').get(taskId).n, 2)
  db.close()
})

test('显式 assignmentId 必须属于该任务，否则 ASSIGNMENT_MISMATCH', () => {
  const { db, project, other } = setup()
  const taskId = queuedTask(db, project.projectId)
  const otherTaskId = queuedTask(db, other.projectId, '分析 B')
  const mine = claimTask(db, { taskId, actor: 'worker-1', leaseMs: 60_000, now: 1200 })
  const theirs = claimTask(db, { taskId: otherTaskId, actor: 'worker-2', leaseMs: 60_000, now: 1200 })

  assert.throws(
    () =>
      completeTask(db, {
        taskId,
        actor: 'worker-1',
        fence: mine.task.fence,
        assignmentId: theirs.assignment.id,
        report: 'ready',
        now: 1300
      }),
    (error) => error.code === 'ASSIGNMENT_MISMATCH'
  )
  db.close()
})

test('投递失败只记在派工上，不占任务状态', () => {
  const { db, project } = setup()
  const taskId = queuedTask(db, project.projectId)
  const claimed = claimTask(db, { taskId, actor: 'worker-1', sessionId: 'sess-1', leaseMs: 60_000, now: 1200 })

  recordDeliveryFailure(db, { assignmentId: claimed.assignment.id, error: 'wechat send failed', now: 1250 })
  assert.equal(getAssignment(db, claimed.assignment.id).delivery.error, 'wechat send failed')
  assert.equal(getTask(db, taskId).state, 'running')
  db.close()
})

test('重启恢复：running 派工但任务已不在 running → ended(host-restart) 并清过渡列', () => {
  const { db, project } = setup()
  const taskId = queuedTask(db, project.projectId)
  claimTask(db, { taskId, actor: 'worker-1', sessionId: 'sess-1', leaseMs: 60_000, now: 1200 })

  // 模拟宿主重启后任务状态已被别处改写
  db.prepare("UPDATE tasks SET state = 'queued' WHERE task_id = ?").run(taskId)

  assert.equal(recoverStaleAssignments(db, 2000), 1)
  const assignment = latestAssignment(db, taskId)
  assert.equal(assignment.state, 'ended')
  assert.equal(assignment.endedReason, 'host-restart')
  assert.equal(getTask(db, taskId).assignmentSessionId, null)
  db.close()
})

test('拖进完成列：任何非终态都翻译成归档（archive），不直写 done', () => {
  const { db, project, other } = setup()
  const running = queuedTask(db, project.projectId, '运行中拖完成')
  const claimed = claimTask(db, {
    taskId: running,
    actor: 'worker-1',
    sessionId: 'sess-1',
    leaseMs: 60_000,
    now: 1200
  })

  const direct = moveToColumn(db, { taskId: running, column: 'done', actor: 'user', now: 1300 })
  assert.equal(direct.task.state, 'done')
  assert.equal(direct.mappedTo, 'archive')
  assert.equal(direct.deprecated, true)
  assert.equal(latestAssignment(db, running).endedReason, 'archived')
  assert.equal(getTask(db, running).lease, null)

  const reviewed = queuedTask(db, other.projectId, '验收后拖完成', 2000)
  const secondClaim = claimTask(db, { taskId: reviewed, actor: 'worker-2', leaseMs: 60_000, now: 2100 })
  completeTask(db, {
    taskId: reviewed,
    actor: 'worker-2',
    fence: secondClaim.task.fence,
    report: 'ready',
    summary: '完成',
    now: 2200
  })
  const fromReview = moveToColumn(db, { taskId: reviewed, column: 'done', actor: 'user', now: 2300 })
  assert.equal(fromReview.task.state, 'done')
  assert.equal(fromReview.mappedTo, 'archive')

  // 有 fence 的轮次已结束，事件里能看出 done 是 verify 写的
  const verifyEvents = db
    .prepare("SELECT * FROM task_events WHERE task_id = ? AND kind = 'verify'")
    .all(running)
  assert.equal(verifyEvents.length, 1)
  assert.equal(JSON.parse(verifyEvents[0].payload).fromActive, true)
  db.close()
})

test('拖回待办 = 退回未开始（unarchive），运行中的卡不能靠拖列改状态', () => {
  const { db, project, other } = setup()
  const taskId = queuedTask(db, project.projectId)
  const claimed = claimTask(db, { taskId, actor: 'worker-1', leaseMs: 60_000, now: 1200 })
  completeTask(db, {
    taskId,
    actor: 'worker-1',
    fence: claimed.task.fence,
    report: 'ready',
    summary: '初稿',
    now: 1300
  })

  // 四态模型没有「需要我」列：review 被归一到 doing，对已完成本轮的卡是 noop。
  assert.equal(moveToColumn(db, { taskId, column: 'review', actor: 'user', now: 1350 }).mappedTo, 'noop')

  // 运行中的卡也能拖回待办：这一轮会被彻底收尾（租约 + 项目锁 + 派工）。
  const running = queuedTask(db, other.projectId, '运行中', 2000)
  claimTask(db, { taskId: running, actor: 'worker-2', leaseMs: 60_000, now: 2100 })
  const backToTodo = moveToColumn(db, { taskId: running, column: 'todo', actor: 'user', now: 2150 })
  assert.equal(backToTodo.task.state, 'todo')
  assert.equal(backToTodo.task.lease, null, '退回待办必须释放租约')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM project_locks WHERE task_id = ?').get(running).n, 0)

  const rejected = moveToColumn(db, { taskId, column: 'todo', actor: 'user', note: '口径不对', now: 1400 })
  assert.equal(rejected.task.state, 'todo')
  assert.equal(rejected.mappedTo, 'todo')
  db.close()
})

test('旧看板导入：每张卡补一轮 assignments(seq=1)，看板 sessionId 改读派工', () => {
  const db = openHubDb()
  registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a', now: 500 })
  const board = {
    version: 1,
    columns: [
      {
        id: 'todo',
        cards: [{ id: 'c1', title: '做 A', workspaceId: 'w1', createdAt: 1000, history: [] }]
      },
      {
        id: 'doing',
        cards: [
          { id: 'c2', title: '做 B', workspaceId: 'w1', sessionId: 'sess-2', createdAt: 1200, history: [] }
        ]
      }
    ]
  }
  assert.equal(importLegacyBoard(db, board, { now: 2000 }).imported, 2)

  const tasks = db.prepare('SELECT * FROM tasks ORDER BY legacy_card_id').all()
  for (const task of tasks) {
    const assignments = listAssignments(db, task.task_id)
    assert.equal(assignments.length, 1)
    assert.equal(assignments[0].seq, 1)
    assert.equal(assignments[0].state, 'ended')
    assert.equal(assignments[0].endedReason, 'import')
  }

  const withSession = latestAssignment(db, tasks[1].task_id)
  assert.equal(withSession.sessionId, 'sess-2')
  /* 四态模型：doing 列一律落 queued（不再因带 session 而进 review）。 */
  assert.equal(tasks[1].state, 'queued')

  const projection = projectBoard(db)
  const doingColumn = projection.board.columns.find((column) => column.id === 'doing')
  assert.equal(doingColumn.cards[0].id, 'c2')
  assert.equal(doingColumn.cards[0].sessionId, 'sess-2')
  db.close()
})
