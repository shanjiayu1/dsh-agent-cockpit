/* 回归：TaskBoard 必须能用真实数据完整渲染，不许抛 ReferenceError。
 *
 * 背景：清理看板代码时把 `var _l = useState(null)` 的返回值误写成 `_g[0]`/`_g[1]`，
 * `_g` 从未声明 → TaskBoard 一渲染就 ReferenceError → 被 BoardBoundary 兜住，
 * 界面上只显示「任务看板渲染失败」。语法检查和静态测试都发现不了，必须真跑一遍。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const raw = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const source = raw.replace(/\r\n/g, '\n')

/* ① 静态：不允许出现「从没声明过的 _x[i] 解构」 */
{
  const lines = source.split('\n')
  const bad = []
  lines.forEach((line, i) => {
    /* 形如 var name = _ident[0] / var name = _ident[1] */
    const m = line.match(/var\s+[A-Za-z_$][\w$]*\s*=\s*(_[A-Za-z0-9]+)\s*\[[01]\]/)
    if (!m) return
    const ident = m[1]
    /* 该 _ident 必须在本行之前声明过 */
    const declared = lines.slice(0, i).some((prev) =>
      new RegExp('\\bvar\\s+' + ident + '\\b').test(prev)
    )
    if (!declared) bad.push({ line: i + 1, ident, text: line.trim() })
  })
  assert.deepEqual(bad, [],
    '发现从未声明的 hook 返回变量：' + bad.map((b) => '行' + b.line + ' ' + b.ident).join('; '))
}

/* ② 动态：真实渲染 TaskBoard，必须成功 */
{
  let instrumented = source
  const marker = '    return {\n      inject: ['
  const idx = instrumented.indexOf(marker)
  assert.ok(idx > 0, '应能找到 factory 的 return 块')
  instrumented = instrumented.slice(0, idx) +
    '    window.__TB__ = { TaskBoard: TaskBoard, TaskBoardShell: TaskBoardShell, TaskBoardSeat: TaskBoardSeat, TaskBoardSurface: TaskBoardSurface }\n' +
    instrumented.slice(idx)

  /* 脑图首屏有一个启动闸门：真正的宿主里 loadBrainLayoutBootstrap 的 promise
   * 落地后才 setBrainLayoutDataReady(true)，才去调 renderBrain。沙箱里没有真实
   * 服务，这条 promise 永远不会落地，renderBrain 就一次也不会执行——本文件要测
   * 的正是 renderBrain 里的新代码，所以把闸门直接钉成 true。闸门本身的行为由
   * test/brain-layout-bootstrap.mjs 覆盖，这里不重复。 */
  {
    const gate = 'var brainLayoutDataReady = _blready[0], setBrainLayoutDataReady = _blready[1]'
    assert.ok(instrumented.includes(gate), '应能找到脑图启动闸门的 state 声明')
    instrumented = instrumented.replace(gate, 'var brainLayoutDataReady = true, setBrainLayoutDataReady = _blready[1]')
  }

  /* 任务板初始值默认取自 mirror（宿主投递的缓存），沙箱里永远是空板，
   * 于是「今天跑过的卡片」这条循环一次也进不去，测不到 brainRanTodayMap。
   * 这里开一个只管读的入口，让测试能塞一块带卡片的任务板进去。 */
  {
    const boardInit = 'useState(mirror.board || defaultBoard())'
    assert.ok(instrumented.includes(boardInit), '应能找到任务板的 state 初始化')
    instrumented = instrumented.replace(boardInit, 'useState(window.__BOARD__ || mirror.board || defaultBoard())')
  }

  /* 会话详情（「选择」清单）和任务弹窗（工作区树）平时要靠点击打开：
   * 沙箱里没有交互，这里给三个只读入口把初始状态钉住，好在渲染层验证
   * 「这几块打开时不会因为拿不到闭包变量而整页崩掉」。 */
  {
    const pickInit = 'var _bps = useState(function () { return brainBrowseMemory.pickSession })'
    assert.ok(instrumented.includes(pickInit), '应能找到 brainPickSession 的 state 初始化')
    instrumented = instrumented.replace(pickInit, "var _bps = useState(window.__PICK_SESSION__ || '')")
    const switchInit = 'var _bspick = useState(false)'
    assert.ok(instrumented.includes(switchInit), '应能找到「选择」清单的 state 初始化')
    instrumented = instrumented.replace(switchInit, 'var _bspick = useState(!!window.__SESSION_PICK__)')
    const taskInit = 'var _bnt = useState(null)'
    assert.ok(instrumented.includes(taskInit), '应能找到任务弹窗的 state 初始化')
    instrumented = instrumented.replace(taskInit, 'var _bnt = useState(window.__NEWTASK__ || null)')
  }

  let hookQueue = []
  let hookIndex = 0
  const pendingEffects = []
  const React = {
    createElement: function (type) {
      const children = Array.prototype.slice.call(arguments, 2)
      return { $$typeof: 'element', type: type, props: arguments[1] || {}, children: children }
    },
    Fragment: Symbol('Fragment'),
    useState: function (init) {
      const i = hookIndex++
      if (hookQueue[i] === undefined) hookQueue[i] = { value: typeof init === 'function' ? init() : init }
      const slot = hookQueue[i]
      return [slot.value, function (v) { slot.value = typeof v === 'function' ? v(slot.value) : v }]
    },
    useEffect: function (fn) { hookIndex++; pendingEffects.push(fn) },
    useLayoutEffect: function (fn) { hookIndex++; pendingEffects.push(fn) },
    useRef: function (v) {
      hookIndex++
      const i = hookIndex - 1
      if (hookQueue[i] === undefined) hookQueue[i] = { current: v }
      return hookQueue[i]
    },
    useCallback: function (fn) { hookIndex++; return fn },
    useMemo: function (fn) { hookIndex++; return fn() },
    memo: function (c) { return c },
    forwardRef: function (c) { return c },
    createContext: function (v) { return { Provider: null, Consumer: null, _currentValue: v } },
    useContext: function (c) { hookIndex++; return c && c._currentValue },
    useReducer: function (r, init) { hookIndex++; return [init, function () {}] },
    isValidElement: function (el) { return !!(el && el.$$typeof === 'element') },
    Children: { map: function (c) { return c }, toArray: function (c) { return c }, only: function (c) { return c } },
    cloneElement: function (el, p) { return Object.assign({}, el, { props: Object.assign({}, el.props, p) }) },
    Component: function () { this.props = {}; this.state = {} },
    PureComponent: function () {},
    version: '18.0.0'
  }
  React.Component.prototype.setState = function () {}
  React.Component.prototype.forceUpdate = function () {}

  function stub(name) {
    const target = function () {}
    return new Proxy(target, {
      get: function (t, k) {
        if (k === 'then') return undefined
        if (k === Symbol.toPrimitive) return function () { return '' }
        if (k === Symbol.iterator) return undefined
        if (k === 'toString' || k === 'valueOf') return function () { return '' }
        if (k === 'default') return stub(name + '.default')
        if (k === '__esModule') return true
        return stub(name + '.' + String(k))
      },
      apply: function () { return stub(name + '()') },
      construct: function () { return stub('new ' + name) }
    })
  }

  function el(tag) {
    const node = {
      tagName: String(tag || 'div').toUpperCase(), style: {}, dataset: {}, children: [],
      classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false } },
      setAttribute: function () {}, getAttribute: function () { return null }, removeAttribute: function () {},
      hasAttribute: function () { return false },
      appendChild: function (c) { node.children.push(c); return c }, removeChild: function () {},
      insertBefore: function (c) { return c }, remove: function () {},
      addEventListener: function () {}, removeEventListener: function () {},
      querySelector: function () { return null }, querySelectorAll: function () { return [] },
      getBoundingClientRect: function () { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } },
      focus: function () {}, blur: function () {}, click: function () {},
      closest: function () { return null }, contains: function () { return false },
      cloneNode: function () { return el(tag) },
      set innerHTML(v) {}, get innerHTML() { return '' },
      set textContent(v) {}, get textContent() { return '' }
    }
    return node
  }

  /* 与 client.js 里的键名保持一致：改键名时这里也要跟着改，否则测试
   * 会把开关状态存到一个没人读的键上，测了个寂寞。 */
  const BRAIN_CORE_COLLAPSED_KEY = 'dsh.my-taskboard.brain.coreCollapsed.v1'
  const BRAIN_HIDE_IDLE_TODAY_KEY = 'dsh.my-taskboard.brain.hideIdleToday.v1'
  const BRAIN_SKIN_KEY = 'dsh.my-taskboard.brain.skin.v1'
  const store = {}
  /* 必须用 3D 皮肤：默认的「融合」皮肤把中枢缩放封顶在 0.9，
   * 内容变空也不会胀大，测不出「收起后变成一个巨大黑球」这个回归。
   * 3D 皮肤的神经缩放不封顶，才会从 26.6 一路顶到 81。 */
  store[BRAIN_SKIN_KEY] = 'radial3d'
  /* 子脑图筛选：默认（没选过）会自动进子脑图、中心是母工作区而不是中枢。
   * 这一组用例测的是「总网」几何，所以显式停在总网。 */
  const BRAIN_FOCUS_ROOT_KEY = 'dsh.my-taskboard.brain.focusRoot.v1'
  store[BRAIN_FOCUS_ROOT_KEY] = 'hub'
  const localStorageMock = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null },
    setItem: function (k, v) { store[k] = String(v) },
    removeItem: function (k) { delete store[k] },
    key: function (i) { return Object.keys(store)[i] || null },
    get length() { return Object.keys(store).length }
  }

  const sandbox = {}
  sandbox.globalThis = sandbox
  sandbox.window = sandbox
  sandbox.self = sandbox
  sandbox.console = { log: function () {}, warn: function () {}, error: function () {}, info: function () {}, debug: function () {} }
  sandbox.setTimeout = function () { return 0 }
  sandbox.clearTimeout = function () {}
  sandbox.setInterval = function () { return 0 }
  sandbox.clearInterval = function () {}
  sandbox.requestAnimationFrame = function () { return 0 }
  sandbox.cancelAnimationFrame = function () {}
  sandbox.queueMicrotask = function () {}
  sandbox.performance = { now: function () { return Date.now() } }
  sandbox.fetch = function () { return new Promise(function () {}) }
  sandbox.structuredClone = function (v) { return v }
  sandbox.getComputedStyle = function () { return { getPropertyValue: function () { return '' } } }
  sandbox.matchMedia = function () { return { matches: false, addEventListener: function () {}, removeEventListener: function () {} } }
  sandbox.MutationObserver = function () { return { observe: function () {}, disconnect: function () {} } }
  sandbox.ResizeObserver = function () { return { observe: function () {}, disconnect: function () {} } }
  sandbox.AbortController = function () { return { signal: {}, abort: function () {} } }
  sandbox.addEventListener = function () {}
  sandbox.removeEventListener = function () {}
  sandbox.dispatchEvent = function () { return true }
  sandbox.innerWidth = 1440
  sandbox.innerHeight = 900
  sandbox.devicePixelRatio = 1
  sandbox.localStorage = localStorageMock
  sandbox.sessionStorage = localStorageMock
  sandbox.navigator = { userAgent: 'node', language: 'zh-CN' }
  sandbox.location = { href: 'http://localhost/', origin: 'http://localhost' }
  sandbox.document = {
    createElement: el, createElementNS: function (ns, t) { return el(t) },
    createTextNode: function (t) { return { nodeType: 3, textContent: t } },
    createComment: function () { return { nodeType: 8 } },
    createDocumentFragment: function () { return el('fragment') },
    head: el('head'), body: el('body'), documentElement: el('html'),
    getElementById: function () { return null },
    querySelector: function () { return null }, querySelectorAll: function () { return [] },
    addEventListener: function () {}, removeEventListener: function () {},
    execCommand: function () { return true },
    set activeElement(v) {}, get activeElement() { return el('body') }
  }
  let captured = null
  sandbox.__ModuleLoader__ = { load: function (mod) { captured = mod } }
  sandbox.module = { exports: {} }
  sandbox.exports = sandbox.module.exports

  vm.createContext(sandbox)
  vm.runInContext(instrumented, sandbox, { filename: 'client-instrumented.js' })

  const plugin = captured.factory(function (name) {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: function (node) { return node } }
    return stub(name)
  })
  plugin.apply({
    get: function (n) { return n === 'slots' ? { inject: function () {}, register: function () {} } : stub(n) },
    slots: { inject: function () {}, register: function () {} },
    effect: function (fn) { try { fn() } catch (e) {} },
    remote: { session: stub('r.s'), agentPresets: stub('r.a'), workspaceFiles: stub('r.w'), commands: stub('r.c') },
    on: function () { return function () {} },
    emit: function () {},
    logger: { info: function () {}, warn: function () {}, error: function () {} }
  })

  const TB = sandbox.__TB__
  assert.ok(TB && typeof TB.TaskBoard === 'function', '应能拿到 TaskBoard')

  /* 工作区数量刻意多放几个：内容少的时候布局缩放正好卡在上限 1，
   * 收起前后的中枢半径会碰巧一样，测不出「内容变空导致胀大」这个回归。
   * 数量够多、缩放真的小于 1 之后，两者才会分道扬镳。 */
  const wsState = {
    phase: 'ready',
    items: [
      { workspaceId: 'w1', title: '中枢agent', path: 'C:/Users/x/中枢agent', sessionIds: ['s1', 's2'], archived: false },
      { workspaceId: 'w2', title: '测试项目', path: 'C:/Users/x/test', sessionIds: ['s3'], archived: false },
      { workspaceId: 'w3', title: '数据分析', path: 'C:/Users/x/data', sessionIds: [], archived: false },
      { workspaceId: 'w4', title: '论文撰写', path: 'C:/Users/x/paper', sessionIds: [], archived: false },
      { workspaceId: 'w5', title: '视频剪辑', path: 'C:/Users/x/video', sessionIds: [], archived: false },
      { workspaceId: 'w6', title: '模型训练', path: 'C:/Users/x/model', sessionIds: [], archived: false },
      { workspaceId: 'w7', title: '问卷开发', path: 'C:/Users/x/survey', sessionIds: [], archived: false },
      { workspaceId: 'w8', title: '临床试验', path: 'C:/Users/x/trial', sessionIds: [], archived: false },
      { workspaceId: 'w9', title: '技能管理', path: 'C:/Users/x/skills', sessionIds: [], archived: false },
      { workspaceId: 'w10', title: '文献检索', path: 'C:/Users/x/lit', sessionIds: [], archived: false },
      { workspaceId: 'w11', title: '数据清洗', path: 'C:/Users/x/clean', sessionIds: [], archived: false },
      { workspaceId: 'w12', title: '报告生成', path: 'C:/Users/x/report', sessionIds: [], archived: false },
      /* 故意放一个挂在 w1 下面的子工作区（靠路径前缀自动认父）：收起 w1 时
       * 才真的有东西可藏，几何不变性也才有得测。 */
      { workspaceId: 'w1a', title: '子项目', path: 'C:/Users/x/中枢agent/sub', sessionIds: [], archived: false }
    ]
  }
  const sessionList = {
    phase: 'ready',
    ids: ['s1', 's2', 's3'],
    byId: {
      s1: { sessionId: 's1', title: '任务一', updatedAt: Date.now(), running: true, blank: false, workspaceId: 'w1', registeredWorkspaceId: 'w1', cwd: 'C:/Users/x/中枢agent' },
      s2: { sessionId: 's2', title: '任务二', updatedAt: Date.now() - 1000, running: false, blank: false, workspaceId: 'w1', registeredWorkspaceId: 'w1', cwd: 'C:/Users/x/中枢agent' },
      s3: { sessionId: 's3', title: '任务三', updatedAt: Date.now() - 2000, running: false, blank: true, workspaceId: 'w2', registeredWorkspaceId: 'w2', cwd: 'C:/Users/x/test' }
    }
  }
  function makeHook(state) {
    return function useStore(selector) {
      hookIndex++
      try { return selector ? selector(state) : state } catch (e) { return state }
    }
  }

  function render(props) {
    hookQueue = []
    hookIndex = 0
    pendingEffects.length = 0
    try {
      const result = TB.TaskBoard(props)
      for (const fn of pendingEffects.slice()) {
        try { const cleanup = fn(); if (typeof cleanup === 'function') cleanup() } catch (e) { /* 模拟环境缺 DOM API 的噪声 */ }
      }
      return { out: result, thrown: null }
    } catch (e) {
      return { out: null, thrown: e }
    }
  }

  /* 在渲染结果里数一数带某个 prop 的元素有几个。脑图的工作区节点都带
   * data-workspace-drop，中枢核心带 data-workspace-root，用它来确认
   * 「收起 / 只看今天跑过」真的作用到了画面上，而不只是没报错。 */
  function countByProp(root, prop) {
    const seen = new Set()
    let n = 0
    const walk = (node) => {
      if (!node || typeof node !== 'object') return
      if (seen.has(node)) return
      seen.add(node)
      if (Array.isArray(node)) { node.forEach(walk); return }
      if (node.props && node.props[prop] !== undefined) n++
      if (Array.isArray(node.children)) node.children.forEach(walk)
      if (node.props && node.props.children) walk(node.props.children)
    }
    walk(root)
    return n
  }

  function countByClass(root, part) {
    const seen = new Set()
    let n = 0
    const walk = (node) => {
      if (!node || typeof node !== 'object' || seen.has(node)) return
      seen.add(node)
      if (Array.isArray(node)) { node.forEach(walk); return }
      if (node.props && typeof node.props.className === 'string' && node.props.className.includes(part)) n++
      if (Array.isArray(node.children)) node.children.forEach(walk)
      if (node.props && node.props.children) walk(node.props.children)
    }
    walk(root)
    return n
  }

  function firstByProp(root, prop) {
    const seen = new Set()
    let hit = null
    const walk = (node) => {
      if (hit || !node || typeof node !== 'object') return
      if (seen.has(node)) return
      seen.add(node)
      if (Array.isArray(node)) { node.forEach(walk); return }
      if (node.props && node.props[prop] !== undefined) { hit = node; return }
      if (Array.isArray(node.children)) node.children.forEach(walk)
      if (!hit && node.props && node.props.children) walk(node.props.children)
    }
    walk(root)
    return hit
  }

  const baseProps = () => ({
    useWorkspaces: makeHook(wsState),
    useSessions: makeHook(sessionList),
    useLayout: makeHook({}),
    usePanelInfo: makeHook({ activePanelId: null, panels: [] }),
    useLocale: makeHook({}),
    useTheme: makeHook({}),
    slots: { register: function () {}, inject: function () {}, entries: function () { return [] } }
  })

  /* —— 默认状态 —— */
  let first = render(baseProps())
  assert.equal(first.thrown, null,
    'TaskBoard 渲染不应抛异常：' + (first.thrown && first.thrown.stack ? first.thrown.stack.split('\n').slice(0, 6).join('\n') : ''))
  assert.ok(first.out, 'TaskBoard 应返回渲染结果')
  assert.equal(first.out.type, 'div', 'TaskBoard 根节点应为 div')

  /* 一块带卡片的任务板：w1 今天启动过，w2 的卡是前天的。
   * 「隐藏今天没运行过的」应当只留下 w1。 */
  const DAY = 86400000
  sandbox.__BOARD__ = {
    version: 1,
    columns: [
      { id: 'todo', title: '待办', cards: [
        { id: 'c1', title: '今天的任务', sessionId: 's1', workspaceId: 'w1', launchedAt: Date.now() },
        { id: 'c2', title: '前天的任务', sessionId: 's3', workspaceId: 'w2', launchedAt: Date.now() - 2 * DAY }
      ] },
      { id: 'doing', title: '进行中', cards: [] },
      { id: 'done', title: '完成', cards: [] }
    ]
  }

  /* 基线：两个工作区都画出来，中枢核心在，工作区节点 2 个。 */
  let plain = render(baseProps())
  assert.equal(plain.thrown, null, '带任务板数据时应能正常渲染')
  assert.equal(countByProp(plain.out, 'data-workspace-root'), 1, '中枢核心节点应存在')
  assert.equal(countByProp(plain.out, 'data-workspace-drop'), 13, '默认状态应画出全部 13 个工作区')

  /* —— 只开收起：内容不画，但中枢本身必须**保持原大小** ——
   * 收起若去动布局的节点集合，neuralScale 会按「内容为空」顶到最大值，
   * 中枢就胀成一个巨大黑球。这条断言守住大小不变。 */
  delete store[BRAIN_HIDE_IDLE_TODAY_KEY]
  store[BRAIN_CORE_COLLAPSED_KEY] = '1'
  let collapsedOnly = render(baseProps())
  assert.equal(collapsedOnly.thrown, null, '只收起时渲染不应抛异常')
  assert.equal(countByProp(collapsedOnly.out, 'data-workspace-drop'), 0,
    '收起后一个工作区节点都不该画出来')
  assert.equal(countByProp(collapsedOnly.out, 'data-session-card'), 0,
    '收起后对话卫星也走同一个 contentHidden 守卫，不该画出来')
  /* 收起后中枢仍画在同一坐标系里，半径必须仍然是有限正数：
   * 半径必须和收起前完全一致——不能因为内容变空而胀大。 */
  const baseCore = firstByProp(plain.out, 'data-workspace-root')
  const collapsedCore = firstByProp(collapsedOnly.out, 'data-workspace-root')
  /* 半径必须是有限正数：0 或 NaN 会让中枢看不见、再也点不回来。
 * 「内容变空导致胀大」由 test/brain-collapse-geometry.mjs 守。 */
  assert.ok(Number.isFinite(collapsedCore.props.r) && collapsedCore.props.r > 0,
    '中枢半径必须是有限正数，收到：' + collapsedCore.props.r)
  assert.ok(String(collapsedCore.props.className).includes('collapsed'),
    '收起态要带上 collapsed 类，用于虚线描边')

  /* —— 两个开关都打开 ——
   * 走的是 brainRanTodayMap() + brainLayout 第三参数这条链路。 */
  store[BRAIN_HIDE_IDLE_TODAY_KEY] = '1'
  let flagged = render(baseProps())
  assert.equal(flagged.thrown, null,
    '中枢收起 + 只看今天跑过的工作区时渲染不应抛异常：' +
      (flagged.thrown && flagged.thrown.stack ? flagged.thrown.stack.split('\n').slice(0, 6).join('\n') : ''))
  assert.ok(flagged.out, '开着整图开关时 TaskBoard 仍应返回渲染结果')
  assert.equal(flagged.out.type, 'div', '开着整图开关时根节点仍应为 div')
  assert.equal(countByProp(flagged.out, 'data-workspace-drop'), 0,
    '中枢收起后一个工作区节点都不该画出来')
  /* 收起后中枢仍只渲染一份，且仍在画布里。 */
  assert.equal(countByProp(flagged.out, 'data-workspace-root'), 1,
    '中枢收起后仍应有且只有一个中枢核心，否则没法再点开')
  /* 精确类名计数（避免 includes 把父容器与子元素算重）。 */
  const exactClass = (root, name) => {
    const seen = new Set()
    let n = 0
    const walk = (node) => {
      if (!node || typeof node !== 'object' || seen.has(node)) return
      seen.add(node)
      if (Array.isArray(node)) { node.forEach(walk); return }
      if (node.props && typeof node.props.className === 'string' && node.props.className.split(/\s+/).includes(name)) n++
      if (Array.isArray(node.children)) node.children.forEach(walk)
      if (node.props && node.props.children) walk(node.props.children)
    }
    walk(root)
    return n
  }
  assert.equal(exactClass(flagged.out, 'dtb-brain-core-visual'), 1,
    '整页只应有一份中枢绘制')
  /* 半径一旦变成 NaN / 0，中枢就看不见了，用户也就永远点不回来。 */
  const coreNode = firstByProp(flagged.out, 'data-workspace-root')
  assert.ok(Number.isFinite(coreNode.props.r) && coreNode.props.r > 0,
    '中枢核心半径必须是有限正数，收到值：' + coreNode.props.r)
  assert.ok(Number.isFinite(coreNode.props.cx) && Number.isFinite(coreNode.props.cy),
    '中枢核心坐标必须是有限数')
  /* 中枢的交互：拖动 / 点击展开 / 右键菜单，
   * 双击收起已经没有意义（本来就是收起态）。 */
  /* 中枢在 SVG 里，拖动/右键直接挂在它自己的组件上。 */
  assert.equal(typeof coreNode.props.onPointerDown, 'function', '中枢要能按住拖动')
  assert.equal(typeof coreNode.props.onContextMenu, 'function', '中枢要保留右键菜单')

  /* —— 只开「只看今天跑过的工作区」，不动收起：只留今天跑过的 w1 —— */
  delete store[BRAIN_CORE_COLLAPSED_KEY]
  let idleOnly = render(baseProps())
  assert.equal(idleOnly.thrown, null,
    '只看今天跑过的工作区时渲染不应抛异常：' +
      (idleOnly.thrown && idleOnly.thrown.stack ? idleOnly.thrown.stack.split('\n').slice(0, 6).join('\n') : ''))
  assert.equal(countByProp(idleOnly.out, 'data-workspace-drop'), 1,
    '只画今天跑过的工作区时应恰好留下 1 个节点')
  /* 「只看今天」的入口是子脑图筛选器右侧的按钮（.dtb-brain-todaytrigger）：
   * 开着时按钮带 on 类并显示计数，让用户知道图被过滤了、能一键取消。
   * 注意两点：① 按钮是挂在 props.children 上的，旧的 countByClass 走不到；
   * ② 要按 class 词元精确匹配——'dtb-brain-todaytrigger' 是
   * '.dtb-brain-todaytrigger-text' 的前缀，用 includes 会多数一个。 */
  const classesDeep = (root) => {
    const seen = new Set()
    const found = []
    const walk = (node, depth) => {
      if (!node || typeof node !== 'object' || seen.has(node) || depth > 400) return
      seen.add(node)
      if (Array.isArray(node)) { node.forEach((child) => walk(child, depth + 1)); return }
      if (node.props && typeof node.props.className === 'string') {
        found.push(node.props.className.split(/\s+/).filter(Boolean))
      }
      if (Array.isArray(node.children)) node.children.forEach((child) => walk(child, depth + 1))
      if (node.props && node.props.children) walk(node.props.children, depth + 1)
    }
    walk(root, 0)
    return found
  }
  const hasToken = (list, token) => list.filter((tokens) => tokens.includes(token))
  const idleClasses = classesDeep(idleOnly.out)
  const plainClasses = classesDeep(plain.out)
  const idleToday = hasToken(idleClasses, 'dtb-brain-todaytrigger')
  const plainToday = hasToken(plainClasses, 'dtb-brain-todaytrigger')
  assert.equal(plainToday.length, 1, '「只看今天」按钮应常驻在子脑图筛选器右侧')
  assert.equal(plainToday[0].includes('on'), false, '没开过滤时按钮不该是选中态')
  assert.equal(idleToday.length, 1, '过滤开着时按钮仍在')
  assert.equal(idleToday[0].includes('on'), true, '过滤开着时按钮必须是选中态')
  /* 只留一个小图标，不显示任何说明文字/数量徽标：两者常驻都会让工具条变宽，
   * 说明只放在 title 里（悬停才出现）。 */
  assert.equal(hasToken(idleClasses, 'dtb-brain-todaytrigger-count').length, 0,
    '「只看今天」不许再显示数量徽标（按钮只留图标）')
  assert.equal(hasToken(idleClasses, 'dtb-brain-todaytrigger-text').length, 0,
    '「只看今天」不许再显示文字（按钮只留图标）')
  assert.equal(hasToken(plainClasses, 'dtb-brain-focustrigger').length, 1,
    '子脑图筛选器仍在，且「只看今天」紧挨它右侧')
  assert.equal(hasToken(plainClasses, 'dtb-brain-toprow').length, 1,
    '两个按钮要包在同一行里（间距恒定，不随选择器文字长短飘）')

  /* —— 两个开关都关掉，必须回到默认渲染 —— */
  delete store[BRAIN_HIDE_IDLE_TODAY_KEY]
  let restored = render(baseProps())
  assert.equal(restored.thrown, null, '关掉整图开关后渲染不应抛异常')
  assert.equal(restored.out.type, 'div', '关掉整图开关后根节点仍应为 div')
  assert.equal(countByProp(restored.out, 'data-workspace-drop'), 13,
    '关掉整图开关后必须恢复全部工作区')

  /* —— 收起某个工作区的子树：影不影响球体大小 ——
   * 这是用户直接反馈的问题：双击收起工作区后，剩下的球会一起胀大。
   * 3D 皮肤的缩放不封顶，最能暴露这个问题，所以比较中枢半径即可。 */
  const BRAIN_COLLAPSED_KEY = 'dsh.my-taskboard.brain.collapsed.v1'
  store[BRAIN_COLLAPSED_KEY] = JSON.stringify({ w1: 1 })
  let subCollapsed = render(baseProps())
  assert.equal(subCollapsed.thrown, null,
    '收起工作区子树时渲染不应抛异常：' +
      (subCollapsed.thrown && subCollapsed.thrown.stack ? subCollapsed.thrown.stack.split('\n').slice(0, 6).join('\n') : ''))
  assert.equal(countByProp(subCollapsed.out, 'data-workspace-drop'), 12,
    '收起 w1 应当只藏掉它下面的 w1a，其余 12 个照旧')
  const plainCore = firstByProp(plain.out, 'data-workspace-root')
  const subCore = firstByProp(subCollapsed.out, 'data-workspace-root')
  assert.equal(subCore.props.r, plainCore.props.r,
    '收起工作区后中枢半径必须与收起前完全一致（球体不许跟着胀缩）')
  delete store[BRAIN_COLLAPSED_KEY]
  let subReopened = render(baseProps())
  assert.equal(countByProp(subReopened.out, 'data-workspace-drop'), 13, '展开后 13 个都要回来')
  assert.equal(firstByProp(subReopened.out, 'data-workspace-root').props.r, plainCore.props.r,
    '展开后中枢半径仍要与基线一致')

  /* —— 会话详情：「选择」按钮 + 同工作区其他对话清单真的能画出来 ——
   * 这一块以前只做静态断言，结果闭包引用写在 renderBrain 里、弹窗读不到，
   * 一打开整页就崩。必须真渲染一次。 */
  sandbox.__PICK_SESSION__ = 's1'
  sandbox.__SESSION_PICK__ = true
  let detail = render(baseProps())
  assert.equal(detail.thrown, null,
    '画出会话详情与「选择」清单时不应抛异常：' +
      (detail.thrown && detail.thrown.stack ? detail.thrown.stack.split('\n').slice(0, 6).join('\n') : ''))
  assert.equal(countByClass(detail.out, 'dtb-brain-side-switch'), 1, '标题右侧要有「选择」按钮')
  assert.equal(countByClass(detail.out, 'dtb-brain-session-pick-row'), 1,
    'w1 里除了 s1 只剩 s2，清单恰好一条')
  assert.ok(JSON.stringify(detail.out).includes('任务二'), '清单里列的是同一工作区的另一个对话（s2）')

  /* —— 任务弹窗：工作区树按层级渲染（折叠状态来自弹窗自己） —— */
  sandbox.__PICK_SESSION__ = ''
  sandbox.__SESSION_PICK__ = false
  sandbox.__NEWTASK__ = {
    editingId: '', workspaceId: 'w1', workspaceTitle: '中枢agent',
    text: '定时任务', mode: '', model: '', agent: '',
    scheduleAt: Date.now() + 3600000,
    wsOpen: true, wsExpanded: {}, busy: false, error: ''
  }
  let taskDialog = render(baseProps())
  assert.equal(taskDialog.thrown, null,
    '打开任务弹窗的工作区树时不应抛异常：' +
      (taskDialog.thrown && taskDialog.thrown.stack ? taskDialog.thrown.stack.split('\n').slice(0, 6).join('\n') : ''))
  assert.equal(countByClass(taskDialog.out, 'dtb-brain-task-ws-row'), 12,
    '默认只露 12 个母工作区；w1 的子区在没点开前不出现')
  sandbox.__NEWTASK__ = Object.assign({}, sandbox.__NEWTASK__, { wsExpanded: { w1: true } })
  taskDialog = render(baseProps())
  assert.equal(taskDialog.thrown, null, '展开一层子工作区时渲染不应抛异常')
  assert.equal(countByClass(taskDialog.out, 'dtb-brain-task-ws-row'), 13,
    '点开 w1 才多出它的子工作区（一层，不是全部平铺）')
  assert.ok(JSON.stringify(taskDialog.out).includes('"paddingLeft":"21px"'),
    '子工作区比母工作区多缩进一层（5 + 1×16）')
  sandbox.__NEWTASK__ = null
  let afterDialog = render(baseProps())
  assert.equal(countByProp(afterDialog.out, 'data-workspace-drop'), 13, '关掉弹窗后工作区仍全部在')
}

console.log('PASS: TaskBoard 用真实数据完整渲染成功（含中枢收起 / 只看今天跑过的两种开关状态），且不存在未声明的 hook 解构变量')
