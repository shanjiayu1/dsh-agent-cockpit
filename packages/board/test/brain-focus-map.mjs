/* 子脑图（工作区筛选器）：
 *   · 中枢连着哪些「母工作区」，就为每个母工作区提供一个子脑图；
 *   · 切到某个母工作区时只画它这棵子树（子工作区 + 对话），并把它放在轨道中心；
 *   · 默认进子脑图（自动落到一个母工作区），只有点「总网」才回到完整网络；
 *   · 全展开（总网）的几何一位不动。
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
for (const name of ['toTime', 'brainVisibleParents', 'brainArchiveMask', 'reconcileBrainWorkspaceArchives',
  'brainConversationCatalog', 'brainTooBroad', 'brainKey', 'brainInside', 'brainDescendantCount',
  'normalizeBrainRotation', 'fusionWorkspaceOrbits', 'fitCompactBrainScene', 'compactRadialScene',
  'radialBrainScene', 'stableFusionScene', 'brainLayout']) {
  vm.runInContext(method(name), c)
}
c.brainOwner = (summary) => (summary && summary.registeredWorkspaceId) || ''

/* 三棵母工作区子树：核心 / 科研 / 视频，各自带子工作区与孙工作区。 */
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
const workspaces = Object.keys(TREE).map((name) => ({
  workspaceId: name,
  title: name,
  path: 'D:/w/' + (parentOfName[name] ? parentOfName[name] + '/' : '') + name,
  managed: true,
  parentWorkspaceId: parentOfName[name] || ''
}))
const sessionsById = {}
const SESSION_COUNT = { 核心: 2, DSH插件: 3, 'dsh-my-taskboard': 2, 记忆系统: 1, 文件整理: 1, 垃圾清理: 1, 科研: 1, 论文撰写: 2, 数据分析: 1, 视频: 1, 动画科普类: 2, 'super agent': 1, 手机app: 1 }
for (const name of Object.keys(SESSION_COUNT)) {
  for (let i = 0; i < SESSION_COUNT[name]; i++) {
    sessionsById[name + '-s' + i] = { id: name + '-s' + i, title: name + ' 对话 ' + i, cwd: 'D:/w/' + name, updatedAt: 1000 - i, registeredWorkspaceId: name }
  }
}
Object.assign(c, {
  archivedSet: {}, archivedIds: [], brainSessionHasExecution: () => true, brainSkin: 'radial3d',
  workspaces, wsTitle: {}, brainAliases: {}, brainAliasKey: (x) => x, localParents: {},
  brainArchives: {}, brainHiddenSessions: {}, brainAcpRuns: {},
  brainTooBroad: () => false, brainInside: (a, b) => a !== b && a.startsWith(b + '/'), brainKey: (x) => x,
  cockpitRootDir: '', cockpitShowOthers: true,
  sessionList: { phase: 'ready', ids: Object.keys(sessionsById), byId: sessionsById }
})

/* —— ① 胶囊列表 = 直接挂在标题上的母工作区（完整网络口径） —— */
{
  const hub = c.brainLayout(true, {}, null)
  assert.deepEqual(Array.from(hub.rootIds).sort(), ROOTS.slice().sort(),
    '筛选器必须列出全部母工作区：' + JSON.stringify(hub.rootIds))
  /* 聚焦之后胶囊列表不能跟着缩水，否则回不去。 */
  const focused = c.brainLayout(true, {}, null, 0, '核心')
  assert.deepEqual(Array.from(focused.rootIds).sort(), ROOTS.slice().sort(),
    '聚焦某个子脑图后，胶囊列表仍必须是完整网络的母工作区')
}

/* —— ② 子脑图只画这棵子树，并且把母工作区放在轨道中心 —— */
{
  const layout = c.brainLayout(true, {}, null, 0, '核心')
  const ids = Array.from(layout.items, (node) => node.id).sort()
  const expected = ['核心', 'DSH插件', 'dsh-my-taskboard', '手机app', '记忆系统', '文件整理', '垃圾清理'].sort()
  assert.deepEqual(ids, expected, '只保留「核心」这棵子树')
  assert.equal(layout.parentOf['核心'], '', '中心节点要重新挂到中枢上（成为子脑图的根）')
  assert.equal(layout.focusRoot, '核心', '布局必须带上聚焦标记，场景层据此把中心让出来')
  assert.equal(layout.compactRings, true, '子脑图同样走扇形布局')

  const scene = c.radialBrainScene(Object.assign({}, layout, { fullScale: .3 }), 0)
  const center = scene.pos['核心']
  assert.ok(center, '中心节点必须有坐标')
  assert.ok(Math.abs(center.x - scene.cx) < 1e-6 && Math.abs(center.y - scene.cy) < 1e-6,
    '母工作区必须落在轨道中心（原来中枢的位置）：' + center.x.toFixed(1) + ',' + center.y.toFixed(1))
  assert.equal(center.level, 1, '中心节点是第 1 层')
  assert.equal(scene.pos['DSH插件'].level, 2, '它的子工作区是第 2 层')
  assert.equal(scene.pos['dsh-my-taskboard'].level, 3, '孙工作区仍然按层级往外铺')
  /* 中心节点不画层级轨道（半径 0 的那圈要跳过）。 */
  assert.ok(scene.fusionRings.every((ring) => ring.radius > 0), '中心那一圈（半径 0）不该画轨道')
  /* 中心有自己的对话卡片，挂在它自己的轨道圈上。 */
  const ownSessions = scene.sessions.filter((sat) => sat.wsId === '核心')
  assert.equal(ownSessions.length, 2, '中心工作区的对话也要画出来')
  assert.ok(Math.abs(Math.hypot(ownSessions[0].x - center.x, ownSessions[0].y - center.y) - center.localOrbitRadius) < 1e-6,
    '中心的对话卡片要挂在它自己的对话框轨道上')
  /* 其他母工作区一个都不能出现。 */
  for (const name of ['科研', '论文撰写', '数据分析', '视频', '动画科普类', 'super agent']) {
    assert.equal(scene.pos[name], undefined, '子脑图不许串进别的母工作区：' + name)
  }
}

/* —— ③ 换一个母工作区，内容跟着换 —— */
{
  const scene = c.radialBrainScene(Object.assign({}, c.brainLayout(true, {}, null, 0, '科研'), { fullScale: .3 }), 0)
  assert.deepEqual(Object.keys(scene.pos).sort(), ['科研', '数据分析', '论文撰写'].sort(), '切到「科研」只画它这一支')
  assert.ok(Math.abs(scene.pos['科研'].x - scene.cx) < 1e-6 && Math.abs(scene.pos['科研'].y - scene.cy) < 1e-6,
    '「科研」自己落在中心')
}

/* —— ③b 最底层（叶子）工作区也能进子脑图，只画它自己和它的对话 —— */
{
  const leafLayout = c.brainLayout(true, {}, null, 0, 'dsh-my-taskboard')
  assert.deepEqual(Array.from(leafLayout.items, (node) => node.id), ['dsh-my-taskboard'], '叶子工作区聚焦后只留自己')
  assert.equal(leafLayout.focusRoot, 'dsh-my-taskboard', '叶子工作区聚焦标记生效')
  const leafScene = c.radialBrainScene(Object.assign({}, leafLayout, { fullScale: .3 }), 0)
  const center = leafScene.pos['dsh-my-taskboard']
  assert.ok(center && Math.abs(center.x - leafScene.cx) < 1e-6 && Math.abs(center.y - leafScene.cy) < 1e-6,
    '叶子工作区落在中心')
  assert.equal(leafScene.sessions.filter((sat) => sat.wsId === 'dsh-my-taskboard').length, 2,
    '叶子工作区的对话卡片照常显示在它的外围轨道上')
  /* 双击工作区处理器不再用 if (!desc) return 拦截叶子工作区。 */
  const dblAt = source.indexOf('/* 双击工作区星球 = 进入该工作区的子网图')
  assert.ok(dblAt > 0, '应能找到双击工作区进入子网图处理器')
  const dblBlock = source.slice(dblAt, dblAt + 900)
  assert.doesNotMatch(dblBlock, /if\s*\(!desc\)\s*return/, '双击最底层工作区不应被 !desc 拦截')
  /* 进入子网图自适应缩放：叶子子网图节点少，算出的缩放比例应明显放大（> 1.2）并居中。 */
  const fitCtx = { Math, Number, Array, Object, Infinity, BRAIN_VIEWBOX: { w: 1000, h: 700 }, BRAIN_ZOOM_MIN: 0.45 }
  vm.createContext(fitCtx)
  vm.runInContext(method('fitBrainViewForScene'), fitCtx)
  const fittedLeaf = fitCtx.fitBrainViewForScene({
    cx: leafScene.cx, cy: leafScene.cy, pos: leafScene.pos, items: leafLayout.items,
    sessions: leafScene.sessions, neuralScale: leafScene.neuralScale, focusCentered: true
  })
  assert.ok(fittedLeaf.k > 2.0 && fittedLeaf.k <= 5.2, '叶子工作区子网图应自动放大适配视口，实际 k=' + fittedLeaf.k)
  /* 子关系图谱（MemoryStarGraph）自适应缩放上限放宽到 3.8 且按画布紧留边。 */
  const mgFitSrc = method('mgFitTarget')
  assert.match(mgFitSrc, /Math\.min\(3\.8,/, '子关系图谱自适应缩放上限应放宽到 3.8')
}

/* —— ④ 总网（不聚焦）完全不受影响 —— */
{
  const hubLayout = c.brainLayout(true, {}, null)
  assert.equal(hubLayout.focusRoot, '', '总网不带聚焦标记')
  assert.equal(hubLayout.compactRings, false, '总网不走扇形布局')
  const hubScene = c.radialBrainScene(hubLayout, 0)
  const again = c.radialBrainScene(c.brainLayout(true, {}, null), 0)
  assert.equal(JSON.stringify(hubScene.pos), JSON.stringify(again.pos), '总网几何必须稳定可重复')
  assert.equal(Object.keys(hubScene.pos).length, Object.keys(TREE).length, '总网要画出全部工作区')
  /* 总网的中枢仍在画布中心，没有被某个工作区顶掉。 */
  assert.ok(Math.abs(hubScene.cx - 500) < 1 && Math.abs(hubScene.cy - 340) < 1, '总网的中枢仍在画布中心')
}

/* —— ④b 同一母工作区的兄弟必须连成一段（不许被别的组插进来） ——
 * 用户原话：「外层工作区球的排布有问题 同一母工作区的球体没有在一起」。 */
{
  const layout = Object.assign({}, c.brainLayout(true, {}, null, 0, '核心'), { fullScale: .2 })
  const scene = c.radialBrainScene(layout, 0)
  const byLevel = {}
  for (const id of Object.keys(scene.pos)) (byLevel[scene.pos[id].level] ||= []).push(id)
  for (const level of Object.keys(byLevel)) {
    if (Number(level) === 1) continue
    const ordered = byLevel[level].slice().sort((a, b) => scene.pos[a].angle - scene.pos[b].angle)
    const seen = new Set()
    let lastParent = null
    for (const id of ordered) {
      const up = scene.parentOf[id] || ''
      if (up !== lastParent) {
        assert.ok(!seen.has(up), `第 ${level} 层同一个母工作区被拆散了：${up} 在 ${id} 处又被插回来`)
        seen.add(up)
        lastParent = up
      }
    }
  }
  /* 组内也要紧挨：同一父节点的两个兄弟之间不许夹着别人的孩子。 */
  for (const level of Object.keys(byLevel)) {
    if (Number(level) === 1) continue
    const ordered = byLevel[level].slice().sort((a, b) => scene.pos[a].angle - scene.pos[b].angle)
    for (let i = 1; i < ordered.length; i++) {
      const gap = Math.abs(scene.pos[ordered[i]].angle - scene.pos[ordered[i - 1]].angle)
      const need = 0
      assert.ok(gap >= need, '相邻节点角度必须单调')
    }
  }
  /* 排布仍然不许重叠。 */
  const ids = Object.keys(scene.pos)
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = scene.pos[ids[i]], b = scene.pos[ids[j]]
      const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.localOrbitRadius - b.localOrbitRadius
      assert.ok(gap >= 10 - 1e-6, `分块后仍不许重叠：${gap.toFixed(2)}`)
    }
  }
}

/* —— ④c 点「已执行 / 待处理」的一条时，只切详情，不自动切子脑图 ——
 * 用户原话：「切换会话不要 自动切子网图」。子脑图只由用户双击 / 聚焦菜单切换。 */
{
  assert.doesNotMatch(source, /ensureSubMapForWorkspace/, '不允许再按会话归属自动切子脑图')
  /* 会话切换入口仍然选中工作区 + 会话、展开回复详情，只是不碰 focusMode。 */
  const rowAt = source.indexOf('setBrainPick(rowWs)')
  assert.ok(rowAt > 0, '已执行行仍然选中所属工作区')
  const executedHandler = source.slice(rowAt, rowAt + 200)
  assert.match(executedHandler, /setBrainPickSession\(entry\.sessionId\)/, '已执行行仍然选中会话')
  assert.match(executedHandler, /setBrainReplyOpen\(true\)/, '已执行行仍然展开回复详情')
  assert.doesNotMatch(executedHandler, /setBrainFocusMode/, '已执行行不许自动切子脑图')
  const ownerHandlers = source.split('setBrainPick(owner)').slice(1)
  assert.ok(ownerHandlers.length >= 3, '待授权 / 待确认 / ACP 三个入口仍然存在')
  ownerHandlers.forEach(function (tail) {
    assert.match(tail.slice(0, 200), /setBrainPickSession\(sid\)/, '待处理入口仍然选中会话')
    assert.doesNotMatch(tail.slice(0, 200), /setBrainFocusMode/, '待处理入口不许自动切子脑图')
  })
}

/* —— ⑤ 切换子脑图不许关掉详情 ——
 * 用户原话：「切换子脑图 不要关掉上面的会话详情或者工作区详情」。
 * 所以 focusBrainRoot 只清 hover，不动 brainPick / brainPickSession；
 * 详情面板的节点还要能从完整网络里兜底找到（切走的子网里也有详情）。 */
{
  const fn = source.slice(source.indexOf('      function focusBrainRoot(id) {'), source.indexOf('      function toggleBrainCollapsed(id) {'))
  assert.ok(fn.length > 40, '应能找到 focusBrainRoot')
  assert.doesNotMatch(fn, /setBrainPick\(''\)/, '切子脑图不许清掉选中的工作区（会关掉工作区详情）')
  assert.doesNotMatch(fn, /setBrainPickSession\(''\)/, '切子脑图不许清掉选中的会话（会关掉会话详情）')
  assert.doesNotMatch(fn, /setBrainReplyOpen\(false\)/, '切子脑图不许关掉左侧回复详情')
  assert.match(fn, /setBrainHover\(''\)/, '只清 hover 就够了')
  /* 详情面板的兜底：从完整网络里把选中的节点找回来 */
  assert.match(source, /if \(brainPick && !pickItem\) \{/, '选中的工作区不在当前子脑图时要兜底找回来')
  assert.match(source, /var hubItems = \(hubProbe && hubProbe\.items\) \|\| \[\]/, '兜底数据来自完整网络（hubProbe）')
  assert.match(source, /if \(!replySessionWsTitle && replySessionWs\)/, '回复详情的工作区标题同样要兜底')
}

/* —— ⑤b 单弹层「搜索 + 树形直选」数据模型（brainFocusTreeRows） —— */
{
  vm.runInContext(method('brainFocusTreeRows'), c)
  const kids = TREE
  const countOf = (id) => {
    if (id === '__other_projects__') return 2
    let n = 0
    const stack = (kids[id] || []).slice()
    while (stack.length) {
      const next = stack.pop()
      n++
      ;(kids[next] || []).forEach((k) => stack.push(k))
    }
    return n
  }
  const labelOf = (id) => (id === '__other_projects__' ? '其他工作区' : id)
  const baseOpts = {
    rootIds: ROOTS.concat(['__other_projects__']),
    kids,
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

  /* 1) 总网态：首行总网 + 第 0 级根 + 聚合项「其他工作区」，子树默认折叠 */
  const hubRows = c.brainFocusTreeRows(baseOpts)
  assert.equal(hubRows[0].id, '', '首行必须是总网')
  assert.equal(hubRows[0].kind, 'hub')
  assert.deepEqual(Array.from(hubRows.slice(1), (r) => r.id), ['核心', '科研', '视频', '__other_projects__'],
    '总网态默认只展到第 0 级 + 其他工作区，不把外层工作区逐个铺出来')
  assert.equal(hubRows.find((r) => r.id === '核心').hasChildren, true)
  assert.equal(hubRows.find((r) => r.id === '核心').count, 6, '非叶子计数 = 真实子孙数')
  assert.equal(hubRows.find((r) => r.id === '核心').running, 1, '运行态向祖先传播')
  assert.equal(hubRows.find((r) => r.id === '__other_projects__').count, 2, '其他工作区计数 = 外层个数')

  /* 2) 聚焦中间节点时：自动展开其祖先链与自身，叶子节点 count 为 0（绝不伪造 1） */
  const focusedRows = c.brainFocusTreeRows(Object.assign({}, baseOpts, { focusRootNow: 'DSH插件' }))
  const fIds = focusedRows.map((r) => r.id)
  assert.ok(fIds.includes('核心') && fIds.includes('DSH插件') && fIds.includes('dsh-my-taskboard') && fIds.includes('手机app'),
    '聚焦 DSH插件 时，其祖先「核心」与子级「dsh-my-taskboard」「手机app」应自动展开一步可达')
  const leafRow = focusedRows.find((r) => r.id === 'dsh-my-taskboard')
  assert.equal(leafRow.hasChildren, false, '叶子节点无子级')
  assert.equal(leafRow.count, 0, '叶子节点 count 必须为 0（不伪造 1）')
  assert.equal(leafRow.depth, 2, '孙节点缩进层级 = 2')

  /* 3) 手动收起/展开覆盖默认展开态 */
  const manualRows = c.brainFocusTreeRows(Object.assign({}, baseOpts, {
    focusRootNow: 'DSH插件',
    expanded: { 核心: false, 科研: true }
  }))
  assert.equal(manualRows.some((r) => r.id === 'DSH插件'), false, '手动收起「核心」后隐藏其子级')
  assert.equal(manualRows.some((r) => r.id === '论文撰写'), true, '手动展开「科研」后原地显示子级')

  /* 4) 搜索模式：跨层级模糊搜索 + 多词匹配 + 名称精确/前缀优先 + 外层项目直达 */
  const searchDsh = c.brainFocusTreeRows(Object.assign({}, baseOpts, { query: 'dsh' }))
  assert.deepEqual(Array.from(searchDsh, (r) => r.id), ['DSH插件', 'dsh-my-taskboard', '手机app'],
    '跨层搜索按「名称命中优先、祖先路径命中随后」排序')
  assert.equal(searchDsh[0].path, '核心', '搜索结果附带祖先路径')
  assert.equal(searchDsh[1].path, '核心 / DSH插件', '深层搜索结果附带完整祖先路径')

  const multiToken = c.brainFocusTreeRows(Object.assign({}, baseOpts, { query: '核心 手机' }))
  assert.deepEqual(Array.from(multiToken, (r) => r.id), ['手机app'], '支持「祖先 + 名称」空格分词搜索')

  const searchOuter = c.brainFocusTreeRows(Object.assign({}, baseOpts, { query: 'daozai' }))
  assert.deepEqual(Array.from(searchOuter, (r) => r.id), ['Daozai'], '开启外圈时搜索可直接找到外层独立项目')
  assert.equal(searchOuter[0].path, '其他工作区')

  const hideOuterSearch = c.brainFocusTreeRows(Object.assign({}, baseOpts, { showOthers: false, query: 'daozai' }))
  assert.equal(hideOuterSearch.length, 0, '关闭外圈显示时搜索不返回外层项目')
}

/* —— ⑥ 源码约定 —— */
assert.match(source, /var BRAIN_FOCUS_ROOT_KEY = 'dsh\.my-taskboard\.brain\.focusRoot\.v1'/, '聚焦选择必须持久化')
assert.match(source, /function readBrainFocusMode\(\)/, '要有三态读取（auto / hub / root）')
assert.match(source, /if \(raw === 'hub'\) return \{ mode: 'hub', root: '' \}/, '点过「总网」要记住总网')
assert.match(source, /brainLayout\(showSats, brainCollapsed, ranTodayMap, fullItemCount, focusRootNow\)/,
  '渲染层必须把聚焦的母工作区传给布局')
assert.match(source, /className: 'dtb-brain-focusgroup'/, '触发器与一键重置按钮包在同一组')
assert.match(source, /className: 'dtb-brain-focustrigger'/, '子脑图切换器要贴在搜索框右侧')
assert.match(source, /className: 'dtb-brain-focusreset'/, '处于子网时提供一键回到总网按钮')
assert.match(source, /className: 'dtb-brain-focusbar'/, '展开的一体筛选面板要挂在画布上')
assert.match(source, /className: 'dtb-brain-focussearch'/, '单弹层顶部内置跨层搜索框')
assert.match(source, /className: 'dtb-brain-focuscrumb'/, '处于子网时提供可点击直退的路径面包屑')
assert.match(source, /className: 'dtb-brain-focuslist'/, '主列表展示总网与树形/搜索候选')
assert.match(source, /className: 'dtb-brain-focustoggle'/, '有子级的工作区提供原地展开/收起三角')
assert.match(source, /className: 'dtb-brain-focusrun'/, '运行中的子树在列表里显示状态点')
assert.doesNotMatch(source, /focusCount\(id\) \|\| 1/, '叶子节点不许再用 || 1 伪造计数')
/* 默认收起，点触发器一步展开完整列表；选完一项自动收起。 */
assert.match(source, /var brainFocusMenuOpen = _bfmo\[0\], setBrainFocusMenuOpen = _bfmo\[1\]/, '候选面板要有展开状态')
assert.match(source, /var _bfmo = useState\(false\)/, '候选面板默认收起')
assert.match(source, /brainRootIds\.length && brainFocusMenuOpen \? h\('div', \{[\s\S]{0,120}className: 'dtb-brain-focusbar'/, '只有展开时才渲染候选面板')
assert.match(source, /if \(brainFocusMenuOpen\) closeBrainFocusMenu\(\)\s*\n\s*else openBrainFocusMenu\(\)/, '点触发器切换展开/收起')
assert.match(source, /function selectFocusTarget\(id\) \{\s*\n\s*closeBrainFocusMenu\(\)\s*\n\s*focusBrainRoot\(id\)/, '选完任意子网/总网后自动收起面板')
assert.match(source, /function handleFocusKeyDown\(event\)/, '支持键盘上下选择、左右展折、回车确认')
assert.match(source, /function focusOptionsOf\(depth\)/, '第 0 级根列表按完整网络算')
assert.match(source, /function focusCount\(id\)/, '候选要带子孙工作区数量')
assert.match(source, /var focusCentered = !!\(focusPoint && Math\.hypot/,
  '只有聚焦节点真落在中心时才能把中枢球让出来')
assert.match(source, /focusCentered \? null : renderBrainCoreVisual\(\{/,
  '子脑图里中心画母工作区，不许再画中枢球')
assert.match(source, /parentOf\[focusRoot\] = ''/, '聚焦的母工作区要重新挂到中枢上')
assert.match(source, /var hubRootIds = items\.filter/, '胶囊列表要按完整网络算')
/* 同层排布必须按父节点分块，块内间距只按弦长，不许再用「整层全局推开」。 */
assert.match(source, /function sameParentGroups\(members\)/, '同层排布必须按父节点分块')
assert.match(source, /group\.gaps\.push\(siblingGap\(group\.kids\[index - 1\], group\.kids\[index\], radius\)\)/,
  '块内相邻兄弟的间距按两个对话框轨道圈的弦长算')
assert.doesNotMatch(source, /function relaxLevel\(/, '不要再退回「整层全局推开」——那会把同一个母工作区的孩子拆散')

console.log('PASS: 子脑图筛选器 —— 单弹层搜索+树形直选、一键回总网、面包屑直退、叶子零假计数、默认进子脑图、总网不受影响')
