/* 子网筛选器切到某个子脑图 /「其他工作区」时，若「中枢收起」还开着就自动展开中枢，
 * 否则切过去只剩一颗中枢球，看起来像筛选没生效。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '      ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, 'missing method ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}

const fn = method('focusBrainRoot')
/* 1) 切换聚焦的那个函数里，确实会在改 focus 状态之前把中枢收起关掉并写回 localStorage（false=移除键） */
assert.match(fn, /if \(brainCoreCollapsed\) \{\s*setBrainCoreCollapsed\(false\)\s*saveBrainCoreCollapsed\(false\)/)
assert.ok(fn.indexOf('brainCoreCollapsed') >= 0, '要判断中枢收起状态')
assert.ok(fn.indexOf('brainCoreCollapsed') < fn.indexOf('if (next.mode === brainFocusMode.mode'),
  '自动展开必须放在「聚焦没变化就 return」之前，否则再次点同一项不会展开')
/* 2) 子网筛选器 / 双击 / 总网 都走 focusBrainRoot → 都覆盖到 */
assert.match(fn, /var next = id \? \{ mode: 'root', root: String\(id\) \} : \{ mode: 'hub', root: '' \}/)
assert.match(fn, /setBrainFocusMode\(next\)\s*\n\s*saveBrainFocusMode\(next\.mode, next\.root\)/)
/* 3) save(false) 会移除 localStorage 键（= 展开可持久） */
assert.match(source, /function saveBrainCoreCollapsed\(value\) \{\s*try \{\s*if \(value\) localStorage\.setItem\(BRAIN_CORE_COLLAPSED_KEY, '1'\)\s*else localStorage\.removeItem\(BRAIN_CORE_COLLAPSED_KEY\)/)
/* 4) 2D 脑图筛选器各入口经 handleFocusPick → selectFocusTarget 调 focusBrainRoot */
assert.match(source, /function selectFocusTarget\(id\) \{\s*\n\s*closeBrainFocusMenu\(\)\s*\n\s*focusBrainRoot\(id\)/, '统一选择入口先收起面板再调 focusBrainRoot')
assert.match(source, /function handleFocusPick\(id\) \{\s*\n\s*if \(jarvisOpen\) selectJarvisFocusTarget\(id\)\s*\n\s*else selectFocusTarget\(id\)/, '2D 视图走 selectFocusTarget → focusBrainRoot')
assert.match(source, /handleFocusPick\(row\.id\)/, '树形/搜索筛选项点击走统一分发')
assert.match(source, /handleFocusPick\(''\)/, '总网/一键重置入口同走统一分发')

console.log('PASS: 切子脑图 /「其他工作区」时若中枢收起则自动展开')
