/* 子脑图选择器（方案 A：单弹层「搜索 + 面包屑 + 树形直选」一体面板）：
 *   · 点触发器一步展开完整候选（不再需要二次点击层级胶囊）；
 *   · 树形模式默认展开当前聚焦节点的祖先链与自身，叶子节点 count = 0（不伪造 1）；
 *   · 跨层搜索支持空格分词、祖先路径匹配、名称前缀优先，外层项目开启时也可直搜；
 *   · 选中任意子网/总网自动收起面板；处于子网时触发器附一键 × 回总网、悬停显示完整路径；
 *   · 键盘支持 ↑↓ 选择、▸/◂ 展折、Enter 切换、Esc 先清搜索再关面板。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '    ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, 'missing method ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}

const c = { Math, JSON, Object, Array, String, Number, isFinite, Infinity, Set, Map }
vm.createContext(c)
vm.runInContext(method('brainFocusTreeRows'), c)

const TREE = {
  核心: ['DSH插件', '记忆系统', '文件整理'],
  科研: ['论文撰写', '数据分析'],
  视频: ['动画科普类'],
  DSH插件: ['dsh-my-taskboard', '手机app'],
  记忆系统: [],
  文件整理: ['垃圾清理'],
  论文撰写: [],
  数据分析: [],
  动画科普类: ['super agent'],
  'dsh-my-taskboard': [],
  手机app: [],
  垃圾清理: [],
  'super agent': []
}
const ROOTS = ['核心', '科研', '视频']
const parentOfName = {}
for (const key of Object.keys(TREE)) for (const kid of TREE[key]) parentOfName[kid] = key

const countOf = (id) => {
  if (id === '__other_projects__') return 2
  let n = 0
  const stack = (TREE[id] || []).slice()
  while (stack.length) {
    const next = stack.pop()
    n++
    ;(TREE[next] || []).forEach((k) => stack.push(k))
  }
  return n
}
const labelOf = (id) => (id === '__other_projects__' ? '其他工作区' : id)
const baseOpts = {
  rootIds: ROOTS.concat(['__other_projects__']),
  kids: TREE,
  parentOf: parentOfName,
  labelOf,
  countOf,
  outerIds: ['Daozai', 'Videos'],
  showOthers: true,
  otherGroupId: '__other_projects__',
  focusRootNow: '',
  expanded: {},
  query: '',
  runningOf: { 核心: 1, DSH插件: 1, 'dsh-my-taskboard': 1 },
  totalCount: Object.keys(TREE).length + 2
}

/* ① 总网态：首行总网 + 第 0 级根 + 聚合项「其他工作区」，子树默认折叠 */
{
  const hubRows = c.brainFocusTreeRows(baseOpts)
  assert.equal(hubRows[0].id, '', '首行必须是总网')
  assert.equal(hubRows[0].kind, 'hub')
  assert.equal(hubRows[0].count, 15, '总网显示完整工作区总数')
  assert.deepEqual(Array.from(hubRows.slice(1), (r) => r.id), ['核心', '科研', '视频', '__other_projects__'],
    '总网态默认展到第 0 级 + 其他工作区，外层工作区不逐个铺开')
  assert.equal(hubRows.find((r) => r.id === '核心').hasChildren, true)
  assert.equal(hubRows.find((r) => r.id === '核心').count, 6, '非叶子计数 = 真实子孙数')
  assert.equal(hubRows.find((r) => r.id === '核心').running, 1, '运行态传播到祖先')
  assert.equal(hubRows.find((r) => r.id === '__other_projects__').count, 2, '其他工作区计数 = 外层个数')
  assert.equal(hubRows.find((r) => r.id === '__other_projects__').hasChildren, false, '其他工作区不可展开成子级')
}

/* ② 聚焦中间节点时：自动展开祖先链与自身，叶子节点 count 为 0（绝不伪造 1） */
{
  const focusedRows = c.brainFocusTreeRows(Object.assign({}, baseOpts, { focusRootNow: 'DSH插件' }))
  const fIds = focusedRows.map((r) => r.id)
  assert.ok(fIds.includes('核心') && fIds.includes('DSH插件') && fIds.includes('dsh-my-taskboard') && fIds.includes('手机app'),
    '聚焦 DSH插件 时，祖先「核心」与子级应自动展开一步可达')
  const dshRow = focusedRows.find((r) => r.id === 'DSH插件')
  assert.equal(dshRow.depth, 1)
  assert.equal(dshRow.expanded, true)
  const leafRow = focusedRows.find((r) => r.id === 'dsh-my-taskboard')
  assert.equal(leafRow.hasChildren, false, '叶子节点无子级')
  assert.equal(leafRow.count, 0, '叶子节点 count 必须为 0（不伪造 1）')
  assert.equal(leafRow.depth, 2, '孙节点缩进层级 = 2')
  assert.equal(leafRow.parentId, 'DSH插件', '记录直接父级用于键盘左键跳回父节点')
}

/* ③ 手动收起/展开覆盖默认展开态 */
{
  const manualRows = c.brainFocusTreeRows(Object.assign({}, baseOpts, {
    focusRootNow: 'DSH插件',
    expanded: { 核心: false, 科研: true }
  }))
  assert.equal(manualRows.some((r) => r.id === 'DSH插件'), false, '手动收起「核心」后隐藏其子级')
  assert.equal(manualRows.some((r) => r.id === '论文撰写'), true, '手动展开「科研」后原地显示子级')
}

/* ④ 搜索模式：跨层级模糊搜索 + 空格分词 + 名称精确/前缀优先 + 外层项目直达 */
{
  const searchDsh = c.brainFocusTreeRows(Object.assign({}, baseOpts, { query: 'dsh' }))
  assert.deepEqual(Array.from(searchDsh, (r) => r.id), ['DSH插件', 'dsh-my-taskboard', '手机app'],
    '跨层搜索按「名称命中优先、祖先路径命中随后」排序')
  assert.equal(searchDsh[0].path, '核心', '搜索结果附带祖先路径')
  assert.equal(searchDsh[1].path, '核心 / DSH插件', '深层搜索结果附带完整祖先路径')

  const multiToken = c.brainFocusTreeRows(Object.assign({}, baseOpts, { query: '核心 手机' }))
  assert.deepEqual(Array.from(multiToken, (r) => r.id), ['手机app'], '支持「祖先 + 名称」空格分词搜索')

  const exactFirst = c.brainFocusTreeRows(Object.assign({}, baseOpts, { query: '核心' }))
  assert.equal(exactFirst[0].id, '核心', '名称精确匹配排在仅祖先路径匹配之前')

  const searchHub = c.brainFocusTreeRows(Object.assign({}, baseOpts, { query: '总网' }))
  assert.equal(searchHub[0].id, '', '搜索「总网」可直达总网')

  const searchOuter = c.brainFocusTreeRows(Object.assign({}, baseOpts, { query: 'daozai' }))
  assert.deepEqual(Array.from(searchOuter, (r) => r.id), ['Daozai'], '开启外圈时搜索可直接找到外层独立项目')
  assert.equal(searchOuter[0].path, '其他工作区')

  const hideOuterSearch = c.brainFocusTreeRows(Object.assign({}, baseOpts, { showOthers: false, query: 'daozai' }))
  assert.equal(hideOuterSearch.length, 0, '关闭外圈显示时搜索不返回外层项目')
}

/* ⑤ 源码结构与交互护栏 */
assert.match(source, /className: 'dtb-brain-focusgroup'/, '触发器与一键重置按钮包在同一组')
assert.match(source, /className: 'dtb-brain-focusreset'/, '处于子网时提供一键回到总网按钮')
assert.match(source, /className: 'dtb-brain-focussearch'/, '单弹层顶部内置跨层搜索框')
assert.match(source, /className: 'dtb-brain-focuscrumb'/, '处于子网时提供可点击直退的路径面包屑')
assert.match(source, /className: 'dtb-brain-focuslist'/, '主列表展示总网与树形/搜索候选')
assert.match(source, /className: 'dtb-brain-focustoggle'/, '有子级的工作区提供原地展开/收起三角')
assert.match(source, /className: 'dtb-brain-focusrun'/, '运行中的子树在列表里显示状态点')
assert.doesNotMatch(source, /focusCount\(id\) \|\| 1/, '叶子节点不许再用 || 1 伪造计数')
assert.match(source, /function selectFocusTarget\(id\) \{\s*\n\s*closeBrainFocusMenu\(\)\s*\n\s*focusBrainRoot\(id\)/,
  '选完任意子网/总网后自动收起面板')
assert.match(source, /function handleFocusKeyDown\(event\)/, '支持键盘上下选择、左右展折、回车确认')

console.log('PASS: 子脑图选择器（方案 A）—— 单弹层搜索+树形直选、一键回总网、面包屑直退、叶子零假计数、键盘导航全部通过')
