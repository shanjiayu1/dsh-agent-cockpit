import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { openHubDb } from '../lib/db.js'
import { createTask } from '../lib/ledger.js'
import { WorkspaceManager } from '../lib/workspaces.js'

/**
 * 旧库的 experience_jobs 是 `task_id TEXT NOT NULL REFERENCES tasks(task_id)`。
 * 工作区维度提炼没有任务，NULL 违反 NOT NULL、空串违反外键，两者都插不进去。
 * 只能重建表。这组测试守住「重建不丢数据」和「幂等」两件事。
 *
 * 造旧库的方式：先用 openHubDb 建一个完整的新库（其他表齐全，schema.sql 能跑），
 * 再把 experience_jobs 换成历史版本的 DDL。不要手写桩表——schema.sql 里的
 * CREATE INDEX 依赖 tasks 等表的完整列，桩表会让测试死在无关的地方。
 */

const OLD_DDL = `CREATE TABLE experience_jobs (
  job_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  requirement_version INTEGER NOT NULL,
  trigger TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued',
  input TEXT NOT NULL DEFAULT '{}',
  error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL, output TEXT NOT NULL DEFAULT '',
  UNIQUE(task_id,requirement_version)
)`

/**
 * 把已有库降级成「旧版本」：重建 experience_jobs 为历史 DDL 并塞一条历史数据。
 *
 * @param {string} file 库路径
 * @param {string} taskId 历史 job 关联的任务
 * @returns {void}
 */
function downgrade(file, taskId) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA foreign_keys = OFF')
  db.exec('DROP TABLE experience_jobs')
  db.exec(OLD_DDL)
  db.prepare('INSERT INTO experience_jobs(job_id,task_id,requirement_version,trigger,state,input,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
    .run('j-old', taskId, 3, 'accepted-task', 'done', '{"sources":[{"id":"report:1","text":"历史输入"}]}', 1000, 2000)
  db.close()
}

test('旧库打开时自动重建 experience_jobs：task_id 可空，历史数据不丢', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-hub-migrate-'))
  const file = path.join(home, 'hub.sqlite')
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))

  // 先建完整新库并放一个任务，再把 experience_jobs 降级成旧结构
  const seed = openHubDb(file)
  const dir = path.join(home, 'ws')
  fs.mkdirSync(dir)
  const registry = { list: () => [{ id: 'w1', title: '迁移测试', path: dir, sessionIds: [] }], get: () => ({ id: 'w1', title: '迁移测试', path: dir, sessionIds: [] }) }
  const manager = new WorkspaceManager({ db: seed, home, registry, logger: { warn() {} } })
  await manager.sync()
  createTask(seed, { projectId: manager.row('w1').project_id, title: '旧任务' })
  await manager.close()
  seed.close()
  downgrade(file, 't-old')

  const db = openHubDb(file)

  const columns = db.prepare('PRAGMA table_info(experience_jobs)').all()
  const taskId = columns.find((row) => row.name === 'task_id')
  assert.equal(taskId.notnull, 0, 'task_id 必须变成可空')
  assert.ok(columns.some((row) => row.name === 'scope'))
  assert.ok(columns.some((row) => row.name === 'workspace_id'))

  const old = db.prepare('SELECT * FROM experience_jobs WHERE job_id=?').get('j-old')
  assert.equal(old.state, 'done', '历史状态保留')
  assert.equal(old.task_id, 't-old', '历史任务关联保留')
  assert.equal(old.scope, 'task', '旧行归入 task 维度')
  assert.equal(old.requirement_version, 3)
  assert.ok(old.input.includes('历史输入'), '输入正文保留')
  assert.equal(old.created_at, 1000)

  // 重建后必须能插入工作区 job（task_id 为 NULL）
  db.prepare('INSERT INTO experience_jobs(job_id,scope,task_id,workspace_id,requirement_version,trigger,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run('j-new', 'workspace', null, 'ws-1', 0, 'manual', 'queued', 3000, 3000)
  const fresh = db.prepare('SELECT * FROM experience_jobs WHERE job_id=?').get('j-new')
  assert.equal(fresh.task_id, null)
  assert.equal(fresh.workspace_id, 'ws-1')

  db.close()
})

test('重建是幂等的：再开一次不会重复迁移、不会丢新数据', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-hub-migrate-'))
  const file = path.join(home, 'hub.sqlite')
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))

  const seed = openHubDb(file)
  const dir = path.join(home, 'ws')
  fs.mkdirSync(dir)
  const registry = { list: () => [{ id: 'w1', title: '迁移测试', path: dir, sessionIds: [] }], get: () => ({ id: 'w1', title: '迁移测试', path: dir, sessionIds: [] }) }
  const manager = new WorkspaceManager({ db: seed, home, registry, logger: { warn() {} } })
  await manager.sync()
  createTask(seed, { projectId: manager.row('w1').project_id, title: '旧任务' })
  await manager.close()
  seed.close()
  downgrade(file, 't-old')

  const first = openHubDb(file)
  first.prepare('INSERT INTO experience_jobs(job_id,scope,task_id,workspace_id,requirement_version,trigger,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run('j-ws', 'workspace', null, 'ws-9', 0, 'manual', 'done', 4000, 4000)
  first.close()

  const second = openHubDb(file)
  const rows = second.prepare('SELECT count(*) c FROM experience_jobs').get().c
  assert.equal(rows, 2, '两次打开后仍只有 2 行')
  assert.equal(second.prepare('SELECT scope FROM experience_jobs WHERE job_id=?').get('j-ws').scope, 'workspace')
  assert.equal(second.prepare('SELECT task_id FROM experience_jobs WHERE job_id=?').get('j-ws').task_id, null)
  second.close()
})

test('全新库直接就是新 schema，不需要重建', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-hub-migrate-'))
  const file = path.join(home, 'hub.sqlite')
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))

  const db = openHubDb(file)
  const taskId = db.prepare('PRAGMA table_info(experience_jobs)').all().find((row) => row.name === 'task_id')
  assert.equal(taskId.notnull, 0)
  db.prepare('INSERT INTO experience_jobs(job_id,scope,task_id,workspace_id,requirement_version,trigger,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run('j', 'workspace', null, 'ws', 0, 'manual', 'queued', 1, 1)
  db.close()
})
