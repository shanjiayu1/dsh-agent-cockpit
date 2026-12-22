/* 「会话详情」面板：高度仍由 --dtb-detail-cap 封顶，超出部分自己滚 + 进度条，
 * 头部/元信息/要求/按钮都按内容排布；窄屏抽屉同样封顶。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* 取一条选择器的声明块。last=true 取最后一次出现（同一选择器后面会覆盖前面）。 */
function rule(selector, last = false) {
  const at = last ? source.lastIndexOf(selector + '{') : source.indexOf(selector + '{')
  assert.ok(at >= 0, 'missing rule ' + selector)
  const end = source.indexOf('}', at)
  return source.slice(at + selector.length + 1, end)
}

// —— 会话详情那一份弹窗挂上固定大小的类，工作区那份不动 ——
assert.match(source, /className: 'dtb-brain-side dtb-brain-side-session'/, 'the session dock opts into the fixed layout')
assert.match(source, /className: 'dtb-brain-side', onPointerDown: stopEvent \},\s*\n\s*detailHead\('工作区详情'\)|className: 'dtb-brain-side', onPointerDown: stopEvent \},\s*\n\s*h\('div', \{ className: 'dtb-brain-side-title', title: pickItem\.title \}/, 'the workspace dock keeps the auto-sized shell')

// —— 弹窗本身：高度封顶 + 竖向排布 + 超出部分可滚（内容少时仍贴合，不写死 height） ——
const shellIdx = source.indexOf('.dtb-brain-side-session{display:flex')
const shell = shellIdx < 0 ? '' : source.slice(shellIdx, source.indexOf('}', shellIdx))
assert.match(shell, /display:flex/, 'the dock becomes a column so children can be pinned')
assert.match(shell, /flex-direction:column/, 'children stack vertically')
assert.match(shell, /max-height:none/, '会话详情不再固定高度上限：高度由网格行高决定，拖分隔线可加高')
assert.doesNotMatch(shell, /(^|;)height:/, 'the dock hugs its content when the chain is short')
/* 内容比上限高时整块滚：滚轮 + 右侧进度条，底部按钮不再被裁掉。 */
assert.match(shell, /overflow-y:auto/, 'the dock scrolls instead of clipping the bottom rows')
assert.match(shell, /overflow-x:hidden/, 'only vertical scrolling inside the dock')

// —— 网格里那条更高特异度的声明也必须可滚，否则又被压回 hidden ——
const dockRule = rule('.dtb-brain .dtb-brain-side.dtb-brain-side-session')
assert.match(dockRule, /overflow-y:auto!important/, 'the grid rule must keep the pane scrollable')
assert.match(dockRule, /max-height:var\(--dtb-detail-cap/, 'the height cap still comes from the detail ratio')
assert.match(dockRule, /scrollbar-width:thin/, 'the wheel progress bar stays visible')

// —— 头部、元信息、按钮定高；要求和选项按内容自然排布 ——
const pinned = rule('.dtb-brain-side-session .dtb-brain-side-head,.dtb-brain-side-session .dtb-brain-side-title,.dtb-brain-side-session .dtb-brain-side-path,.dtb-brain-side-session .dtb-brain-side-row,.dtb-brain-side-session .dtb-brain-side-open')
assert.match(pinned, /flex:none/, 'every fixed row keeps its natural height')
const blocks = rule('.dtb-brain-side-session>.dtb-brain-side-block:not(.dtb-brain-chain)')
assert.match(blocks, /flex:none/, 'the question / prompt blocks keep their natural height')
assert.match(blocks, /min-height:0/, 'a block is still allowed to shrink below its content')

// —— 修改节点链：不再裁剪，也不再单独开滚动面 ——
const chain = rule('.dtb-brain-side-session .dtb-brain-chain')
assert.match(chain, /flex:none/, 'the chain does not steal height from the question blocks')
assert.match(chain, /min-height:0/, 'the cap may collapse on a very short canvas')
assert.match(chain, /overflow:visible/, 'the chain itself no longer clips rows')
assert.match(chain, /display:flex/, 'the chain is a flex column so its rows keep natural height')

/* 内层节点列表跟着内容长，滚动统一交给面板（避免两个滚动面）。 */
const chainList = rule('.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-chain-list')
assert.match(chainList, /max-height:none/, 'the list no longer caps its own height')
assert.match(chainList, /overflow:visible/, 'the list does not open a second scroll container')
assert.match(chainList, /min-height:0/, 'the box may collapse on a very short canvas')

const chainRows = rule('.dtb-brain-side-session .dtb-brain-chain .dtb-gd-step')
assert.match(chainRows, /flex:none/, 'each step keeps its height and the panel scrolls')

// 链头与「继续加载更早节点」不滚动、不吸顶，免得盖住节点。
assert.match(rule('.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-side-label,.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-side-path,.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-alias-btn'), /flex:none/)
const label = rule('.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-side-label:not(.dtb-brain-chain-head)', true)
assert.match(label, /position:static/, 'the step counter sits above the list instead of covering it')
assert.doesNotMatch(label, /position:sticky/, 'a sticky counter would cover the first visible step')
assert.doesNotMatch(label, /background/, 'without stickiness the counter needs no opaque backdrop')
/* 0.90.2：标题行本身要当折叠开关的定位锚点，所以它是 relative，不是 static。 */
assert.match(rule('.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-chain-head'), /position:relative/, 'the title row anchors the absolutely positioned toggle')

// —— 底部按钮：在面板滚动区里，和内容一起翻，不再被裁掉 ——
assert.match(rule('.dtb-brain-side-session .dtb-brain-side-open', true), /margin-top:14px/)

// —— 窄屏（<840px）弹窗变底部抽屉，同样封顶，别让节点撑出屏幕 ——
const narrow = source.slice(source.indexOf('@container (max-width:840px)'), source.indexOf('@container (max-width:840px)') + 2400)
assert.match(narrow, /\.dtb-brain-side\.dtb-brain-side-session\{max-height:min\(360px,calc\(100% - 32px\)\)\}/, 'the drawer is capped on narrow canvases too')
assert.match(narrow, /\.dtb-brain\.has-follow \.dtb-brain-side\.dtb-brain-side-session\{bottom:136px;max-height:min\(300px/, 'the drawer clears the follow box instead of overlapping it')

// —— 新类只在会话详情上，不能顺手改掉别处的 .dtb-brain-side ——
const baseSide = rule('.dtb-brain-side')
assert.doesNotMatch(baseSide, /height:min\(600px/, 'the shared dock rule stays auto-sized')

console.log('PASS: 会话详情仍按比例封顶，超出部分自己滚（进度条可见），节点链不再单独滚也不会被裁，窄屏抽屉同样封顶')