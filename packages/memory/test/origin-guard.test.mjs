import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { installApi } from '../lib/api.js'
import { SuggestionQueue, MemoryStore, ArchiveStore } from '../lib/store.js'

/**
 * 同源校验（sameOriginGuard）：只保护 POST /memory-evolve/api/update。
 *
 * 背景：DSH 桌面端把 UI 装在 `dsh-app://app` 自定义 scheme 下，页面请求经
 * 主进程 forwardWebRequest 转发，而那个函数**主动删除 origin 头**（它自己
 * 已用 `origin !== 'dsh-app://app'` 拦过跨站）。于是桌面端点「检查更新/
 * 更新」必然报「缺少 Origin 头」。
 *
 * 修法：Origin 缺失时用 Referer 兜底——桌面端页面（dsh-app://app/ 前缀）
 * 或与 Host 同源即放行。这里把每条分支都钉住，防止以后放宽成「缺 Origin
 * 一律放行」（那会让任意本地脚本都能触发 git 写操作）。
 */

const HOST = '127.0.0.1:13382'
const UPDATE = '/memory-evolve/api/update'

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'origin-guard-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  process.env.DSH_HOME = home
  const memDir = path.join(home, 'memories')
  fs.mkdirSync(memDir, { recursive: true })

  let handler = null
  /** 记录 updateOps 被调用的次数：守卫拒绝时不该走到这里。 */
  const calls = { update: 0 }
  installApi(
    { effect: (fn) => fn(), webServer: { register: ({ handler: h }) => { handler = h; return () => {} } } },
    {
      store: new MemoryStore(memDir),
      archive: new ArchiveStore(memDir),
      queue: new SuggestionQueue(path.join(memDir, 'SUGGESTIONS.jsonl')),
      getRuntime: () => ({ todoEnabled: true }),
      updateRuntime: () => ({}),
      config: { memoryDir: memDir },
      resolveCwd: () => null,
      updateOps: {
        update: async (tag) => {
          calls.update++
          return { ok: true, tag: tag || 'v1', sha: 'abc1234', releaseNotes: '', restartRequired: true }
        },
      },
    },
  )
  assert.ok(handler, 'handler 应已注册')

  /** 发一个 POST，headers 由调用方给定。 */
  function post(url, body, headers) {
    return new Promise((resolve) => {
      const req = {
        method: 'POST', url, socket: {},
        headers: { host: HOST, 'content-type': 'application/json', ...headers },
        [Symbol.asyncIterator]: async function* () {
          if (body !== undefined) yield Buffer.from(JSON.stringify(body))
        },
      }
      const res = {
        writeHead(status) { this.status = status },
        end(text) { resolve({ status: this.status, body: text ? JSON.parse(text) : null }) },
      }
      handler(req, res)
    })
  }
  return { post, calls }
}

test('桌面端转发后没有 Origin，但 Referer 是 dsh-app://app/ —— 放行', async (t) => {
  const { post, calls } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, { referer: 'dsh-app://app/' })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(res.body.ok, true)
  assert.equal(calls.update, 1, '守卫放行后应真的执行更新')
})

test('桌面端 Referer 带路径（dsh-app://app/index.html）也放行', async (t) => {
  const { post } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, { referer: 'dsh-app://app/index.html' })
  assert.equal(res.status, 200, JSON.stringify(res.body))
})

test('http 部署：没有 Origin 但 Referer 与 Host 同源 —— 放行', async (t) => {
  const { post } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, { referer: `http://${HOST}/` })
  assert.equal(res.status, 200, JSON.stringify(res.body))
})

test('Origin 与 Host 一致（正常浏览器同源）—— 放行', async (t) => {
  const { post } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, { origin: `http://${HOST}` })
  assert.equal(res.status, 200, JSON.stringify(res.body))
})

test('Origin 直接是 dsh-app://app（不删 Origin 的桌面端版本）—— 放行', async (t) => {
  const { post } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, { origin: 'dsh-app://app' })
  assert.equal(res.status, 200, JSON.stringify(res.body))
})

test('既没有 Origin 也没有 Referer（curl / 无头脚本）—— 仍然拒绝', async (t) => {
  const { post, calls } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, {})
  assert.equal(res.status, 400)
  assert.match(res.body.error, /缺少 Origin 头/)
  assert.equal(calls.update, 0, '被拒绝时绝不能执行更新')
})

test('Referer 是外部站点（跨站伪造尝试）—— 拒绝', async (t) => {
  const { post, calls } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, { referer: 'https://evil.example.com/' })
  assert.equal(res.status, 400)
  assert.match(res.body.error, /缺少 Origin 头/)
  assert.equal(calls.update, 0)
})

test('Referer 是另一个本地端口（非同源）—— 拒绝', async (t) => {
  const { post, calls } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, { referer: 'http://127.0.0.1:9999/' })
  assert.equal(res.status, 400)
  assert.match(res.body.error, /缺少 Origin 头/)
  assert.equal(calls.update, 0)
})

test('Origin 与 Host 不一致（跨站）—— 拒绝', async (t) => {
  const { post, calls } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, { origin: 'http://evil.example.com' })
  assert.equal(res.status, 400)
  assert.match(res.body.error, /跨站请求已拒绝/)
  assert.equal(calls.update, 0)
})

test('Referer 不是合法 URL —— 拒绝而不是抛异常', async (t) => {
  const { post } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, { referer: 'not-a-url' })
  assert.equal(res.status, 400)
  assert.match(res.body.error, /缺少 Origin 头/)
})

test('放行后仍然校验 JSON 体：body 是数组要拒绝', async (t) => {
  const { post } = fixture(t)
  const res = await post(UPDATE, ['v1'], { referer: 'dsh-app://app/' })
  assert.equal(res.status, 400)
  assert.match(res.body.error, /JSON 对象/)
})

test('Content-Type 不是 application/json —— 先被拦，与 Origin 无关', async (t) => {
  const { post, calls } = fixture(t)
  const res = await post(UPDATE, { expectedTag: 'v1' }, {
    referer: 'dsh-app://app/', 'content-type': 'text/plain',
  })
  assert.equal(res.status, 400)
  assert.match(res.body.error, /application\/json/)
  assert.equal(calls.update, 0)
})
