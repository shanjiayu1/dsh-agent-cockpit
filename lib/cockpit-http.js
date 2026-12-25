/**
 * dsh-agent-cockpit HTTP 路由：
 * - GET/POST/PUT /dsh-agent-cockpit/api/v1/config           读写 <DSH_HOME>/agent-cockpit/config.json
 * - GET          /dsh-agent-cockpit/api/v1/tools            读取 DSH 宿主 ctx.tools 已注册的全部工具清单
 * - POST         /dsh-agent-cockpit/api/v1/pick-folder      从指定 initialDir 打开系统文件夹选择框（Windows）
 * - POST         /dsh-agent-cockpit/api/v1/create-subfolder 在母工作区目录下安全新建子文件夹
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { getDshHome, isInsideDir, readCockpitConfig, writeCockpitConfig } from './config.js'

/* ── 首次安装的示例中枢（2026-12-23）────────────────────────────────────
 * 全新用户第一次打开配置接口、还没设 rootDir、示例目录也还不存在时，
 * 自动在 <DSH_HOME>/agent-cockpit/示例中枢 里建好「示例中枢 / 示例工作区」，
 * 写一份 README 和一张演示任务卡，并把 rootDir 指到示例中枢。
 * 只创建一次：示例中枢已存在就不再动（用户之后清空 rootDir 也不会被重新写回）。 */
export const SAMPLE_COCKPIT_NAME = '示例中枢'
export const SAMPLE_PARENT_WORKSPACE_NAME = '示例母工作区'
export const SAMPLE_WORKSPACE_NAME = '示例工作区'
const SAMPLE_PARENT_README = [
  '# 示例母工作区',
  '',
  '这是 dsh-agent-cockpit 为第一次使用的人准备的示例母工作区，放在「示例中枢」里。',
  '',
  '- 它的子文件夹「示例工作区」是一个子工作区，用来在脑图主树里直观展示「母工作区 → 子工作区」的层级关系。',
  '- 你可以继续在这里新建更多子文件夹作为子工作区，或在「设置 → 中枢工作台」把「中枢根工作目录」换成你自己的目录。',
  '- 不需要了就把「示例中枢」整个文件夹删掉即可。',
  '',
].join('\n')
const SAMPLE_README = [
  '# 示例工作区',
  '',
  '这是 dsh-agent-cockpit 为第一次使用的人准备的示例工作区，放在「示例中枢」里。',
  '',
  '- 它和你的其他工作区一样：可以在脑图里点开、在中枢输入框里提需求、让 DSH 帮你做事。',
  '- 同一文件夹里的「示例任务卡.md」是一张演示用任务卡，让你看看任务卡长什么样。',
  '',
  '你可以：',
  '1. 直接在这个示例工作区里开一个会话，试试中枢输入（比如让它总结这份 README）。',
  '2. 在「设置 → 中枢工作台」把「中枢根工作目录」改成你自己的目录；示例中枢里的工作区会留在脑图最外圈，不会被删除。',
  '3. 不需要了就把「示例中枢」这个文件夹删掉即可。',
  '',
].join('\n')
const SAMPLE_CARD = [
  '# 示例任务卡',
  '',
  '这是一张演示用任务卡，用来说明任务卡上会记录什么。',
  '',
  '- 目标：读一遍「示例工作区」里的 README.md，用三句话说说它讲了什么。',
  '- 验收：三句话分别覆盖「这是示例工作区」「它怎么用」「怎么换成自己的中枢目录」。',
  '- 提示：直接在中枢输入框里把这条要求发给 DSH 就行。',
  '',
].join('\n')

/**
 * 首次安装脚手架：建示例中枢（rootDir）+ 示例母工作区 + 其中的示例工作区 + README + 演示任务卡。
 * 已存在示例中枢时不做事，返回 null（不覆盖用户的任何设置）。
 */
export function seedSampleCockpit(dshHome) {
  const home = getDshHome(dshHome)
  const sampleRoot = path.join(home, 'agent-cockpit', SAMPLE_COCKPIT_NAME)
  if (fs.existsSync(sampleRoot)) return null
  const parentWorkspaceDir = path.join(sampleRoot, SAMPLE_PARENT_WORKSPACE_NAME)
  const workspaceDir = path.join(parentWorkspaceDir, SAMPLE_WORKSPACE_NAME)
  fs.mkdirSync(workspaceDir, { recursive: true })
  fs.writeFileSync(path.join(parentWorkspaceDir, 'README.md'), SAMPLE_PARENT_README, 'utf8')
  fs.writeFileSync(path.join(workspaceDir, 'README.md'), SAMPLE_README, 'utf8')
  fs.writeFileSync(path.join(workspaceDir, '示例任务卡.md'), SAMPLE_CARD, 'utf8')
  const saved = writeCockpitConfig({ rootDir: sampleRoot }, home)
  return {
    rootDir: saved.rootDir || sampleRoot,
    parentWorkspaceDir,
    parentWorkspaceTitle: SAMPLE_PARENT_WORKSPACE_NAME,
    workspaceDir,
    workspaceTitle: SAMPLE_WORKSPACE_NAME,
  }
}

export const COCKPIT_API_PREFIX = '/dsh-agent-cockpit/api/v1'
const MAX_BODY_BYTES = 64 * 1024
const MAX_SPEECH_AUDIO_BYTES = 4 * 1024 * 1024
const SPEECH_READY_PHASES = new Set(['ready', 'standby'])

export const MESSAGE_HUB_PLUGIN = Object.freeze({
  id: 'message-hub',
  name: 'dsh-message-hub',
  legacyNames: ['dsh-wechat'],
  title: '消息聚合（dsh-message-hub）',
  spec: 'github:sssjjy/dsh-message-hub',
  repoUrl: 'https://github.com/sssjjy/dsh-message-hub',
  cliCommand: 'dsh plugin add github:sssjjy/dsh-message-hub',
})

/**
 * 检查指定可选插件（含旧名兼容）是否已登记在 <DSH_HOME>/profiles/* 的 package.json 中。
 */
export function inspectOptionalPluginInstalled(dshHome, pluginMeta = MESSAGE_HUB_PLUGIN) {
  const home = getDshHome(dshHome)
  const names = [pluginMeta.name, ...(Array.isArray(pluginMeta.legacyNames) ? pluginMeta.legacyNames : [])].filter(Boolean)
  const profilesRoot = path.join(home, 'profiles')
  const candidateFiles = [
    path.join(profilesRoot, 'desktop', 'package.json'),
    path.join(profilesRoot, 'web', 'package.json'),
  ]
  try {
    if (fs.existsSync(profilesRoot)) {
      for (const entry of fs.readdirSync(profilesRoot, { withFileTypes: true })) {
        if (!entry || !entry.isDirectory()) continue
        const fp = path.join(profilesRoot, entry.name, 'package.json')
        if (!candidateFiles.includes(fp)) candidateFiles.push(fp)
      }
    }
  } catch {
    /* ignore */
  }
  for (const fp of candidateFiles) {
    if (!fs.existsSync(fp)) continue
    try {
      const raw = fs.readFileSync(fp, 'utf8')
      const cleaned = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
      const pkg = JSON.parse(cleaned)
      const deps = (pkg && pkg.dependencies) || {}
      const bundles = Array.isArray(pkg && pkg.dsh && pkg.dsh.profile && pkg.dsh.profile.bundles)
        ? pkg.dsh.profile.bundles
        : []
      for (const name of names) {
        if (Object.prototype.hasOwnProperty.call(deps, name) || bundles.includes(name)) {
          return {
            installed: true,
            installedName: name,
            installedSpec: typeof deps[name] === 'string' ? deps[name] : '',
            isLegacy: name !== pluginMeta.name,
            profileFile: fp,
          }
        }
      }
    } catch {
      /* ignore */
    }
  }
  return {
    installed: false,
    installedName: '',
    installedSpec: '',
    isLegacy: false,
    profileFile: '',
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new Error('JSON 格式无效'))
      }
    })
    req.on('error', reject)
  })
}

/**
 * Windows 原生文件夹选择器（支持 initialDir 起始目录）。
 * 路径全部走 Base64 UTF-8 传参/回传，避免系统代码页 936 (GBK) 中文乱码。
 */
export function pickFolderWindows(initialDir) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new Error('当前系统不支持自定义起始目录的文件夹选择框'))
      return
    }
    const resolvedInit = initialDir && path.isAbsolute(initialDir) && fs.existsSync(initialDir)
      ? path.resolve(initialDir)
      : ''
    const initB64 = Buffer.from(resolvedInit, 'utf8').toString('base64')

    // Pure ASCII PowerShell script (Windows PowerShell 5.1 reads inline script safely without encoding issues).
    // Uses modern Vista+ IFileOpenDialog via FolderBrowserDialog or fallback OpenFileDialog folder-hack;
    // WinForms FolderBrowserDialog in .NET Framework 4.8 supports SelectedPath + ShowNewFolderButton reliably.
    const ps = [
      'Add-Type -AssemblyName System.Windows.Forms | Out-Null;',
      '$init = "";',
      `if ("${initB64}") { $init = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String("${initB64}")) }`,
      '$owner = New-Object System.Windows.Forms.Form;',
      '$owner.TopMost = $true; $owner.StartPosition = "Manual"; $owner.Left = -32000; $owner.Top = -32000; $owner.Width = 1; $owner.Height = 1; $owner.ShowInTaskbar = $false;',
      '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog;',
      '$dlg.ShowNewFolderButton = $true;',
      'if ($init -and (Test-Path -LiteralPath $init)) { $dlg.SelectedPath = $init }',
      '$res = $dlg.ShowDialog($owner);',
      '$owner.Dispose();',
      'if ($res -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.SelectedPath) {',
      '  [Console]::Out.Write([System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($dlg.SelectedPath)));',
      '}',
    ].join(' ')

    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', ps],
      { timeout: 180000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          reject(new Error(String(err.message || err)))
          return
        }
        const b64 = String(stdout || '').trim()
        if (!b64) {
          resolve(null)
          return
        }
        try {
          resolve(Buffer.from(b64, 'base64').toString('utf8'))
        } catch {
          resolve(null)
        }
      },
    )
  })
}

export function createSubfolderSafe(parentDir, name) {
  const parent = String(parentDir || '').trim()
  const folderName = String(name || '').trim()
  if (!parent || !path.isAbsolute(parent)) {
    throw new Error('母工作区路径无效')
  }
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) {
    throw new Error('母工作区目录不存在')
  }
  if (!folderName) {
    throw new Error('请输入子工作区文件夹名称')
  }
  if (/[<>:"/\\|?*\x00-\x1f]/.test(folderName) || folderName === '.' || folderName === '..') {
    throw new Error('文件夹名称包含非法字符')
  }
  const target = path.resolve(parent, folderName)
  if (!isInsideDir(parent, target) || path.resolve(parent) === target) {
    throw new Error('目标目录必须位于母工作区目录下')
  }
  const existed = fs.existsSync(target)
  if (existed && !fs.statSync(target).isDirectory()) {
    throw new Error('目标路径已存在同名文件')
  }
  if (!existed) {
    fs.mkdirSync(target, { recursive: true })
  }
  return { path: target, existed }
}

export function listSubfoldersSafe(parentDir) {
  const dir = String(parentDir || '').trim()
  if (!dir || !path.isAbsolute(dir)) {
    throw new Error('目录路径无效')
  }
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error('目录不存在')
  }
  const resolved = path.resolve(dir)
  const skipNames = new Set(['node_modules', '.git', '.dsh', '__pycache__', '$RECYCLE.BIN', 'System Volume Information'])
  const entries = fs.readdirSync(resolved, { withFileTypes: true })
  const folders = []
  for (const entry of entries) {
    if (!entry || !entry.isDirectory()) continue
    if (skipNames.has(entry.name) || entry.name.startsWith('.')) continue
    const fullPath = path.join(resolved, entry.name)
    folders.push({
      name: entry.name,
      path: fullPath,
    })
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
  const up = path.dirname(resolved)
  return {
    dir: resolved,
    parentDir: up && up !== resolved ? up : null,
    folders,
  }
}

export function extractToolsFromRegistry(toolsSvc) {
  if (!toolsSvc || (typeof toolsSvc !== 'object' && typeof toolsSvc !== 'function')) return []
  const seen = new Map()
  const visited = new WeakSet()
  const NAME_RE = /^[A-Za-z0-9_.:/-]{1,80}$/

  function addEntry(name, description) {
    const clean = String(name || '').trim()
    if (!clean || !NAME_RE.test(clean)) return
    const key = clean.toLowerCase()
    if (!seen.has(key)) {
      seen.set(key, {
        name: clean,
        description: typeof description === 'string' ? description.trim().slice(0, 120) : '',
      })
    }
  }

  function isToolLike(obj) {
    if (!obj || typeof obj !== 'object') return false
    if (typeof obj.name !== 'string' || !NAME_RE.test(obj.name.trim())) return false
    return (
      typeof obj.execute === 'function'
      || typeof obj.handler === 'function'
      || typeof obj.run === 'function'
      || typeof obj.description === 'string'
      || (obj.parameters && typeof obj.parameters === 'object')
      || (obj.inputSchema && typeof obj.inputSchema === 'object')
    )
  }

  function walk(node, depth, allowStrings) {
    if (node == null || depth > 4) return
    if (typeof node === 'string') {
      if (allowStrings) addEntry(node, '')
      return
    }
    if (typeof node !== 'object') return
    if (visited.has(node)) return
    visited.add(node)

    if (isToolLike(node)) {
      addEntry(node.name, node.description)
      return
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1, allowStrings)
      return
    }
    if (node instanceof Set) {
      for (const item of node) walk(item, depth + 1, allowStrings)
      return
    }
    if (node instanceof Map) {
      for (const [k, v] of node.entries()) {
        if (isToolLike(v)) addEntry(v.name, v.description)
        else if (typeof k === 'string' && v && typeof v === 'object' && (typeof v.execute === 'function' || typeof v.handler === 'function' || v.parameters || typeof v.description === 'string')) {
          addEntry(k, v.description)
        } else {
          walk(v, depth + 1, false)
        }
      }
      return
    }

    const listMethods = ['list', 'listTools', 'getAll', 'all', 'getDefinitions', 'getTools', 'values', 'entries', 'toArray']
    for (const m of listMethods) {
      if (typeof node[m] === 'function' && node[m].length === 0) {
        try {
          const out = node[m]()
          if (out && typeof out.then !== 'function') {
            if (Array.isArray(out) || out instanceof Map || out instanceof Set) {
              walk(out, depth + 1, m === 'list' || m === 'listTools')
            } else if (typeof out[Symbol.iterator] === 'function') {
              for (const item of out) {
                if (Array.isArray(item) && item.length === 2 && typeof item[0] === 'string' && isToolLike(item[1])) {
                  addEntry(item[1].name, item[1].description)
                } else {
                  walk(item, depth + 1, false)
                }
              }
            }
          }
        } catch {
          // 忽略单个方法探测失败
        }
      }
    }

    if (typeof node[Symbol.iterator] === 'function') {
      try {
        for (const item of node) walk(item, depth + 1, false)
      } catch {
        // 忽略
      }
    }

    const propKeys = Object.getOwnPropertyNames(node)
    for (const pk of propKeys) {
      if (pk === 'ctx' || pk === 'parent' || pk === 'root' || pk === 'logger' || pk === 'caller' || pk === 'fiber') continue
      let val
      try { val = node[pk] } catch { continue }
      if (!val || typeof val !== 'object') continue
      if (val instanceof Map || val instanceof Set || Array.isArray(val) || isToolLike(val) || /tool|reg|def|incl|item|store|entry/i.test(pk)) {
        walk(val, depth + 1, false)
      }
    }
  }

  walk(toolsSvc, 0, false)
  return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name))
}

export function extractToolsFromAgents(agentsSvc) {
  if (!agentsSvc || typeof agentsSvc.list !== 'function') return []
  const seen = new Map()
  try {
    const list = agentsSvc.list()
    if (!list || typeof list[Symbol.iterator] !== 'function') return []
    for (const agent of list) {
      const reqTools = agent && agent.session && typeof agent.session.requestHeader === 'function'
        ? agent.session.requestHeader()?.tools
        : null
      if (!Array.isArray(reqTools)) continue
      for (const t of reqTools) {
        const name = String((typeof t === 'string' ? t : (t && t.name)) || '').trim()
        if (!name) continue
        const key = name.toLowerCase()
        if (!seen.has(key)) {
          seen.set(key, {
            name,
            description: typeof (t && t.description) === 'string' ? t.description.trim().slice(0, 120) : '',
          })
        }
      }
    }
  } catch {
    // 忽略单个会话读取异常
  }
  return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name))
}

function readRequestHeaderToolsFromZstd(filePath) {
  if (typeof zlib.zstdDecompressSync !== 'function') return []
  try {
    const buf = fs.readFileSync(filePath)
    if (!buf || buf.length < 4) return []
    const offsets = []
    for (let i = 0; i <= buf.length - 4; i += 1) {
      if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) {
        offsets.push(i)
      }
    }
    if (!offsets.length) return []
    // request/header 位于会话最前几帧；最多解前 3 帧即可命中，避免全量解压大日志
    let text = ''
    for (let fi = 0; fi < Math.min(offsets.length, 3); fi += 1) {
      const start = offsets[fi]
      const end = fi + 1 < offsets.length ? offsets[fi + 1] : buf.length
      try {
        text += zlib.zstdDecompressSync(buf.subarray(start, end)).toString('utf8')
      } catch {
        // 忽略损坏帧
      }
    }
    const lines = text.split(/\r?\n/)
    for (const ln of lines) {
      if (!ln || ln.indexOf('request/header') < 0) continue
      try {
        const obj = JSON.parse(ln)
        const ev = (obj && obj.event) || obj
        const tools = ev && ev.data && ev.data.header && Array.isArray(ev.data.header.tools)
          ? ev.data.header.tools
          : (ev && ev.data && Array.isArray(ev.data.tools) ? ev.data.tools : null)
        if (tools && tools.length) {
          const out = []
          for (const t of tools) {
            const name = String((typeof t === 'string' ? t : (t && t.name)) || '').trim()
            if (name) {
              out.push({
                name,
                description: typeof (t && t.description) === 'string' ? t.description.trim().slice(0, 120) : '',
              })
            }
          }
          if (out.length) return out
        }
      } catch {
        // 忽略单行解析异常
      }
    }
  } catch {
    // 忽略读取异常
  }
  return []
}

let sessionToolsCache = { sig: '', at: 0, tools: [] }

export function extractToolsFromRecentSessions(dshHome) {
  if (!dshHome) return []
  const sessionsRoot = path.join(dshHome, 'sessions')
  if (!fs.existsSync(sessionsRoot)) return []
  try {
    const wsDirs = fs.readdirSync(sessionsRoot, { withFileTypes: true })
      .filter((e) => e && e.isDirectory())
      .map((e) => {
        const fp = path.join(sessionsRoot, e.name)
        try { return { fp, mtime: fs.statSync(fp).mtimeMs } } catch { return null }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 10)

    const sessionFiles = []
    for (const wd of wsDirs) {
      let subs = []
      try { subs = fs.readdirSync(wd.fp, { withFileTypes: true }) } catch { continue }
      for (const se of subs) {
        if (!se || !se.isDirectory()) continue
        const zFile = path.join(wd.fp, se.name, 'session.v4.jsonl.zstd')
        try {
          const st = fs.statSync(zFile)
          if (st.isFile() && st.size > 0) sessionFiles.push({ fp: zFile, mtime: st.mtimeMs })
        } catch {
          // 忽略无日志会话
        }
      }
    }
    sessionFiles.sort((a, b) => b.mtime - a.mtime)
    const topFiles = sessionFiles.slice(0, 8)
    const sig = topFiles.map((f) => `${f.fp}:${Math.floor(f.mtime)}`).join('|')
    if (sig && sessionToolsCache.sig === sig && (Date.now() - sessionToolsCache.at) < 30000) {
      return sessionToolsCache.tools
    }

    // 在最近 8 个会话里取工具数最全的那份原生 request/header（跳过工具受限的子会话/ACP会话）
    let best = []
    for (const sf of topFiles) {
      const list = readRequestHeaderToolsFromZstd(sf.fp)
      if (list.length > best.length) best = list
    }
    const seen = new Map()
    for (const t of best) {
      const key = t.name.toLowerCase()
      if (!seen.has(key)) seen.set(key, t)
    }
    const sorted = Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name))
    sessionToolsCache = { sig, at: Date.now(), tools: sorted }
    return sorted
  } catch {
    return []
  }
}

export function collectHostTools({ toolsSvc = null, agentsSvc = null, dshHome = '' } = {}) {
  const seen = new Map()
  const sources = [
    extractToolsFromAgents(agentsSvc),
    extractToolsFromRegistry(toolsSvc),
  ]
  for (const list of sources) {
    for (const t of list) {
      if (!t || !t.name) continue
      const key = t.name.toLowerCase()
      if (!seen.has(key)) seen.set(key, t)
    }
  }
  // 若内存中暂无活跃 agent 且 ctx.tools 使用私有字段不可枚举，从最近原生会话的 request/header 读取完整宿主工具集
  if (seen.size < 12 && dshHome) {
    for (const t of extractToolsFromRecentSessions(dshHome)) {
      const key = t.name.toLowerCase()
      if (!seen.has(key)) seen.set(key, t)
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name))
}

function readRawBody(req, maxBytes = MAX_SPEECH_AUDIO_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(Object.assign(new Error('音频超过最大时长或体积限制（4MB）'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function inspectSpeechService(speechSvc) {
  if (!speechSvc || typeof speechSvc.transcribe !== 'function' || typeof speechSvc.resolve !== 'function') {
    return {
      available: false,
      ready: false,
      phase: 'unavailable',
      providerId: '',
      providers: [],
      message: '语音识别服务尚未启用，请在 DSH 插件管理里启用官方「语音输入」组合包后重试。',
    }
  }
  try {
    const snap = typeof speechSvc.snapshot === 'function' ? speechSvc.snapshot() : null
    const providers = Array.isArray(snap && snap.providers) ? snap.providers : []
    const selectedId = (snap && ((snap.selection && snap.selection.providerId) || snap.defaultProviderId || snap.providerId)) || ''
    const active = (selectedId && providers.find((p) => p && p.id === selectedId))
      || providers.find((p) => p && p.preparation && SPEECH_READY_PHASES.has(p.preparation.phase))
      || providers[0]
      || null
    if (!active) {
      return {
        available: true,
        ready: false,
        phase: 'missing-provider',
        providerId: '',
        providers: [],
        message: '语音服务已加载，但未找到可用的识别器，请检查官方「语音输入」组合包配置。',
      }
    }
    const phase = (active.preparation && active.preparation.phase) || 'ready'
    const ready = SPEECH_READY_PHASES.has(phase) || !active.preparation
    return {
      available: true,
      ready,
      phase,
      providerId: String(active.id || ''),
      providers: providers.map((p) => ({
        id: String((p && p.id) || ''),
        phase: String((p && p.preparation && p.preparation.phase) || 'ready'),
      })),
      message: ready
        ? ''
        : (phase === 'preparing' || phase === 'downloading'
            ? '语音模型正在准备中，请稍候片刻重试。'
            : '语音识别模型尚未就绪，正在后台准备，请稍候重试。'),
    }
  } catch (err) {
    return {
      available: true,
      ready: false,
      phase: 'error',
      providerId: '',
      providers: [],
      message: String((err && err.message) || err || '读取语音服务状态失败'),
    }
  }
}

function archivedWorkspacesFile(dshHome) {
  return path.join(getDshHome(dshHome), 'agent-cockpit', 'archived-workspaces.json')
}

export function readArchivedWorkspaces(dshHome) {
  const fp = archivedWorkspacesFile(dshHome)
  try {
    const raw = JSON.parse(fs.readFileSync(fp, 'utf8'))
    const map = raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw.archives && typeof raw.archives === 'object' && !Array.isArray(raw.archives) ? raw.archives : raw)
      : {}
    return { exists: true, archives: map }
  } catch {
    return { exists: false, archives: {} }
  }
}

export function writeArchivedWorkspaces(archives, dshHome) {
  const clean = {}
  if (archives && typeof archives === 'object' && !Array.isArray(archives)) {
    for (const [id, entry] of Object.entries(archives)) {
      if (!id || !entry || typeof entry !== 'object') continue
      clean[String(id)] = {
        title: String(entry.title || '').slice(0, 200),
        path: String(entry.path || '').slice(0, 1024),
        at: Number.isFinite(Number(entry.at)) ? Number(entry.at) : Date.now()
      }
    }
  }
  const fp = archivedWorkspacesFile(dshHome)
  fs.mkdirSync(path.dirname(fp), { recursive: true })
  fs.writeFileSync(fp, JSON.stringify({ version: 1, updatedAt: Date.now(), archives: clean }, null, 2), 'utf8')
  return clean
}

export function createCockpitHttpHandler({ dshHome, pickFolder = pickFolderWindows, getTools = null, registerSampleWorkspace = null, onConfigChange = null, optionalPlugins = null, speech = null } = {}) {
  return async function handleCockpitHttp(req, res) {
    const method = String(req.method || 'GET').toUpperCase()
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1')
    const pathname = urlObj.pathname

    const isConfig = pathname === COCKPIT_API_PREFIX + '/config' || pathname === '/config'
    const isArchivedWorkspaces = pathname === COCKPIT_API_PREFIX + '/archived-workspaces' || pathname === '/archived-workspaces'
    const isTools = pathname === COCKPIT_API_PREFIX + '/tools' || pathname === '/tools'
    const isPickFolder = pathname === COCKPIT_API_PREFIX + '/pick-folder' || pathname === '/pick-folder'
    const isCreateSub = pathname === COCKPIT_API_PREFIX + '/create-subfolder' || pathname === '/create-subfolder'
    const isListSub = pathname === COCKPIT_API_PREFIX + '/list-subfolders' || pathname === '/list-subfolders'
    const isMessageHubPlugin = pathname === COCKPIT_API_PREFIX + '/optional-plugins/message-hub' || pathname === '/optional-plugins/message-hub'
    const isSpeechStatus = pathname === COCKPIT_API_PREFIX + '/speech/status' || pathname === '/speech/status'
    const isSpeechTranscribe = pathname === COCKPIT_API_PREFIX + '/speech/transcribe' || pathname === '/speech/transcribe'

    if (!isConfig && !isArchivedWorkspaces && !isTools && !isPickFolder && !isCreateSub && !isListSub && !isMessageHubPlugin && !isSpeechStatus && !isSpeechTranscribe) {
      return false
    }

    if (isArchivedWorkspaces) {
      if (method === 'GET') {
        const stored = readArchivedWorkspaces(dshHome)
        sendJson(res, 200, { ok: true, exists: stored.exists, archives: stored.archives })
        return true
      }
      if (method === 'POST' || method === 'PUT') {
        let body
        try {
          body = await readJsonBody(req)
        } catch (err) {
          sendJson(res, 400, { ok: false, error: String((err && err.message) || err) })
          return true
        }
        try {
          const raw = body && Object.prototype.hasOwnProperty.call(body, 'archives') ? body.archives : body
          const saved = writeArchivedWorkspaces(raw, dshHome)
          sendJson(res, 200, { ok: true, archives: saved })
        } catch (err) {
          sendJson(res, 500, { ok: false, error: String((err && err.message) || err) })
        }
        return true
      }
      sendJson(res, 405, { ok: false, error: '不支持的方法' })
      return true
    }

    if (isSpeechStatus) {
      if (method !== 'GET') {
        sendJson(res, 405, { ok: false, error: '不支持的方法' })
        return true
      }
      const svc = speech && typeof speech.getService === 'function' ? speech.getService() : null
      const info = inspectSpeechService(svc)
      sendJson(res, 200, { ok: true, ...info })
      return true
    }

    if (isSpeechTranscribe) {
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '不支持的方法' })
        return true
      }
      const svc = speech && typeof speech.getService === 'function' ? speech.getService() : null
      const info = inspectSpeechService(svc)
      if (!info.available || info.phase === 'missing-provider') {
        sendJson(res, 503, { ok: false, code: 'SPEECH_UNAVAILABLE', error: info.message })
        return true
      }
      if (!info.ready) {
        try {
          if (info.providerId && typeof svc.prepare === 'function' && info.phase !== 'preparing' && info.phase !== 'downloading') {
            svc.prepare(info.providerId)
          }
        } catch {
          /* ignore */
        }
        sendJson(res, 503, { ok: false, code: 'SPEECH_NOT_READY', phase: info.phase, error: info.message || '语音模型尚未就绪，请稍候重试' })
        return true
      }
      let audioBuf = null
      let language = ''
      let providerId = ''
      const contentType = String(req.headers['content-type'] || '').toLowerCase()
      try {
        if (contentType.includes('application/json')) {
          const rawJson = await readRawBody(req, Math.ceil(MAX_SPEECH_AUDIO_BYTES * 4 / 3) + 4096)
          const parsed = JSON.parse(rawJson.toString('utf8') || '{}')
          const b64 = String((parsed && parsed.audioBase64) || '').trim()
          if (!b64) {
            sendJson(res, 400, { ok: false, error: '缺少音频数据' })
            return true
          }
          audioBuf = Buffer.from(b64, 'base64')
          language = parsed && parsed.language ? String(parsed.language).trim() : ''
          providerId = parsed && parsed.providerId ? String(parsed.providerId).trim() : ''
        } else {
          audioBuf = await readRawBody(req, MAX_SPEECH_AUDIO_BYTES)
          language = String(urlObj.searchParams.get('language') || '').trim()
          providerId = String(urlObj.searchParams.get('providerId') || '').trim()
        }
      } catch (err) {
        sendJson(res, (err && err.status) || 400, { ok: false, error: String((err && err.message) || err) })
        return true
      }
      if (!audioBuf || audioBuf.length < 46 || audioBuf.subarray(0, 4).toString('ascii') !== 'RIFF' || audioBuf.subarray(8, 12).toString('ascii') !== 'WAVE') {
        sendJson(res, 400, { ok: false, error: '无效的 WAV 音频数据' })
        return true
      }
      const ac = new AbortController()
      const onClose = () => { if (!res.writableEnded) ac.abort() }
      req.on('close', onClose)
      try {
        const resolveArg = { audio: audioBuf }
        if (providerId) resolveArg.providerId = providerId
        if (language) resolveArg.language = language
        const spec = svc.resolve(resolveArg)
        const result = await svc.transcribe(spec, ac.signal)
        const text = typeof (result && result.text) === 'string' ? result.text.trim() : ''
        sendJson(res, 200, {
          ok: true,
          text,
          audioSeconds: result && result.audioSeconds,
          inferenceSeconds: result && result.inferenceSeconds,
        })
      } catch (err) {
        if (ac.signal.aborted) {
          if (!res.writableEnded) sendJson(res, 499, { ok: false, error: '已取消语音识别' })
        } else {
          sendJson(res, 500, { ok: false, error: String((err && err.message) || err || '语音识别失败') })
        }
      } finally {
        req.off('close', onClose)
      }
      return true
    }

    if (isMessageHubPlugin) {
      const baseMeta = {
        id: MESSAGE_HUB_PLUGIN.id,
        name: MESSAGE_HUB_PLUGIN.name,
        title: MESSAGE_HUB_PLUGIN.title,
        spec: MESSAGE_HUB_PLUGIN.spec,
        repoUrl: MESSAGE_HUB_PLUGIN.repoUrl,
        cliCommand: MESSAGE_HUB_PLUGIN.cliCommand,
        platform: process.platform,
      }
      if (method === 'GET') {
        try {
          const detected = inspectOptionalPluginInstalled(dshHome, MESSAGE_HUB_PLUGIN)
          const extra = optionalPlugins && typeof optionalPlugins.getStatus === 'function'
            ? await optionalPlugins.getStatus(MESSAGE_HUB_PLUGIN)
            : null
          sendJson(res, 200, {
            ok: true,
            ...baseMeta,
            ...detected,
            canOneClickInstall: Boolean(extra && extra.canOneClickInstall),
            install: (extra && extra.install) || { running: false, step: '', ok: null, error: '', needsRestart: false },
          })
        } catch (err) {
          sendJson(res, 500, { ok: false, ...baseMeta, error: String((err && err.message) || err) })
        }
        return true
      }
      if (method === 'POST') {
        try {
          if (!optionalPlugins || typeof optionalPlugins.install !== 'function') {
            sendJson(res, 200, {
              ok: false,
              ...baseMeta,
              canOneClickInstall: false,
              error: '当前运行环境不支持页面内自动安装插件，请复制安装地址在 DSH「设置 → 插件」或命令行安装。',
            })
            return true
          }
          // 安全白名单：永远只安装固定常量 MESSAGE_HUB_PLUGIN，忽略前端任何自定义 URL/包名
          const result = await optionalPlugins.install(MESSAGE_HUB_PLUGIN)
          sendJson(res, 200, {
            ...baseMeta,
            ...(result && typeof result === 'object' ? result : { ok: false, error: '安装器未返回结果' }),
          })
        } catch (err) {
          sendJson(res, 500, { ok: false, ...baseMeta, error: String((err && err.message) || err) })
        }
        return true
      }
      sendJson(res, 405, { ok: false, error: '不支持的方法' })
      return true
    }

    if (isTools) {
      if (method !== 'GET') {
        sendJson(res, 405, { ok: false, error: '不支持的方法' })
        return true
      }
      try {
        const list = typeof getTools === 'function' ? await getTools() : []
        const tools = Array.isArray(list) ? list : []
        sendJson(res, 200, { ok: true, count: tools.length, tools })
      } catch (err) {
        sendJson(res, 500, { ok: false, error: String((err && err.message) || err), tools: [] })
      }
      return true
    }

    if (isListSub) {
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '不支持的方法' })
        return true
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: String((err && err.message) || err) })
        return true
      }
      try {
        const listed = listSubfoldersSafe(body && (body.dir || body.parentDir))
        sendJson(res, 200, { ok: true, ...listed })
      } catch (err) {
        sendJson(res, 400, { ok: false, error: String((err && err.message) || err) })
      }
      return true
    }

    if (isPickFolder) {
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '不支持的方法' })
        return true
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: String((err && err.message) || err) })
        return true
      }
      try {
        const picked = await pickFolder(body && body.initialDir ? String(body.initialDir) : '')
        sendJson(res, 200, { ok: true, canceled: !picked, path: picked || null })
      } catch (err) {
        sendJson(res, 500, { ok: false, error: String((err && err.message) || err) })
      }
      return true
    }

    if (isCreateSub) {
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '不支持的方法' })
        return true
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: String((err && err.message) || err) })
        return true
      }
      try {
        const created = createSubfolderSafe(body && body.parentDir, body && body.name)
        sendJson(res, 200, { ok: true, ...created })
      } catch (err) {
        sendJson(res, 400, { ok: false, error: String((err && err.message) || err) })
      }
      return true
    }

    if (method === 'GET') {
      let cfg = readCockpitConfig(dshHome)
      const wasFirstRun = !cfg.exists
      let sample = null
      /* 全新安装：还没设 rootDir、示例中枢也不存在 → 建示例中枢 + 示例母工作区 + 示例工作区。 */
      if (!cfg.rootDir && !cfg.parseError) {
        try {
          sample = seedSampleCockpit(dshHome)
          if (sample) {
            cfg = readCockpitConfig(dshHome)
            /* 先登记母工作区、再登记子工作区，脑图/侧栏即可直接呈现母子层级（失败不致命）。 */
            if (typeof registerSampleWorkspace === 'function') {
              try {
                const parentCreated = await registerSampleWorkspace(sample.parentWorkspaceDir, sample.parentWorkspaceTitle)
                const parentId = parentCreated && (parentCreated.workspaceId || parentCreated.id || parentCreated.nativeId)
                if (parentId) sample.parentWorkspaceId = String(parentId)
              } catch (err) { /* 示例母工作区登记失败不影响配置接口 */ }
              try {
                const created = await registerSampleWorkspace(sample.workspaceDir, sample.workspaceTitle)
                const id = created && (created.workspaceId || created.id || created.nativeId)
                if (id) sample.workspaceId = String(id)
              } catch (err) { /* 示例工作区登记失败不影响配置接口 */ }
            }
          }
        } catch (err) { /* 示例中枢创建失败不影响配置接口 */ }
      }
      sendJson(res, 200, {
        ok: true,
        exists: cfg.exists,
        version: cfg.version,
        rootDir: cfg.rootDir,
        memoryEnabled: cfg.memoryEnabled !== false,
        obsidianEnabled: cfg.obsidianEnabled !== false,
        needsOnboarding: wasFirstRun || Boolean(sample) || !cfg.exists,
        configPath: cfg.configPath,
        ...(cfg.parseError ? { parseError: cfg.parseError } : {}),
        ...(sample ? { sample } : {}),
      })
      return true
    }

    if (method === 'POST' || method === 'PUT') {
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: String((err && err.message) || err) })
        return true
      }
      const rawRoot = body && body.rootDir
      if (rawRoot !== undefined && rawRoot !== null && String(rawRoot).trim() !== '') {
        const candidate = String(rawRoot).trim()
        if (fs.existsSync(candidate) && !fs.statSync(candidate).isDirectory()) {
          sendJson(res, 400, { ok: false, error: '所选路径不是文件夹' })
          return true
        }
      }
      try {
        const patch = {}
        if (body && Object.prototype.hasOwnProperty.call(body, 'rootDir')) {
          patch.rootDir = body.rootDir
        }
        if (body && Object.prototype.hasOwnProperty.call(body, 'memoryLinkVault')) {
          patch.memoryLinkVault = body.memoryLinkVault
        }
        if (body && Object.prototype.hasOwnProperty.call(body, 'memoryEnabled')) {
          patch.memoryEnabled = body.memoryEnabled
        }
        if (body && Object.prototype.hasOwnProperty.call(body, 'obsidianEnabled')) {
          patch.obsidianEnabled = body.obsidianEnabled
        }
        const saved = writeCockpitConfig(patch, dshHome)
        let appliedLive = false
        let liveError = null
        if (typeof onConfigChange === 'function') {
          try {
            const r = await onConfigChange(saved, patch)
            appliedLive = r !== false
          } catch (err) {
            liveError = String((err && err.message) || err)
          }
        }
        sendJson(res, 200, {
          ok: true,
          exists: saved.exists,
          version: saved.version,
          rootDir: saved.rootDir,
          memoryEnabled: saved.memoryEnabled !== false,
          obsidianEnabled: saved.obsidianEnabled !== false,
          appliedLive,
          ...(liveError ? { liveError } : {}),
          needsOnboarding: false,
          configPath: saved.configPath,
        })
      } catch (err) {
        sendJson(res, 400, { ok: false, error: String((err && err.message) || err) })
      }
      return true
    }

    sendJson(res, 405, { ok: false, error: '不支持的方法' })
    return true
  }
}
