import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  CONFIG_VERSION,
  cockpitConfigPath,
  isInsideDir,
  readCockpitConfig,
  resolveWorkspaceCreateAllowlist,
  writeCockpitConfig,
} from '../lib/config.js'
import { classifyWorkspaceRing, partitionRootsByRootDir, SHOW_OTHERS_LS_KEY } from '../lib/two-ring.js'
import zlib from 'node:zlib'
import { createCockpitHttpHandler, COCKPIT_API_PREFIX, extractToolsFromRegistry, collectHostTools } from '../lib/cockpit-http.js'

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-cockpit-test-'))
}

test('config.json 默认不存在，只含 version + rootDir，写入无 UTF-8 BOM', () => {
  const tmp = makeTempDir()
  try {
    const initial = readCockpitConfig(tmp)
    assert.equal(initial.exists, false)
    assert.equal(initial.version, CONFIG_VERSION)
    assert.equal(initial.rootDir, null)

    const rootDir = path.join(tmp, 'work-root')
    const saved = writeCockpitConfig({ rootDir }, tmp)
    assert.equal(saved.exists, true)
    assert.equal(saved.rootDir, path.resolve(rootDir))

    const file = cockpitConfigPath(tmp)
    const buf = fs.readFileSync(file)
    // 无 UTF-8 BOM (EF BB BF)
    assert.notDeepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf])

    const parsed = JSON.parse(buf.toString('utf8'))
    assert.deepEqual(Object.keys(parsed).sort(), ['rootDir', 'version'])
    assert.equal('showOthers' in parsed, false)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('config.json 拒绝相对路径', () => {
  const tmp = makeTempDir()
  try {
    assert.throws(() => writeCockpitConfig({ rootDir: 'relative/path' }, tmp), /绝对路径/)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('resolveWorkspaceCreateAllowlist：未设回退 homedir，已设只允许 rootDir', () => {
  const tmp = makeTempDir()
  try {
    const fallback = resolveWorkspaceCreateAllowlist(tmp)
    assert.equal(fallback.source, 'fallback')
    assert.deepEqual(fallback.roots, [os.homedir()])

    const rootDir = path.join(tmp, 'my-hub-root')
    writeCockpitConfig({ rootDir }, tmp)
    const configured = resolveWorkspaceCreateAllowlist(tmp)
    assert.equal(configured.source, 'config')
    assert.deepEqual(configured.roots, [path.resolve(rootDir)])

    assert.equal(isInsideDir(rootDir, path.join(rootDir, 'child')), true)
    assert.equal(isInsideDir(rootDir, path.join(tmp, 'my-hub-root-evil')), false)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('two-ring：按物理 path 分内圈主树与外圈独立项目，showOthers 仅过滤显示', () => {
  assert.equal(SHOW_OTHERS_LS_KEY, 'dtb-cockpit-show-others')
  const rootDir = path.join(os.tmpdir(), 'hub-root')
  const nodes = [
    { id: 'main-a', path: path.join(rootDir, 'projA'), parent: '' },
    { id: 'main-a-child', path: path.join(rootDir, 'projA', 'sub'), parent: 'main-a' },
    { id: 'scatter-1', path: path.join(os.tmpdir(), 'outside-1'), parent: '' },
    { id: 'orphan', path: path.join(os.tmpdir(), 'outside-2'), parent: 'deleted-parent' },
  ]

  const shown = partitionRootsByRootDir(nodes, rootDir, { showOthers: true })
  assert.deepEqual(shown.mainRoots, ['main-a'])
  assert.deepEqual(shown.otherRoots.sort(), ['orphan', 'scatter-1'])
  assert.equal(shown.visibleNodes.length, 4)

  const hidden = partitionRootsByRootDir(nodes, rootDir, { showOthers: false })
  assert.deepEqual(hidden.visibleNodes.map((n) => n.id).sort(), ['main-a', 'main-a-child'])

  assert.equal(classifyWorkspaceRing(path.join(rootDir, 'x'), rootDir), 'inner')
  assert.equal(classifyWorkspaceRing(path.join(os.tmpdir(), 'x'), rootDir), 'outer')
  assert.equal(classifyWorkspaceRing(path.join(rootDir, 'x'), null), 'outer')
})

test('cockpit-http：GET/POST /dsh-agent-cockpit/api/v1/config', async () => {
  const tmp = makeTempDir()
  const handler = createCockpitHttpHandler({ dshHome: tmp })

  function mockReqRes(method, url, body) {
    const req = {
      method,
      url,
      on(ev, cb) {
        if (ev === 'data' && body !== undefined) cb(Buffer.from(JSON.stringify(body), 'utf8'))
        if (ev === 'end') cb()
      },
      destroy() {},
    }
    let status = 0
    let text = ''
    const res = {
      writeHead(code) { status = code },
      end(chunk) { text = String(chunk || '') },
    }
    return { req, res, getStatus: () => status, getJson: () => JSON.parse(text) }
  }

  try {
    const g1 = mockReqRes('GET', COCKPIT_API_PREFIX + '/config')
    assert.equal(await handler(g1.req, g1.res), true)
    assert.equal(g1.getStatus(), 200)
    /* 全新安装：第一次 GET config 自动建示例中枢（rootDir）+ 示例母工作区 + 示例工作区 + README + 演示任务卡 */
    const sampleRoot = path.join(tmp, 'agent-cockpit', '示例中枢')
    const sampleParent = path.join(sampleRoot, '示例母工作区')
    const sampleWs = path.join(sampleParent, '示例工作区')
    assert.equal(g1.getJson().needsOnboarding, true, '首次安装应触发欢迎引导')
    assert.equal(g1.getJson().rootDir, path.resolve(sampleRoot))
    assert.equal(g1.getJson().sample.parentWorkspaceDir, sampleParent)
    assert.equal(g1.getJson().sample.workspaceDir, sampleWs)
    assert.ok(fs.existsSync(path.join(sampleParent, 'README.md')), '示例母工作区要有 README.md')
    assert.ok(fs.existsSync(path.join(sampleWs, 'README.md')), '示例工作区要有 README.md')
    assert.ok(fs.existsSync(path.join(sampleWs, '示例任务卡.md')), '示例工作区要有一张演示任务卡')
    assert.equal(JSON.parse(fs.readFileSync(cockpitConfigPath(tmp), 'utf8')).rootDir, path.resolve(sampleRoot))

    const g2 = mockReqRes('GET', COCKPIT_API_PREFIX + '/config')
    await handler(g2.req, g2.res)
    assert.equal(g2.getJson().needsOnboarding, false, '第二次读取不再触发欢迎引导')
    assert.equal(g2.getJson().rootDir, path.resolve(sampleRoot), '示例中枢已存在时不会重写 rootDir')
    assert.equal(g2.getJson().sample, undefined, '不会重复生成示例')

    const p1 = mockReqRes('POST', COCKPIT_API_PREFIX + '/config', { rootDir: tmp })
    assert.equal(await handler(p1.req, p1.res), true)
    assert.equal(p1.getStatus(), 200)
    assert.equal(p1.getJson().needsOnboarding, false)
    assert.equal(p1.getJson().rootDir, path.resolve(tmp))

    const miss = mockReqRes('GET', COCKPIT_API_PREFIX + '/unknown')
    assert.equal(await handler(miss.req, miss.res), false)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('首次 GET config 会把示例工作区交给宿主工作区注册回调（失败也不影响配置返回）', async () => {
  const tmp = makeTempDir()
  function mockReqRes(method, url, body) {
    const req = {
      method, url,
      on(ev, cb) {
        if (ev === 'data' && body !== undefined) cb(Buffer.from(JSON.stringify(body), 'utf8'))
        if (ev === 'end') cb()
      },
      destroy() {},
    }
    let status = 0, text = ''
    const res = { writeHead(code) { status = code }, end(chunk) { text = String(chunk || '') } }
    return { req, res, getStatus: () => status, getJson: () => JSON.parse(text) }
  }
  try {
    const calls = []
    let seq = 0
    const handler = createCockpitHttpHandler({
      dshHome: tmp,
      registerSampleWorkspace: async (workspaceDir, title) => {
        calls.push([workspaceDir, title])
        seq += 1
        return { workspaceId: 'ws-sample-' + seq }
      },
    })
    const g1 = mockReqRes('GET', COCKPIT_API_PREFIX + '/config')
    await handler(g1.req, g1.res)
    assert.equal(calls.length, 2, '应依次登记示例母工作区与示例工作区')
    assert.equal(calls[0][1], '示例母工作区')
    assert.ok(calls[0][0].endsWith(path.join('示例中枢', '示例母工作区')))
    assert.equal(calls[1][1], '示例工作区')
    assert.ok(calls[1][0].endsWith(path.join('示例中枢', '示例母工作区', '示例工作区')))
    assert.equal(g1.getJson().sample.parentWorkspaceId, 'ws-sample-1')
    assert.equal(g1.getJson().sample.workspaceId, 'ws-sample-2')

    /* 注册抛出也不影响配置接口正常返回 */
    const tmp2 = makeTempDir()
    const handler2 = createCockpitHttpHandler({
      dshHome: tmp2,
      registerSampleWorkspace: async () => { throw new Error('registry unavailable') },
    })
    const g2 = mockReqRes('GET', COCKPIT_API_PREFIX + '/config')
    await handler2(g2.req, g2.res)
    assert.equal(g2.getStatus(), 200)
    assert.ok(g2.getJson().rootDir.endsWith(path.join('agent-cockpit', '示例中枢')))
    fs.rmSync(tmp2, { recursive: true, force: true })
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('client.js 符合 DSH ModuleLoader 线格式：id 等于 package.json.name 且合并导出 board + memory', async () => {
  const vm = await import('node:vm')
  const pkgPath = path.resolve(import.meta.dirname, '..', 'package.json')
  const clientPath = path.resolve(import.meta.dirname, '..', 'client.js')
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  const code = fs.readFileSync(clientPath, 'utf8')

  const loaded = []
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(def) { loaded.push(def) },
      },
      addEventListener() {},
      removeEventListener() {},
    },
    document: {
      head: { appendChild() {} },
      createElement() { return { style: {}, setAttribute() {}, appendChild() {}, remove() {} } },
      getElementById() { return null },
      querySelector() { return null },
      querySelectorAll() { return [] },
    },
    localStorage: { getItem() { return null }, setItem() {}, removeItem() {} },
    navigator: { language: 'zh-CN' },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    Promise,
    Math,
    Date,
    JSON,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    Error,
    Number,
    String,
    Boolean,
  }
  sandbox.globalThis = sandbox
  sandbox.self = sandbox

  vm.runInNewContext(code, sandbox, { filename: 'dsh-agent-cockpit/client.js' })
  assert.equal(loaded.length, 1, '顶层应精确调用一次 window.__ModuleLoader__.load')
  assert.equal(loaded[0].id, pkg.name, 'ModuleLoader id 必须与 package.json.name 严格一致')
  assert.equal(typeof loaded[0].factory, 'function')

  const fakeReact = {
    createElement() { return null },
    Fragment: Symbol('Fragment'),
    useState(v) { return [typeof v === 'function' ? v() : v, () => {}] },
    useEffect() {},
    useRef(v) { return { current: v } },
    useCallback(fn) { return fn },
    useMemo(fn) { return fn() },
    memo(c) { return c },
  }
  const fakeRequire = (id) => {
    if (id === 'react') return fakeReact
    if (id === 'react/jsx-runtime') return { jsx() { return null }, jsxs() { return null }, Fragment: fakeReact.Fragment }
    if (id === 'react-dom' || id === 'react-dom/client') return { createPortal() { return null } }
    return {}
  }

  const exported = loaded[0].factory(fakeRequire)
  assert.equal(typeof exported.apply, 'function', '必须导出合并后的 apply 函数')
  assert.equal(Array.isArray(exported.inject), true)
  assert.equal(typeof exported.zh, 'object')
  assert.equal(typeof exported.en, 'object')
})

test('cockpit-http：create-subfolder 安全建子目录与 pick-folder 起始目录透传', async () => {
  const tmp = makeTempDir()
  let receivedInit = ''
  const handler = createCockpitHttpHandler({
    dshHome: tmp,
    pickFolder: async (initDir) => {
      receivedInit = initDir
      return path.join(initDir || tmp, '已选中文子目录')
    },
  })

  function mockReqRes(method, url, body) {
    const req = {
      method,
      url,
      on(ev, cb) {
        if (ev === 'data' && body !== undefined) cb(Buffer.from(JSON.stringify(body), 'utf8'))
        if (ev === 'end') cb()
      },
      destroy() {},
    }
    let status = 0
    let text = ''
    const res = {
      writeHead(code) { status = code },
      end(chunk) { text = String(chunk || '') },
    }
    return { req, res, getStatus: () => status, getJson: () => JSON.parse(text) }
  }

  try {
    const parent = path.join(tmp, '科研')
    fs.mkdirSync(parent, { recursive: true })

    // 1. 合法子文件夹创建
    const c1 = mockReqRes('POST', COCKPIT_API_PREFIX + '/create-subfolder', { parentDir: parent, name: '新课题_2026' })
    assert.equal(await handler(c1.req, c1.res), true)
    assert.equal(c1.getStatus(), 200)
    assert.equal(c1.getJson().ok, true)
    assert.equal(fs.existsSync(path.join(parent, '新课题_2026')), true)

    // 2. 拒绝路径穿越/非法字符
    const bad = mockReqRes('POST', COCKPIT_API_PREFIX + '/create-subfolder', { parentDir: parent, name: '../escape' })
    assert.equal(await handler(bad.req, bad.res), true)
    assert.equal(bad.getStatus(), 400)
    assert.equal(bad.getJson().ok, false)

    // 3. pick-folder 透传 initialDir
    const p1 = mockReqRes('POST', COCKPIT_API_PREFIX + '/pick-folder', { initialDir: parent })
    assert.equal(await handler(p1.req, p1.res), true)
    assert.equal(p1.getStatus(), 200)
    assert.equal(receivedInit, parent)
    assert.equal(p1.getJson().path, path.join(parent, '已选中文子目录'))

    // 4. list-subfolders 返回非隐藏子目录并跳过 .git / node_modules
    fs.mkdirSync(path.join(parent, '.git'), { recursive: true })
    fs.mkdirSync(path.join(parent, 'node_modules'), { recursive: true })
    fs.mkdirSync(path.join(parent, '已有项目A'), { recursive: true })
    const l1 = mockReqRes('POST', COCKPIT_API_PREFIX + '/list-subfolders', { dir: parent })
    assert.equal(await handler(l1.req, l1.res), true)
    assert.equal(l1.getStatus(), 200)
    const names = l1.getJson().folders.map((f) => f.name)
    assert.deepEqual(names, ['新课题_2026', '已有项目A'])
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('cockpit-http：GET /tools 读取宿主已注册工具清单并去重排序', async () => {
  const fakeSubReg = new Map([
    ['wechat_send', { name: 'wechat_send', description: '发送微信', execute() {} }],
    ['hub_recent_tasks', { name: 'hub_recent_tasks', description: '近期任务', execute() {} }],
  ])
  const fakeToolsSvc = {
    list() {
      return [
        { name: 'read_file', description: '读取文件', execute() {} },
        { name: 'hub_recent_tasks', description: '重复项应去重', execute() {} },
      ]
    },
    included: [fakeSubReg],
  }
  const extracted = extractToolsFromRegistry(fakeToolsSvc)
  assert.deepEqual(extracted.map((t) => t.name), ['hub_recent_tasks', 'read_file', 'wechat_send'])

  const tmp = makeTempDir()
  try {
    const handler = createCockpitHttpHandler({
      dshHome: tmp,
      getTools: () => extractToolsFromRegistry(fakeToolsSvc),
    })
    let status = 0
    let text = ''
    const ok = await handler(
      { method: 'GET', url: COCKPIT_API_PREFIX + '/tools', on() {}, destroy() {} },
      { writeHead(code) { status = code }, end(chunk) { text = String(chunk || '') } },
    )
    assert.equal(ok, true)
    assert.equal(status, 200)
    const body = JSON.parse(text)
    assert.equal(body.ok, true)
    assert.equal(body.count, 3)
    assert.deepEqual(body.tools.map((t) => t.name), ['hub_recent_tasks', 'read_file', 'wechat_send'])

    // 验证 agents.list() + session.v4.jsonl.zstd request/header 双重回退提取
    if (typeof zlib.zstdCompressSync === 'function') {
      const zDir = path.join(tmp, 'sessions', '--demo--', 'session-demo')
      fs.mkdirSync(zDir, { recursive: true })
      const hdrLine = JSON.stringify({
        event: {
          type: 'request/header',
          data: {
            header: {
              tools: [
                { name: 'pwsh', description: '运行命令' },
                { name: 'memory', description: '记忆读写' },
                { name: 'r_run', description: '执行 R 代码' },
              ],
            },
          },
        },
      }) + '\n'
      fs.writeFileSync(path.join(zDir, 'session.v4.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(hdrLine, 'utf8')))
      const fromAll = collectHostTools({
        toolsSvc: {},
        agentsSvc: {
          list() {
            return [{ session: { requestHeader() { return { tools: [{ name: 'wechat_recent_messages' }] } } } }]
          },
        },
        dshHome: tmp,
      })
      assert.deepEqual(
        fromAll.map((t) => t.name),
        ['memory', 'pwsh', 'r_run', 'wechat_recent_messages'],
      )
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('memoryEnabled 配置持久化与 HTTP 实时切换回调', async () => {
  const tmp = makeTempDir()
  const liveEvents = []
  const handler = createCockpitHttpHandler({
    dshHome: tmp,
    onConfigChange: (saved, patch) => {
      liveEvents.push({ memoryEnabled: saved.memoryEnabled, patch })
      return true
    },
  })

  function mockReqRes(method, url, body) {
    const req = {
      method,
      url,
      on(ev, cb) {
        if (ev === 'data' && body !== undefined) cb(Buffer.from(JSON.stringify(body), 'utf8'))
        if (ev === 'end') cb()
      },
      destroy() {},
    }
    let status = 0
    let text = ''
    const res = {
      writeHead(code) { status = code },
      end(chunk) { text = String(chunk || '') },
    }
    return { req, res, getStatus: () => status, getJson: () => JSON.parse(text) }
  }

  try {
    // 默认启用
    assert.equal(readCockpitConfig(tmp).memoryEnabled, true)

    // GET 返回 memoryEnabled: true
    const g1 = mockReqRes('GET', COCKPIT_API_PREFIX + '/config')
    await handler(g1.req, g1.res)
    assert.equal(g1.getStatus(), 200)
    assert.equal(g1.getJson().memoryEnabled, true)

    // POST 停用内置记忆插件
    const pOff = mockReqRes('POST', COCKPIT_API_PREFIX + '/config', { memoryEnabled: false })
    await handler(pOff.req, pOff.res)
    assert.equal(pOff.getStatus(), 200)
    assert.equal(pOff.getJson().memoryEnabled, false)
    assert.equal(pOff.getJson().appliedLive, true)
    assert.equal(readCockpitConfig(tmp).memoryEnabled, false)
    assert.equal(JSON.parse(fs.readFileSync(cockpitConfigPath(tmp), 'utf8')).memoryEnabled, false)
    assert.equal(liveEvents.length, 1)
    assert.equal(liveEvents[0].memoryEnabled, false)

    // 非布尔值应返回 400
    const pBad = mockReqRes('POST', COCKPIT_API_PREFIX + '/config', { memoryEnabled: 'no' })
    await handler(pBad.req, pBad.res)
    assert.equal(pBad.getStatus(), 400)

    // POST 重新启用内置记忆插件
    const pOn = mockReqRes('POST', COCKPIT_API_PREFIX + '/config', { memoryEnabled: true })
    await handler(pOn.req, pOn.res)
    assert.equal(pOn.getStatus(), 200)
    assert.equal(pOn.getJson().memoryEnabled, true)
    assert.equal(readCockpitConfig(tmp).memoryEnabled, true)
    assert.equal('memoryEnabled' in JSON.parse(fs.readFileSync(cockpitConfigPath(tmp), 'utf8')), false)
    assert.equal(liveEvents.length, 2)
    assert.equal(liveEvents[1].memoryEnabled, true)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('client.js：memoryEnabled=false 时跳过内置记忆子客户端，切换事件可实时挂载与卸载', async () => {
  const vm = await import('node:vm')
  const clientPath = path.resolve(import.meta.dirname, '..', 'client.js')
  const code = fs.readFileSync(clientPath, 'utf8')

  const loaded = []
  const listeners = new Map()
  const fetchCalls = []
  const registeredSlots = new Map()
  const addedStyles = []

  const sandbox = {
    window: {
      __ModuleLoader__: { load(def) { loaded.push(def) } },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type).add(fn)
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn)
      },
    },
    document: {
      head: {
        appendChild(el) { addedStyles.push(el) },
      },
      createElement(tag) {
        const el = {
          tagName: String(tag || '').toUpperCase(),
          dataset: {},
          style: {},
          textContent: '',
          removed: false,
          setAttribute() {},
          appendChild() {},
          remove() { el.removed = true },
        }
        return el
      },
      getElementById() { return null },
      querySelector() { return null },
      querySelectorAll() { return [] },
    },
    fetch(url) {
      fetchCalls.push(String(url))
      if (String(url).includes('/dsh-agent-cockpit/api/v1/config')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ ok: true, memoryEnabled: false }),
        })
      }
      if (String(url).includes('/memory-evolve/api/config')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ config: { memoryTabEnabled: true, syncEnabled: false } }),
        })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    },
    localStorage: { getItem() { return null }, setItem() {}, removeItem() {} },
    navigator: { language: 'zh-CN' },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    Promise,
    Math,
    Date,
    JSON,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    Error,
    Number,
    String,
    Boolean,
  }
  sandbox.globalThis = sandbox
  sandbox.self = sandbox

  vm.runInNewContext(code, sandbox, { filename: 'dsh-agent-cockpit/client.js' })
  const fakeReact = {
    createElement() { return null },
    Fragment: Symbol('Fragment'),
    useState(v) { return [typeof v === 'function' ? v() : v, () => {}] },
    useEffect() {},
    useRef(v) { return { current: v } },
    useCallback(fn) { return fn },
    useMemo(fn) { return fn() },
    memo(c) { return c },
  }
  const fakeRequire = (id) => {
    if (id === 'react') return fakeReact
    if (id === 'react/jsx-runtime') return { jsx() { return null }, jsxs() { return null }, Fragment: fakeReact.Fragment }
    if (id === 'react-dom' || id === 'react-dom/client') return { createPortal() { return null } }
    return {}
  }

  const exported = loaded[0].factory(fakeRequire)
  const parentDisposers = []
  const ctx = {
    get() { return null },
    effect(fn) {
      const d = fn()
      if (typeof d === 'function') parentDisposers.push(d)
      return () => { if (typeof d === 'function') d() }
    },
    locale: {
      bind() { return (k) => k },
      register() { return () => {} },
    },
    slots: {
      inject(_name, fn) { return fn() },
      register(meta) {
        registeredSlots.set(meta.id, true)
        return () => { registeredSlots.delete(meta.id) }
      },
    },
    layout: {},
    sidebar: {},
    conversation: {},
    sessions: {},
  }

  exported.apply(ctx)
  await new Promise((r) => setTimeout(r, 30))

  // 停用态：不得请求 /memory-evolve/api/config，也不得注册内置记忆 Tab
  assert.equal(fetchCalls.some((u) => u.includes('/dsh-agent-cockpit/api/v1/config')), true)
  assert.equal(fetchCalls.some((u) => u.includes('/memory-evolve/api/config')), false)
  assert.equal(registeredSlots.has('memory-files'), false)

  // 运行中触发启用事件 → 应即时挂载内置记忆子客户端并注册 Tab
  for (const fn of listeners.get('dsh-agent-cockpit:settings-change') || []) {
    fn({ detail: { memoryEnabled: true } })
  }
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(fetchCalls.some((u) => u.includes('/memory-evolve/api/config')), true)
  assert.equal(registeredSlots.has('memory-files'), true)

  // 运行中再次触发停用事件 → 应即时卸载 Tab 与样式
  for (const fn of listeners.get('dsh-agent-cockpit:settings-change') || []) {
    fn({ detail: { memoryEnabled: false } })
  }
  assert.equal(registeredSlots.has('memory-files'), false)
  const memStyle = addedStyles.find((s) => s.dataset && s.dataset.memoryEvolveCss === '1')
  assert.ok(memStyle && memStyle.removed === true, '卸载时应移除内置记忆样式表')

  while (parentDisposers.length > 0) parentDisposers.pop()()
})

test('cockpit-http：optional-plugins/message-hub 安装检测与白名单一键安装', async () => {
  const dir = makeTempDir()
  const invokeHttp = async (handler, method, url, body) => {
    const raw = body !== undefined ? JSON.stringify(body) : ''
    const req = {
      method,
      url,
      on(ev, fn) {
        if (ev === 'data' && raw) fn(Buffer.from(raw, 'utf8'))
        if (ev === 'end') fn()
      },
      destroy() {},
    }
    let status = 0
    let text = ''
    const res = {
      writeHead(code) { status = code },
      end(chunk) { text = String(chunk || '') },
    }
    await handler(req, res)
    return { status, json: JSON.parse(text) }
  }
  try {
    const desktopDir = path.join(dir, 'profiles', 'desktop')
    fs.mkdirSync(desktopDir, { recursive: true })
    fs.writeFileSync(path.join(desktopDir, 'package.json'), JSON.stringify({
      name: 'dsh-profile-desktop',
      dependencies: {},
      dsh: { profile: { bundles: [] } },
    }), 'utf8')

    const installedCalls = []
    const handler = createCockpitHttpHandler({
      dshHome: dir,
      optionalPlugins: {
        getStatus: () => ({ canOneClickInstall: true, install: { running: false, step: '', ok: null, error: '', needsRestart: false } }),
        install: (meta) => {
          installedCalls.push(meta.spec)
          return { ok: true, started: true, canOneClickInstall: true, install: { running: true, step: '安装中…', ok: null, error: '', needsRestart: false } }
        },
      },
    })

    const r1 = await invokeHttp(handler, 'GET', '/dsh-agent-cockpit/api/v1/optional-plugins/message-hub')
    assert.equal(r1.status, 200)
    assert.equal(r1.json.ok, true)
    assert.equal(r1.json.installed, false)
    assert.equal(r1.json.canOneClickInstall, true)
    assert.equal(r1.json.spec, 'github:sssjjy/dsh-message-hub')

    // 即使前端传入恶意 spec，也必须忽略并只安装白名单 dsh-message-hub
    const r2 = await invokeHttp(handler, 'POST', '/dsh-agent-cockpit/api/v1/optional-plugins/message-hub', { spec: 'github:evil/pkg' })
    assert.equal(r2.status, 200)
    assert.equal(r2.json.ok, true)
    assert.deepEqual(installedCalls, ['github:sssjjy/dsh-message-hub'])

    // 写入 dsh-message-hub 后应被识别为已安装
    fs.writeFileSync(path.join(desktopDir, 'package.json'), JSON.stringify({
      name: 'dsh-profile-desktop',
      dependencies: { 'dsh-message-hub': 'github:sssjjy/dsh-message-hub' },
      dsh: { profile: { bundles: ['dsh-message-hub'] } },
    }), 'utf8')
    const r3 = await invokeHttp(handler, 'GET', '/dsh-agent-cockpit/api/v1/optional-plugins/message-hub')
    assert.equal(r3.json.installed, true)
    assert.equal(r3.json.installedName, 'dsh-message-hub')
    assert.equal(r3.json.isLegacy, false)

    // 无 pluginManager 时应干净降级返回提示
    const fallbackHandler = createCockpitHttpHandler({ dshHome: dir })
    const r4 = await invokeHttp(fallbackHandler, 'POST', '/dsh-agent-cockpit/api/v1/optional-plugins/message-hub')
    assert.equal(r4.status, 200)
    assert.equal(r4.json.ok, false)
    assert.equal(r4.json.canOneClickInstall, false)
    assert.equal(r4.json.spec, 'github:sssjjy/dsh-message-hub')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cockpit-http：/speech/status 与 /speech/transcribe 复用宿主 speechToText 并优雅降级', async () => {
  const dir = makeTempDir()
  async function invokeSpeech(handler, method, url, payload, contentType = 'application/json') {
    const buf = payload == null
      ? null
      : (Buffer.isBuffer(payload) ? payload : Buffer.from(JSON.stringify(payload), 'utf8'))
    const req = {
      method,
      url,
      headers: { 'content-type': contentType },
      on(ev, fn) {
        if (ev === 'data' && buf) fn(buf)
        if (ev === 'end') fn()
      },
      off() {},
      destroy() {},
    }
    let status = 0
    let text = ''
    const res = {
      writableEnded: false,
      writeHead(code) { status = code },
      end(chunk) { this.writableEnded = true; text = String(chunk || '') },
    }
    await handler(req, res)
    return { status, json: JSON.parse(text) }
  }
  try {
    // 1) 未启用官方语音输入服务时：状态返回 available=false，转写返回 503 提示
    const noSpeechHandler = createCockpitHttpHandler({ dshHome: dir, speech: { getService: () => null } })
    const s0 = await invokeSpeech(noSpeechHandler, 'GET', '/dsh-agent-cockpit/api/v1/speech/status')
    assert.equal(s0.status, 200)
    assert.equal(s0.json.available, false)
    assert.equal(s0.json.ready, false)

    const t0 = await invokeSpeech(noSpeechHandler, 'POST', '/dsh-agent-cockpit/api/v1/speech/transcribe', { audioBase64: 'AAAA' })
    assert.equal(t0.status, 503)
    assert.equal(t0.json.code, 'SPEECH_UNAVAILABLE')

    // 2) 启用官方语音服务且就绪时：校验 WAV 并返回识别文本（二进制 audio/wav + JSON base64 均通过）
    const wav = Buffer.alloc(64)
    wav.write('RIFF', 0, 'ascii')
    wav.writeUInt32LE(56, 4)
    wav.write('WAVE', 8, 'ascii')
    wav.write('fmt ', 12, 'ascii')
    wav.write('data', 36, 'ascii')
    let capturedBytes = 0
    const mockSvc = {
      snapshot: () => ({
        defaultProviderId: 'sensevoice-local',
        providers: [{ id: 'sensevoice-local', preparation: { phase: 'ready' } }],
      }),
      resolve: ({ audio, language, providerId }) => ({ audio, language, providerId }),
      transcribe: async (spec) => {
        capturedBytes = spec.audio.length
        return { text: '测试语音识别成功', audioSeconds: 1.2, inferenceSeconds: 0.15 }
      },
    }
    const speechHandler = createCockpitHttpHandler({ dshHome: dir, speech: { getService: () => mockSvc } })
    const s1 = await invokeSpeech(speechHandler, 'GET', '/dsh-agent-cockpit/api/v1/speech/status')
    assert.equal(s1.status, 200)
    assert.equal(s1.json.available, true)
    assert.equal(s1.json.ready, true)
    assert.equal(s1.json.providerId, 'sensevoice-local')

    // 二进制 audio/wav 方式（前端实际调用路径）
    const tBin = await invokeSpeech(speechHandler, 'POST', '/dsh-agent-cockpit/api/v1/speech/transcribe', wav, 'audio/wav')
    assert.equal(tBin.status, 200)
    assert.equal(tBin.json.ok, true)
    assert.equal(tBin.json.text, '测试语音识别成功')
    assert.equal(capturedBytes, 64)

    // JSON base64 方式
    const t1 = await invokeSpeech(speechHandler, 'POST', '/dsh-agent-cockpit/api/v1/speech/transcribe', {
      audioBase64: wav.toString('base64'),
    })
    assert.equal(t1.status, 200)
    assert.equal(t1.json.ok, true)
    assert.equal(t1.json.text, '测试语音识别成功')

    // 非法非 WAV 数据应返回 400
    const bad = await invokeSpeech(speechHandler, 'POST', '/dsh-agent-cockpit/api/v1/speech/transcribe', {
      audioBase64: Buffer.from('not-a-wav-file-at-all-012345678901234567890123456789').toString('base64'),
    })
    assert.equal(bad.status, 400)
    assert.equal(bad.json.ok, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
