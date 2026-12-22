import assert from 'node:assert/strict'
import test from 'node:test'

import { exportLegacyBoard, importLegacyBoard, projectBoard } from '../lib/board.js'
import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { getTask } from '../lib/ledger.js'

const SAMPLE_BOARD = {
  version: 1,
  columns: [
    {
      id: 'todo',
      title: '待办',
      cards: [
        {
          id: 'c1',
          title: '做 A',
          note: '备注 A',
          workspaceId: 'w1',
          sessionId: '',
          createdAt: 1000,
          history: [
            { id: 'h1', kind: 'task', text: '做 A', at: 1000, error: '' },
            { id: 'h2', kind: 'followup', text: '补充一条口径', at: 1100, error: '' }
          ]
        }
      ]
    },
    {
      id: 'doing',
      title: '进行中',
      cards: [
        {
          id: 'c2',
          title: '做 B',
          note: '',
          workspaceId: 'w1',
          sessionId: 'sess-2',
          createdAt: 1200,
          history: [{ id: 'h3', kind: 'task', text: '做 B', at: 1200, error: '' }]
        }
      ]
    },
    {
      id: 'done',
      title: '完成',
      cards: [{ id: 'c3', title: '做 C', workspaceId: 'w1', createdAt: 1300, history: [] }]
    }
  ]
}

test('导入旧看板：保留旧卡 id、history 变需求版本、有 session 的 doing 卡进入进行中', () => {
  const db = openHubDb()
  const project = registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a', now: 500 })

  const result = importLegacyBoard(db, SAMPLE_BOARD, { now: 2000 })
  assert.equal(result.imported, 3)

  const rows = db.prepare('SELECT * FROM tasks ORDER BY legacy_card_id').all()
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map((row) => row.legacy_card_id), ['c1', 'c2', 'c3'])
  assert.equal(rows[0].state, 'todo')
  assert.equal(rows[0].requirement_version, 2)
  // 四态模型：doing 列有会话的卡落 queued（进行中），不再单列 review。
  assert.equal(rows[1].state, 'queued')
  assert.equal(rows[1].assignment_session_id, 'sess-2')
  assert.equal(rows[2].state, 'done')
  // 迁移映射：导入时为每张旧卡补一轮已结束的派工
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assignments').get().n, 3)
  assert.equal(
    db
      .prepare(
        "SELECT a.session_id FROM assignments a JOIN tasks t ON t.task_id = a.task_id WHERE t.legacy_card_id = 'c2'"
      )
      .get().session_id,
    'sess-2'
  )

  assert.throws(() => importLegacyBoard(db, SAMPLE_BOARD, { now: 2100 }), (error) => error.code === 'IMPORT_ALREADY_DONE')

  const projection = projectBoard(db)
  const columns = Object.fromEntries(projection.board.columns.map((column) => [column.id, column]))
  assert.deepEqual(Object.keys(columns), ['todo', 'doing', 'done'])
  assert.equal(columns.todo.cards.length, 1)
  assert.equal(columns.doing.cards.length, 1)
  assert.equal(columns.done.cards.length, 1)
  assert.equal(columns.todo.cards[0].id, 'c1')
  assert.equal(columns.todo.cards[0].history.length, 2)
  assert.equal(projection.board.hub.tasks.c1.state, 'todo')

  const legacyExport = exportLegacyBoard(db)
  assert.deepEqual(legacyExport.columns.map((column) => column.id), ['todo', 'doing', 'done'])
  db.close()
})

test('导入前必须已注册所有卡片的工作区', () => {
  const db = openHubDb()
  registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a', now: 500 })
  const board = {
    version: 1,
    columns: [
      {
        id: 'todo',
        cards: [{ id: 'x1', title: '孤儿卡', workspaceId: 'w-unknown', createdAt: 1000, history: [] }]
      }
    ]
  }
  assert.throws(
    () => importLegacyBoard(db, board, { now: 2000 }),
    (error) => error.code === 'UNKNOWN_WORKSPACE' && error.details.workspaces.includes('w-unknown')
  )
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 0)
  db.close()
})

test('重复卡片 id 拒绝导入，避免静默丢数据', () => {
  const db = openHubDb()
  registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a', now: 500 })
  const board = {
    version: 1,
    columns: [
      { id: 'todo', cards: [{ id: 'dup', title: '一', workspaceId: 'w1', createdAt: 1000, history: [] }] },
      { id: 'done', cards: [{ id: 'dup', title: '二', workspaceId: 'w1', createdAt: 1100, history: [] }] }
    ]
  }
  assert.throws(() => importLegacyBoard(db, board, { now: 2000 }), (error) => error.code === 'VALIDATION')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 0)
  db.close()
})

test('非法 board 形状直接拒绝', () => {
  const db = openHubDb()
  assert.throws(() => importLegacyBoard(db, { columns: 'no' }, {}), (error) => error.code === 'VALIDATION')
  db.close()
})

test('补导入只新增缺失卡，保留中枢已有任务和需求，重复执行不增卡', () => {
  const db = openHubDb()
  registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a', now: 500 })
  importLegacyBoard(db, SAMPLE_BOARD, { now: 2000 })
  db.prepare("UPDATE tasks SET title = '中枢已更新的标题' WHERE legacy_card_id = 'c1'").run()
  const next = structuredClone(SAMPLE_BOARD)
  next.columns[0].cards.push({ id: 'new-card', title: '后来新增', workspaceId: 'w1' })
  assert.equal(importLegacyBoard(db, next, { incremental: true, now: 2100 }).imported, 1)
  assert.equal(importLegacyBoard(db, next, { incremental: true, now: 2200 }).imported, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 4)
  assert.equal(db.prepare("SELECT title FROM tasks WHERE legacy_card_id = 'c1'").get().title, '中枢已更新的标题')
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM requirements r JOIN tasks t ON r.task_id = t.task_id WHERE t.legacy_card_id = 'c1'").get().n, 2)
  db.close()
})

test('任务库与导入任务可通过 getTask 读取，且 revision 从 1 开始', () => {
  const db = openHubDb()
  registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a', now: 500 })
  importLegacyBoard(db, SAMPLE_BOARD, { now: 2000 })
  const row = db.prepare("SELECT task_id FROM tasks WHERE legacy_card_id = 'c1'").get()
  const task = getTask(db, row.task_id)
  assert.equal(task.revision, 1)
  assert.equal(task.legacyCardId, 'c1')
  db.close()
})
