/* 「融合星轨」皮肤的场景配色：同一个根目录下的兄弟场景必须各自成色。
 * 曾经的 bug：融合皮肤按「最顶层根工作区」刷色，整棵 work 目录被刷成同一个
 * 金色，助手 / 视频制作 / 科研 全挤在一色上，肉眼完全分不出来。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function slice(from, to) {
  const a = source.indexOf(from), b = source.indexOf(to)
  assert.ok(a > 0 && b > a, `source anchors moved: ${from} .. ${to}`)
  return source.slice(a, b)
}

/* 每个用例一个干净的 VM：brainColorAssignments 是模块级缓存，
 * 复用上下文会让上一个用例的色相渗进来。 */
function makeContext() {
  const store = Object.create(null)
  const context = {
    localStorage: {
      getItem: function (key) { return store[key] === undefined ? null : store[key] },
      setItem: function (key, value) { store[key] = String(value) }
    }
  }
  vm.createContext(context)
  vm.runInContext('var brainColorAssignments = null\nvar BRAIN_COLOR_KEY = "dsh.my-taskboard.brain.colors.v1"', context)
  vm.runInContext(slice('    function brainWorkspaceColors(', '    var CSS = ['), context)
  vm.runInContext(slice('    function fusionTint(', '    function neuralLabel('), context)
  return { context, store }
}

const ROOT = 'c:/users/someone/onedrive/work'
const items = [
  { id: 'work', title: 'work', hostTitle: 'work', path: ROOT },
  { id: 'other', title: '助手', hostTitle: '其他工作agent', path: ROOT + '/中枢agent/其他' },
  { id: 'video', title: '视频制作', hostTitle: '视频agent', path: ROOT + '/中枢agent/视频' },
  { id: 'anim', title: '动画科普类', hostTitle: '插件推广', path: ROOT + '/中枢agent/视频/动画科普类' },
  { id: 'research', title: '科研', hostTitle: '科研数据分析agent', path: ROOT + '/中枢agent/科研' },
  { id: 'clinical', title: '临床试验', hostTitle: '临床试验数据分析agent', path: ROOT + '/中枢agent/临床试验' }
]
const parentOf = { other: 'work', video: 'work', anim: 'video', research: 'work', clinical: 'work' }
const layout = { items, parentOf }

// —— 融合皮肤：兄弟场景不再同色 ——
{
  const { context } = makeContext()
  const colors = context.fusionBrainColors(layout)
  assert.equal(Object.keys(colors).length, items.length, 'every workspace gets a colour')
  assert.notEqual(colors.other, colors.video, '助手 and 视频制作 must not share a colour')
  assert.notEqual(colors.video, colors.research, '视频制作 and 科研 must not share a colour')
  assert.notEqual(colors.other, colors.research, '助手 and 科研 must not share a colour')
  // 五个场景锚点各自成色；anim 是 video 的子级，跟着继承。
  const distinct = new Set(items.map(function (node) { return colors[node.id] })).size
  assert.equal(distinct, 5, 'every scene anchor keeps its own colour')
  assert.equal(colors.anim, colors.video, 'a nested project still inherits its scene colour')
  assert.ok(/^hsl\(\d+ 78% 69%\)$/.test(colors.video), 'fusion uses its own lighter tint: ' + colors.video)
}

// —— 融合皮肤不再按「最顶层根」刷色 ——
{
  const { context } = makeContext()
  const colors = context.fusionBrainColors(layout)
  assert.notEqual(colors.work, colors.other, 'the root is not a colour unit that swallows its children')
  const fused = items.filter(function (node) { return colors[node.id] === colors.work }).length
  assert.equal(fused, 1, 'only the root itself carries the root colour, not the whole subtree')
}

// —— 色相真的不一样，不只是字符串不同 ——
{
  const { context } = makeContext()
  const colors = context.fusionBrainColors(layout)
  const hue = function (id) { return Number(/hsl\((\d+)/.exec(colors[id])[1]) }
  const gap = function (a, b) { const d = Math.abs(a - b); return Math.min(d, 360 - d) }
  // 只比较各自独立的场景锚点；anim 有意跟随 video，不算撞色。
  const ids = ['work', 'other', 'video', 'research', 'clinical']
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      assert.ok(gap(hue(ids[i]), hue(ids[j])) >= 20,
        `${ids[i]} and ${ids[j]} are ${gap(hue(ids[i]), hue(ids[j]))}° apart, too close to tell apart`)
    }
  }
}

// —— 列表顺序变了，颜色不能跟着变 ——
{
  const { context } = makeContext()
  const first = context.fusionBrainColors(layout)
  const reordered = context.fusionBrainColors({ items: items.slice().reverse(), parentOf })
  items.forEach(function (node) {
    assert.equal(reordered[node.id], first[node.id], 'colour of ' + node.id + ' survives catalog reordering')
  })
}

// —— 色相落盘：重开页面还认得出是同一个工作区 ——
{
  const { context, store } = makeContext()
  const first = context.fusionBrainColors(layout)
  const saved = JSON.parse(store['dsh.my-taskboard.brain.colors.v1'])
  assert.equal(saved.version, 1, 'the palette is persisted with a version')
  assert.equal(Object.keys(saved.hues).length, 5, 'one hue per scene anchor is written to storage')
  // 模拟刷新：新的上下文但沿用同一份存储。
  const reloaded = makeContext()
  reloaded.store['dsh.my-taskboard.brain.colors.v1'] = store['dsh.my-taskboard.brain.colors.v1']
  const after = reloaded.context.fusionBrainColors(layout)
  items.forEach(function (node) {
    assert.equal(after[node.id], first[node.id], 'colour of ' + node.id + ' is stable across a page reload')
  })
}

// —— 新增场景不会抢占已有场景的颜色 ——
{
  const { context } = makeContext()
  const before = context.fusionBrainColors(layout)
  const grown = { items: items.concat([{ id: 'extra', title: '新场景', hostTitle: '新场景agent', path: ROOT + '/中枢agent/新场景' }]), parentOf: Object.assign({}, parentOf, { extra: 'work' }) }
  const after = context.fusionBrainColors(grown)
  items.forEach(function (node) {
    assert.equal(after[node.id], before[node.id], 'adding a scene leaves ' + node.id + ' untouched')
  })
  assert.ok(!items.some(function (node) { return after[node.id] === after.extra }), 'the new scene takes an unused colour')
}

// —— 配色只是显示层，绝不改数据 ——
{
  const { context } = makeContext()
  const frozen = JSON.stringify(layout)
  context.fusionBrainColors(layout)
  assert.equal(JSON.stringify(layout), frozen, 'colour assignment never mutates the workspace catalog')
}

// A nested Agent is still part of its parent scene, including after migration.
{
  const { context, store } = makeContext()
  const agent = { id: 'super', title: 'super agent', hostTitle: 'super agent', path: ROOT + '/super' }
  const nested = { items: items.concat([agent]), parentOf: { ...parentOf, super: 'anim' } }
  store['dsh.my-taskboard.brain.colors.v1'] = JSON.stringify({version:1,hues:{[ROOT + '/super']:120,[ROOT + '/中枢agent/视频']:290}})
  const colors = context.fusionBrainColors(nested)
  assert.equal(colors.super, colors.anim, 'nested super agent inherits the animation workspace branch despite its saved green hue')
  assert.equal(colors.super, colors.video)
  const moved = context.fusionBrainColors({items:nested.items,parentOf:{...nested.parentOf,super:'research'}})
  assert.equal(moved.super,moved.research,'migrated Agent adopts its new parent branch color')
  assert.notEqual(moved.super,moved.video)
}

/* 真实中枢数据里父级并不叫「视频agent」：视频 / 动画科普类 都不以 agent 结尾，
 * 只有第三层的 super agent 命中。旧实现「取最外层命中者」此时唯一命中者是
 * super agent 自己，于是它脱离分支独自成色（用户实测：视频紫色、super agent 绿色）。
 * 上面那条用例因为把 hostTitle 写成「视频agent」而漏掉了这个形态。 */
{
  const { context, store } = makeContext()
  const plain = [
    { id: 'video2', title: '视频', hostTitle: '视频', path: ROOT + '/中枢agent/视频' },
    { id: 'anim2', title: '动画科普类', hostTitle: '动画科普类', path: ROOT + '/中枢agent/视频/动画科普类' },
    { id: 'super2', title: 'super agent', hostTitle: 'super agent', path: ROOT + '/中枢agent/视频/动画科普类/super agent' }
  ]
  const nested = { items: plain, parentOf: { anim2: 'video2', super2: 'anim2' } }
  store['dsh.my-taskboard.brain.colors.v1'] = JSON.stringify({ version: 1, hues: { [ROOT + '/中枢agent/视频']: 290, [ROOT + '/中枢agent/视频/动画科普类/super agent']: 120 } })
  const colors = context.fusionBrainColors(nested)
  assert.equal(colors.super2, colors.anim2, 'a third-level Agent inherits its branch even when no ancestor is named *agent')
  assert.equal(colors.super2, colors.video2)
  assert.equal(colors.anim2, colors.video2, 'the middle project inherits the scene colour')
  // 场景边界仍必须有效：根和根的直接分支各自成色。
  const twoScenes = { items: plain.concat([{ id: 'other2', title: '科研', hostTitle: '科研agent', path: ROOT + '/中枢agent/科研' }]), parentOf: { ...nested.parentOf, other2: 'video2' } }
  const scenes = context.fusionBrainColors(twoScenes)
  assert.notEqual(scenes.other2, scenes.video2, 'a direct child scene still gets its own colour')
}

console.log('PASS: scene colors remain distinct; nested Agents inherit branch color, including stale saved hues and migration')
