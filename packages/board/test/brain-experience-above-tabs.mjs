/* 待确认记忆 = 和「待执行任务框」同一族的左下角卡片面板。
 *
 * 历史：
 *   2026-12-05 它是贴在画布右侧的整条浮层，右下角压住底部页签，当时靠
 *              「把底边抬到页签之上」解决。
 *   2026-12-08 一度改成遮罩弹窗，用户要求改回来：
 *              **模仿待执行任务框**，点页签在同一个位置展示。
 *
 * 现在的约定：定位与形态必须和 .dtb-brain-cards 完全对齐——
 *   同一个 left、同一个 bottom 算式、同一个 max-height、同样的圆角与玻璃。
 * 这样五个页签点开的东西都长在同一条线上，不会跳来跳去。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const start = source.indexOf('var CSS = [')
const end = source.indexOf("].join('\\n')", start)
const css = eval('[' + source.slice(start + 'var CSS = ['.length, end) + ']').join('\n')

/* —— ① 基础定位：和任务框同一条线 —— */
const panel = css.match(/\.dtb-experience\{position:absolute[^}]*\}/)
assert.ok(panel, '待确认记忆必须是左下角定位的面板（不是遮罩弹窗）')
const rule = panel[0]
assert.match(rule, /left:24px/, '左边界与任务框一致')
assert.match(rule, /bottom:calc\(10px \+ 5 \* 28px \+ 4 \* 5px \+ 20px\)/, '底边算式与任务框完全一致')
assert.match(rule, /max-height:46%/, '最大高度与任务框一致')
assert.match(rule, /border-radius:12px/, '圆角与任务框一致')
assert.match(rule, /width:min\(400px,calc\(100% - 48px\)\)/, '宽度与任务框几乎同宽(400 对 402)，同样窄屏自适应')
assert.match(rule, /overflow:auto/, '内容多了自己滚')
assert.match(rule, /backdrop-filter:blur\(14px\)/, '与任务框同一种玻璃')

/* 任务框本身没被改动，两者仍是同一套定位。 */
const cards = css.match(/\.dtb-brain-cards\{position:absolute[^}]*\}/)
assert.ok(cards, '任务框定位规则还在')
assert.match(cards[0], /left:24px/, '任务框仍在 left:24px')
assert.match(cards[0], /bottom:calc\(10px \+ 5 \* 28px \+ 4 \* 5px \+ 20px\)/, '任务框底边算式没变')
assert.match(cards[0], /max-height:46%/, '任务框高度没变')

/* —— ② 不再有遮罩弹窗那套东西 —— */
assert.equal((source.match(/dtb-exp-layer/g) || []).length, 0, '不能再留遮罩层')
assert.doesNotMatch(css, /\.dtb-exp-layer\{/, '遮罩样式要删干净')
assert.doesNotMatch(css, /\.dtb-experience\{position:relative/, '不能再是弹窗里的 relative 卡片')
assert.doesNotMatch(css, /\.dtb-experience\{[^}]*width:min\(760px/, '不能再是 760 宽的居中弹窗')

/* —— ③ 底边仍要让开底部页签那一列 —— */
const lift = css.match(/\.dtb-brain \.dtb-experience\{bottom:calc\([^}]*\}/)
assert.ok(lift, '面板底边必须显式抬高（页签占 170px）')
assert.match(lift[0], /5 \* 28px/, '按 5 条页签的高度算')
assert.match(lift[0], /4 \* 5px/, '算上页签之间的 4 个间距')
assert.match(lift[0], /!important/, '要压过主题里的同属性规则')

const tabsRule = css.match(/\.dtb-brain \.dtb-brain-tabs\{[^}]*isolation[^}]*\}/)
assert.ok(tabsRule, '页签要有自己的层叠规则')
assert.match(tabsRule[0], /isolation:isolate/, '页签起独立层叠上下文')
assert.match(tabsRule[0], /z-index:24/, '页签层级高于面板')

/* —— ④ 渲染结构：单个 section，没有外层遮罩 —— */
assert.match(source, /return h\('section',\{className:'dtb-experience',role:'region'/, '渲染成单个 section 面板')
assert.match(source, /'aria-label':'待确认记忆'/, '面板语义标签没变')
assert.match(source, /'aria-label':'关闭待确认记忆'/, '关闭按钮还在')
assert.match(source, /onPointerDown:stopEvent/, '面板内点击不冒泡到画布')

console.log('PASS: 待确认记忆与待执行任务框同款（左下角同位展开、无遮罩、让开页签）')