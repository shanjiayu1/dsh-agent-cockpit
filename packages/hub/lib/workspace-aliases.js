/**
 * 工作区显示别名：只影响看板/大脑里的星球名字，不改宿主的工作区登记表。
 *
 * 宿主会回写 workspace.json，把别名写进去迟早会被覆盖；这里按归一化路径存到
 * 中枢自己的库里，登记表只负责提供默认标题。路径键统一成「正斜杠 + 小写 +
 * 去尾斜杠」，因此 Windows / POSIX 两侧拼出来的键一致。
 */

import { HubError } from './errors.js'

const MAX_ALIAS_LENGTH = 40

/** 路径归一化：与客户端 brainAliasKey 保持同一规则。 */
export function aliasKey(value) {
  return String(value || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase()
}

/** 全部别名：{ byPath: { [pathKey]: alias } }。 */
export function listWorkspaceAliases(db) {
  const rows = db.prepare('SELECT path_key, alias FROM workspace_aliases ORDER BY path_key ASC').all()
  const byPath = {}
  for (const row of rows) byPath[row.path_key] = row.alias
  return { byPath }
}

/**
 * 覆盖写一个工作区别名；alias 为空 = 回退到宿主登记的标题。
 * 返回 previous，方便调用方做撤销提示。
 */
export function setWorkspaceAlias(db, { path, alias, now = Date.now() }) {
  const key = aliasKey(path)
  if (!key) throw new HubError('VALIDATION', 400, '缺少工作区路径')
  const value = String(alias == null ? '' : alias).trim()
  if (value.length > MAX_ALIAS_LENGTH) {
    throw new HubError('VALIDATION', 400, `名称不能超过 ${MAX_ALIAS_LENGTH} 个字符`)
  }
  const row = db.prepare('SELECT alias FROM workspace_aliases WHERE path_key = ?').get(key)
  const previous = row ? row.alias : ''
  if (value === '') {
    db.prepare('DELETE FROM workspace_aliases WHERE path_key = ?').run(key)
  } else {
    db.prepare(
      `INSERT INTO workspace_aliases(path_key, alias, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(path_key) DO UPDATE SET alias = excluded.alias, updated_at = excluded.updated_at`
    ).run(key, value, now)
  }
  return { path: String(path), pathKey: key, alias: value, previous }
}
