/* 滚轮缩放脑图「有时灵有时不灵」。
 *
 * 根因：原来的滚轮监听挂在脑图那一层 DOM 上（brainRef.current），而脑图要等
 * 布局数据就绪才渲染——首屏那会儿它还不存在，ref 是 null，effect 直接 return。
 * 偏偏 effect 的依赖只有 [view]，view 不变就不再重跑，于是这一次「挂不上」
 * 会一直挂不上：刷新后滚轮没反应，切到「来源」再切回来（view 变了）又好了。
 *
 * 现在监听挂在 document 上，用 closest('.dtb-brain') 判断指针是否落在脑图里，
 * 与元素何时出现无关，没有这个竞态。
 *
 * 守住的点：
 *   1. 监听挂在 document，不依赖任何 ref 是否已就绪
 *   2. 指针必须落在 .dtb-brain 内才缩放（点外面的列表不能带着画布动）
 *   3. 侧栏 / 输入框 / 工具条 / 弹层这些自带滚动的区域要排除
 *   4. deltaY 为 0（触控板横向划）不能被当成缩小
 *   5. 缩放仍有上下限，且到边界时不再制造无意义的状态更新
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* 取出滚轮那段 effect 的源码。 */
const start = source.indexOf('function onWheel(event) {')
assert.ok(start > 0, '应能找到滚轮处理函数')
let depth = 0, end = -1
for (let i = source.indexOf('{', start); i < source.length; i++) {
  if (source[i] === '{') depth++
  else if (source[i] === '}') { depth--; if (depth === 0) { end = i; break } }
}
const wheelFn = source.slice(start, end + 1)

/* effect 主体：从 onWheel 往前一点到 addEventListener 那几行。 */
const effectStart = source.lastIndexOf('useEffect(function () {', start)
const effectEnd = source.indexOf('}, [view])', start)
assert.ok(effectStart > 0 && effectEnd > start, '应能找到滚轮 effect 的完整范围')
const effect = source.slice(effectStart, effectEnd)

/* —— ① 必须是 document 级监听，且不再有「ref 为空就放弃」的早退 —— */
assert.ok(/document\.addEventListener\('wheel', onWheel, \{ passive: false \}\)/.test(effect),
  '滚轮监听必须挂 document：脑图 DOM 要等布局数据就绪才出现，挂在它身上会一次挂不上就永远挂不上')
assert.ok(/view !== 'brain'/.test(effect), '只在脑图视图里接管滚轮')
assert.ok(!/brainRef\.current/.test(effect),
  '滚轮 effect 不能再依赖 brainRef.current——那正是「有时灵有时不灵」的来源')
assert.ok(!/var el = brainRef\.current\n\s*if \(!el\) return/.test(effect), '不允许「ref 为空就直接放弃」这种一次性早退')

/* —— ② 指针必须落在脑图里 —— */
assert.ok(/var brainEl = target\.closest\('\.dtb-brain'\)/.test(wheelFn),
  '要用 closest 判断指针是否落在脑图内')
assert.ok(/if \(!brainEl\) return/.test(wheelFn), '落在脑图外就不该缩放')

/* —— ③ 自带滚动的区域要排除 —— */
for (const cls of ['dtb-brain-side', 'dtb-brain-composer', 'dtb-brain-tools', 'dtb-brain-replybox', 'dtb-brain-follow', 'dtb-brain-cards']) {
  assert.ok(wheelFn.includes(cls), '自带滚动的区域必须排除：' + cls)
}

/* —— ④ deltaY 为 0 不能触发缩小 —— */
assert.ok(/if \(!event\.deltaY\) return/.test(wheelFn),
  '横向滚动（deltaY=0）不能被当成缩小，否则触控板左右划会莫名其妙缩小')

/* —— ⑤ 上下限与边界行为 —— */
assert.ok(/Math\.min\(BRAIN_ZOOM_MAX, Math\.max\(BRAIN_ZOOM_MIN, prev\.k \* step\)\)/.test(wheelFn), '缩放上下限必须仍然存在（走 BRAIN_ZOOM_MIN / BRAIN_ZOOM_MAX 常量）')
assert.ok(/if \(k === prev\.k\) return prev/.test(wheelFn),
  '已经到上下限时不要返回新对象，避免无意义的重复渲染（也是「好像没反应」的错觉来源）')

/* —— ⑥ 缩放换算仍然基于 SVG 的实际盒子 —— */
assert.ok(/querySelector\('\.dtb-brain-svg'\)/.test(wheelFn), '像素→viewBox 的换算仍要以 SVG 盒子为基准')
assert.ok(/Math\.min\(rect\.width \/ 1000, rect\.height \/ 700\)/.test(wheelFn), 'xMidYMid meet 的留白换算不能丢')
assert.ok(/event\.preventDefault\(\)/.test(wheelFn), '接管滚轮时要 preventDefault，否则整页会跟着滚')

/* —— ⑦ 别的入口不能被误伤：工具栏的放大缩小按钮还在 —— */
assert.ok(/var zoomBrain = function \(factor\)/.test(source), '工具栏的缩放函数必须保留')
assert.ok(/onClick: function \(\) \{ zoomBrain\(1\.2\) \}/.test(source), '放大按钮必须还在')
assert.ok(/onClick: function \(\) \{ zoomBrain\(1 \/ 1\.2\) \}/.test(source), '缩小按钮必须还在')

console.log('PASS: 滚轮缩放挂在 document 上、按 .dtb-brain 判定，不再有「一次挂不上就永远挂不上」的竞态')