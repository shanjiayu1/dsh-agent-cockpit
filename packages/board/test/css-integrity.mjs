/* CSS 完整性护栏：括号必须配平、每条规则自身必须配平。
 *
 * 真机事故：某条 @container 规则多了一个 `}`，导致它之后注入的所有 CSS 规则
 * 全部失效 —— 表现就是「改了无数次代码，界面上完全没变化」。
 * node --check 只检查 JS 语法，查不出 CSS 字符串里的括号问题，必须单独守。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')

const start = src.indexOf('var CSS = [')
assert.ok(start > 0, '应能找到 CSS 数组定义')
const end = src.indexOf("].join('\\n')", start)
assert.ok(end > start, '应能找到 CSS 数组结尾')

let rules
try {
  rules = eval('[' + src.slice(start + 'var CSS = ['.length, end) + ']')
} catch (error) {
  assert.fail('CSS 数组无法求值（字符串被改坏了）：' + error.message)
}

assert.ok(Array.isArray(rules) && rules.length > 100, 'CSS 规则数量异常: ' + (rules || []).length)

/* —— ① 每条规则自身括号配平 —— */
const unbalanced = []
rules.forEach((r, i) => {
  let open = 0, close = 0
  for (const ch of r) {
    if (ch === '{') open++
    else if (ch === '}') close++
  }
  if (open !== close) unbalanced.push({ i: i + 1, open, close, text: r.slice(0, 120) })
})
assert.equal(unbalanced.length, 0,
  '有 ' + unbalanced.length + ' 条 CSS 规则括号不配平（会让其后规则全部失效）：\n' +
  unbalanced.map((b) => '  第 ' + b.i + ' 条 { ' + b.open + ' } ' + b.close + '：' + b.text).join('\n'))

/* —— ② 整体也配平 —— */
const merged = rules.join('\n')
let depth = 0
for (const ch of merged) {
  if (ch === '{') depth++
  else if (ch === '}') depth--
  assert.ok(depth >= 0, 'CSS 出现多余的右括号（会让后续规则整段失效）')
}
assert.equal(depth, 0, 'CSS 括号未闭合，depth=' + depth)

/* —— ③ 关键规则必须存在于合并结果中（且位于可生效位置） —— */
const must = [
  ['.dtb-brain .dtb-brain-side,.dtb-brain-side.dtb-brain-side-session{background:var(--dtb-glass-sheen)', '会话详情玻璃'],
  ['.dtb-brain .dtb-brain-replybox,.dtb-brain-replybox{background:var(--dtb-glass-sheen)', '回复详情玻璃'],
  ['--dtb-glass-tint:rgba(', '薄玻璃底色变量'],
  ['--dtb-glass-blur:', '玻璃模糊变量'],
  ['grid-template-areas:"detail reply" "split reply" "map reply"', '两列三行网格'],
  ['grid-area:map', '脑图在左栏内']
]
for (const [needle, label] of must) {
  assert.ok(merged.includes(needle), label + ' 规则缺失：' + needle)
}

console.log('PASS: CSS 括号配平（' + rules.length + ' 条），关键规则齐全 —— 不会再出现「改了没效果」')