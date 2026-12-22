import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'init-db.mjs')

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-hub-init-'))
}

function makeLegacyDb(file) {
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO meta(key, value) VALUES ('schema_version', '1');
    CREATE TABLE projects (
      project_id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL UNIQUE,
      root_path TEXT NOT NULL,
      path_hash TEXT NOT NULL,
      memory_rule TEXT NOT NULL,
      memory_dir_name TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE tasks (
      task_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      title TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL,
      needs_input_reason TEXT,
      priority INTEGER NOT NULL DEFAULT 0,
      schedule_at INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 1,
      fence INTEGER NOT NULL DEFAULT 0,
      lease_owner TEXT,
      lease_expires_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    INSERT INTO projects(project_id, workspace_id, root_path, path_hash, memory_rule, memory_dir_name, created_at, updated_at)
      VALUES ('p1', 'w1', 'C:\\legacy', 'abc123', 'path-sha1', 'w1-legacy', 1, 1);
    INSERT INTO tasks(task_id, project_id, workspace_id, title, state, needs_input_reason, created_at, updated_at)
      VALUES ('t1', 'p1', 'w1', '旧卡一', 'needs_input', '等用户确认', 1, 1),
             ('t2', 'p1', 'w1', '旧卡二', 'todo', NULL, 2, 2);
  `)
  db.close()
}

test('init-db：空库初始化到 v2，--check 通过', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'hub.sqlite')
  const init = run(['--db', dbPath, '--dsh-home', dir])
  assert.equal(init.status, 0, init.stderr || init.stdout)
  assert.match(init.stdout, /mode=fresh/)
  assert.match(init.stdout, /schema_version=2/)
  assert.match(init.stdout, /OK/)

  const check = run(['--check', '--db', dbPath])
  assert.equal(check.status, 0, check.stdout)
  assert.match(check.stdout, /ready=yes/)
})

test('init-db：旧库补列、补 assignments(seq=1, ended import)，并强制备份', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'hub.sqlite')
  makeLegacyDb(dbPath)

  const before = run(['--check', '--db', dbPath])
  assert.equal(before.status, 1)
  assert.match(before.stdout, /ready=no/)
  assert.match(before.stdout, /schema_version=1/)
  assert.match(before.stdout, /tasks_without_assignment=2/)

  const init = run(['--db', dbPath, '--dsh-home', dir])
  assert.equal(init.status, 0, init.stderr || init.stdout)
  assert.match(init.stdout, /mode=migrated/)
  assert.match(init.stdout, /assignments_created=2/)
  assert.match(init.stdout, /legacy_states=1/)
  assert.match(init.stdout, /backup=/)

  const backupsRoot = path.join(dir, 'backups', 'dsh-super-hub')
  const backups = fs.readdirSync(backupsRoot)
  assert.equal(backups.length, 1)
  assert.equal(fs.existsSync(path.join(backupsRoot, backups[0], 'hub.sqlite')), true)

  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    assert.equal(db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get().value, '2')
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assignments').get().n, 2)
    const rows = db.prepare('SELECT task_id, seq, state, ended_reason FROM assignments ORDER BY task_id').all()
    assert.deepEqual(
      rows.map((row) => ({ ...row })),
      [
        { task_id: 't1', seq: 1, state: 'ended', ended_reason: 'import' },
        { task_id: 't2', seq: 1, state: 'ended', ended_reason: 'import' }
      ]
    )
    const waiting = db.prepare("SELECT state, waiting_kind, waiting_reason FROM tasks WHERE task_id = 't1'").get()
    assert.equal(waiting.state, 'waiting')
    assert.equal(waiting.waiting_kind, 'blocked')
    assert.equal(waiting.waiting_reason, '等用户确认')
    const columns = db.prepare('PRAGMA table_info(tasks)').all().map((row) => row.name)
    assert.ok(columns.includes('thread_key'))
    assert.ok(columns.includes('assignment_session_id'))
  } finally {
    db.close()
  }

  const after = run(['--check', '--db', dbPath])
  assert.equal(after.status, 0, after.stdout)
  assert.match(after.stdout, /ready=yes/)
})

test('init-db：重复执行幂等，不再新增派工', () => {
  const dir = tmpDir()
  const dbPath = path.join(dir, 'hub.sqlite')
  makeLegacyDb(dbPath)
  assert.equal(run(['--db', dbPath, '--dsh-home', dir]).status, 0)
  const second = run(['--db', dbPath, '--dsh-home', dir])
  assert.equal(second.status, 0, second.stderr || second.stdout)
  assert.match(second.stdout, /mode=up-to-date/)
  assert.match(second.stdout, /assignments_created=0/)
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assignments').get().n, 2)
  } finally {
    db.close()
  }
})
