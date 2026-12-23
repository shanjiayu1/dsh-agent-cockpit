/**
 * 仅在「带文件的任务」进入待确认时，追加「新建工作区并放入文件」候选，
 * 并提供将任务附件安全复制/写入目标工作区目录的工具函数。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { routingIdfScore, routingTerms } from './routing-relevance.js'

const MAX_TITLE = 18
const MAX_UPLOAD_FILES = 6
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

const FILE_EXT_RE = /\.(?:xlsx?|csv|tsv|docx?|pdf|pptx?|txt|md|json|ya?ml|xml|zip|rar|7z|tar|gz|mp4|mov|mkv|mp3|wav|m4a|png|jpe?g|webp|gif|svg|sas7bdat|sav|dta|rds|rdata|r|py|sql)$/i
const GENERIC_FILE_STEM_RE = /^(?:image|img|photo|pic|screenshot|paste|pasted|clipboard|file|attachment|unnamed|新建|未命名|微信图片|截图)[-_0-9\s]*$/i
const CHAT_NOISE_LINE_RE = /^(?:嗯+|哦+|好[的嘞滴呀啦]?|ok+|okok|收到|谢谢|你好|麻烦通过一下|我是#|\[语音转写\]|\[图片\]|\[表情\]|你已添加了.+)$/i

function cleanTitle(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  let picked = ''
  for (const line of lines) {
    if (CHAT_NOISE_LINE_RE.test(line)) continue
    if (/^「引用\s/.test(line)) continue
    if (/^\[文件\]/.test(line)) continue
    picked = line
    break
  }
  if (!picked) picked = lines[0] || ''
  let value = String(picked)
    .replace(/^(请|帮我|麻烦|需要|我要|我想|读取|分析|生成|制作|整理|做|写|查看附件（?\d*\s*个）?)\s*/g, '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (value.length > MAX_TITLE) value = value.slice(0, MAX_TITLE).trim()
  return value || '新项目'
}

export function safeFileName(rawName, fallback = 'attachment') {
  const base = path.basename(String(rawName || '').trim())
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  if (!base || base === '.' || base === '..') return fallback
  return base
}

/** 从需求文本里提取显式标记的 [文件] 名与本机绝对文件路径。 */
export function extractFilesFromText(text) {
  const raw = String(text || '')
  if (!raw) return []
  const out = []
  const seen = new Set()
  const push = (item) => {
    const key = (item.path || item.name || '').toLowerCase()
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push(item)
  }

  /* 1. 微信/企微等渠道的文件占位：[文件] tracker-第1次期中分析.xlsx */
  const tagRe = /\[(?:文件|附件)\]\s*([^\r\n\]」]+?)(?=$|[\r\n\]」])/g
  let m
  while ((m = tagRe.exec(raw)) !== null) {
    const name = safeFileName(m[1], '')
    if (name) push({ name, path: '', kind: 'file', source: 'text-tag' })
  }

  /* 2. 文本里显式给出的带引号本机绝对路径（Windows / POSIX），排除 URL */
  const quotedPathRe = /["'“”]((?:[a-zA-Z]:[\\/]|\/)[^"'“”\r\n]{2,260})["'“”]/g
  while ((m = quotedPathRe.exec(raw)) !== null) {
    const p = m[1].trim()
    if (FILE_EXT_RE.test(p)) {
      push({ name: safeFileName(path.basename(p), ''), path: p, kind: 'file', source: 'text-path' })
    }
  }

  /* 3. 未加引号的 Windows 绝对文件路径 */
  const winPathRe = /(?:^|[\s(（])([a-zA-Z]:\\[^\s"'<>|?*()（）\r\n]{2,240})/g
  while ((m = winPathRe.exec(raw)) !== null) {
    const p = m[1].replace(/[，。,.;；:：]+$/, '')
    if (FILE_EXT_RE.test(p)) {
      push({ name: safeFileName(path.basename(p), ''), path: p, kind: 'file', source: 'text-path' })
    }
  }

  return out
}

/** 汇总本次任务携带的全部文件线索（显式 attachments + 文本内文件标记/路径）。 */
export function collectTaskFiles(text, attachments = []) {
  const list = []
  const seen = new Set()
  const add = (item) => {
    if (!item || typeof item !== 'object') return
    const p = typeof item.path === 'string' ? item.path.trim() : ''
    const n = safeFileName(item.name || (p ? path.basename(p) : ''), '')
    if (!p && !n) return
    const key = (p || n).toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    list.push({
      name: n || path.basename(p),
      path: p,
      kind: String(item.kind || 'file'),
      size: Number(item.size) || 0
    })
  }
  if (Array.isArray(attachments)) {
    for (const item of attachments) add(item)
  }
  for (const item of extractFilesFromText(text)) add(item)
  return list
}

/** 判定这条任务是否携带文件：只有带文件才考虑新建工作区。 */
export function hasTaskFiles(text, attachments = []) {
  return collectTaskFiles(text, attachments).length > 0
}

function deriveTitleFromFiles(files, text) {
  for (const f of files) {
    const rawName = String(f.name || '').trim()
    if (!rawName) continue
    const ext = path.extname(rawName)
    let stem = (ext ? rawName.slice(0, -ext.length) : rawName)
      .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!stem || GENERIC_FILE_STEM_RE.test(stem)) continue
    if (stem.length > MAX_TITLE) stem = stem.slice(0, MAX_TITLE).trim()
    if (stem.length >= 2) return stem
  }
  return cleanTitle(text)
}

function getCockpitRootDir() {
  try {
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const cfgPath = path.join(dshHome, 'agent-cockpit', 'config.json')
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
      if (parsed && typeof parsed.rootDir === 'string' && parsed.rootDir.trim()) {
        return path.resolve(parsed.rootDir.trim())
      }
    }
  } catch { /* ignore */ }
  return ''
}

function isUnderAllowed(target) {
  const roots = [
    getCockpitRootDir(),
    path.join(os.homedir(), 'Documents', 'deepseek-harness')
  ].filter(Boolean)
  const normalize = (value) => path.resolve(value).split(String.fromCharCode(92)).join('/').toLowerCase()
  const key = normalize(target)
  return roots.some((root) => {
    const prefix = normalize(root)
    return key === prefix || key.indexOf(prefix + '/') === 0
  })
}

function isDefaultFallbackWorkspace(title, rootPath) {
  const t = String(title || '').trim().toLowerCase()
  const base = path.basename(String(rootPath || '')).trim().toLowerCase()
  return t === 'default-workspace' || base === 'dsh插件' || base === '其他插件' || base === '核心插件'
}

function readMemorySnippet(memoryDirName) {
  if (!memoryDirName || !/^[a-f0-9]{12}$/.test(memoryDirName)) return ''
  try {
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const dir = path.join(dshHome, 'memories', 'projects', memoryDirName)
    let out = ''
    for (const f of ['KEY.md', 'MEMORY.md']) {
      const fp = path.join(dir, f)
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
        out += '\n' + fs.readFileSync(fp, 'utf8').slice(0, 600)
      }
    }
    return out
  } catch {
    return ''
  }
}

/**
 * 在候选置信度不足（< 0.5）时，仅在领域母工作区中按 IDF 选最匹配的母目录；
 * 彻底杜绝盲跟低分候选或 default-workspace 把新工作区塞到 DSH插件 下。
 */
function pickBestDomainMotherWorkspace(db, text, files) {
  if (!db) return null
  try {
    const nodes = db.prepare("SELECT workspace_id, parent_id, title, path, identity, memory_dir_name, status FROM workspace_nodes WHERE status = 'available'").all()
    if (!nodes.length) return null
    const parentIds = new Set(nodes.map((n) => String(n.parent_id || '')).filter(Boolean))
    const mothers = nodes.filter((n) => {
      if (!n.path || isDefaultFallbackWorkspace(n.title, n.path)) return false
      /* 优先作为母目录存在的节点，或没有父级的顶层领域节点 */
      return parentIds.has(n.workspace_id) || !n.parent_id
    })
    if (!mothers.length) return null
    const query = [text, ...(files || []).map((f) => f.name)].filter(Boolean).join('\n')
    const terms = routingTerms(query)
    if (!terms.length) return null
    const blobs = mothers.map((m) => [
      m.title, path.basename(m.path || ''), m.identity, readMemorySnippet(m.memory_dir_name)
    ].filter(Boolean).join('\n').toLowerCase())
    const docFreq = new Map()
    for (const b of blobs) {
      for (const t of terms) {
        if (b.includes(t)) docFreq.set(t, (docFreq.get(t) || 0) + 1)
      }
    }
    let best = null
    let bestScore = 0
    for (let i = 0; i < mothers.length; i++) {
      const score = routingIdfScore(terms, blobs[i], docFreq, mothers.length)
      if (score > bestScore) {
        bestScore = score
        best = mothers[i]
      }
    }
    if (!best || bestScore < 4) return null
    return { path: best.path, workspaceId: best.workspace_id, title: best.title }
  } catch {
    return null
  }
}

export function suggestNewWorkspace(db, text, candidates = [], options = {}) {
  const files = collectTaskFiles(text, options.attachments)
  /* 仅当任务携带文件时才建议新建工作区，纯文本消息/对话一律不提议建工作区。 */
  if (!files.length) return null
  /* 信息性消息不提议建工作区：问位置、路径、说明文件夹这类内容没有交付物。 */
  if (!Array.isArray(options.attachments) || !options.attachments.length) {
    if (/文件夹|位置|路径|在哪|地址|怎么|为什么|是不是|吗\s*$/.test(String(text || ''))) return null
  }
  let base = null
  let parentWorkspaceId = ''
  /* 只在候选置信度 >= 0.5 且非默认兜底工作区（default-workspace / DSH插件）时沿用其目录。 */
  for (const item of candidates) {
    if (!item || (item.kind && item.kind !== 'project' && item.kind !== 'task')) continue
    if (Number(item.score) < 0.5) continue
    const root = String(item.rootPath || '')
    if (!root || isDefaultFallbackWorkspace(item.title, root)) continue
    let parentId = ''
    try {
      if (db && item.workspaceId) {
        const node = db.prepare('SELECT parent_id FROM workspace_nodes WHERE workspace_id = ?').get(item.workspaceId)
        parentId = String((node && node.parent_id) || '')
      }
    } catch { /* ignore */ }
    if (parentId) {
      const pNode = (() => {
        try { return db.prepare('SELECT title, path FROM workspace_nodes WHERE workspace_id = ?').get(parentId) } catch { return null }
      })()
      if (pNode && isDefaultFallbackWorkspace(pNode.title, pNode.path)) continue
      base = path.dirname(root)
      parentWorkspaceId = parentId
    } else {
      base = root
      parentWorkspaceId = String(item.workspaceId || '')
    }
    break
  }
  /* 无高置信度候选时，在领域母工作区里按 IDF 匹配；仍无匹配则回退到中枢根目录，绝不瞎挂 DSH插件。 */
  if (!base) {
    const domain = pickBestDomainMotherWorkspace(db, text, files)
    if (domain) {
      base = domain.path
      parentWorkspaceId = domain.workspaceId
    }
  }
  if (!base) base = getCockpitRootDir() || path.join(os.homedir(), 'Documents', 'deepseek-harness')

  const title = deriveTitleFromFiles(files, text)
  if (!title || title.length > 24) return null
  let target = path.join(base, title)
  for (let n = 2; n <= 5; n += 1) {
    try {
      if (!requireExists(target)) break
    } catch { break }
    target = path.join(base, title + ' ' + n)
  }
  if (!isUnderAllowed(target)) return null
  return {
    kind: 'new-workspace',
    title,
    path: target,
    parentWorkspaceId,
    files: files.map((f) => ({ name: f.name, path: f.path || '', size: f.size || 0 })),
    score: 0.1,
    reason: `携带 ${files.length} 个文件，可新建工作区并将文件放入其中`
  }
}

function requireExists(target) {
  // 只判断目录是否已存在；建议阶段不创建任何东西。
  return fs.existsSync(target)
}

function uniqueTargetPath(dir, rawName) {
  const name = safeFileName(rawName, 'file')
  const ext = path.extname(name)
  const stem = ext ? name.slice(0, -ext.length) : name
  let target = path.join(dir, name)
  for (let i = 1; fs.existsSync(target) && i < 100; i += 1) {
    target = path.join(dir, `${stem}-${i}${ext}`)
  }
  return target
}

function normalizePathKey(p) {
  return path.resolve(String(p || '')).split(String.fromCharCode(92)).join('/').toLowerCase()
}

/**
 * 将任务携带的文件安全放入目标工作区目录：
 * - uploadedFiles: 前端上传的 { name, contentBase64 }（最多 6 个、单文件 ≤ 20MB）
 * - attachments / text 内本地路径: 仅复制本机已存在的常规文件，绝不覆盖工作区已有同名文件。
 */
export function placeFilesIntoWorkspace(workspacePath, options = {}) {
  const targetDir = path.resolve(String(workspacePath || ''))
  if (!targetDir || !fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    return { placed: [], failed: [{ name: '', error: '目标工作区目录不存在' }] }
  }
  const targetPrefix = normalizePathKey(targetDir) + '/'
  const placed = []
  const failed = []
  const seenNames = new Set()
  const seenSrcPaths = new Set()

  /* 1. 前端上传的浏览器 File（base64） */
  const uploaded = Array.isArray(options.uploadedFiles) ? options.uploadedFiles.slice(0, MAX_UPLOAD_FILES) : []
  for (const item of uploaded) {
    if (!item || typeof item !== 'object') continue
    const name = safeFileName(item.name, '')
    const b64 = typeof item.contentBase64 === 'string' ? item.contentBase64.trim() : ''
    if (!name || !b64) continue
    try {
      const buf = Buffer.from(b64, 'base64')
      if (buf.length > MAX_UPLOAD_BYTES) {
        failed.push({ name, error: '文件超过 20MB 上限' })
        continue
      }
      const dest = uniqueTargetPath(targetDir, name)
      fs.writeFileSync(dest, buf)
      seenNames.add(name.toLowerCase())
      placed.push({ name: path.basename(dest), path: dest, size: buf.length, source: 'upload' })
    } catch (error) {
      failed.push({ name, error: String((error && error.message) || error) })
    }
  }

  /* 2. 服务端本地文件（微信/企微导出的 media-out 文件，或需求原文里的绝对路径） */
  const diskFiles = collectTaskFiles(options.text || '', options.attachments || [])
  for (const item of diskFiles) {
    const src = String(item.path || '').trim()
    if (!src || !path.isAbsolute(src)) continue
    const srcKey = normalizePathKey(src)
    if (seenSrcPaths.has(srcKey)) continue
    seenSrcPaths.add(srcKey)
    const name = safeFileName(item.name || path.basename(src), path.basename(src))
    if (seenNames.has(name.toLowerCase())) continue
    try {
      if (!fs.existsSync(src)) {
        failed.push({ name, error: '源文件不存在' })
        continue
      }
      const st = fs.statSync(src)
      if (!st.isFile()) continue
      /* 文件已经在目标工作区目录内，无需重复拷贝。 */
      if (srcKey.startsWith(targetPrefix)) {
        seenNames.add(name.toLowerCase())
        placed.push({ name: path.basename(src), path: path.resolve(src), size: st.size, source: 'existing' })
        continue
      }
      const dest = uniqueTargetPath(targetDir, name)
      fs.copyFileSync(src, dest)
      seenNames.add(name.toLowerCase())
      placed.push({ name: path.basename(dest), path: dest, size: st.size, source: 'copy' })
    } catch (error) {
      failed.push({ name, error: String((error && error.message) || error) })
    }
  }

  return { placed, failed }
}
