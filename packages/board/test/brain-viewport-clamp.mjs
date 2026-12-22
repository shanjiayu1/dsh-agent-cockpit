/* 脑图视野边界：既要能自由拖动，又不能把内容甩丢。
 *
 * 历史事故：第一版把画布焊死在 viewBox 里（k=1 时 x/y 只能是 0），
 * 结果「完全无法拖动脑图」。现在两条约束同时生效：
 *   ① 自然边界之外还有 SLACK × 画布 的拖动余量 → 1 倍也能自由推动；
 *   ② 无论怎么拖，至少 KEEP 比例内容可见 → 拖不丢、能拖回来。
 * 所有改视野的入口（拖动、滚轮、按钮缩放、重置、换肤、拖中枢）都必须过 clampBrainView。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 抽出 clampBrainView 并验证行为 —— */
const start = source.indexOf('      function clampBrainView(view) {')
const end = source.indexOf('      /* 大脑视图：平移/缩放', start)
assert.ok(start > 0 && end > start, 'clampBrainView 应能定位')
const W = 1000, H = 700, KEEP = 0.25, SLACK = 0.3
const ZOOM_MIN = 0.45, ZOOM_MAX = 8
const ctx = { BRAIN_VIEWBOX: { w: W, h: H }, BRAIN_VIEW_KEEP: KEEP, BRAIN_VIEW_SLACK: SLACK, BRAIN_ZOOM_MIN: ZOOM_MIN, BRAIN_ZOOM_MAX: ZOOM_MAX }
vm.createContext(ctx)
vm.runInContext(source.slice(start, end), ctx)
const clamp = ctx.clampBrainView
assert.equal(typeof clamp, 'function', 'clampBrainView 必须是函数')
/* vm 里造的对象原型不同，比较前转成纯对象。 */
const at = (x, y, k) => JSON.parse(JSON.stringify(clamp({ x: x, y: y, k: k })))

/* 事故回归：k=1 时内容正好铺满画布，必须能往四个方向推动。 */
assert.deepEqual(at(80, 60, 1), { x: 80, y: 60, k: 1 }, '1 倍时往右下的拖动必须生效（画布不能被焊死）')
assert.deepEqual(at(-80, -60, 1), { x: -80, y: -60, k: 1 }, '1 倍时往左上的拖动必须生效')
assert.deepEqual(at(0, 0, 1), { x: 0, y: 0, k: 1 }, '1 倍时原点不动')
assert.notDeepEqual(at(400, 300, 1), at(0, 0, 1), '1 倍时明显位移仍然能推出去')

/* 拖到底：内容至少保留 KEEP 那一截可见，不会完全消失。 */
const corner = at(99999, 99999, 1)
assert.ok(corner.x <= W - Math.min(W, W) * KEEP + 1e-9, '右下推到底时仍保留内容可见')
const corner2 = at(-99999, -99999, 1)
assert.ok(corner2.x >= Math.min(W, W) * KEEP - W - 1e-9, '左上推到底时仍保留内容可见')
assert.ok(corner.x > 0 && corner2.x < 0, '两个方向的极限分别落在画布两侧，说明余量是对称的')

/* k=2：内容 2000×1400，余量随内容放大，能推得更远。 */
assert.deepEqual(at(0, 0, 2), { x: 0, y: 0, k: 2 }, '放大后原点允许')
assert.deepEqual(at(-700, -500, 2), { x: -700, y: -500, k: 2 }, '放大后可以往左上推更远')
assert.ok(at(-99999, -99999, 2).x < at(-99999, -99999, 1).x, '放大后左极限比 1 倍更远')

/* k=0.45：内容 450×315，比画布小，仍可推动且不会飘到看不见。 */
assert.deepEqual(at(0, 0, 0.45), { x: 0, y: 0, k: 0.45 }, '缩小后原点允许')
assert.notDeepEqual(at(200, 120, 0.45), at(0, 0, 0.45), '缩小后仍可平移')

/* 缩放倍数本身也被夹住。 */
assert.equal(at(0, 0, 99).k, ZOOM_MAX, '放大上限 ' + ZOOM_MAX + ' 倍')
assert.equal(at(0, 0, 0.01).k, ZOOM_MIN, '缩小下限 ' + ZOOM_MIN + ' 倍')
/* 300% 曾经是上限、看细节不够用；提到 800% 后要真的能继续放大。 */
assert.ok(ZOOM_MAX > 3, '放大上限必须高于 300%')
assert.equal(at(0, 0, 3.5).k, 3.5, '350% 必须被允许（旧上限 300% 会把它夹回去）')
assert.equal(at(0, 0, 8).k, 8, '800% 是新的上限')
assert.ok(at(-99999, -99999, 8).x < at(-99999, -99999, 3).x, '倍率更大时能推得更远')
assert.equal(at(undefined, undefined, undefined).k, 1, '缺值时回落到 1 倍')

/* —— ② 所有改视野的入口都必须过 clamp —— */
const commitBody = source.slice(source.indexOf('function commitBrainView'), source.indexOf('function commitBrainView') + 400)
const direct = []
source.split('\n').forEach((line, i) => {
  if (!/setBrainView\(/.test(line)) return
  if (/function commitBrainView/.test(line)) return
  if (commitBody.includes(line.trim())) return
  direct.push((i + 1) + ': ' + line.trim())
})
assert.deepEqual(direct, [], '改视野必须走 commitBrainView/clampBrainView，不能直接 setBrainView：\n' + direct.join('\n'))

/* 拖动只有一套实现：按住中枢球和按住空白处都进 beginBrainDrag，
 * 共用同一套位移与「球不出框」的钳制；不要另写第二份画布拖动。 */
assert.equal(source.includes('brainDrag'), false, '没有遗留的 brainDrag 引用变量')
assert.match(source, /function beginBrainDrag\(event, coreX, coreY, coreRadius, onTap\)/, '拖动逻辑只有一个实现')
assert.match(source, /function startBrainCoreDrag\(event, coreX, coreY, coreRadius\) \{\s*\n\s*beginBrainDrag\(event, coreX, coreY, coreRadius, toggleBrainCoreCollapsed\)/, '拖球复用同一实现，并保留点击收起')
assert.match(source, /function startBrainPanDrag\(event, coreX, coreY, coreRadius\) \{\s*\n\s*beginBrainDrag\(event, coreX, coreY, coreRadius, null\)/, '拖空白处复用同一实现，没有点击副作用')
assert.match(source, /className: 'dtb-brain-map', onPointerDown: function \(event\) \{[\s\S]{0,700}?startBrainPanDrag\(event, cx, cy, neural \? 54 \* layout\.neuralScale : 31\)/, '空白处按下即开始拖动整张图，并带上球心/半径')
assert.match(source, /target\.closest\([\s\S]{0,420}?dtb-brain-core[\s\S]{0,360}?dtb-neural-node/, '节点/搜索框/设置框等可交互元素不触发画布拖动')
assert.match(source, /beginBrainDrag[\s\S]{0,1600}?clampBrainCoreInside/, '共享实现里必须按球钳制')
assert.match(source, /clampBrainView\(\{ x: mx - \(mx - prev\.x\) \* ratio/, '滚轮缩放必须过钳制')
assert.match(source, /onClick: function \(\) \{ commitBrainView\(\{ x: 0, y: 0, k: 1 \}\) \}/, '重置视野走同一入口')
assert.match(source, /var zoomBrain = function \(factor\) \{\s*\n\s*commitBrainView\(/, '按钮缩放走同一入口')
assert.match(source, /commitBrainView\(function \(prev\) \{\s*\n\s*return \{ x: start\.vx \+ dx \/ start\.fit/, '拖动中枢走同一入口')
assert.match(source, /function toggleBrainFullView\(\)[\s\S]{0,500}commitBrainView\(\{ x: 0, y: 0, k: 1 \}\)/, '进出大屏脑图必须重置为居中 1 倍，不能把工作台的偏移带过去')

/* —— ③ 拖中枢球：球本身不能越过地图边框 —— */
const coreStart = source.indexOf('      function clampBrainCoreInside(view, rect, coreX, coreY, coreRadius) {')
const coreEnd = source.indexOf('      useEffect(function () { brainViewportMemory', coreStart)
assert.ok(coreStart > 0 && coreEnd > coreStart, 'clampBrainCoreInside 应能定位')
const coreCtx = {}
vm.createContext(coreCtx)
vm.runInContext(source.slice(coreStart, coreEnd), coreCtx)
const coreClamp = coreCtx.clampBrainCoreInside
assert.equal(typeof coreClamp, 'function', '中枢球边界钳制必须是函数')

/* 400×300 的地图，fit=0.4、padX=0、padY=10；球心 (500,350)，半径 50 → 屏幕半径 20。 */
const rect = { width: 400, height: 300 }
const coreAt = (x, y, k) => JSON.parse(JSON.stringify(coreClamp({ x: x, y: y, k: k || 1 }, rect, 500, 350, 50)))
const centerX = v => 0 + 0.4 * (v.x + 500 * v.k)
const centerY = v => 10 + 0.4 * (v.y + 350 * v.k)
assert.deepEqual(coreAt(0, 0), { x: 0, y: 0, k: 1 }, '球在中间时不动')
/* 往上：球顶到边框为止（旧版按画布内容边界会提前停住）。 */
const up = coreAt(0, -1000)
assert.ok(centerY(up) - 20 >= -0.001 && centerY(up) - 20 <= 0.001, '往上拖时球顶刚好贴住上边框')
/* 往右：球右边贴住右边框，不能跑出去。 */
const right = coreAt(1000, 0)
assert.ok(centerX(right) + 20 <= 400.001 && centerX(right) + 20 >= 399.999, '往右拖时球右边刚好贴住右边框')
/* 往下 / 往左同理。 */
const down = coreAt(0, 1000)
assert.ok(centerY(down) + 20 <= 300.001 && centerY(down) + 20 >= 299.999, '往下拖时球底贴住下边框')
const left = coreAt(-1000, 0)
assert.ok(centerX(left) - 20 >= -0.001 && centerX(left) - 20 <= 0.001, '往左拖时球左边贴住左边框')
/* 渲染处必须把球的中心与半径传进拖动函数。 */
assert.match(source, /startBrainCoreDrag\(event, cx, cy, neural \? 54 \* layout\.neuralScale : 31\)/, '拖中枢球时必须带上球心坐标与半径')

/* —— ④ 不能又把标题加回来 —— */
assert.equal(source.indexOf('dtb-brain-heading'), -1, 'AI 工作脑图标题已删除，不要再加回来')
assert.equal(source.indexOf('dtb-brain-subtitle'), -1, '标题下方那行副标题也已删除')

console.log('PASS: 1 倍也能自由拖动、内容不拖丢；中枢球拖动四边贴框不越界；标题区已移除')
