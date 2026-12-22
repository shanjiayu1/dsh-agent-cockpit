/**
 * 作用域技能 provider。
 *
 * 与 dsh-skill-filesystem 并列注册，互不覆盖：
 *   - 本插件只提供 .scoped-skills 目录里的技能；
 *   - 全局 ~/.agents/skills 仍由 filesystem provider 提供；
 *   - 因为目录名不同，不会出现同名重复告警。
 *
 * rank 取 150：比 project-dsh(100) 低、比 project-agents(200) 高。
 * 也就是说同一个技能如果既在 .dsh/skills 又在 .scoped-skills，
 * 前者赢；作用域技能只跟作用域技能自己比优先级。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { parseSkillMarkdown } from './frontmatter.js'
import { scopedDirsFor } from './scope.js'

export const PROVIDER_NAME = 'skill-scoped'

/** 比 project-agents(200) 靠前，比 project-dsh(100) 靠后。 */
const SCOPED_RANK = 150

/** 目录扫描结果缓存，避免每次 list 都打盘。 */
const CACHE_TTL_MS = 2000

function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

/**
 * 扫一个作用域目录，返回候选。
 * 支持两种布局：
 *   <dir>/<name>/SKILL.md      ← 标准
 *   <dir>/<name>.md            ← 单文件
 */
function scanScopedDir(dir, order) {
  const out = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue

    let skillPath
    let skillDir
    if (entry.isDirectory()) {
      skillPath = join(dir, entry.name, 'SKILL.md')
      skillDir = join(dir, entry.name)
      if (!isDirectory(skillDir)) continue
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      skillPath = join(dir, entry.name)
      skillDir = dir
    } else {
      continue
    }

    const raw = readText(skillPath)
    if (raw === undefined) continue
    const parsed = parseSkillMarkdown(raw)
    if (parsed === undefined) continue

    out.push({
      name: parsed.name,
      description: parsed.description,
      ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
      invocation: parsed.invocation,
      source: 'scoped',
      /* candidate 也必须带 provider：宿主 dsh-skill 的校验对 list() 返回的
       * candidate 一样生效（typeof candidate.provider !== 'string' 就抛
       * TypeError）。以前只在 get() 里写了 provider，list() 漏了，于是
       * 「视频」工作区一带作用域技能，整轮就死在
       * "skill provider skill-scoped returned skill ... with a non-string provider"，
       * 一轮 0.12 秒直接 turn/end error（2026-12-08 22:46 实测）。 */
      provider: PROVIDER_NAME,
      rank: SCOPED_RANK,
      order,
      locator: { path: skillPath, directory: skillDir },
    })
  }

  return out
}

/**
 * 收集 cwd 可见的全部作用域技能（近 → 远，同名只保留最近的）。
 * @param {string} cwd
 * @param {{dirName?: string, maxUp?: number}} [options]
 * @returns {Array<object>}
 */
export function collectScopedSkills(cwd, options = {}) {
  const dirs = scopedDirsFor(cwd, options)
  if (dirs.length === 0) return []

  const seen = new Set()
  const result = []
  for (const { dir, order } of dirs) {
    for (const candidate of scanScopedDir(dir, order)) {
      if (seen.has(candidate.name)) continue // 近的赢
      seen.add(candidate.name)
      result.push(candidate)
    }
  }
  return result
}

/** 建一个带短 TTL 缓存的 provider。 */
export function createScopedProvider(ctx, config = {}) {
  const dirName = typeof config.dirName === 'string' ? config.dirName : '.scoped-skills'
  const maxUp = Number.isInteger(config.maxUp) ? config.maxUp : undefined

  /** @type {Map<string, {at: number, skills: Array<object>}>} */
  const cache = new Map()

  function listFor(cwd) {
    const key = typeof cwd === 'string' ? cwd : ''
    const hit = cache.get(key)
    const now = Date.now()
    if (hit !== undefined && now - hit.at < CACHE_TTL_MS) return hit.skills

    let skills = []
    try {
      skills = collectScopedSkills(cwd, { dirName, maxUp })
    } catch (error) {
      ctx.logger?.warn?.(`skill-scoped: 扫描失败 ${String(error)}`)
      skills = []
    }

    // 缓存条目有上限，避免长会话里 cwd 累积
    if (cache.size > 64) cache.clear()
    cache.set(key, { at: now, skills })
    return skills
  }

  return {
    name: PROVIDER_NAME,

    /**
     * @param {{cwd?: string, signal?: AbortSignal}} options
     * @returns {Promise<Array<object>>}
     */
    async list(options = {}) {
      options.signal?.throwIfAborted?.()
      return listFor(options.cwd)
    },

    /**
     * @param {{locator: {path: string, directory: string}, name: string, description: string, invocation: object, source: string}} candidate
     * @returns {Promise<object | undefined>}
     */
    async get(candidate) {
      if (candidate === undefined || candidate.locator === undefined) return undefined
      const raw = readText(candidate.locator.path)
      if (raw === undefined) return undefined
      const parsed = parseSkillMarkdown(raw)
      if (parsed === undefined) return undefined
      if (parsed.name !== candidate.name) return undefined

      return {
        name: parsed.name,
        description: parsed.description,
        ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
        invocation: parsed.invocation,
        source: candidate.source ?? 'scoped',
        provider: PROVIDER_NAME,
        resourceBase: { kind: 'directory', path: candidate.locator.directory },
        path: candidate.locator.path,
        content: parsed.body,
      }
    },
  }
}
