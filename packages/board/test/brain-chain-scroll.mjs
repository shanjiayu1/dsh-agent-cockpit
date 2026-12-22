/* 会话详情滚动口径：整块一个滚动面 + 右侧进度条；修改节点超过 6 条先折起中间。
 *
 * 历史：① 标题吸顶盖住节点 → 改成两层结构（外层不滚，内层滚）；
 *       ② 用户要求面板别用滚轮翻 → 面板 overflow:hidden，节点列表自己滚；
 *       ③ 节点链一长、要求一多，底部按钮被裁掉（用户实测「内容显示不全」）→
 *          改回「面板自己滚」：滚轮落在面板任意位置都能翻到底，右侧进度条
 *          显示当前位置；节点列表不再单开滚动，避免两个滚动面互相打架；
 *       ④ 节点一多，一进门就是一屏节点 → 超过 6 条（初始 + 最新 5 条修改）
 *          默认折起中间，只留初始节点和最近 5 次修改，点「展开全部」再看整条链。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const css = source.slice(source.indexOf('var CSS = ['), source.indexOf("].join('\\n')"))

function rule(selector, optional) {
  const at = css.indexOf(selector + '{')
  if (at < 0) {
    if (optional) return ''
    assert.fail('missing rule ' + selector)
  }
  const end = css.indexOf("',", at)
  return css.slice(at + selector.length + 1, end)
}

/* —— ① 会话详情整块滚动（不再裁剪内容） —— */
const shell = rule('.dtb-brain-side-session')
assert.match(shell, /overflow-y:auto/, 'the session detail scrolls with the wheel')
assert.match(shell, /overflow-x:hidden/, 'only vertical scrolling; no sideways jitter')
assert.match(shell, /overscroll-behavior:contain/, 'scrolling the pane must not drag the canvas behind it')

/* 兜底规则：网格里那条更高特异度的声明也必须是可滚的，且给出进度条配色。 */
const dock = rule('.dtb-brain .dtb-brain-side.dtb-brain-side-session')
assert.match(dock, /overflow-y:auto!important/, 'the grid rule must not clip the pane again')
assert.match(dock, /scrollbar-width:thin/, 'a visible slim scrollbar is the wheel progress bar')
assert.match(dock, /scrollbar-color:/, 'the scrollbar needs an explicit colour to be visible on glass')

/* —— ② 进度条：原生滚动条单独配色，玻璃上也能看清位置 —— */
assert.match(css, /\.dtb-brain-side\.dtb-brain-side-session::-webkit-scrollbar\{width:9px\}/, 'a real scrollbar track is drawn')
assert.match(css, /\.dtb-brain-side\.dtb-brain-side-session::-webkit-scrollbar-thumb\{/, 'the thumb shows how far through the content you are')

// —— ③ 外层节点链不再裁剪，也不再单独滚 ——
const chain = rule('.dtb-brain-side-session .dtb-brain-chain')
assert.match(chain, /display:flex/, 'the chain is a flex column')
assert.match(chain, /overflow:visible/, 'the chain box no longer clips its rows')

// —— ④ 节点列表：高度随内容，统一交给面板那一个滚动面 ——
const list = rule('.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-chain-list')
assert.match(list, /max-height:none/, 'the list no longer has its own height cap')
assert.match(list, /overflow:visible/, 'no second scroll container inside the pane')

/* 渲染层不能再写内联 maxHeight；条数按「初始 + 最新 5 条」折叠，展开才全画。 */
assert.doesNotMatch(source, /style: \{ maxHeight: listMax \+ 'px' \}/, 'no leftover height budget on the list')
assert.doesNotMatch(source, /var fixed = 236 \+/, 'the old fixed-height budget is gone')
assert.match(source, /var chainRows = brainChainRows\(turns, chainExpanded\)/, 'the renderer asks the collapse helper for rows')
assert.match(source, /chainRows\.map\(function \(row\)/, 'the renderer maps the collapsed rows, keeping original indexes')
assert.doesNotMatch(source, /turns\.slice\(startIndex\)/, 'no ad-hoc row slicing in the renderer')

// —— ⑤ 折叠口径：初始 + 最新 5 条，展开看全部（纯函数单独跑） ——
const chainHelper = (function () {
  const at = source.indexOf('    function brainChainRows(')
  assert.ok(at >= 0, 'missing brainChainRows')
  const end = source.indexOf('\n    }\n', at)
  assert.ok(end > at, 'unterminated brainChainRows')
  const context = { Array, Object, JSON }
  vm.createContext(context)
  vm.runInContext(source.slice(at, end + 8), context)
  return context.brainChainRows
})()
const ids = (n) => Array.from({ length: n }, (_, i) => ({ id: 't' + i, text: 'step ' + i }))
const indexesOf = (rows) => Array.from(rows, (r) => r.index)
let rows6 = chainHelper(ids(6), false)
assert.deepEqual(indexesOf(rows6), [0, 1, 2, 3, 4, 5], '6 条（初始 + 5 条修改）不折叠，全部显示')
assert.deepEqual(Array.from(rows6, (r) => r.turn.id), ['t0', 't1', 't2', 't3', 't4', 't5'])
let rows7 = chainHelper(ids(7), false)
assert.deepEqual(indexesOf(rows7), [0, 2, 3, 4, 5, 6], '7 条时折起中间 1 条：初始 + 最后 5 条')
assert.equal(7 - rows7.length, 1, '被折起的条数 = 总数 - 可见条数')
let rows12 = chainHelper(ids(12), false)
assert.deepEqual(indexesOf(rows12), [0, 7, 8, 9, 10, 11], '12 条时只留初始 + 最新 5 条')
assert.equal(12 - rows12.length, 6, '中间的 6 条收起')
assert.equal(rows12[0].turn.id, 't0', '初始节点永远可见')
let rows12b = chainHelper(ids(12), true)
assert.deepEqual(indexesOf(rows12b), Array.from({ length: 12 }, (_, i) => i), '展开后整条链按原顺序出现')
assert.equal(12 - rows12b.length, 0, '展开后没有隐藏节点')
/* index 必须是原链下标：列表点击/高亮靠它，不能因为折叠重排。 */
assert.equal(rows12[1].turn.id, 't7')
assert.equal(rows12[1].index, 7)

// —— ⑥ 折叠 UI：计数、标题行末尾的小开关、中间提示行 ——
const chainBlock = source.slice(source.indexOf("className: 'dtb-brain-side-block dtb-brain-chain'"))
assert.match(chainBlock, /' · 已收起 ' \+ chainHidden \+ ' 条'/, 'the counter tells how many nodes are folded')
assert.match(chainBlock, /chainSeen > 6 \? h\('button', \{/, 'the toggle only appears when something is folded')
assert.match(source, /var chainSeen = Math\.max\(turns\.length, selectedReply\.seenTurns \|\| 0\)/, 'the toggle keys off the largest turn count ever seen, so a re-read cannot make it flicker')
assert.match(chainBlock, /className: 'dtb-brain-chain-toggle'/, 'the toggle has its own class')
assert.match(chainBlock, /\? '收起' : '展开'/, 'the toggle only says 展开 / 收起')
assert.doesNotMatch(chainBlock, /'展开全部 ' \+ turns\.length|'收起，只看初始/, 'the button copy stays short, no counts in the label')
assert.match(chainBlock, /setBrainChainExpandedId\(chainExpanded \? '' : pickSession\.id\)/, 'clicking the toggle expands / collapses this session')
assert.match(source, /var chainExpanded = brainChainExpandedId === pickSession\.id/, 'expansion is remembered per session')
/* 链里不插「还有 N 条」提示行：收起条数只写在标题行，节点列表直接就是节点。 */
assert.doesNotMatch(source, /dtb-brain-chain-more/, 'no hint row inside the chain any more')
assert.doesNotMatch(chainBlock, /中间还有|点右上/, 'no extra hint text between the folded nodes')

/* 开关放在「修改节点 · N 步…」这一行的末尾：同一行容器里，文字左、按钮右。 */
assert.match(chainBlock, /className: 'dtb-brain-side-label dtb-brain-chain-head'/, 'the counter and the toggle share one title row')
const headStart = chainBlock.indexOf("dtb-brain-chain-head")
const headRowEnd = chainBlock.indexOf("})(),", headStart)
assert.ok(headRowEnd > headStart, 'the title row closes after the toggle')
const headRow = chainBlock.slice(headStart, headRowEnd)
assert.match(headRow, /className: 'dtb-brain-chain-head-text'/, 'the counter text is its own flexible span')
assert.match(headRow, /className: 'dtb-brain-chain-toggle'/, 'the toggle lives at the end of the title row')
assert.ok(headRow.indexOf("'展开'") > headRow.indexOf("dtb-brain-chain-head-text"), 'the toggle comes after the text')

const toggleRule = rule('.dtb-brain-chain-toggle')
assert.match(toggleRule, /height:18px/, 'the toggle is smaller than a normal button')
assert.match(toggleRule, /font-size:10px/, 'the toggle label is small')
assert.match(toggleRule, /flex:none/, 'the toggle never shrinks or wraps')
const headRule = rule('.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-chain-head')
assert.match(headRule, /display:flex/, 'the title row lays the toggle out inline')
assert.match(headRule, /align-items:center/, 'text and toggle sit on one baseline')
assert.match(rule('.dtb-brain-chain-head-text'), /text-overflow:ellipsis/, 'a long counter truncates instead of pushing the toggle away')

// —— ⑤ 标题：不吸顶、不盖内容 ——
/* 0.90.2：标题行必须是开关的定位锚点；其它 label 才用 static。
 * 开关改成绝对定位后，位置不再受链内容宽度影响（否则会被挤出面板）。 */
const label = rule('.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-side-label:not(.dtb-brain-chain-head)')
assert.match(label, /position:static/, 'other labels stay static so they sit above the list')
const headAnchor = rule('.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-chain-head')
assert.match(headAnchor, /position:relative/, 'the title row is the positioning anchor for the toggle')
assert.match(rule('.dtb-brain-chain-toggle'), /position:absolute/, 'the toggle is pinned to the row end, not pushed by content width')
assert.match(rule('.dtb-brain-chain-toggle'), /right:0/, 'the toggle sticks to the right edge of the title row')
assert.match(rule('.dtb-brain-chain-head-text'), /padding-right:46px/, 'the counter reserves room so the toggle never overlaps it')
assert.doesNotMatch(label, /position:sticky/, 'a sticky counter is exactly what covered the top step')
assert.doesNotMatch(label, /z-index/, 'without stickiness there is nothing to stack above')

// 整个样式表里不该再有靠 sticky 压住节点链的写法。
assert.equal(css.indexOf('position:sticky'), -1, 'no sticky rule may cover the step list')

// —— ⑥ 结构：节点列表仍被那层容器包住，计数标题在列表之前 ——
const chainMarkup = source.slice(source.indexOf("className: 'dtb-brain-side-block dtb-brain-chain'"))
const listAt = chainMarkup.indexOf("className: 'dtb-brain-chain-list'")
const firstStepAt = chainMarkup.indexOf("className: 'dtb-gd-step'")
assert.ok(listAt >= 0, 'the markup must wrap the steps in a dedicated list')
assert.ok(firstStepAt > listAt, 'every step has to live inside that list')
const labelAt = chainMarkup.indexOf("'修改节点 · '")
assert.ok(labelAt >= 0 && labelAt < listAt, 'the counter is a sibling before the list')

console.log('PASS: 会话详情整块滚动 + 右侧进度条；修改节点 >6 条默认折起中间（初始 + 最新 5 条），标题行末尾的小开关可展开全部')