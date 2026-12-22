import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { installApi } from '../lib/api.js'
import { SuggestionQueue, MemoryStore, ArchiveStore } from '../lib/store.js'

/**
 * 按 workspaceId 写 KEY（没有 sessionId 的调用方）。
 *
 * 大脑页的「已确认记忆」面板按工作区列 KEY 条目，它只有 workspaceId，
 * 没有会话。这三个端点原本只认 sessionId → cwd，于是：
 *   - 传空 sessionId 时直接报「会话没有工作目录」，改不了；
 *   - 若恰好能用 cwd 匹配，多个工作区共享父目录时还会写错地方。
 * 所以端点增加 workspaceId 入口，钉成 memoryWorkspaceId（优先于 cwd 匹配）。
 */

const WS_A = 'ws-aaaaaaaa'
const WS_B = 'ws-bbbbbbbb'

/** 两个工作区，路径一长一短（短的是长的前缀），用来验证不会被前缀误匹配。 */
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'key-write-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  process.env.DSH_HOME = home
  const hubDir = path.join(home, 'dsh-super-hub')
  fs.mkdirSync(hubDir, { recursive: true })
  fs.writeFileSync(path.join(hubDir, 'workspaces.json'), JSON.stringify({
    version: 1,
    nodes: [
      { workspaceId: WS_A, title: '母项目', path: path.resolve('/proj'), memoryDirName: 'aaaaaaaaaaaa' },
      { workspaceId: WS_B, title: '子项目', path: path.resolve('/proj/sub'), memoryDirName: 'bbbbbbbbbbbb' },
    ],
  }))

  const memDir = path.join(home, 'memories')
  fs.mkdirSync(memDir, { recursive: true })
  const store = new MemoryStore(memDir)

  let handler = null
  installApi(
    { effect: (fn) => fn(), webServer: { register: ({ handler: h }) => { handler = h; return () => {} } } },
    {
      store,
      archive: new ArchiveStore(memDir),
      queue: new SuggestionQueue(path.join(memDir, 'SUGGESTIONS.jsonl')),
      getRuntime: () => ({ todoEnabled: true }),
      updateRuntime: () => ({}),
      config: { memoryDir: memDir },
      // 关键：没有会话可解析。只有 workspaceId 的调用方必须仍能写入。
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
  const keyFile = (dirName) => path.join(memDir, 'projects', dirName, 'KEY.md')
  const readKey = (dirName) => {
    try {
      return fs.readFileSync(keyFile(dirName), 'utf8').split('\n§\n').map((e) => e.trim()).filter(Boolean)
    } catch { return [] }
  }
  return { home, call, readKey, keyFile }
}

test('只有 workspaceId 也能新增 KEY，写进对应工作区', async (t) => {
  const { call, readKey } = fixture(t)
  const res = await call('POST', '/memory-evolve/api/memory/key', {
    workspaceId: WS_B, content: '子项目的专属规则',
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const entries = readKey('bbbbbbbbbbbb')
  assert.equal(entries.length, 1)
  assert.match(entries[0], /子项目的专属规则/)
  assert.match(entries[0], /^\[\d{4}-\d{2}-\d{2}\]/, '要盖上日期戳')
  assert.equal(readKey('aaaaaaaaaaaa').length, 0, '不能写到母项目去')
})

test('workspaceId 优先于 cwd 前缀匹配，不会写错工作区', async (t) => {
  // 子项目路径是母项目路径的前缀延伸：靠 cwd 匹配很容易落到母项目。
  const { call, readKey } = fixture(t)
  await call('POST', '/memory-evolve/api/memory/key', {
    workspaceId: WS_B,
    cwd: path.resolve('/proj'), // 故意给母项目的路径
    content: '应该进子项目',
  })
  assert.equal(readKey('bbbbbbbbbbbb').length, 1, 'workspaceId 说了算')
  assert.equal(readKey('aaaaaaaaaaaa').length, 0)
})

test('按 workspaceId 修改一条 KEY，时间戳与其余条目不受影响', async (t) => {
  const { call, readKey } = fixture(t)
  await call('POST', '/memory-evolve/api/memory/key', { workspaceId: WS_A, content: '原始规则' })
  await call('POST', '/memory-evolve/api/memory/key', { workspaceId: WS_A, content: '另一条规则' })
  const before = readKey('aaaaaaaaaaaa')
  assert.equal(before.length, 2)
  const target = before.find((e) => e.includes('原始规则'))
  const stamp = target.match(/^\[[^\]]+\]/)[0]

  const res = await call('POST', '/memory-evolve/api/memory/update', {
    workspaceId: WS_A, target: 'key', match: target, content: '改过之后的内容',
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))

  const after = readKey('aaaaaaaaaaaa')
  assert.equal(after.length, 2, '条数不变')
  const updated = after.find((e) => e.includes('改过之后的内容'))
  assert.ok(updated, '内容要更新')
  assert.ok(updated.startsWith(stamp), '时间戳要保留')
  assert.ok(after.some((e) => e.includes('另一条规则')), '别的条目不能被动到')
})

test('按 workspaceId 删除一条 KEY，只删这一条', async (t) => {
  const { call, readKey } = fixture(t)
  await call('POST', '/memory-evolve/api/memory/key', { workspaceId: WS_A, content: '要删掉的' })
  await call('POST', '/memory-evolve/api/memory/key', { workspaceId: WS_A, content: '要保留的' })
  const before = readKey('aaaaaaaaaaaa')
  const target = before.find((e) => e.includes('要删掉的'))

  const res = await call('POST', '/memory-evolve/api/memory/delete', {
    workspaceId: WS_A, target: 'key', match: target,
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const after = readKey('aaaaaaaaaaaa')
  assert.equal(after.length, 1)
  assert.match(after[0], /要保留的/)
})

test('既没有 workspaceId 也没有会话时，仍然明确报错而不是静默写错地方', async (t) => {
  const { call, readKey } = fixture(t)
  const res = await call('POST', '/memory-evolve/api/memory/key', { content: '没有目标' })
  assert.notEqual(res.status, 200)
  assert.equal(readKey('aaaaaaaaaaaa').length, 0)
  assert.equal(readKey('bbbbbbbbbbbb').length, 0)
})

test('未登记的工作区不会被当成有效目标', async (t) => {
  const { call, readKey } = fixture(t)
  const res = await call('POST', '/memory-evolve/api/memory/key', {
    workspaceId: 'ws-not-registered', content: '不该落地',
  })
  assert.notEqual(res.status, 200)
  assert.equal(readKey('aaaaaaaaaaaa').length, 0)
  assert.equal(readKey('bbbbbbbbbbbb').length, 0)
})
