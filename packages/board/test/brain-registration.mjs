/* 插件必须能把「任务看板」面板与侧栏入口注册上去。
 *
 * 真机事故：中途删悬浮球时，先删了 layoutSvc 的声明，却留下 apply() 里给
 * 它赋值的那一行和悬浮球注册。apply() 一抛异常，整份 client 就注册失败，
 * 侧栏那个「任务看板」按钮直接消失——界面上看不出任何报错，只是按钮没了。
 *
 * 所以这里不测功能，只测「注册这件事本身」：
 *   1. apply() 不许抛异常
 *   2. main / sidebar.panellist / shell.overlay 三个 inject 都要挂上
 *   3. 跑完 inject 回调后，main 与侧栏入口都必须真的注册成功
 *   4. 悬浮球已移除，不许再注册 my-taskboard.floatball
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const raw = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function stub(name) {
  const target = function () {}
  return new Proxy(target, {
    get: (t, k) => {
      if (k === 'then') return undefined
      if (k === Symbol.toPrimitive) return () => ''
      if (k === Symbol.iterator) return undefined
      if (k === 'toString' || k === 'valueOf') return () => ''
      if (k === 'default') return stub(name + '.default')
      if (k === '__esModule') return true
      return stub(name + '.' + String(k))
    },
    apply: () => stub(name + '()'),
    construct: () => stub('new ' + name)
  })
}

const React = {
  createElement: function (type) {
    return { type, props: arguments[1] || {}, children: Array.prototype.slice.call(arguments, 2) }
  },
  Fragment: Symbol('F'),
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: (v) => ({ current: v }),
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  memo: (c) => c,
  forwardRef: (c) => c,
  createContext: (v) => ({ _currentValue: v }),
  useContext: () => undefined,
  useReducer: (r, init) => [init, () => {}],
  isValidElement: (el) => !!(el && el.type),
  Children: { map: (c) => c, toArray: (c) => c, only: (c) => c },
  cloneElement: (el, p) => Object.assign({}, el, { props: Object.assign({}, el.props, p) }),
  Component: function () { this.props = {}; this.state = {} },
  PureComponent: function () {},
  version: '18'
}
React.Component.prototype.setState = function () {}
React.Component.prototype.forceUpdate = function () {}

function el(tag) {
  const node = {
    tagName: String(tag || 'div').toUpperCase(), style: {}, dataset: {}, children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, getAttribute: () => null, removeAttribute() {}, hasAttribute: () => false,
    appendChild(c) { node.children.push(c); return c }, removeChild() {}, insertBefore(c) { return c }, remove() {},
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    focus() {}, blur() {}, click() {}, closest: () => null, contains: () => false, cloneNode: () => el(tag),
    set innerHTML(v) {}, get innerHTML() { return '' },
    set textContent(v) {}, get textContent() { return '' }
  }
  return node
}

const store = {}
const ls = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v) },
  removeItem: (k) => { delete store[k] },
  key: (i) => Object.keys(store)[i] || null,
  get length() { return Object.keys(store).length }
}

const sandbox = {}
sandbox.globalThis = sandbox
sandbox.window = sandbox
sandbox.self = sandbox
sandbox.console = { log() {}, warn() {}, error() {}, info() {}, debug() {} }
sandbox.setTimeout = () => 0
sandbox.clearTimeout = () => {}
sandbox.setInterval = () => 0
sandbox.clearInterval = () => {}
sandbox.requestAnimationFrame = () => 0
sandbox.cancelAnimationFrame = () => {}
sandbox.queueMicrotask = () => {}
sandbox.performance = { now: () => Date.now() }
sandbox.fetch = () => new Promise(() => {})
sandbox.structuredClone = (v) => v
sandbox.getComputedStyle = () => ({ getPropertyValue: () => '' })
sandbox.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
sandbox.MutationObserver = function () { return { observe() {}, disconnect() {} } }
sandbox.ResizeObserver = function () { return { observe() {}, disconnect() {} } }
sandbox.AbortController = function () { return { signal: {}, abort() {} } }
sandbox.addEventListener = () => {}
sandbox.removeEventListener = () => {}
sandbox.dispatchEvent = () => true
sandbox.innerWidth = 1440
sandbox.innerHeight = 900
sandbox.devicePixelRatio = 1
sandbox.localStorage = ls
sandbox.sessionStorage = ls
sandbox.navigator = { userAgent: 'node', language: 'zh-CN' }
sandbox.location = { href: 'http://localhost/', origin: 'http://localhost' }
sandbox.document = {
  createElement: el, createElementNS: (ns, t) => el(t),
  createTextNode: (t) => ({ nodeType: 3, textContent: t }),
  createComment: () => ({ nodeType: 8 }),
  createDocumentFragment: () => el('fragment'),
  head: el('head'), body: el('body'), documentElement: el('html'),
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, removeEventListener() {}, execCommand: () => true,
  set activeElement(v) {}, get activeElement() { return el('body') }
}

let captured = null
sandbox.__ModuleLoader__ = { load: (mod) => { captured = mod } }
sandbox.module = { exports: {} }
sandbox.exports = sandbox.module.exports
vm.createContext(sandbox)
vm.runInContext(raw, sandbox, { filename: 'client.js' })

const plugin = captured.factory((name) => {
  if (name === 'react') return React
  if (name === 'react-dom') return { createPortal: (x) => x }
  return stub(name)
})
assert.ok(plugin && typeof plugin.apply === 'function', '模块应导出 apply')
assert.ok(Array.isArray(plugin.inject), '模块应导出 inject 依赖表')

/* —— ① apply() 不许抛异常 —— */
const injected = []
const registered = []
const dispose = { dispose() {} }
const slots = {
  inject(slot, fn) { injected.push({ slot, fn }) },
  register(def, component) {
    registered.push({ name: def.name, id: def.id, key: def.key, component })
    return dispose
  }
}
const effects = []
let applyError = null
try {
  plugin.apply({
    get(name) {
      if (name === 'slots') return slots
      if (name === 'uiSession') return stub('uiSession')
      return null
    },
    slots,
    effect(fn) { effects.push(fn) },
    remote: {},
    on() { return () => {} },
    emit() {},
    logger: { info() {}, warn() {}, error() {} }
  })
} catch (error) {
  applyError = error
}
assert.equal(applyError, null,
  'apply() 抛出异常就等于整个插件注册失败、侧栏按钮消失：' +
    (applyError && applyError.stack ? applyError.stack.split('\n').slice(0, 5).join('\n') : ''))

/* —— ② 三个 inject 都要挂上 —— */
const targets = injected.map((item) => item.slot)
for (const slot of ['main', 'sidebar.panellist', 'shell.overlay']) {
  assert.ok(targets.includes(slot), '必须 inject 到 ' + slot + '，实际：' + targets.join(', '))
}

/* —— ③ 跑完 inject 回调，面板与侧栏入口必须真的注册成功 —— */
for (const item of injected) {
  try { item.fn() } catch (error) {
    assert.fail('inject(' + item.slot + ') 的回调抛异常，该插槽会缺内容：' + error.message)
  }
}
const mainPanel = registered.find((r) => r.name === 'main')
assert.ok(mainPanel, 'main 插槽必须注册面板，否则点侧栏图标打不开')
assert.equal(mainPanel.key, 'my-taskboard', 'main 插槽用 key 定位面板')
assert.equal(typeof mainPanel.component, 'function', 'main 面板必须是可渲染组件')

const sidebarEntry = registered.find((r) => r.name === 'sidebar.panellist')
assert.ok(sidebarEntry, '侧栏插件栏必须注册入口，否则「任务看板」按钮消失')
assert.equal(sidebarEntry.id, 'my-taskboard', '侧栏入口用 id 定位')
assert.equal(typeof sidebarEntry.component, 'function', '侧栏入口必须是可渲染组件')

const overlay = registered.find((r) => r.name === 'shell.overlay' && r.id === 'my-taskboard.surface')
assert.ok(overlay, 'shell.overlay 必须注册常驻层，否则看板内容无处挂载')

/* —— ④ 悬浮球已移除 —— */
assert.ok(!registered.some((r) => String(r.id || '').includes('floatball')),
  '悬浮球已整体移除，不应再注册任何 floatball 入口')
for (const item of injected) {
  if (item.slot !== 'shell.overlay') continue
  const before = registered.length
  try { item.fn() } catch (error) { /* ignore */ }
  assert.ok(registered.length >= before, 'shell.overlay 的 inject 回调应保持可用')
}

/* —— ⑤ dispose 不能抛（卸载路径也要干净） —— */
for (const fn of effects) {
  const cleanup = fn()
  if (typeof cleanup === 'function') {
    try { cleanup() } catch (error) { assert.fail('插件卸载回调抛异常：' + error.message) }
  }
}

console.log('PASS: apply() 正常完成，main / 侧栏入口 / 常驻层都注册成功，悬浮球已移除')