import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { registerProject, pathHash } from './identity.js'
import { tx } from './db.js'
import { HubError } from './errors.js'
import { locateSessionDir, migrateSessionLog, syncRegistryMembership, detachEverywhere, nativeIdsOf } from './session-migrate.js'
import { MemoryLinkMirror } from './memory-links.js'

export const MARKER = '.dsh-workspace.json'
export const pathKey = value => path.resolve(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
/* 身份卡长度上限：它每轮随快照注入该工作区的每个会话，太长会白烧 token。
 * 200 字足够写清「管哪个目录、交付什么、不做哪些事」。 */
const IDENTITY_MAX_LENGTH = 200
/* 与 DSH permission-presets 的预设名保持一致，看板直接拿它拼 /permission 命令。 */
const DEFAULT_PERMISSION_VALUES = ['read-only', 'workspace-write', 'danger-full-access']
const arr = value => JSON.parse(value || '[]')
const union = (...values) => [...new Set(values.flat())]
/* Windows 上 renameSync 常因 OneDrive 云占位 reparse point、目录被进程占用（DSH 经
 * junction 加载插件树 / WPS 打开文档 / 会话 cwd）等原因瞬时失败并抛 EPERM。
 * 这些错误往往是短时的，退避重试几次大多能成功；仍失败则抛带中文提示的 423。 */
const RETRYABLE_FS = new Set(['EPERM','EBUSY','EACCES'])
const renameRetryDelays = [60,150,350,700,1200]
function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) }
function renameDirSync(from, to) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(from, to) }
    catch (error) {
      if (!RETRYABLE_FS.has(error.code) || i >= renameRetryDelays.length) {
        if (RETRYABLE_FS.has(error.code)) {
          throw new HubError('WORKSPACE_LOCKED',423,
            `无法移动或重命名目录（${error.code}）：目标可能正被程序占用（如编辑器、WPS、同步网盘），或所在磁盘正在同步。请关闭占用该目录的程序后重试。`)
        }
        throw error
      }
      sleepSync(renameRetryDelays[i])
    }
  }
}
function fileId(dir) { const s = fs.statSync(dir, { bigint: true }); return `${s.dev}:${s.ino}` }
function marker(dir) {
  try { const m = JSON.parse(fs.readFileSync(path.join(dir, MARKER), 'utf8')); return m.version === 1 && typeof m.workspaceId === 'string' ? m.workspaceId : null } catch { return null }
}
function inside(parent, child) { return pathKey(child).startsWith(pathKey(parent) + '/') }
function isDriveRoot(dir) { return pathKey(path.parse(path.resolve(dir)).root) === pathKey(dir) }
function baseName(dir) { try { return path.basename(path.resolve(dir)) } catch { return '' } }
/* DSH 0.4.0+ 把工作区目录从 WorkspaceEntity.path 挪到了 environments 表里，
 * 通过 registry.environments.mainDirectory(defaultEnvironmentId) 读取。
 * 兼容旧版（w.path）与新版（defaultEnvironmentId → environments）。 */
export function nativeWorkspacePath(registry, w) {
  if (!w || typeof w !== 'object') return ''
  if (typeof w.path === 'string' && w.path) return w.path
  const envId = w.defaultEnvironmentId || (w.record && w.record.defaultEnvironmentId) || ''
  const environments = registry && registry.environments
  if (envId && environments) {
    try {
      if (typeof environments.mainDirectory === 'function') {
        const dir = environments.mainDirectory(envId)
        if (typeof dir === 'string' && dir) return dir
      }
      if (typeof environments.get === 'function') {
        const env = environments.get(envId)
        const resources = env && Array.isArray(env.resources) ? env.resources : []
        const dir = resources.find((item) => item && item.kind === 'dir' && typeof item.path === 'string' && item.path) || resources[0]
        if (dir && typeof dir.path === 'string' && dir.path) return dir.path
      }
    } catch { /* 宿主环境表不可读时退回空串，由调用方兜底跳过 */ }
  }
  return ''
}

export class WorkspaceManager {
  constructor({ db, home, registry, agents = null, activity = null, logger = console, scanLimit = 1800, scanDepth = 4, ctx = null, memoryLinkVault = null }) {
    Object.assign(this, { db, home, registry, agents, activity, logger, scanLimit, scanDepth, ctx })
    this.snapshotFile = path.join(home, 'dsh-super-hub', 'workspaces.json')
    this.memoryRoot = path.join(home, 'memories', 'projects')
    /* 记忆目录镜像（可选）：配置了 vault 目录才启用。 */
    this.memoryLinks = memoryLinkVault
      ? new MemoryLinkMirror({
          vaultDir: memoryLinkVault,
          memoriesRoot: path.join(home, 'memories'),
          logger,
        })
      : null
    this.chain = Promise.resolve()
    this.watchers = new Map()
    this.closed = false
    /* 同步节奏（2026-11-29 修）：syncNow 会 stat 每个工作区目录、对失联节点做
     * 递归 findCandidates 扫描，本机 49 个工作区实测单次要 49 秒（OneDrive 占位
     * 目录更慢）。而脑图每 10 秒轮询一次 GET /workspaces、且它和 PUT
     * /session-claims 都在请求路径里 await sync()——串行队列永远被 50 秒的扫描
     * 占满，拖拽请求排在队尾基本回不来，表现为「拖了没反应、没有提示」。
     * 所以：请求路径只读快照，同步合并到后台并限频。 */
    this.syncInFlight = null
    this.lastSyncAt = 0
    this.syncCooldownMs = 20_000
    this.scanCooldownMs = 10 * 60_000
    this.lastScanAt = new Map()
    this.lastSyncMs = 0
  }
  /* 立即返回当前快照，顺手在后台触发一次同步（同一时刻只有一个，且限频）。 */
  snapshotFast() {
    this.kickSync()
    return this.snapshot()
  }
  kickSync() {
    if (this.closed) return Promise.resolve(null)
    if (this.syncInFlight) return this.syncInFlight
    if (this.lastSyncAt && Date.now() - this.lastSyncAt < this.syncCooldownMs) return Promise.resolve(null)
    this.syncInFlight = this.sync()
      .then((result) => { this.lastSyncAt = Date.now(); return result })
      .catch((error) => { this.logger?.warn?.(`[workspaces] 后台同步失败：${error.message}`); return null })
      .finally(() => { this.syncInFlight = null })
    return this.syncInFlight
  }
  serial(fn) {
    const work = this.chain.then(() => { if (this.closed) throw new Error('workspace manager stopped'); return fn() })
    this.chain = work.catch(error => this.logger.warn?.(`[workspaces] ${error.message}`))
    return work
  }
  nativePath(w) { return nativeWorkspacePath(this.registry, w) }
  rows() { return this.db.prepare('SELECT * FROM workspace_nodes ORDER BY workspace_id').all() }
  row(id) {
    const row = this.db.prepare('SELECT * FROM workspace_nodes WHERE workspace_id = ?').get(id)
    if (!row) throw new HubError('WORKSPACE_NOT_FOUND', 404, '工作区未登记')
    return row
  }
  event(id, kind, payload) {
    this.db.prepare('INSERT INTO workspace_events(workspace_id, kind, payload, at) VALUES(?,?,?,?)')
      .run(id, kind, JSON.stringify(payload), Date.now())
  }
  publicRow(r) {
    return { workspaceId: r.workspace_id, identityKey: r.workspace_id, projectId: r.project_id,
      runtimeWorkspaceId: r.native_id, nativeIds: arr(r.native_ids), title: r.title, path: r.path,
      previousPaths: arr(r.previous_paths), memoryDirName: r.memory_dir_name,
      parentWorkspaceId: r.parent_id, parentMode: r.parent_mode, status: r.status,
      candidatePath: r.candidate_path, revision: r.revision, pathVersion: r.path_version,
      sessionIds: arr(r.session_ids), relocatedSessionIds: arr(r.stale_session_ids),
      notice: r.notice, identity: r.identity || '', defaultPermission: r.default_permission || '' }
  }
  snapshot() {
    let sessionClaims = {}
    try {
      const rows = this.db.prepare('SELECT session_id, workspace_id FROM session_workspace_claims').all()
      for (const row of rows) sessionClaims[row.session_id] = row.workspace_id
    } catch (error) {
      sessionClaims = {}
    }
    return { version: 1, nodes: this.rows().map(r => this.publicRow(r)), sessionClaims }
  }
  assertSession(id, sessionId) {
    const r = this.row(id)
    if (r.status !== 'available') throw new HubError('WORKSPACE_UNAVAILABLE',423,r.notice || '工作区目录待定位')
    const oldNative = this.registry.list().some(w => w.id !== r.native_id && arr(r.native_ids).includes(w.id) && (w.sessionIds || []).includes(sessionId))
    if (arr(r.stale_session_ids).includes(sessionId) || oldNative) throw new HubError('SESSION_PATH_STALE',409,'该会话仍使用旧目录，请在新目录接续任务')
  }
  publish() {
    fs.mkdirSync(path.dirname(this.snapshotFile), { recursive: true })
    const snapshot = this.snapshot()
    const tmp = `${this.snapshotFile}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), 'utf8')
    fs.renameSync(tmp, this.snapshotFile)
    /* 记忆目录镜像：把 projects/<hex> 映射成 Obsidian 里的中文名链接。
     * 挂在这里是因为所有变更（新建/改名/删除/重定位/合并）最终都会走 publish，
     * 且中枢本就有 15 秒定时 sync，无需额外监听。内部按指纹短路，稳态零文件操作，
     * 异常只 warn 不影响主流程。 */
    try {
      this.memoryLinks?.tick(snapshot.nodes)
    } catch (error) {
      this.logger?.warn?.(`[workspaces] 记忆目录镜像失败：${error.message}`)
    }
  }
  async active(r) {
    for (const related of this.rows().filter(w => w.workspace_id === r.workspace_id || inside(r.path,w.path))) {
      const task = this.db.prepare("SELECT 1 FROM tasks WHERE workspace_id = ? AND state = 'running'").get(related.workspace_id)
      if (task) return true
      for (const sid of arr(related.session_ids)) {
        if (this.agents?.get(sid)?.status === 'running') return true
        if (this.activity && (await this.activity(sid)).length) return true
      }
    }
    return false
  }
  watch(dir) {
    if (this.watchers.has(dir) || this.watchers.size >= 40 || pathKey(dir) === pathKey(os.homedir()) || path.parse(dir).root === dir) return
    try {
      const watcher = fs.watch(dir, { recursive: true, persistent: false }, () => { this.dirty = true })
      watcher.on('error', () => { watcher.close(); this.watchers.delete(dir) })
      this.watchers.set(dir, watcher)
    } catch { /* periodic scan is the portable fallback */ }
  }
  /* 标题必须等于真实文件夹名：脑图上的名字就是 r.title，一旦它是旧值（文件夹
   * 被改名、或早期登记留下的别名式标题），画布和磁盘就对不上了。这里在每次
   * 同步时把可用的节点标题压回 path.basename，并顺手清掉按旧路径残留的别名，
   * 否则别名优先级高于标题，改名后脑图仍显示旧名。 */
  alignTitles() {
    let changed = 0
    for (const r of this.rows()) {
      if (r.status !== 'available') continue
      if (!r.path || isDriveRoot(r.path)) continue
      const want = baseName(r.path)
      if (!want) continue
      if (r.title !== want) {
        this.db.prepare('UPDATE workspace_nodes SET title = ? WHERE workspace_id = ?').run(want, r.workspace_id)
        changed++
      }
      try {
        this.db.prepare('DELETE FROM workspace_aliases WHERE path_key = ?').run(pathKey(r.path))
      } catch { /* 别名表不存在时不影响标题对齐 */ }
    }
    return changed
  }
  installMarker(r) {
    const file = path.join(r.path, MARKER)
    if (fs.existsSync(file)) {
      if (marker(r.path) !== r.workspace_id) throw new HubError('WORKSPACE_MARKER_CONFLICT', 409, '目录身份标记与当前工作区不一致')
      return
    }
    fs.writeFileSync(file, JSON.stringify({ version: 1, workspaceId: r.workspace_id }), { encoding: 'utf8', flag: 'wx' })
  }
  /**
   * 同一路径出现两个身份时，把「没有项目、没有任务、没有会话归属」的幽灵
   * 并进有实体数据的那个，避免 re-locate 时 marker 与节点对不上。
   * 两边都有数据时不动，留给人工判断。
   */
  reconcileDuplicates() {
    const rows = this.rows()
    const groups = new Map()
    for (const row of rows) {
      const key = pathKey(row.path || '')
      if (!key) continue
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(row)
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue
      const isGhost = (row) => {
        if (row.project_id) return false
        const tasks = this.db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE workspace_id = ?').get(row.workspace_id).n
        const claims = this.db.prepare('SELECT COUNT(*) AS n FROM session_workspace_claims WHERE workspace_id = ?').get(row.workspace_id).n
        return tasks === 0 && claims === 0
      }
      const ghosts = group.filter(isGhost)
      const canon = group.find((row) => !ghosts.includes(row))
      if (!canon || !ghosts.length) continue
      for (const ghost of ghosts) {
        const ids = union(arr(canon.native_ids), arr(ghost.native_ids))
        const sessions = union(arr(canon.session_ids), arr(ghost.session_ids))
        const stale = union(arr(canon.stale_session_ids), arr(ghost.stale_session_ids))
        const fileIdValue = canon.file_id || ghost.file_id
        this.db.prepare(`UPDATE workspace_nodes SET native_ids = ?, session_ids = ?, stale_session_ids = ?, file_id = ? WHERE workspace_id = ?`)
          .run(JSON.stringify(ids), JSON.stringify(sessions), JSON.stringify(stale), fileIdValue, canon.workspace_id)
        this.db.prepare('UPDATE workspace_nodes SET parent_id = ? WHERE parent_id = ?').run(canon.workspace_id, ghost.workspace_id)
        this.db.prepare('DELETE FROM workspace_nodes WHERE workspace_id = ?').run(ghost.workspace_id)
        this.event(canon.workspace_id, 'merge-duplicate', { merged: ghost.workspace_id })
      }
    }
  }

  /* 把重复身份的 marker 改回当前节点。 */
  rebindMarker(dir, id) {
    if (!dir) return
    try {
      const current = marker(dir)
      if (current !== id) fs.writeFileSync(path.join(dir, MARKER), JSON.stringify({ version: 1, workspaceId: id }), 'utf8')
    } catch { /* 只读目录留给下次 */ }
  }

  async sync() { return this.serial(() => this.syncNow()) }
  async syncNow() {
    const startedAt = Date.now()
    const native = this.registry.list()
    let rows = this.rows()
    for (const w of native) {
      let known = rows.find(r => arr(r.native_ids).includes(w.id))
      if (!known) {
        const wPath = this.nativePath(w)
        if (!wPath) {
          this.logger?.warn?.(`[workspaces] 跳过缺少目录路径的原生工作区：${w.id || w.title || 'unknown'}`)
          continue
        }
        // A native registration for a relocated path is absorbed by its marker identity.
        const marked = marker(wPath)
        const byMarker = marked ? rows.find(r => r.workspace_id === marked) : null
        /* marker 只代表「同一目录身份」：同路径或原目录已不在了（搬迁）才吸收。
         * 子目录复制了父目录的 marker 时，两边都真实存在，不能并成一个。 */
        const samePath = byMarker && pathKey(byMarker.path) === pathKey(wPath)
        const relocated = byMarker && !fs.existsSync(byMarker.path)
        if (byMarker && (samePath || relocated)) {
          /* 删掉工作区再加回来会拿到新的 native id：同一目录身份要吸收进
           * native_ids，否则界面上会多出一个中枢不认识的「幽灵工作区」，
           * 拖拽从属关系时被登记校验挡住。 */
          const ids = union(arr(byMarker.native_ids), [w.id])
          const sessions = union(arr(byMarker.session_ids), w.sessionIds || [])
          this.db.prepare('UPDATE workspace_nodes SET native_id = ?, native_ids = ?, session_ids = ? WHERE workspace_id = ?')
            .run(w.id, JSON.stringify(ids), JSON.stringify(sessions), byMarker.workspace_id)
          continue
        }
        const p = registerProject(this.db, { workspaceId: w.id, rootPath: wPath, title: w.title,
          memoriesRoot: path.join(this.home, 'memories') })
        this.db.prepare(`INSERT INTO workspace_nodes(workspace_id,project_id,native_id,native_ids,title,path,memory_dir_name,session_ids)
          VALUES(?,?,?,?,?,?,?,?)`).run(w.id,p.projectId,w.id,JSON.stringify([w.id]),w.title || path.basename(wPath),wPath,p.memoryDirName,JSON.stringify(w.sessionIds || []))
        /* 复制目录会带走父级的 marker；这里把标记改回自己的 id，
         * 否则后续扫描会把它当成别人，落到 pending/missing。 */
        if (marked && marked !== w.id) {
          try { fs.writeFileSync(path.join(wPath, MARKER), JSON.stringify({ version: 1, workspaceId: w.id }), 'utf8') } catch { /* 只读目录留给下次再修 */ }
        }
        rows = this.rows()
      } else {
        const ids = union(arr(known.session_ids), w.sessionIds || [])
        this.db.prepare('UPDATE workspace_nodes SET session_ids = ? WHERE workspace_id = ?').run(JSON.stringify(ids), known.workspace_id)
      }
    }
    /* 父级重算必须放在「搬迁/重定位之后」：放在前面会拿旧路径算，刚移进父目录
     * 的节点还算不出新父级。下面这轮在 relocateNow 跑完之后才执行。 */
    this.alignTitles()
    for (const r of this.rows()) {
      this.watch(path.dirname(r.path))
      try {
        if (fs.statSync(r.path).isDirectory() && (!marker(r.path) || marker(r.path) === r.workspace_id)) {
          // A replacement folder at the old path is not the tracked folder.
          if (r.file_id && fileId(r.path) !== r.file_id && marker(r.path) !== r.workspace_id) throw new Error('identity changed')
          this.installMarker(r)
          this.db.prepare("UPDATE workspace_nodes SET file_id = ?, status = 'available', notice = '' WHERE workspace_id = ?")
            .run(fileId(r.path),r.workspace_id)
          continue
        }
      } catch { /* locate by immutable marker / filesystem identity below */ }
      /* 失联节点每次同步都递归找一遍太贵（单次可达几十秒）。同一节点 10 分钟内
       * 只扫一次，其余同步沿用上次结论——状态本来就没变，没必要重扫。 */
      const lastScan = this.lastScanAt.get(r.workspace_id) || 0
      if (r.status !== 'available' && startedAt - lastScan < this.scanCooldownMs) continue
      this.lastScanAt.set(r.workspace_id, startedAt)
      const candidates = await this.findCandidates(r)
      if (candidates.length === 1) {
        try { await this.relocateNow(r.workspace_id,candidates[0],r.revision) }
        catch (error) {
          this.db.prepare("UPDATE workspace_nodes SET status = 'pending', candidate_path = ?, notice = ? WHERE workspace_id = ?")
            .run(candidates[0],error.message,r.workspace_id)
        }
      } else {
        this.db.prepare('UPDATE workspace_nodes SET status = ?, notice = ? WHERE workspace_id = ?')
          .run(candidates.length > 1 ? 'conflict' : 'missing', candidates.length > 1 ? '发现多个相同身份目录，请手动定位' : '目录位置待定位：任务和记忆身份已保留',r.workspace_id)
      }
    }
    this.reconcileDuplicates()
    /* 层级跟随磁盘：所有路径都已定案（含刚重定位的），此时按物理包含重算父级。
     * 规则：有节点在物理上包含它 → 父级就是最近的已登记祖先；没有任何节点
     * 包含它 → 父级清空（文件夹已经搬出所有工作区目录，逻辑上就是顶层）。
     * 这样「资源管理器里拖文件夹」和「画布上拖节点」得到同一结果。 */
    {
      const all = this.rows()
      for (const r of all) {
        if (r.status !== 'available' || !r.path || isDriveRoot(r.path)) continue
        const parent = all.filter(p => p.workspace_id !== r.workspace_id && p.status === 'available' && !isDriveRoot(p.path) && inside(p.path, r.path))
          .sort((a, b) => b.path.length - a.path.length)[0]?.workspace_id || null
        if ((r.parent_id || null) === parent) continue
        /* 只在这条记录确实由磁盘决定层级时才清空，避免抹掉登记接口刚写入的逻辑父级。 */
        if (!parent && r.parent_mode !== 'physical') continue
        this.db.prepare("UPDATE workspace_nodes SET parent_id = ?, parent_mode = ?, revision = revision+1 WHERE workspace_id = ?")
          .run(parent, parent ? 'physical' : 'seeded', r.workspace_id)
        this.db.prepare('UPDATE projects SET parent_workspace_id = ? WHERE project_id = ?').run(parent, r.project_id)
        this.event(r.workspace_id, 'reparent', { previous: { parentWorkspaceId: r.parent_id, parentMode: r.parent_mode }, parentWorkspaceId: parent, source: 'physical-sync' })
      }
    }
    this.publish()
    this.dirty = false
    this.lastSyncMs = Date.now() - startedAt
    if (this.lastSyncMs > 3000) this.logger?.warn?.(`[workspaces] 同步耗时 ${Math.round(this.lastSyncMs / 1000)}s（${this.rows().length} 个节点）`)
    return this.snapshot()
  }
  async findCandidates(r) {
    const roots = union(this.rows().map(w => path.dirname(w.path)))
      .filter(dir => path.parse(dir).root !== dir && pathKey(dir) !== pathKey(os.homedir()))
    const queue = roots.map(dir => ({ dir, depth: 0 }))
    if (r.candidate_path) queue.unshift({dir:r.candidate_path,depth:this.scanDepth})
    const seen = new Set(), hits = new Set()
    let budget = this.scanLimit, truncated = false
    while (queue.length && budget-- > 0) {
      const {dir,depth} = queue.shift()
      if (seen.has(pathKey(dir))) continue
      seen.add(pathKey(dir))
      try {
        const st = await fs.promises.lstat(dir)
        if (!st.isDirectory() || st.isSymbolicLink()) continue
        if (marker(dir) === r.workspace_id || (!fs.existsSync(path.join(dir,MARKER)) && r.file_id && fileId(dir) === r.file_id)) hits.add(fs.realpathSync(dir))
        if (depth >= this.scanDepth) continue
        const entries = await fs.promises.readdir(dir,{withFileTypes:true})
        for (const e of entries) {
          if (queue.length >= this.scanLimit) { truncated = true; break }
          if (e.isDirectory() && !e.isSymbolicLink() && !['node_modules','.git','.dsh','.obsidian'].includes(e.name)) queue.push({dir:path.join(dir,e.name),depth:depth+1})
        }
      } catch { /* inaccessible directories do not destroy the identity record */ }
    }
    // Incomplete bounded searches cannot establish a unique identity safely.
    if (queue.length || truncated) return []
    return [...hits]
  }
  /* 工作区身份卡（2026-11-24）：一句话职责说明，每轮随快照注入该工作区的会话。
   * 只改中枢自己的库，不碰宿主注册表也不碰记忆文件——记忆插件通过
   * workspaces.json 投影读它，所以写完必须 publish()。
   * 空串 = 清除身份卡（回到「没设过」状态）。 */
  setIdentity(id, identity) {
    return this.serial(async () => {
      const r = this.row(id)
      const value = String(identity == null ? '' : identity).replace(/[\r\n]+/g, ' ').trim()
      if (value.length > IDENTITY_MAX_LENGTH) {
        throw new HubError('VALIDATION',400,`身份卡不能超过 ${IDENTITY_MAX_LENGTH} 个字符`)
      }
      const previous = r.identity || ''
      this.db.prepare('UPDATE workspace_nodes SET identity = ?, revision = revision+1 WHERE workspace_id = ?')
        .run(value, id)
      this.event(id, 'identity', { from: previous, to: value })
      this.publish()
      return { ok: true, workspaceId: id, identity: value, previous }
    })
  }
  /* 默认对话权限（2026-11-25）：这个工作区开新会话时套用的 permission 预设。
   * 空串 = 跟随母工作区（沿 parent_id 往上找第一个有值的祖先）。
   * 只写中枢自己的库并 publish()，真正的权限执行归看板建会话时那一步。 */
  setDefaultPermission(id, value) {
    return this.serial(async () => {
      const r = this.row(id)
      const raw = String(value == null ? '' : value).trim()
      if (raw && !DEFAULT_PERMISSION_VALUES.includes(raw)) {
        throw new HubError('VALIDATION', 400, '权限只能是 ' + DEFAULT_PERMISSION_VALUES.join(' / ') + ' 或留空继承')
      }
      const previous = r.default_permission || ''
      this.db.prepare('UPDATE workspace_nodes SET default_permission = ?, revision = revision+1 WHERE workspace_id = ?')
        .run(raw, id)
      this.event(id, 'default-permission', { from: previous, to: raw })
      this.publish()
      return { ok: true, workspaceId: id, defaultPermission: raw, previous }
    })
  }
  /* 沿 parent_id 往上找第一个设了权限的祖先；自己设了就用自己。 */
  effectivePermission(id) {
    let cursor = this.row(id)
    let guard = 0
    while (cursor && guard++ < 32) {
      const value = String(cursor.default_permission || '').trim()
      if (value) return { permission: value, from: cursor.workspace_id }
      cursor = cursor.parent_id ? this.row(cursor.parent_id) : null
    }
    return { permission: '', from: '' }
  }
  /* 拖拽：脑图里把 A 拖到 B 上 = 真的把文件夹 A 移动到 B 里面。
   * 只改数据库会让画布和资源管理器长期对不上，所以默认落盘；搬不动时
   * （跨盘、外部工作区、有任务在跑、同名冲突）整条操作失败且磁盘不动，
   * 绝不出现「画布变了、文件没动」的假同步。 */
  async setParent(id,parentId,expectedRevision,options = {}) {
    return this.serial(async () => {
      const r = this.row(id)
      if (expectedRevision !== r.revision) throw new HubError('REVISION_CONFLICT',409,'层级已变化，请刷新后重试')
      const parent = parentId !== null ? this.row(parentId) : null
      const rows = this.rows(), seen = new Set([id])
      let cursor = parentId
      while (cursor) {
        if (seen.has(cursor)) throw new HubError('WORKSPACE_CYCLE',409,'不能设为自身或自己的子工作区')
        seen.add(cursor); cursor = rows.find(w => w.workspace_id === cursor)?.parent_id
      }
      let movedTo = null
      const wantsDiskMove = options.moveOnDisk !== false && parent && r.path && parent.path
      if (wantsDiskMove && pathKey(parent.path) !== pathKey(path.dirname(r.path))) {
        /* 目标父级不是当前所在目录的父级，说明这是一次真实的搬家。 */
        this.assertDiskMutable(r)
        this.assertDiskMutable(parent)
        if (await this.active(r)) throw new HubError('WORKSPACE_BUSY',423,'该工作区仍有任务或会话在运行，移动会打断它们，已取消')
        const to = path.join(parent.path, baseName(r.path))
        if (pathKey(to) !== pathKey(r.path)) {
          if (fs.existsSync(to)) throw new HubError('PATH_BOUND',409,`目标目录下已有同名文件夹「${baseName(r.path)}」`)
          this.assertMovable(r.path, to)
          renameDirSync(r.path, to)
          this.rewriteDescendants(r.path, to)
          movedTo = to
        }
      }
      if (movedTo) {
        await this.relocateNow(id, movedTo, this.row(id).revision, { migrateMemory: options.migrateMemory !== false })
        this.event(id, 'move-disk', { from: r.path, to: movedTo, parentWorkspaceId: parentId, migrateMemory: options.migrateMemory !== false })
      }
      const previous = {parentWorkspaceId:r.parent_id,parentMode:r.parent_mode}
      tx(this.db,() => {
        this.db.prepare("UPDATE workspace_nodes SET parent_id = ?, parent_mode = 'explicit', revision = revision+1 WHERE workspace_id = ?").run(parentId,id)
        this.db.prepare('UPDATE projects SET parent_workspace_id = ? WHERE project_id = ?').run(parentId,r.project_id)
        this.event(id,'reparent',{previous,parentWorkspaceId:parentId,movedTo})
      })
      this.publish()
      return { ...this.snapshot(), previous, movedTo, workspace:this.publicRow(this.row(id)) }
    })
  }
  ensureMemoryAlias(r,newPath) {
    if (!/^[a-f0-9]{12}$/.test(r.memory_dir_name)) throw new HubError('MEMORY_ID_INVALID',409,'记忆身份格式异常')
    const canonical = path.join(this.memoryRoot,r.memory_dir_name)
    fs.mkdirSync(canonical,{recursive:true})
    const alias = path.join(this.memoryRoot,pathHash(newPath))
    if (pathKey(alias) === pathKey(canonical)) return
    try {
      fs.lstatSync(alias)
      if (pathKey(fs.realpathSync(alias)) !== pathKey(fs.realpathSync(canonical))) throw new HubError('MEMORY_ALIAS_CONFLICT',409,'新路径已有独立记忆，需先核对，未覆盖任何记忆')
    } catch(error) {
      if (error.code !== 'ENOENT') throw error
      fs.symlinkSync(canonical,alias,process.platform === 'win32' ? 'junction' : 'dir')
    }
  }
  async relocate(id,newPath,expectedRevision) { return this.serial(async () => {
    try { await this.relocateNow(id,newPath,expectedRevision); return this.snapshot() }
    finally { this.publish() }
  }) }
  async relocateNow(id,newPath,expectedRevision,options = {}) {
    const migrateMemory = options.migrateMemory !== false
    this.reconcileDuplicates()
    let r = this.row(id)
    if (expectedRevision !== r.revision) throw new HubError('REVISION_CONFLICT',409,'工作区已变化，请刷新重试')
    if (typeof newPath !== 'string' || !path.isAbsolute(newPath)) throw new HubError('VALIDATION',400,'请选择绝对目录路径')
    newPath = fs.realpathSync(newPath)
    if (!fs.statSync(newPath).isDirectory()) throw new HubError('VALIDATION',400,'目标不是文件夹')
    const marked = marker(newPath)
    if (marked !== id && marked) {
      /* marker 指向同一旧路径的另一个身份：先合并再继续，不让历史重复挡住搬迁。 */
      const dup = this.rows().find((row) => row.workspace_id === marked && pathKey(row.path) === pathKey(r.path))
      if (dup) {
        const ids = union(arr(r.native_ids), arr(dup.native_ids))
        const sessions = union(arr(r.session_ids), arr(dup.session_ids))
        const stale = union(arr(r.stale_session_ids), arr(dup.stale_session_ids))
        this.db.prepare('UPDATE workspace_nodes SET native_ids = ?, session_ids = ?, stale_session_ids = ?, file_id = COALESCE(file_id, ?) WHERE workspace_id = ?')
          .run(JSON.stringify(ids), JSON.stringify(sessions), JSON.stringify(stale), dup.file_id, id)
        this.db.prepare('UPDATE workspace_nodes SET parent_id = ? WHERE parent_id = ?').run(id, dup.workspace_id)
        this.db.prepare('DELETE FROM workspace_nodes WHERE workspace_id = ?').run(dup.workspace_id)
        r = this.row(id)
        this.rebindMarker(newPath, id)
      } else if (!this.rows().some((row) => row.workspace_id === marked) && r.file_id && fileId(newPath) === r.file_id) {
        /* marker 指向已经合并删除的旧身份，但目录的文件身份没变：就是同一个文件夹。 */
        this.rebindMarker(newPath, id)
      }
    }
    if (marker(newPath) !== id && (fs.existsSync(path.join(newPath,MARKER)) || !r.file_id || fileId(newPath) !== r.file_id)) throw new HubError('WORKSPACE_ID_MISMATCH',409,'该目录没有原工作区身份，未绑定')
    if (pathKey(newPath) === pathKey(r.path)) return
    if (fs.existsSync(r.path) && (marker(r.path) === id || (r.file_id && fileId(r.path) === r.file_id))) throw new HubError('WORKSPACE_COPY_CONFLICT',409,'原目录仍存在，目标可能是副本，未自动切换')
    if (this.rows().some(w => w.workspace_id !== id && pathKey(w.path) === pathKey(newPath))) throw new HubError('PATH_BOUND',409,'目标已属于其他工作区')
    if (await this.active(r)) {
      const notice = '相关任务或后台活动尚未结束；保留身份，等待安全重绑定'
      this.db.prepare("UPDATE workspace_nodes SET status='pending',candidate_path=?,notice=? WHERE workspace_id=?").run(newPath,notice,id)
      throw new HubError('WORKSPACE_BUSY',423,notice)
    }
    this.db.prepare("UPDATE workspace_nodes SET status = 'pending', candidate_path = ? WHERE workspace_id = ?").run(newPath,id)
    const nextMemoryDir = migrateMemory ? r.memory_dir_name : pathHash(newPath)
    if (migrateMemory) {
      this.ensureMemoryAlias(r,newPath)
    }
    const native = await this.registry.create(newPath,r.title)
    const nativeIds = union(arr(r.native_ids),[native.id])
    const sessions = union(arr(r.session_ids), ...arr(r.native_ids).map(nid => this.registry.get(nid)?.sessionIds || []))
    /* 逐会话把日志搬到新路径并挂到新登记条目：宿主 attachSession 会用会话头里
     * 不可变的 cwd 校验工作区路径，所以先搬文件（改写首帧 cwd）再 attach。
     * 成功搬过去的会话不再标 stale —— 它们已经真的跟过来了。 */
    const carried = []
    for (const sid of sessions) {
      try {
        this.moveSessionLog(sid, newPath)
        await this.attachSessionNative(sid, native)
        carried.push(sid)
      } catch (error) {
        this.logger?.warn?.(`[workspaces] 会话 ${String(sid).slice(8,16)} 未随目录迁移：${error.message}`)
      }
    }
    /* 搬移后，原先挂在旧注册条目上的会话会「指向已不存在的旧目录」，需要标 stale
     * 提示用户在新目录接续任务。已经跟过来的（carried）不标。 */
    const followsHere = (sid) => nativeIds.some((nid) => {
      const w = this.registry.get(nid)
      const wPath = this.nativePath(w)
      return w && wPath && fs.existsSync(wPath) && (w.sessionIds || []).includes(sid)
    })
    const staleSessions = union(arr(r.stale_session_ids), sessions).filter((sid) => !followsHere(sid))
    /* 子工作区随父目录一起换路径：逐个补登记、搬会话，避免子级全部变 stale。 */
    const oldRootPath = r.path
    const childRows = this.rows().filter((child) => child.path && pathKey(child.path) !== pathKey(newPath) && inside(newPath, child.path))
    const movedChildSessions = []
    for (const child of childRows) {
      const prev = arr(child.previous_paths)
      const oldChild = prev.length ? prev[prev.length - 1] : null
      if (!oldChild || !inside(oldRootPath, oldChild)) continue
      movedChildSessions.push({ child, oldChild })
    }
    tx(this.db,() => {
      this.db.prepare(`UPDATE workspace_nodes SET path=?,previous_paths=?,native_id=?,native_ids=?,
        session_ids=?,stale_session_ids=?,file_id=?,memory_dir_name=?,path_version=path_version+1,revision=revision+1,
        status='available',candidate_path=NULL,notice='' WHERE workspace_id=?`).run(newPath,JSON.stringify(union(arr(r.previous_paths),[r.path])),native.id,JSON.stringify(nativeIds),JSON.stringify(sessions),JSON.stringify(staleSessions),fileId(newPath),nextMemoryDir,id)
      // Pin the original memory directory when migrateMemory is enabled; otherwise allocate independent memory for newPath.
      this.db.prepare('UPDATE projects SET root_path=?,path_hash=?,updated_at=? WHERE project_id=?').run(newPath,pathHash(newPath),Date.now(),r.project_id)
      this.db.prepare(`INSERT INTO project_bindings(binding_id,project_id,workspace_id,root_path,path_hash,memory_dir_name,reason,note,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(randomUUID(),r.project_id,id,newPath,pathHash(newPath),nextMemoryDir,'tracked-relocation',migrateMemory ? '保留原记忆身份' : '未迁移原记忆，新路径启用独立记忆',Date.now())
      this.db.prepare("UPDATE skill_bindings SET scope_key = ? WHERE scope = 'workspace' AND lower(replace(scope_key,char(92),'/')) = ?")
        .run(path.resolve(newPath).replace(/[\\/]+$/,'').toLowerCase(),pathKey(r.path))
      this.db.prepare(`UPDATE workspace_aliases SET path_key = ? WHERE path_key = ?
        AND NOT EXISTS (SELECT 1 FROM workspace_aliases WHERE path_key = ?)`).run(pathKey(newPath),pathKey(r.path),pathKey(newPath))
      this.event(id,'relocate',{from:r.path,to:newPath,nativeId:native.id})
    })
    this.watch(path.dirname(newPath))
    /* 宿主注册表里可能还留着指向旧路径的条目（比如用户先在资源管理器里手动改名，
     * 再由 findCandidates 认回）。registry 只提供 create/get/delete，没有改路径的
     * 接口，所以这里只做「确认新路径已登记」，并把仍指向已消失旧路径的条目清掉，
     * 避免 workspace.json 里长期挂着一条死路径导致会话挂不回去。 */
    this.pruneRegistryPath(r.path, newPath, r.native_ids)
    /* 子工作区：父目录搬走后 path 已改写，但宿主登记与它们自己的会话日志还留在旧
     * 路径上。逐个补登记并搬会话，否则子级全部打不开。 */
    for (const item of movedChildSessions) {
      try { await this.relocateDescendant(this.row(item.child.workspace_id), item.oldChild) }
      catch (error) { this.logger?.warn?.(`[workspaces] 子工作区「${item.child.title}」未跟随搬迁：${error.message}`) }
    }
  }
  /* 子工作区跟随父目录：建新登记条目、搬会话、清旧条目。 */
  async relocateDescendant(row, oldPath) {
    if (!row || !row.path) return
    if (!this.registry || typeof this.registry.create !== 'function') return
    const native = await this.registry.create(row.path, row.title)
    const sessions = union(arr(row.session_ids), ...nativeIdsOf(row).map((nid) => this.registry.get(nid)?.sessionIds || []))
    const carried = []
    for (const sid of sessions) {
      try {
        this.moveSessionLog(sid, row.path)
        await this.attachSessionNative(sid, native)
        carried.push(sid)
      } catch (error) {
        this.logger?.warn?.(`[workspaces] 子工作区会话 ${String(sid).slice(8,16)} 未搬迁：${error.message}`)
      }
    }
    const stale = union(arr(row.stale_session_ids), sessions.filter((sid) => !carried.includes(sid)))
    const nativeIds = union(nativeIdsOf(row), [native.id])
    this.db.prepare(`UPDATE workspace_nodes SET native_id=?, native_ids=?, session_ids=?, stale_session_ids=?, revision=revision+1 WHERE workspace_id=?`)
      .run(native.id, JSON.stringify(nativeIds), JSON.stringify(sessions), JSON.stringify(stale), row.workspace_id)
    if (this.registry && typeof this.registry.list === 'function' && typeof this.registry.delete === 'function') {
      for (const w of this.registry.list() || []) {
        const wPath = this.nativePath(w)
        if (w && w.id && wPath && pathKey(wPath) === pathKey(oldPath)) { try { this.registry.delete(w.id) } catch { /* ignore */ } }
      }
    }
  }
  /* ── 会话跨工作区搬迁（拖拽/迁入共用） ────────────────────────── */
  /* 日志搬到目标 cwd：改首帧 cwd + 侧栏缓存；宿主登记另做。 */
  moveSessionLog(sessionId, toCwd) {
    if (!locateSessionDir(this.home, sessionId)) return { changed: false, reason: 'no-log' }
    return migrateSessionLog({ home: this.home, sessionId, toCwd })
  }
  /* 把「这个会话现在的 cwd 就是 newPath」同步给宿主【内存里的活会话头】。
   *
   * 为什么必须这么做：宿主的 Workspace.attachSession() 校验走的是
   *   this.host.readSessionHeader(id)
   *     → 先查 ctx.get('sessions')?.get(id) 的活实例头（命中就直接返回）
   *     → 再查启动时建好的 this.headers 缓存（命中就返回）
   *     → 两者都没有，才去 listStoredHeaders() 读磁盘。
   * 所以只要会话在本进程里活着，插件把日志首帧 cwd 改到新路径也没用：
   * attachSession 拿的还是内存里的旧 cwd，`cwd !== record.path` 必然成立，
   * 抛错 → 整段回滚。重启也救不了——拖拽这个动作本身就会把会话实例化进内存。
   *
   * 宿主没有提供「改 cwd」的公开 API，但活会话的 header 是 structuredClone
   * 出来的普通对象（未被 freeze），readSessionHeader 又是把这个【同一引用】
   * 塞进 headers 缓存的。所以就地改 header.cwd 一处，活实例和缓存同时生效，
   * 紧接着的 attachSession 校验即可通过。
   *
   * 热修说明：只动插件侧，宿主升级后若 header 被 freeze 或加了 setter 需要重新核对。 */
  syncLiveHeaderCwd(sessionId, newPath) {
    let canonical
    try { canonical = fs.realpathSync(newPath) } catch { return false }
    let patched = false
    const diag = { live: 'none', liveFrozen: null, cache: 'none', cacheFrozen: null, writer: 'none', index: false }

    // ① 活会话实例：readSessionHeader 的第一优先分支
    const ctx = this.ctx
    if (ctx && typeof ctx.get === 'function') {
      let live
      try { live = ctx.get('sessions')?.get(sessionId) } catch { live = undefined }
      if (live && live.header && typeof live.header === 'object') {
        diag.live = 'hit'
        const frozen = Object.isFrozen(live.header)
        diag.liveFrozen = frozen
        if (frozen) {
          /* 宿主 Session.header 是 deepFreeze 过的（validateSessionHeader 就地冻结），
           * 就地赋值会抛错——之前这里只打一条 warn 就放过了，结果 header 永远是旧 cwd。
           * 但 Session.header 只是普通类字段，整体换一个新对象即可（实例本身没冻结）。 */
          try {
            live.header = Object.freeze({ ...live.header, cwd: canonical })
            patched = true
            diag.live = 'replaced'
          } catch (error) {
            diag.live = 'replace-throw:' + error.message
            this.logger?.warn?.(`[workspaces] 活会话 header 已冻结且无法替换：${error.message}`)
          }
        } else {
          try { live.header.cwd = canonical; patched = true; diag.live = 'patched' } catch (error) {
            diag.live = 'throw:' + error.message
            this.logger?.warn?.(`[workspaces] 活会话 cwd 改写失败：${error.message}`)
          }
        }
      }
    } else {
      diag.live = 'no-ctx'
    }

    // ② 启动时建好的 header 索引：readSessionHeader 的第二优先分支（冷会话走这条）
    //    registry.headers 是 WorkspaceRegistry 的公开 class field（普通 Map），同进程可达。
    try {
      const headers = this.registry && this.registry.headers
      if (headers && typeof headers.get === 'function' && typeof headers.set === 'function') {
        const cached = headers.get(sessionId)
        if (cached && typeof cached === 'object') {
          const frozen = Object.isFrozen(cached)
          diag.cache = 'hit'; diag.cacheFrozen = frozen
          if (!frozen) {
            cached.cwd = canonical
            patched = true
            diag.cache = 'patched'
          } else {
            // 冻结时换一个浅拷贝放回去，缓存本身是可写的
            headers.set(sessionId, { ...cached, cwd: canonical })
            patched = true
            diag.cache = 'replaced'
          }
        }
      } else {
        diag.cache = 'no-headers-map'
      }
    } catch (error) {
      diag.cache = 'throw:' + error.message
      this.logger?.warn?.(`[workspaces] header 缓存改写失败：${error.message}`)
    }

    /* ③ 持久化写句柄自己的 header —— 这一处才是 append 真正用的。
     *
     * 为什么前三处不够（本机 2026-11-28 19:17 实测踩中）：
     *   宿主 append 的路径是
     *     session/event → JsonlBackendTracker.writers.get(id).enqueueLive()
     *       → JsonlSessionHandle.persistBatch(this.header, ...)
     *         → appendLines(header) → logPath(root, header.cwd, id) → open(path,'a')
     *   这里用的是【写句柄自己持有的 header 引用】，既不是 ctx.get('sessions') 的
     *   Session.header，也不是 registry.headers 缓存。所以只改前两处，UI 和
     *   attach 校验都正常，唯独写日志仍按旧 cwd 算路径 → 旧桶下目录已随迁移删除
     *   → ENOENT（报错路径的桶名还是旧工作区，日志却已经在新桶里）。
     * 写句柄的 header 同样被 deepFreeze 过，但它只是 handle 的普通类字段，
     * 换一个新对象即可。 */
    try {
      const persistence = ctx && typeof ctx.get === 'function' ? ctx.get('sessionPersistence') : null
      const tracker = persistence && persistence.tracker
      const writer = tracker && tracker.writers && typeof tracker.writers.get === 'function'
        ? tracker.writers.get(sessionId)
        : undefined
      if (writer && writer.header && typeof writer.header === 'object') {
        diag.writer = 'hit'
        if (Object.isFrozen(writer.header)) {
          writer.header = { ...writer.header, cwd: canonical }
          diag.writer = 'replaced'
        } else {
          writer.header.cwd = canonical
          diag.writer = 'patched'
        }
        patched = true
      } else {
        diag.writer = 'none'
      }
    } catch (error) {
      diag.writer = 'throw:' + error.message
      this.logger?.warn?.(`[workspaces] 写句柄 header 改写失败：${error.message}`)
    }

    // ④ 路径索引：只由调用方在「detach 完成之后」显式调用 rememberPathIndex，
    //    不在这里做——见 migrateSessionToWorkspace 的注释：索引指到新路径后再
    //    detach，旧工作区的 sessionIds getter 会把该会话过滤掉，导致摘不掉。
    this.logger?.info?.(`[workspaces] syncLiveHeaderCwd(${String(sessionId).slice(8, 16)}) patched=${patched} ${JSON.stringify(diag)}`)
    return { patched, diag }
  }
  /* 把宿主路径索引指向 canonical 路径。candidateMatches 靠它判断「该会话属于哪个路径」，
   * 既是 attach 落盘前的过滤条件，也是 sessionIds getter 的过滤条件。
   * 顺序很关键：必须先 detach（旧索引）再调这个（新索引），否则摘不掉旧工作区。 */
  rememberPathIndex(sessionId, newPath) {
    try {
      const canonical = fs.realpathSync(newPath)
      const host = this.registry && this.registry.host
      if (!host || typeof host.rememberSessionPath !== 'function') return false
      host.rememberSessionPath(sessionId, canonical)
      return true
    } catch { return false }
  }
  /* 绕开 attachSession 的 cwd 校验，直接把会话写进目标工作区。
   *
   * 为什么需要这条路：`Workspace.attachSession()` 会拿 readSessionHeader 的值做
   * `cwd !== record.path` 校验，而那个值可能来自内存里改不动的 header（宿主把
   * 会话头当不可变快照用）。只要校验通不过，无论磁盘改得多对都会整段回滚。
   *
   * 但「加进 sessionIds」这件事本身不需要 attachSession：
   *   - `detachSession()` 只改 sessionIds 数组，不做 cwd 校验；
   *   - `mutate(fn)` 是宿主自己的写入口（table.update → 内存 + 落盘），
   *     它在落盘前用 `candidateMatches(id, record.path)` 过滤，
   *     而 `host.rememberSessionPath(id, canonical)` 正是给这个索引赋值的公开钩子。
   * 所以：先把索引指到新路径，再走 mutate 加进去，就是完全合法的宿主写入，
   * 只是跳过了那次校验——语义上等价于「宿主已经认可该会话归属此路径」。
   */
  async attachSessionBypassingCwdCheck(sessionId, targetWs, newPath) {
    if (!targetWs || typeof targetWs.mutate !== 'function') {
      throw new HubError('SESSION_ATTACH_FAILED', 500, '目标工作区对象不支持写入（宿主接口变化）')
    }
    let canonical
    try { canonical = fs.realpathSync(newPath) } catch (error) {
      throw new HubError('SESSION_ATTACH_FAILED', 500, `目标路径无法解析：${error.message}`)
    }
    // 1) 先摘掉所有旧工作区。
    //    不能用 detachEverywhere：它遍历 `ws.sessionIds` getter，而这个 getter 会用
    //    candidateMatches(id, 本工作区路径) 过滤。索引一旦指向新路径，旧工作区就
    //    "看不见"该会话，detach 会静默空操作，registry 里就同时留着两处归属
    //    （本机 2026-11-28 实测踩中）。所以走原始 record.sessionIds，不看 getter。
    const detached = await this.detachRaw(sessionId)
    // 2) 现在才把索引指到新路径，让 mutate 的候选过滤认得它
    const host = this.registry && this.registry.host
    if (!host || typeof host.rememberSessionPath !== 'function') {
      throw new HubError('SESSION_ATTACH_FAILED', 500, '宿主未暴露 rememberSessionPath，无法建立归属索引')
    }
    host.rememberSessionPath(sessionId, canonical)
    // 3) 走宿主自己的 mutate 写进目标工作区
    await targetWs.mutate((record) => (record.sessionIds.includes(sessionId)
      ? record
      : { ...record, sessionIds: [sessionId, ...record.sessionIds] }))
    // 4) 内存里的 header 也尽量修正，避免界面继续读旧 cwd
    this.syncLiveHeaderCwd(sessionId, canonical)
    const dropped = detached.filter((d) => d.removed).map((d) => d.title || d.id)
    this.logger?.info?.(`[workspaces] ${String(sessionId).slice(8, 16)} 经 mutate 挂到 ${path.basename(canonical)}（跳过 cwd 校验；摘掉旧归属 ${dropped.length ? dropped.join(',') : '无'}）`)
    return { attached: true, bypassed: true, detachedFrom: dropped }
  }
  /* 从所有工作区摘掉这个会话，按【原始 record】判断在不在（不看 sessionIds getter）。
   *
   * 为什么不能用 detachEverywhere：`Workspace.sessionIds` getter 会用
   * candidateMatches(id, 本工作区路径) 过滤。会话的路径索引一旦指向新工作区，
   * 旧工作区就"看不见"它了，`detachSession()` 里的 includes 判断为 false，
   * 于是静默空操作 —— workspace.json 里就同时留着两处归属（本机实测踩中，
   * doctor 报「同一会话同时挂在 A 和 B」）。
   *
   * 所以这里直接读 ws.record.sessionIds（未经过滤的原始数组）判断，
   * 再用 ws.mutate 改写。全程不动路径索引。 */
  async detachRaw(sessionId) {
    const out = []
    if (!this.registry || typeof this.registry.list !== 'function') return out
    for (const ws of this.registry.list() || []) {
      if (!ws || typeof ws.mutate !== 'function') continue
      const raw = ws.record && Array.isArray(ws.record.sessionIds) ? ws.record.sessionIds : null
      if (!raw || !raw.includes(sessionId)) continue
      const before = raw.length
      try {
        await ws.mutate((record) => {
          if (!record.sessionIds.includes(sessionId)) return record
          return { ...record, sessionIds: record.sessionIds.filter((id) => id !== sessionId) }
        })
        const after = ws.record && Array.isArray(ws.record.sessionIds) ? ws.record.sessionIds.length : -1
        out.push({ id: ws.id, title: ws.title, before, after, removed: !ws.record.sessionIds.includes(sessionId) })
      } catch (error) {
        out.push({ id: ws.id, title: ws.title, before, error: error.message, removed: false })
      }
    }
    return out
  }

  /* 宿主登记：目标工作区 attach，其他工作区 detach。
   * 优先传工作区对象（create() 的返回值），拿不到再按 id / 路径解析。 */
  async attachSessionNative(sessionId, target) {
    let ws = target && typeof target === 'object' ? target : null
    if (!ws && this.registry && typeof this.registry.get === 'function') ws = this.registry.get(target)
    if (!ws && this.registry && typeof this.registry.resolveByPath === 'function' && typeof target === 'string') {
      try { ws = await this.registry.resolveByPath(target) } catch { ws = null }
    }
    return syncRegistryMembership(this.registry, sessionId, ws || target)
  }
  /* hub 节点清单：会话只挂在目标节点，其余摘掉并清 stale。 */
  syncNodeSessions(sessionId, targetNodeId) {
    for (const row of this.rows()) {
      const ids = arr(row.session_ids)
      const stale = arr(row.stale_session_ids)
      const isTarget = row.workspace_id === targetNodeId
      const nextIds = isTarget ? union(ids, [sessionId]) : ids.filter((id) => id !== sessionId)
      const nextStale = stale.filter((id) => id !== sessionId)
      if (JSON.stringify(nextIds) !== JSON.stringify(ids) || JSON.stringify(nextStale) !== JSON.stringify(stale)) {
        this.db.prepare('UPDATE workspace_nodes SET session_ids=?, stale_session_ids=?, revision=revision+1 WHERE workspace_id=?')
          .run(JSON.stringify(nextIds), JSON.stringify(nextStale), row.workspace_id)
      }
    }
  }
  /* 拖会话进工作区：搬日志 → 宿主登记迁移 → hub 节点清单。登记失败自动回滚文件。 */
  async migrateSessionToWorkspace(sessionId, targetNodeId) {
    const target = this.row(targetNodeId)
    if (!target || target.status !== 'available') throw new HubError('WORKSPACE_UNAVAILABLE', 423, '目标工作区不可用')
    if (!target.path || !fs.existsSync(target.path)) throw new HubError('WORKSPACE_MISSING', 409, '目标目录不存在')
    const oldNative = []
    if (this.registry && typeof this.registry.list === 'function') {
      for (const w of this.registry.list() || []) if (w && (w.sessionIds || []).includes(sessionId)) oldNative.push(w.id)
    }
    if (!locateSessionDir(this.home, sessionId)) return { moved: false, reason: 'no-log', toCwd: target.path }
    let targetWs = this.registry && typeof this.registry.get === 'function' ? this.registry.get(target.native_id) : null
    if (!targetWs && this.registry && typeof this.registry.resolveByPath === 'function') {
      try { targetWs = await this.registry.resolveByPath(target.path) } catch { targetWs = null }
    }
    let moved
    try { moved = this.moveSessionLog(sessionId, target.path) }
    catch (error) { throw new HubError('SESSION_MOVE_FAILED', 500, `会话日志搬迁失败：${error.message}`) }
    /* 日志已改写成新 cwd。接下来把会话挂进目标工作区，两条路：
     *   ① 先试宿主标准入口 attachSession —— 它会做 cwd 校验，最"正规"；
     *   ② 校验不通过（内存 header 改不动，详见 syncLiveHeaderCwd 注释）就退回
     *      attachSessionBypassingCwdCheck —— 仍然走宿主自己的 mutate/detach 写入口，
     *      只是跳过那一次 cwd 比较。
     * 两条都失败才回滚文件。 */
    const prevLiveCwd = this.syncLiveHeaderCwd(sessionId, target.path)
    /* 无论走哪条 attach 路，都必须先按【原始 record】把旧工作区摘干净。
     * 宿主的 syncRegistryMembership 里的 detach 循环读的是 `ws.sessionIds` getter，
     * 而该 getter 用 candidateMatches(id, 本工作区路径) 过滤——路径索引一旦指向新
     * 目标，旧工作区就"看不见"这个会话，detach 静默跳过，registry 里就留下两份归属
     * （本机 2026-11-28 17:00 实测踩中：53343f43 同时挂在 记忆系统 和 记忆整理）。
     * 所以先 detachRaw，再 attach。 */
    const prevDetached = await this.detachRaw(sessionId)
    try {
      await this.attachSessionNative(sessionId, targetWs)
    } catch (firstError) {
      try {
        await this.attachSessionBypassingCwdCheck(sessionId, targetWs, target.path)
      } catch (secondError) {
        if (moved.fromCwd && moved.fromCwd !== target.path) {
          try { this.moveSessionLog(sessionId, moved.fromCwd) } catch { /* 尽力回滚 */ }
          this.syncLiveHeaderCwd(sessionId, moved.fromCwd)
        }
        try { await this.detachRaw(sessionId) } catch { /* 尽力 */ }
        for (const nid of oldNative) { try { await this.attachSessionNative(sessionId, nid) } catch { /* 尽力 */ } }
        const why = `热修=${JSON.stringify(prevLiveCwd && prevLiveCwd.diag ? prevLiveCwd.diag : prevLiveCwd)} 兜底=${secondError.message}`
        throw new HubError('SESSION_ATTACH_FAILED', 500, `会话日志已搬，但宿主登记失败：${firstError.message}（已回滚）[${why}]`)
      }
      this.logger?.warn?.(`[workspaces] ${String(sessionId).slice(8, 16)} 标准 attach 被 cwd 校验拦下，已走 mutate 兜底`)
    }
    this.syncNodeSessions(sessionId, targetNodeId)
    return { moved: moved.changed !== false, fromCwd: moved.fromCwd || '', toCwd: target.path, frames: moved.frames || 0, liveHeaderPatched: !!(prevLiveCwd && prevLiveCwd.patched), liveHeaderDiag: prevLiveCwd && prevLiveCwd.diag ? prevLiveCwd.diag : null, detachedFrom: (prevDetached || []).filter((d) => d.removed).map((d) => d.title || d.id) }
  }
  /* 把宿主注册表中「仍指向旧路径」的残留条目删掉。删除只解除登记，不删会话文件；
   * DSH 对未知会话会在下次打开时按工作区重新归属。
   * 作用域刻意收得很紧：只删路径正好等于旧路径的条目。不按「路径不存在」扫别人
   * 的登记（会误删用户其他失效工作区），也不删 nativeIds 里路径仍存在的条目
   * （那些可能还挂着会话）。 */
  pruneRegistryPath(oldPath, newPath, nativeIds) {
    try {
      if (!this.registry || typeof this.registry.list !== 'function' || typeof this.registry.delete !== 'function') return 0
      const keep = pathKey(newPath)
      const gone = pathKey(oldPath)
      if (gone === keep) return 0
      let removed = 0
      for (const w of this.registry.list() || []) {
        const wPath = this.nativePath(w)
        if (!w || !wPath || !w.id) continue
        if (pathKey(wPath) !== gone) continue
        try { if (this.registry.delete(w.id)) removed++ } catch { /* 条目可能已被宿主回收 */ }
      }
      return removed
    } catch (error) {
      this.logger?.warn?.(`[workspaces] pruneRegistryPath: ${error.message}`)
      return 0
    }
  }

  /* ── 孤儿登记清理（在线，走宿主自己的 registry.delete） ──────────
   *
   * 为什么这件事必须走宿主 API：`~/.dsh/storages/workspace.json` 在宿主内存里有
   * 一份权威副本，运行期直写文件会在下次 flush 时被覆盖（本机 2026-11-27 实测）。
   * `registry.delete(id)` 会同时改内存与落盘，所以只有它能在 DSH 运行时生效。
   *
   * 判据（三条全部满足才删，宁可漏删不可错删）：
   *   ① 目录不存在；
   *   ② 该条目 0 个会话；
   *   ③ 同名的存活条目至少有一个（否则删完这个工作区就没了）。
   * 另外还会顺手把存活节点 native_ids 里指向已删 id 的残留摘掉，避免归属校验
   * 反复拿一条不存在的登记去比对。
   */
  listOrphanRegistrations() {
    const out = []
    if (!this.registry || typeof this.registry.list !== 'function') return out
    let all = []
    try { all = this.registry.list() || [] } catch { return out }
    const byTitle = new Map()
    for (const w of all) {
      if (!w || !w.id) continue
      const key = String(w.title || '').trim()
      byTitle.set(key, [...(byTitle.get(key) || []), w])
    }
    for (const w of all) {
      const wPath = this.nativePath(w)
      if (!w || !w.id || !wPath) continue
      if (fs.existsSync(wPath)) continue                    // ① 目录还在 → 不动
      if ((w.sessionIds || []).length) continue              // ② 还有会话 → 不动
      const siblings = (byTitle.get(String(w.title || '').trim()) || [])
        .map((x) => ({ x, path: this.nativePath(x) }))
        .filter((item) => item.x.id !== w.id && item.path && fs.existsSync(item.path))
      if (!siblings.length) continue                         // ③ 没有存活同名条目 → 不动
      out.push({
        id: w.id,
        title: w.title,
        path: wPath,
        survivorId: siblings[0].x.id,
        survivorPath: siblings[0].path,
        survivorSessions: (siblings[0].x.sessionIds || []).length,
      })
    }
    return out
  }
  /* 删掉孤儿登记；返回逐条结果。不改磁盘、不删会话文件。 */
  async pruneOrphanRegistrations({ apply = false } = {}) {
    const orphans = this.listOrphanRegistrations()
    const report = []
    if (!apply) return { applied: false, orphans, report }

    for (const o of orphans) {
      try {
        const ok = this.registry.delete(o.id)
        report.push({ ...o, deleted: !!ok })
        if (ok) this.event(o.survivorId, 'prune-orphan-registration', { removed: o.id, path: o.path, kept: o.survivorId })
      } catch (error) {
        report.push({ ...o, deleted: false, error: error.message })
      }
    }

    // 存活节点 native_ids 里摘掉已删 id
    const removed = new Set(report.filter((r) => r.deleted).map((r) => r.id))
    if (removed.size) {
      for (const row of this.rows()) {
        const natives = arr(row.native_ids)
        const kept = natives.filter((x) => !removed.has(x))
        if (kept.length === natives.length) continue
        this.db.prepare('UPDATE workspace_nodes SET native_ids = ?, revision = revision + 1 WHERE workspace_id = ?')
          .run(JSON.stringify(kept), row.workspace_id)
      }
    }
    await this.sync().catch(() => {})
    this.publish()
    return { applied: true, orphans, report, removedNativeIds: [...removed] }
  }

  /* ── 脑图 → 磁盘 ────────────────────────────────────────────────
   * 反向同步必须真的落到文件系统，否则画布和资源管理器各说各话。三条硬约束：
   * 目录必须仍带本工作区的 marker（绝不误动别人的文件夹）、不能有正在跑的任务
   * 或会话、移动目标不能落在自己的子树里（否则等于把文件夹搬进它自己）。 */
  assertDiskMutable(r) {
    if (!r.path || isDriveRoot(r.path)) throw new HubError('WORKSPACE_ROOT_READONLY', 409, '盘符根目录不能改名或移动')
    if (r.status !== 'available') throw new HubError('WORKSPACE_UNAVAILABLE', 423, r.notice || '工作区目录待定位')
    if (!fs.existsSync(r.path)) throw new HubError('WORKSPACE_MISSING', 409, '目录不存在，请先同步定位')
    if (marker(r.path) !== r.workspace_id) throw new HubError('WORKSPACE_ID_MISMATCH', 409, '该目录已不是本工作区身份，未改动磁盘')
  }
  /* 允许改写磁盘的范围：源与目标必须同盘、且公共祖先既不是盘符根也不是用户主目录。
   * 这条规则正好挡住 im（在 ~/.dsh）、deepseek-harness、D 盘的 obsidian brain
   * 这类「外部工作区」被误搬进根工作目录。 */
  assertMovable(from, to) {
    if (path.parse(path.resolve(from)).root.toLowerCase() !== path.parse(path.resolve(to)).root.toLowerCase())
      throw new HubError('WORKSPACE_CROSS_DEVICE', 409, '不能跨盘符移动文件夹')
    if (inside(from, to)) throw new HubError('WORKSPACE_CYCLE', 409, '不能把文件夹移动到它自己的子目录里')
    const a = pathKey(from).split('/'), b = pathKey(to).split('/')
    let i = 0
    while (i < a.length && i < b.length && a[i] === b[i]) i++
    const common = a.slice(0, i).join('/')
    if (!common || common === pathKey(path.parse(path.resolve(from)).root) || common === pathKey(os.homedir()))
      throw new HubError('WORKSPACE_OUT_OF_SCOPE', 409, '源目录与目标目录不在同一个可同步范围内，未改动磁盘')
  }
  /* 父目录被搬走后，子工作区的路径跟着一起变；不同步会让它们全部变成「待定位」。 */
  rewriteDescendants(from, to) {
    for (const row of this.rows()) {
      if (!row.path || pathKey(row.path) === pathKey(from)) continue
      if (!inside(from, row.path)) continue
      const next = to + row.path.slice(from.length)
      this.db.prepare('UPDATE workspace_nodes SET path = ?, previous_paths = ?, revision = revision+1 WHERE workspace_id = ?')
        .run(next, JSON.stringify(union(arr(row.previous_paths), [row.path])), row.workspace_id)
      this.db.prepare('UPDATE projects SET root_path = ?, path_hash = ? WHERE project_id = ?').run(next, pathHash(next), row.project_id)
    }
  }
  /* 改名：脑图里改名 = 真的重命名文件夹。名称必须等于文件夹名，因此不落别名。 */
  async renameByPath(targetPath, newName) { return this.serial(async () => {
    const row = this.rows().find(r => pathKey(r.path) === pathKey(targetPath))
    if (!row) throw new HubError('WORKSPACE_NOT_FOUND', 404, '该路径不是已登记的工作区')
    const name = String(newName == null ? '' : newName).trim()
    if (!name) throw new HubError('VALIDATION', 400, '名称不能为空')
    if (/[\\/:*?"<>|]/.test(name)) throw new HubError('VALIDATION', 400, '名称不能包含 \\ / : * ? " < > |')
    if (name.length > 40) throw new HubError('VALIDATION', 400, '名称不能超过 40 个字符')
    if (name === baseName(row.path)) return { ...this.snapshot(), changed: false, path: row.path, title: row.title }
    this.assertDiskMutable(row)
    if (await this.active(row)) throw new HubError('WORKSPACE_BUSY', 423, '该工作区仍有任务或会话在运行，改名会打断它们，已取消')
    const to = path.join(path.dirname(row.path), name)
    if (fs.existsSync(to)) throw new HubError('PATH_BOUND', 409, `同级已存在同名文件夹「${name}」`)
    this.assertMovable(row.path, to)
    renameDirSync(row.path, to)
    this.rewriteDescendants(row.path, to)
    await this.relocateNow(row.workspace_id, to, this.row(row.workspace_id).revision)
    this.db.prepare('UPDATE workspace_nodes SET title = ? WHERE workspace_id = ?').run(name, row.workspace_id)
    /* 宿主登记条目的标题也一起改，避免左侧工作区列表还显示旧名。 */
    try {
      const after = this.row(row.workspace_id)
      const native = this.registry && typeof this.registry.get === 'function' ? this.registry.get(after.native_id) : null
      if (native && typeof native.setTitle === 'function') await native.setTitle(name)
    } catch (error) {
      this.logger?.warn?.(`[workspaces] 工作区标题未同步到宿主：${error.message}`)
    }
    this.event(row.workspace_id, 'rename-disk', { from: row.path, to, name })
    this.publish()
    return { ...this.snapshot(), changed: true, path: to, title: name }
  }) }
  async close() {
    this.closed = true
    for (const watcher of this.watchers.values()) watcher.close()
    this.watchers.clear()
    await this.chain
  }
}
