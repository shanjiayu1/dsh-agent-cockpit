/**
 * dsh-agent-cockpit 私有配置：<DSH_HOME>/agent-cockpit/config.json
 *
 * 约定（2026-12-21 定稿）：
 * - 仅保存宿主也需要读取的配置（目前为 version 与 rootDir）。
 * - 纯前端显示开关（如 showOthers）统一只存浏览器 localStorage，不写本文件。
 * - 写 JSON 必须使用 UTF-8 无 BOM，避免宿主 JSON.parse 崩。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const CONFIG_VERSION = 1

export function getDshHome(dshHome) {
  return dshHome || process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

export function cockpitConfigPath(dshHome) {
  return path.join(getDshHome(dshHome), 'agent-cockpit', 'config.json')
}

export function normalizeFsPath(value) {
  if (!value) return ''
  const resolved = path.resolve(String(value))
  const slashes = resolved.split(String.fromCharCode(92)).join('/')
  const trimmed = slashes.length > 1 ? slashes.replace(/\/+$/, '') : slashes
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed
}

export function isInsideDir(rootDir, targetPath) {
  const root = normalizeFsPath(rootDir)
  const target = normalizeFsPath(targetPath)
  if (!root || !target) return false
  if (root === target) return true
  const prefix = root.endsWith('/') ? root : root + '/'
  return target.startsWith(prefix)
}

function sanitizeRootDir(raw) {
  if (raw === null || raw === undefined) return null
  const value = String(raw).trim()
  if (!value) return null
  if (!path.isAbsolute(value)) {
    throw new Error('rootDir 必须是绝对路径')
  }
  return path.resolve(value)
}

function sanitizeMemoryLinkVault(raw) {
  if (raw === null || raw === undefined) return null
  const value = String(raw).trim()
  if (!value) return null
  if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) {
    return path.resolve(path.join(os.homedir(), value.slice(1)))
  }
  if (!path.isAbsolute(value)) {
    throw new Error('memoryLinkVault 必须是绝对路径')
  }
  return path.resolve(value)
}

function sanitizeBooleanFlag(raw, fieldName) {
  if (raw === undefined || raw === null) return true
  if (typeof raw !== 'boolean') {
    throw new Error(`${fieldName} 必须是布尔值`)
  }
  return raw
}

/**
 * 自动读取 Obsidian 笔记面板（<DSH_HOME>/obsidian-panel/config.json）里已配置的 vault 绝对路径，
 * 供 hub 的 MemoryLinkMirror 在未显式填写 memoryLinkVault 时兜底复用（避免用户配两次）。
 */
export function readObsidianPanelVault(dshHome) {
  const file = path.join(getDshHome(dshHome), 'obsidian-panel', 'config.json')
  if (!fs.existsSync(file)) return null
  try {
    const rawText = fs.readFileSync(file, 'utf8')
    const cleaned = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText
    const parsed = JSON.parse(cleaned)
    return sanitizeMemoryLinkVault(parsed && parsed.vault)
  } catch {
    return null
  }
}

export function readCockpitConfig(dshHome) {
  const file = cockpitConfigPath(dshHome)
  if (!fs.existsSync(file)) {
    return {
      exists: false,
      version: CONFIG_VERSION,
      rootDir: null,
      memoryLinkVault: null,
      memoryEnabled: true,
      obsidianEnabled: true,
      configPath: file,
    }
  }
  const rawText = fs.readFileSync(file, 'utf8')
  const cleaned = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText
  let parsed = {}
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    return {
      exists: true,
      version: CONFIG_VERSION,
      rootDir: null,
      memoryLinkVault: null,
      memoryEnabled: true,
      obsidianEnabled: true,
      configPath: file,
      parseError: 'config.json 解析失败，已回退为未设置',
    }
  }
  let rootDir = null
  try {
    rootDir = sanitizeRootDir(parsed && parsed.rootDir)
  } catch {
    rootDir = null
  }
  let memoryLinkVault = null
  try {
    memoryLinkVault = sanitizeMemoryLinkVault(parsed && parsed.memoryLinkVault)
  } catch {
    memoryLinkVault = null
  }
  const memoryEnabled = parsed && typeof parsed.memoryEnabled === 'boolean' ? parsed.memoryEnabled : true
  const obsidianEnabled = parsed && typeof parsed.obsidianEnabled === 'boolean' ? parsed.obsidianEnabled : true
  return {
    exists: true,
    version: Number(parsed && parsed.version) || CONFIG_VERSION,
    rootDir,
    memoryLinkVault,
    memoryEnabled,
    obsidianEnabled,
    configPath: file,
  }
}

export function writeCockpitConfig(patch = {}, dshHome) {
  const file = cockpitConfigPath(dshHome)
  const current = readCockpitConfig(dshHome)
  const nextRootDir = Object.prototype.hasOwnProperty.call(patch, 'rootDir')
    ? sanitizeRootDir(patch.rootDir)
    : current.rootDir
  const nextMemoryLinkVault = Object.prototype.hasOwnProperty.call(patch, 'memoryLinkVault')
    ? sanitizeMemoryLinkVault(patch.memoryLinkVault)
    : current.memoryLinkVault
  const nextMemoryEnabled = Object.prototype.hasOwnProperty.call(patch, 'memoryEnabled')
    ? sanitizeBooleanFlag(patch.memoryEnabled, 'memoryEnabled')
    : current.memoryEnabled
  const nextObsidianEnabled = Object.prototype.hasOwnProperty.call(patch, 'obsidianEnabled')
    ? sanitizeBooleanFlag(patch.obsidianEnabled, 'obsidianEnabled')
    : current.obsidianEnabled

  const payload = {
    version: CONFIG_VERSION,
    rootDir: nextRootDir,
  }
  if (nextMemoryLinkVault) {
    payload.memoryLinkVault = nextMemoryLinkVault
  }
  if (nextMemoryEnabled === false) {
    payload.memoryEnabled = false
  }
  if (nextObsidianEnabled === false) {
    payload.obsidianEnabled = false
  }

  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true })
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now()
  const json = JSON.stringify(payload, null, 2) + '\n'
  fs.writeFileSync(tmp, json, { encoding: 'utf8' })
  fs.renameSync(tmp, file)

  return {
    exists: true,
    version: payload.version,
    rootDir: payload.rootDir,
    memoryLinkVault: nextMemoryLinkVault,
    memoryEnabled: nextMemoryEnabled,
    obsidianEnabled: nextObsidianEnabled,
    configPath: file,
  }
}

/**
 * 解析 hub_create_workspace 允许创建的目录白名单：
 * - 已设置 rootDir：只允许在 rootDir 下创建；
 * - 未设置 rootDir：回退到用户主目录（os.homedir()），避免硬编码个人路径。
 */
export function resolveWorkspaceCreateAllowlist(dshHome) {
  const cfg = readCockpitConfig(dshHome)
  if (cfg.rootDir) {
    return {
      roots: [cfg.rootDir],
      source: 'config',
      rootDir: cfg.rootDir,
    }
  }
  return {
    roots: [os.homedir()],
    source: 'fallback',
    rootDir: null,
  }
}
