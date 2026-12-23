/* ============================================================================
 * dsh-obsidian-panel — Host half
 * ----------------------------------------------------------------------------
 * 1. Reads a local Obsidian vault (Markdown files) and exposes a small JSON
 *    API at /obsidian/api for the browser half.
 * 2. Serves vault attachments (images/PDF/audio) at /obsidian/file.
 * 3. Persists the vault path in $DSH_HOME/obsidian-panel/config.json.
 * No network access, no third-party services, read-only by design.
 * ========================================================================== */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const NS = 'dsh-obsidian-panel'
const ROUTE_BASE = '/obsidian'
export const VERSION = '0.3.2'
export const name = NS

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const DATA_DIR = path.join(DSH_HOME, 'obsidian-panel')
const CONFIG_FILE = path.join(DATA_DIR, 'config.json')
const FALLBACK_VAULT = ''
const GRAPH_SYNC_SCRIPT = process.env.DSH_OBSIDIAN_GRAPH_SYNC_SCRIPT || ''
const SKIP_DIRS = new Set(['.obsidian', '.trash', '.git', 'node_modules', '.screenshots', '.workbuddy'])

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.pdf': 'application/pdf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
}

/* ── config ─────────────────────────────────────────────────────────────── */

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch {
    /* ignore */
  }
}

function detectVault() {
  const candidates = []
  try {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    candidates.push(path.join(appData, 'obsidian', 'obsidian.json'))
    const support = path.join(os.homedir(), 'Library', 'Application Support', 'obsidian', 'obsidian.json')
    candidates.push(support)
  } catch {
    /* ignore */
  }
  for (const file of candidates) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      const vaults = data && data.vaults ? data.vaults : {}
      let first = ''
      for (const id of Object.keys(vaults)) {
        const item = vaults[id]
        if (!item || typeof item.path !== 'string' || !item.path) continue
        if (item.open) return item.path
        if (!first) first = item.path
      }
      if (first) return first
    } catch {
      /* try next */
    }
  }
  return FALLBACK_VAULT
}

function readConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8')
    const data = JSON.parse(raw)
    const vault = data && typeof data.vault === 'string' ? data.vault.trim() : ''
    if (vault) return { vault, detected: false }
  } catch {
    /* fall through */
  }
  return { vault: detectVault(), detected: true }
}

function saveConfig(vault) {
  ensureDir(DATA_DIR)
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ vault, savedAt: Date.now() }, null, 2), 'utf8')
}

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory()
  } catch {
    return false
  }
}

function cleanName(input) {
  return String(input || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .slice(0, 120)
}

function withMd(name) {
  const base = cleanName(name)
  return /\.md$/i.test(base) ? base : base + '.md'
}

function openInObsidian(vault, rel) {
  const vaultName = path.basename(vault)
  const file = String(rel || '').replace(/\.md$/i, '')
  const url = 'obsidian://open?vault=' + encodeURIComponent(vaultName) + '&file=' + encodeURIComponent(file)
  const platform = process.platform
  const command = platform === 'win32' ? 'cmd.exe' : platform === 'darwin' ? 'open' : 'xdg-open'
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url]
  return new Promise((resolve) => {
    try {
      execFile(command, args, { windowsHide: true }, (error) => resolve(!error))
    } catch {
      resolve(false)
    }
  })
}

/* ── DSH 记忆镜像的显示名 ───────────────────────────────────────────────
 * vault 里的 `DSH 记忆/<项目名>/KEY.md|MEMORY.md` 是记忆插件的项目轨文件
 * （目录 junction 到 ~/.dsh/memories/projects/<hex>/）。真实文件名 KEY.md /
 * MEMORY.md 在 dsh-personal-memory / dsh-super-hub 里硬编码几百处，不能改；
 * 这里只改面板里的显示名：
 *   KEY.md    → <父文件夹名>_key
 *   MEMORY.md → <父文件夹名>_log
 * path / rel 一律保持原样（文件访问与 isInside 安全边界都靠它）。
 * realName 保留原始 basename，供 wikilink [[KEY]] 解析与反向链接继续工作。
 */
const DSH_MEMORY_FOLDER = 'DSH 记忆'

function dshMemoryLabel(rel) {
  const parts = String(rel || '').split(/[\\/]+/).filter(Boolean)
  if (parts.length < 3) return null
  if (parts[0].toLowerCase() !== DSH_MEMORY_FOLDER.toLowerCase()) return null
  const file = parts[parts.length - 1].toLowerCase()
  const parent = parts[parts.length - 2]
  if (file === 'key.md') return `${parent}_key`
  if (file === 'memory.md') return `${parent}_log`
  return null
}

/* ── vault scanning ─────────────────────────────────────────────────────── */

function isInside(root, target) {
  const rel = path.relative(root, target)
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) || rel === ''
}

function scanVault(vault) {
  const notes = []
  const folders = []
  const visited = new Set()
  const stack = [{ abs: vault, rel: '' }]
  while (stack.length) {
    const { abs, rel } = stack.pop()
    // Follow symlinks but guard against cycles via the real path.
    let real
    try {
      real = fs.realpathSync(abs)
    } catch {
      continue
    }
    if (visited.has(real)) continue
    visited.add(real)
    let entries
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const childAbs = path.join(abs, entry.name)
      const childRel = rel ? rel + '/' + entry.name : entry.name
      // statSync follows symlinks; Dirent.isDirectory()/isFile() do not on Windows.
      let st
      try {
        st = fs.statSync(childAbs)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        folders.push(childRel)
        stack.push({ abs: childAbs, rel: childRel })
      } else if (st.isFile() && /\.md$/i.test(entry.name)) {
        const realName = entry.name.replace(/\.md$/i, '')
        notes.push({
          path: childRel,
          name: dshMemoryLabel(childRel) || realName,
          realName,
          dir: rel,
          mtime: st.mtimeMs,
          size: st.size
        })
      }
    }
  }
  notes.sort((a, b) => b.mtime - a.mtime)
  folders.sort((a, b) => a.localeCompare(b, 'zh'))
  return { notes, folders }
}

function walkVault(vault) {
  return scanVault(vault).notes
}

/* ── note parsing ───────────────────────────────────────────────────────── */

const noteCache = new Map()

function frontmatterTags(raw) {
  const { meta } = splitFrontmatter(raw)
  const from = meta && meta.tags
  if (Array.isArray(from)) {
    return from.flatMap((t) => String(t).split(/[,，\s]+/)).map((t) => t.replace(/^#/, '').trim()).filter(Boolean)
  }
  if (typeof from === 'string' && from) {
    return from.split(/[,，\s]+/).map((t) => t.replace(/^#/, '').trim()).filter(Boolean)
  }
  return []
}

function splitFrontmatter(raw) {
  if (!raw.startsWith('---')) return { body: raw, meta: {}, head: '' }
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n?---[ \t]*\r?\n?/)
  if (!match) return { body: raw, meta: {}, head: '' }
  const meta = {}
  let lastKey = ''
  for (const line of match[1].split(/\r?\n/)) {
    if (/^\s*-\s+/.test(line) && lastKey) {
      const item = line
        .replace(/^\s*-\s+/, '')
        .replace(/^['"]|['"]$/g, '')
        .trim()
      if (item) {
        if (!Array.isArray(meta[lastKey])) meta[lastKey] = []
        meta[lastKey].push(item)
      }
      continue
    }
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    let value = line.slice(idx + 1).trim()
    if (!value) {
      meta[key] = ''
      lastKey = key
      continue
    }
    if (value.startsWith('[') && value.endsWith(']')) {
      value = value
        .slice(1, -1)
        .split(',')
        .map((v) => v.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean)
    } else {
      value = value.replace(/^['"]|['"]$/g, '')
    }
    if (key) {
      meta[key] = value
      lastKey = key
    }
  }
  return { body: raw.slice(match[0].length), meta, head: match[0] }
}

/* 去掉围栏代码块和行内代码，避免把 #000000 / #{1,6} 之类当成标签 */
function stripCodeBlocks(text) {
  const out = []
  let fence = ''
  for (const line of String(text || '').split(/\r?\n/)) {
    const hit = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence) {
      if (hit && hit[1][0] === fence[0] && hit[1].length >= fence.length) fence = ''
      continue
    }
    if (hit) {
      fence = hit[1]
      continue
    }
    out.push(line.replace(/`[^`\n]*`/g, ''))
  }
  return out.join('\n')
}

/* # 后面的文本是否真的是标签：排除编号、十六进制颜色、数字开头的标题编号。 */
function hashTagValue(raw) {
  const s = String(raw || '')
  const cut = s.match(/^([\p{L}\p{N}_\-\/]+)/u)
  if (!cut) return null
  const tag = cut[1]
  if (/^\d+$/.test(tag)) return null
  if (/^[0-9a-fA-F]{3,8}$/.test(tag)) return null
  if (/^\d/.test(tag)) return null
  if (!/[\p{L}]/u.test(tag)) return null
  return tag
}

function collectTags(body, meta) {
  const tags = new Set()
  const fromMeta = meta && meta.tags
  if (Array.isArray(fromMeta)) {
    fromMeta.forEach((t) => {
      for (const part of String(t).split(/[,，\s]+/)) {
        const value = part.replace(/^#/, '').trim()
        if (value) tags.add(value)
      }
    })
  } else if (typeof fromMeta === 'string' && fromMeta) {
    for (const part of fromMeta.split(/[,，\s]+/)) {
      const value = part.replace(/^#/, '').trim()
      if (value) tags.add(value)
    }
  }
  const text = stripCodeBlocks(body).replace(/\]\([^)\n]*\)/g, ']()')
  const re = /(^|[\s(（])#([^\s#\[\]()<>"'`]+)/gu
  let m
  while ((m = re.exec(text))) {
    const tag = hashTagValue(m[2])
    if (!tag) continue
    tags.add(tag)
  }
  return Array.from(tags).sort()
}

/* 把标签写回 YAML frontmatter（Obsidian 原生识别）；没有 frontmatter 就新建。 */
function writeFrontmatterTags(raw, tags) {
  const match = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*\r?\n?/.exec(raw)
  const metaLines = match ? match[1].split(/\r?\n/) : []
  const body = match ? raw.slice(match[0].length) : raw

  const kept = []
  let skipping = false
  for (const line of metaLines) {
    if (/^tags\s*:/.test(line)) {
      skipping = true
      continue
    }
    if (skipping) {
      if (/^\s*-\s+/.test(line)) continue
      if (line.trim() === '') {
        skipping = false
        continue
      }
      skipping = false
    }
    kept.push(line)
  }
  while (kept.length && kept[kept.length - 1].trim() === '') kept.pop()

  if (tags.length) {
    kept.push('tags:')
    for (const tag of tags) kept.push('  - ' + JSON.stringify(tag))
  }

  if (!kept.length) return raw

  const head = '---\n' + kept.join('\n') + '\n---\n'
  return head + '\n' + body.replace(/^\r?\n+/, '')
}

function collectLinks(body) {
  const links = []
  const re = /\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g
  let m
  while ((m = re.exec(body))) {
    const target = m[1].trim()
    if (target) links.push(target)
  }
  return Array.from(new Set(links))
}

function collectOutline(body) {
  const out = []
  const re = /^(#{1,6})\s+(.+)$/gm
  let m
  while ((m = re.exec(body))) {
    out.push({ level: m[1].length, text: m[2].trim().replace(/\s+#+\s*$/, '') })
  }
  return out
}

function parseNote(rel, raw) {
  const { body, meta } = splitFrontmatter(raw.replace(/^\uFEFF/, ''))
  const base = rel.split('/').pop().replace(/\.md$/i, '')
  const label = dshMemoryLabel(rel)
  const name = label || base
  let title = ''
  const heading = body.match(/^#\s+(.+)$/m)
  if (heading) title = heading[1].trim()
  if (!title && typeof meta.title === 'string') title = meta.title
  if (!title) title = name
  return {
    path: rel,
    name,
    realName: base,
    dir: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '',
    title,
    meta,
    content: body,
    tags: collectTags(body, meta),
    links: collectLinks(body),
    outline: collectOutline(body)
  }
}

function readNote(vault, rel) {
  const abs = path.join(vault, rel)
  if (!isInside(vault, abs)) throw new Error('路径越界')
  const st = fs.statSync(abs)
  if (!st.isFile()) throw new Error('不是文件')
  const hit = noteCache.get(rel)
  if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit
  const note = parseNote(rel, fs.readFileSync(abs, 'utf8'))
  note.mtime = st.mtimeMs
  note.size = st.size
  noteCache.set(rel, note)
  return note
}

function backlinksFor(vault, rel) {
  const note = readNote(vault, rel)
  // wikilink 用的是磁盘真实 basename（如 [[KEY]]），显示名改了不代表链改了：
  // 两个名字都认，保证 DSH 记忆笔记的反向链接不因显示名映射而丢失。
  const needles = [note.name, note.realName].filter(Boolean).map((s) => s.toLowerCase())
  const result = []
  for (const item of walkVault(vault)) {
    if (item.path === rel) continue
    let other
    try {
      other = readNote(vault, item.path)
    } catch {
      continue
    }
    if (other.links.some((link) => needles.includes(link.toLowerCase()))) {
      result.push({ path: other.path, title: other.title, dir: other.dir })
    }
  }
  return result
}

function resolveByName(vault, name) {
  const needle = String(name || '').trim().toLowerCase()
  if (!needle) return null
  const notes = walkVault(vault)
  const namesOf = (n) => [n.name, n.realName].filter(Boolean).map((s) => s.toLowerCase())
  const exact = notes.find((n) => namesOf(n).includes(needle))
  if (exact) return exact.path
  const loose = notes.find((n) => namesOf(n).some((s) => s.includes(needle)))
  return loose ? loose.path : null
}

function snippetAround(content, needle) {
  const idx = content.toLowerCase().indexOf(needle.toLowerCase())
  if (idx < 0) return content.slice(0, 140).replace(/\s+/g, ' ').trim()
  const start = Math.max(0, idx - 60)
  const end = Math.min(content.length, idx + needle.length + 80)
  return (start > 0 ? '…' : '') + content.slice(start, end).replace(/\s+/g, ' ').trim() + (end < content.length ? '…' : '')
}

function searchVault(vault, query, limit) {
  const q = String(query || '').trim()
  if (!q) return []
  const cap = Math.min(Math.max(Number(limit) || 40, 1), 200)
  const terms = q.split(/\s+/).filter(Boolean)
  const hits = []
  for (const item of walkVault(vault)) {
    let note
    try {
      note = readNote(vault, item.path)
    } catch {
      continue
    }
    const titleLow = (note.title + ' ' + note.name + ' ' + note.path).toLowerCase()
    const bodyLow = note.content.toLowerCase()
    const tagsLow = (note.tags || []).map((t) => String(t).toLowerCase())

    let score = 0
    let bodyTerm = ''
    let matchedAll = true
    for (const rawTerm of terms) {
      const low = rawTerm.toLowerCase()
      const isTagQuery = rawTerm.startsWith('#') && rawTerm.length > 1
      const tagNeedle = isTagQuery ? low.slice(1) : low
      const tagExact = tagsLow.some((t) => t === tagNeedle || t.startsWith(tagNeedle + '/'))
      const tagLoose = !tagExact && tagsLow.some((t) => t.includes(tagNeedle))
      if (isTagQuery) {
        if (!tagExact && !tagLoose && !bodyLow.includes(low)) {
          matchedAll = false
          break
        }
        score += tagExact ? 50 : tagLoose ? 35 : 15
        if (!bodyTerm && bodyLow.includes(low)) bodyTerm = rawTerm
        continue
      }
      const inTitle = titleLow.includes(low)
      const inTag = tagExact || tagLoose
      const inBody = bodyLow.includes(low)
      if (!inTitle && !inTag && !inBody) {
        matchedAll = false
        break
      }
      if (inTitle) score += 60
      if (inTag) score += tagExact ? 45 : 30
      if (inBody) {
        score += 10
        if (!bodyTerm) bodyTerm = rawTerm
      }
    }
    if (!matchedAll) continue
    hits.push({
      path: note.path,
      title: note.title,
      dir: note.dir,
      mtime: item.mtime,
      tags: (note.tags || []).slice(0, 4),
      score,
      excerpt: bodyTerm ? snippetAround(note.content, bodyTerm) : note.content.slice(0, 120).replace(/\s+/g, ' ').trim()
    })
  }
  hits.sort((a, b) => b.score - a.score || b.mtime - a.mtime)
  return hits.slice(0, cap).map(({ score, ...rest }) => rest)
}

function tagPattern(tag) {
  const escaped = String(tag).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('(^|[\\s(（])#' + escaped + '(?![\\w\\u4e00-\\u9fa5/\\-])', 'giu')
}

function sameTag(a, b) {
  return String(a || '').toLowerCase() === String(b || '').toLowerCase()
}

function tagIndex(vault) {
  const counts = new Map()
  for (const item of walkVault(vault)) {
    let note
    try {
      note = readNote(vault, item.path)
    } catch {
      continue
    }
    for (const tag of note.tags) counts.set(tag, (counts.get(tag) || 0) + 1)
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count)
}

/* ── HTTP helpers ───────────────────────────────────────────────────────── */

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': String(body.length)
  })
  res.end(body)
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/* ── dispatch ───────────────────────────────────────────────────────────── */

async function dispatch(payload) {
  const action = String((payload && payload.action) || '')
  const params = (payload && payload.params) || {}
  const config = readConfig()
  const vault = config.vault
  const exists = isDir(vault)

  switch (action) {
    case 'meta': {
      if (!exists) return { ok: true, vault, exists: false }
      const scanned = scanVault(vault)
      return {
        ok: true,
        vault,
        detected: config.detected,
        exists: true,
        noteCount: scanned.notes.length,
        folderCount: scanned.folders.length
      }
    }
    case 'config/get':
      return { ok: true, vault, detected: config.detected, exists }
    case 'config/detect':
      return { ok: true, vault: detectVault() }
    case 'config/set': {
      const next = String(params.vault || '').trim()
      if (!next) return { ok: false, error: 'vault 路径不能为空' }
      const resolved = path.resolve(next)
      if (!isDir(resolved)) return { ok: false, error: '目录不存在: ' + resolved }
      saveConfig(resolved)
      noteCache.clear()
      return { ok: true, vault: resolved }
    }
    case 'tree': {
      if (!exists) return { ok: false, error: '未找到 vault 目录: ' + vault }
      const scanned = scanVault(vault)
      return { ok: true, notes: scanned.notes, folders: scanned.folders }
    }
    case 'note': {
      if (!exists) return { ok: false, error: '未找到 vault 目录: ' + vault }
      const rel = String(params.path || '')
      if (!rel) return { ok: false, error: '缺少笔记路径' }
      const note = readNote(vault, rel)
      return { ok: true, note: { ...note, backlinks: backlinksFor(vault, rel) } }
    }
    case 'resolve': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const hit = resolveByName(vault, params.name)
      return { ok: true, path: hit }
    }
    case 'search': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      return { ok: true, hits: searchVault(vault, params.q, params.limit) }
    }
    case 'tags': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      return { ok: true, tags: tagIndex(vault).slice(0, 200) }
    }
    case 'tagNotes': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const tag = String(params.tag || '').replace(/^#/, '').trim()
      if (!tag) return { ok: true, tag: '', notes: [] }
      const notes = []
      for (const item of walkVault(vault)) {
        let note
        try {
          note = readNote(vault, item.path)
        } catch {
          continue
        }
        if (!note.tags.some((t) => sameTag(t, tag))) continue
        notes.push({ path: note.path, title: note.title, dir: note.dir, mtime: item.mtime })
      }
      notes.sort((a, b) => b.mtime - a.mtime)
      return { ok: true, tag, notes }
    }
    case 'renameTag': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const from = String(params.from || '').replace(/^#/, '').trim()
      const to = String(params.to || '').replace(/^#/, '').trim()
      if (!from || !to) return { ok: false, error: '缺少标签名' }
      if (from === to) return { ok: true, changed: 0 }
      let changed = 0
      for (const item of walkVault(vault)) {
        let note
        try {
          note = readNote(vault, item.path)
        } catch {
          continue
        }
        if (!note.tags.some((t) => sameTag(t, from))) continue
        const abs = path.join(vault, item.path)
        const raw = fs.readFileSync(abs, 'utf8')
        const headMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n?---[ \t]*\r?\n?/)
        const head = headMatch ? headMatch[0] : ''
        const body = (headMatch ? raw.slice(head.length) : raw).replace(tagPattern(from), function (match, prefix) {
          return prefix + '#' + to
        })
        const before = frontmatterTags(raw)
        const nextTags = Array.from(new Set(before.map((t) => (sameTag(t, from) ? to : t)))).sort()
        fs.writeFileSync(abs, writeFrontmatterTags(head + body, nextTags), 'utf8')
        noteCache.delete(item.path)
        changed += 1
      }
      return { ok: true, changed }
    }
    case 'deleteTag': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const tag = String(params.tag || '').replace(/^#/, '').trim()
      if (!tag) return { ok: true, changed: 0 }
      let changed = 0
      for (const item of walkVault(vault)) {
        let note
        try {
          note = readNote(vault, item.path)
        } catch {
          continue
        }
        if (!note.tags.some((t) => sameTag(t, tag))) continue
        const abs = path.join(vault, item.path)
        const raw = fs.readFileSync(abs, 'utf8')
        const headMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n?---[ \t]*\r?\n?/)
        const head = headMatch ? headMatch[0] : ''
        const body = (headMatch ? raw.slice(head.length) : raw).replace(tagPattern(tag), '$1')
        const nextTags = frontmatterTags(raw).filter((t) => !sameTag(t, tag))
        fs.writeFileSync(abs, writeFrontmatterTags(head + body, nextTags), 'utf8')
        noteCache.delete(item.path)
        changed += 1
      }
      return { ok: true, changed }
    }
    case 'saveTags': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const rel = String(params.path || '').replace(/^\/+/, '')
      if (!rel || !/\.md$/i.test(rel)) return { ok: false, error: '只支持 Markdown 笔记' }
      const abs = path.join(vault, rel)
      if (!isInside(vault, abs)) return { ok: false, error: '路径越界' }
      let raw
      try {
        raw = fs.readFileSync(abs, 'utf8')
      } catch {
        return { ok: false, error: '笔记不存在: ' + rel }
      }
      const list = Array.isArray(params.tags) ? params.tags : []
      const clean = []
      const seen = new Set()
      for (const item of list) {
        const value = String(item || '').replace(/^#/, '').trim()
        if (!value || seen.has(value)) continue
        seen.add(value)
        clean.push(value)
      }
      const next = writeFrontmatterTags(raw, clean)
      if (next !== raw) fs.writeFileSync(abs, next, 'utf8')
      noteCache.delete(rel)
      const note = readNote(vault, rel)
      return { ok: true, path: rel, tags: note.tags }
    }
    case 'move': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const from = String(params.from || '')
      const toDir = String(params.toDir || '').replace(/^\/+|\/+$/g, '')
      if (!from) return { ok: false, error: '缺少源路径' }
      if (!/\.md$/i.test(from)) return { ok: false, error: '只支持移动 Markdown 笔记' }
      const absFrom = path.join(vault, from)
      if (!isInside(vault, absFrom)) return { ok: false, error: '路径越界' }
      let st
      try {
        st = fs.statSync(absFrom)
      } catch {
        return { ok: false, error: '笔记不存在: ' + from }
      }
      if (!st.isFile()) return { ok: false, error: '不是文件' }
      const absDir = toDir ? path.join(vault, toDir) : vault
      if (!isInside(vault, absDir)) return { ok: false, error: '目标路径越界' }
      if (!isDir(absDir)) return { ok: false, error: '目标文件夹不存在: ' + toDir }
      const base = path.basename(from)
      const absTo = path.join(absDir, base)
      const relTo = toDir ? toDir + '/' + base : base
      if (absTo === absFrom) return { ok: true, path: relTo, unchanged: true }
      if (fs.existsSync(absTo)) return { ok: false, error: '目标位置已有同名笔记: ' + base }
      fs.renameSync(absFrom, absTo)
      noteCache.delete(from)
      noteCache.delete(relTo)
      return { ok: true, path: relTo }
    }
    case 'reindex':
      noteCache.clear()
      return { ok: true }
    case 'save': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const rel = String(params.path || '')
      const content = String(params.content == null ? '' : params.content)
      if (!/\.md$/i.test(rel)) return { ok: false, error: '只支持 Markdown 笔记' }
      if (content.length > 5 * 1024 * 1024) return { ok: false, error: '内容过大（上限 5MB）' }
      const abs = path.join(vault, rel)
      if (!isInside(vault, abs)) return { ok: false, error: '路径越界' }
      let st
      try {
        st = fs.statSync(abs)
      } catch {
        return { ok: false, error: '笔记不存在: ' + rel }
      }
      if (!st.isFile()) return { ok: false, error: '不是文件' }
      // 保留原有 YAML frontmatter：前端编辑区只编辑正文 body，避免保存时丢失 tags/title/aliases 等属性
      let finalContent = content
      if (!params.includeFrontmatter && !/^---\r?\n/.test(content)) {
        try {
          const prevRaw = fs.readFileSync(abs, 'utf8')
          const { head } = splitFrontmatter(prevRaw.replace(/^\uFEFF/, ''))
          if (head) finalContent = head + content.replace(/^\r?\n/, '')
        } catch {
          /* ignore */
        }
      }
      const tmp = abs + '.odtmp-' + process.pid + '-' + Date.now()
      fs.writeFileSync(tmp, finalContent, 'utf8')
      fs.renameSync(tmp, abs)
      noteCache.delete(rel)
      // 影子知识图谱双向同步：保存 DSH 知识图谱/KEY/ 或 工作区/WS-中枢.md 时，自动安全回写 KEY.md / MEMORY.md / relations.json
      const relNorm = rel.replace(/\\/g, '/')
      if (GRAPH_SYNC_SCRIPT && (relNorm.startsWith('DSH 知识图谱/KEY/') || relNorm === 'DSH 知识图谱/工作区/WS-中枢.md') && fs.existsSync(GRAPH_SYNC_SCRIPT)) {
        try {
          spawnSync(process.execPath, [GRAPH_SYNC_SCRIPT, '--pull-note', abs], {
            windowsHide: true,
            timeout: 5000,
          })
          noteCache.clear()
        } catch {
          // 同步失败不阻断正常保存
        }
      }
      let nextNote = null
      try {
        const parsed = readNote(vault, rel)
        nextNote = { ...parsed, backlinks: backlinksFor(vault, rel) }
      } catch {
        /* ignore */
      }
      let next
      try {
        next = fs.statSync(abs)
      } catch {
        next = { mtimeMs: Date.now(), size: Buffer.byteLength(finalContent, 'utf8') }
      }
      return { ok: true, path: rel, mtime: next.mtimeMs, size: next.size, note: nextNote }
    }
    case 'create': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const dir = String(params.dir || '').replace(/^\/+|\/+$/g, '')
      const fileName = withMd(params.name)
      if (!fileName || fileName === '.md') return { ok: false, error: '名称不能为空' }
      const dirAbs = dir ? path.join(vault, dir) : vault
      if (!isInside(vault, dirAbs)) return { ok: false, error: '路径越界' }
      if (!isDir(dirAbs)) return { ok: false, error: '目录不存在' }
      const abs = path.join(dirAbs, fileName)
      if (fs.existsSync(abs)) return { ok: false, error: '同名笔记已存在' }
      const body =
        typeof params.content === 'string' && params.content
          ? params.content
          : '# ' + fileName.replace(/\.md$/i, '') + '\n\n'
      fs.writeFileSync(abs, body, 'utf8')
      noteCache.delete(dir ? dir + '/' + fileName : fileName)
      return { ok: true, path: dir ? dir + '/' + fileName : fileName }
    }
    case 'createFolder': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const parent = String(params.dir || '').replace(/^\/+|\/+$/g, '')
      const folder = cleanName(params.name)
      if (!folder) return { ok: false, error: '名称不能为空' }
      const parentAbs = parent ? path.join(vault, parent) : vault
      if (!isInside(vault, parentAbs)) return { ok: false, error: '路径越界' }
      if (!isDir(parentAbs)) return { ok: false, error: '目录不存在' }
      const folderAbs = path.join(parentAbs, folder)
      if (fs.existsSync(folderAbs)) return { ok: false, error: '同名文件夹已存在' }
      fs.mkdirSync(folderAbs)
      return { ok: true, path: parent ? parent + '/' + folder : folder }
    }
    case 'rename': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const rel = String(params.path || '')
      const newName = withMd(params.name)
      if (!newName || newName === '.md') return { ok: false, error: '名称不能为空' }
      const abs = path.join(vault, rel)
      if (!isInside(vault, abs)) return { ok: false, error: '路径越界' }
      if (!fs.existsSync(abs)) return { ok: false, error: '笔记不存在' }
      const dir = rel.indexOf('/') >= 0 ? rel.slice(0, rel.lastIndexOf('/')) : ''
      const targetRel = dir ? dir + '/' + newName : newName
      if (targetRel === rel) return { ok: true, path: rel, unchanged: true }
      const targetAbs = path.join(vault, targetRel)
      if (fs.existsSync(targetAbs)) return { ok: false, error: '同名笔记已存在' }
      fs.renameSync(abs, targetAbs)
      noteCache.delete(rel)
      noteCache.delete(targetRel)
      return { ok: true, path: targetRel }
    }
    case 'trash': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const rel = String(params.path || '')
      const abs = path.join(vault, rel)
      if (!isInside(vault, abs)) return { ok: false, error: '路径越界' }
      if (!fs.existsSync(abs)) return { ok: false, error: '笔记不存在' }
      const trashDir = path.join(vault, '.trash')
      fs.mkdirSync(trashDir, { recursive: true })
      const target = path.join(trashDir, Date.now() + '-' + path.basename(abs))
      fs.renameSync(abs, target)
      noteCache.delete(rel)
      return { ok: true, trashed: target }
    }
    case 'open': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const rel = String(params.path || '')
      const abs = path.join(vault, rel)
      if (!isInside(vault, abs)) return { ok: false, error: '路径越界' }
      if (!fs.existsSync(abs)) return { ok: false, error: '笔记不存在' }
      const opened = await openInObsidian(vault, rel)
      return { ok: true, opened }
    }
    case 'graph': {
      if (!exists) return { ok: false, error: '未找到 vault 目录' }
      const notes = walkVault(vault)
      const byName = new Map()
      const byPath = new Map()
      for (const item of notes) {
        byName.set(item.name.toLowerCase(), item)
        byPath.set(item.path.replace(/\.md$/i, '').toLowerCase(), item)
      }
      const resolveTarget = (raw) => {
        const key = String(raw || '').replace(/^\.\//, '').replace(/\.md$/i, '').toLowerCase()
        return byPath.get(key) || byName.get(key) || null
      }
      const nodes = []
      const links = []
      const seen = new Set()
      for (const item of notes) {
        let note
        try {
          note = readNote(vault, item.path)
        } catch {
          continue
        }
        nodes.push({
          path: note.path,
          title: note.title,
          name: note.name,
          dir: note.dir,
          tags: note.tags.slice(0, 6)
        })
      }
      for (const item of notes) {
        let note
        try {
          note = readNote(vault, item.path)
        } catch {
          continue
        }
        for (const link of note.links) {
          const target = resolveTarget(link)
          if (!target || target.path === note.path) continue
          const key = note.path + '->' + target.path
          if (seen.has(key)) continue
          seen.add(key)
          links.push({ source: note.path, target: target.path })
        }
      }
      return { ok: true, nodes, links }
    }
    default:
      return { ok: false, error: '未知操作: ' + action }
  }
}

/* ── plugin entry ───────────────────────────────────────────────────────── */

export const inject = ['webServer']

export function apply(ctx) {
  const webServer = (typeof ctx.get === 'function' ? ctx.get('webServer') : undefined) || ctx.webServer
  const logger = (ctx && ctx.logger) || console
  if (!webServer || typeof webServer.register !== 'function') {
    logger.warn?.('[' + NS + '] webServer 不可用，笔记面板 API 未挂载')
    return
  }

  const disposers = []

  function registerRoute(route) {
    const inner = route.handler
    const dispose = webServer.register({
      ...route,
      handler: async (req, res) => {
        try {
          await inner(req, res)
        } catch (error) {
          logger.warn?.('[' + NS + '] ' + route.path + ' 失败: ' + String((error && error.message) || error))
          if (!res.writableEnded) sendJson(res, 500, { ok: false, error: String((error && error.message) || error) })
        }
      }
    })
    if (typeof dispose === 'function') disposers.push(dispose)
    return dispose
  }

  registerRoute({
    kind: 'exact',
    path: ROUTE_BASE + '/api',
    handler: async (req, res) => {
      const method = (req.method || 'GET').toUpperCase()
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method not allowed' })
        return
      }
      let payload = {}
      try {
        const raw = await readBody(req)
        payload = raw ? JSON.parse(raw) : {}
      } catch (error) {
        sendJson(res, 400, { ok: false, error: 'invalid json' })
        return
      }
      try {
        sendJson(res, 200, await dispatch(payload))
      } catch (error) {
        sendJson(res, 200, { ok: false, error: String((error && error.message) || error) })
      }
    }
  })

  registerRoute({
    kind: 'exact',
    path: ROUTE_BASE + '/file',
    handler: async (req, res) => {
      const url = new URL(req.url || '/', 'http://localhost')
      const rel = String(url.searchParams.get('path') || '')
      const config = readConfig()
      const vault = config.vault
      if (!isDir(vault) || !rel) {
        res.writeHead(404).end()
        return
      }
      const abs = path.join(vault, rel)
      if (!isInside(vault, abs)) {
        res.writeHead(403).end()
        return
      }
      let st
      try {
        st = fs.statSync(abs)
      } catch {
        res.writeHead(404).end()
        return
      }
      if (!st.isFile()) {
        res.writeHead(404).end()
        return
      }
      const mime = MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream'
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': String(st.size),
        'Cache-Control': 'private, max-age=60'
      })
      fs.createReadStream(abs).pipe(res)
    }
  })

  registerRoute({
    kind: 'exact',
    path: ROUTE_BASE + '/logo.svg',
    handler: async (req, res) => {
      let body
      try {
        body = fs.readFileSync(path.join(PACKAGE_ROOT, 'assets', 'obsidian-logo.svg'))
      } catch {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Length': String(body.length),
        'Cache-Control': 'public, max-age=86400'
      })
      res.end(body)
    }
  })

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          /* noop */
        }
      }
    })
  }
  if (typeof ctx.on === 'function' && typeof ctx.on === 'object') {
    /* no-op: keep cordis happy on older hosts */
  }

  logger.info?.('[' + NS + '] v' + VERSION + ' 已挂载，vault=' + readConfig().vault)
}