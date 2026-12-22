#!/usr/bin/env node
/**
 * 会话日志搬迁 worker（由 dsh-super-hub 以独立 node 进程调用）。
 *
 * 为什么单独起进程：DSH 桌面端跑在 Electron 里，内置 Node 不一定带 zlib.zstd，
 * 而会话日志是多帧 zstd。这里用运行时自带的 node（v24，自带 zstd）。
 *
 * 输入（argv[2] 的 JSON）：{ sessionId, toCwd, sessionsRoot, projcacheDir }
 * 输出：一行 JSON { ok, fromCwd, toCwd, fromDir, toDir, frames, lines, changed, projcache }
 *
 * 规则：只解压/重压**第一帧**（session 头，含 cwd），其余帧按字节原样拼接；
 * 写后立刻解压校验帧数与正文长度，失败就回滚（不删旧目录）并报错。
 */
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
const FILE = 'session.v4.jsonl.zstd'

function fail(error) {
  process.stdout.write(JSON.stringify({ ok: false, error: String(error && error.message || error) }) + '\n')
  process.exit(0)
}

// 必须与宿主 projectKey 逐字一致：安全集 [A-Za-z0-9._-]（下划线、点保留）；
// / \ : 各折成 '-' 且连续只折一次；'~' 及其它字符按 UTF-16 码元转 ~XXXX；
// 去开头 '-'，空则 root，截断 251，前后包 '--'。
function escapeCwd(cwd) {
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

function readFrames(file) {
  const buf = fs.readFileSync(file)
  const offsets = []
  let i = 0
  while (true) {
    const idx = buf.indexOf(MAGIC, i)
    if (idx < 0) break
    offsets.push(idx)
    i = idx + 4
  }
  if (offsets.length === 0) throw new Error('不是 zstd 会话文件')
  const parts = offsets.map((start, k) => {
    const end = k + 1 < offsets.length ? offsets[k + 1] : buf.length
    return zlib.zstdDecompressSync(buf.subarray(start, end))
  })
  return { buf, offsets, parts, text: Buffer.concat(parts).toString('utf8') }
}

function findSessionDir(sessionsRoot, sessionId) {
  for (const entry of fs.readdirSync(sessionsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = path.join(sessionsRoot, entry.name, sessionId)
    if (fs.existsSync(path.join(dir, FILE))) return dir
  }
  return null
}

function main() {
  let raw = process.argv[2] || '{}'
  if (raw.startsWith('@')) raw = fs.readFileSync(raw.slice(1), 'utf8')
  raw = raw.replace(/^\uFEFF/, '')
  const input = JSON.parse(raw)
  const { sessionId, toCwd, sessionsRoot, projcacheDir } = input
  if (!sessionId || !toCwd || !sessionsRoot) return fail(new Error('参数不完整'))
  if (!fs.existsSync(toCwd) || !fs.statSync(toCwd).isDirectory()) return fail(new Error(`目标目录不存在：${toCwd}`))

  const fromDir = findSessionDir(sessionsRoot, sessionId)
  if (!fromDir) return fail(new Error(`找不到会话日志：${sessionId}`))
  const fromFile = path.join(fromDir, FILE)
  const { buf, offsets, parts, text } = readFrames(fromFile)
  const header = JSON.parse(text.slice(0, text.indexOf('\n')))
  const fromCwd = header.cwd
  const toDir = path.join(sessionsRoot, escapeCwd(toCwd), sessionId)

  let projcache = 'absent'
  try {
    const pcFile = path.join(projcacheDir, `${sessionId}.json`)
    if (fs.existsSync(pcFile)) {
      const pc = JSON.parse(fs.readFileSync(pcFile, 'utf8'))
      if (pc && pc.record && pc.record.identity) pc.record.identity.cwd = toCwd
      if (pc && pc.record && pc.record.rows && pc.record.rows.workingDirectory) pc.record.rows.workingDirectory.val = toCwd
      fs.writeFileSync(pcFile, JSON.stringify(pc), 'utf8')
      projcache = 'updated'
    }
  } catch (error) {
    projcache = `failed: ${error.message}`
  }

  if (fromDir.toLowerCase() === toDir.toLowerCase() && fromCwd === toCwd) {
    return process.stdout.write(JSON.stringify({ ok: true, changed: false, fromCwd, toCwd, fromDir, toDir, frames: offsets.length, projcache }) + '\n')
  }

  // 只替换第一帧的首行 header，保留第一帧内可能存在的其余行；其余帧字节不变
  const headEnd = text.indexOf('\n')
  const originalRest = text.slice(headEnd + 1)
  const nextHeader = { ...header, cwd: toCwd }
  const headerText = JSON.stringify(nextHeader) + '\n'
  const firstFrameText = parts[0].toString('utf8')
  const firstFrameHeadEnd = firstFrameText.indexOf('\n')
  const firstFrameRest = firstFrameHeadEnd >= 0 ? firstFrameText.slice(firstFrameHeadEnd + 1) : ''
  const first = zlib.zstdCompressSync(Buffer.from(headerText + firstFrameRest, 'utf8'))
  const out = offsets.length > 1 ? Buffer.concat([first, buf.subarray(offsets[1])]) : first
  fs.mkdirSync(toDir, { recursive: true })
  const tmp = `${toDir}.tmp-${process.pid}`
  fs.writeFileSync(tmp, out)

  // 校验：帧数不变、首帧 cwd 正确、正文逐字节等于「新头 + 原正文」
  let verified
  try {
    verified = readFrames(tmp)
  } catch (error) {
    fs.rmSync(tmp, { force: true })
    return fail(new Error(`写后解压校验失败：${error.message}`))
  }
  const checkHeader = JSON.parse(verified.text.slice(0, verified.text.indexOf('\n')))
  const expected = Buffer.from(headerText + originalRest, 'utf8')
  const actual = Buffer.from(verified.text, 'utf8')
  if (verified.offsets.length !== offsets.length) {
    fs.rmSync(tmp, { force: true })
    return fail(new Error(`帧数变化（${offsets.length} → ${verified.offsets.length}），已放弃`))
  }
  if (checkHeader.cwd !== toCwd) {
    fs.rmSync(tmp, { force: true })
    return fail(new Error('首帧 cwd 未写成目标路径，已放弃'))
  }
  if (!actual.equals(expected)) {
    fs.rmSync(tmp, { force: true })
    return fail(new Error(`正文校验失败（${actual.length} ≠ ${expected.length} 字节），已放弃`))
  }

  fs.renameSync(tmp, path.join(toDir, FILE))
  if (path.resolve(fromDir) !== path.resolve(toDir)) {
    fs.rmSync(fromDir, { recursive: true, force: true })
    const bucket = path.dirname(fromDir)
    try { if (fs.readdirSync(bucket).length === 0) fs.rmdirSync(bucket) } catch { /* 桶里还有别的会话 */ }
  }
  process.stdout.write(JSON.stringify({
    ok: true, changed: true, fromCwd, toCwd, fromDir, toDir,
    frames: verified.offsets.length, lines: verified.text.split('\n').filter(Boolean).length, projcache,
  }) + '\n')
}

try { main() } catch (error) { fail(error) }