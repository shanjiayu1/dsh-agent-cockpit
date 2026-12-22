/**
 * 会话跨工作区搬迁（文件层）与宿主工作区登记同步。
 *
 * 背景：宿主把 session 与 cwd 强绑定——`Workspace.attachSession(id)` 会用
 * 会话头里**不可变的 cwd** 去校验目标工作区路径，不一致直接拒绝。所以「把会话
 * 拖到另一个工作区」必须真的把日志搬到新路径的 sessions 桶里、并改写首帧 cwd，
 * 否则只能改归属，会话一碰就废（旧目录被改名后连打开都报 cwd 不存在）。
 *
 * 日志是多帧 zstd，压缩/解压交给独立 node 进程（Electron 内置 Node 不一定带
 * zstd），本模块只负责定位、派进程、校验结果，以及宿主注册表的 attach/detach。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WORKER = path.join(HERE, 'session-migrate-worker.cjs')
const SESSION_FILE = 'session.v4.jsonl.zstd'

/** cwd → DSH sessions 目录名，必须与宿主 projectKey 逐字一致：
 *  安全字符集是 [A-Za-z0-9._-]（下划线和点都安全，原样保留）；
 *  / \ : 各折成 '-'，连续分隔符只折一次；'~' 及其它字符按 UTF-16 码元转 ~XXXX；
 *  去掉开头的 '-'，空则 root，截断 251，前后包 '--'。
 *  写成 [A-Za-z0-9-] 会把下划线转成 ~005F，桶名与 projectKey 不符，整个会话列表读不出来。 */
export function escapeSessionDir(cwd) {
  if (!cwd) throw new Error('cannot encode an empty project path')
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < String(cwd).length; i++) {
    const code = String(cwd).charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += '~' + code.toString(16).toUpperCase().padStart(4, '0')
      separatorRun = false
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`
}

export function sessionsRootOf(home) { return path.join(home, 'sessions') }

/** 会话日志现在在哪个桶里（找不到返回 null）。 */
export function locateSessionDir(home, sessionId) {
  const root = sessionsRootOf(home)
  if (!fs.existsSync(root)) return null
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = path.join(root, entry.name, sessionId)
    if (fs.existsSync(path.join(dir, SESSION_FILE))) {
      return { dir, file: path.join(dir, SESSION_FILE), bucket: entry.name, sessionsRoot: root }
    }
  }
  return null
}

/**
 * 找一个带 zstd 的 node 来跑 worker：优先 DSH 运行时自带的 node（v24 自带 zstd），
 * 其次 DSH_NODE 环境变量，最后退回 process.execPath（Electron 需 ELECTRON_RUN_AS_NODE）。
 */
export function resolveNodeBinary(home) {
  const candidates = []
  if (process.env.DSH_NODE) candidates.push(process.env.DSH_NODE)
  const runtimes = path.join(home, 'dsh-runtimes')
  try {
    for (const name of fs.readdirSync(runtimes)) {
      const base = path.join(runtimes, name, 'dependencies', 'node')
      candidates.push(path.join(base, 'bin', process.platform === 'win32' ? 'node.exe' : 'node'))
      candidates.push(path.join(base, process.platform === 'win32' ? 'node.exe' : 'node'))
    }
  } catch { /* 没有运行时就退回宿主 */ }
  candidates.push(process.execPath)
  for (const file of candidates) {
    if (!file) continue
    try {
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return { file, asNode: file === process.execPath }
    } catch { /* 继续找下一个 */ }
  }
  return null
}

function runWorker({ home, sessionId, toCwd, timeoutMs = 120000 }) {
  const node = resolveNodeBinary(home)
  if (!node) return Promise.reject(new Error('找不到可用的 node 运行时来搬迁会话日志'))
  const payload = JSON.stringify({
    sessionId,
    toCwd,
    sessionsRoot: sessionsRootOf(home),
    projcacheDir: path.join(home, 'storages', 'session_projcache', 'sessions'),
  })
  const env = { ...process.env }
  const args = [WORKER, payload]
  if (node.asNode) {
    env.ELECTRON_RUN_AS_NODE = '1'
    args.unshift('--no-warnings')
  }
  return new Promise((resolve, reject) => {
    execFile(node.file, args, { encoding: 'utf8', env, timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      const line = String(stdout || '').trim().split('\n').filter(Boolean).pop()
      if (!line) {
        if (error) return reject(new Error(`搬迁进程启动失败：${error.message}`))
        return reject(new Error(`搬迁进程无输出${stderr ? `：${String(stderr).slice(0, 300)}` : ''}`))
      }
      let parsed
      try { parsed = JSON.parse(line) } catch { return reject(new Error(`搬迁进程输出无法解析：${line.slice(0, 200)}`)) }
      if (parsed.ok !== true) return reject(new Error(parsed.error || '搬迁失败'))
      resolve(parsed)
    })
  })
}

/** 把会话日志搬到目标 cwd 对应的桶，并改写首帧 cwd + 侧栏缓存。 */
export function migrateSessionLog({ home, sessionId, toCwd }) {
  return runWorker({ home, sessionId, toCwd })
}

/* ─────────────── 宿主注册表：attach / detach ─────────────── */

function registryWorkspaces(registry) {
  try { return Array.isArray(registry?.list?.()) ? registry.list() : [] } catch { return [] }
}

export function nativeIdsOf(node) {
  try {
    const list = JSON.parse(node?.native_ids || '[]')
    return Array.isArray(list) ? list.filter(Boolean) : []
  } catch { return [] }
}

/** 把会话挂到目标宿主工作区，并从其他工作区摘掉；返回 { attached, detached }。
 *  target 可以是工作区对象（create() 的返回值，最可靠），也可以是 id。 */
export async function syncRegistryMembership(registry, sessionId, target) {
  const out = { attached: false, detached: [] }
  if (!registry) return out
  let targetWs = target && typeof target === 'object' ? target : null
  if (!targetWs && target && typeof registry.get === 'function') targetWs = registry.get(target)
  if (!targetWs) return out
  for (const w of registryWorkspaces(registry)) {
    if (!w || w === targetWs || w.id === targetWs.id) continue
    if (!(w.sessionIds || []).includes(sessionId)) continue
    if (typeof w.detachSession !== 'function') continue
    try { await w.detachSession(sessionId); out.detached.push(w.id) } catch { /* 尽力而为 */ }
  }
  if (typeof targetWs.attachSession === 'function' && !(targetWs.sessionIds || []).includes(sessionId)) {
    await targetWs.attachSession(sessionId)
    out.attached = true
  }
  return out
}

/** 从所有宿主工作区摘掉该会话（用于回滚）。 */
export async function detachEverywhere(registry, sessionId) {
  if (!registry) return []
  const gone = []
  for (const w of registryWorkspaces(registry)) {
    if (!w || !(w.sessionIds || []).includes(sessionId) || typeof w.detachSession !== 'function') continue
    try { await w.detachSession(sessionId); gone.push(w.id) } catch { /* ignore */ }
  }
  return gone
}