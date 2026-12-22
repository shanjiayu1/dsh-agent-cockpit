/* Ctrl+Alt+B（右侧栏快捷键）必须总能打开文件资源管理器。
 *
 * 真机事故：
 *  1. 宿主把 Ctrl+Alt+B 绑在 sidebar.right.toggle 上，只认焦点在哪一栏（焦点在
 *     弹层 / iframe 时不认账，看板在前时插件旧逻辑还会先把右侧栏收起）。
 *  2. 脑图页更明显：右侧栏里还没有资源管理器页时按键完全没反应，必须先点一次
 *     插件栏的「文件资源管理器」。根因是快捷键走 openCardFiles → openNodeFiles
 *     最后落到 openTab('files')（内置文件页），和图标那条 explorer:true 不是同
 *     一个页面；连按还会把上一次没完成的 open 取消掉。
 *
 * 断言：
 *   1. apply() 在 window 捕获阶段挂了 keydown，卸载时摘掉；
 *   2. 文件页在前面：收起；窄条上开着：展开（都不重开）；
 *   3. 文件页存在但前面是别的页面：把它切回前面（复用原来的地址）；
 *   4. 挂在会话上、没有文件页：直接 openResource 开资源管理器；
 *   5. 前面开着别的页面、又没有文件页：不抢，交还宿主；
 *   6. 没有可挂的会话：不吞键，交还宿主；
 *   7. 其它组合键原样交给宿主。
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

const noopHook = () => {}
const React = {
  createElement: function () { return null },
  Fragment: Symbol('F'),
  useState: (init) => [typeof init === 'function' ? init() : init, noopHook],
  useLayoutEffect: noopHook,
  useEffect: noopHook,
  useRef: () => ({ current: null }),
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  memo: (c) => c,
  forwardRef: (c) => c,
  createContext: () => ({ Provider: null, Consumer: null, _currentValue: undefined }),
  useContext: () => undefined,
  useReducer: (r, init) => [init, noopHook],
  isValidElement: () => false,
  Children: { map: (c) => c, toArray: (c) => c, only: (c) => c },
  cloneElement: (el) => el,
  Component: function () { this.props = {} },
  PureComponent: function () {},
  version: '18'
}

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

const listeners = { keydown: [] }
const hookAdd = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn) }
const hookRemove = (type, fn) => {
  const list = listeners[type] || []
  const at = list.indexOf(fn)
  if (at >= 0) list.splice(at, 1)
}

const sandbox = {}
sandbox.globalThis = sandbox
sandbox.window = sandbox
sandbox.self = sandbox
sandbox.console = { log() {}, warn() {}, info() {}, debug() {}, error() {} }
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
sandbox.addEventListener = hookAdd
sandbox.removeEventListener = hookRemove
sandbox.dispatchEvent = () => true
sandbox.innerWidth = 1440
sandbox.innerHeight = 900
sandbox.devicePixelRatio = 1
sandbox.localStorage = ls
sandbox.sessionStorage = ls
sandbox.navigator = { userAgent: 'node', language: 'zh-CN' }
sandbox.location = { href: 'http://localhost/', origin: 'http://localhost' }
sandbox.crypto = { randomUUID: () => '11111111-2222-3333-4444-555555555555' }
sandbox.document = {
  createElement: el, createElementNS: (ns, t) => el(t),
  createTextNode: (t) => ({ nodeType: 3, textContent: t }),
  createComment: () => ({ nodeType: 8 }),
  createDocumentFragment: () => el('fragment'),
  head: el('head'), body: el('body'), documentElement: el('html'),
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener: hookAdd, removeEventListener: hookRemove, execCommand: () => true,
  set activeElement(v) {}, get activeElement() { return el('body') }
}

let captured = null
sandbox.__ModuleLoader__ = { load: (mod) => { captured = mod } }
vm.createContext(sandbox)
vm.runInContext(raw, sandbox, { filename: 'client.js' })

const plugin = captured.factory((name) => {
  if (name === 'react') return React
  if (name === 'react-dom') return { createPortal: (x) => x }
  return stub(name)
})
assert.ok(plugin && typeof plugin.apply === 'function', '模块应导出 apply')
assert.ok(String(plugin.apply).includes('window.addEventListener(\'keydown\', handleSidebarShortcutEvent'),
  'apply() 里必须挂 window 捕获阶段的 keydown（快捷键兜底）')
assert.ok(String(plugin.apply).includes('window.removeEventListener(\'keydown\', handleSidebarShortcutEvent'),
  'apply() 的副作用必须在卸载时摘掉自己的监听器')

/* —— 模拟宿主的右侧栏服务 —— */
const EXPLORER_SAVED = 'dsh-resource://workspace-explorer/tab/saved-folder'
const state = {
  expanded: true,
  mounted: 's1',
  tabs: [{ id: 'x1', kind: 'dsh-workspace-explorer', contentId: EXPLORER_SAVED }],
  frontKind: 'dsh-workspace-explorer',
  toggles: 0,
  openResource: [],
  openTab: [],
  openTabFromTarget: [],
  hostToggles: 0
}

const sidebarRight = {
  mounted: { getSnapshot: () => state.mounted },
  isExpanded: () => state.expanded,
  toggleExpanded: () => { state.toggles += 1; state.expanded = !state.expanded },
  active: () => (state.mounted ? { kind: state.frontKind, tabId: 'x1', host: 'dock' } : undefined),
  tabsIn: () => state.tabs,
  openResource: (address, options) => { state.openResource.push({ address, kind: options && options.kind }) },
  openTab: (kind) => { state.openTab.push(kind) },
  openTabFromTarget: (kind) => { state.openTabFromTarget.push(kind) },
  commandTarget: () => ({ sessionId: 's1', paneId: 'p1', host: 'dock', tabId: 'x1' }),
  openResourceIn: () => {},
  openTabs: { getSnapshot: () => [] }
}

const effects = []
const slots = { inject() {}, register() { return { dispose() {} } } }
plugin.apply({
  get(name) {
    if (name === 'slots') return slots
    if (name === 'sidebarRight') return sidebarRight
    return null
  },
  slots,
  effect(fn) { effects.push(fn) },
  remote: {},
  on() { return () => {} },
  emit() {},
  logger: { info() {}, warn() {}, error() {} }
})
for (const fn of effects.slice(0, -1)) fn()
const pluginCleanup = effects[effects.length - 1]()
if (typeof pluginCleanup === 'function') pluginCleanup()

function pluginKeydowns() {
  return (listeners.keydown || []).filter((fn) => String(fn).indexOf('handleSidebarShortcutEvent') >= 0)
}
assert.ok(pluginKeydowns().length >= 1, '插件必须在 window 捕获阶段挂 keydown 监听')

function hostRightSidebarToggle() {
  state.hostToggles += 1
}
function press(overrides) {
  const event = Object.assign({
    ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, code: '', repeat: false,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true },
    stopPropagation() {},
    stopImmediatePropagation() { this.immediate = true }
  }, overrides || { ctrlKey: true, altKey: true, code: 'KeyB' })
  const order = pluginKeydowns().slice()
  for (const fn of listeners.keydown || []) if (order.indexOf(fn) < 0) order.push(fn)
  for (const fn of order) {
    fn(event)
    if (event.defaultPrevented || event.immediate) return event
  }
  hostRightSidebarToggle()
  return event
}

function acted() {
  return state.toggles + state.openResource.length + state.openTab.length + state.openTabFromTarget.length
}
function reset(options) {
  const next = options || {}
  state.toggles = 0
  state.openResource = []
  state.openTab = []
  state.openTabFromTarget = []
  state.hostToggles = 0
  state.expanded = next.expanded !== false
  state.mounted = next.mounted === undefined ? 's1' : next.mounted /* null = 没有挂会话 */
  state.tabs = next.tabs || []
  state.frontKind = next.frontKind || (state.tabs.length ? state.tabs[0].kind : '')
}
const EXPLORER_TAB = { id: 'x1', kind: 'dsh-workspace-explorer', contentId: EXPLORER_SAVED }

/* —— ① 文件页在前面：再按一次就收起 —— */
reset({ tabs: [EXPLORER_TAB], frontKind: 'dsh-workspace-explorer', expanded: true })
let ev = press()
assert.equal(state.toggles, 1, '文件页开着时，Ctrl+Alt+B 应该收起右侧栏（只收起，不重开）')
assert.equal(state.openResource.length + state.openTab.length, 0, '文件页已开时不该再新开一个')
assert.ok(ev.defaultPrevented, '插件处理了就不该再漏给宿主')
assert.equal(state.hostToggles, 0, '文件页收起：宿主不该再被触发')

/* —— ② 窄条上开着文件页：按一下展开 —— */
reset({ tabs: [EXPLORER_TAB], frontKind: 'dsh-workspace-explorer', expanded: false })
press()
assert.equal(state.toggles, 1, '窄条上开着文件页时，Ctrl+Alt+B 应该展开右侧栏')
assert.equal(state.openResource.length + state.openTab.length, 0, '展开不该顺手再开一个文件页')
assert.equal(state.hostToggles, 0, '展开：宿主不该再被触发')

/* —— ③ 文件页在别的标签里、前面是会议：切回资源管理器（复用原地址） —— */
reset({
  tabs: [{ id: 'm1', kind: 'meeting-notes', contentId: 'meeting-1' }, EXPLORER_TAB],
  frontKind: 'meeting-notes',
  expanded: true
})
press()
assert.equal(state.toggles, 0, '文件页在别的标签里时，不该把整条右侧栏收起')
assert.equal(state.openResource.length, 1, '应该把资源管理器页切回前面')
assert.equal(state.openResource[0].address, EXPLORER_SAVED, '复数用原来那个资源管理器页的地址，不另开新页')
assert.equal(state.openResource[0].kind, 'dsh-workspace-explorer', '切换的 kind 必须是资源管理器')
assert.equal(state.hostToggles, 0, '这种状态宿主不该被触发')

/* —— ④ 挂在会话上、没有文件页（脑图页那种状态）：直接 openResource 开资源管理器 —— */
reset({ tabs: [], frontKind: '', expanded: true })
press()
assert.equal(state.toggles, 0, '空右侧栏不该被收起')
assert.equal(state.openResource.length, 1, '应该直接按地址打开资源管理器（不再走接会话那套）')
assert.equal(state.openResource[0].kind, 'dsh-workspace-explorer', '打开的 kind 必须是电脑文件资源管理器')
assert.ok(String(state.openResource[0].address).indexOf('dsh-resource://workspace-explorer/tab/computer/') === 0,
  '新开的资源管理器页落在「此电脑」：' + state.openResource[0].address)
assert.equal(state.hostToggles, 0, '这种状态宿主不该被触发')

/* —— ⑤ 前面开着别的页面、也没有文件页：不抢，交还宿主 —— */
reset({ tabs: [{ id: 'm1', kind: 'meeting-notes', contentId: 'meeting-1' }], frontKind: 'meeting-notes', expanded: true })
press()
assert.equal(state.toggles, 0, '别的页面开着时，不该把右侧栏收起')
assert.equal(state.openResource.length, 0, '别的页面开着时，静态判定不该抢着改开资源管理器')
assert.equal(state.hostToggles, 1, '别的页面开着时，按键要原样交给宿主')

/* —— ⑥ 没有可挂的会话：不吞键，交还宿主 —— */
reset({ tabs: [], mounted: null, expanded: true })
press()
assert.equal(acted(), 0, '没有可挂的会话时插件不该动作')
assert.equal(state.hostToggles, 1, '没有可挂的会话时按键要原样交给宿主')

/* —— ⑦ 不是 Ctrl+Alt+B 的键必须放行给宿主 —— */
reset({ tabs: [], expanded: true })
press({ ctrlKey: true, code: 'KeyB' })
press({ ctrlKey: true, altKey: true, shiftKey: true, code: 'KeyB' })
press({ ctrlKey: true, altKey: true, code: 'KeyP' })
assert.equal(acted(), 0, '其它组合键不该被插件吃掉')
assert.equal(state.hostToggles, 3, '其它组合键必须原样交给宿主')

console.log('PASS: Ctrl+Alt+B 文件页收/展、藏在别的标签里切回前面、没文件页时直接开资源管理器、别页与无会话交还宿主、其它键放行')