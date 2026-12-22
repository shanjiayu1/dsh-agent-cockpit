import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

import { escapeSessionDir, migrateSessionLog, syncRegistryMembership, locateSessionDir } from '../lib/session-migrate.js'

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
const FILE = 'session.v4.jsonl.zstd'

function framesOf(buf) {
  const offsets = []
  let i = 0
  while (true) { const k = buf.indexOf(MAGIC, i); if (k < 0) break; offsets.push(k); i = k + 4 }
  return offsets
}

function writeSession(file, header, events) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const parts = [Buffer.from(JSON.stringify(header) + '\n')]
  for (const event of events) parts.push(Buffer.from(JSON.stringify(event) + '\n'))
  fs.writeFileSync(file, Buffer.concat(parts.map((p) => zlib.zstdCompressSync(p))))
}

function readText(file) {
  const buf = fs.readFileSync(file)
  const offsets = framesOf(buf)
  const parts = offsets.map((start, k) => {
    const end = k + 1 < offsets.length ? offsets[k + 1] : buf.length
    return zlib.zstdDecompressSync(buf.subarray(start, end))
  })
  return { text: Buffer.concat(parts).toString('utf8'), frames: offsets.length }
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-migrate-'))
  const home = path.join(root, '.dsh')
  const oldCwd = path.join(root, 'old-ws')
  const newCwd = path.join(root, 'new-ws')
  fs.mkdirSync(oldCwd, { recursive: true })
  fs.mkdirSync(newCwd, { recursive: true })
  const sessionId = 'session-abcdef12-0000-4000-8000-000000000000'
  const oldFile = path.join(home, 'sessions', escapeSessionDir(oldCwd), sessionId, FILE)
  const header = { type: 'session', version: 4, id: sessionId, createdAt: 1, cwd: oldCwd, agentPreset: 'standard' }
  const events = [{ type: 'turn/start', seq: 0 }, { type: 'turn/end', seq: 1, data: { turn: 1 } }]
  writeSession(oldFile, header, events)
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return { root, home, oldCwd, newCwd, sessionId, oldFile, header, events }
}

test('escapeSessionDir 与宿主命名一致（盘符、中文、空格、连字符）', () => {
  assert.equal(escapeSessionDir('C:\\Users\\x\\work\\核心\\记忆系统'), '--C-Users-x-work-~6838~5FC3-~8BB0~5FC6~7CFB~7EDF--')
  assert.equal(escapeSessionDir('C:\\a b\\super agent'), '--C-a~0020b-super~0020agent--')
  assert.equal(escapeSessionDir('C:\\x\\dsh-my-taskboard'), '--C-x-dsh-my-taskboard--')
})

test('migrateSessionLog 只改首帧 cwd，帧数与其余内容不变，旧桶删除', (t) => {
  const f = fixture(t)
  const result = migrateSessionLog({ home: f.home, sessionId: f.sessionId, toCwd: f.newCwd })
  assert.equal(result.ok, true)
  assert.equal(result.changed, true)
  assert.equal(result.fromCwd, f.oldCwd)

  const moved = path.join(f.home, 'sessions', escapeSessionDir(f.newCwd), f.sessionId, FILE)
  assert.equal(fs.existsSync(moved), true)
  assert.equal(fs.existsSync(f.oldFile), false)
  assert.equal(fs.existsSync(path.dirname(f.oldFile)), false)

  const before = readText(writeTemp(t, f))
  const after = readText(moved)
  assert.equal(after.frames, before.frames, '帧数必须不变')
  const beforeLines = before.text.split('\n')
  const afterLines = after.text.split('\n')
  assert.deepEqual(JSON.parse(afterLines[0]), { ...f.header, cwd: f.newCwd })
  assert.deepEqual(afterLines.slice(1), beforeLines.slice(1), '首帧之后的正文必须逐字节一致')
  assert.equal(locateSessionDir(f.home, f.sessionId).bucket, escapeSessionDir(f.newCwd))
})

test('migrateSessionLog 目标已一致时幂等返回 changed=false', (t) => {
  const f = fixture(t)
  migrateSessionLog({ home: f.home, sessionId: f.sessionId, toCwd: f.newCwd })
  const again = migrateSessionLog({ home: f.home, sessionId: f.sessionId, toCwd: f.newCwd })
  assert.equal(again.ok, true)
  assert.equal(again.changed, false)
})

test('syncRegistryMembership 从旧工作区摘掉、挂到目标工作区', async () => {
  const calls = []
  const make = (id, sessionIds = []) => ({
    id,
    path: `C:\\ws\\${id}`,
    sessionIds: [...sessionIds],
    async attachSession(sid) { calls.push(['attach', id, sid]); this.sessionIds.push(sid) },
    async detachSession(sid) { calls.push(['detach', id, sid]); this.sessionIds = this.sessionIds.filter((x) => x !== sid) },
    async setTitle() {},
  })
  const old = make('old', ['session-abcdef12-0000-4000-8000-000000000000'])
  const target = make('new')
  const registry = { list: () => [old, target], get: (id) => (id === 'new' ? target : id === 'old' ? old : null) }
  const out = await syncRegistryMembership(registry, 'session-abcdef12-0000-4000-8000-000000000000', 'new')
  assert.deepEqual(out.detached, ['old'])
  assert.equal(out.attached, true)
  assert.deepEqual(target.sessionIds, ['session-abcdef12-0000-4000-8000-000000000000'])
  assert.deepEqual(old.sessionIds, [])
})

function writeTemp(t, f) {
  const copy = path.join(f.root, 'orig-copy', FILE)
  fs.mkdirSync(path.dirname(copy), { recursive: true })
  if (fs.existsSync(copy)) return copy
  writeSession(copy, f.header, f.events)
  t.after(() => fs.rmSync(path.dirname(copy), { recursive: true, force: true }))
  return copy
}