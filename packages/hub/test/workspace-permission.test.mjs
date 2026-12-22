import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'

/* 每工作区默认对话权限（2026-11-25）：
 *  - workspace_nodes 多一列 default_permission；
 *  - 空 = 沿 parent_id 继承；
 *  - 老代码里写死的「核心目录下 full access」要迁移成数据，
 *    否则删掉硬编码就会静默丢功能。 */

const LEGACY_ROOT = path.join(os.tmpdir(), 'hub-legacy-core-root')

function withLegacyEnv(fn) {
  const prev = process.env.DSH_HUB_LEGACY_FULL_ACCESS_ROOTS
  process.env.DSH_HUB_LEGACY_FULL_ACCESS_ROOTS = LEGACY_ROOT
  try {
    return fn()
  } finally {
    if (prev === undefined) delete process.env.DSH_HUB_LEGACY_FULL_ACCESS_ROOTS
    else process.env.DSH_HUB_LEGACY_FULL_ACCESS_ROOTS = prev
  }
}

/* registerProject 只建 projects 行，workspace_nodes 由目录登记流程建，
 * 这里直接插一条最小行来代替登记。 */
function seedWorkspace(db, { id, title, wsPath, parentId = null, permission = '' }) {
  const project = registerProject(db, { workspaceId: id, rootPath: wsPath, title, now: 100 })
  db.prepare(`INSERT INTO workspace_nodes(workspace_id, project_id, native_id, title, path, memory_dir_name,
      parent_id, default_permission) VALUES(?,?,?,?,?,?,?,?)`)
    .run(id, project.projectId, id, title, wsPath, id.slice(0, 12).replace(/[^a-f0-9]/g, '0'), parentId, permission)
  return project
}

test('新库带 default_permission 列，默认空', (t) => {
  const db = openHubDb()
  t.after(() => db.close())
  const cols = db.prepare('PRAGMA table_info(workspace_nodes)').all().map((c) => c.name)
  assert.ok(cols.includes('default_permission'), '应有 default_permission 列')
})

test('登记的工作区默认是空（继承）', (t) => {
  const db = openHubDb()
  t.after(() => db.close())
  seedWorkspace(db, { id: 'ws-perm', title: 'perm ws', wsPath: path.join(os.tmpdir(), 'perm-ws') })
  const row = db.prepare('SELECT default_permission FROM workspace_nodes WHERE workspace_id = ?').get('ws-perm')
  assert.equal(row.default_permission, '')
})

test('硬编码规则迁移成数据：核心目录下的工作区自动拿到 full access', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-perm-'))
  const file = path.join(dir, 'hub.sqlite')
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* Windows 可能占用 */ } })

  /* 第一次打开：空库，迁移不打标记。 */
  let db = withLegacyEnv(() => openHubDb(file))
  seedWorkspace(db, { id: 'ws-legacy', title: '中枢系统', wsPath: path.join(LEGACY_ROOT, '中枢系统') })
  seedWorkspace(db, { id: 'ws-outside', title: '不在核心下', wsPath: path.join(os.tmpdir(), 'not-core-ws') })
  db.close()

  /* 第二次打开：应该把核心目录下的那个填成 danger-full-access。 */
  db = withLegacyEnv(() => openHubDb(file))
  const got = db.prepare('SELECT default_permission FROM workspace_nodes WHERE workspace_id = ?').get('ws-legacy')
  const untouched = db.prepare('SELECT default_permission FROM workspace_nodes WHERE workspace_id = ?').get('ws-outside')
  assert.equal(got.default_permission, 'danger-full-access', '核心目录下的应被迁移')
  assert.equal(untouched.default_permission, '', '核心外的应保持空')
  db.close()
})

test('迁移只跑一次，用户清空后不会被重新填回', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-perm2-'))
  const file = path.join(dir, 'hub.sqlite')
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } })

  let db = withLegacyEnv(() => openHubDb(file))
  seedWorkspace(db, { id: 'ws-legacy2', title: 'DSH插件', wsPath: path.join(LEGACY_ROOT, 'DSH插件') })
  db.close()

  db = withLegacyEnv(() => openHubDb(file))
  assert.equal(db.prepare('SELECT default_permission FROM workspace_nodes WHERE workspace_id = ?').get('ws-legacy2').default_permission, 'danger-full-access')
  /* 用户手动清空 = 想要继承 */
  db.prepare("UPDATE workspace_nodes SET default_permission = '' WHERE workspace_id = ?").run('ws-legacy2')
  db.close()

  db = withLegacyEnv(() => openHubDb(file))
  assert.equal(db.prepare('SELECT default_permission FROM workspace_nodes WHERE workspace_id = ?').get('ws-legacy2').default_permission, '', '迁移不应覆盖用户的选择')
  db.close()
})

test('用户设过的权限不会被迁移覆盖', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-perm3-'))
  const file = path.join(dir, 'hub.sqlite')
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } })

  let db = withLegacyEnv(() => openHubDb(file))
  seedWorkspace(db, { id: 'ws-readonly', title: '只读区', wsPath: path.join(LEGACY_ROOT, '只读区'), permission: 'read-only' })
  db.close()

  db = withLegacyEnv(() => openHubDb(file))
  assert.equal(db.prepare('SELECT default_permission FROM workspace_nodes WHERE workspace_id = ?').get('ws-readonly').default_permission, 'read-only')
  db.close()
})