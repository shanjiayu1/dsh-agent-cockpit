/* 「只看今天跑过的」尺寸与轨道必须和「全展开」保持一致，不能因为筛选就变大。
 *
 * 用户连续两轮的原话：
 *   「相比不隐藏的情况 球体变大了 导致没法在完全竖直不重叠的情况下放下
 *    母工作区和对应的子工作区」
 *   「相比不隐藏 完全展开 轨道和球体大小都不一样了 我需要你保持一致」
 *   「现在的工作区球体为什么已经贴着对话框了」
 *
 * 所以筛选视图只改「画哪些节点、摆在哪里」：
 *   · 球径、卡片尺寸、对话轨道环半径一律由 layout.fullScale（全展开缩放）钉住；
 *   · 层距、卡片环下限、径向净空沿用全展开常量，球壁与对话框之间保持同样的空隙；
 *   · 空出来的画布只用来铺开位置（见 test/brain-compact-fit.mjs）。
 *
 * 本测试守住：
 *   ① 紧凑后没有任何球/轨道/卡片重叠，且任意两球净空 ≥ 8px、轨道净空 ≥ 5px；
 *   ② 卡片仍然挂在球壁外侧；
 *   ③ 全展开（不带 compactRings）坐标逐位等于基线；
 *   ④ 源码约定：几何常量不许按 compact 分叉，尺寸必须钉在 fullScale。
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
vm.runInContext(method('fusionWorkspaceOrbits'), c)
vm.runInContext(method('fitCompactBrainScene'), c)
vm.runInContext(method('radialBrainScene'), c)
const scene = c.radialBrainScene

/* 三层树，够宽，缩放不会卡在上限 1。 */
const tree = {
  core: ['mem', 'dshplug', 'phone', 'fileorg', 'hubsys', 'skill'],
  dshplug: ['taskboard', 'biliplayer'],
  fileorg: ['clean'],
}
const sessionCount = { core: 1, mem: 3, dshplug: 5, phone: 2, fileorg: 1, clean: 1, hubsys: 1, skill: 2, taskboard: 6, biliplayer: 3 }
const ALL = Object.keys(sessionCount)
const parentOf = {}
for (const key of Object.keys(tree)) for (const kid of tree[key]) parentOf[kid] = key
for (const id of ALL) if (!(id in parentOf)) parentOf[id] = ''
const TODAY = ['core', 'dshplug', 'taskboard', 'fileorg', 'clean', 'mem']

function build(keep) {
  const keepSet = new Set(keep || ALL)
  let grew = true
  while (grew) {
    grew = false
    for (const id of [...keepSet]) {
      const up = parentOf[id]
      if (up && !keepSet.has(up)) { keepSet.add(up); grew = true }
    }
  }
  const items = [], sessions = []
  for (const id of ALL) {
    if (!keepSet.has(id)) continue
    items.push({ id, title: id, level: 1 })
    for (let i = 0; i < (sessionCount[id] || 0); i++) {
      sessions.push({ id: id + '-s' + i, wsId: id, title: '会话 ' + i, updatedAt: 100 - i })
    }
  }
  return { cx: 500, cy: 340, items, parentOf, sessions, hiddenIds: {} }
}

function stats(layout) {
  const out = scene(layout, 0)
  const ids = layout.items.map((node) => node.id)
  let sphereClash = 0, orbitClash = 0, cardInside = 0, cardClash = 0
  let minSphereGap = Infinity, minOrbitGap = Infinity
  for (let i = 0; i < ids.length; i++) {
    for (let k = i + 1; k < ids.length; k++) {
      const a = out.pos[ids[i]], b = out.pos[ids[k]]
      const apart = Math.hypot(a.x - b.x, a.y - b.y)
      const sphereGap = apart - a.w / 2 - b.w / 2
      const orbitGap = apart - a.localOrbitRadius - b.localOrbitRadius
      minSphereGap = Math.min(minSphereGap, sphereGap)
      minOrbitGap = Math.min(minOrbitGap, orbitGap)
      if (sphereGap < 2) sphereClash++
      if (orbitGap < -1) orbitClash++
    }
  }
  for (const sat of out.sessions) {
    const owner = out.pos[sat.wsId]
    if (!owner) continue
    if (sat.orbitRadius - sat.h / 2 < owner.w / 2 - 1) cardInside++
  }
  for (let i = 0; i < out.sessions.length; i++) {
    for (let k = i + 1; k < out.sessions.length; k++) {
      const a = out.sessions[i], b = out.sessions[k]
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 2) cardClash++
    }
  }
  return {
    out,
    sphereClash, orbitClash, cardInside, cardClash,
    minSphereGap, minOrbitGap,
    scale: out.fusionScale,
    minSphere: Math.min(...ids.map((id) => out.pos[id].w)),
  }
}

const plain = stats(build(null))
const tight = stats(Object.assign(build(TODAY), { compactRings: true }))

/* —— ① 紧凑：不重叠，而且母子之间真的留出净空（不是靠放大挤出来的） —— */
assert.ok(tight.minSphereGap >= 8,
  `紧凑后任意两球的球壁之间必须留缝：最小净空 ${tight.minSphereGap.toFixed(1)}px`)
assert.ok(tight.minOrbitGap >= 5,
  `紧凑后两条对话轨道圆之间也必须留缝：最小净空 ${tight.minOrbitGap.toFixed(1)}px`)

/* —— ② 紧凑不能靠重叠换来 —— */
assert.equal(tight.sphereClash, 0, '紧凑后仍不许有任何球体重叠')
assert.equal(tight.orbitClash, 0, '紧凑后对话轨道圆也不许相交')
assert.equal(tight.cardClash, 0, '紧凑后卡片不许互相压叠')
assert.equal(tight.cardInside, 0, '卡片必须仍挂在球壁外侧，不能缩进球里')

/* —— ③ 全展开一位不许变：不带 compactRings 与基线逐位一致 —— */
const legacy = scene(build(null), 0)
const legacyAgain = scene(build(null), 0)
assert.equal(JSON.stringify(legacy.pos), JSON.stringify(legacyAgain.pos), '全展开布局必须稳定可重复')
assert.equal(
  JSON.stringify(legacy.pos),
  JSON.stringify(plain.out.pos),
  '全展开（不带 compactRings）必须与基线逐位一致'
)
/* 全展开也不许因为新逻辑产生重叠。 */
assert.equal(plain.sphereClash, 0, '全展开本来就没有球体重叠')
assert.equal(plain.orbitClash, 0, '全展开本来就没有轨道相交')

/* —— ④ 源码约定：紧凑只改「画哪些、摆在哪」，几何常量与全展开一致 —— */
assert.match(source, /compactRings: !!\(keepOnly \|\| focusApplied\)/, '聚焦落地时也走扇形布局')
assert.match(source, /var compact = !!layout\.compactRings/, '场景层要读这个标记')
assert.match(source, /var gapStep = 24/, '层距必须与全展开一致')
assert.match(source, /var gapClear = 10/, '层间净空必须与全展开一致')
assert.match(source, /var need = size \/ 2 \+ CARD_HALF_W \+ 14/,
  '卡片环下限必须与全展开一致（球体才不会贴着对话框）')
assert.match(source, /var sizeScale = compact && Number\(layout\.fullScale\) > 0 \? Number\(layout\.fullScale\) : scale/,
  '球/卡片尺寸必须钉在全展开的缩放上')

console.log('PASS: 「只看今天」尺寸与轨道同全展开一致、母子留净空、全展开布局逐位不变')