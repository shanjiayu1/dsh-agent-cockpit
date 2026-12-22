import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { installApi } from '../lib/api.js'
import { SuggestionQueue, MemoryStore, ArchiveStore } from '../lib/store.js'

/**
 * 建议列表的目标解析。
 *
 * AI 主动提的建议只带 cwd、没有 workspaceId，光看 workspaceId 会显示成
 * 「当前项目」——队列是全局的，这句话会误导用户以为建议跟着当前打开的
 * 工作区走。所以 GET /suggestions 统一解析出 targetTitle /
 * targetWorkspaceId / targetMemoryDir，让 UI 直接显示真实归属。
 */

/** 造一个装了 api 的假插件环境。 */
function fixture(t, nodes) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'suggest-api-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  process.env.DSH_HOME = home
  const hubDir = path.join(home, 'dsh-super-hub')
  fs.mkdirSync(hubDir, { recursive: true })
  fs.writeFileSync(path.join(hubDir, 'workspaces.json'), JSON.stringify({ version: 1, nodes }))

  const memDir = path.join(home, 'memories')
  fs.mkdirSync(memDir, { recursive: true })
  const queue = new SuggestionQueue(path.join(memDir, 'SUGGESTIONS.jsonl'))

  let handler = null
  installApi(
    { effect: (fn) => fn(), webServer: { register: ({ handler: h }) => { handler = h; return () => {} } } },
    {
      store: new MemoryStore(memDir),
      archive: new ArchiveStore(memDir),
      queue,
      getRuntime: () => ({ todoEnabled: true }),
      updateRuntime: () => ({}),
      config: { memoryDir: memDir },
      resolveCwd: () => null,
    },
  )
  assert.ok(handler, 'handler 应已注册')

  function call(method, url, body) {
    return new Promise((resolve) => {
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
  }
  return { home, queue, call }
}

function entry(overrides) {
  return {
    time: new Date().toISOString(), sessionId: '', target: 'key', content: '规则',
    reason: '理由', hits: 1, firstSeen: '', lastSeen: '', ...overrides,
  }
}

test('只有 cwd 的建议也能解析出目标工作区，不再显示「当前项目」', async (t) => {
  const { queue, call } = fixture(t, [
    { workspaceId: 'ws-a', title: '项目甲', path: path.resolve('/proj/a'), memoryDirName: 'aaaaaaaaaaaa' },
  ])
  queue.append(entry({ cwd: path.resolve('/proj/a'), content: '只有 cwd 的建议' }))

  const res = await call('GET', '/memory-evolve/api/suggestions')
  assert.equal(res.status, 200)
  const [first] = res.body.entries
  assert.equal(first.targetTitle, '项目甲', '按 cwd 反查出工作区标题')
  assert.equal(first.targetWorkspaceId, 'ws-a')
  assert.equal(first.targetMemoryDir, 'aaaaaaaaaaaa', 'UI 可显示记忆目录便于核对')
})

test('子目录里的 cwd 归属到覆盖它的工作区', async (t) => {
  const { queue, call } = fixture(t, [
    { workspaceId: 'ws-a', title: '项目甲', path: path.resolve('/proj/a'), memoryDirName: 'aaaaaaaaaaaa' },
  ])
  queue.append(entry({ cwd: path.resolve('/proj/a/child/deep') }))

  const res = await call('GET', '/memory-evolve/api/suggestions')
  assert.equal(res.body.entries[0].targetTitle, '项目甲')
})

test('cwd 不属于任何工作区时显式留空，由 UI 显示「未归属」', async (t) => {
  const { queue, call } = fixture(t, [
    { workspaceId: 'ws-a', title: '项目甲', path: path.resolve('/proj/a'), memoryDirName: 'aaaaaaaaaaaa' },
  ])
  queue.append(entry({ cwd: path.resolve('/nowhere') }))

  const res = await call('GET', '/memory-evolve/api/suggestions')
  const [first] = res.body.entries
  assert.equal(first.targetTitle, '', '解析不到就留空，不能瞎猜')
  assert.equal(first.targetWorkspaceId, '')
  assert.equal(first.targetMemoryDir, '')
})

test('带 workspaceId 的建议按 ID 解析，优先于 cwd', async (t) => {
  const { queue, call } = fixture(t, [
    { workspaceId: 'ws-a', title: '项目甲', path: path.resolve('/proj/a'), memoryDirName: 'aaaaaaaaaaaa' },
    { workspaceId: 'ws-b', title: '项目乙', path: path.resolve('/proj/b'), memoryDirName: 'bbbbbbbbbbbb' },
  ])
  // cwd 指向甲，但 workspaceId 说乙：以 ID 为准（建议提交时就被钉住了）
  queue.append(entry({ cwd: path.resolve('/proj/a'), workspaceId: 'ws-b' }))

  const res = await call('GET', '/memory-evolve/api/suggestions')
  assert.equal(res.body.entries[0].targetTitle, '项目乙')
  assert.equal(res.body.entries[0].targetMemoryDir, 'bbbbbbbbbbbb')
})

test('没有 cwd 也没有 workspaceId 的建议不会崩，字段留空', async (t) => {
  const { queue, call } = fixture(t, [])
  queue.append(entry({}))

  const res = await call('GET', '/memory-evolve/api/suggestions')
  assert.equal(res.status, 200)
  assert.equal(res.body.entries.length, 1)
  assert.equal(res.body.entries[0].targetTitle, '')
})
