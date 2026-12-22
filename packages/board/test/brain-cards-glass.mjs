/* 「已执行 / 待执行 / 待处理」面板（.dtb-brain-cards）必须和两栏用同一份清玻璃。
 *
 * 起因：这块面板一直读 --brain-panel（94% 深色实底）。两栏改成清玻璃之后，
 * 它就变成画布上一块黑框，行间分隔线还把每一行衬成一条黑带
 * —— 用户原话「原来是玻璃框 现在每一行多了黑色背景」。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function rule(selector, last = false) {
  const needle = selector + '{'
  let at = -1
  if (last) {
    let i = source.length
    while ((i = source.lastIndexOf(needle, i - 1)) >= 0) {
      if (!source.slice(Math.max(0, i - 40), i).includes('.dtb-theme-app ')) { at = i; break }
    }
  } else {
    let i = -1
    while ((i = source.indexOf(needle, i + 1)) >= 0) {
      if (!source.slice(Math.max(0, i - 40), i).includes('.dtb-theme-app ')) { at = i; break }
    }
  }
  assert.ok(at >= 0, 'missing rule ' + selector)
  return source.slice(at + selector.length + 1, source.indexOf('}', at))
}

/* —— ① 面板本体走玻璃变量，不再读 --brain-panel —— */
const panelGlass = rule('.dtb-brain .dtb-brain-cards')
assert.match(panelGlass, /background:var\(--dtb-glass-sheen\)!important/, '面板用共享玻璃高光')
assert.match(panelGlass, /background-color:var\(--dtb-glass-tint\)!important/, '面板用共享玻璃底色')
assert.match(panelGlass, /border-top-color:var\(--dtb-glass-edge-top\)!important/, '顶边最亮')
assert.match(panelGlass, /border-bottom-color:var\(--dtb-glass-edge-bottom\)!important/, '底边收暗')
assert.match(panelGlass, /box-shadow:var\(--dtb-glass-glow\)!important/, '外阴影与内顶光同两栏')
assert.doesNotMatch(panelGlass, /--brain-panel/, '不能继续用旧的深色底变量')

/* —— ② 行自己完全不铺底：黑带就是这条 —— */
const row = rule('.dtb-brain .dtb-brain-cards .dtb-brain-cards-row')
assert.match(row, /background:transparent!important/, '行不铺底色，玻璃直接透出来')
assert.match(row, /border-top-color:color-mix\(in srgb,var\(--dtb-glass-edge\)/, '分隔线用玻璃描边色，不用实心深色')

/* 悬停/选中仍要能看出来，但不能变成实心块 */
assert.match(rule('.dtb-brain .dtb-brain-cards .dtb-brain-cards-row:hover'), /rgba\(122,162,247,\.10\)!important/)
assert.match(rule('.dtb-brain .dtb-brain-cards .dtb-brain-cards-row.active'), /rgba\(122,162,247,\.16\)!important/)

/* —— ③ 头部与空态同样不铺底 —— */
assert.match(rule('.dtb-brain .dtb-brain-cards .dtb-brain-cards-head,.dtb-brain .dtb-brain-cards .dtb-brain-cards-empty'), /background:transparent!important/)

/* —— ④ 面板里的小按钮跟着玻璃走，不用强调色实底 —— */
const smallBtn = rule('.dtb-brain .dtb-brain-cards .dtb-brain-side-open')
assert.match(smallBtn, /background:rgba\(120,190,225,\.10\)!important/, '小按钮改成极淡玻璃底')
assert.match(smallBtn, /border:1px solid color-mix\(in srgb,var\(--dtb-glass-edge\)/, '描边来自玻璃变量')
assert.doesNotMatch(smallBtn, /--brain-accent/, '不再用强调色实底')
assert.match(rule('.dtb-brain .dtb-brain-cards .dtb-brain-side-open:hover:not(:disabled)'), /rgba\(120,210,240,\.20\)!important/)
assert.match(rule('.dtb-brain .dtb-brain-cards .dtb-brain-side-open:disabled'), /background:transparent!important/)

/* —— ⑤ 四块面板共用同一条规则（已执行 / 待执行 / 落卡确认 / 待处理） —— */
const panelOpenings = (source.match(/className: 'dtb-brain-cards(?=[ '"])/g) || []).length
assert.equal(panelOpenings, 4, '已执行 / 待执行 / 落卡确认 / 待处理四块都用 .dtb-brain-cards，一条玻璃规则覆盖全部')
assert.match(source, /className: 'dtb-brain-cards dtb-brain-permission'/, '待处理面板带自己的修饰类，不影响玻璃规则匹配')
assert.match(source, /className: 'dtb-brain-cards dtb-brain-ingress'/, '落卡确认面板带自己的修饰类')

/* —— ⑥ 两栏玻璃声明仍逐字相同（不能借这次改动分化） —— */
const bodyOf = (sel) => rule(sel).slice(rule(sel).indexOf('{') + 1)
const side = bodyOf('.dtb-brain .dtb-brain-side,.dtb-brain-side.dtb-brain-side-session')
const reply = bodyOf('.dtb-brain .dtb-brain-replybox,.dtb-brain-replybox')
assert.equal(side, reply, '两栏玻璃必须逐字一致')

/* —— ⑦ 四块面板不能写 role="dialog" ——
 * 壁纸玻璃插件有 `body[data-we-glass-floaters] [role="dialog"]… > div` 规则，
 * 会给 dialog 的每个直接子 div 刷实底；我们的行就是直接子 div，于是
 * “玻璃框里每行一条黑背景”。回复详情当年就是被这条坑到，改成 region 才对。 */
/* 四个面板的开标签：className 含 dtb-brain-cards，到 aria-label 结束。 */
const openings = source.match(/h\('div', \{ className: 'dtb-brain-cards[^)]*?'aria-label': '[^']+' \}/g) || []
assert.equal(openings.length, 4, '应找到四个 .dtb-brain-cards 面板开标签')
for (const opening of openings) {
  const label = (opening.match(/'aria-label': '([^']+)'/) || [])[1]
  assert.match(opening, /role: 'region'/, label + ' 必须用 region 语义，不能被当成弹窗刷实底')
  assert.doesNotMatch(opening, /role: 'dialog'/, label + ' 不能再带 role="dialog"')
}
/* 待确认记忆面板同理。 */
const expAt = source.indexOf("className:'dtb-experience'")
assert.ok(expAt > 0, 'missing experience panel')
assert.match(source.slice(expAt, expAt + 160), /role:'region'/, '待确认记忆面板也用 region')

/* —— ⑧ 待确认记忆：浮在回复详情之上，必须自带模糊与足够对比 ——
 * 它自己几乎不铺底色（清玻璃），压在回复正文上时两层文字会糊在一起，
 * 所以这一块要额外给背景模糊 + 一点实底 + 文字投影。
 * 0.91.0 起这套「厚玻璃」抽成 --dtb-glass-dense-*，任务框必须引用同一组变量。 */
const expGlass = (source.match(/\.dtb-brain \.dtb-experience\{backdrop-filter:[^}]+\}/g) || []).join('\n')
assert.ok(expGlass, 'missing dense glass rule for .dtb-experience')
assert.match(expGlass, /backdrop-filter:var\(--dtb-glass-dense-blur\)/, '待确认记忆浮层必须做真实背景模糊')
assert.match(expGlass, /background-color:var\(--dtb-glass-dense-tint\)/, '在玻璃色上再压一点实底')
assert.doesNotMatch(expGlass, /--dsw-alias-bg-layer-1/, '不能回到不透明实底，那样又和壁纸割裂')

/* —— ⑧b 任务框与待确认记忆必须逐字同源（用户报「透明度不一致」）——
 * 它们各自不能再写死数值：一旦两边各写一份，改一处就又不一致了。 */
const cardsDense = (source.match(/\.dtb-brain \.dtb-brain-cards\{backdrop-filter:[^}]+\}/g) || []).join('\n')
assert.ok(cardsDense, 'missing dense glass rule for .dtb-brain-cards')
assert.match(cardsDense, /backdrop-filter:var\(--dtb-glass-dense-blur\)!important/, '任务框的背景模糊必须与待确认记忆同源')
assert.match(cardsDense, /background-color:var\(--dtb-glass-dense-tint\)!important/, '任务框的底色必须与待确认记忆同源')
const denseTokens = source.match(/--dtb-glass-dense-tint:([^;]+);--dtb-glass-dense-blur:([^}]+)\}/)
assert.ok(denseTokens, '厚玻璃必须抽成 --dtb-glass-dense-* 两个变量')
assert.match(denseTokens[1], /color-mix\(in srgb,var\(--dtb-glass-tint\) 30%,rgba\(6,18,28,\.55\)\)/, '厚玻璃底色 = 清玻璃色 30% + 深底 55%')
assert.match(denseTokens[2], /blur\(22px\) saturate\(1\.1\)/, '厚玻璃模糊 = blur(22px) saturate(1.1)')
/* 不许再有第二处硬编码同样的模糊/底色，否则等于又分叉了。 */
const hardcodedBlur = (source.match(/backdrop-filter:blur\(22px\) saturate\(1\.1\)/g) || []).length
assert.equal(hardcodedBlur, 0, '模糊只能写在 --dtb-glass-dense-blur 里，不能散落硬编码')
const hardcodedTint = (source.match(/color-mix\(in srgb,var\(--dtb-glass-tint\) 30%,rgba\(6,18,28,\.55\)\)/g) || []).length
assert.equal(hardcodedTint, 1, '厚玻璃底色只该出现在变量定义那一处')
/* 卡片与 KEY 条目要有自己的底与投影，否则模糊层之上依然糊。 */
const expCards = rule('.dtb-brain .dtb-experience .dtb-exp-card,.dtb-brain .dtb-experience .dtb-exp-keyitem')
assert.match(expCards, /background:color-mix\(in srgb,var\(--dtb-glass-edge\)/)
assert.match(expCards, /text-shadow/, '卡片文字要有投影')
assert.match(source, /\.dtb-brain \.dtb-experience :is\(\.dtb-exp-head h3,\.dtb-exp-meta,\.dtb-exp-keyitem p,\.dtb-exp-keyitem small,\.dtb-exp-card strong\)\{text-shadow/, '面板内正文都要有投影')

console.log('PASS: 已执行/待执行/待处理/待确认记忆四块面板共用同一份清玻璃，待确认记忆还叠了模糊与投影防文字重叠')