/**
 * 工作区记忆目录 → Obsidian 库的「按脑图层级」中文名 junction 镜像。
 *
 * 背景：项目日志与 KEY 存放在 `<DSH_HOME>/memories/projects/<12位hex>/`，
 * hex 来自中枢 `workspace_nodes.memory_dir_name`，记忆插件（dsh-personal-memory）
 * 在 workspace-binding.js / hierarchy.js / store.js 里都按这个 hex 定位目录，
 * **目录名不能改**（workspace-binding.js:21 用 /^[a-f0-9]{12}$/ 硬校验）。
 *
 * 做法（方案 A）：真实记忆目录保持 hex 不变，用**目录 junction** 建一套中文名镜像，
 * 层级与脑图一致：
 *
 *   <vault>/DSH 记忆/
 *     核心/                        ← junction → projects/<核心hex>
 *       KEY.md MEMORY.md           ← 核心自己的记忆（junction 直接读到）
 *       记忆系统/                  ← junction → projects/<记忆系统hex>
 *         KEY.md MEMORY.md         ← 记忆系统自己的记忆
 *         记忆整理/ 技能管理/ ...   ← 再下一层 junction
 *     开发/ 科研/ 视频/ im/        ← 其它顶层
 *
 * 关键点：子工作区的 junction **放在父工作区的真实记忆目录里**（junction 的本质
 * 决定只能这样），从 Obsidian 透过父 junction 看进去就是完整层级。记忆插件只按
 * hex 读写 KEY.md/MEMORY.md，不递归子目录，所以多出的子 junction 对它无影响。
 *
 * 为什么不用文件 symlink / 硬链接（2026-12-07 实测）：
 *   - 文件 symlink 在本机被系统禁止（EPERM）
 *   - NTFS 硬链接虽然能建，但记忆插件用 writeFileSync(tmp)+renameSync 原子写，
 *     rename 会换新 inode，链接立刻断开
 *   - 只有目录 junction 稳定可靠（可嵌套、无需管理员权限）
 *
 * 触发：挂在 WorkspaceManager.publish() 末尾。publish() 在每次 syncNow() 结束
 * 以及所有变更（新建/改名/删除/重定位/合并）后都会调用，而中枢本就有 15 秒
 * 定时 sync（index.js COALESCE_TICK_MS），所以不需要额外的监听进程或定时器。
 *
 * 开销控制：每次先算「节点集合指纹」（标题+目录名+状态+父级），与上次相同就
 * 直接返回——稳态下只做一次字符串哈希，零文件操作（实测 0.06ms）。
 *
 * 安全约束（重要）：
 *   - 只在 vaultDir 和各记忆目录里建/删「指向 projects/<hex> 的 junction」
 *   - 删除前用 lstatSync 确认「是符号链接」，真实目录/文件一律跳过并告警
 *   - 删链接用 unlinkSync（不递归），目标目录不受影响
 *   - 任何异常只 warn，绝不 throw，不影响中枢主流程
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

/** 目标目录里由本模块管理的名字前缀，用于识别与清理。 */
const MANAGED = Symbol.for('dsh-super-hub.memory-links')

/** Windows 文件名非法字符（工作区标题用作文件夹名时要先挡掉）。 */
const ILLEGAL = /[\\/:*?"<>|]/

/** 单次同步最多处理多少个节点（防御异常大的登记表）。 */
const MAX_NODES = 500

/**
 * 把工作区标题规整成合法文件夹名。
 * @param {string} title
 * @returns {string} 合法名；不可用时返回空串（该节点跳过）。
 */
export function safeFolderName(title) {
  const raw = String(title ?? '').trim()
  if (raw === '') return ''
  // Windows 保留字符替换成下划线；去掉结尾的点和空格（资源管理器不允许）。
  let name = raw.replace(new RegExp(ILLEGAL.source, 'g'), '_').replace(/[. ]+$/, '')
  if (name === '' || name === '.' || name === '..') return ''
  // Windows 保留设备名。
  if (/^(CON|PRN|AUX|NUL|COM\d|LPT\d)$/i.test(name)) name = `_${name}`
  // 路径长度余量：留出 vaultDir 与后续文件名的空间。
  if (name.length > 120) name = name.slice(0, 120)
  return name
}

/**
 * 节点集合指纹：标题 + 记忆目录名 + 状态 + 父级。任一变化即视为需要重新同步。
 * 加入 parentWorkspaceId 是为了层级调整（换父级）也能触发重建。
 * @param {Array<object>} nodes - snapshot().nodes
 * @returns {string} 12 位十六进制摘要。
 */
export function fingerprintOf(nodes) {
  const list = (Array.isArray(nodes) ? nodes : [])
    .map((n) => [
      String(n.title ?? ''),
      String(n.memoryDirName ?? ''),
      String(n.status ?? ''),
      String(n.parentWorkspaceId ?? ''),
    ].join('\u0001'))
    .sort()
    .join('\u0002')
  return createHash('sha1').update(list).digest('hex').slice(0, 12)
}

/**
 * 判断一个路径当前是不是符号链接/junction（不跟随）。
 * @param {string} target
 * @returns {'link'|'dir'|'file'|'absent'}
 */
function kindOf(target) {
  try {
    const st = fs.lstatSync(target)
    if (st.isSymbolicLink()) return 'link'
    return st.isDirectory() ? 'dir' : 'file'
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return 'absent'
    return 'absent'
  }
}

/** 读链接当前指向的绝对路径（失败返回 null）。 */
function linkTargetOf(target) {
  try {
    const raw = fs.readlinkSync(target)
    return path.resolve(path.dirname(target), raw)
  } catch {
    return null
  }
}

/** 路径比较用的归一化（Windows 大小写不敏感）。 */
const normKey = (value) => path.resolve(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** 合法的 hex 记忆目录名。 */
const isHexDir = (value) => /^[a-f0-9]{12}$/.test(String(value ?? ''))

/**
 * 同步一次层级链接镜像。
 *
 * @param {object} input
 * @param {Array<object>} input.nodes - WorkspaceManager.snapshot().nodes
 * @param {string} input.vaultDir - Obsidian 库下的目标目录（如 `<vault>/DSH 记忆`）
 * @param {string} input.memoriesRoot - `<DSH_HOME>/memories`
 * @param {object} [input.logger] - 日志器（warn/info）
 * @param {boolean} [input.dryRun] - true 时只计算不落盘（预览用）
 * @returns {{ok: boolean, skipped?: string, fingerprint: string, created: number,
 *   removed: number, relinked: number, kept: number, skippedNodes: number,
 *   details: Array<object>}}
 */
export function syncMemoryLinks(input) {
  const logger = input.logger || console
  const dryRun = input.dryRun === true
  const vaultDir = String(input.vaultDir || '')
  const memoriesRoot = String(input.memoriesRoot || '')
  const nodes = Array.isArray(input.nodes) ? input.nodes : []
  const fingerprint = fingerprintOf(nodes)
  const details = []
  const result = { ok: true, fingerprint, created: 0, removed: 0, relinked: 0, kept: 0, skippedNodes: 0, details }

  if (vaultDir === '') return { ...result, ok: false, skipped: '未配置 vaultDir' }
  if (memoriesRoot === '') return { ...result, ok: false, skipped: '未配置 memoriesRoot' }
  const projectsRoot = path.join(memoriesRoot, 'projects')

  /* 目标目录必须已存在：本模块只负责「往里建链接」，不替用户创建 Obsidian 库结构。
   * 若父目录（库根）存在但目标子目录不存在，则创建它——这是本模块自己的命名空间。 */
  try {
    if (!fs.existsSync(vaultDir)) {
      if (!dryRun) fs.mkdirSync(vaultDir, { recursive: true })
      details.push({ action: 'mkdir', path: vaultDir })
    }
  } catch (error) {
    return { ...result, ok: false, skipped: `无法创建目标目录：${error.message}` }
  }

  /* ---------- 1) 计算期望的层级映射 ---------- */
  const byId = new Map()
  for (const n of nodes) byId.set(String(n.workspaceId ?? ''), n)

  /** @type {Array<{linkPath: string, targetDir: string, folder: string, dirName: string, title: string, parentHex: string|null}>} */
  const wantLinks = []
  /** @type {Set<string>} vaultDir 下期望的 junction 名（小写） */
  const wantTopKeys = new Set()
  /** @type {Map<string, Set<string>>} 父 hex → 该父记忆目录里期望的 junction 名（小写） */
  const wantChildKeys = new Map()
  /** @type {Set<string>} 需要确保存在的记忆目录 hex */
  const needDirs = new Set()
  let skippedNodes = 0

  for (const node of nodes.slice(0, MAX_NODES)) {
    if (String(node.status || '') !== 'available') { skippedNodes++; continue }
    const folder = safeFolderName(node.title)
    const dirName = String(node.memoryDirName || '')
    if (folder === '' || !isHexDir(dirName)) { skippedNodes++; continue }
    needDirs.add(dirName)

    // 父节点必须也是 available 且有合法目录，否则当顶层处理（避免链接丢失）
    const parent = node.parentWorkspaceId ? byId.get(String(node.parentWorkspaceId)) : null
    const parentHex = parent && String(parent.status || '') === 'available' && isHexDir(parent.memoryDirName)
      ? String(parent.memoryDirName)
      : null

    if (parentHex) {
      needDirs.add(parentHex)
      let keys = wantChildKeys.get(parentHex)
      if (!keys) { keys = new Set(); wantChildKeys.set(parentHex, keys) }
      // 同一父下同名防御（中枢无重名，但保险）
      let finalName = folder
      if (keys.has(finalName.toLowerCase())) {
        let n = 2
        while (keys.has(`${finalName} (${n})`.toLowerCase())) n++
        finalName = `${finalName} (${n})`
      }
      keys.add(finalName.toLowerCase())
      wantLinks.push({
        linkPath: path.join(projectsRoot, parentHex, finalName),
        targetDir: path.join(projectsRoot, dirName),
        folder: finalName, dirName, title: String(node.title ?? ''), parentHex,
      })
    } else {
      let finalName = folder
      if (wantTopKeys.has(finalName.toLowerCase())) {
        let n = 2
        while (wantTopKeys.has(`${finalName} (${n})`.toLowerCase())) n++
        finalName = `${finalName} (${n})`
      }
      wantTopKeys.add(finalName.toLowerCase())
      wantLinks.push({
        linkPath: path.join(vaultDir, finalName),
        targetDir: path.join(projectsRoot, dirName),
        folder: finalName, dirName, title: String(node.title ?? ''), parentHex: null,
      })
    }
  }

  /* ---------- 2) 确保源目录存在（全建模式） ----------
   * junction 要求目标存在。工作区从没写过记忆时记忆目录并不存在，先建空目录；
   * 空目录对记忆插件无害——它本来也是按需创建该目录的。 */
  for (const hex of needDirs) {
    const p = path.join(projectsRoot, hex)
    let exists = false
    try { exists = fs.statSync(p).isDirectory() } catch { exists = false }
    if (!exists) {
      if (!dryRun) {
        try {
          fs.mkdirSync(p, { recursive: true })
          details.push({ action: 'mkdir-source', dirName: hex, path: p })
        } catch (error) {
          logger.warn?.(`[memory-links] 无法创建记忆目录 ${hex}：${error.message}`)
          details.push({ action: 'error', dirName: hex, reason: error.message })
        }
      } else {
        details.push({ action: 'mkdir-source', dirName: hex, path: p })
      }
    }
  }

  /* ---------- 3) 逐条对齐期望链接 ---------- */
  for (const info of wantLinks) {
    const { linkPath, targetDir, folder, dirName } = info
    // 确保 linkPath 的父目录存在（顶层=vaultDir；子层=父记忆目录，已在第2步确保）
    const parentDir = path.dirname(linkPath)
    if (!dryRun && !fs.existsSync(parentDir)) {
      try { fs.mkdirSync(parentDir, { recursive: true }) } catch (error) {
        logger.warn?.(`[memory-links] 无法创建链接父目录 ${parentDir}：${error.message}`)
        details.push({ action: 'error', folder, reason: error.message })
        continue
      }
    }

    const kind = kindOf(linkPath)
    let wasRelinked = false
    if (kind === 'link') {
      const current = linkTargetOf(linkPath)
      if (current && normKey(current) === normKey(targetDir)) {
        result.kept++
        continue
      }
      // 指向了别处（工作区改名/换父级/目录名变化）→ 删了重建
      if (!dryRun) {
        try { fs.unlinkSync(linkPath) } catch (error) {
          logger.warn?.(`[memory-links] 无法移除旧链接 ${folder}：${error.message}`)
          continue
        }
      }
      wasRelinked = true
      result.relinked++
    } else if (kind === 'dir' || kind === 'file') {
      /* 真实目录/文件占用了目标名：绝不删除，记一条告警让用户自己处理。
       * 典型情况是用户手建了同名文件夹。 */
      logger.warn?.(`[memory-links] 跳过「${folder}」：目标已存在且不是链接（${kind}）`)
      details.push({ action: 'skip-occupied', folder, reason: `已存在${kind === 'dir' ? '真实目录' : '文件'}` })
      continue
    }

    // 建 junction（Windows 无需管理员权限；其它平台用 dir 符号链接）
    if (!dryRun) {
      try {
        fs.symlinkSync(targetDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
        if (!wasRelinked) result.created++
        details.push({ action: wasRelinked ? 'relink' : 'create', folder, dirName, parentHex: info.parentHex, target: targetDir })
      } catch (error) {
        logger.warn?.(`[memory-links] 无法创建链接「${folder}」：${error.message}`)
        details.push({ action: 'error', folder, reason: error.message })
      }
    } else {
      if (!wasRelinked) result.created++
      details.push({ action: wasRelinked ? 'relink' : 'create', folder, dirName, parentHex: info.parentHex, target: targetDir })
    }
  }

  /* ---------- 4) 清理孤儿 junction ----------
   * 两处都要清：
   *   a) vaultDir 下：不再属于顶层的旧平铺链接
   *   b) 每个记忆目录里：父级已变/工作区已删的旧子链接
   * 只删「是链接 且 指向 projects/<hex>」的项，用户自己的笔记一律不碰。 */
  const isManagedLink = (p) => {
    if (kindOf(p) !== 'link') return false
    const current = linkTargetOf(p)
    if (!current) return false
    return normKey(current).startsWith(normKey(projectsRoot) + '/')
  }
  const removeIfOrphan = (container, expectedKeys) => {
    let entries = []
    try { entries = fs.readdirSync(container, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (expectedKeys && expectedKeys.has(entry.name.toLowerCase())) continue
      const p = path.join(container, entry.name)
      if (!isManagedLink(p)) continue
      if (!dryRun) {
        try { fs.unlinkSync(p) } catch (error) {
          logger.warn?.(`[memory-links] 无法清理孤儿链接 ${entry.name}：${error.message}`)
          continue
        }
      }
      result.removed++
      details.push({ action: 'remove-orphan', path: p, folder: entry.name })
    }
  }

  // a) 顶层
  removeIfOrphan(vaultDir, wantTopKeys)
  // b) 子层：遍历每个记忆目录（只清理里面的 junction，不碰 KEY.md 等文件）
  let projectDirs = []
  try { projectDirs = fs.readdirSync(projectsRoot) } catch { projectDirs = [] }
  for (const hex of projectDirs) {
    const p = path.join(projectsRoot, hex)
    let st
    try { st = fs.lstatSync(p) } catch { continue }
    if (!st.isDirectory() || st.isSymbolicLink()) continue
    removeIfOrphan(p, wantChildKeys.get(hex) || new Set())
  }

  result.skippedNodes = skippedNodes
  result.errorCount = details.filter((d) => d && d.action === 'error').length
  result.occupiedCount = details.filter((d) => d && d.action === 'skip-occupied').length
  result.partial = result.errorCount > 0 || result.occupiedCount > 0
  if (result.created || result.removed || result.relinked) {
    logger.info?.(`[memory-links] 层级镜像同步完成：新建 ${result.created}、重建 ${result.relinked}、删除 ${result.removed}、保持 ${result.kept}`)
  }
  return result
}

/**
 * 挂在 WorkspaceManager 上的轻量包装：缓存指纹做短路，稳态下零文件操作。
 */
export class MemoryLinkMirror {
  /**
   * @param {object} input
   * @param {string} input.vaultDir - 目标目录（Obsidian 库下的「DSH 记忆」）
   * @param {string} input.memoriesRoot - `<DSH_HOME>/memories`
   * @param {object} [input.logger]
   * @param {number} [input.minIntervalMs] - 两次真实同步之间的最小间隔（默认 10 秒）
   */
  constructor({ vaultDir, memoriesRoot, logger = console, minIntervalMs = 10_000 }) {
    Object.assign(this, { vaultDir, memoriesRoot, logger, minIntervalMs })
    this.lastFingerprint = ''
    this.lastRunAt = 0
    this.running = false
    this.enabled = String(vaultDir || '') !== ''
  }

  /**
   * 同步（带指纹短路）。永不向外抛错。
   * @param {Array<object>} nodes
   * @returns {object|null} 实际执行时的结果；短路时返回 null。
   */
  tick(nodes) {
    if (!this.enabled || this.running) return null
    const fingerprint = fingerprintOf(nodes)
    if (fingerprint === this.lastFingerprint) return null
    const now = Date.now()
    if (now - this.lastRunAt < this.minIntervalMs) return null
    this.running = true
    try {
      const result = syncMemoryLinks({
        nodes,
        vaultDir: this.vaultDir,
        memoriesRoot: this.memoriesRoot,
        logger: this.logger,
      })
      if (result.ok) {
        this.lastRunAt = now
        // 仅在全部成功且无占用冲突时缓存指纹；部分失败时保留旧指纹以便下次 publish 自动重试。
        if (!result.partial) {
          this.lastFingerprint = fingerprint
        }
      }
      return result
    } catch (error) {
      this.logger.warn?.(`[memory-links] 同步异常：${error.message}`)
      return null
    } finally {
      this.running = false
    }
  }
}

export { MANAGED }
