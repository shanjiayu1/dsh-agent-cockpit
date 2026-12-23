/* 子脑图筛选器的「其他工作区」项：
 *   · 外层工作区仍是最外圈独立项目（不被挂到任何母工作区下）；
 *   · 第 0 级「母工作区」候选里不再逐个列外层工作区，只给一个「其他工作区」筛选项；
 *   · 选中它（focusRoot='__other_projects__'）只显示外圈层工作区，并仍按外圈层排布。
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
  'radialBrainScene', 'stableFusionScene', 'brainLayout',
  'cockpitNormalizePath', 'cockpitIsInsideRoot', 'cockpitPartitionRoots']) {
  vm.runInContext(method(name), c)
}
c.brainOwner = (summary) => (summary && summary.registeredWorkspaceId) || ''

const GROUP = '__other_projects__'
const TREE = { 核心: ['DSH插件'], DSH插件: [], 科研: [], 视频: [] }
const OUTER = ['Daozai', 'Videos']
const parentOfName = { DSH插件: '核心' }
const workspaces = Object.keys(TREE).map((name) => ({
  workspaceId: name,
  title: name,
  path: 'D:/w/' + (parentOfName[name] ? parentOfName[name] + '/' : '') + name,
  managed: true,
  parentWorkspaceId: parentOfName[name] || ''
})).concat(OUTER.map((name) => ({
  workspaceId: name,
  title: name,
  path: name === 'Daozai' ? 'D:/apps/Daozai' : 'C:/Users/x/Videos',
  managed: true,
  parentWorkspaceId: ''
})))
const sessionsById = {}
for (const name of ['核心', 'DSH插件', '科研', '视频', 'Daozai', 'Videos']) {
  sessionsById[name + '-s0'] = { id: name + '-s0', title: name + ' 对话', cwd: name === 'Daozai' ? 'D:/apps/Daozai' : (name === 'Videos' ? 'C:/Users/x/Videos' : 'D:/w/' + (name === 'DSH插件' ? '' : name)), updatedAt: 1000, registeredWorkspaceId: name }
}
Object.assign(c, {
  archivedSet: {}, archivedIds: [], brainSessionHasExecution: () => true, brainSkin: 'radial3d',
  workspaces, wsTitle: {}, brainAliases: {}, brainAliasKey: (x) => x, localParents: {},
  brainArchives: {}, brainHiddenSessions: {}, brainAcpRuns: {},
  brainTooBroad: () => false, brainInside: (a, b) => a !== b && a.startsWith(b + '/'), brainKey: (x) => x,
  cockpitRootDir: 'D:/w', cockpitShowOthers: true,
  sessionList: { phase: 'ready', ids: Object.keys(sessionsById), byId: sessionsById }
})

/* ① 总网：外层工作区仍是独立的顶层根（外圈独立项目） */
{
  const hub = c.brainLayout(true, {}, null)
  assert.deepEqual(Array.from(hub.outerRootIds).sort(), OUTER.slice().sort(), '外层工作区仍归入 outerRootIds')
  for (const id of OUTER) assert.equal(hub.parentOf[id], '', '外层工作区 ' + id + ' 不挂在任何母工作区下')
  assert.ok(hub.rootIds.includes('核心') && hub.rootIds.includes('Daozai') && hub.rootIds.includes('Videos'), '总网 rootIds 仍包含外层工作区')
}

/* ② 选中「其他工作区」：只显示外圈层工作区，并且仍由外圈层渲染 */
{
  const focused = c.brainLayout(true, {}, null, 0, GROUP)
  const ids = Array.from(focused.items, (n) => n.id).sort()
  assert.deepEqual(ids, OUTER.slice().sort(), '「其他工作区」视图只包含外层工作区')
  assert.equal(focused.focusRoot, '', '不是普通母工作区的子脑图聚焦（不改画成紧凑扇形）')
  assert.equal(focused.compactRings, false, '保持总网式径向布局')
  assert.deepEqual(Array.from(focused.outerRootIds).sort(), OUTER.slice().sort(), '外层工作区仍按外圈层排布')
  for (const id of OUTER) assert.equal(focused.parentOf[id], '', id + ' 仍是顶层根')
  const wsIds = Array.from(focused.sessions, (s) => s.wsId).sort()
  assert.deepEqual(wsIds, OUTER.slice().sort(), '只挂外层工作区自己的对话')

  const scene = c.radialBrainScene(focused, 0)
  for (const id of OUTER) {
    assert.ok(scene.pos[id], id + ' 要有坐标')
    assert.equal(scene.pos[id].isOuterProject, true, id + ' 仍按外圈层独立项目绘制')
  }
  assert.equal(scene.pos['核心'], undefined, '主树母工作区不出现在「其他工作区」视图')
  assert.ok(scene.fusionRings.some((ring) => ring.isOuterRing === true), '保留外圈环（最外圈）')
}

/* ③ 普通母工作区聚焦行为不变 */
{
  const focusMain = c.brainLayout(true, {}, null, 0, '核心')
  const ids = Array.from(focusMain.items, (n) => n.id).sort()
  assert.deepEqual(ids, ['DSH插件', '核心'].sort(), '聚焦核心只留它的子树')
  assert.equal(focusMain.focusRoot, '核心', '普通母工作区聚焦标记保留')
  assert.equal(focusMain.compactRings, true, '普通子脑图仍进紧凑扇形')
}

/* ④ 筛选器第 0 级候选：剔除外层工作区、补一个「其他工作区」 */
const options = source.slice(source.indexOf('function focusOptionsOf(depth)'), source.indexOf('function focusLevelName(depth)'))
assert.match(options, /focusKids\[''\] \|\| brainRootIds \|\| \[\]\)\.filter\(function \(id\) \{ return !focusOuterSet\[id\] \}\)/, '第 0 级候选剔除外层工作区')
assert.match(options, /if \(focusOuterIds\.length && cockpitShowOthers\) levelRoots\.push\(OTHER_PROJECTS_FOCUS_ID\)/, '有外层工作区时只补一个「其他工作区」筛选项')
assert.match(source, /var focusOuterIds = Array\.isArray\(focusProbe\.outerRootIds\) \? focusProbe\.outerRootIds\.slice\(\) : \[\]/, '外层工作区集合来自完整网络的 outerRootIds')
assert.match(source, /if \(id === OTHER_PROJECTS_FOCUS_ID\) return focusOuterIds\.length/, '「其他工作区」选项的计数 = 外层工作区个数')
assert.match(source, /if \(focusRootNow === OTHER_PROJECTS_FOCUS_ID\) focusChain\.push\(OTHER_PROJECTS_FOCUS_ID\)/, '选中后筛选链保留「其他工作区」这一级')
assert.match(source, /function wsLabel\(id\) \{\s*\n\s*if \(!id\) return '未分配工作区'\s*\n\s*if \(id === OTHER_PROJECTS_FOCUS_ID\) return OTHER_PROJECTS_FOCUS_LABEL/, '「其他工作区」显示名')
assert.match(source, /var OTHER_PROJECTS_FOCUS_LABEL = '其他工作区'/, '标签常量')
assert.match(source, /if \(focusRoot === '__other_projects__'\) \{/, 'brainLayout 识别「其他工作区」筛选值')

console.log('PASS: 子脑图筛选器「其他工作区」——外层工作区只在外圈层展示、筛选器只留一项')
