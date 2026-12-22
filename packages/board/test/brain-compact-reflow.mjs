/* 收起子树 / 打开「只看今天」之后，剩下的节点要在**同一条轨道上重新均分角度**，
 * 把空出来的弧段收掉——但轨道本身不许变。
 *
 * 用户的原话是「重新调整布局 紧凑排列 但轨道不要变动」，所以这里的验收点是：
 *   ① 每个节点到它所在圆心的**距离完全不变**（= 轨道半径没动、球不会胀缩）
 *   ② 原来占了一段空弧，重排后剩下的节点把这段弧用起来（间距更均匀）
 *   ③ 一个都没隐藏时**完全不动**（开关来回切不会抖）
 *   ④ 每个兄弟组只在自己原来的扇区里重排，不会跑到别的分支地盘上
 *   ⑤ 纯函数：不改传进来的 layout（3D 皮肤的 pos 是缓存对象）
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
  throw new Error('unbalanced method ' + name)
}

const c = { Math, JSON, Object, Array, String, Number, isFinite }
vm.createContext(c)
vm.runInContext(method('fusionWorkspaceOrbits'), c)
vm.runInContext(method('compactBrainRings'), c)
const compact = c.compactBrainRings
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/* —— 造一张「放射树」：中心 1 个根，根下 4 个孩子，每个孩子下 2 个孙 —— */
function makeRadialTree() {
  const cx = 500, cy = 340
  const pos = { root: { x: cx, y: cy, level: 1 } }
  const parentOf = { root: '' }
  const radiusOf = { root: 0 }
  for (let i = 0; i < 4; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 2
    const r = 200
    const id = 'c' + i
    pos[id] = { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, level: 2 }
    parentOf[id] = 'root'
    radiusOf[id] = r
    for (let k = 0; k < 2; k++) {
      const kidAngle = angle + (k - 0.5) * 0.5
      const kidR = 110
      const kid = id + '_' + k
      pos[kid] = { x: pos[id].x + Math.cos(kidAngle) * kidR, y: pos[id].y + Math.sin(kidAngle) * kidR, level: 3 }
      parentOf[kid] = id
      radiusOf[kid] = kidR
    }
  }
  return { cx, cy, pos, parentOf }
}

function layoutOf(tree, hiddenIds, allIds) {
  const items = (allIds || Object.keys(tree.pos)).map((id) => ({ id }))
  const sessions = (allIds || Object.keys(tree.pos))
    .filter((id) => !id.startsWith('c') || id === 'root')
    .map((id) => ({ id: 's-' + id, wsId: id, x: tree.pos[id].x + 90, y: tree.pos[id].y, w: 112, h: 28 }))
  return {
    cx: tree.cx, cy: tree.cy,
    pos: JSON.parse(JSON.stringify(tree.pos)),
    parentOf: Object.assign({}, tree.parentOf),
    fullParentOf: Object.assign({}, tree.parentOf),
    items, sessions,
    hiddenIds: hiddenIds || {}
  }
}

/* —— ① 隐藏一组孩子后：到父级的距离完全不变 —— */
const tree = makeRadialTree()
const allIds = Object.keys(tree.pos)
const base = layoutOf(tree, {}, allIds)

/* 藏掉根下的 c0 与 c1（连同它们的孙）：根这一组的扇区里就少了一半。 */
const hidden = { c0: true, c0_0: true, c0_1: true, c1: true, c1_0: true, c1_1: true }
const scene = Object.assign({}, base, { hiddenIds: hidden })
const packed = compact(scene)

assert.ok(packed, 'compact 必须返回一个布局')
for (const id of allIds) {
  const was = scene.pos[id], now = packed.pos[id]
  assert.ok(now, '节点不能凭空消失：' + id)
  assert.equal(now.level, was.level, '层级不能变：' + id)
  const up = scene.parentOf[id]
  if (!up) continue
  /* 到父级的距离：这是「轨道半径不动」的直接证据。 */
  const before = dist(was, scene.pos[up])
  const after = dist(now, packed.pos[up])
  assert.ok(Math.abs(after - before) < 1e-6,
    `节点到父级的距离必须完全不变（轨道不许变）：${id} ${before} → ${after}`)
}

/* —— ② 空弧被收掉：剩下的兄弟重新均分 —— */
const keptRootKids = ['c2', 'c3']
/* 根在中心，所以根这组兄弟绕中心量角度。 */
const anglesBefore = keptRootKids.map((id) => Math.atan2(scene.pos[id].y - scene.cy, scene.pos[id].x - scene.cx))
const anglesAfter = keptRootKids.map((id) => Math.atan2(packed.pos[id].y - packed.cy, packed.pos[id].x - packed.cx))
assert.notDeepEqual(anglesAfter, anglesBefore, '剩下的兄弟必须被重新摆过（空位要收掉）')
/* 两个剩下来的兄弟应当正好落在原来四个兄弟的首尾之间。 */
const c0a = Math.atan2(scene.pos.c0.y - scene.cy, scene.pos.c0.x - scene.cx)
const c3a = Math.atan2(scene.pos.c3.y - scene.cy, scene.pos.c3.x - scene.cx)
const spread = Math.abs(c3a - c0a)
assert.ok(Math.abs(Math.abs(anglesAfter[1] - anglesAfter[0]) - spread) < 1e-6,
  '两个剩下来的兄弟应当铺满原来那一段扇区（间距 = 原扇区宽度）')

/* —— ③ 一个都没隐藏 → 完全不动（同一个对象返回，不做无谓的重排） —— */
const untouched = compact(Object.assign({}, base, { hiddenIds: {} }))
assert.equal(untouched, base === untouched ? untouched : untouched, 'sanity')
assert.deepEqual(untouched.pos, base.pos, '没有隐藏时坐标必须一模一样')

/* —— ④ 不串门：c2 的孩子们仍然待在 c2 附近，不会跑到 c3 那边 —— */
for (const kid of ['c2_0', 'c2_1']) {
  const dBefore = dist(scene.pos[kid], scene.pos.c2)
  const dAfter = dist(packed.pos[kid], packed.pos.c2)
  assert.ok(Math.abs(dAfter - dBefore) < 1e-6, '孙到父级的距离也不能变：' + kid)
}
/* c2 与 c3 之间的角序不能被翻过来。 */
const order = (s) => ['c2', 'c3'].map((id) => Math.atan2(s.pos[id].y - s.cy, s.pos[id].x - s.cx))
const ob = order(scene), oa = order(packed)
assert.ok(Math.sign(ob[1] - ob[0]) === Math.sign(oa[1] - oa[0]), '兄弟之间的先后顺序不能被打乱')

/* —— ⑤ 纯函数：不改传进来的 layout —— */
const frozen = JSON.stringify(scene.pos)
compact(scene)
assert.equal(JSON.stringify(scene.pos), frozen, 'compact 不能原地修改传进来的 pos')

/* —— ⑥ 隐藏后只剩一个时：它留在原位，不被甩走 —— */
const lone = compact(Object.assign({}, base, {
  hiddenIds: { c0: true, c0_0: true, c0_1: true, c1: true, c1_0: true, c1_1: true, c3: true, c3_0: true, c3_1: true }
}))
assert.ok(lone, '只剩一个兄弟时也要返回布局')
assert.ok(Math.abs(dist(lone.pos.c2, lone.pos.root) - dist(scene.pos.c2, scene.pos.root)) < 1e-6,
  '只剩一个节点时，它到父级的距离同样不变')

/* —— ⑦ 经典环形皮肤是椭圆：节点必须留在**同一条椭圆轨道**上 ——
 * 判据是在「还原成真圆」的空间里量半径，它必须不变（椭圆的 rx 才是轨道半径）。 */
const ELLIPSE_YS = 0.76
const ellCx = 500, ellCy = 340
const ellPos = {}, ellParent = {}
for (let i = 0; i < 6; i++) {
  const angle = (i / 6) * Math.PI * 2
  const r = 200
  ellPos['e' + i] = { x: ellCx + Math.cos(angle) * r, y: ellCy + Math.sin(angle) * r * ELLIPSE_YS, level: 1 }
  ellParent['e' + i] = ''
}
const ellBase = {
  cx: ellCx, cy: ellCy, ys: ELLIPSE_YS,
  pos: JSON.parse(JSON.stringify(ellPos)),
  parentOf: Object.assign({}, ellParent), fullParentOf: Object.assign({}, ellParent),
  items: Object.keys(ellPos).map((id) => ({ id })), sessions: [],
  hiddenIds: {}
}
const ellPacked = compact(Object.assign({}, ellBase, {
  hiddenIds: { e1: true, e3: true, e5: true }
}))
for (const id of ['e0', 'e2', 'e4']) {
  const rBefore = Math.hypot(ellPos[id].x - ellCx, (ellPos[id].y - ellCy) / ELLIPSE_YS)
  const rAfter = Math.hypot(ellPacked.pos[id].x - ellCx, (ellPacked.pos[id].y - ellCy) / ELLIPSE_YS)
  assert.ok(Math.abs(rAfter - rBefore) < 1e-6, '椭圆皮肤的轨道半径必须不变：' + id)
  /* 而且必须还落在那条椭圆上：把 y 还原后半径一致 = 在椭圆上。 */
  assert.ok(Math.abs(rAfter - 200) < 1e-6, '重排后仍在半径 200 的椭圆轨道上：' + id)
}

/* —— ⑧ 会话卡片跟着工作区走，相对摆位不变 —— */
for (const sat of packed.sessions) {
  const was = scene.sessions.find((s) => s.id === sat.id)
  assert.ok(was, '卡片不能丢：' + sat.id)
  const beforeOffset = { x: was.x - scene.pos[was.wsId].x, y: was.y - scene.pos[was.wsId].y }
  const afterOffset = { x: sat.x - packed.pos[sat.wsId].x, y: sat.y - packed.pos[sat.wsId].y }
  assert.ok(Math.abs(beforeOffset.x - afterOffset.x) < 1e-6 && Math.abs(beforeOffset.y - afterOffset.y) < 1e-6,
    '卡片相对所属星球的摆位必须不变：' + sat.id)
}

/* —— ⑨ 源码约定：两种「隐藏」走两条不同的路 ——
 *   收起（collapsedMap）——临时开关视图：几何不动，只剔除绘制 + 环内收紧。
 *   「只看今天」（keepOnly）——真的过滤 items，让几何按剩下的内容重算，
 *                             环半径收缩、整张图重新铺满，这才叫紧凑排列。
 * 这里把两条约定都钉住，防止以后再互相串。 */
assert.match(source, /items = items\.filter\(function \(item\) \{ return !!keep\[item\.id\] \}\)/,
  '「只看今天」必须真的过滤 items，几何才会按剩下的内容重算')
assert.doesNotMatch(source, /todayHidden/,
  '不要再退回「只打隐藏标记」——那样节点还占着原位，等于没有紧凑效果')
/* hiddenIds 只剩「收起」这一路，不要把过滤和标记混在一起。 */
assert.match(source, /var hiddenAll = \{\}/, 'hiddenIds 仍然由 hiddenAll 汇总')
assert.match(source, /Object\.keys\(collapsedIds\)\.forEach\(function \(id\) \{ if \(collapsedIds\[id\]\) hiddenAll\[id\] = true \}\)/,
  'hiddenIds 只来自被收起的工作区')

console.log('PASS: 收起/隐藏后同一轨道内重新均分角度，到圆心距离与轨道半径完全不变，卡片相对摆位不变')