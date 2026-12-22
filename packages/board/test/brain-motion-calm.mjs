/* 运行动效不能因为工作区变多就整体消失。
 *
 * 背景：脑图有一套「大图降噪」开关——节点超过阈值时给画布加 .calm 类，
 * CSS 里把逐节点动画统一关掉，避免几十个星球/卫星/连线各跑一条 animation。
 * 这个保护本身是对的，但原来的阈值是 24，正常工作规模（28 个工作区）就会
 * 被判定成「大图」，连「中枢正在运行」这个最关键、而且只有一个元素的信号
 * 也一起被关掉，表现为「运行时特效没了」。
 *
 * 这里守住四条：
 *   1. 阈值要足够宽（40），别把中等规模误判成大图
 *   2. 中枢自身的运行特效（呼吸 / 光环 / 电荷环）永远不受 .calm 影响
 *   3. 逐节点动画仍然受降噪保护（否则等于把性能保护整个删了）
 *   4. 窗口失焦暂停、系统「减少动态效果」这两条仍然生效
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 阈值 —— */
/* 降噪按「真正画出来的节点数」算（drawItems），不是完整树：收起大片子树后
 * 只剩几个球，就该按几个球的开销算。 */
const calmMatch = source.match(/var calm = drawItems\.length > (\d+)/)
assert.ok(calmMatch, '应能找到 calm 的判定（基于 drawItems，即实际画出来的节点数）')
const threshold = Number(calmMatch[1])
assert.ok(threshold >= 40,
  'calm 阈值必须足够宽（≥40），现在是 ' + threshold + '；24 会把正常工作规模误判成大图')

/* 卫星数量上限是另一套逻辑，不要跟着一起改：它控制的是「每个工作区摊开几张卡」。
 * 名额基数取「完整目录的工作区数」（capBasis）：只看今天时也必须和全展开
 * 用同一档名额，否则同一个工作区的对话轨道半径会变。 */
const calmSatLine = source.match(/var calmSat = [^\n]+/)
assert.ok(calmSatLine, '应能找到 calmSat 的判定')
assert.match(calmSatLine[0], /capBasis/, 'calmSat 的名额基数必须来自完整目录（capBasis）')
assert.match(calmSatLine[0], /> 24$/, 'calmSat 的阈值仍是 24，不要跟 calm 一起改')

/* —— ② 中枢运行特效不能被降噪关掉 —— */
assert.ok(!source.includes('.dtb-brain.calm .dtb-brain-core.run'),
  '中枢的运行呼吸不能被 .calm 关掉：它在整张画布上只有一个元素，是「系统在跑」的唯一信号')
assert.ok(!source.includes('.dtb-brain.calm .dtb-brain-core-energy'),
  '中枢的能量光环/电荷环同样不能被 .calm 关掉')

/* —— ③ 逐节点动画仍然受保护 —— */
const calmAnimationOff = source.match(/\.calm[^{]*\{[^}]*animation:none/g) || []
assert.ok(calmAnimationOff.length >= 5,
  '逐节点动效（信号、电流、星球闪烁、能量环等）仍应被 .calm 关掉，实际只剩 ' + calmAnimationOff.length + ' 条')
for (const needle of ['.calm .dtb-neural-signal', '.calm .dtb-neural-current', '.calm .dtb-sphere-run-arc', '.calm .dtb-neural-terminal.run']) {
  assert.ok(source.includes(needle), '「' + needle + '」这类逐节点动效仍应受降噪保护')
}

/* —— ④ 暂停与无障碍设置仍然生效 —— */
assert.ok(/\.dtb-brain\.paused \.dtb-brain-core\.run/.test(source),
  '窗口失焦时仍然要能暂停中枢动画，别在后台空转')
assert.ok(/dtb-brain \.dtb-brain-core\.run,\.dtb-brain \.dtb-brain-core-energy circle\{animation:none\}/.test(source),
  '系统级「减少动态效果」(prefers-reduced-motion) 必须仍然关掉动画')

console.log('PASS: 运行动效降噪 —— 阈值 40、中枢特效永久豁免、逐节点保护与暂停/无障碍规则都在')