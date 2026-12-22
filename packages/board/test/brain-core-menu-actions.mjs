/* 中枢右键菜单（0.67.0 精简版）与两个整图开关的行为：
 *   ① 双击中枢 → toggleBrainCoreCollapsed（收起 / 展开全部工作区）
 *   ② 右键中枢 → 打开菜单，位置要夹在视口里，计数与当前状态要带进去
 *   ③ 菜单里只剩「今天没跑过的工作区」这一个开关：
 *      - 中枢输入、收起全部工作区、外观设置在齿轮里 三项都必须删掉
 *      - 文案随 hideIdle 翻转，点一下就关菜单并触发开关
 *
 * 菜单渲染函数会被单独抽进沙箱，那里读不到组件状态，所以打开菜单时必须
 * 把 collapsed / hideIdle / 计数一次性带进去——这条约定由本文件守住。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '      ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, 'missing method ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced method ' + name)
}

/* 极简 createElement：够菜单渲染用，返回带 props/children 的普通对象。 */
function element(type, props) {
  const children = Array.prototype.slice.call(arguments, 2).flat(Infinity).filter(c => c !== null && c !== undefined && c !== false)
  return { type, props: props || {}, children }
}

function makeSandbox(overrides) {
  const c = {
    Math, JSON, Object, Array, String, Number, isFinite,
    h: element,
    stopEvent: function () {},
    window: { innerWidth: 1200, innerHeight: 800 },
    notice: '',
    setNotice: function (value) { c.notice = value },
    toggled: [],
    menuClosed: false
  }
  Object.assign(c, overrides || {})
  c.setBrainCoreMenu = function (value) {
    if (value) c.opened = value
    else c.menuClosed = true
  }
  /* 打开中枢菜单时要顺手关掉另外两个右键菜单，沙箱里给它们记一笔。 */
  c.closed = []
  c.setBrainMenu = function () { c.closed.push('workspace') }
  c.setBrainSessionMenu = function () { c.closed.push('session') }
  c.setBrainNodeForkMenu = function () { c.closed.push('node-fork') }
  c.toggleBrainCoreCollapsed = function () { c.toggled.push('collapse'); c.coreCollapsed = !c.coreCollapsed }
  c.toggleBrainHideIdleToday = function () { c.toggled.push('idle'); c.hideIdle = !c.hideIdle }
  vm.createContext(c)
  vm.runInContext(method('openBrainCoreMenu'), c)
  vm.runInContext(method('renderBrainCoreMenu'), c)
  return c
}

/* 在渲染树里按文案找按钮。 */
function findButton(tree, text) {
  if (!tree || typeof tree !== 'object') return null
  if (Array.isArray(tree)) {
    for (const node of tree) { const hit = findButton(node, text); if (hit) return hit }
    return null
  }
  if (tree.children.some(c => c === text)) return tree
  return findButton(tree.children, text)
}

function allText(tree, out = []) {
  if (typeof tree === 'string') { out.push(tree); return out }
  if (!tree || typeof tree !== 'object') return out
  if (Array.isArray(tree)) { tree.forEach(node => allText(node, out)); return out }
  tree.children.forEach(node => allText(node, out))
  return out
}

/* 整棵树里所有按钮。 */
function allButtons(tree, out = []) {
  if (!tree || typeof tree !== 'object') return out
  if (Array.isArray(tree)) { tree.forEach(node => allButtons(node, out)); return out }
  if (tree.type === 'button') out.push(tree)
  tree.children.forEach(node => allButtons(node, out))
  return out
}

// —— ① 打开菜单：位置夹取 + 计数 + 状态 ——
let c = makeSandbox({
  brainCoreCollapsed: false,
  brainHideIdleToday: false,
  workspaces: [{ workspaceId: 'a' }, { workspaceId: 'b' }, { workspaceId: 'c' }],
  brainRanTodayMap: () => ({ a: 1, c: 2 })
})
let defaulted = false
c.openBrainCoreMenu({ preventDefault() { defaulted = true }, stopPropagation() {}, clientX: 5000, clientY: 5000 })
assert.equal(defaulted, true, '右键必须先 preventDefault，否则会同时弹出原生菜单')
const opened = c.opened
assert.ok(opened, 'should open the menu')
assert.equal(opened.x, 1200 - 260 - 8, '把菜单夹在视口右边界内（精简后宽 260）')
assert.equal(opened.y, 800 - 132 - 8, '把菜单夹在视口下边界内（精简后高 132）')
assert.equal(opened.ranCount, 2, '今天跑过的数量取自 brainRanTodayMap 的键数')
assert.equal(opened.total, 3, '总数取自已登记工作区')
assert.equal(opened.collapsed, false)
assert.equal(opened.hideIdle, false)
assert.deepEqual(c.closed, ['workspace', 'session', 'node-fork'],
  '打开中枢菜单时必须关掉工作区 / 会话 / 修改节点右键菜单，避免叠在一起')

/* 极小视口也不能出现负坐标。 */
c = makeSandbox({
  brainCoreCollapsed: true,
  brainHideIdleToday: true,
  workspaces: [{ workspaceId: 'a' }],
  brainRanTodayMap: () => ({ a: 1 })
})
c.window = { innerWidth: 100, innerHeight: 100 }
c.openBrainCoreMenu({ preventDefault() {}, stopPropagation() {}, clientX: -50, clientY: -50 })
assert.equal(c.opened.x, 8, '视口再小也要留 8px 边距')
assert.equal(c.opened.y, 8, '视口再小也要留 8px 边距')
assert.equal(c.opened.collapsed, true, '已收起状态要带进菜单')
assert.equal(c.opened.hideIdle, true, '已开启的状态要带进菜单')

// —— ② 未打开时不渲染 ——
c = makeSandbox({ brainCoreMenu: null })
assert.equal(c.renderBrainCoreMenu(), null, '没有菜单状态就不该渲染任何东西')

// —— ③ 精简后只剩一个开关 ——
c = makeSandbox({})
c.brainCoreMenu = { x: 10, y: 20, collapsed: false, hideIdle: false, ranCount: 2, total: 5 }
let tree = c.renderBrainCoreMenu()
assert.ok(tree, 'should render the menu')

const buttons = allButtons(tree)
assert.equal(buttons.length, 1, '菜单里只该剩一个按钮，实际 ' + buttons.length + ' 个')
assert.ok(findButton(tree, '隐藏今天没跑过的工作区'), '未隐藏时该项文案是「隐藏今天没跑过的工作区」')

/* 三样被删掉的东西不许回来。 */
assert.equal(findButton(tree, '收起全部工作区'), null, '「收起全部工作区」已删除（双击中枢即可）')
assert.equal(findButton(tree, '展开全部工作区'), null, '「展开全部工作区」已删除（双击中枢即可）')
assert.equal(findButton(tree, '外观设置在齿轮里'), null, '「外观设置在齿轮里」已删除')
assert.equal(findButton(tree, '中枢输入'), null, '中枢输入已挪到工具栏按钮，菜单里不许再有')
assert.equal(tree.children.some(n => n && n.props && n.props.className === 'dtb-core-menu-composer'), false,
  '菜单里不许再嵌输入框')

assert.ok(allText(tree).some(t => typeof t === 'string' && t.includes('今天跑过 2 / 共 5')), '要显示今天跑过几个')

// —— ④ 开启态文案翻转 ——
c = makeSandbox({})
c.brainCoreMenu = { x: 10, y: 20, collapsed: true, hideIdle: true, ranCount: 2, total: 5 }
tree = c.renderBrainCoreMenu()
assert.ok(findButton(tree, '显示今天没跑过的工作区'), '已隐藏时该项应变成「显示…」')
assert.equal(allButtons(tree).length, 1, '翻转文案后仍然只有一个按钮')

// —— ⑤ 今天一个都没跑过：该项禁用，避免点出一个空图 ——
c = makeSandbox({})
c.brainCoreMenu = { x: 10, y: 20, collapsed: false, hideIdle: false, ranCount: 0, total: 5 }
tree = c.renderBrainCoreMenu()
assert.equal(findButton(tree, '隐藏今天没跑过的工作区').props.disabled, true,
  '今天没有任何工作区跑过时，禁止开启这个开关')

// —— ⑥ 点击行为：先关菜单再切开关 ——
c = makeSandbox({})
c.brainCoreMenu = { x: 10, y: 20, collapsed: false, hideIdle: false, ranCount: 1, total: 2 }
tree = c.renderBrainCoreMenu()
findButton(tree, '隐藏今天没跑过的工作区').props.onClick()
assert.equal(c.menuClosed, true, '点菜单项应先关闭菜单')
assert.deepEqual(c.toggled, ['idle'], '点隐藏项只触发「只看今天跑过」开关')

// —— ⑦ 双击中枢的开关：写回状态 + 持久化 + 提示 ——
c = makeSandbox({})
const saved = {}
c.localStorage = {
  getItem: k => (k in saved ? saved[k] : null),
  setItem: (k, v) => { saved[k] = String(v) },
  removeItem: k => { delete saved[k] }
}
c.brainCoreCollapsed = false
c.setBrainCoreCollapsed = function (value) { c.brainCoreCollapsed = value }
c.brainHideIdleToday = false
c.setBrainHideIdleToday = function (value) { c.brainHideIdleToday = value }
for (const name of ['saveBrainCoreCollapsed', 'saveBrainHideIdleToday']) {
  const start = source.indexOf('    function ' + name + '(')
  assert.ok(start >= 0, 'missing ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) { vm.runInContext(source.slice(start, i + 1), c); break } }
  }
}
vm.runInContext(source.slice(source.indexOf('    var BRAIN_CORE_COLLAPSED_KEY'), source.indexOf('\n', source.indexOf('    var BRAIN_CORE_COLLAPSED_KEY'))), c)
vm.runInContext(source.slice(source.indexOf('    var BRAIN_HIDE_IDLE_TODAY_KEY'), source.indexOf('\n', source.indexOf('    var BRAIN_HIDE_IDLE_TODAY_KEY'))), c)
vm.runInContext(method('toggleBrainCoreCollapsed'), c)
vm.runInContext(method('toggleBrainHideIdleToday'), c)

c.toggleBrainCoreCollapsed()
assert.equal(c.brainCoreCollapsed, true, '第一次双击收起')
assert.equal(saved['dsh.my-taskboard.brain.coreCollapsed.v1'], '1', '收起状态要持久化')
assert.ok(c.notice.includes('收起'), '收起后要有提示：' + c.notice)
c.toggleBrainCoreCollapsed()
assert.equal(c.brainCoreCollapsed, false, '第二次双击展开')
assert.equal(saved['dsh.my-taskboard.brain.coreCollapsed.v1'], undefined, '展开后要清掉持久化键')

c.toggleBrainHideIdleToday()
assert.equal(c.brainHideIdleToday, true, '第一次开启「只看今天跑过」')
assert.equal(saved['dsh.my-taskboard.brain.hideIdleToday.v1'], '1', '开关要持久化')
assert.ok(c.notice.includes('隐藏'), '开启后要有提示：' + c.notice)
c.toggleBrainHideIdleToday()
assert.equal(c.brainHideIdleToday, false, '再点一次恢复全部')
assert.equal(saved['dsh.my-taskboard.brain.hideIdleToday.v1'], undefined, '关闭后要清掉持久化键')

console.log('PASS: 中枢右键菜单只剩「今天没跑过的工作区」开关 —— 位置夹取、计数、文案翻转、点击行为与持久化都正确')
