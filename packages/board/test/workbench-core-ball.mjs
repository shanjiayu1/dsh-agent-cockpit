/* 中枢只有一份、留在画布坐标系里，外观就是原来的样子。
 *
 * 历史：为了让中枢「浮在两栏之上」，先后做过两次悬浮球（一次是另画的方块球，
 * 一次是复用原中枢的绝对定位浮层），都因为层级与坐标问题引发了其它故障
 * （两个球、位置错位、球体和对话栏点不动）。这些实现现已整体移除。
 *
 * 现在中枢就在画布 SVG 的 translate(brainView)/scale(k) 变换组里：
 *   - 位置由坐标系保证，不会错位；
 *   - 全页只渲染一份；
 *   - 拖动它等于平移整张图（见 test/workbench-layout-spec.mjs）。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 悬浮球相关实现必须彻底消失 —— */
for (const niddle of ['dtb-brain-core-ball', 'FloatBall', 'floatBall', 'FLOAT_BALL', 'core-ball']) {
  assert.equal(source.includes(niddle), false,
    '悬浮球实现应已整体移除，不该再出现「' + niddle + '」')
}

/* —— ② 中枢只有一份绘制实现 —— */
const visualCalls = source.split('renderBrainCoreVisual(').length - 1
assert.equal(visualCalls, 2, 'renderBrainCoreVisual 只应有「定义 + 一处调用」，实际 ' + visualCalls)

/* —— ③ 中枢留在画布坐标系里 —— */
assert.match(source, /cx: cx, cy: cy, scale: layout\.neuralScale/,
  '中枢用画布坐标与缩放，位置与其它节点一致')
assert.match(source, /中枢留在 SVG 里/, '应保留这条说明：中枢在 SVG 变换组内')
assert.doesNotMatch(source, /var coreBallStyle = \(function/,
  '不许再手算浮层屏幕坐标（容器中心 ≠ SVG 中心，必偏）')

/* —— ④ 唯一的皮肤（3D 星空轨道）球体还在 ——
 * 融合星轨 / 3D 星球两套皮肤已删除（设置里的「皮肤 / 球体」也去掉了），
 * 所以这里只核对留下的那一套：径向晶体球 + 「中枢」标签。 */
const visualFn = source.slice(source.indexOf('function renderBrainCoreVisual'), source.indexOf('function renderBrain('))
assert.match(visualFn, /renderBrainCrystal/, '3D 星空轨道皮肤要有晶体球体')
assert.doesNotMatch(visualFn, /renderBrainSphere/, '3D 星球皮肤的球体已随皮肤删除，不该再出现')
assert.match(visualFn, /'中枢'/, '球上仍然写「中枢」')

/* —— ⑤ 中枢可拖、可点、可右键 —— */
assert.match(source, /onPointerDown: function \(event\) \{\s*startBrainCoreDrag\(event, cx, cy, /, '中枢要能按住拖动（并带上球心/半径做边界钳制）')
assert.match(source, /onContextMenu: function \(event\) \{ openBrainCoreMenu\(event\) \}/, '中枢要保留右键菜单')

/* —— ⑥ 球体外观固定为「半透明泡泡」 —— */
assert.match(source, /var BRAIN_SPHERE_FIXED = 'bubble'/, '球体外观必须固定为半透明泡泡')
assert.match(source, /var brainSphereUI = 'bubble'/, '渲染层的球体外观必须是半透明泡泡')
assert.match(source, /' dtb-sphere-ui-' \+ brainSphereUI/, '根节点必须挂 dtb-sphere-ui-*，否则泡泡样式不生效')
assert.match(source, /\.dtb-sphere-ui-bubble \.dtb-sphere-body\{opacity:\.2\}/, '泡泡的半透明球壳样式必须存在')

console.log('PASS: 悬浮球已彻底移除；中枢只有一份、留在坐标系里，外观与交互完整')