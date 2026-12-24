/**
 * 技能绑定：工作区一组有序 skill（顺序即优先级），卡片（任务）可覆盖。
 *
 * 祖先链规则与 dsh-memory-hierarchy 完全一致（该插件的 lib/hierarchy.js）：
 *   - 优先采用中枢 workspaces.json 的逻辑父级，否则读取原生工作区登记表；
 *   - 边界感知的路径前缀判断（foo 不匹配 foobar，同路径不算祖先）；
 *   - 盘根、用户主目录这类泛父目录不当祖先；祖先最多 maxDepth 层，近 → 远。
 * 跨插件直接 import 会绑定另一个插件的内部路径，这里按同一规则实现并保持判定一致。
 *
 * 只做软引导：绑定只用于生成开场提示里的“优先读取下列 skill”，
 * 不注入 SKILL.md 全文，不设强制项，全局 skill 仍然可用。
 */

import { readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { homedir } from 'node:os'

import { HubError } from './errors.js'

/** 祖先深度上限，与 dsh-memory-hierarchy 的 maxDepth 默认值一致。 */
export const DEFAULT_MAX_DEPTH = 3
const MAX_SKILLS = 30
const MAX_NAME_LENGTH = 120

export function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

function cmpKey(p) {
  return resolve(p).replace(/[\\/]+$/, '').toLowerCase()
}

/** child 是否在 parent 之下（边界感知；同路径不算）。 */
export function isInside(parent, child) {
  if (typeof parent !== 'string' || typeof child !== 'string') return false
  const p = cmpKey(parent)
  const c = cmpKey(child)
  if (p === '' || c === '' || p === c) return false
  return c.startsWith(`${p}\\`) || c.startsWith(`${p}/`)
}

/** 盘根、用户主目录这类泛父目录不允许当祖先。 */
export function isTooBroad(p) {
  if (typeof p !== 'string' || p === '') return true
  const n = cmpKey(p)
  if (/^[a-z]:$/.test(n)) return true
  if (n === '' || n === cmpKey('/')) return true
  return n === cmpKey(homedir())
}

let registryCache = { file: '', mtime: 0, list: [] }

let managedCache = { file: '', mtime: 0, list: [] }

function managedRegistry(home) {
  const file = join(home, 'dsh-super-hub', 'workspaces.json')
  try {
    const mtime = statSync(file).mtimeMs
    if (managedCache.file === file && managedCache.mtime === mtime) return managedCache.list
    const data = JSON.parse(readFileSync(file, 'utf8'))
    const list = data.version === 1 && Array.isArray(data.nodes) ? data.nodes : []
    managedCache = { file, mtime, list }
    return list
  } catch { return [] }
}

/**
 * 读宿主的唯一工作区登记表（按 mtime 缓存）。
 * @returns {Array<{id: string, path: string, title: string}>}
 */
export function readWorkspaces(home = dshHome()) {
  const managed = managedRegistry(home)
  if (managed.length) return managed.map(n => ({id:n.workspaceId,path:n.path,title:n.title,parentWorkspaceId:n.parentWorkspaceId}))
  const file = join(home, 'storages', 'workspace.json')
  let st
  try {
    st = statSync(file)
  } catch {
    return []
  }
  if (registryCache.file === file && registryCache.mtime === st.mtimeMs) return registryCache.list
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    const table = raw?.tables?.workspaces ?? {}
    const environments = raw?.tables?.environments ?? {}
    const resolveDir = (w) => {
      if (!w || typeof w !== 'object') return ''
      if (typeof w.path === 'string' && w.path) return w.path
      const env = w.defaultEnvironmentId ? environments[w.defaultEnvironmentId] : null
      const resources = env && Array.isArray(env.resources) ? env.resources : []
      const dir = resources.find((item) => item && item.kind === 'dir' && typeof item.path === 'string' && item.path) || resources[0]
      return dir && typeof dir.path === 'string' ? dir.path : ''
    }
    /* 真实登记表里的 id 是对象键，值里没有 id 字段。 */
    const list = Object.entries(table)
      .map(([key, w]) => {
        const dir = resolveDir(w)
        return dir ? {
          id: String(w.id ?? key),
          path: dir,
          title: typeof w.title === 'string' && w.title ? w.title : basename(dir)
        } : null
      })
      .filter(Boolean)
    registryCache = { file, mtime: st.mtimeMs, list }
    return list
  } catch {
    return registryCache.file === file ? registryCache.list : []
  }
}

/** 工作区路径的全部祖先（近 → 远，最多 maxDepth 层）。 */
export function ancestorWorkspaces(workspacePath, { home = dshHome(), maxDepth = DEFAULT_MAX_DEPTH } = {}) {
  if (typeof workspacePath !== 'string' || workspacePath === '') return []
  const depth = Number.isFinite(maxDepth) && maxDepth > 0 ? Math.floor(maxDepth) : DEFAULT_MAX_DEPTH
  const nodes = managedRegistry(home)
  const own = nodes.find(n => cmpKey(n.path) === cmpKey(workspacePath))
  if (own) {
    const chain = [], seen = new Set([own.workspaceId])
    let parent = own.parentWorkspaceId
    while (parent && !seen.has(parent) && chain.length < depth) {
      seen.add(parent)
      const node = nodes.find(n => n.workspaceId === parent)
      if (!node) break
      chain.push({id:node.workspaceId,path:node.path,title:node.title})
      parent = node.parentWorkspaceId
    }
    return chain
  }
  const candidates = []
  for (const w of readWorkspaces(home)) {
    if (!isInside(w.path, workspacePath)) continue
    if (isTooBroad(w.path)) continue
    candidates.push(w)
  }
  candidates.sort((a, b) => b.path.length - a.path.length)
  return candidates.slice(0, depth)
}

/* ---------------- 存储 ---------------- */

function readBindings(db, scope, key) {
  return db
    .prepare('SELECT skill FROM skill_bindings WHERE scope = ? AND scope_key = ? ORDER BY position ASC')
    .all(scope, key)
    .map((row) => row.skill)
}

function normalizeSkills(value) {
  if (!Array.isArray(value)) throw new HubError('VALIDATION', 400, 'skills 必须是字符串数组')
  const out = []
  const seen = new Set()
  for (const raw of value) {
    if (typeof raw !== 'string') throw new HubError('VALIDATION', 400, 'skills 必须是字符串数组')
    const name = raw.trim()
    if (name === '') continue
    if (name.length > MAX_NAME_LENGTH) {
      throw new HubError('VALIDATION', 400, `单个 skill 名称不能超过 ${MAX_NAME_LENGTH} 个字符`, { skill: name.slice(0, 40) })
    }
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  if (out.length > MAX_SKILLS) throw new HubError('VALIDATION', 400, `一个绑定最多 ${MAX_SKILLS} 个 skill`)
  return out
}

/** 覆盖写一组绑定；返回写入结果与旧值（便于回退）。 */
export function setBindings(db, { scope, scopeKey = '', skills, now = Date.now() }) {
  if (scope !== 'global' && scope !== 'workspace' && scope !== 'task') {
    throw new HubError('VALIDATION', 400, '未知的绑定层级')
  }
  const list = normalizeSkills(skills)
  const key = scope === 'global' ? '' : String(scopeKey || '')
  if (scope !== 'global' && key === '') throw new HubError('VALIDATION', 400, '缺少绑定对象')
  const previous = readBindings(db, scope, key)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('DELETE FROM skill_bindings WHERE scope = ? AND scope_key = ?').run(scope, key)
    const insert = db.prepare(
      'INSERT INTO skill_bindings(scope, scope_key, skill, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    list.forEach((skill, index) => insert.run(scope, key, skill, index, now, now))
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return { scope, skills: list, previous }
}

function globalBindings(db) {
  return readBindings(db, 'global', '')
}

/** workspaceId → 登记表里的工作区；登记表缺失时退回中枢 projects 表。 */
export function findWorkspace(db, { workspaceId, home = dshHome() }) {
  if (typeof workspaceId !== 'string' || workspaceId === '') return null
  const hit = readWorkspaces(home).find((w) => w.id === workspaceId)
  if (hit) return hit
  const row = db.prepare('SELECT workspace_id, root_path, title FROM projects WHERE workspace_id = ?').get(workspaceId)
  if (!row || !row.root_path) return null
  return { id: row.workspace_id, path: row.root_path, title: row.title || basename(row.root_path) }
}

/**
 * 解析一个工作区的绑定：本层 → 最近有绑定的祖先 → 全局。
 * @returns {{skills: string[], source: 'workspace'|'ancestor'|'global'|'none', from: object|null}}
 */
export function resolveWorkspaceSkills(db, workspace, { home = dshHome(), maxDepth = DEFAULT_MAX_DEPTH } = {}) {
  if (!workspace || typeof workspace.path !== 'string' || workspace.path === '') {
    return { skills: [], source: 'none', from: null }
  }
  /* 分层合并：本层在前，母工作区由近到远追加，最后补全局；同名只保留一次，
   * 所以子工作区自己的绑定永远排在最前。 */
  const skills = []
  const seen = new Set()
  const add = (list) => {
    for (const skill of list) {
      const key = String(skill).trim()
      if (!key || seen.has(key)) continue
      seen.add(key)
      skills.push(key)
    }
  }
  const own = readBindings(db, 'workspace', cmpKey(workspace.path))
  add(own)
  let fromAncestor = null
  for (const ancestor of ancestorWorkspaces(workspace.path, { home, maxDepth })) {
    const inherited = readBindings(db, 'workspace', cmpKey(ancestor.path))
    if (!inherited.length) continue
    if (!fromAncestor) fromAncestor = ancestor
    add(inherited)
  }
  add(globalBindings(db))
  if (!skills.length) return { skills: [], source: 'none', from: null }
  return { skills, source: own.length ? 'workspace' : fromAncestor ? 'ancestor' : 'global', from: own.length ? workspace : fromAncestor }
}

function projectWorkspace(workspace) {
  return {
    workspaceId: workspace.id,
    path: workspace.path,
    title: workspace.title || basename(workspace.path) || workspace.path
  }
}

/**
 * 看板一次性拿到的绑定索引：
 *   {global, workspaces:[{workspaceId,path,title,skills,resolved}], tasks:{taskId:[skill]}}
 * 解析结果由中枢给出，客户端不再自己实现一遍祖先判定。
 */
export function skillIndex(db, { home = dshHome(), maxDepth = DEFAULT_MAX_DEPTH } = {}) {
  const workspaces = readWorkspaces(home).map((workspace) => {
    const own = readBindings(db, 'workspace', cmpKey(workspace.path))
    const resolved = resolveWorkspaceSkills(db, workspace, { home, maxDepth })
    return {
      ...projectWorkspace(workspace),
      skills: own,
      resolved: {
        skills: resolved.skills,
        source: resolved.source,
        from: resolved.from
          ? { workspaceId: resolved.from.id, path: resolved.from.path, title: resolved.from.title }
          : null
      }
    }
  })

  const tasks = {}
  const rows = db
    .prepare("SELECT scope_key, skill FROM skill_bindings WHERE scope = 'task' ORDER BY scope_key ASC, position ASC")
    .all()
  for (const row of rows) {
    if (!tasks[row.scope_key]) tasks[row.scope_key] = []
    tasks[row.scope_key].push(row.skill)
  }

  return { global: globalBindings(db), workspaces, tasks, maxDepth }
}

/** 卡片级覆盖；任务不存在时抛 404。 */
export function setTaskSkills(db, { taskId, skills, now = Date.now() }) {
  const task = db.prepare('SELECT task_id FROM tasks WHERE task_id = ?').get(String(taskId || ''))
  if (!task) throw new HubError('TASK_NOT_FOUND', 404, '任务不存在', { taskId: taskId || '' })
  return setBindings(db, { scope: 'task', scopeKey: task.task_id, skills, now })
}

/** 工作区级绑定；workspaceId 不在登记表（也不在 projects 表）时抛 404。 */
export function setWorkspaceSkills(db, { workspaceId, skills, home = dshHome(), now = Date.now() }) {
  const workspace = findWorkspace(db, { workspaceId, home })
  if (!workspace) throw new HubError('WORKSPACE_NOT_FOUND', 404, '工作区不存在', { workspaceId: workspaceId || '' })
  return setBindings(db, { scope: 'workspace', scopeKey: cmpKey(workspace.path), skills, now })
}

/** 执行会话该用哪些 skill：卡片覆盖优先，否则跟随工作区解析结果。 */
export function resolveTaskSkills(db, { taskId, home = dshHome() }) {
  const task = db
    .prepare('SELECT task_id, workspace_id FROM tasks WHERE task_id = ?')
    .get(String(taskId || ''))
  if (!task) throw new HubError('TASK_NOT_FOUND', 404, '任务不存在', { taskId: taskId || '' })

  const override = readBindings(db, 'task', task.task_id)
  if (override.length) return { skills: override, source: 'task', from: null }

  const workspace = findWorkspace(db, { workspaceId: task.workspace_id, home })
  if (!workspace) {
    const global = globalBindings(db)
    return { skills: global, source: global.length ? 'global' : 'none', from: null }
  }
  return resolveWorkspaceSkills(db, workspace, { home })
}
