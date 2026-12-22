/* 工作台布局总验收：左栏（会话详情 / 脑图 上下两格）+ 右栏（回复详情）。
 *
 * 用户要的是「两个边框」：
 *   ① 左栏内部：会话详情 / 脑图 之间的水平分隔线（split-a）
 *   ② 左栏与右栏之间：垂直分隔线（split-b）
 *
 * 曾经做错过：把三者做成并排三栏，导致脑图跑出左栏。
 * 现在用 CSS Grid 表达：
 *   grid-template-columns: var(--dtb-side-w) 1fr
 *   grid-template-rows: auto 8px 1fr
 *   grid-template-areas: "detail reply" "split reply" "map reply"
 *
 * 第一行是 auto：会话详情多高就占多高（上限由 --dtb-detail-cap 封顶），
 * 不再写死 --dtb-detail-h；split-a 独占中间一行，永远贴着它的实际底边。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const css = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function rule(sel) {
  const i = css.indexOf(sel)
  return i < 0 ? null : css.slice(i, css.indexOf("',", i))
}
function prop(sel, name) {
  const m = sel && sel.match(new RegExp(name + ':([^;!]+)'))
  return m ? m[1].trim() : null
}

/* ===== 一、网格：左列上格按内容、中间分隔线、下方脑图 ===== */
const cont = rule('.dtb-brain.has-detail,.dtb-brain.has-reply{')
assert.ok(cont, '应能找到容器规则')
assert.match(cont, /display:grid/, '用 grid 表达两列三行')
assert.match(cont, /grid-template-columns:minmax\(200px,var\(--dtb-side-w,38%\)\) minmax\(0,1fr\)/, '左列宽由 --dtb-side-w 控制（用 minmax 防发散）')
assert.match(cont, /grid-template-rows:auto 8px minmax\(0,1fr\)/, '左列上格高按内容自适应，中间一行是分隔线')
assert.match(cont, /grid-template-areas:\s*"detail reply"\s*"split reply"\s*"map reply"/, '会话详情/分隔线/脑图三行，右列跨三行')

/* ===== 二、三个元素各就各位 ===== */
const side = rule('.dtb-brain .dtb-brain-side{')
assert.ok(side, '会话详情规则')
assert.match(prop(side, 'grid-area'), /detail/, '会话详情占左上格')
assert.doesNotMatch(prop(side, 'width') || '', /--dtb-side-w/, '会话详情宽度交给网格列，不再自己设百分比')

const map = rule('.dtb-brain.has-detail .dtb-brain-map,')
assert.ok(map, '脑图容器规则')
assert.match(prop(map, 'grid-area'), /map/, '脑图容器占左下格（在左栏内，不是并排第三栏）')
assert.match(map, /overflow:hidden/, '脑图容器必须裁剪，拖动溢出的节点不能跑进两栏')
assert.doesNotMatch(prop(map, 'width') || '', /--dtb-mid-w/, '脑图宽度交给网格列，与左栏同宽')

const reply = rule('.dtb-brain .dtb-brain-replybox{')
assert.ok(reply, '回复详情规则')
assert.match(prop(reply, 'grid-area'), /reply/, '回复详情占右列')

/* ===== 三、两条分隔线方向不同 ===== */
const splitBase = rule('.dtb-brain-split{position:absolute')
assert.ok(splitBase, '分隔线基础规则')
assert.doesNotMatch(splitBase, /cursor:(row|col)-resize/, '方向交给 a/b 各自定义')

const splitA = rule('.dtb-brain.has-detail .dtb-brain-split.split-a')
assert.ok(splitA, 'split-a 工作台规则')
assert.match(prop(splitA, 'grid-area'), /split/, 'split-a 占中间那一行，位置跟着会话详情底边')
assert.match(prop(splitA, 'position'), /relative/, 'split-a 回到网格流里，不再按比例绝对定位')
assert.doesNotMatch(prop(splitA, 'top') || '', /--dtb-detail-h/, 'split-a 不再用 --dtb-detail-h 推 top')
assert.match(splitA, /cursor:row-resize/, 'split-a 上下拖')

const splitB = rule('.dtb-brain-split.split-b{')
assert.ok(splitB, 'split-b 规则')
assert.match(splitB, /width:8px/, 'split-b 是竖线')
assert.match(splitB, /cursor:col-resize/, 'split-b 左右拖')
assert.match(prop(splitB, 'left'), /--dtb-side-w/, 'split-b 位于左栏与右栏之间')

/* ===== 四、拖动函数按模式改不同变量 ===== */
assert.match(css, /function startBrainSplitDrag\(event, mode\)/, '拖动函数支持两种模式')
assert.match(css, /who === 'a'[\s\S]{0,500}--dtb-detail-cap/, "拖 split-a 改 --dtb-detail-cap（高度上限）")
assert.match(css, /else \{[\s\S]{0,300}--dtb-side-w/, "拖 split-b 改 --dtb-side-w（宽度）")
assert.match(css, /commitBrainDetailRatio\(ratio\)/, '松手记住高度上限比例')
assert.match(css, /commitBrainSideRatio\(ratio\)/, '松手记住宽度')

/* ===== 五、两栏同一份透光玻璃、皮肤隔离（不回归） ===== */
const sideGlass = rule('.dtb-brain .dtb-brain-side,.dtb-brain-side.dtb-brain-side-session{background:var(--dtb-glass-sheen)')
const replyGlass = rule('.dtb-brain .dtb-brain-replybox,.dtb-brain-replybox{background:var(--dtb-glass-sheen)')
assert.ok(sideGlass && replyGlass, '两栏都必须引用同一份玻璃变量')
const glassBody = (r) => r.slice(r.indexOf('{') + 1)
assert.equal(glassBody(sideGlass), glassBody(replyGlass), '两栏玻璃声明必须完全一致')
assert.match(css, /--dtb-glass-tint:rgba\(/, '玻璃底色来自共享变量')
assert.match(css, /--dtb-glass-blur:none/, '玻璃不做背景模糊（模糊会把壁纸糊掉）')
assert.doesNotMatch(side, /--brain-bg|--brain-panel/, '不继承脑图皮肤变量')
assert.doesNotMatch(reply, /--brain-bg|--brain-panel/, '不继承脑图皮肤变量')
assert.match(css, /\.dtb-brain\.skin-fusion\{background:transparent\}/, 'fusion 皮肤不染工作台')
assert.ok(css.includes('.dtb-brain-skin-layer{'), '皮肤底衬存在')
assert.match(css, /\.dtb-brain\.has-detail:not\(\.full-brain\) \.dtb-brain-skin-layer/, '大屏脑图里皮肤底衬仍用基础绝对定位铺满整块')
/* 大屏脑图时容器 display:block，网格失效，地图必须自己回到绝对定位铺满——
 * 否则 has-detail 的 position:relative + height:auto 会让它塌成上方一小块。 */
assert.match(css, /\.dtb-brain\.full-brain \.dtb-brain-map\{position:absolute!important;inset:0!important/, '大屏时地图铺满整块，不能塌成一小块')
assert.match(css, /\.dtb-brain\.full-brain \.dtb-brain-map>\s*\.dtb-brain-svg\{position:absolute;inset:0;width:100%;height:100%\}/, '大屏时画布仍铺满地图')

/* ===== 六、回复详情跨三行但不参与行高计算 ===== */
assert.match(css, /\.dtb-brain\.has-detail \.dtb-brain-replybox,\.dtb-brain\.has-reply \.dtb-brain-replybox\{contain:size\}/, '回复详情加 size containment，不能把第一行 auto 撑高')

/* ===== 七、回复详情不能写 role="dialog" ===== */
/* Wallpaper Engine 玻璃插件会把第三方 [role="dialog"] 刷成不透明实底（#277），
 * 右栏当年就是这样变成一块灰的；它只是侧栏，语义上用 region。 */
const replyMark = css.indexOf("className: 'dtb-brain-replybox'")
assert.ok(replyMark > 0, '应能找到回复详情的容器')
const replyBlock = css.slice(replyMark, replyMark + 500)
assert.match(replyBlock, /role: 'region'/, '回复详情用 region 语义，避免被宿主/壁纸插件当成弹窗刷实底')
assert.doesNotMatch(replyBlock, /role: 'dialog'/, '回复详情不能再带 role="dialog"')

/* ===== 七、底部入口列 / 设置框（不回归） ===== */
assert.match(css, /\.dtb-brain-tabs\{[^}]*bottom:10px/, '入口列贴底')
/* 设置框（大屏 / 齿轮）挂在脑图里、贴右上角；缩小时它在左下那一格的右上。 */
assert.match(css, /\.dtb-brain\.has-detail \.dtb-brain-map>\.dtb-brain-tools[\s\S]{0,220}right:10px!important[\s\S]{0,80}top:10px!important/, '设置框贴在脑图右上角')
assert.match(css, /\.dtb-brain\.gear-open \.dtb-brain-map>\.dtb-brain-bgwrap\{left:auto;right:10px;top:52px/, '齿轮面板在设置框正下方')
assert.match(css, /fusion \? brainToolsBar : null,\s*\n\s*\/\* 齿轮展开的面板也挂在地图里/, '设置框与齿轮面板都渲染在脑图容器里')
assert.match(css, /\.dtb-brain>\.dtb-brain-follow\{[^}]*left:186px/, '追问框在入口列右侧')

console.log('PASS: 左栏（会话详情自适应/分隔线/脑图）+ 右栏，两条分隔线方向正确，两栏玻璃同源')