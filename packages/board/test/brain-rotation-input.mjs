/* 脑图的布局角度可以点击后自己输入。
 *
 * 以前那颗「45°」按钮点一下只会回正（因为最初只做了「点一下恢复默认」）。
 * 现在点它就地变成输入框：回车应用、Esc 取消、点别处也算确认、
 * 留空回车回正（保留原来的用法）。
 *
 * 这里守住两件事：
 *   1. 解析规则（parseBrainRotationInput）——纯函数，逐条跑
 *   2. 接线——按钮点击进入编辑、输入框的 Enter / Esc / blur 都接上了，
 *      而且不再有「点一下就重置」的旧行为
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '    ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, 'missing method ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced method ' + name)
}

/* —— ① 解析规则 —— */
const c = { Number, isFinite, String, Math, Object, JSON }
vm.createContext(c)
vm.runInContext(method('normalizeBrainRotation'), c)
vm.runInContext(method('parseBrainRotationInput'), c)

const cases = [
  ['45', 45, '普通整数'],
  ['0', 0, '零'],
  ['359', 359, '上界'],
  ['360', 0, '整圈归一化到 0'],
  ['-45', 315, '负角度折回正区间'],
  ['450', 90, '超过一圈'],
  ['12.5', 12.5, '小数'],
  ['45°', 45, '带度数符号'],
  ['45 度', 45, '带中文「度」'],
  ['  120  ', 120, '两侧空格'],
  ['', 0, '留空 = 回正'],
  ['   ', 0, '只有空格也回正'],
  ['0°', 0, '零度带符号']
]
for (const [input, expected, why] of cases) {
  const got = c.parseBrainRotationInput(input)
  assert.equal(got.ok, true, '「' + input + '」应当解析成功（' + why + '）')
  assert.equal(got.value, expected, '「' + input + '」应解析为 ' + expected + '（' + why + '）')
}

for (const bad of ['abc', '45abc', '--', '四十五', '°']) {
  const got = c.parseBrainRotationInput(bad)
  assert.equal(got.ok, false, '「' + bad + '」不是数字，应当判为无效而不是当成 0')
}

/* —— ② 按钮点击进入编辑，不再直接重置 —— */
assert.ok(!/title: '布局角度，点击恢复默认朝向'/.test(source),
  '旧的「点一下恢复默认朝向」按钮必须已被替换')
assert.ok(/onClick: function \(\) \{ rotationSettled\.current = false; setBrainRotationEdit\(String\(brainRotation\)\) \}/.test(source),
  '点角度按钮应当带着当前角度进入编辑态')

/* —— ③ 输入框的三种结束方式 —— */
const inputBlock = source.slice(source.indexOf("className: 'dtb-brain-rotinput'"))
assert.ok(inputBlock.length > 0, '应当渲染角度输入框')
const inputSlice = inputBlock.slice(0, inputBlock.indexOf('onBlur:') + 400)

assert.ok(/event\.key === 'Enter'/.test(inputSlice), '回车要应用')
assert.ok(/commitBrainRotation\(brainRotationEdit\)/.test(inputSlice), '回车应当提交输入内容')
assert.ok(/event\.key === 'Escape'/.test(inputSlice), 'Esc 要能取消')
assert.ok(/onBlur: function \(\) \{/.test(inputSlice), '点别处（失焦）也算确认')
assert.ok(/rotationSettled\.current/.test(inputSlice),
  '回车 / Esc 之后的那次 blur 不能重复提交（要有一道已处理标记）')
assert.ok(/autoFocus: true/.test(inputSlice), '进入编辑要自动聚焦，否则还要多点一下')
assert.ok(/onFocus: function \(event\) \{ event\.target\.select\(\) \}/.test(inputSlice),
  '聚焦时全选，直接打字就能覆盖旧角度')

/* —— ④ 提交后要落盘并提示 —— */
assert.ok(/function setBrainRotationValue\(value\)/.test(source), '应有一个统一的设值函数')
assert.ok(/localStorage\.setItem\(BRAIN_ROTATION_KEY/.test(source), '自定义角度必须持久化，刷新后保持')
assert.ok(/setNotice\('布局角度已设为 ' \+ next \+ '°/.test(source), '设完要有提示')
assert.ok(/角度要填数字/.test(source), '填了非数字要给可读的提示')

/* —— ⑤ 样式在位 —— */
assert.ok(/\.dtb-brain-rotinput\{[^}]*width:58px/.test(source), '输入框样式要有固定宽度，避免工具栏跳动')
assert.ok(/\.dtb-brain-rotinput\{[^}]*text-align:center/.test(source), '数字居中，和旁边的角度按钮对齐')

/* —— ⑥ 别把既有的 15° 步进按钮搞坏 —— */
assert.ok(/rotateBrainLayout\(-15\)/.test(source) && /rotateBrainLayout\(15\)/.test(source),
  '左右两颗 ±15° 按钮必须保留')

console.log('PASS: 布局角度可点击输入 —— 解析规则、Enter/Esc/失焦接线、持久化与样式都在')