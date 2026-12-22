/* 验收：回复详情把表格渲染成表格、代码块带语言标签、复制按钮与语法高亮。 */
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
function method(name, indent = '    ') {
  const a = source.indexOf(indent + 'function ' + name + '(')
  const b = source.indexOf('\n' + indent + '}\n', a)
  return source.slice(a, b + indent.length + 3)
}
const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false) })
const c = { h, Promise }
vm.createContext(c)
for (const name of ['replyFileTarget', 'mdImageMime', 'mdImageFilePath', 'mdImageTarget', 'MdImage', 'mdInline', 'mdIsBlockStart', 'mdTableCells', 'mdIsTableDivider', 'mdIsTableStart', 'mdHighlightState', 'mdHighlightFamily', 'mdHighlightComment', 'mdHighlightRules', 'mdHighlight', 'mdCodeBlock', 'renderMarkdown']) {
  vm.runInContext(method(name), c)
}

const md = [
  '## 验证（无头浏览器实测）',
  '',
  '| 元素 | 位置 |',
  '| --- | --- |',
  '| 脑图格子 | (16, 24) 435×606 |',
  '| 设置框 | (369, 34) → 距右 10、距上 10 |',
  '',
  '```css',
  '.dtb-brain.has-detail .dtb-brain-tools{ left:10px!important }',
  '```',
  '',
  '- 列表项一',
  '- 列表项二'
].join('\n')

const tree = c.renderMarkdown(md, {})
function find(nodes, pred) {
  const out = []
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    if (pred(n)) out.push(n)
    ;(n.children || []).forEach(walk)
  }
  walk(nodes)
  return out
}
const tables = find(tree, (n) => n.tag === 'table')
const rows = find(tree, (n) => n.tag === 'tr')
const cells = find(tree, (n) => n.tag === 'td')
const lang = find(tree, (n) => n.props && n.props.className === 'dtb-md-codelang')
const copy = find(tree, (n) => n.props && n.props.className === 'dtb-md-copy')
const heads = find(tree, (n) => n.props && /dtb-md-h2/.test(String(n.props.className || '')))

/* —— 代码高亮：关键字 / 字符串 / 注释 / 数字都要有对应的 token —— */
const jsTokens = c.mdHighlight("const a = 1 // note\nfunction run(){ return 'ok' }", 'js')
const jsText = (tokens) => tokens.map((t) => (typeof t === 'string' ? t : t.children[0])).join('')
const jsClasses = (tokens) => tokens.filter((t) => typeof t === 'object').map((t) => t.props.className)
if (jsText(jsTokens) !== "const a = 1 // note\nfunction run(){ return 'ok' }") throw new Error('高亮不能丢字符')
for (const cls of ['dtb-tok-kw', 'dtb-tok-num', 'dtb-tok-com', 'dtb-tok-str']) {
  if (!jsClasses(jsTokens).includes(cls)) throw new Error('缺少高亮 token：' + cls)
}
const cssTokens = c.mdHighlight('.a{ color: #fff; width: 10px }', 'css')
const cssClasses = cssTokens.filter((t) => typeof t === 'object').map((t) => t.props.className)
if (!cssClasses.includes('dtb-tok-prop')) throw new Error('CSS 属性未着色')
if (!cssClasses.includes('dtb-tok-num')) throw new Error('CSS 数值未着色')
const jsonTokens = c.mdHighlight('{"name": "a", "n": 1, "ok": true}', 'json')
const jsonClasses = jsonTokens.filter((t) => typeof t === 'object').map((t) => t.props.className)
if (!jsonClasses.includes('dtb-tok-prop')) throw new Error('JSON 键未着色')
const plain = c.mdHighlight('just words', 'text')
if (plain.some((t) => typeof t === 'object')) throw new Error('未知语言不该乱着色')

if (tables.length !== 1) throw new Error('表格没渲染成 table，实际 ' + tables.length)
if (rows.length !== 3) throw new Error('表格行数不对：' + rows.length)
if (cells.length !== 4) throw new Error('表格单元格数不对：' + cells.length)
if (lang.length !== 1 || lang[0].children[0] !== 'css') throw new Error('代码块语言标签缺失')
if (copy.length !== 1) throw new Error('代码块复制按钮缺失')
if (!heads.length) throw new Error('标题仍应渲染')
console.log('PASS: 表格（1 张 / 3 行 / 4 格）、代码块（语言 css + 复制按钮 + 高亮）、标题全部就位')