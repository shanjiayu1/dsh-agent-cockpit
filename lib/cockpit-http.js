/**
 * dsh-agent-cockpit HTTP 路由：
 * - GET/POST/PUT /dsh-agent-cockpit/api/v1/config           读写 <DSH_HOME>/agent-cockpit/config.json
 * - POST         /dsh-agent-cockpit/api/v1/pick-folder      从指定 initialDir 打开系统文件夹选择框（Windows）
 * - POST         /dsh-agent-cockpit/api/v1/create-subfolder 在母工作区目录下安全新建子文件夹
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { isInsideDir, readCockpitConfig, writeCockpitConfig } from './config.js'

export const COCKPIT_API_PREFIX = '/dsh-agent-cockpit/api/v1'
const MAX_BODY_BYTES = 64 * 1024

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

export function createCockpitHttpHandler({ dshHome, pickFolder = pickFolderWindows } = {}) {
  return async function handleCockpitHttp(req, res) {
    const method = String(req.method || 'GET').toUpperCase()
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1')
    const pathname = urlObj.pathname

    const isConfig = pathname === COCKPIT_API_PREFIX + '/config' || pathname === '/config'
    const isPickFolder = pathname === COCKPIT_API_PREFIX + '/pick-folder' || pathname === '/pick-folder'
    const isCreateSub = pathname === COCKPIT_API_PREFIX + '/create-subfolder' || pathname === '/create-subfolder'
    const isListSub = pathname === COCKPIT_API_PREFIX + '/list-subfolders' || pathname === '/list-subfolders'

    if (!isConfig && !isPickFolder && !isCreateSub && !isListSub) {
      return false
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
      const cfg = readCockpitConfig(dshHome)
      sendJson(res, 200, {
        ok: true,
        exists: cfg.exists,
        version: cfg.version,
        rootDir: cfg.rootDir,
        needsOnboarding: !cfg.exists,
        configPath: cfg.configPath,
        ...(cfg.parseError ? { parseError: cfg.parseError } : {}),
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
        const saved = writeCockpitConfig(
          Object.prototype.hasOwnProperty.call(body, 'rootDir') ? { rootDir: body.rootDir } : {},
          dshHome,
        )
        sendJson(res, 200, {
          ok: true,
          exists: saved.exists,
          version: saved.version,
          rootDir: saved.rootDir,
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
