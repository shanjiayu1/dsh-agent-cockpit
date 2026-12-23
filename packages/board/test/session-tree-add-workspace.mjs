/* 回归：侧栏「添加工作区」按钮必须真的调到 uiWorkspace.pickDirectory()。
 * 曾经的 bug：addWorkspace 把 workspaceNav 对象存进 picker 后直接 picker()，报
 * TypeError: picker is not a function，被 catch 后显示「添加工作区失败：picker is not a function」。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const raw = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const marker = '    return {\n      inject: ['
const idx = raw.indexOf(marker)
assert.ok(idx > 0, '应能找到 factory 的 return 块')
const instrumented = raw.slice(0, idx) +
  '    window.__TB__ = { SessionTreeBrowser: SessionTreeBrowser }\n' +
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

let hookQueue = []
let hookIndex = 0
const React = {
  createElement(type) { return { $$typeof: 'element', type, props: arguments[1] || {}, children: Array.prototype.slice.call(arguments, 2) } },
  Fragment: Symbol('Fragment'),
  useState(init) {
    const i = hookIndex++
    if (hookQueue[i] === undefined) hookQueue[i] = { value: typeof init === 'function' ? init() : init }
    const slot = hookQueue[i]
    return [slot.value, (v) => { slot.value = typeof v === 'function' ? v(slot.value) : v }]
  },
  useEffect() { hookIndex++ }, useLayoutEffect() { hookIndex++ },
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

/* —— 伪 uiWorkspace：pickDirectory 必须被调用，create 走 workspaceNav.workspaces 回退 —— */
const pickCalls = []
const createCalls = []
const fakeWorkspaceNav = {
  pickDirectory() { pickCalls.push(true); return Promise.resolve('C:/work/new-project') },
  workspaces: {
    create(opts) { createCalls.push(opts); return Promise.resolve({ workspaceId: 'w-new', title: 'new-project', path: opts.path }) }
  }
}

const plugin = captured.factory((name) => {
  if (name === 'react') return React
  if (name === 'react-dom') return { createPortal: (node) => node }
  return stub(name)
})
plugin.apply({
  get: (n) => {
    if (n === 'slots') return { inject() {}, register() {} }
    if (n === 'uiWorkspace') return fakeWorkspaceNav
    if (n === 'workspaces') return undefined
    return stub(n)
  },
  slots: { inject(key, callback) { if (key === 'sidebar.workspaces') callback() }, register() { return () => {} } },
  effect(fn) { try { fn() } catch (e) {} },
  remote: { session: stub('r.s'), agentPresets: stub('r.a'), workspaceFiles: stub('r.w'), commands: stub('r.c') },
  on: () => () => {}, emit() {},
  logger: { info() {}, warn() {}, error() {} }
})

const now = Date.now()
const wsList = {
  phase: 'ready',
  items: [{ workspaceId: 'hub', title: '中枢agent', path: 'C:/work/hub', sessionIds: ['s-hub'] }],
  archivedSessionIds: [], pinnedSessionIds: []
}
const sessions = {
  phase: 'ready', ids: ['s-hub'],
  byId: { 's-hub': { id: 's-hub', title: '整理会话列表', updatedAt: now - 1000, running: false, cwd: 'C:/work/hub' } }
}
store['dsh.my-taskboard.sessions.open.v1'] = JSON.stringify({ hub: true })

hookQueue = []
hookIndex = 0
const tree = sandbox.__TB__.SessionTreeBrowser({
  wide: true,
  expandSidebar() {},
  useSectionScroller: () => ({ bindScrollerRef() {} }),
  useSessions: (selector) => { hookIndex++; return selector ? selector(sessions) : sessions },
  useWorkspaces: (selector) => { hookIndex++; return selector ? selector(wsList) : wsList }
})

function find(node, pred, out = []) {
  if (node === null || node === undefined || node === false) return out
  if (Array.isArray(node)) { node.forEach((c) => find(c, pred, out)); return out }
  if (node && node.$$typeof === 'element') { if (pred(node)) out.push(node); (node.children || []).forEach((c) => find(c, pred, out)) }
  return out
}

const addBtn = find(tree, (n) => n.props && n.props['aria-label'] === '添加工作区')[0]
assert.ok(addBtn, '侧栏头部要有「添加工作区」按钮')
assert.equal(addBtn.props.title, '添加工作区（选择文件夹）')

let thrown = null
try { addBtn.props.onClick() } catch (error) { thrown = error }
assert.equal(thrown, null, '点添加工作区不能在 onClick 里抛错')
assert.equal(pickCalls.length, 1, '必须调用 workspaceNav.pickDirectory()')

await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
assert.equal(createCalls.length, 1, '选完目录后要调用 workspaces.create({ path })')
assert.equal(createCalls[0].path, 'C:/work/new-project')

// 源码层面也别再出现「把对象当函数调」的写法
assert.doesNotMatch(raw, /var picked = picker\(\)/, '不允许再直接调用 picker() 对象')

console.log('PASS: 侧栏「添加工作区」——pickDirectory 被调用并走 create 回退登记')
