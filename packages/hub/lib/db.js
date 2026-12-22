import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const SCHEMA_FILE = new URL('./schema.sql', import.meta.url)

// 迁移期新增的投影列：schema.sql 用 CREATE TABLE IF NOT EXISTS，旧库不会自动长出新列，
// 因此启动时再补一次。只做 ADD COLUMN（幂等、非破坏），不做任何数据改写。
const ADDED_COLUMNS = {
  experience_proposals: { assessment: "TEXT NOT NULL DEFAULT '{}'" },
  // 工作区维度提炼：scope 区分 task/workspace，workspace_id 记录提炼起点。
  // task_id 在旧库里是 NOT NULL，无法用 ALTER 去掉——工作区 job 走单独的
  // 插入路径（task_id 写空串而不是 NULL），读取时按 scope 判断，不看 task_id。
  experience_jobs: {
    output: "TEXT NOT NULL DEFAULT ''",
    scope: "TEXT NOT NULL DEFAULT 'task'",
    workspace_id: "TEXT NOT NULL DEFAULT ''"
  },
  tasks: {
    board_order: 'REAL NOT NULL DEFAULT 0',
    card_meta: "TEXT NOT NULL DEFAULT '{}'",
    channel: "TEXT NOT NULL DEFAULT ''",
    // 软删除（2026-12-03）：见 schema.sql 的注释。旧库靠这里补列。
    deleted_at: 'INTEGER NOT NULL DEFAULT 0'
  },
  requirements: {
    error: "TEXT NOT NULL DEFAULT ''"
  },
  ingress_receipts: {
    sender: "TEXT NOT NULL DEFAULT ''",
    batch_id: "TEXT NOT NULL DEFAULT ''"
  },
  sources: {
    create_mode: "TEXT NOT NULL DEFAULT 'confirm'"
  },
  ingress_pending: {
    command_json: "TEXT NOT NULL DEFAULT '{}'"
  },
  assignments: {
    input_accepted_at: 'INTEGER',
    requirement_version: 'INTEGER NOT NULL DEFAULT 1',
    acknowledged_requirement_version: 'INTEGER NOT NULL DEFAULT 1'
  },
  // 工作区身份卡（2026-11-24）：一句话说明「这个工作区负责什么」，每轮随快照
  // 注入给该工作区的所有会话。与 KEY 分工明确——KEY 是累积的事实（决策/踩坑/
  // 架构），身份卡是稳定的职责边界（管哪个目录、交付什么、不做哪些事）。
  // 混进 KEY 会让长期记忆变成岗位说明书，所以单开一列。
  workspace_nodes: {
    identity: "TEXT NOT NULL DEFAULT ''",
    // 默认对话权限（2026-11-25）：空 = 继承母工作区。
    default_permission: "TEXT NOT NULL DEFAULT ''"
  }
}

function ensureColumns(db) {
  for (const [table, columns] of Object.entries(ADDED_COLUMNS)) {
    const exists = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table)
    if (!exists) continue
    const present = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name))
    for (const [column, ddl] of Object.entries(columns)) {
      if (present.has(column)) continue
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`)
    }
  }
}

/**
 * experience_jobs 重建迁移：让 task_id 可空。
 *
 * 旧表是 `task_id TEXT NOT NULL REFERENCES tasks(task_id)`。工作区维度的提炼
 * 没有任务，NULL 和空串都过不了——NULL 违反 NOT NULL，空串违反外键。
 * SQLite 不支持 ALTER COLUMN，只能重建：建新表 → 拷数据 → 删旧表 → 改名。
 *
 * 幂等：只在检测到旧表的 NOT NULL 约束时执行一次。
 * 事务保护：整个重建在一个事务里，中途失败回滚到原表，不会丢数据。
 */
function ensureExperienceJobsScope(db) {
  const exists = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'experience_jobs'")
    .get()
  if (!exists) return
  const columns = db.prepare('PRAGMA table_info(experience_jobs)').all()
  const taskId = columns.find((row) => row.name === 'task_id')
  // 已经是新表（task_id 可空）就不用动
  if (!taskId || taskId.notnull === 0) return

  db.exec('PRAGMA foreign_keys = OFF')
  try {
    db.exec('BEGIN IMMEDIATE')
    db.exec(`CREATE TABLE experience_jobs_new (
      job_id TEXT PRIMARY KEY,
      scope TEXT NOT NULL DEFAULT 'task',
      task_id TEXT REFERENCES tasks(task_id),
      workspace_id TEXT NOT NULL DEFAULT '',
      requirement_version INTEGER NOT NULL DEFAULT 0,
      trigger TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'queued',
      input TEXT NOT NULL DEFAULT '{}',
      output TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(task_id,requirement_version)
    )`)
    const have = new Set(columns.map((row) => row.name))
    const pick = (name, fallback) => (have.has(name) ? name : fallback)
    db.exec(`INSERT INTO experience_jobs_new(job_id,scope,task_id,workspace_id,requirement_version,trigger,state,input,output,error,created_at,updated_at)
      SELECT job_id,'task',task_id,'',requirement_version,trigger,state,
             ${pick('input', "''")},${pick('output', "''")},${pick('error', "''")},created_at,updated_at
      FROM experience_jobs`)
    db.exec('DROP TABLE experience_jobs')
    db.exec('ALTER TABLE experience_jobs_new RENAME TO experience_jobs')
    db.exec('COMMIT')
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* 保留原始错误 */ }
    throw error
  } finally {
    db.exec('PRAGMA foreign_keys = ON')
  }
}

/**
 * 打开中枢任务库并做幂等迁移。
 *
 * 取舍：中枢用 SQLite 而不是 JSON——
 *   1. claim/append/complete 需要「读-判-写」原子完成，JSON 只能整文件覆写；
 *   2. tasks.revision 的 UPDATE ... WHERE revision=? 天然是乐观并发；
 *   3. project_locks / idempotency 需要唯一约束，JSON 无法表达。
 * JSON 只保留给配置与导入快照，不承载并发状态。
 *
 * @param {string} [file] 数据库路径；':memory:' 用于测试。
 * @returns {DatabaseSync}
 */
export function openHubDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA busy_timeout = 5000')
  db.exec('PRAGMA synchronous = NORMAL')
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  /* 顺序有讲究：先补列，再执行 schema.sql。
   * schema.sql 里有依赖新列的索引（如 idx_tasks_deleted ON tasks(deleted_at)），
   * 旧库上直接 exec 会在 CREATE INDEX 处报 "no such column"。
   * 全新库此时没有任何表，ensureColumns 是空转，随后 schema 一次建全，不受影响。 */
  ensureColumns(db)
  db.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'))
  ensureColumns(db)
  // 必须在 ensureColumns 之后：先补出 scope/workspace_id，重建时才能原样拷贝。
  ensureExperienceJobsScope(db)
  migrateLegacyDefaultPermission(db)
  migrateDismissedCardsToDeletedAt(db)
  /* 补建高频热路径索引（幂等）：消除 session/event 扫 tasks、经验任务与回执全表扫描。 */
  try {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_tasks_session ON tasks(assignment_session_id);
      CREATE INDEX IF NOT EXISTS idx_tasks_ws_updated ON tasks(workspace_id, updated_at);
      CREATE INDEX IF NOT EXISTS idx_tasks_schedule ON tasks(schedule_at);
      CREATE INDEX IF NOT EXISTS idx_exp_jobs_scope ON experience_jobs(scope, workspace_id, state, created_at);
      CREATE INDEX IF NOT EXISTS idx_exp_proposals_target ON experience_proposals(target_workspace_id, state);
      CREATE INDEX IF NOT EXISTS idx_ingress_receipts_batch ON ingress_receipts(batch_id);
    `)
  } catch { /* 索引补建失败不阻断启动 */ }
  return db
}

/**
 * 一次性迁移（2026-12-03）：把 meta.dismissed_cards 那份「已删除的卡」搬进
 * tasks.deleted_at，之后各端只认任务上的这一列。
 *
 * 旧表的形状是 { cardId: 删除时刻 }，cardId 可能是 legacy_card_id 也可能是
 * task_id，两种都要认。值有两种历史形态：
 *   - 正常时间戳（ms，> 1e12）；
 *   - 早期某条写入路径记成 1（布尔标记），手机端把它当「未删除」，
 *     结果这些卡在手机上永远删不掉。这里按「不知道具体时刻」处理：
 *     取任务自身的 updated_at 当删除时刻，语义上是「至少那时候就已经删了」。
 *
 * 幂等：迁移完写标记；失败的条目留在原表里，下次启动重试。
 */
function migrateDismissedCardsToDeletedAt(db) {
  try {
    const done = db.prepare("SELECT value FROM meta WHERE key = 'migrated_dismissed_to_deleted_at'").get()
    if (done) return
    const row = db.prepare("SELECT value FROM meta WHERE key = 'dismissed_cards'").get()
    /* 没有旧表就什么都不做，也不打标记：旧客户端可能这次启动之后才写进这张表，
     * 打了标记就再也不会迁了。这里只查一次 meta，成本可以忽略。 */
    if (!row) return
    let dismissed = {}
    try {
      const parsed = JSON.parse(row.value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) dismissed = parsed
    } catch { dismissed = {} }

    const byCard = db.prepare(
      'SELECT task_id, updated_at FROM tasks WHERE legacy_card_id = ? OR task_id = ? ORDER BY created_at DESC LIMIT 1'
    )
    const setDeleted = db.prepare('UPDATE tasks SET deleted_at = ? WHERE task_id = ? AND deleted_at = 0')
    let migrated = 0
    for (const [cardId, raw] of Object.entries(dismissed)) {
      if (!cardId) continue
      const hit = byCard.get(cardId, cardId)
      if (!hit) continue // 孤儿标记：对应的任务早就没了，忽略
      const stamp = Number(raw)
      const at = Number.isFinite(stamp) && stamp > 1e12 ? stamp : Number(hit.updated_at) || Date.now()
      if (setDeleted.run(at, hit.task_id).changes) migrated += 1
    }
    db.prepare("INSERT INTO meta(key, value) VALUES('migrated_dismissed_to_deleted_at', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run()
    if (migrated) {
      // 迁移也算一次数据变更：让各端下次拉取时走全量而不是增量。
      db.prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'epoch'").run()
    }
  } catch { /* 迁移失败不影响启动，下次再试 */ }
}

/* 一次性迁移：如通过环境变量配置了旧版默认 full access 根目录/标题，
 * 把它们写入 workspace_nodes.default_permission，之后由数据驱动。
 * 只在没有迁移标记时跑一次，并且只填空值——用户自己设过的权限不覆盖。 */
function migrateLegacyDefaultPermission(db) {
  try {
    const done = db.prepare("SELECT value FROM meta WHERE key = 'migrated_default_permission'").get()
    if (done) return
    const legacyRoots = String(process.env.DSH_HUB_LEGACY_FULL_ACCESS_ROOTS || '')
      .split(';')
      .map((s) => s.trim().split(String.fromCharCode(92)).join('/').toLowerCase().replace(/\/+$/, ''))
      .filter(Boolean)
    const legacyTitles = String(process.env.DSH_HUB_LEGACY_FULL_ACCESS_TITLES || '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
    const rows = db.prepare('SELECT workspace_id, title, path, default_permission FROM workspace_nodes').all()
    /* 空库先不打标记：等工作区登记进来之后的那次启动再迁移，
     * 否则新装环境下这条迁移永远不会生效。 */
    if (!rows.length) return
    const update = db.prepare("UPDATE workspace_nodes SET default_permission = 'danger-full-access' WHERE workspace_id = ?")
    for (const row of rows) {
      if (row.default_permission) continue
      const p = String(row.path || '').split(String.fromCharCode(92)).join('/').toLowerCase().replace(/\/+$/, '')
      const underRoot = legacyRoots.some((root) => p === root || p.indexOf(root + '/') === 0)
      if (underRoot || legacyTitles.includes(String(row.title || ''))) update.run(row.workspace_id)
    }
    db.prepare("INSERT INTO meta(key, value) VALUES('migrated_default_permission', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run()
  } catch { /* 迁移失败不影响启动，下次再试 */ }
}

/**
 * 同步事务。node:sqlite 的 API 是同步的，宿主进程也只有一个事件循环线程，
 * 因此事务内不存在 await 交错；仍用 BEGIN IMMEDIATE 防止第二个进程（如调试
 * 脚本）插入写事务。
 *
 * @template T
 * @param {DatabaseSync} db
 * @param {() => T} fn
 * @returns {T}
 */
const txDepth = new WeakMap()

export function tx(db, fn) {
  const depth = txDepth.get(db) || 0
  if (depth > 0) {
    const sp = `sp_hub_${depth}`
    txDepth.set(db, depth + 1)
    db.exec(`SAVEPOINT ${sp}`)
    try {
      const result = fn()
      db.exec(`RELEASE SAVEPOINT ${sp}`)
      return result
    } catch (error) {
      try { db.exec(`ROLLBACK TO SAVEPOINT ${sp}`) } catch {}
      try { db.exec(`RELEASE SAVEPOINT ${sp}`) } catch {}
      throw error
    } finally {
      txDepth.set(db, depth)
    }
  }
  txDepth.set(db, 1)
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      /* 回滚失败时保留原始错误 */
    }
    throw error
  } finally {
    txDepth.set(db, 0)
  }
}

/** 读取 meta 数值。 */
export function readMetaNumber(db, key, fallback = 0) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key)
  const value = row ? Number(row.value) : NaN
  return Number.isFinite(value) ? value : fallback
}

/** 写入 meta 文本/数值。 */
export function writeMeta(db, key, value) {
  db.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    String(value)
  )
}
