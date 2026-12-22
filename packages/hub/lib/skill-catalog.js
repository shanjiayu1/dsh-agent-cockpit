/**
 * 本机技能扫描：给看板的技能绑定编辑提供候选。
 *
 * 扫两类来源：
 *   1. 用户级全局：~/.dsh/skills 与 ~/.agents/skills；
 *   2. 工作区作用域：<工作区>/.scoped-skills（由 dsh-skill-scoped 插件提供，
 *      只在该工作区及其子工作区可见）。
 *
 * 只做发现，不解析正文；任何目录读不到或格式不对都静默跳过，绝不阻断手填。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { readWorkspaces } from './skills.js'

const MAX_CANDIDATES = 400
const CACHE_TTL = 60000
const CACHE = new WeakMap()

const USER_ROOTS = [
  path.join('.dsh', 'skills'),
  path.join('.agents', 'skills')
]

/** 作用域技能目录名，与 dsh-skill-scoped 插件保持一致。 */
const SCOPED_DIR = '.scoped-skills'

function readSkillMeta(dir) {
  let text = ''
  try {
    text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8')
  } catch {
    return null
  }
  const meta = { name: '', slug: '', description: '' }
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (front) {
    const lines = front[1].split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      const matched = /^([A-Za-z_-]+):\s*(.*)$/.exec(lines[index])
      if (!matched) continue
      const key = matched[1].toLowerCase()
      let value = matched[2].trim().replace(/^["']|["']$/g, '')
      /* 少数 SKILL.md 用 > / | 折叠写描述，需要把后续缩进行接上。 */
      if (value === '>' || value === '|' || value === '>-' || value === '|-') {
        const block = []
        while (index + 1 < lines.length && /^\s+\S/.test(lines[index + 1])) {
          index += 1
          block.push(lines[index].trim())
        }
        value = block.join(' ').trim()
      }
      if (key === 'name') meta.name = value
      else if (key === 'slug') meta.slug = value
      else if (key === 'description') meta.description = value
    }
  }
  if (!meta.name && !meta.slug) return null
  return meta
}

function scanRoot(root, scope, workspaceId, out, depth = 1, workspaceTitle = '') {
  let entries = []
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (out.length >= MAX_CANDIDATES) return
    if (!entry.isDirectory()) continue
    const dir = path.join(root, entry.name)
    const meta = readSkillMeta(dir)
    if (!meta) {
      /* 有些安装器会再套一层容器目录（如 .codex/skills/.system/<skill>），最多往下多探一层。 */
      if (depth < 2) scanRoot(dir, scope, workspaceId, out, depth + 1, workspaceTitle)
      continue
    }
    /* 绑定名优先取 skill 自报的名字：目录常带版本后缀（如 foo-1.0.2），不是运行时可识别的名字。 */
    const name = String(meta.slug || meta.name || entry.name).trim()
    if (!name) continue
    out.push({
      name,
      title: meta.name || name,
      description: meta.description.length > 160 ? meta.description.slice(0, 157) + '…' : meta.description,
      scope,
      workspaceId,
      ...(workspaceTitle ? { workspaceTitle } : {})
    })
  }
}

/**
 * 扫描结果（带 60 秒缓存）：{ skills: [{name,title,description,scope,workspaceId,workspaceTitle}] }。
 * @param {object} db 仅作缓存键，不读内容
 * @param {{home?: string}} [options] home 仅测试用，缺省读 DSH_HOME / ~/.dsh
 */
export function scanSkillCandidates(db, options = {}) {
  const cached = CACHE.get(db)
  if (cached && Date.now() - cached.at < CACHE_TTL) return { skills: cached.skills }

  const userHome = os.homedir()
  const out = []
  for (const rel of USER_ROOTS) scanRoot(path.join(userHome, rel), 'user', '', out)

  /* 工作区作用域技能：每个已登记工作区目录下的 .scoped-skills。
   * 同名的可能出现在多个工作区，各留一条并带上工作区标识，方便在绑定界面上区分。 */
  let workspaces = []
  try {
    workspaces = readWorkspaces(options.home)
  } catch {
    workspaces = []
  }
  for (const workspace of workspaces) {
    if (!workspace || typeof workspace.path !== 'string' || workspace.path === '') continue
    const scopedRoot = path.join(workspace.path, SCOPED_DIR)
    scanRoot(scopedRoot, 'workspace', workspace.id || '', out, 1, workspace.title || '')
  }

  /* 去重键：全局按名字唯一；作用域按「工作区 + 名字」唯一，
   * 否则同一个技能放在两个工作区时会被误删掉一条，绑定界面就分不清来源。 */
  const seen = new Set()
  const skills = out
    .filter(function (item) {
      if (!item.name) return false
      const key = item.scope === 'workspace' ? `${item.workspaceId}::${item.name}` : item.name
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort(function (a, b) {
      if (a.scope !== b.scope) return a.scope === 'user' ? -1 : 1
      if (a.scope === 'workspace') {
        const byWorkspace = String(a.workspaceTitle || '').localeCompare(String(b.workspaceTitle || ''), 'zh')
        if (byWorkspace !== 0) return byWorkspace
      }
      return String(a.title).localeCompare(String(b.title), 'zh')
    })

  CACHE.set(db, { at: Date.now(), skills })
  return { skills }
}
