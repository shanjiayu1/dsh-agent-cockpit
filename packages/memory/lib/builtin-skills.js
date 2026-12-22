/**
 * 插件内置记忆技能同步（仅保留 memory-consolidate）。
 * 启动时同步到技能库（~/.agents/skills）：
 *   - 目标不存在 → 复制
 *   - 目标 x-version 更低 → 整目录覆盖
 *   - 一致 → 跳过
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const BUILTIN_SKILLS = [
  'memory-consolidate',
]

export const DEFAULT_SKILL_DIR = join(homedir(), '.agents', 'skills')

function copySkillTree(from, to) {
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name)
    const dest = join(to, entry.name)
    if (entry.isDirectory()) copySkillTree(source, dest)
    else if (entry.isFile()) copyFileSync(source, dest)
    else throw new Error('内置技能包含不支持的链接：' + source)
  }
}

function skillVersion(text) {
  const match = String(text).match(/^---\r?\n[\s\S]*?^x-version:[ \t]*(\d+)[ \t]*\r?$/m)
  return match ? Number(match[1]) : 0
}

export function syncBuiltinSkills(pluginSkillsDir, userSkillsDir) {
  if (typeof userSkillsDir !== 'string' || userSkillsDir.length === 0 || !isAbsolute(userSkillsDir)) {
    throw new Error(
      `syncBuiltinSkills: userSkillsDir 必须是技能库目录的绝对路径，收到 ${JSON.stringify(userSkillsDir)}`,
    )
  }
  const results = []
  for (const name of BUILTIN_SKILLS) {
    const srcDir = join(pluginSkillsDir, name)
    const srcFile = join(srcDir, 'SKILL.md')
    if (!existsSync(srcFile)) {
      results.push({ name, action: 'missing' })
      continue
    }
    const destDir = join(userSkillsDir, name)
    if (!resolve(destDir).startsWith(resolve(userSkillsDir) + sep)) {
      throw new Error('技能目标不在指定技能库内')
    }
    const destFile = join(destDir, 'SKILL.md')
    const srcText = readFileSync(srcFile, 'utf8')
    let action = 'unchanged'
    const needsCopy = !existsSync(destFile)
      || skillVersion(srcText) > skillVersion(readFileSync(destFile, 'utf8'))
    if (needsCopy) {
      rmSync(destDir, { recursive: true, force: true })
      mkdirSync(destDir, { recursive: true })
      copySkillTree(srcDir, destDir)
      action = 'synced'
    }
    results.push({ name, action })
  }
  return results
}

export const PLUGIN_SKILLS_DIR = fileURLToPath(new URL('../skills/', import.meta.url))

export function syncBuiltinSkillsIfEnabled(config, {
  pluginSkillsDir = PLUGIN_SKILLS_DIR,
  onError = (error) => console.warn(`[dsh-personal-memory] 同步内置技能失败：${error.message}`),
} = {}) {
  if (config?.coiSyncSkills === false) return []
  const userSkillsDir = config?.skillDir ?? DEFAULT_SKILL_DIR
  try {
    return syncBuiltinSkills(pluginSkillsDir, userSkillsDir)
  } catch (error) {
    onError(error)
    return []
  }
}
