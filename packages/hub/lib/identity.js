import { createHash, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { tx } from './db.js'
import { HubError } from './errors.js'

/**
 * 身份映射三列：
 *   workspace_id   宿主 workspace.json 的 uuid，随「删除工作区再添加」变化；
 *   project_id     中枢生成的一次性稳定 ID，业务只认它；
 *   memory_dir_name  ~/.dsh/memories/projects/<12-hex>，由 dsh-memory-evolve 决定。
 *
 * 12-hex 规则不是中枢发明的，必须与 dsh-memory-evolve 完全一致（见
 * profiles/desktop/node_modules/dsh-memory-evolve/lib/store.js 的 projectHash
 * 与 lib/sync/identity.js 的 resolveProjectId）：
 *   - 无同步初始化：sha1(cwd) 前 12 位，cwd 原样（反斜杠、大小写、Unicode 都不归一化）；
 *   - 已初始化 git 同步：sha1(normalizeRemoteUrl(remote)) 前 12 位。
 * 本文件是规则镜像（rule = memory-evolve/v1），不 import 已装插件，避免耦合。
 */

export const MEMORY_RULE_VERSION = 'memory-evolve/v1'

/** 与 memory-evolve projectHash 等价：sha1(cwd) 原样取前 12 位十六进制。 */
export function pathHash(cwd) {
  return createHash('sha1').update(String(cwd)).digest('hex').slice(0, 12)
}

/**
 * 远端 URL 归一化，逐条镜像 memory-evolve 的 normalizeRemoteUrl：
 * 去协议、去凭证、去 .git、去尾斜杠，host 小写，默认端口省略。
 * 不可共享形态（file://、盘符、Unix 绝对路径）返回 undefined。
 *
 * @param {string | undefined} url
 * @returns {string | undefined}
 */
export function normalizeRemoteUrl(url) {
  if (typeof url !== 'string') return undefined
  const trimmed = url.trim()
  if (trimmed === '') return undefined

  const isScpLike =
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) &&
    !/^[a-zA-Z]:[\\/]/.test(trimmed) &&
    /^[^@\s]+@[^:/\s]+:/.test(trimmed)
  if (isScpLike) {
    const host = trimmed.slice(trimmed.indexOf('@') + 1, trimmed.indexOf(':'))
    const repoPath = trimmed.slice(trimmed.indexOf(':') + 1)
    return normalizeUrlCore(`ssh://${host}/${repoPath}`)
  }

  if (/^file:\/\//.test(trimmed) || /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) {
    return undefined
  }
  return normalizeUrlCore(trimmed)
}

function normalizeUrlCore(input) {
  let parsed
  try {
    parsed = new URL(input)
  } catch {
    return undefined
  }
  if (!['https:', 'http:', 'ssh:', 'git:'].includes(parsed.protocol)) return undefined
  if (!parsed.hostname) return undefined

  let repoPath = parsed.pathname.replace(/\/+$/, '')
  if (repoPath === '') return undefined
  repoPath = repoPath.replace(/\.git$/, '')
  if (repoPath === '') return undefined

  const defaultPort = { 'https:': '443', 'http:': '80', 'ssh:': '22', 'git:': '9418' }[parsed.protocol]
  const port = parsed.port && parsed.port !== defaultPort ? `:${parsed.port}` : ''
  return `${parsed.hostname.toLowerCase()}${port}${repoPath}`
}

/** 远端身份目录名；无 remote 或归一化失败时返回 null。 */
export function remoteHash(url) {
  const key = normalizeRemoteUrl(url)
  return key ? createHash('sha1').update(key).digest('hex').slice(0, 12) : null
}

/**
 * 检测工作目录的主 git remote（origin 优先），只做本地查询、不联网。
 * 与 memory-evolve 的 resolveMainRemote 行为一致；失败返回 undefined。
 */
export function detectGitRemote(cwd) {
  const run = (args) => {
    try {
      const result = spawnSync('git', args, {
        cwd,
        encoding: 'utf8',
        timeout: 2000,
        windowsHide: true
      })
      if (result.status !== 0 || typeof result.stdout !== 'string') return undefined
      return result.stdout.trim()
    } catch {
      return undefined
    }
  }

  const origin = run(['remote', 'get-url', 'origin'])
  if (origin) return origin

  const names = run(['remote'])
  if (!names) return undefined
  const first = names.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0]
  if (!first) return undefined
  return run(['config', '--get', `remote.${first}.url`]) || undefined
}

/**
 * 解析项目应使用的记忆目录名。
 *
 * 与 memory-evolve resolveProjectDir 一致：只有远端身份目录已存在
 * PROVENANCE（即同步机制初始化过）时才用 remote-sha1，否则一律 path-sha1。
 * 中枢只读 PROVENANCE 是否存在，不创建、不改写记忆目录。
 *
 * @param {{ rootPath: string, gitRemote?: string | null, memoriesRoot?: string | null }} input
 */
export function resolveMemoryDir({ rootPath, gitRemote = null, memoriesRoot = null }) {
  const dirHash = pathHash(rootPath)
  const remoteKey = gitRemote ? normalizeRemoteUrl(gitRemote) : undefined
  const remoteDir = remoteKey ? createHash('sha1').update(remoteKey).digest('hex').slice(0, 12) : null
  const syncInitialized =
    Boolean(remoteDir) &&
    typeof memoriesRoot === 'string' &&
    existsSync(path.join(memoriesRoot, 'projects', /** @type {string} */ (remoteDir), 'PROVENANCE'))

  if (syncInitialized) {
    return {
      pathHash: dirHash,
      remoteKey,
      remoteHash: remoteDir,
      memoryRule: 'remote-sha1',
      memoryDirName: /** @type {string} */ (remoteDir)
    }
  }
  return {
    pathHash: dirHash,
    remoteKey: remoteKey ?? null,
    remoteHash: remoteDir,
    memoryRule: 'path-sha1',
    memoryDirName: dirHash
  }
}

function toProject(row) {
  return {
    projectId: row.project_id,
    workspaceId: row.workspace_id,
    parentWorkspaceId: row.parent_workspace_id,
    rootPath: row.root_path,
    pathHash: row.path_hash,
    remoteKey: row.remote_key,
    remoteHash: row.remote_hash,
    memoryRule: row.memory_rule,
    memoryDirName: row.memory_dir_name,
    title: row.title,
    state: row.state,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** 按宿主 workspaceId 查映射；未注册返回 null。 */
export function findProjectByWorkspace(db, workspaceId) {
  const row = db.prepare('SELECT * FROM projects WHERE workspace_id = ?').get(workspaceId)
  return row ? toProject(row) : null
}

/** 列出非 retired 项目。 */
export function listProjects(db) {
  return db
    .prepare("SELECT * FROM projects WHERE state <> 'retired' ORDER BY created_at, project_id")
    .all()
    .map(toProject)
}

function insertBinding(db, project, reason, note, now) {
  db.prepare(
    `INSERT INTO project_bindings(binding_id, project_id, workspace_id, root_path, path_hash, memory_dir_name, reason, note, created_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(randomUUID(), project.projectId, project.workspaceId, project.rootPath, project.pathHash, project.memoryDirName, reason, note, now)
}

/**
 * 注册项目身份（幂等）。初始化时序：
 *   1. 宿主侧创建真实子文件夹并注册工作区，拿到 workspaceId；
 *   2. 中枢调用本函数写入身份行（此时不要求 memory 目录已存在）；
 *   3. 中枢再创建首张卡片。
 * 同一路径换了 workspaceId（删了再加）时复用原 projectId，只重绑 workspace，
 * 避免卡片与记忆因 uuid 变化而分叉。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{
 *   workspaceId: string,
 *   rootPath: string,
 *   parentWorkspaceId?: string | null,
 *   registrationKey?: string | null,
 *   gitRemote?: string | null,
 *   memoriesRoot?: string | null,
 *   now?: number
 * }} input
 */
export function registerProject(db, input) {
  const workspaceId = String(input.workspaceId || '')
  const rootPath = String(input.rootPath || '')
  if (!workspaceId || !rootPath) {
    throw new HubError('VALIDATION', 400, 'workspaceId 与 rootPath 必填')
  }
  const now = input.now ?? Date.now()
  const title = typeof input.title === 'string' ? input.title.slice(0, 200) : ''
  const memory = resolveMemoryDir({
    rootPath,
    gitRemote: input.gitRemote ?? null,
    memoriesRoot: input.memoriesRoot ?? null
  })

  return tx(db, () => {
    const byWorkspace = db.prepare('SELECT * FROM projects WHERE workspace_id = ?').get(workspaceId)
    if (byWorkspace) {
      if (byWorkspace.root_path !== rootPath) {
        throw new HubError('WORKSPACE_BOUND_TO_OTHER_PATH', 409, '该 workspaceId 已绑定到其它目录', {
          projectId: byWorkspace.project_id,
          rootPath: byWorkspace.root_path
        })
      }
      /* 已登记的项目再次注册时必须尊重显式父级：新建子工作区的流程会先
       * service.create 拿到 workspaceId，再 POST /projects 补父级，此时
       * 该项目往往已被自动扫描登记过（parent 为空）。只更新 title 会让
       * 父级参数被静默丢弃，中枢里永远是顶层。 */
      const wantParent = input.parentWorkspaceId === undefined ? undefined : (input.parentWorkspaceId ?? null)
      const nextParent = wantParent === undefined ? byWorkspace.parent_workspace_id : wantParent
      const titleChanged = !!(title && byWorkspace.title !== title)
      if (titleChanged || nextParent !== byWorkspace.parent_workspace_id) {
        db.prepare('UPDATE projects SET title = ?, parent_workspace_id = ?, updated_at = ? WHERE project_id = ?')
          .run(title || byWorkspace.title, nextParent, now, byWorkspace.project_id)
        return toProject(db.prepare('SELECT * FROM projects WHERE project_id = ?').get(byWorkspace.project_id))
      }
      return toProject(byWorkspace)
    }

    const registrationKey = input.registrationKey ? String(input.registrationKey) : null
    if (registrationKey) {
      const byKey = db.prepare('SELECT * FROM projects WHERE registration_key = ?').get(registrationKey)
      if (byKey) {
        if (byKey.root_path !== rootPath) {
          throw new HubError('REGISTRATION_KEY_REUSED', 409, 'registrationKey 已用于其它目录', {
            projectId: byKey.project_id
          })
        }
        return toProject(byKey)
      }
    }

    const byPath = db
      .prepare("SELECT * FROM projects WHERE path_hash = ? AND state <> 'retired' ORDER BY created_at LIMIT 1")
      .get(memory.pathHash)
    if (byPath) {
      db.prepare(
        `UPDATE projects
            SET workspace_id = ?,
                parent_workspace_id = COALESCE(?, parent_workspace_id),
                updated_at = ?
          WHERE project_id = ?`
      ).run(workspaceId, input.parentWorkspaceId ?? null, now, byPath.project_id)
      if (title && byPath.title !== title) {
        db.prepare('UPDATE projects SET title = ? WHERE project_id = ?').run(title, byPath.project_id)
      }
      const rebound = toProject(db.prepare('SELECT * FROM projects WHERE project_id = ?').get(byPath.project_id))
      insertBinding(db, rebound, 'workspace-reregister', '同一真实目录换了 workspaceId', now)
      return rebound
    }

    const project = {
      projectId: randomUUID(),
      workspaceId,
      parentWorkspaceId: input.parentWorkspaceId ?? null,
      rootPath,
      pathHash: memory.pathHash,
      remoteKey: memory.remoteKey,
      remoteHash: memory.remoteHash,
      memoryRule: memory.memoryRule,
      memoryDirName: memory.memoryDirName,
      title,
      state: 'active',
      createdAt: now,
      updatedAt: now
    }
    db.prepare(
      `INSERT INTO projects(project_id, workspace_id, parent_workspace_id, root_path, path_hash, remote_key, remote_hash,
                            memory_rule, memory_dir_name, title, state, registration_key, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
    ).run(
      project.projectId,
      project.workspaceId,
      project.parentWorkspaceId,
      project.rootPath,
      project.pathHash,
      project.remoteKey,
      project.remoteHash,
      project.memoryRule,
      project.memoryDirName,
      project.title,
      registrationKey,
      now,
      now
    )
    insertBinding(db, project, 'register', '', now)
    return project
  })
}

/**
 * 目录移动/改名后重绑。
 *
 * 重要边界：中枢只更新映射，**不重命名、不创建、不删除** memory 目录。
 * path-sha1 项目移动后 memory_dir_name 必然变化，旧目录会变成孤儿；是否
 * 迁移属于记忆侧决策（见 PLAN.md「待决策」），本函数只返回 warning。
 *
 * @returns {{ project: object, memoryWarning: { oldDirName: string, newDirName: string, needsDecision: boolean } | null }}
 */
export function rebindProjectPath(db, input) {
  const projectId = String(input.projectId || '')
  const newRootPath = String(input.newRootPath || '')
  if (!projectId || !newRootPath) {
    throw new HubError('VALIDATION', 400, 'projectId 与 newRootPath 必填')
  }
  const now = input.now ?? Date.now()
  const memory = resolveMemoryDir({
    rootPath: newRootPath,
    gitRemote: input.gitRemote ?? null,
    memoriesRoot: input.memoriesRoot ?? null
  })

  return tx(db, () => {
    const current = db.prepare('SELECT * FROM projects WHERE project_id = ?').get(projectId)
    if (!current) throw new HubError('NOT_FOUND', 404, '项目不存在', { projectId })

    db.prepare(
      `UPDATE projects
          SET root_path = ?, path_hash = ?, remote_key = ?, remote_hash = ?,
              memory_rule = ?, memory_dir_name = ?, updated_at = ?
        WHERE project_id = ?`
    ).run(
      newRootPath,
      memory.pathHash,
      memory.remoteKey,
      memory.remoteHash,
      memory.memoryRule,
      memory.memoryDirName,
      now,
      projectId
    )
    const updated = toProject(db.prepare('SELECT * FROM projects WHERE project_id = ?').get(projectId))
    const moved = current.memory_dir_name !== updated.memoryDirName
    insertBinding(
      db,
      updated,
      input.reason ? String(input.reason) : 'path-change',
      moved ? `记忆目录候选由 ${current.memory_dir_name} 变为 ${updated.memoryDirName}，未自动迁移` : '',
      now
    )
    return {
      project: updated,
      memoryWarning: moved
        ? {
            oldDirName: current.memory_dir_name,
            newDirName: updated.memoryDirName,
            needsDecision: true
          }
        : null
    }
  })
}

function normalizeAlias(alias) {
  return String(alias || '').trim().toLowerCase()
}

/**
 * 添加用户确认过的项目别名。别名全局唯一，避免同一句需求命中两个项目。
 * 这是误判纠正的主要手段：用户说“这不是数据分析，是示例项目B”，就把别名绑到正确项目。
 */
export function addProjectAlias(db, input) {
  const alias = normalizeAlias(input.alias)
  if (!alias || alias.length > 40) {
    throw new HubError('VALIDATION', 400, 'alias 长度必须在 1-40 之间')
  }
  const projectId = String(input.projectId || '')
  const now = input.now ?? Date.now()
  return tx(db, () => {
    const project = db.prepare('SELECT * FROM projects WHERE project_id = ?').get(projectId)
    if (!project) throw new HubError('NOT_FOUND', 404, '项目不存在', { projectId })
    const taken = db.prepare('SELECT * FROM project_aliases WHERE alias = ?').get(alias)
    if (taken && taken.project_id !== projectId) {
      throw new HubError('ALIAS_TAKEN', 409, '别名已被其它项目占用', { alias, projectId: taken.project_id })
    }
    db.prepare(
      'INSERT INTO project_aliases(alias, project_id, created_by, created_at) VALUES(?, ?, ?, ?) ON CONFLICT(alias) DO UPDATE SET project_id = excluded.project_id'
    ).run(alias, projectId, input.actor ? String(input.actor) : 'user', now)
    return { alias, projectId }
  })
}

/** 删除别名（误绑时使用）。 */
export function removeProjectAlias(db, alias) {
  const normalized = normalizeAlias(alias)
  const result = db.prepare('DELETE FROM project_aliases WHERE alias = ?').run(normalized)
  if (result.changes === 0) throw new HubError('NOT_FOUND', 404, '别名不存在', { alias: normalized })
  return { alias: normalized, removed: true }
}

/** 列出别名；传 projectId 时只看该项目。 */
export function listProjectAliases(db, projectId = null) {
  const rows = projectId
    ? db.prepare('SELECT * FROM project_aliases WHERE project_id = ? ORDER BY alias').all(String(projectId))
    : db.prepare('SELECT * FROM project_aliases ORDER BY alias').all()
  return rows.map((row) => ({ alias: row.alias, projectId: row.project_id, createdAt: row.created_at }))
}
