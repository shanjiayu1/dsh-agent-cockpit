/* 回归：侧栏会话树必须能用真实数据渲染出来，不许抛错。
 *
 * 背景（本仓库踩过的坑）：模板里引用一个闭包里不存在的变量，语法检查与纯函数
 * 测试都发现不了，真机上整块变成错误边界。这个文件把插件真跑一遍、真渲染一次。
 *
 * 另外守两件事：
 *   ① 注册口径：必须注册到 sidebar.workspaces，且 priority 比原生小（-1）；
 *   ② 不许在渲染里碰 role="dialog"（会被玻璃插件刷实底）。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const raw = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const marker = '    return {\n      inject: ['
const idx = raw.indexOf(marker)
assert.ok(idx > 0, '应能找到 factory 的 return 块')
const instrumented = raw.slice(0, idx) +
  '    window.__TB__ = { SessionTreeBrowser: SessionTreeBrowser, sessionTreeModel: sessionTreeModel }\n' +
  raw.slice(idx)

function el(tag) {
  const node = {
    tagName: String(tag || 'div').toUpperCase(), style: {}, dataset: {}, children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false } },
    setAttribute() {}, getAttribute() { return null }, removeAttribute() {}, hasAttribute() { return false },
    appendChild(c) { node.children.push(c); return c }, removeChild() {}, insertBefore(c) { return c }, remove() {},
    addEventListener() {}, removeEventListener() {},
    querySelector() { return null }, querySelectorAll() { return [] },
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } },
    focus() {}, blur() {}, click() {}, closest() { return null }, contains() { return false },
    cloneNode() { return el(tag) },
    set innerHTML(v) {}, get innerHTML() { return '' },
    set textContent(v) {}, get textContent() { return '' }
  }
  return node
}

const store = {}
const localStorageMock = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v) },
  removeItem: (k) => { delete store[k] },
  key: (i) => Object.keys(store)[i] || null,
  get length() { return Object.keys(store).length }
}

const sandbox = { console: { log() {}, warn() {}, error() {}, info() {}, debug() {} } }
Object.assign(sandbox, {
  globalThis: sandbox, window: sandbox, self: sandbox,
  setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
  requestAnimationFrame: () => 0, cancelAnimationFrame() {}, queueMicrotask() {},
  performance: { now: () => Date.now() },
  fetch: () => new Promise(() => {}), structuredClone: (v) => v,
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  MutationObserver: function () { return { observe() {}, disconnect() {} } },
  ResizeObserver: function () { return { observe() {}, disconnect() {} } },
  AbortController: function () { return { signal: {}, abort() {} } },
  addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true },
  innerWidth: 1440, innerHeight: 900, devicePixelRatio: 1,
  localStorage: localStorageMock, sessionStorage: localStorageMock,
  navigator: { userAgent: 'node', language: 'zh-CN' }, location: { href: 'http://localhost/', origin: 'http://localhost' },
  document: {
    createElement: el, createElementNS: (ns, t) => el(t), createTextNode: (t) => ({ nodeType: 3, textContent: t }),
    createComment: () => ({ nodeType: 8 }), createDocumentFragment: () => el('fragment'),
    head: el('head'), body: el('body'), documentElement: el('html'),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}, execCommand() { return true },
    set activeElement(v) {}, get activeElement() { return el('body') }
  }
})
let captured = null
sandbox.__ModuleLoader__ = { load: (mod) => { captured = mod } }
sandbox.module = { exports: {} }
sandbox.exports = sandbox.module.exports
vm.createContext(sandbox)
vm.runInContext(instrumented, sandbox, { filename: 'client-instrumented.js' })

/* —— 极简 hook 运行时：每次渲染都从头跑（本组件没有跨渲染状态依赖） —— */
let hookQueue = []
let hookIndex = 0
const effects = []
const React = {
  createElement(type) {
    return { $$typeof: 'element', type, props: arguments[1] || {}, children: Array.prototype.slice.call(arguments, 2) }
  },
  Fragment: Symbol('Fragment'),
  useState(init) {
    const i = hookIndex++
    if (hookQueue[i] === undefined) hookQueue[i] = { value: typeof init === 'function' ? init() : init }
    const slot = hookQueue[i]
    return [slot.value, (v) => { slot.value = typeof v === 'function' ? v(slot.value) : v }]
  },
  useEffect(fn) { hookIndex++; effects.push(fn) },
  useLayoutEffect(fn) { hookIndex++; effects.push(fn) },
  useRef(v) { const i = hookIndex++; if (hookQueue[i] === undefined) hookQueue[i] = { current: v }; return hookQueue[i] },
  useCallback(fn) { hookIndex++; return fn },
  useMemo(fn) { hookIndex++; return fn() },
  memo: (c) => c, forwardRef: (c) => c,
  createContext: (v) => ({ Provider: null, Consumer: null, _currentValue: v }),
  useContext: (c) => { hookIndex++; return c && c._currentValue },
  useReducer: (r, init) => { hookIndex++; return [init, () => {}] },
  isValidElement: (e) => !!(e && e.$$typeof === 'element'),
  Children: { map: (c) => c, toArray: (c) => c, only: (c) => c },
  cloneElement: (e, p) => Object.assign({}, e, { props: Object.assign({}, e.props, p) }),
  Component: function () { this.props = {}; this.state = {} }, PureComponent: function () {},
  version: '18.0.0'
}
React.Component.prototype.setState = function () {}
React.Component.prototype.forceUpdate = function () {}

function stub(name) {
  const target = function () {}
  return new Proxy(target, {
    get(t, k) {
      if (k === 'then') return undefined
      if (k === Symbol.toPrimitive) return () => ''
      if (k === Symbol.iterator) return undefined
      if (k === 'toString' || k === 'valueOf') return () => ''
      if (k === 'default') return stub(name + '.default')
      if (k === '__esModule') return true
      return stub(name + '.' + String(k))
    },
    apply() { return stub(name + '()') },
    construct() { return stub('new ' + name) }
  })
}

/* —— 记录注册：真插槽里 ctx.slots.inject(key, cb) 会在声明存在时执行 cb —— */
const registered = []
const plugin = captured.factory((name) => {
  if (name === 'react') return React
  if (name === 'react-dom') return { createPortal: (node) => node }
  return stub(name)
})
plugin.apply({
  get: (n) => (n === 'slots' ? { inject() {}, register() {} } : stub(n)),
  slots: {
    inject(key, callback) { if (key === 'sidebar.workspaces') callback() },
    register(options, component) {
      registered.push({ options, component })
      return () => {}
    }
  },
  effect(fn) { try { fn() } catch (e) {} },
  remote: { session: stub('r.s'), agentPresets: stub('r.a'), workspaceFiles: stub('r.w'), commands: stub('r.c') },
  on: () => () => {}, emit() {},
  logger: { info() {}, warn() {}, error() {} }
})

/* ① 注册口径 */
const hit = registered.find((row) => row.options && row.options.name === 'sidebar.workspaces')
assert.ok(hit, '必须注册到 sidebar.workspaces（否则原生列表仍在渲染）')
assert.equal(hit.options.priority, -1, 'priority 要比原生（默认 0）小，才会赢下这个 single 格')
assert.equal(typeof hit.component, 'function', '注册的应是组件')

/* ② 真渲染：一棵三层树 + 一条运行中 + 一条归档 + 一条无归属 */
const now = Date.now()
const wsList = {
  phase: 'ready',
  items: [
    { workspaceId: 'hub', title: '中枢agent', path: 'C:/work/hub', sessionIds: ['s-hub'] },
    { workspaceId: 'plug', title: 'DSH插件', path: 'C:/work/hub/plug', sessionIds: [] },
    { workspaceId: 'core', title: '核心插件', path: 'C:/work/hub/plug/core', sessionIds: ['s-core'] },
    { workspaceId: 'gone', title: '别处', path: 'D:/else', sessionIds: [] }
  ],
  archivedSessionIds: ['s-arch'],
  pinnedSessionIds: ['s-hub']
}
const sessions = {
  phase: 'ready',
  ids: ['s-hub', 's-core', 's-arch', 's-lost'],
  byId: {
    's-hub': { id: 's-hub', title: '整理会话列表', updatedAt: now - 1000, running: true, cwd: 'C:/work/hub' },
    's-core': { id: 's-core', title: '脑图轨道微调', updatedAt: now - 2000, cwd: 'C:/work/hub/plug/core' },
    's-arch': { id: 's-arch', title: '已归档的对话', updatedAt: now - 3000, cwd: 'D:/else' },
    's-lost': { id: 's-lost', title: '没有工作区的对话', updatedAt: now - 4000, cwd: 'E:/gone' }
  }
}
store['dsh.my-taskboard.sessions.open.v1'] = JSON.stringify({ hub: true, plug: true, core: true, gone: true })

hookQueue = []
hookIndex = 0
effects.length = 0
const tree = sandbox.__TB__.SessionTreeBrowser({
  wide: true,
  expandSidebar() {},
  useSectionScroller: () => ({ bindScrollerRef() {} }),
  useSessions: (selector) => { hookIndex++; return selector ? selector(sessions) : sessions },
  useWorkspaces: (selector) => { hookIndex++; return selector ? selector(wsList) : wsList }
})
assert.ok(tree && typeof tree === 'object', '渲染必须返回元素')
tree.children.forEach((effect) => { if (typeof effect === 'function') { try { effect() } catch (error) {} } })

/* 收集所有文本与 class，做一次结构断言 */
function walk(node, visit) {
  if (node === null || node === undefined || node === false) return
  if (typeof node === 'string' || typeof node === 'number') { visit({ text: String(node) }); return }
  if (Array.isArray(node)) { node.forEach((child) => walk(child, visit)); return }
  if (node.$$typeof !== 'element') return
  visit(node)
  ;(node.children || []).forEach((child) => walk(child, visit))
}
const nodes = []
walk(tree, (node) => nodes.push(node))
const texts = nodes.map((n) => n.text).filter(Boolean)
const classes = nodes.map((n) => (n.props && typeof n.props.className === 'string' ? n.props.className : '')).filter(Boolean)
const joined = texts.join('|')

assert.ok(joined.includes('会话'), '标题行要在')
assert.ok(joined.includes('中枢agent') && joined.includes('DSH插件') && joined.includes('核心插件'), '三层工作区都要画出来')
assert.ok(joined.includes('整理会话列表'), 'hub 会话要出现')
assert.ok(joined.includes('脑图轨道微调'), '子工作区会话要出现')
assert.ok(joined.includes('已归档的对话'), '归档会话留在列表里（淡显），不能凭空消失')
assert.ok(joined.includes('没有工作区的对话'), '无归属会话要有兜底块兜住')
assert.ok(classes.some((c) => c.includes('is-ws') && c.includes('run')), '有会话在运行时工作区行要带 run 标记')
assert.ok(classes.some((c) => c.includes('is-session') && c.includes('archived')), '归档行要带 archived 标记')

/* ③ 窄栏：不画树，只留展开入口 */
hookQueue = []
hookIndex = 0
const rail = sandbox.__TB__.SessionTreeBrowser({
  wide: false,
  expandSidebar() {},
  useSectionScroller: () => ({ bindScrollerRef() {} }),
  useSessions: (selector) => { hookIndex++; return selector ? selector(sessions) : sessions },
  useWorkspaces: (selector) => { hookIndex++; return selector ? selector(wsList) : wsList }
})
const railNodes = []
walk(rail, (node) => railNodes.push(node))
assert.ok(railNodes.some((n) => n.props && n.props.className === 'dtb-st-railbtn'), '窄栏要给一个展开侧栏的按钮')

/* ④ 空数据不许崩 */
hookQueue = []
hookIndex = 0
const empty = sandbox.__TB__.SessionTreeBrowser({
  wide: true,
  expandSidebar() {},
  useSessions: () => ({ byId: {}, ids: [], phase: 'pending' }),
  useWorkspaces: () => ({ items: [], archivedSessionIds: [], pinnedSessionIds: [], phase: 'pending' })
})
assert.ok(empty && typeof empty === 'object', '空数据也要渲染出壳')

/* ⑤ 契约：不许 role=dialog */
assert.ok(!raw.includes('dtb-st') || !/className:\s*'dtb-st[^']*'[^}]*role:\s*'dialog'/.test(raw), '侧栏不是模态，不许写 role="dialog"')

console.log('PASS: 侧栏会话树渲染 —— 注册口径/三层树/运行中/归档/孤儿/窄栏/空数据 全部正常')
