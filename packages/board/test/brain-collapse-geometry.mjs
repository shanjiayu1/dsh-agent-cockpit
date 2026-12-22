/* 收起 / 展开工作区时，球体的**大小与位置必须一动不动**。
 *
 * 背景：整张图的缩放是按内容量反比算的。以前收起子树是把节点从 items 里
 * 直接删掉，内容变少 → 缩放变大 → 所有球一起胀大；展开又缩回去。用户看到
 * 的就是「每双击一次，球跳一下」。
 *
 * 现在收起只决定「画不画」：几何一律按完整树算，被收起的节点仍然占着位置
 * （躺在 allItems / pos 里），只是不进绘制列表。这里守住这条不变量：
 *   1. 收起前后，仍然可见的节点坐标完全一致
 *   2. 轨道半径、主环半径、纵向压缩比完全一致
 *   3. 保留下来的对话卡片位置完全一致
 *   4. allItems 是完整树，items 才是可见集，hiddenIds 精确标记被藏起来的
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

const c = { Math, JSON, Object, Array, String, Number, isFinite }
vm.createContext(c)
for (const name of ['brainVisibleParents', 'brainArchiveMask', 'reconcileBrainWorkspaceArchives', 'brainConversationCatalog', 'brainTooBroad', 'brainKey', 'brainInside', 'brainDescendantCount']) {
  vm.runInContext(method(name, '    '), c)
}
c.brainOwner = (summary) => (summary && summary.registeredWorkspaceId) || ''
vm.runInContext(method('brainLayout'), c)

/* 一棵够宽的树：root 下面挂 5 个子工作区，每个子工作区再挂 2 个孙。
 * 层级和数量都够多，缩放不会卡在上限 1，几何变化才看得出来。 */
function makeTree() {
  const workspaces = [{ workspaceId: 'root', title: '根', path: 'D:/tree/root', managed: true }]
  const byId = {}
  for (let i = 1; i <= 5; i++) {
    const id = 'c' + i
    workspaces.push({ workspaceId: id, title: '子' + i, path: 'D:/tree/root/c' + i, managed: true, parentWorkspaceId: 'root' })
    for (let k = 1; k <= 2; k++) {
      const gid = 'g' + i + k
      workspaces.push({ workspaceId: gid, title: '孙' + i + k, path: 'D:/tree/root/c' + i + '/g' + k, managed: true, parentWorkspaceId: id })
      byId['s-' + gid] = { id: 's-' + gid, title: '孙对话 ' + gid, cwd: 'D:/tree/root/c' + i + '/g' + k, updatedAt: 10 + i * 2 + k, registeredWorkspaceId: gid }
    }
    byId['s-' + id] = { id: 's-' + id, title: '子对话 ' + id, cwd: 'D:/tree/root/c' + i, updatedAt: 5 + i, registeredWorkspaceId: id }
  }
  Object.assign(c, {
    archivedSet: {},
    archivedIds: [],
    brainSessionHasExecution: () => true,
    brainSkin: 'radial3d',
    workspaces,
    wsTitle: {}, brainAliases: {}, brainAliasKey: (x) => x, localParents: {},
    brainArchives: {}, brainHiddenSessions: {}, brainAcpRuns: {},
    brainTooBroad: () => false,
    brainInside: (a, b) => a !== b && a.startsWith(b + '/'),
    brainKey: (x) => x,
    sessionList: { phase: 'ready', ids: Object.keys(byId), byId }
  })
}

makeTree()
const base = c.brainLayout(true, {})

/* —— ① 收起一棵大子树：可见节点必须原地不动 —— */
const shut = c.brainLayout(true, { c1: 1 })
assert.ok(shut.items.length < base.items.length, '收起应当减少可见节点数')
assert.equal(shut.allItems.length, base.items.length, '完整树的大小不变')

for (const node of shut.items) {
  const was = base.pos[node.id]
  const now = shut.pos[node.id]
  assert.ok(was, '可见节点在完整树里必须有坐标：' + node.id)
  assert.ok(now, '可见节点在收起后仍必须有坐标：' + node.id)
  assert.equal(now.x, was.x, '可见节点 X 不能因为收起而移动：' + node.id)
  assert.equal(now.y, was.y, '可见节点 Y 不能因为收起而移动：' + node.id)
  assert.equal(now.level, was.level, '层级不能因为收起而改变：' + node.id)
}

/* —— ② 轨道 / 缩放参数必须完全一致（球体大小的来源） —— */
assert.equal(shut.mainR, base.mainR, '主环半径不能因为收起而变化')
assert.equal(shut.ys, base.ys, '纵向压缩比不能因为收起而变化')
assert.equal(shut.cx, base.cx, '中心 X 不能变')
assert.equal(shut.cy, base.cy, '中心 Y 不能变')
assert.deepEqual(
  shut.rings.map((r) => [r.level, r.r, r.count]),
  base.rings.map((r) => [r.level, r.r, r.count]),
  '每层轨道半径与该层节点数必须完全一致，否则星球会重新排布/胀缩'
)

/* —— ③ 留下来的对话卡片也不能挪 —— */
const baseSat = new Map(base.sessions.map((s) => [s.id, s]))
assert.ok(shut.sessions.length < base.sessions.length, '收起子树应当带走它的对话卡片')
for (const sat of shut.sessions) {
  const was = baseSat.get(sat.id)
  assert.ok(was, '留下来的卡片在收起前也必须存在：' + sat.id)
  assert.equal(sat.x, was.x, '卡片 X 不能因为收起而移动：' + sat.id)
  assert.equal(sat.y, was.y, '卡片 Y 不能因为收起而移动：' + sat.id)
  assert.equal(sat.w, was.w, '卡片宽度不能变：' + sat.id)
  assert.equal(sat.h, was.h, '卡片高度不能变：' + sat.id)
}

/* —— ④ 可见集 / 完整树 / 隐藏集的关系 —— */
const baseIds = new Set(base.items.map((n) => n.id))
const hidden = Object.keys(shut.hiddenIds).filter((id) => shut.hiddenIds[id])
assert.ok(hidden.length > 0, '收起必须产生隐藏节点')
for (const id of hidden) {
  assert.ok(baseIds.has(id), '隐藏的节点必须本来就在图里：' + id)
  assert.ok(!shut.items.some((n) => n.id === id), '隐藏的节点不能出现在绘制列表里：' + id)
  assert.ok(shut.allItems.some((n) => n.id === id), '隐藏的节点必须仍在完整树里（占着位置）：' + id)
}
/* 可见集 = 完整树 − 隐藏集 */
assert.equal(shut.items.length, shut.allItems.length - hidden.length, '可见集应当正好是完整树减掉隐藏集')

/* —— ⑤ 展开回来必须和从未收起的布局逐位相同 —— */
const reopened = c.brainLayout(true, {})
assert.deepEqual(Object.keys(reopened.pos).sort(), Object.keys(base.pos).sort(), '展开后坐标表必须完整回来')
for (const node of base.items) {
  assert.equal(reopened.pos[node.id].x, base.pos[node.id].x, '展开后 X 必须与从未收起时一致：' + node.id)
  assert.equal(reopened.pos[node.id].y, base.pos[node.id].y, '展开后 Y 必须与从未收起时一致：' + node.id)
}
assert.deepEqual(reopened.rings, base.rings, '展开后轨道必须与从未收起时一致')

/* —— ⑥ 收起的根自己必须留下（收起的是它的子树，不是它） —— */
assert.ok(shut.items.some((n) => n.id === 'c1'), '被收起的工作区自己要留着当入口')
assert.ok(!shut.items.some((n) => n.id === 'g11'), '它的子工作区要被藏起来')

/* —— ⑦ 往返多次不漂移（大小一旦算错就会累积） —— */
for (let round = 0; round < 3; round++) {
  const a = c.brainLayout(true, { c1: 1 })
  assert.equal(a.mainR, base.mainR, 'round ' + round + ': 收起时主环半径仍不变')
  assert.deepEqual(a.rings.map((r) => r.r), base.rings.map((r) => r.r), 'round ' + round + ': 收起时轨道半径仍不变')
}

console.log('PASS: 收起/展开工作区时坐标、轨道半径与卡片位置完全不变（几何按完整树算）')