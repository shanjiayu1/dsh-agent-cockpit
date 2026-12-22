/* 「只看今天」的扇形紧凑布局：
 *   · 有联系的工作区（父→子→孙）待在同一个扇形里；
 *   · 相邻两层轨道的半径差 = 两层里最大的两个对话框轨道半径之和 + 一条缝（10）；
 *   · 不缩放球体/卡片/对话框轨道；收尾只做居中；
 *   · 全展开的几何一位不动。
 *
 * 用户的原话：「紧凑布局是让有联系的工作区尽量呆在扇形区域里；两个轨道的
 * 半径差应只是略大于工作区球体的轨道半径和；不是让你缩小轨道半径，也不是
 * 增大球体大小」。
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
const VIEW_W = 1000, VIEW_H = 700
c.brainOwner = (summary) => (summary && summary.registeredWorkspaceId) || ''

function cardRingFloor(size, count) {
  let need = size / 2 + 56 + 14
  if (count > 1) need = Math.max(need, (Math.hypot(112, 28) + 12) / (2 * Math.sin(Math.PI / count)))
  return need
}
function contentBox(scene) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  const add = (x, y, rx, ry) => {
    minX = Math.min(minX, x - rx); maxX = Math.max(maxX, x + rx)
    minY = Math.min(minY, y - ry); maxY = Math.max(maxY, y + ry)
  }
  for (const p of Object.values(scene.pos)) {
    const r = Number.isFinite(p.localOrbitRadius) && p.localOrbitRadius > 0 ? p.localOrbitRadius : Math.max(p.w, p.h) / 2
    add(p.x, p.y, r, r)
  }
  for (const sat of scene.sessions) add(sat.x, sat.y, sat.w / 2, sat.h / 2)
  add(scene.cx, scene.cy, 54 * scene.neuralScale, 54 * scene.neuralScale)
  return { minX, maxX, minY, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 }
}

/* —— ① 收尾只居中：所有坐标平移同一个量，尺寸/轨道半径一位不动 —— */
{
  const scene = {
    cx: 300, cy: 200, neuralScale: .4, fusionScale: .4,
    pos: {
      a: { x: 320, y: 160, w: 40, h: 40, localOrbitRadius: 26 },
      b: { x: 380, y: 220, w: 40, h: 40, localOrbitRadius: 26 }
    },
    sessions: [{ id: 'sa', wsId: 'a', x: 320, y: 134, w: 40, h: 16 }, { id: 'sb', wsId: 'b', x: 380, y: 194, w: 40, h: 16 }],
    fusionRings: [{ level: 1, radius: 60, workspaceIds: ['a', 'b'], path: 'M 0 0' }]
  }
  const before = JSON.stringify(scene)
  const fitted = c.fitCompactBrainScene(scene)
  assert.equal(JSON.stringify(scene), before, '收尾函数不能原地修改入参')
  assert.equal(fitted.pos.a.w, scene.pos.a.w, '球尺寸不许变')
  assert.equal(fitted.pos.a.localOrbitRadius, scene.pos.a.localOrbitRadius, '轨道半径不许变')
  assert.equal(fitted.sessions[0].w, scene.sessions[0].w, '卡片尺寸不许变')
  assert.equal(fitted.fusionRings[0].radius, scene.fusionRings[0].radius, '层级轨道半径不许变')
  const dx = fitted.pos.a.x - scene.pos.a.x, dy = fitted.pos.a.y - scene.pos.a.y
  assert.ok(Math.abs((fitted.pos.b.x - scene.pos.b.x) - dx) < 1e-9 && Math.abs((fitted.pos.b.y - scene.pos.b.y) - dy) < 1e-9,
    '居中只能是整体平移，不能改变相对位置')
  assert.equal(Number(fitted.pos.a.x.toFixed(6)), Number((scene.pos.a.x + (fitted.cx - scene.cx)).toFixed(6)), '节点与中枢同步平移')
  const box = contentBox(fitted)
  assert.ok(Math.abs(box.cx - VIEW_W / 2) < .51 && Math.abs(box.cy - VIEW_H / 2) < .51,
    '内容必须落在画布中心：' + box.cx.toFixed(1) + ',' + box.cy.toFixed(1))
  assert.ok(Math.abs(fitted.cx - VIEW_W / 2) <= VIEW_W * 0.12 + .51 && Math.abs(fitted.cy - VIEW_H / 2) <= VIEW_H * 0.15 + .51,
    '中枢偏移必须受限')
}

/* —— ② 扇形紧凑场景 —— */
const workspaces = []
const sessionsById = {}
const TREE = {
  root: ['kid1', 'kid2', 'kid3', 'kid4'],
  kid1: ['gr1a', 'gr1b'],
  kid2: ['gr2a'],
  kid3: [],
  kid4: []
}
for (const id of Object.keys(TREE)) {
  workspaces.push({ workspaceId: id, title: id, path: 'D:/t/' + id, managed: true, parentWorkspaceId: id === 'root' ? '' : (Object.keys(TREE).find((key) => TREE[key].includes(id)) || '') })
}
for (const id of Object.keys(TREE)) {
  const n = id === 'root' ? 6 : (id.startsWith('kid') ? 3 : 2)
  for (let i = 0; i < n; i++) {
    sessionsById[id + '-s' + i] = { id: id + '-s' + i, title: id + ' 对话 ' + i, cwd: 'D:/t/' + id, updatedAt: 100 - i, registeredWorkspaceId: id }
  }
}
Object.assign(c, {
  archivedSet: {}, archivedIds: [], brainSessionHasExecution: () => true, brainSkin: 'radial3d',
  workspaces, wsTitle: {}, brainAliases: {}, brainAliasKey: (x) => x, localParents: {},
  brainArchives: {}, brainHiddenSessions: {}, brainAcpRuns: {},
  brainTooBroad: () => false, brainInside: (a, b) => a !== b && a.startsWith(b + '/'), brainKey: (x) => x,
  sessionList: { phase: 'ready', ids: Object.keys(sessionsById), byId: sessionsById }
})
const KEEP = { root: 1, kid1: 1, kid2: 1, kid3: 1, kid4: 1 }
const FULL_SCALE = .24

/* —— ④ 对话名额：筛选视图与全展开同一套规则（没运行过的对话也不隐藏） —— */
{
  const kept = c.brainLayout(true, {}, KEEP)
  const byOwner = {}
  for (const sat of kept.sessions) (byOwner[sat.wsId] ||= []).push(sat)
  const full = c.brainLayout(true, {}, null)
  const fullRoot = full.sessions.filter((sat) => sat.wsId === 'root' && !sat.fold)
  assert.equal(byOwner.root.filter((sat) => !sat.fold).length, fullRoot.length,
    '筛选视图必须显示与全展开同样多的对话，不能因为没在运行就藏起来')
  assert.equal(byOwner.root.filter((sat) => sat.fold).length, full.sessions.filter((sat) => sat.wsId === 'root' && sat.fold).length,
    '折叠卡数量也必须一致')
  assert.ok(fullRoot.length >= 6, '全展开本来就应该把 6 个对话都画出来')
  assert.equal(JSON.stringify(c.brainLayout(true, {})), JSON.stringify(c.brainLayout(true, {}, null)), '省略 keepOnly 等于全展开')
}

/* —— ⑤ 扇形 + 层级轨道半径差 + 尺寸不变 —— */
{
  const layout = Object.assign({}, c.brainLayout(true, {}, KEEP), { fullScale: FULL_SCALE })
  assert.equal(layout.compactRings, true, '筛选视图必须带紧凑标记')
  const scene = c.radialBrainScene(layout, 0)
  const ids = Object.keys(scene.pos)
  /* 尺寸：球径 = 基准尺寸 × fullScale；对话框轨道半径 = 同一套公式 × fullScale。 */
  for (const id of ids) {
    const point = scene.pos[id]
    const base = point.level === 1 ? 196 : 154
    const count = scene.sessions.filter((sat) => sat.wsId === id).length
    assert.ok(Math.abs(point.w - base * FULL_SCALE) < 1e-6, `球径必须等于全展开缩放（${id}）`)
    assert.ok(Math.abs(point.localOrbitRadius - cardRingFloor(base, count) * FULL_SCALE) < 1e-6,
      `对话框轨道半径必须用与全展开相同的公式（${id}）`)
  }
  /* 层级轨道半径差 = 两层最大对话框轨道半径之和 + 10。 */
  const byLevel = {}
  for (const id of ids) (byLevel[scene.pos[id].level] ||= []).push(scene.pos[id])
  const levels = Object.keys(byLevel).map(Number).sort((a, b) => a - b)
  const maxRing = (level) => Math.max(...byLevel[level].map((p) => p.localOrbitRadius))
  for (let i = 1; i < levels.length; i++) {
    const outer = levels[i], inner = levels[i - 1]
    const radii = new Set(byLevel[outer].map((p) => Number(Math.hypot(p.x - scene.cx, p.y - scene.cy).toFixed(6))))
    assert.equal(radii.size, 1, '同一层的节点必须落在同一圈轨道上')
    const ringRadius = [...radii][0]
    const expected = new Set(byLevel[inner].map((p) => Number(Math.hypot(p.x - scene.cx, p.y - scene.cy).toFixed(6))))
    assert.equal(expected.size, 1, '内层也必须共用一圈轨道')
    const innerRadius = [...expected][0]
    assert.ok(Math.abs((ringRadius - innerRadius) - (maxRing(inner) + maxRing(outer) + 10)) < 1e-6,
      `第 ${inner}→${outer} 层的半径差必须 = 两层最大对话框轨道之和 + 10：${(ringRadius - innerRadius).toFixed(2)}`)
  }
  /* 有联系的子树在同一个扇形里：父子角度差不超过 90°，整棵子树的角度跨度不超过 180°。 */
  for (const id of ids) {
    const parent = scene.parentOf[id]
    if (!parent) continue
    const a = scene.pos[id], b = scene.pos[parent]
    const delta = Math.abs(Math.atan2(Math.sin(a.angle - b.angle), Math.cos(a.angle - b.angle)))
    assert.ok(delta <= Math.PI / 2 + 1e-6, `${id} 必须待在父节点的扇形里：角度差 ${(delta * 180 / Math.PI).toFixed(1)}°`)
  }
  const level2 = (byLevel[2] || []).map((p) => p.angle)
  const spread = Math.max(...level2) - Math.min(...level2)
  assert.ok(spread <= Math.PI + 1e-6, '根节点的一层子节点必须收在一个扇形里，不能摊满整圈：' + (spread * 180 / Math.PI).toFixed(1) + '°')
  /* 任意两条对话框轨道圈都不相交（半径差保证；同一层靠弦长分开）。 */
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = scene.pos[ids[i]], b = scene.pos[ids[j]]
      const apart = Math.hypot(a.x - b.x, a.y - b.y)
      assert.ok(apart - a.localOrbitRadius - b.localOrbitRadius >= 10 - 1e-6,
        `轨道圈之间必须留出缝：${ids[i]}/${ids[j]} = ${(apart - a.localOrbitRadius - b.localOrbitRadius).toFixed(2)}`)
    }
  }
  /* 层级轨道只画扇形里用到的那段弧，不能画整圈。 */
  assert.ok(scene.fusionRings.every((ring) => typeof ring.arc === 'string'), '筛选视图的层级轨道必须带 arc 字段')
  assert.ok(scene.fusionRings.some((ring) => ring.arc && ring.arc.indexOf(' A') > 0), '扇形里的层级轨道至少要有一段是弧，不能全是整圈')
  for (const ring of scene.fusionRings) {
    if (!ring.arc) continue
    assert.match(ring.arc, /^M[\d.-]+,[\d.-]+ A[\d.-]+,[\d.-]+ 0 [01] 1 [\d.-]+,[\d.-]+$/, '弧路径必须是合法 SVG A 命令')
  }
  /* 收尾只居中：尺寸与轨道半径保持上式的结果。 */
  assert.ok(Math.abs(scene.fusionScale - FULL_SCALE) < 1e-6 && Math.abs(scene.neuralScale - FULL_SCALE * 1.5) < 1e-6,
    '整张图的缩放基准必须切到全展开尺寸')
  const box = contentBox(scene)
  assert.ok(box.minX >= 1 && box.maxX <= VIEW_W - 1 && box.minY >= 1 && box.maxY <= VIEW_H - 1, '内容不许被裁掉')
}

/* —— ⑤b 多个根 + 深层的密集场景：同层节点不许互相压到 —— */
{
  const prevWorkspaces = c.workspaces, prevSessions = c.sessionList
  const nodes = [], sessions = {}
  const addNode = (id, parent) => {
    nodes.push({ workspaceId: id, title: id, path: 'D:/dense/' + id, managed: true, parentWorkspaceId: parent || '' })
    for (let i = 0; i < 3; i++) sessions[id + '-s' + i] = { id: id + '-s' + i, title: '对话 ' + i, cwd: 'D:/dense/' + id, updatedAt: 50 - i, registeredWorkspaceId: id }
  }
  for (let r = 0; r < 2; r++) {
    const root = 'r' + r
    addNode(root, '')
    for (let k = 0; k < 3; k++) {
      const kid = root + 'k' + k
      addNode(kid, root)
      for (let g = 0; g < 2; g++) addNode(kid + 'g' + g, kid)
    }
  }
  c.workspaces = nodes
  c.sessionList = { phase: 'ready', ids: Object.keys(sessions), byId: sessions }
  const layout = Object.assign({}, c.brainLayout(true, {}, Object.fromEntries(nodes.map((n) => [n.workspaceId, 1]))), { fullScale: .2 })
  const scene = c.radialBrainScene(layout, 0)
  const byLevel = {}
  for (const id of Object.keys(scene.pos)) (byLevel[scene.pos[id].level] ||= []).push(scene.pos[id])
  for (const level of Object.keys(byLevel)) {
    const list = byLevel[level]
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const gap = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y) - list[i].localOrbitRadius - list[j].localOrbitRadius
        assert.ok(gap >= 10 - 1e-6, `第 ${level} 层的两个节点不许压在一起：${gap.toFixed(2)}`)
      }
    }
  }
  c.workspaces = prevWorkspaces
  c.sessionList = prevSessions
}

/* —— ⑥ 全展开不受扇形逻辑影响 —— */
{
  const plainLayout = c.brainLayout(true, {}, null)
  const legacy = c.radialBrainScene(plainLayout, 0)
  const legacyAgain = c.radialBrainScene(plainLayout, 0)
  assert.equal(JSON.stringify(legacy.pos), JSON.stringify(legacyAgain.pos), '全展开布局必须稳定')
  for (const ring of legacy.fusionRings) assert.equal(ring.arc, undefined, '全展开的层级轨道仍是整圈圆，不许带弧')
  for (const id of Object.keys(legacy.pos)) {
    const base = legacy.pos[id].level === 1 ? 196 : 154
    assert.ok(legacy.pos[id].w <= base, '全展开的球径不能比基准尺寸还大')
  }
}

/* —— ⑦ 源码约定 —— */
assert.match(source, /function compactRadialScene\(layout, rotation\)/, '筛选视图必须有独立的扇形布局')
assert.match(source, /if \(layout\.compactRings && Number\(layout\.fullScale\) > 0\) return fitCompactBrainScene\(compactRadialScene\(layout, rotation\)\)/,
  '只有筛选视图且拿到全展开缩放时才走扇形布局')
assert.match(source, /levelRadius\[depth\] = levelRadius\[depth - 1\] \+ \(maxRing\[depth - 1\] \|\| 0\) \+ \(maxRing\[depth\] \|\| 0\) \+ GAP/,
  '层级轨道半径差必须是两层最大对话轨道半径之和 + 缝隙')
assert.match(source, /var GAP = 10/, '缝隙常量是 10')
assert.match(source, /var sizeScale = compact && Number\(layout\.fullScale\) > 0 \? Number\(layout\.fullScale\) : scale/,
  '尺寸必须钉在全展开缩放上')
const fitBody = source.slice(source.indexOf('function fitCompactBrainScene('), source.indexOf('function compactRadialScene('))
assert.doesNotMatch(fitBody, /\*=\s*(shrink|sizeScale)|next\.w \*=/, '收尾函数不许缩放任何尺寸')
assert.match(source, /var shape = radial3d && ring\.arc \? 'path' : radial3d \? 'circle' : 'path'/, '径向皮肤有 arc 时必须画弧，否则退回整圈圆')
/* 名额不许因为「没在运行」就缩水：筛选视图用与全展开同一套 cap 规则。 */
assert.doesNotMatch(source, /filteredRadial/, '不要再给筛选视图单独砍对话名额')
assert.match(source, /var cap = threeD/, '对话名额必须与全展开共用一套规则')
assert.match(source, /capBasis/, '名额基数仍按完整目录的工作区数算')

console.log('PASS: 「只看今天」扇形紧凑：父子同扇形、层级半径差 = 两个对话轨道和 + 10、尺寸不变、全展开不动')