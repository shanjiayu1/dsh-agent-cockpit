import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { ArchiveStore, MemoryStore, SuggestionQueue, parseEntryBranches, parseEntryDshOnly, parseEntrySummary } from '../lib/store.js'
import { installApi } from '../lib/api.js'
import { searchMemory } from '../lib/memory-search.js'
import { readPeerWorkspace } from '../lib/index.js'
import { TranscriptIndex } from '../lib/transcript-index.js'
import { readWorkspaceProjection } from '../lib/workspace-binding.js'
import { toolMemoryPropose } from '../mcp/memory-server.mjs'

function makeTempHome(t, nodes = []) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mem-p0p1-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const prevHome = process.env.DSH_HOME
  const prevPort = process.env.DSH_PORT
  process.env.DSH_HOME = home
  delete process.env.DSH_PORT
  t.after(() => {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    if (prevPort === undefined) delete process.env.DSH_PORT
    else process.env.DSH_PORT = prevPort
  })
  if (nodes.length > 0) {
    const hubDir = path.join(home, 'dsh-super-hub')
    fs.mkdirSync(hubDir, { recursive: true })
    fs.writeFileSync(path.join(hubDir, 'workspaces.json'), JSON.stringify({ version: 1, nodes }))
  }
  return home
}

test('MCP memory_propose 离线降级写入 SUGGESTIONS.jsonl 且支持去重', async (t) => {
  const projPath = path.resolve('/tmp-mcp-proj')
  const home = makeTempHome(t, [
    { workspaceId: 'ws-mcp-1', title: 'MCP项目', path: projPath, memoryDirName: '111111111111' },
  ])
  const msg1 = await toolMemoryPropose({
    content: '离线候选规则一条',
    summary: '离线规则摘要',
    cwd: projPath,
    source: 'acp-test',
  })
  assert.match(msg1, /已离线写入待确认队列/)
  const queue = new SuggestionQueue(path.join(home, 'memories', 'SUGGESTIONS.jsonl'))
  const items = queue.read()
  assert.equal(items.length, 1)
  assert.equal(items[0].source, 'acp-test')
  assert.equal(items[0].workspaceId, 'ws-mcp-1')
  assert.match(items[0].content, /^\[summary:离线规则摘要\] 离线候选规则一条$/)

  const msg2 = await toolMemoryPropose({
    content: '离线候选规则一条',
    summary: '离线规则摘要',
    cwd: projPath,
    source: 'acp-test',
  })
  assert.match(msg2, /已去重/)
  assert.equal(queue.read().length, 1)
  assert.equal(queue.read()[0].hits, 2)
})

test('setEntryBranches / setEntryDshOnly / POST /api/memory/key 严格保持槽位顺序', async (t) => {
  const projPath = path.resolve('/tmp-slot-proj')
  const home = makeTempHome(t, [
    { workspaceId: 'ws-slot-1', title: '槽位项目', path: projPath, memoryDirName: '222222222222' },
  ])
  const memDir = path.join(home, 'memories')
  const store = new MemoryStore(memDir)
  let handler = null
  installApi(
    { effect: (fn) => fn(), webServer: { register: ({ handler: h }) => { handler = h; return () => {} } } },
    {
      store,
      archive: new ArchiveStore(memDir),
      queue: new SuggestionQueue(path.join(memDir, 'SUGGESTIONS.jsonl')),
      getRuntime: () => ({ todoEnabled: false }),
      updateRuntime: () => ({}),
      config: { memoryDir: memDir },
      resolveCwd: () => projPath,
    },
  )
  const call = (method, url, body) => new Promise((resolve) => {
    const req = {
      method, url, headers: { host: '127.0.0.1:13382' }, socket: {},
      [Symbol.asyncIterator]: async function* () { if (body) yield Buffer.from(JSON.stringify(body)) },
    }
    const res = {
      writeHead(status) { this.status = status },
      end(text) { resolve({ status: this.status, body: text ? JSON.parse(text) : null }) },
    }
    handler(req, res)
  })

  const resp = await call('POST', '/memory-evolve/api/memory/key', {
    workspaceId: 'ws-slot-1',
    branches: ['main', 'dev'],
    dshOnly: true,
    content: '[summary:严格槽位] 正文内容',
  })
  assert.equal(resp.status, 200)
  const agent = { memoryWorkspaceId: 'ws-slot-1', session: { header: { cwd: projPath } } }
  let [entry] = store.entriesOf('key', agent)
  assert.match(entry, /^\[id:[0-9a-f]{8}\] \[\d{4}-\d{2}-\d{2}\] \[branch:main,dev\] \[dsh-only\] \[summary:严格槽位\] 正文内容$/)
  assert.equal(parseEntrySummary(entry), '严格槽位')
  assert.deepEqual(parseEntryBranches(entry), ['main', 'dev'])
  assert.equal(parseEntryDshOnly(entry), true)

  // 修改 branch 后仍保持 [branch] → [dsh-only] → [summary]
  const r1 = store.setEntryBranches('key', entry, ['release'], agent)
  assert.equal(r1.ok, true)
  ;[entry] = store.entriesOf('key', agent)
  assert.match(entry, /^\[id:[0-9a-f]{8}\] \[\d{4}-\d{2}-\d{2}\] \[branch:release\] \[dsh-only\] \[summary:严格槽位\] 正文内容$/)
  assert.equal(parseEntrySummary(entry), '严格槽位')

  // 取消并重新设置 dsh-only 后仍保持 [branch] → [dsh-only] → [summary]
  const r2 = store.setEntryDshOnly('key', entry, false, agent)
  assert.equal(r2.ok, true)
  ;[entry] = store.entriesOf('key', agent)
  assert.match(entry, /^\[id:[0-9a-f]{8}\] \[\d{4}-\d{2}-\d{2}\] \[branch:release\] \[summary:严格槽位\] 正文内容$/)

  const r3 = store.setEntryDshOnly('key', entry, true, agent)
  assert.equal(r3.ok, true)
  ;[entry] = store.entriesOf('key', agent)
  assert.match(entry, /^\[id:[0-9a-f]{8}\] \[\d{4}-\d{2}-\d{2}\] \[branch:release\] \[dsh-only\] \[summary:严格槽位\] 正文内容$/)
  assert.equal(parseEntrySummary(entry), '严格槽位')
})

test('SuggestionQueue.read 跳过单行损坏 JSON 不瘫痪队列', (t) => {
  const home = makeTempHome(t)
  const file = path.join(home, 'memories', 'SUGGESTIONS.jsonl')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{"target":"key","content":"ok1"}\n{broken json\n{"target":"key","content":"ok2"}\n')
  const queue = new SuggestionQueue(file)
  const entries = queue.read()
  assert.equal(entries.length, 2)
  assert.equal(entries[0].content, 'ok1')
  assert.equal(entries[1].content, 'ok2')
})

test('searchMemory 不劈断正文内 § 且日报跳过 [git ...] 取工作区标签', (t) => {
  const projPath = path.resolve('/tmp-search-proj')
  const home = makeTempHome(t, [
    { workspaceId: 'ws-srch-1', title: '检索项目', path: projPath, memoryDirName: '333333333333' },
  ])
  const root = path.join(home, 'memories')
  fs.mkdirSync(path.join(root, 'projects', '333333333333'), { recursive: true })
  fs.mkdirSync(path.join(root, 'daily'), { recursive: true })
  fs.writeFileSync(
    path.join(root, 'projects', '333333333333', 'KEY.md'),
    '[id:aaaa1111] [2026-12-10] 规范见第 §3.2 节与特殊关键词Alpha\n',
  )
  fs.writeFileSync(
    path.join(root, 'daily', '2026-12-10.md'),
    '[14:20] [git main] [检索项目] 日报里提到特殊关键词Beta\n',
  )

  const r1 = searchMemory({ root, home, keyword: '特殊关键词Alpha', target: 'key' })
  assert.equal(r1.ok, true)
  assert.equal(r1.hits.length, 1)
  assert.match(r1.hits[0].snippet, /§3\.2/)

  const r2 = searchMemory({ root, home, keyword: '特殊关键词Beta', target: 'daily', workspace: '检索项目' })
  assert.equal(r2.ok, true)
  assert.equal(r2.hits.length, 1)
  assert.equal(r2.hits[0].workspace, '检索项目')
})

test('readPeerWorkspace 日期过滤兼容 [id:...] 与 YYYY-MM-DD HH:MM', (t) => {
  const projA = path.resolve('/tmp-peer-a')
  const projB = path.resolve('/tmp-peer-b')
  const home = makeTempHome(t, [
    { workspaceId: 'ws-peer-a', title: '项目A', path: projA, memoryDirName: '444444444444' },
    { workspaceId: 'ws-peer-b', title: '项目B', path: projB, memoryDirName: '555555555555' },
  ])
  const root = path.join(home, 'memories')
  const dirB = path.join(root, 'projects', '555555555555')
  fs.mkdirSync(dirB, { recursive: true })
  fs.writeFileSync(
    path.join(dirB, 'KEY.md'),
    '[id:bbbb1111] [2026-12-01] 旧KEY\n§\n[id:bbbb2222] [2026-12-12] 新KEY\n',
  )
  fs.writeFileSync(
    path.join(dirB, 'MEMORY.md'),
    '[id:cccc1111] [2026-12-12 09:30] [git main] 带时间项目日志\n',
  )

  const keyRes = readPeerWorkspace({
    workspace: '项目B',
    target: 'key',
    selfWorkspaceId: 'ws-peer-a',
    root,
    queryOpts: { since: '2026-12-10' },
  })
  assert.equal(keyRes.ok, true)
  assert.equal(keyRes.entries.length, 1)
  assert.match(keyRes.entries[0], /新KEY/)

  const projRes = readPeerWorkspace({
    workspace: '项目B',
    target: 'project',
    selfWorkspaceId: 'ws-peer-a',
    root,
    queryOpts: { since: '2026-12-10' },
  })
  assert.equal(projRes.ok, true)
  assert.equal(projRes.entries.length, 1)
  assert.match(projRes.entries[0], /带时间项目日志/)
})

test('TranscriptIndex.search 不被单长会话垄断 LIMIT 且 LIKE 正确转义通配符', (t) => {
  const home = makeTempHome(t)
  const dbPath = path.join(home, 'transcript-index.sqlite')
  const idx = new TranscriptIndex(dbPath)
  try {
    assert.equal(idx.available, true)

    // 长会话 s-long 有 10 条最新命中，短会话 s-short 有 1 条较早命中
    const longRows = Array.from({ length: 10 }, (_, i) => ({
      turn: i + 1,
      role: 'user',
      time: 2000 + i,
      text: `第 ${i + 1} 轮讨论架构设计方案`,
    }))
    idx.put('s-long', 1000, longRows)
    idx.put('s-short', 1000, [
      { turn: 1, role: 'user', time: 1000, text: '早期的架构设计方案记录' },
      { turn: 2, role: 'user', time: 1001, text: '字面百分比 50% 与下划线 a_b' },
      { turn: 3, role: 'user', time: 1002, text: '普通文本 500 与 axb' },
    ])

    const res = idx.search('架构设计方案', { perSession: 2, maxSessions: 2 })
    assert.equal(res.ok, true)
    assert.equal(res.hits.length, 2, '两个会话都应命中，不被 s-long 垄断')
    const ids = res.hits.map((h) => h.sessionId).sort()
    assert.deepEqual(ids, ['s-long', 's-short'])

    // 1-2 字 LIKE 查询转义 % 与 _
    const pctRes = idx.search('%', { perSession: 5, maxSessions: 5 })
    assert.equal(pctRes.ok, true)
    assert.equal(pctRes.hits.length, 1)
    assert.equal(pctRes.hits[0].turns.length, 1)
    assert.match(pctRes.hits[0].turns[0].text, /50%/)

    const underRes = idx.search('_', { perSession: 5, maxSessions: 5 })
    assert.equal(underRes.ok, true)
    assert.equal(underRes.hits.length, 1)
    assert.equal(underRes.hits[0].turns.length, 1)
    assert.match(underRes.hits[0].turns[0].text, /a_b/)
  } finally {
    idx.close()
  }
})

test('readWorkspaceProjection 命中缓存且文件消失时保留 seenHomes 熔断', (t) => {
  const projPath = path.resolve('/tmp-cache-proj')
  const home = makeTempHome(t, [
    { workspaceId: 'ws-cache-1', title: '缓存项目', path: projPath, memoryDirName: '666666666666' },
  ])
  const p1 = readWorkspaceProjection(home)
  const p2 = readWorkspaceProjection(home)
  assert.equal(p1, p2, 'mtime/size 未变应复用同一解析对象')

  // 文件被删后，因为该 home 已见过，必须触发 MEMORY_BINDING_UNAVAILABLE 熔断
  fs.rmSync(path.join(home, 'dsh-super-hub', 'workspaces.json'))
  assert.throws(() => readWorkspaceProjection(home), /MEMORY_BINDING_UNAVAILABLE/)
})
