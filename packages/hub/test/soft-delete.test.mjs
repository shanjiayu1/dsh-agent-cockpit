/* 删除一张卡：按「跑没跑过」分两种。
 *
 * 用户明确要求（2026-12-03）：
 *   - **定时卡 / 待办卡（没跑过）**：真删，库里不留痕。它没有执行历史值得留，
 *     留着只是看不见的垃圾行，还会在审计、统计、includeDeleted 里冒出来。
 *   - **已执行卡（跑过）**：软删除（deleted_at），只收起「那一次执行」。
 *     背后有会话、报告、需求历史，真删会把事实抹掉；而且产品要求
 *     「删掉之后重新跑一次要回到已执行列表」——那需要记录还在。
 *
 * 已执行卡的删除是终态还是可复活？可复活：deleted_at >= launchedAt 才算隐藏，
 * 同一会话重新跑（launchedAt 变新）就自己回来。见 client.js 的两条必须显示规则。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import {
  createTask, enqueueTask, claimTask, deleteTask, restoreTask,
  updateTaskMeta, listTasks, isDeletedCard, projectTask
} from '../lib/ledger.js'
import { projectBoard } from '../lib/board.js'

function setup() {
  const db = openHubDb(':memory:')
  const project = registerProject(db, {
    workspaceId: 'ws-1', rootPath: path.join(os.tmpdir(), 'ws-1'), title: '测试项目', now: 100
  })
  return { db, project }
}

function newTask(db, project, extra = {}) {
  return createTask(db, {
    projectId: project.projectId,
    title: extra.title || '一张卡',
    requirement: 'x',
    legacyCardId: extra.cardId || 'cm-1',
    now: extra.now || 200,
    ...extra
  }).task.id
}

/* 造一张「跑过」的卡：已启动过（launchedAt>0），删除才走软删除。 */
function newRanTask(db, project, extra = {}) {
  const taskId = newTask(db, project, extra)
  enqueueTask(db, { taskId, actor: 'test', now: (extra.now || 200) + 50 })
  updateTaskMeta(db, { taskId, launchedAt: (extra.now || 200) + 100, actor: 'user', now: (extra.now || 200) + 100 })
  return taskId
}

function taskRow(db, taskId) {
  return db.prepare('SELECT * FROM tasks WHERE task_id = ?').get(taskId)
}

function getTask(db, taskId) {
  const row = taskRow(db, taskId)
  if (!row) return null
  let meta = {}
  try { meta = JSON.parse(row.card_meta || '{}') } catch { meta = {} }
  return {
    id: row.task_id,
    state: row.state,
    deletedAt: Number(row.deleted_at) || 0,
    scheduleAt: row.schedule_at || null,
    endReason: row.end_reason,
    cardMeta: row.card_meta,
    launchedAt: Number(meta.launchedAt) || 0
  }
}

function boardCards(db) {
  return projectBoard(db).board.columns.flatMap((c) => c.cards)
}

function projectedOf(db, taskId) {
  const row = taskRow(db, taskId)
  return row ? projectTask(row) : null
}

/* ------------------------------------------------------------ 没跑过 = 真删 */

test('删除定时卡：库里真删，不留痕', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newTask(db, project)
  updateTaskMeta(db, { taskId, scheduleAt: 1797000000000, actor: 'user', now: 250 })
  assert.equal(boardCards(db).length, 1, '建卡后在看板上')

  const result = deleteTask(db, { taskId, actor: 'user', now: 300 })
  assert.equal(result.hardDeleted, true, '定时卡要真删')
  assert.equal(taskRow(db, taskId), undefined, 'tasks 里不该再有这一行')
  assert.equal(boardCards(db).length, 0, '看板上消失')
})

test('真删要清干净所有依赖行，不能留悬空外键', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newTask(db, project)
  /* 造出各种依赖：需求、派工、报告、观察、提问 */
  db.prepare('INSERT INTO assignments(assignment_id,task_id,seq,state,fence,created_at,updated_at) VALUES(?,?,1,?,?,?,?)')
    .run('as-1', taskId, 'ended', 1, 300, 300)
  db.prepare('INSERT INTO assignment_reports(report_id,assignment_id,task_id,state,at) VALUES(?,?,?,?,?)')
    .run('rp-1', 'as-1', taskId, 'ready', 300)
  db.prepare('INSERT INTO execution_observations(assignment_id,task_id,fence,session_id,status,observed_at) VALUES(?,?,?,?,?,?)')
    .run('as-1', taskId, 1, 'sess-1', 'idle', 300)
  db.prepare('INSERT INTO task_questions(question_id,task_id,question,created_at) VALUES(?,?,?,?)')
    .run('q-1', taskId, '问一下', 300)
  db.prepare('INSERT INTO task_input_deliveries(task_id,requirement_version,session_id,accepted_at) VALUES(?,1,?,?)')
    .run(taskId, 'sess-1', 300)
  db.prepare('INSERT INTO experience_jobs(job_id,task_id,trigger,created_at,updated_at) VALUES(?,?,?,?,?)')
    .run('job-1', taskId, 'done', 300, 300)
  db.prepare('INSERT INTO experience_proposals(proposal_id,job_id,source_workspace_id,target_workspace_id,content,applicability,reason,evidence,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run('prop-1', 'job-1', 'w', 'w', 'c', 'a', 'r', 'e', 300, 300)
  db.prepare("INSERT INTO project_locks(project_id,task_id,owner,fence,acquired_at,expires_at) VALUES(?,?,?,1,?,?)")
    .run(project.projectId, taskId, 'o', 300, 400000)

  deleteTask(db, { taskId, actor: 'user', now: 400 })

  for (const [table, column] of [
    ['tasks', 'task_id'], ['assignments', 'task_id'], ['assignment_reports', 'task_id'],
    ['execution_observations', 'task_id'], ['task_questions', 'task_id'],
    ['task_input_deliveries', 'task_id'], ['requirements', 'task_id'],
    ['experience_jobs', 'task_id'], ['project_locks', 'task_id']
  ]) {
    const left = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`).get(taskId).n
    assert.equal(left, 0, `${table} 里不该留下这张卡的行`)
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM experience_proposals WHERE job_id = 'job-1'").get().n, 0,
    '经验提案挂在 job 上，也要跟着清掉')
})

test('真删留一条审计事件：库行没了，但要能查到它去哪了', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newTask(db, project, { cardId: 'cm-audit' })
  deleteTask(db, { taskId, actor: 'user', reason: '不要了', now: 300 })

  const event = db.prepare("SELECT * FROM task_events WHERE task_id = ? AND kind = 'delete'").get(taskId)
  assert.ok(event, '要留 delete 事件')
  const payload = JSON.parse(event.payload)
  assert.equal(payload.hardDeleted, true, '要标明这是真删')
  assert.equal(payload.cardId, 'cm-audit', '要记下客户端认识的那个卡 id')
  assert.equal(payload.reason, '不要了')
})

test('删父卡不连坐子卡：子卡是独立任务，只是失去父卡', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const parent = newTask(db, project, { cardId: 'cm-p', now: 200 })
  const child = createTask(db, {
    projectId: project.projectId, title: '子卡', requirement: 'y',
    legacyCardId: 'cm-c', parentTaskId: parent, relation: 'serial', now: 210
  }).task.id
  assert.equal(getTask(db, child).id, child)

  deleteTask(db, { taskId: parent, actor: 'user', now: 300 })
  const childRow = taskRow(db, child)
  assert.ok(childRow, '子卡不能跟着被删')
  assert.equal(childRow.parent_task_id, null, '但父卡指针要断开')
  assert.equal(childRow.relation, 'root', '关系回到根')
})

/* ------------------------------------------------------------ 跑过 = 软删除 */

test('删除已执行卡：软删除，卡片从看板消失但记录还在', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newRanTask(db, project)
  assert.equal(boardCards(db).length, 1)

  const result = deleteTask(db, { taskId, actor: 'user', now: 400 })
  assert.equal(result.hardDeleted, undefined, '已执行卡不真删')
  assert.ok(taskRow(db, taskId), '行还在')
  assert.equal(getTask(db, taskId).deletedAt, 400, '删除时刻落在任务上')
  assert.equal(boardCards(db).length, 0, '看板不再返回')
})

test('删除已执行卡不停止正在跑的那一轮（删除只影响列表显示）', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newTask(db, project)
  enqueueTask(db, { taskId, actor: 'test', now: 250 })
  claimTask(db, { taskId, owner: 'runner', leaseMs: 60000, now: 300 })
  updateTaskMeta(db, { taskId, launchedAt: 300, actor: 'user', now: 300 })
  assert.equal(getTask(db, taskId).state, 'running')

  deleteTask(db, { taskId, actor: 'user', now: 400 })
  const after = getTask(db, taskId)
  assert.equal(after.state, 'running', '删除不该把正在跑的任务停掉：要停执行请用 /cancel')
  assert.equal(after.deletedAt, 400, '但列表里不再显示它')
  assert.ok(db.prepare('SELECT * FROM project_locks WHERE task_id = ?').get(taskId), '项目锁还在')
})

test('删除已执行卡：恢复后回到看板，且不替人重设定时', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newRanTask(db, project)
  updateTaskMeta(db, { taskId, scheduleAt: 1797000000000, actor: 'user', now: 300 })
  deleteTask(db, { taskId, actor: 'user', now: 400 })

  assert.equal(getTask(db, taskId).scheduleAt, 1797000000000, '删除不该清掉计划时间')

  restoreTask(db, { taskId, actor: 'user', now: 500 })
  const after = getTask(db, taskId)
  assert.equal(after.deletedAt, 0, '恢复清掉删除标记')
  assert.equal(after.scheduleAt, 1797000000000, '计划时间保持原样')
  assert.equal(boardCards(db).length, 1, '恢复后回到看板')
})

test('删除只对那一次执行生效：重新跑过就自己回来', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newRanTask(db, project) /* launchedAt = 300 */
  deleteTask(db, { taskId, actor: 'user', now: 400 })
  assert.equal(isDeletedCard(projectedOf(db, taskId)), true, '删除时刻晚于启动时刻 → 隐藏')

  updateTaskMeta(db, { taskId, launchedAt: 600, actor: 'user', now: 600 })
  assert.equal(isDeletedCard(projectedOf(db, taskId)), false,
    '重新跑过的卡要回来：删除只对那一次执行生效')
  assert.equal(boardCards(db).length, 1, '回到看板')
})

test('给已删除的卡重新定时间 = 明确要它再跑，删除标记一并清掉', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newRanTask(db, project)
  deleteTask(db, { taskId, actor: 'user', now: 400 })

  /* 界面上「重设时间」是明确的意图，不能因为卡还带着删除标记就静默不跑——
   * 那正是 2026-12-01 踩过的坑（显示定时 9:30 却永不触发）。 */
  const when = 1797000000000
  updateTaskMeta(db, { taskId, scheduleAt: when, actor: 'user', now: 500 })
  const after = getTask(db, taskId)
  assert.equal(after.deletedAt, 0, '重新排期要清掉删除标记')
  assert.equal(after.scheduleAt, when, '时间要写进去')
  assert.equal(boardCards(db).length, 1, '回到看板')
})

/* ------------------------------------------------------------ 投影与列表 */

test('增量投影用 removed 报删除，包括已经被真删的卡', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newTask(db, project, { cardId: 'cm-gone' })
  const first = projectBoard(db)
  assert.equal(first.board.columns.flatMap((c) => c.cards).length, 1)

  deleteTask(db, { taskId, actor: 'user', now: 300 })
  const next = projectBoard(db, { since: first.cursor })
  assert.equal(next.incremental, true, '这次应该是增量')
  assert.equal((next.changed || []).length, 0, '增量里不该再出现这张卡')
  /* 硬删之后 tasks 里没有那一行，removed 只能从 delete 事件里捞出来；
   * 报的是**卡 id**（客户端认识的那个），不是 taskId。 */
  assert.ok((next.removed || []).includes('cm-gone'),
    '真删的卡也必须出现在 removed 里，否则客户端会一直显示它')
})

test('listTasks 默认不返回已删除的卡', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const ran = newRanTask(db, project, { cardId: 'cm-ran', now: 200 })
  const keep = newRanTask(db, project, { cardId: 'cm-keep', now: 300 })
  deleteTask(db, { taskId: ran, actor: 'user', now: 500 })

  assert.deepEqual(listTasks(db).tasks.map((x) => x.id), [keep], '默认只给没删的')
  assert.equal(listTasks(db, { includeDeleted: true }).tasks.length, 2, '显式要才给全部')
})

test('软删除是幂等的：重复删不炸', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const taskId = newRanTask(db, project)
  deleteTask(db, { taskId, actor: 'user', now: 900 })
  assert.equal(getTask(db, taskId).deletedAt, 900, '后一次删除覆盖前一次是允许的')
  deleteTask(db, { taskId, actor: 'user', now: 1000 })
  assert.equal(getTask(db, taskId).deletedAt, 1000)
})

test('旧库的 dismissed_cards 在打开时迁进 deleted_at', (t) => {
  const dir = os.tmpdir()
  const file = path.join(dir, `del-migrate-${Date.now()}.sqlite`)
  t.after(() => {
    for (const suffix of ['', '-wal', '-shm']) {
      try { require('node:fs').rmSync(file + suffix, { force: true }) } catch { /* ignore */ }
    }
  })
  const seed = openHubDb(file)
  const project = registerProject(seed, {
    workspaceId: 'ws-old', rootPath: path.join(dir, 'old-ws'), title: '旧库', now: 100
  })
  const legacy = createTask(seed, {
    projectId: project.projectId, title: '老卡', requirement: 'x', legacyCardId: 'cm-old', now: 200
  }).task
  /* 模拟旧版本：没有 deleted_at 语义，只有 meta 里那张表 */
  seed.prepare("INSERT INTO meta(key, value) VALUES('dismissed_cards', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify({ 'cm-old': 1700000000000 }))
  seed.close()

  const db = openHubDb(file)
  const task = getTask(db, legacy.id)
  assert.equal(task.deletedAt, 1700000000000, '旧表里的删除时刻要搬到任务上')
  assert.equal(boardCards(db).length, 0, '迁移后立即生效')
  db.close()
})

test('按 legacyCardId 调 deleteTask 可真删未跑过的定时任务（防止前端映射缺失漏删）', () => {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-legacy-del', rootPath: path.join(os.tmpdir(), 'legacy-del-ws'), title: '测试', now: 100
  })
  const created = createTask(db, {
    projectId: project.projectId, title: '定时卡', requirement: '到点执行', legacyCardId: 'cm-sched-fallback', now: 200
  }).task
  updateTaskMeta(db, { taskId: created.id, scheduleAt: 1799000000000, actor: 'user', now: 210 })

  const res = deleteTask(db, { taskId: 'cm-sched-fallback', actor: 'user', reason: 'deleted-from-brain', now: 220 })
  assert.equal(res.hardDeleted, true, '未跑过的定时卡必须真删')
  assert.equal(res.cardId, 'cm-sched-fallback')
  assert.equal(db.prepare('SELECT 1 FROM tasks WHERE task_id = ?').get(created.id), undefined, 'tasks 行必须彻底移除')
  db.close()
})
