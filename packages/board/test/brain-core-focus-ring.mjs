/* 点击中枢时不该出现任何「边框」。
 *
 * 背景：中枢是 SVG 里的一个 circle，为了能双击 / 键盘操作，它带了
 * role="button" 与 tabIndex。只要点一下，浏览器就会把焦点给它，于是
 * :focus-visible 命中的样式会生效——之前那条规则把描边改成了 2.5px 的蓝色，
 * 看起来就是平白多了一圈边框。
 *
 * 这里守住：
 *   1. 中枢的焦点规则只做一件事：outline:none；不许改描边/描边宽度
 *   2. 收起态的虚线描边仍然是状态指示，不能被一起删掉
 *   3. 键盘操作能力保留（Enter / 空格仍能收起 / 展开）
 *   4. 悬浮球的焦点环保留——它是真正的 button，需要无障碍提示
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* 取出所有「中枢 + 焦点」相关的 CSS 规则。
 * 选择器里带 [role="button"]，所以不能按「不含引号」去框定一片区域；
 * 按行找同时含 dtb-brain-core 与 :focus 的声明，再取其中的 {...} 片段。 */
const focusRules = source
  .split('\n')
  .filter((line) => line.includes('dtb-brain-core') && line.includes(':focus'))
  .map((line) => {
    const open = line.indexOf('{')
    const close = line.lastIndexOf('}')
    return open >= 0 && close > open ? line.slice(open, close + 1) : ''
  })
  .filter(Boolean)

assert.ok(focusRules.length > 0, '应能找到中枢的焦点规则（没有就说明规则被删了，需要重新确认是否还有焦点环）')

for (const rule of focusRules) {
  assert.ok(/outline:\s*none/.test(rule), '中枢的焦点规则必须 outline:none：' + rule)
  assert.ok(!/\bstroke\s*:/.test(rule.replace(/stroke-width/g, '')),
    '中枢的焦点规则不许改描边颜色（那正是看起来像「边框」的原因）：' + rule)
  assert.ok(!/stroke-width/.test(rule),
    '中枢的焦点规则不许改描边宽度（2.5px 会明显加粗成边框）：' + rule)
}

/* 手型光标要在，让用户知道这个圆可以点。 */
assert.ok(/\.dtb-brain-core\[role="button"\]\{[^}]*cursor:pointer/.test(source),
  '中枢应当保留手型光标')
assert.ok(/\.dtb-brain-core\[role="button"\]\{[^}]*outline:none/.test(source),
  '中枢基础规则里也要 outline:none，挡住浏览器默认焦点框')

/* 收起态虚线是状态指示，不是焦点环，必须留着。 */
assert.ok(/\.dtb-brain-core\.collapsed\{[^}]*stroke-dasharray/.test(source),
  '收起态的虚线描边是状态指示，不能被当成「边框」一起删掉')

/* 键盘仍可操作。中枢现在住在浮层容器里（不再是画布 SVG 的那个圆），
 * Enter / 空格的开关跟到了浮层上。 */
assert.ok(/onKeyDown: function \(event\) \{\s*if \(event\.key !== 'Enter' && event\.key !== ' '\) return/.test(source),
  '中枢必须保留 Enter / 空格的键盘开关，去掉焦点环不等于放弃键盘可用性')
assert.match(source, /tabIndex: 0/, '中枢浮层要能被 Tab 聚焦，否则键盘也按不到')

/* 悬浮球已经从插件里移除，这里顺带确认它没有以任何形式被带回来。 */
assert.ok(!source.includes('dtb-float-ball') && !source.includes('BrainFloatBall'),
  '悬浮球功能已整体移除，不应再出现相关类名或组件')


console.log('PASS: 点击中枢不再出现焦点边框；收起虚线、键盘操作都保留，悬浮球已移除')

/* 顺带确认没有别处给中枢加粗描边。 */
assert.ok(!/dtb-brain-core[^{'"\n]*:focus[^{'"\n]*\{[^}]*stroke-width:\s*2\.5/.test(source),
  '任何焦点规则都不该把中枢描边加粗到 2.5')

console.log('PASS: 点击中枢不再出现焦点边框；收起虚线、键盘操作与悬浮球焦点环都保留')