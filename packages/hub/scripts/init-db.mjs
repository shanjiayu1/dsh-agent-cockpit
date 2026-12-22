#!/usr/bin/env node
/**
 * 中枢任务库初始化 / 迁移脚本。
 *
 * 用法：
 *   node scripts/init-db.mjs [--db <path>] [--dsh-home <path>]
 *   node scripts/init-db.mjs --check [--db <path>]
 *
 * 行为：
 *   - 空库：执行 lib/schema.sql，写入 schema_version=2；
 *   - 旧库：先补齐 v2 新增列，再执行 schema.sql 补建缺失表/索引，
 *           最后补 assignments(seq=1, ended('import'))、回填过渡列；
 *   - 写入前先备份 sqlite / -wal / -shm 到 <DSH_HOME>/backups/dsh-super-hub/；
 *   - --check 只读，未就绪退出码 1。
 *
 * 明确不触碰旧看板的 board.json —— 这里只处理中枢自己的 hub.sqlite。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCHEMA_FILE = path.join(PLUGIN_ROOT, 'lib', 'schema.sql')
const SCHEMA_VERSION = 2

// v1 → v2 新增列。只列 v2 才有的列；ADD COLUMN 时用安全默认值，避免旧行违约。
const EXPECTED_COLUMNS = {
  projects: {
    parent_workspace_id: 'TEXT',
    remote_key: 'TEXT',
    remote_hash: 'TEXT',
    registration_key: 'TEXT',
    state: "TEXT NOT NULL DEFAULT 'active'"
  },
  tasks: {
    legacy_card_id: 'TEXT',
    parent_task_id: 'TEXT',
    relation: "TEXT NOT NULL DEFAULT 'root'",
    source: "TEXT NOT NULL DEFAULT 'direct'",
    source_ref: 'TEXT',
    thread_key: 'TEXT',
    decision_id: 'TEXT',
    mandate_strength: 'TEXT',
    waiting_kind: 'TEXT',
    waiting_reason: 'TEXT',
    waiting_since: 'INTEGER',
    waiting_question_id: 'TEXT',
    end_reason: 'TEXT',
    retry_count: 'INTEGER NOT NULL DEFAULT 0',
    max_retries: 'INTEGER NOT NULL DEFAULT 2',
    failure_kind: 'TEXT',
    last_error: 'TEXT',
    priority: 'INTEGER NOT NULL DEFAULT 0',
    schedule_at: 'INTEGER NOT NULL DEFAULT 0',
    requirement_version: 'INTEGER NOT NULL DEFAULT 1',
    revision: 'INTEGER NOT NULL DEFAULT 1',
    fence: 'INTEGER NOT NULL DEFAULT 0',
    assignment_session_id: 'TEXT',
    board_order: 'REAL NOT NULL DEFAULT 0',
    card_meta: "TEXT NOT NULL DEFAULT '{}'",
    // 软删除（2026-12-03）：删除时刻落在任务上，见 lib/schema.sql。
    deleted_at: 'INTEGER NOT NULL DEFAULT 0'
  },
  requirements: {
    error: "TEXT NOT NULL DEFAULT ''"
  },
  assignments: {
    input_accepted_at: 'INTEGER',
    requirement_version: 'INTEGER NOT NULL DEFAULT 1',
    acknowledged_requirement_version: 'INTEGER NOT NULL DEFAULT 1'
  },
  ingress_pending: {
    command_json: "TEXT NOT NULL DEFAULT '{}'"
  }
}

function parseArgs(argv) {
  const args = { check: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--check') args.check = true
    else if (arg === '--help' || arg === '-h') args.help = true
    else if (arg === '--db') args.db = argv[++i]
    else if (arg === '--dsh-home') args.dshHome = argv[++i]
    else if (arg.startsWith('--db=')) args.db = arg.slice(5)
    else if (arg.startsWith('--dsh-home=')) args.dshHome = arg.slice(11)
    else throw new Error(`未知参数：${arg}`)
  }
  return args
}

function usage() {
  console.log(`用法：
  node scripts/init-db.mjs [--db <path>] [--dsh-home <path>]
  node scripts/init-db.mjs --check [--db <path>]

默认库：<DSH_HOME>/dsh-super-hub/hub.sqlite（DSH_HOME 默认 ~/.dsh）`)
}

function stamp() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

function tableExists(db, table) {
  return Boolean(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
  )
}

function columnsOf(db, table) {
  return new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name))
}

function schemaVersion(db) {
  if (!tableExists(db, 'meta')) return 0
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()
  const version = row ? Number(row.value) : 0
  return Number.isFinite(version) ? version : 0
}

function expectedTables() {
  const sql = fs.readFileSync(SCHEMA_FILE, 'utf8')
  return [...sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)/g)].map((match) => match[1])
}

function missingTables(db) {
  return expectedTables().filter((table) => !tableExists(db, table))
}

function missingColumns(db) {
  const missing = []
  for (const [table, columns] of Object.entries(EXPECTED_COLUMNS)) {
    if (!tableExists(db, table)) continue
    const present = columnsOf(db, table)
    for (const column of Object.keys(columns)) {
      if (!present.has(column)) missing.push(`${table}.${column}`)
    }
  }
  return missing
}

function tasksWithoutAssignment(db) {
  if (!tableExists(db, 'tasks')) return 0
  // assignments 表还没建时，所有任务都算「无派工」，与就绪判断保持一致。
  if (!tableExists(db, 'assignments')) return db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n
  return db
    .prepare(
      'SELECT COUNT(*) AS n FROM tasks t WHERE NOT EXISTS (SELECT 1 FROM assignments a WHERE a.task_id = t.task_id)'
    )
    .get().n
}

function backupDb(dbPath, dshHome) {
  if (!fs.existsSync(dbPath)) return null
  const target = path.join(dshHome, 'backups', 'dsh-super-hub', `db-${stamp()}`)
  fs.mkdirSync(target, { recursive: true })
  for (const suffix of ['', '-wal', '-shm']) {
    const from = `${dbPath}${suffix}`
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(target, `${path.basename(dbPath)}${suffix}`))
  }
  return target
}

function ensureColumns(db) {
  const added = []
  for (const [table, columns] of Object.entries(EXPECTED_COLUMNS)) {
    if (!tableExists(db, table)) continue
    const present = columnsOf(db, table)
    for (const [column, ddl] of Object.entries(columns)) {
      if (present.has(column)) continue
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`)
      added.push(`${table}.${column}`)
    }
  }
  return added
}

function backfillAssignments(db) {
  if (!tableExists(db, 'tasks') || !tableExists(db, 'assignments')) return 0
  const now = Date.now()
  const inserted = db
    .prepare(
      `INSERT INTO assignments(assignment_id, task_id, seq, state, session_id, owner, fence,
                               started_at, ended_at, ended_reason, created_at, updated_at)
       SELECT lower(hex(randomblob(16))), t.task_id, 1, 'ended', t.assignment_session_id, 'legacy', t.fence,
              t.created_at, t.created_at, 'import', t.created_at, ?
         FROM tasks t
        WHERE NOT EXISTS (SELECT 1 FROM assignments a WHERE a.task_id = t.task_id)`
    )
    .run(now).changes
  db.prepare(
    `UPDATE tasks
        SET assignment_session_id = (
              SELECT a.session_id FROM assignments a
               WHERE a.task_id = tasks.task_id AND a.session_id IS NOT NULL
               ORDER BY a.seq DESC LIMIT 1)
      WHERE assignment_session_id IS NULL
        AND EXISTS (SELECT 1 FROM assignments a WHERE a.task_id = tasks.task_id AND a.session_id IS NOT NULL)`
  ).run()
  return inserted
}

function normalizeLegacyStates(db) {
  if (!tableExists(db, 'tasks')) return 0
  const columns = columnsOf(db, 'tasks')
  if (!columns.has('waiting_kind') || !columns.has('waiting_reason')) return 0
  const hasOld = columns.has('needs_input_reason')
  const sql = hasOld
    ? `UPDATE tasks
          SET state = 'waiting', waiting_kind = 'blocked',
              waiting_reason = COALESCE(NULLIF(waiting_reason, ''), needs_input_reason),
              waiting_since = COALESCE(waiting_since, updated_at)
        WHERE state = 'needs_input' AND waiting_kind IS NULL`
    : `UPDATE tasks
          SET state = 'waiting', waiting_kind = 'blocked',
              waiting_since = COALESCE(waiting_since, updated_at)
        WHERE state = 'needs_input' AND waiting_kind IS NULL`
  return db.prepare(sql).run().changes
}

function printCheck(dbPath) {
  if (!fs.existsSync(dbPath)) {
    console.log(`[init-db] check db=${dbPath} exists=no ready=no`)
    console.log('[init-db] 库不存在，先运行 node scripts/init-db.mjs 初始化')
    return 1
  }
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const version = schemaVersion(db)
    const tables = missingTables(db)
    const columns = missingColumns(db)
    const orphanTasks = tasksWithoutAssignment(db)
    const ready = version >= SCHEMA_VERSION && tables.length === 0 && columns.length === 0 && orphanTasks === 0
    console.log(`[init-db] check db=${dbPath} schema_version=${version} ready=${ready ? 'yes' : 'no'}`)
    if (tables.length) console.log(`[init-db] missing_tables=${tables.join(',')}`)
    if (columns.length) console.log(`[init-db] missing_columns=${columns.join(',')}`)
    if (orphanTasks) console.log(`[init-db] tasks_without_assignment=${orphanTasks}`)
    return ready ? 0 : 1
  } finally {
    db.close()
  }
}

function init(dbPath, dshHome) {
  // 备份必须在写入前完成；--check 不备份。
  const backupDir = backupDb(dbPath, dshHome)
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  let mode = 'fresh'
  try {
    db.exec('PRAGMA foreign_keys = ON')
    db.exec('PRAGMA busy_timeout = 5000')
    db.exec('PRAGMA synchronous = NORMAL')
    db.exec('PRAGMA journal_mode = WAL')

    const versionBefore = schemaVersion(db)
    const hadTasks = tableExists(db, 'tasks')

    if (hadTasks) {
      // 必须先补列再执行 schema.sql：schema 里有依赖新列的索引，
      // 旧库直接 exec 会在 CREATE INDEX 处失败。
      const added = ensureColumns(db)
      db.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'))
      db.exec('BEGIN IMMEDIATE')
      try {
        const migratedStates = normalizeLegacyStates(db)
        const assignments = backfillAssignments(db)
        db.prepare(
          "INSERT INTO meta(key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
        ).run(String(SCHEMA_VERSION))
        db.exec('COMMIT')
        mode = versionBefore >= SCHEMA_VERSION && added.length === 0 && assignments === 0 ? 'up-to-date' : 'migrated'
        console.log(`[init-db] mode=${mode} schema_version=${versionBefore}->${SCHEMA_VERSION} added_columns=${added.length} assignments_created=${assignments} legacy_states=${migratedStates}`)
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    } else {
      db.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'))
      db.prepare(
        "INSERT INTO meta(key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      ).run(String(SCHEMA_VERSION))
      console.log(`[init-db] mode=fresh schema_version=${SCHEMA_VERSION} added_columns=0 assignments_created=0 legacy_states=0`)
    }

    const tables = missingTables(db)
    const columns = missingColumns(db)
    const tasks = tableExists(db, 'tasks') ? db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n : 0
    console.log(`[init-db] db=${dbPath} tables=${expectedTables().length - tables.length} tasks=${tasks}`)
    if (backupDir) console.log(`[init-db] backup=${backupDir}`)
    if (tables.length || columns.length) {
      console.log(`[init-db] WARN missing_tables=${tables.join(',') || '-'} missing_columns=${columns.join(',') || '-'}`)
      return 1
    }
    console.log('[init-db] OK')
    return 0
  } finally {
    db.close()
  }
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  usage()
  process.exit(0)
}
const dshHome = args.dshHome || process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const dbPath = args.db ? path.resolve(args.db) : path.join(dshHome, 'dsh-super-hub', 'hub.sqlite')
process.exit(args.check ? printCheck(dbPath) : init(dbPath, dshHome))
