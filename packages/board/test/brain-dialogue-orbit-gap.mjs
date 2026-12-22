/* 工作区外圈那层「对话卡片轨道」不许互相套叠。
 *
 * 用户截图里的问题：两个工作区挨得近时，各自的虚线圆（对话卡片轨道）
 * 直接穿到一起，卡片也叠成一团。
 *
 * 根因是卡片环半径只按「自己有多少个对话」算（cardRingFloor），完全不看邻居。
 * 修法：布局阶段按「到最近邻居的净空」把过大的半径收紧——**只减不增**，
 * 并且留一个下限，保证卡片仍整个挂在球壁外侧、不会缩进球体里。
 *
 * 这里跑真实的 radialBrainScene，断言：
 *   ① 任意两个工作区的对话轨道圆不再相交（含留缝）
 *   ② 收紧要留下限：卡片环半径 >= 球半径 + 卡片半宽
 *   ③ 对话多的星球仍然拿到更大的环（收紧不会把所有环压成一样大）
 *   ④ 原本就宽松的布局不受影响（收紧只对冲突生效）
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

const c = { Math, JSON, Object, Array, String, Number, isFinite, Infinity, Set, Map }
vm.createContext(c)
vm.runInContext(method('normalizeBrainRotation'), c)
vm.runInContext(method('radialBrainScene'), c)
const scene = c.radialBrainScene

/* 造一台「两个顶级工作区、彼此靠得很近」的布局：这是重叠最容易发生的场景。 */
function build(opts) {
  const items = []
  const sessions = []
  opts.forEach((spec, index) => {
    items.push({ id: spec.id, title: spec.id, level: 1 })
    for (let i = 0; i < spec.sessions; i++) {
      sessions.push({ id: spec.id + '-s' + i, wsId: spec.id, title: '会话 ' + i, updatedAt: 100 - i })
    }
  })
  return {
    cx: 500, cy: 340,
    items,
    parentOf: Object.fromEntries(items.map((n) => [n.id, ''])),
    sessions, hiddenIds: {}
  }
}

function orbitsOf(layout) {
  const map = new Map()
  for (const sat of layout.sessions) {
    if (!Number.isFinite(sat.orbitRadius)) continue
    if (!map.has(sat.wsId)) map.set(sat.wsId, sat.orbitRadius)
  }
  return map
}

/* —— ① 两个挨得很近、对话都很多的工作区：轨道不能相交 —— */
const crowded = scene(build([
  { id: 'a', sessions: 8 },
  { id: 'b', sessions: 8 },
  { id: 'c', sessions: 6 },
  { id: 'd', sessions: 5 }
]), 0)
const orbits = orbitsOf(crowded)
assert.ok(orbits.size >= 2, '至少要有两个带对话轨道的工作区')

const ids = [...orbits.keys()]
let overlaps = 0
for (let i = 0; i < ids.length; i++) {
  for (let k = i + 1; k < ids.length; k++) {
    const first = crowded.pos[ids[i]], second = crowded.pos[ids[k]]
    const apart = Math.hypot(first.x - second.x, first.y - second.y)
    const need = orbits.get(ids[i]) + orbits.get(ids[k])
    if (apart < need - 0.5) overlaps++
  }
}
assert.equal(overlaps, 0, '任意两个工作区的对话轨道圆都不许相交（实测仍有 ' + overlaps + ' 对重叠）')

/* —— ② 下限：卡片环仍然整个挂在球壁外侧 —— *
 * 注意卡片自身也随全局 scale 缩小，所以判据要用**缩放后**的卡片半宽。 */
for (const id of ids) {
  const pos = crowded.pos[id]
  const r = orbits.get(id)
  const card = crowded.sessions.find((s) => s.wsId === id)
  assert.ok(card, '每个有轨道的工作区都应有卡片：' + id)
  assert.ok(r >= pos.w / 2 + card.w / 2 - 1,
    `卡片环半径不能缩到球体里：${id} r=${r} 球半径=${pos.w / 2} 卡片半宽=${card.w / 2}`)
}

/* —— ③ 对话多的星球，环仍然更大（不是一刀切压成同一个值） —— */
const many = scene(build([{ id: 'big', sessions: 12 }, { id: 'small', sessions: 2 }]), 0)
const manyOrbits = orbitsOf(many)
assert.ok(manyOrbits.has('big') && manyOrbits.has('small'), '两个工作区都应该有对话轨道')
assert.ok(manyOrbits.get('big') > manyOrbits.get('small'),
  '对话多的工作区必须拿到更大的卡片环（收紧不能把差异抹平）')

/* —— ④ 宽阔布局里环不被无谓地收紧 —— */
/* 只有一个工作区时没有邻居可冲突，环半径应当保持 cardRingFloor 的原值。 */
const solo = scene(build([{ id: 'only', sessions: 6 }]), 0)
const soloOrbits = orbitsOf(solo)
const soloR = soloOrbits.get('only')
const soloW = solo.pos.only.w
const soloCard = solo.sessions.find((s) => s.wsId === 'only')
/* cardRingFloor 的原始需求是「球半径 + 卡片半宽 + 14」（未缩放空间）。
 * 全局 scale 会同时缩小卡片与半径，所以换算到缩放后的空间里，
 * 那道 14 的缝也按同一比例缩小 —— 用卡片宽度的缩放比折算即可。 */
const soloGap = 14 * (soloCard.w / 112)
assert.ok(soloR >= soloW / 2 + soloCard.w / 2 + soloGap - 1,
  `没有邻居冲突时不应被收紧：r=${soloR} 期望>=${soloW / 2 + soloCard.w / 2 + soloGap}`)

/* —— ⑤ 源码约定：收紧逻辑只减不增，并且有下限 —— */
assert.match(source, /function shrinkDialogueOrbits\(\)|;\(function shrinkDialogueOrbits\(\)/,
  '应当有专门的对话轨道收紧逻辑')
const shrinkAt = source.indexOf('function shrinkDialogueOrbits')
assert.ok(shrinkAt > 0, '收紧函数应存在')
const shrinkBody = source.slice(shrinkAt, source.indexOf('queue.forEach', shrinkAt))
assert.match(shrinkBody, /Math\.min\(self\.localOrbitRadius, limit\)/, '只允许收紧，不允许放大')
assert.match(shrinkBody, /var hardFloor = self\.w \/ 2 \+ CARD_HALF_H/,
  '必须有硬下限（卡片贴住球壁），防止卡片缩进球体')
assert.match(shrinkBody, /Math\.max\(hardFloor, /, '最终半径不得低于硬下限')
assert.match(shrinkBody, /apart - other\.localOrbitRadius - 10/, '净空按「中心距 - 邻居环 - 缝」算')
/* 收紧必须发生在坐标最终确定之前，否则算完就没人用了。 */
assert.ok(shrinkAt < source.indexOf('planetOrbits.forEach(function (orbit) { extentX', shrinkAt),
  '收紧要排在算 extent / scale 之前')

console.log('PASS: 工作区对话卡片轨道按最近邻居净空收紧，不再互相套叠，且卡片仍挂在球壁外侧')
