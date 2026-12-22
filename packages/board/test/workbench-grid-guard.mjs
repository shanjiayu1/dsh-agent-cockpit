/* 网格布局护栏：防止「容器宽度循环计算 → 尺寸爆炸 → 触发窄屏规则」。
 *
 * 真机事故：.dtb-brain 带 container-type:inline-size（宽度取决于内容），
 * 而 grid 子元素用裸百分比宽度又依赖容器宽度，形成循环，
 * 浏览器算出 gridCols = 26582px；尺寸异常后 @container(max-width:840px)
 * 的窄屏规则被触发，把会话详情 height 锁成 min(300px,100% - 152px) ——
 * 表现就是「回复详情黑框、会话详情拖不动、高度不变」。
 *
 * 修法：
 *   ① 网格容器必须有确定的 width/height（不能靠内容撑）；
 *   ② 列宽用 minmax()，避免裸百分比在循环里发散；
 *   ③ 会话详情的高度必须来自网格行高，不能有 max-height 封顶。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const css = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function rule(sel) {
  const i = css.indexOf(sel)
  if (i < 0) return null
  return css.slice(i, css.indexOf("',", i))
}
function prop(sel, name) {
  const m = sel && sel.match(new RegExp('(?:^|[;{\\s])' + name + ':([^;!}]+)'))
  return m ? m[1].trim() : null
}

const grid = rule('.dtb-brain.has-detail,.dtb-brain.has-reply{display:grid')
assert.ok(grid, '应能找到网格容器规则')

/* —— ① 容器尺寸必须确定 —— */
assert.match(grid, /width:100%/, '网格容器必须有 width:100%（否则宽度由内容决定，与列百分比形成循环）')
assert.match(grid, /height:100%/, '网格容器必须有 height:100%（行高百分比需要确定的高度基准）')

/* —— ② 列宽/行高用 minmax，防止发散 —— */
assert.match(prop(grid, 'grid-template-columns'), /minmax\(/, '列宽必须用 minmax()，裸百分比在循环里会算出天文数字')
assert.match(prop(grid, 'grid-template-columns'), /var\(--dtb-side-w/, '左列仍由 --dtb-side-w 控制')
assert.match(prop(grid, 'grid-template-rows'), /minmax\(/, '行高也要有 minmax 兜底')

/* —— ③ 三个区域归位 —— */
assert.match(prop(grid, 'grid-template-areas'), /"detail reply"\s*"split reply"\s*"map reply"/, '左上会话详情、中间分隔线、左下脑图、右侧跨行回复详情')

/* —— ④ 会话详情高度跟内容走，只用比例换算出的上限封顶 —— */
const sessionRule = rule('.dtb-brain .dtb-brain-side.dtb-brain-side-session{')
assert.ok(sessionRule, '会话详情规则')
assert.match(prop(sessionRule, 'max-height'), /var\(--dtb-detail-cap/, '会话详情高度由内容决定，上限交给 --dtb-detail-cap')
assert.doesNotMatch(prop(sessionRule, 'max-height'), /calc\(var\(--dtb-detail-h/, '不能再把百分比比例直接当高度')

const shell = rule('.dtb-brain-side-session{display:flex')
assert.ok(shell, '会话详情内部规则')
assert.match(prop(shell, 'max-height'), /none/, '内部滚动容器自己不再封顶')

/* —— ⑤ 两栏玻璃一致（回复详情不能是黑框）—— */
const sideBg = rule('.dtb-brain .dtb-brain-side,.dtb-brain-side.dtb-brain-side-session{background:var(--dtb-glass-sheen)')
const replyBg = rule('.dtb-brain .dtb-brain-replybox,.dtb-brain-replybox{background:var(--dtb-glass-sheen)')
assert.ok(sideBg && replyBg, '两栏都必须有玻璃规则')
const valueOf = (r) => (r.match(/\{([\s\S]*)$/) || [])[1]
assert.equal(valueOf(sideBg), valueOf(replyBg), '两栏玻璃必须完全一致，否则一侧黑框')
for (const [name, r] of [['会话详情', sideBg], ['回复详情', replyBg]]) {
  assert.match(r, /background-color:var\(--dtb-glass-tint\)/, name + ' 底色必须来自共享变量')
  assert.match(r, /backdrop-filter:var\(--dtb-glass-blur\)/, name + ' 必须有背景模糊')
  assert.match(r, /!important/, name + ' 必须带 !important（压过旧规则）')
}
assert.match(css, /--dtb-glass-tint:rgba\(\d+,\d+,\d+,\.[01]\d?\)/, '清玻璃只留 0%~9% 薄暗调，壁纸几乎原样透出来')
assert.match(css, /--dtb-glass-blur:none/, '不做背景模糊：模糊会把壁纸糊成一块平均色')

/* —— ⑥ 脑图在左栏内 —— */
const map = rule('.dtb-brain.has-detail .dtb-brain-map,')
assert.match(prop(map, 'grid-area'), /map/, '脑图必须占 map 格（左栏内）')

/* —— ⑦ CSS 整体完整性 —— */
const startIdx = css.indexOf('var CSS = [')
const endIdx = css.indexOf("].join('\\n')", startIdx)
if (startIdx > 0 && endIdx > startIdx) {
  const rules = eval('[' + css.slice(startIdx + 'var CSS = ['.length, endIdx) + ']')
  let d = 0
  for (const ch of rules.join('\n')) { if (ch === '{') d++; else if (ch === '}') d-- }
  assert.equal(d, 0, 'CSS 括号必须配平，depth=' + d)
}

/* 兜底：两栏规则必须同时含纯类名选择器，不能只靠后代关系
 * （真机上 replybox 曾因结构不符导致整条规则失效、显示成纯黑实心块）。 */
for (const [name, sel] of [
  ['会话详情', '.dtb-brain .dtb-brain-side,.dtb-brain-side.dtb-brain-side-session{'],
  ['回复详情', '.dtb-brain .dtb-brain-replybox,.dtb-brain-replybox{']
]) {
  assert.ok(css.includes(sel), name + ' 玻璃规则必须含纯类名兜底（不依赖祖先），否则结构变化会整条失效')
}

console.log('PASS: 网格尺寸确定、minmax 防发散、会话详情可拖高、两栏玻璃一致、脑图在左栏')