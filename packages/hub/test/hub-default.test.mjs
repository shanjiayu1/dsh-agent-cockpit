import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import test from 'node:test'
import vm from 'node:vm'
import { apply } from '../../dsh-my-taskboard/index.js'

function mount() {
  const routes = new Map()
  apply({ get: name => name === 'webServer' ? { register: route => { routes.set(route.path, route.handler) } } : undefined, effect() {}, logger: { warn() {} } })
  return routes
}

async function call(handler, url, host, method = 'GET') {
  let body, status
  await handler({ url, method, headers: { host } }, { writeHead(value) { status = value }, end(value) { body = JSON.parse(value) } })
  return { status, ...body }
}

test('看板默认 hub，带端口的本机中枢探活正常，旧写入口拒绝双写', async t => {
  const previous = process.env.DSH_TASKBOARD_SOURCE
  delete process.env.DSH_TASKBOARD_SOURCE
  t.after(() => { if (previous === undefined) delete process.env.DSH_TASKBOARD_SOURCE; else process.env.DSH_TASKBOARD_SOURCE = previous })
  const server = http.createServer((req, res) => {
    assert.equal(req.url, '/dsh-super-hub/api/v1/projects')
    res.end('{"ok":true,"projects":[]}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const host = '127.0.0.1:' + server.address().port
  const routes = mount()
  const result = await call(routes.get('/dsh-my-taskboard/source'), '/dsh-my-taskboard/source', host)
  assert.equal(result.mode, 'hub')
  assert.equal(result.configured, 'hub')
  assert.equal(result.hubReachable, true)
  assert.equal(result.readOnly, false)
  const rejected = await call(routes.get('/dsh-my-taskboard/board'), '/dsh-my-taskboard/board', host, 'POST')
  assert.equal(rejected.status, 409)
  assert.equal(rejected.code, 'HUB_READ_ONLY')
  const legacy = await call(routes.get('/dsh-my-taskboard/source'), '/dsh-my-taskboard/source?boardSource=legacy', host)
  assert.equal(legacy.mode, 'legacy')
})

test('中枢探活失败保持 hub 只读，环境变量仍可显式恢复 legacy', async t => {
  const previous = process.env.DSH_TASKBOARD_SOURCE
  delete process.env.DSH_TASKBOARD_SOURCE
  t.after(() => { if (previous === undefined) delete process.env.DSH_TASKBOARD_SOURCE; else process.env.DSH_TASKBOARD_SOURCE = previous })
  const routes = mount()
  const result = await call(routes.get('/dsh-my-taskboard/source'), '/dsh-my-taskboard/source', '127.0.0.1:0')
  assert.equal(result.mode, 'hub')
  assert.equal(result.readOnly, true)
  process.env.DSH_TASKBOARD_SOURCE = 'legacy'
  const legacy = await call(routes.get('/dsh-my-taskboard/source'), '/dsh-my-taskboard/source', '127.0.0.1:0')
  assert.equal(legacy.mode, 'legacy')
  assert.equal(legacy.readOnly, false)
})

test('客户端探测断网、404 或无效响应时保持 hub 只读，不静默回旧库', async () => {
  const source = fs.readFileSync(new URL('../../dsh-my-taskboard/client.js', import.meta.url), 'utf8')
  const start = source.indexOf('    function detectSource()')
  const end = source.indexOf('    /* ── 入口层', start)
  for (const fetch of [async () => { throw new Error('offline') }, async () => ({ ok: false }), async () => ({ ok: true, json: async () => ({}) })]) {
    const state = { mode: 'hub', configured: 'hub' }
    const context = vm.createContext({ fetch, hubState: state, SOURCE_OVERRIDE: '', SOURCE_ROUTE: '/source', routeWithSource: value => value })
    vm.runInContext(source.slice(start, end), context)
    await context.detectSource()
    assert.equal(state.mode, 'hub')
    assert.equal(state.readOnly, true)
  }
})
