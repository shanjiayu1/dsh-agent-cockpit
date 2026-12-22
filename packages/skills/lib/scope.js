/**
 * 作用域解析：从当前工作目录往上找 .scoped-skills 目录。
 *
 * 规则（对应“子 → 母 → 全局”里的前两段）：
 *   - 就近优先：cwd 自己的 .scoped-skills 排最前，父目录依次往后；
 *   - 子目录里放的技能，该目录的所有后代都能看到；
 *   - 同级、祖先看不到后代目录里的技能；
 *   - 到盘根或用户主目录就停，不越界往上扫。
 *
 * 为什么不用中枢 workspaces.json：那样插件强依赖中枢，中枢禁用/未加载时
 * 技能就消失了。纯文件系统判定更简单、可预测，也便于手工放技能。
 */

import { existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'

/** 往上最多找多少层，防止极端路径下扫到无关目录。 */
export const DEFAULT_MAX_UP = 12

function cmpKey(path) {
  return resolve(path).replace(/[\\/]+$/, '').toLowerCase()
}

function isTooBroad(path) {
  const key = cmpKey(path)
  if (/^[a-z]:$/.test(key)) return true
  if (key === '') return true
  if (key === cmpKey('/')) return true
  return key === cmpKey(homedir())
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * 列出 cwd 及其祖先里的作用域技能目录（近 → 远）。
 * @param {string} cwd 当前工作目录
 * @param {{dirName?: string, maxUp?: number}} [options]
 * @returns {Array<{dir: string, order: number}>} order 越小越优先
 */
export function scopedDirsFor(cwd, options = {}) {
  if (typeof cwd !== 'string' || cwd.trim() === '') return []
  const dirName =
    typeof options.dirName === 'string' && options.dirName.trim() !== ''
      ? options.dirName.trim()
      : '.scoped-skills'
  const maxUp =
    Number.isInteger(options.maxUp) && options.maxUp > 0 ? options.maxUp : DEFAULT_MAX_UP

  const found = []
  let current = resolve(cwd)
  let depth = 0

  while (depth <= maxUp) {
    const candidate = join(current, dirName)
    if (existsSync(candidate) && isDirectory(candidate)) {
      found.push({ dir: candidate, order: found.length })
    }

    const parent = dirname(current)
    if (parent === current) break // 到盘根
    if (isTooBroad(parent)) break // 到用户主目录或盘根，不再往上
    current = parent
    depth += 1
  }

  return found
}
