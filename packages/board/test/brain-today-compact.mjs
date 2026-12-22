/* 「只看今天跑过的工作区」必须真的**重新排布**，把剩下的工作区铺得更紧凑。
 *
 * 用户的原话：「完全没有起到紧凑排布的效果」「我是说当我仅显示今天运行过的
 * 工作区时 紧凑排布展示出来的工作区」「不要动全展开的效果」。
 *
 * 所以这里要钉住三件事：
 *   ① 打开「只看今天」时，剩下的工作区在环上**没有大空弧**——角度间隔均匀；
 *      而在全展开的布局里，被过滤掉的那些节点会留下明显更大的空洞。
 *   ② 全展开（keepOnly 为 null）的坐标与不传参数完全一致 —— 不许动它。
 *   ③ 过滤是「真的改几何」：剩下的节点不是沿用原位。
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

/* 12 个平级工作区，各挂一个对话。平级 → 都在第一层环上，角度分布看得最清楚。 */
const workspaces = []
const byId = {}
for (let i = 0; i < 12; i++) {
  const id = 'w' + String(i).padStart(2, '0')
  workspaces.push({ workspaceId: id, title: '工作区' + i, path: 'D:/t/' + id, managed: true })
  byId['s-' + id] = { id: 's-' + id, title: '对话 ' + i, cwd: 'D:/t/' + id, updatedAt: 200 - i, registeredWorkspaceId: id }
}
Object.assign(c, {
  archivedSet: {}, archivedIds: [],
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

/* 取第一层（平级工作区）节点的角度间隔。
 * 注意布局把纵轴压缩了 ys 倍，量角度前要先还原成真圆，否则间隔会交替大小。 */
function angularGaps(scene) {
  const flat = scene.ys || 1
  const pts = scene.items
    .map((node) => scene.pos[node.id])
    .filter(Boolean)
    .map((p) => Math.atan2((p.y - scene.cy) / flat, p.x - scene.cx))
    .sort((a, b) => a - b)
  const gaps = []
  for (let i = 1; i < pts.length; i++) gaps.push(pts[i] - pts[i - 1])
  if (pts.length > 1) gaps.push(pts[0] + Math.PI * 2 - pts[pts.length - 1])
  return gaps
}

const full = c.brainLayout(true, {}, null)
assert.equal(full.items.length, 12, '全展开应当包含全部 12 个工作区')

/* —— ① 只看今天：只留 4 个，角度必须均匀 —— */
/* 故意挑**不均匀**的几个（0/1/2/6）：这样在全展开坐标里挑出来会留下大段空弧，
 * 紧凑重排有没有生效才看得出来。 */
const keptIds = ['w00', 'w01', 'w02', 'w06']
const kept = Object.fromEntries(keptIds.map((id) => [id, 1]))
const today = c.brainLayout(true, {}, kept)

/* 祖先也要留下（这里都是顶层，所以只剩这 4 个）。
 * vm 里造出来的数组原型不同，断言前必须先转成本域的数组。 */
const todayIds = Array.from(today.items, (n) => n.id).sort()
assert.deepEqual(todayIds, keptIds.slice().sort(), '只画今天跑过的这几个')

const todayGaps = angularGaps(today)
const todayMin = Math.min(...todayGaps)
const todayMax = Math.max(...todayGaps)
assert.ok(todayMax - todayMin < 0.12,
  `只看今天时必须均匀铺开，不许留大空弧：间隔 ${todayGaps.map((g) => g.toFixed(3)).join(', ')}`)

/* —— ② 对照：全展开坐标里挑出同样这几个，会有明显更大的空弧 —— */
const fullGaps = angularGaps(full)
assert.ok(Math.max(...fullGaps) - Math.min(...fullGaps) < 0.12,
  '全展开的 12 个节点自身应当是均匀的')
const keptAngles = keptIds
  .map((id) => Math.atan2((full.pos[id].y - full.cy) / (full.ys || 1), full.pos[id].x - full.cx))
  .sort((a, b) => a - b)
const keptGaps = []
for (let i = 1; i < keptAngles.length; i++) keptGaps.push(keptAngles[i] - keptAngles[i - 1])
keptGaps.push(keptAngles[0] + Math.PI * 2 - keptAngles[keptAngles.length - 1])
assert.ok(Math.max(...keptGaps) > todayMax + 0.2,
  '紧凑重排必须把空弧填掉：'
  + `沿用旧位置时最大间隔 ${Math.max(...keptGaps).toFixed(3)}，重排后 ${todayMax.toFixed(3)}`)

/* —— ③ 剩下的节点确实换了位置（不是沿用原位） —— */
for (const id of todayIds) {
  const was = full.pos[id]
  const now = today.pos[id]
  assert.ok(was && now, '节点必须有坐标：' + id)
  const moved = Math.hypot(now.x - was.x, now.y - was.y)
  assert.ok(moved > 1, '只看今天时剩下的工作区要重新落位，不能原地不动：' + id + ' 位移 ' + moved.toFixed(2))
}

/* —— ④ 全展开不许被动到：不传参数与传 null 必须逐位一致 —— */
const fullOmitted = c.brainLayout(true, {})
assert.deepEqual(
  fullOmitKeys(fullOmitted), fullOmitKeys(full),
  '不传 keepOnly 与传 null 的坐标必须完全一致'
)
function fullOmitKeys(scene) {
  return Object.keys(scene.pos).sort().map((id) => [id, round(scene.pos[id].x), round(scene.pos[id].y)])
}
function round(value) { return Math.round(value * 1000) / 1000 }

/* 而且全展开的 12 个节点一个都不能少。 */
assert.equal(fullOmitted.items.length, 12, '全展开不能被过滤影响')
assert.equal(Object.keys(fullOmitted.pos).length, 12, '全展开必须为每个工作区给出坐标')

/* —— ⑤ 选中数量越少，剩下的越紧凑：轨道利用率（最小间隔）反而变大 —— */
const few = c.brainLayout(true, {}, { w00: 1, w06: 1 })
const fewGaps = angularGaps(few)
assert.equal(few.items.length, 2, '只留两个')
assert.ok(Math.min(...fewGaps) > Math.min(...keptGaps) - 1e-9,
  '留得越少，每个节点分到的角度越大（这才叫紧凑铺开）')

/* —— ⑥ 紧凑标记：只有「只看今天」才带 compactRings —— */
assert.equal(full.compactRings, false, '全展开不带紧凑标记，几何必须保持原样')
assert.equal(today.compactRings, true, '「只看今天」要带紧凑标记，交给场景层收紧')
/* 全展开传 null 时也不能带。 */
assert.equal(fullOmitted.compactRings, false, '不传 keepOnly 同样不带紧凑标记')

console.log('PASS: 「只看今天」真的重排并紧凑铺开（无大空弧），全展开布局一位不动')
