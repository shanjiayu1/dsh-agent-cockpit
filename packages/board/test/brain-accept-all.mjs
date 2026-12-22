/* 待确认记忆面板：只留标题 + 候选列表，「全部接受」在「记忆建议」行右侧。
 *
 * 2026-12-08 要求（逐步收敛到极简）：
 *   ① 工作区筛选、刷新列表都不要；
 *   ② 「全部接受」放在「记忆建议 · N」这一行的右侧；
 *   ③ 去掉「确认后才写入 KEY.md」这句提示；
 *   ④ 点了直接执行，不二次确认。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① busy 状态；二次确认已删 —— */
assert.match(source, /var _accAll = useState\(false\), acceptAllBusy = _accAll\[0\], setAcceptAllBusy = _accAll\[1\]/,
  '要有 busy 状态防连点')
assert.equal((source.match(/var _accAll = useState/g) || []).length, 1, 'state 只声明一次')
assert.doesNotMatch(source, /acceptAllAsk/, '二次确认状态已删')
assert.equal([...source.matchAll(/var\s+(acceptAllBusy|setAcceptAllBusy)\b/g)].length, 0,
  '不能在函数内部再 var 一次（会遮蔽，导致点了没反应）')

/* —— ② 面板本体：只剩标题行，没有筛选/刷新/提示语 —— */
const panelAt = source.indexOf('function renderExperiencePanel()')
assert.ok(panelAt > 0, 'missing renderExperiencePanel')
/* 面板里的 return 段：从它自己的 return h('section' 开始，到函数结束。
 * 用 renderExperienceKeyBlock 的结尾做上界不可靠（中间有嵌套函数），
 * 所以从 return 处截到下一个顶层函数定义。 */
const panelReturn = source.indexOf("return h('section',{className:'dtb-experience'", panelAt)
assert.ok(panelReturn > 0, 'missing 面板 return')
const panelEnd = source.indexOf('\n      function ', panelReturn)
const panel = source.slice(panelReturn, panelEnd > 0 ? panelEnd : panelReturn + 8000)

assert.doesNotMatch(panel, /'aria-label':'筛选工作区'/, '工作区筛选要撤掉')
assert.doesNotMatch(panel, /'刷新列表'/, '刷新列表按钮要撤掉')
assert.doesNotMatch(panel, /'任务经验候选：确认前不会写入/, '那句说明文字要撤掉')
assert.match(panel, /待确认记忆 · '\s*\+pending/, '标题还在')
assert.match(panel, /'aria-label':'关闭待确认记忆'/, '关闭按钮还在')
/* 面板这一层不能再有自己的操作栏。 */
assert.doesNotMatch(panel, /className:'dtb-exp-actions'[\s\S]{0,200}全部接受/,
  '「全部接受」不该再挂在面板顶部的操作栏里')

/* —— ③ 「全部接受」在「记忆建议」标题行右侧 —— */
const queueAt = source.indexOf("return h('div',{className:'dtb-exp-queue'}")
assert.ok(queueAt > 0, 'missing 记忆建议 block')
const queue = source.slice(queueAt, source.indexOf('\n      }\n', queueAt))

assert.match(queue, /h\('div',\{className:'dtb-exp-head'\},h\('h3',\{\},'记忆建议 · '\+rows\.length\)/,
  '标题行还是「记忆建议 · N」')
assert.match(queue, /'aria-label':'全部接受记忆建议'/, '按钮挂在标题行里')
assert.match(queue, /'全部接受 · ' \+ rows\.length/, '按钮文案跟这行列表的条数走')
assert.match(queue, /onClick:acceptAll/, '点了直接执行')
assert.doesNotMatch(queue, /'确认后才写入 KEY\.md'/, '那句提示要去掉')
assert.doesNotMatch(queue, /role:'alertdialog'/, '不能有确认弹层')

/* —— ④ 执行逻辑照旧：两类来源分开、部分失败不连累 ——
 * acceptAll 已提升到组件作用域（按钮在 renderMemorySuggestions 里，
 * 埋在面板内会拿不到），所以这里直接按它自己的起止切片。 */
const fnAt = source.indexOf('      function acceptAll() {')
assert.ok(fnAt > 0, 'missing acceptAll')
const fnEnd = source.indexOf('\n      }\n', fnAt)
const fn = source.slice(fnAt, fnEnd + '      }\n'.length)
assert.match(fn, /memoryFetch\('\/suggestions\/approve'/, '记忆建议走 approve')
assert.match(fn, /indices: queueRows\.map\(function \(row\) \{ return row\.index \+ 1 \}\)/, '1-based 批量序号')
assert.match(fn, /hubFetch\('\/experience\/proposals\/'/, '中枢提案逐条提交')
assert.match(fn, /Promise\.allSettled\(jobs\)/, '部分失败不连累其余')
assert.match(fn, /refreshExperience\(true\)/, '做完刷新')
assert.doesNotMatch(fn, /setAcceptAllAsk/, '不再有确认状态')

/* —— ④-b acceptAll 必须在组件作用域 ——
 * 按钮长在 renderMemorySuggestions 里，若把 acceptAll 埋进
 * renderExperiencePanel 内部，两者是同级函数、拿不到闭包，点击会
 * 直接抛 ReferenceError（2026-12-08 踩中）。 */
const accPos = source.indexOf('function acceptAll()')
const msPos = source.indexOf('function renderMemorySuggestions(scope)')
const panelPos = source.indexOf('function renderExperiencePanel()')
assert.ok(accPos > 0 && msPos > 0 && panelPos > 0, '三个函数都要在')
assert.ok(accPos < msPos, 'acceptAll 要在 renderMemorySuggestions 之前（同级，不能埋进面板）')
const accIndent = source.slice(0, accPos).split('\n').pop()
assert.match(accIndent, /^ {6}$/, 'acceptAll 的缩进必须是组件级的 6 格，不能更深')

/* —— ⑤ 已确认记忆仍在工作区详情 —— */
assert.match(source, /function renderExperienceKeyBlock\(\)/, 'KEY 区块仍是独立函数')
assert.match(source, /experienceScope === pickItem\.id && experienceKeyOpen \? renderExperienceKeyBlock\(\) : null/,
  '工作区详情里就地渲染已确认记忆')

console.log('PASS: 面板只剩标题+列表，全部接受移到记忆建议行右侧，无筛选/刷新/提示语')