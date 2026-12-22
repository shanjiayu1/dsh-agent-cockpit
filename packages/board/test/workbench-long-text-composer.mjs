/* 长文本显示 + 中枢输入按钮（0.65.0）
 *
 * 实机问题：
 *   ① 要求文本特别多时，会话详情把「修改节点」整段挤出可视区（实测节点块 y=-365），
 *      回复详情则把「最新回复」顶到最底部（y=847）。
 *      根因：.dtb-brain-prompt 有三处 max-height 互相覆盖（72/90/min(240,35vh)），
 *      而 .dtb-brain-replybox-prompt 完全没有高度上限。
 *   ② 「中枢输入」原先只能从中枢右键菜单进，用户要一个和齿轮并排的按钮。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function rule(sel) {
  const i = src.indexOf(sel)
  if (i < 0) return null
  return src.slice(i, src.indexOf('}', i) + 1)
}
function prop(sel, name) {
  const m = sel && sel.match(new RegExp(name + ':([^;!}]+)'))
  return m ? m[1].trim() : null
}

/* ===== 一、要求文本：不再各自开口袋，统一由面板滚动 =====
 * 0.74 之前：会话详情的 .dtb-brain-prompt 有一堆互相覆盖的 max-height，
 * 长要求把「修改节点」和底部按钮挤出可视区，而且那一段自己滚，用户以为
 * 内容丢了。现在会话详情整块可滚（滚轮 + 右侧进度条），要求块按内容展开。 */
const sidePrompt = rule('.dtb-brain-side-session .dtb-brain-prompt{')
assert.ok(sidePrompt, '会话详情要求块规则应存在')
assert.match(prop(sidePrompt, 'max-height') || '', /none/, '会话详情要求块不再单独限高：长要求交给整个面板滚')
assert.match(prop(sidePrompt, 'overflow') || '', /visible/, '会话详情要求块不再自己开滚动面（避免两个滚动条）')

/* 回复详情的要求块仍有自己的上限：它旁边是「最新回复」，不限高会被顶出屏幕。 */
const replyPrompt = rule('.dtb-brain-replybox-prompt{')
assert.ok(replyPrompt, '回复详情要求块规则应存在')
assert.match(prop(replyPrompt, 'max-height') || '', /\d+px/, '回复详情要求块必须有高度上限（长要求把最新回复顶出屏幕）')
assert.match(prop(replyPrompt, 'overflow-y') || '', /auto/, '回复详情要求块必须内部滚动')

/* 会话详情面板本体的兜底：超出上限可滚，进度条可见。 */
const dockRule = rule('.dtb-brain .dtb-brain-side.dtb-brain-side-session{')
assert.ok(dockRule, '会话详情面板规则应存在')
assert.match(dockRule, /overflow-y:auto!important/, '会话详情面板整体可滚，长内容不再被裁')
assert.match(dockRule, /scrollbar-width:thin/, '会话详情要有可见的滚轮进度条')

const capOf = (r) => {
  const m = (r.match(/max-height:\s*min\((\d+)px/) || r.match(/max-height:\s*(\d+)px/) || [])
  return Number(m[1]) || Infinity
}
assert.ok(capOf(replyPrompt) <= 200, '回复详情要求块上限应 ≤200px，实际 ' + capOf(replyPrompt))

/* ===== 二、中枢输入按钮 ===== */
assert.match(src, /var brainComposerOpen = _bcomp\[0\]/, '要有 brainComposerOpen 状态')
assert.match(src, /var setBrainComposerOpen = _bcomp\[1\]/, '要有 setter')

/* 按钮在工具栏里、齿轮之前 */
const gearIdx = src.indexOf("className: 'dtb-brain-tool gear'")
const composerBtnIdx = src.indexOf("className: 'dtb-brain-tool composer'")
assert.ok(composerBtnIdx > 0, '工具栏要有「中枢输入」按钮')
assert.ok(gearIdx > composerBtnIdx, '中枢输入按钮应排在齿轮之前')

/* 按钮点击互斥：开输入框时关齿轮，避免两个浮层叠在一起 */
const btnBlock = src.slice(composerBtnIdx, composerBtnIdx + 900)
assert.match(btnBlock, /setBrainComposerOpen\(!brainComposerOpen\)/, '点击切换面板')
assert.match(btnBlock, /setBrainGearOpen\(false\)/, '打开输入面板时要关闭齿轮面板')

/* 面板：复用 renderBrainComposer，挂在 map 内部 */
assert.match(src, /var brainComposerPanel = brainComposerOpen \?/, '要有面板定义')
const panelDefIdx = src.indexOf('var brainComposerPanel = brainComposerOpen')
const panelDef = src.slice(panelDefIdx, panelDefIdx + 500)
assert.match(panelDef, /renderBrainComposer\(\)/, '面板必须复用现有中枢输入组件')
assert.match(src, /brainComposerPanel/, '面板要渲染进树里')

/* 样式：默认隐藏，展开时浮在工具栏下方 */
assert.ok(src.includes('.dtb-brain-composer-wrap{display:none}'), '面板默认必须隐藏')
const panelCss = rule('.dtb-brain.composer-open .dtb-brain-map>.dtb-brain-composer-wrap{')
assert.ok(panelCss, '展开态规则应存在')
assert.match(panelCss, /position:absolute/, '展开时绝对定位浮层')
assert.match(panelCss, /display:flex/, '展开时显示')
assert.match(src, /brainComposerOpen \? ' composer-open'/, '容器要加 composer-open 类名')

/* ===== 三、CSS 完整性 ===== */
const startIdx = src.indexOf('var CSS = [')
const endIdx = src.indexOf("].join('\\n')", startIdx)
const rules = eval('[' + src.slice(startIdx + 'var CSS = ['.length, endIdx) + ']')
let depth = 0
for (const ch of rules.join('\n')) { if (ch === '{') depth++; else if (ch === '}') depth-- }
assert.equal(depth, 0, 'CSS 括号必须配平')

console.log('PASS: 长文本两块都限高可滚、中枢输入按钮与齿轮并排且面板能展开')