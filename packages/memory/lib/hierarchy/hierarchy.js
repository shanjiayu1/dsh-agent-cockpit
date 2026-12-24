/**
 * 工作区祖先链解析 + 母层 KEY 读取（纯只读）。
 *
 * 只做三件事：
 *   1. 优先读取中枢 workspaces.json 的稳定身份与逻辑父级；
 *   2. 没有托管身份时，从原生登记表按目录前缀推导祖先；
 *   3. 按 dsh-memory-evolve 的同一套身份规则把路径映射到 projects/<12hex>，
 *      只读其中的 KEY.md。
 *
 * 本模块只读 KEY；统一读写位置由 memory-binding 与 memory-evolve 兼容桥接负责。
 */

import { existsSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { managedAncestors, managedWorkspaceFor } from './workspace-registry.js'
import { memoryBinding, memoryCwd } from '../workspace-binding.js'
import { autoSummary, parseEntrySummary } from '../store.js'

/** dsh-memory-evolve 的条目分隔符（store.js 同款）。 */
const ENTRY_SEP = '\n§\n'
/** 展示时剥掉的身份证标签。 */
const ID_TAG = /\s*\[id:[^\]]*\]/g
/** 分支专用条目：只对本分支有效，祖先层一律不注入，避免错分支泄漏。 */
const BRANCH_TAG = /\[branch:[^\]]+\]/

/** DSH 主目录（与 memory-evolve 同源：DSH_HOME 优先）。 */
export function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/** 记忆根目录（默认 <dshHome>/memories，与 memory-evolve 默认一致）。 */
export function memoryRoot(config = {}) {
  return config.memoryDir || join(dshHome(), 'memories')
}

/** 与 store.js 逐字一致的 projectHash：sha1(原始 cwd) 前 12 位。 */
export function projectHash(cwd) {
  return createHash('sha1').update(cwd).digest('hex').slice(0, 12)
}

/* ---------------- 路径比较（Windows 大小写不敏感） ---------------- */

function cmpKey(p) {
  return resolve(p).replace(/[\\/]+$/, '').toLowerCase()
}

/** child 是否在 parent 之下（边界感知：foo 不匹配 foobar；同路径不算）。 */
export function isInside(parent, child) {
  if (typeof parent !== 'string' || typeof child !== 'string') return false
  const p = cmpKey(parent)
  const c = cmpKey(child)
  if (p === '' || c === '' || p === c) return false
  return c.startsWith(`${p}\\`) || c.startsWith(`${p}/`)
}

function samePath(a, b) {
  return cmpKey(a) === cmpKey(b)
}

/** 盘根、用户主目录这类泛父目录不允许当祖先。 */
export function isTooBroad(p) {
  if (typeof p !== 'string' || p === '') return true
  const n = cmpKey(p)
  if (/^[a-z]:$/.test(n)) return true
  if (n === '') return true
  if (cmpKey('/') === n) return true
  return n === cmpKey(homedir())
}

/* ---------------- 读取已登记工作区 ---------------- */

let registryCache = { file: '', mtime: 0, list: [] }

/**
 * 读 workspace.json 的 tables.workspaces（宿主唯一的工作区登记表）。
 * 按 mtime 做缓存：每次注入都读一次 5 条的 JSON 也不贵，但没必要。
 * @returns {Array<{id: string, path: string, title: string}>}
 */
export function readWorkspaces(home = dshHome()) {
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
    // 读坏/半写状态：退化为上一次结果，绝不抛进注入管线
    return registryCache.file === file ? registryCache.list : []
  }
}

/* ---------------- 项目身份 → 记忆目录（只读 cp memory-evolve 规则） ---------------- */

function gitOut(cwd, args) {
  try {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 2000, windowsHide: true })
    if (r.status !== 0 || typeof r.stdout !== 'string') return undefined
    const out = r.stdout.trim()
    return out === '' ? undefined : out
  } catch {
    return undefined
  }
}

/** 与 sync/identity.js 同规则：origin 优先，否则第一个 remote。 */
function gitRemoteUrl(cwd) {
  let url = gitOut(cwd, ['remote', 'get-url', 'origin'])
  if (url === undefined) {
    const names = (gitOut(cwd, ['remote']) ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    if (names.length > 0) url = gitOut(cwd, ['remote', 'get-url', names[0]])
  }
  return url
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
  let path = parsed.pathname.replace(/\/+$/, '')
  if (path === '') return undefined
  path = path.replace(/\.git$/, '')
  if (path === '') return undefined
  const defaultPort = { 'https:': '443', 'http:': '80', 'ssh:': '22', 'git:': '9418' }[parsed.protocol]
  const port = parsed.port && parsed.port !== defaultPort ? `:${parsed.port}` : ''
  return `${parsed.hostname.toLowerCase()}${port}${path}`
}

/** 远端 URL → 跨协议身份键（去协议/凭证/.git，host 小写）。 */
export function normalizeRemoteUrl(url) {
  if (typeof url !== 'string') return undefined
  const trimmed = url.trim()
  if (trimmed === '') return undefined
  const isScpLike = !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    && !/^[a-zA-Z]:[\\/]/.test(trimmed)
    && /^[^@\s]+@[^:/\s]+:/.test(trimmed)
  if (isScpLike) {
    const host = trimmed.slice(trimmed.indexOf('@') + 1, trimmed.indexOf(':'))
    const path = trimmed.slice(trimmed.indexOf(':') + 1)
    return normalizeUrlCore(`ssh://${host}/${path}`)
  }
  if (/^file:\/\//.test(trimmed) || /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) return undefined
  return normalizeUrlCore(trimmed)
}

/**
 * 路径 → 项目记忆目录。与 memory-evolve 的 resolveProjectDir 完全同规则：
 * 有 remote 身份且 projects/<id>/PROVENANCE 存在 → 用同步目录；否则 path 哈希。
 * 注意 git 会向上查找 toplevel，所以「未 init 的子目录」会解析到父仓库的身份。
 */
export function projectDirFor(cwd, config = {}) {
  const root = memoryRoot(config)
  const managed = managedWorkspaceFor(cwd,dshHome())
  if (managed) return join(root,'projects',managed.memoryDirName)
  const url = gitRemoteUrl(cwd)
  const key = url ? normalizeRemoteUrl(url) : undefined
  if (key) {
    const syncDir = join(root, 'projects', createHash('sha1').update(key).digest('hex').slice(0, 12))
    if (existsSync(join(syncDir, 'PROVENANCE'))) return syncDir
  }
  return join(root, 'projects', projectHash(cwd))
}

/* ---------------- 祖先链 ---------------- */

/**
 * 由已登记工作区推导 cwd 的祖先链（近 → 远）。
 * @param {string} cwd - 会话工作目录。
 * @param {object} config - 插件配置（maxDepth / overrides / memoryDir）。
 * @returns {Array<{path: string, title: string, dir: string}>}
 */
export function ancestorChain(cwd, config = {}) {
  if (typeof cwd !== 'string' || cwd === '') return []
  const maxDepth = Number.isFinite(config.maxDepth) && config.maxDepth > 0 ? Math.floor(config.maxDepth) : 5
  const inherited = managedAncestors(cwd,dshHome(),maxDepth)
  if (inherited !== null) {
    const own = projectDirFor(cwd,config)
    const seen = new Set([own])
    return inherited.map(n => ({path:n.path,title:n.title,dir:join(memoryRoot(config),'projects',n.memoryDirName)}))
      .filter(n => { if (seen.has(n.dir)) return false; seen.add(n.dir); return true })
  }

  const candidates = []
  for (const w of readWorkspaces(dshHome())) {
    if (!isInside(w.path, cwd)) continue
    if (isTooBroad(w.path)) continue
    candidates.push({ path: w.path, title: w.title })
  }
  // 最近的祖先优先
  candidates.sort((a, b) => b.path.length - a.path.length)

  // 显式例外：前缀表达不了的挂靠（跨盘/人为归属），只做补充不改树
  const overrides = config.overrides && typeof config.overrides === 'object' ? config.overrides : {}
  for (const [childPath, parentPath] of Object.entries(overrides)) {
    if (typeof childPath !== 'string' || typeof parentPath !== 'string') continue
    if (!samePath(childPath, cwd) && !isInside(childPath, cwd)) continue
    if (isTooBroad(parentPath)) continue
    if (candidates.some((c) => samePath(c.path, parentPath))) continue
    candidates.push({ path: parentPath, title: basename(parentPath) || parentPath })
  }

  // 自身目录先进 seen：git 向上查找导致父子同目录时只注入一次
  const seen = new Set()
  try {
    seen.add(projectDirFor(cwd, config))
  } catch { /* 自身解析失败不影响祖先 */ }

  const chain = []
  for (const c of candidates) {
    if (chain.length >= maxDepth) break
    let dir
    try {
      dir = projectDirFor(c.path, config)
    } catch {
      continue
    }
    if (seen.has(dir)) continue
    seen.add(dir)
    chain.push({ path: c.path, title: c.title || basename(c.path) || c.path, dir })
  }
  return chain
}

/* ---------------- 读取母层 KEY ---------------- */

/**
 * 读某个项目记忆目录的 KEY 条目（只读，不创建任何文件）。
 *
 * 跳过分支专用条目；剥掉 `[id:…]`（身份证对继承没有意义），但**保留
 * `[summary:…]`**——继承段现在按摘要注入，需要它来取精准摘要。
 *
 * @returns {string[]}
 */
export function readKeyEntries(dir) {
  let text
  try {
    text = readFileSync(join(dir, 'KEY.md'), 'utf8')
  } catch {
    return []
  }
  return text
    .split(ENTRY_SEP)
    .map((e) => e.trim())
    .filter((e) => e !== '')
    .filter((e) => !BRANCH_TAG.test(e))
    .map((e) => e.replace(ID_TAG, '').trim())
    .filter((e) => e !== '')
}

/**
 * 继承段里的一条：`- 摘要`。
 *
 * 优先用条目自带的 `[summary:…]`；没有就取正文首句（autoSummary 120 字）。
 * 刻意**不注入全文**：母级一条动辄 300~600 字，800 字/层预算下全量只塞得进
 * 1~3 条，还会把最有用的新条目挤掉。
 *
 * @param {string} entry - 完整条目文本。
 * @returns {string} 单行摘要行；空摘要时返回空串（调用方跳过）。
 */
export function ancestorLine(entry) {
  const summary = parseEntrySummary(entry) || autoSummary(entry, 120)
  const one = String(summary ?? '').replace(/\s*\n\s*/g, ' ').trim()
  return one === '' ? '' : `- ${one}`
}

/**
 * 生成注入段文本。没有任何祖先内容时返回空串（DSH 就不会追加尾巴消息）。
 * 本函数必须永不抛错：注入管线里抛错会连带整个 apply 失效。
 * @param {object|undefined} agent - DSH agent（取 session.header.cwd）。
 * @param {object} config - 插件配置。
 * @returns {string}
 */
export function renderAncestorBlock(agent, config = {}) {
  try {
    const cwd = memoryCwd(agent)
    if (typeof cwd !== 'string' || cwd === '') return ''

    // The patched memory:snapshot owns the current project's KEY, including moves.
    // This context only supplies ancestors and an explicit scope-change notice.
    const binding = memoryBinding(agent,memoryRoot(config))
    const migrated = binding?.claimed ? binding : null
    const layers = ancestorChain(cwd, config)
    const scopeNote = migrated ? `当前项目记忆归属：${migrated.title}。项目 KEY、日志和交接读写使用此工作区；实际文件操作目录仍是原会话目录。此前上下文可能含其他项目的旧记忆，请按适用范围区分，以当前归属工作区的项目规则为准。` : ''
    if (layers.length === 0) return scopeNote

    const totalBudget = Number.isFinite(config.totalBudget) ? config.totalBudget : 10000
    const layerBudget = Number.isFinite(config.layerBudget) ? config.layerBudget : 5000

    const sections = []
    const omittedLayers = []
    let used = 0

    for (const layer of layers) {
      const entries = readKeyEntries(layer.dir)
      if (entries.length === 0) continue
      const room = Math.min(layerBudget, totalBudget - used)
      if (room <= 120) {
        omittedLayers.push(layer.title)
        continue
      }
      // KEY.md 按时间追加（旧在前、新在后）：倒序按预算装填以优先保留最新条目，
      // 装完后再反转回正序输出，既不丢最新规则，又保持阅读顺序自然。
      const lines = []
      let layerUsed = 0
      let dropped = 0
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        const line = ancestorLine(entries[i])
        if (line === '') continue
        if (layerUsed + line.length + 1 > room) {
          dropped += 1
          continue
        }
        lines.push(line)
        layerUsed += line.length + 1
      }
      lines.reverse()
      if (lines.length === 0) {
        omittedLayers.push(layer.title)
        continue
      }
      const head = layer.own
        ? `### 迁入工作区 ${layer.title}（${layer.path}）`
        : `### 继承自 ${layer.title}（${layer.path}）`
      const note = dropped > 0
        ? `\n（本层另有 ${dropped} 条较早条目因预算省略；完整条目用 memory list from="${layer.title}" target=key 读）`
        : ''
      sections.push(`${head}\n${lines.join('\n')}${note}`)
      used += layerUsed + head.length
    }

    if (sections.length === 0) return scopeNote
    const tail = omittedLayers.length > 0 ? `\n（已省略 ${omittedLayers.length} 层祖先：${omittedLayers.join('、')}）` : ''
    const modeHint = '以下为**摘要**（每条一行）；要读某条全文用 `memory list from="<工作区>" target=key`。'
    if (migrated) {
      return [
        scopeNote,
        `## 母工作区记忆（当前归属 ${migrated.title}，只读继承）`,
        `当前项目自身的 KEY 由项目记忆快照提供；以下仅列母级规则，与当前项目规则冲突时以当前项目为准。${modeHint}`,
        '',
        sections.join('\n\n') + tail,
      ].join('\n')
    }
    return [
      '## 继承记忆（上层工作区，只读）',
      `以下是母级工作区的关键记忆，按由近到远排列；与本项目记忆冲突时，以本项目为准。${modeHint}`,
      '',
      sections.join('\n\n') + tail,
    ].join('\n')
  } catch (error) {
    console.warn(`[memory-hierarchy] 祖先链注入失败：${error instanceof Error ? error.message : String(error)}`)
    return ''
  }
}
