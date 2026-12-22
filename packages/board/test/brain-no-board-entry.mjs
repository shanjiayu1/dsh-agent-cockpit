/* 看板视图已经下线，工作区详情里不该再留「在看板中打开」。
 *
 * 这个按钮是死按钮：toggleView 恒把视图落回 brain，整个渲染树里只剩
 * renderBrain()，点它什么也不会发生。留着的代价是用户点了以为卡住。
 * 这里同时守住三件事：按钮没了、没有别的入口还能切到不存在的看板、
 * 以及双击工作区仍然能用（只是不再切视图）。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function slice(from, to) {
  const a = source.indexOf(from)
  assert.ok(a >= 0, 'missing anchor ' + from)
  const b = source.indexOf(to, a)
  assert.ok(b > a, 'missing end anchor ' + to)
  return source.slice(a, b)
}

// —— 按钮已经删掉 ——
assert.doesNotMatch(source, /在看板中打开/, 'the 在看板中打开 button is gone')
assert.doesNotMatch(source, /toggleView\('board'\)/, 'nothing switches to the removed board view anymore')

// —— 详情面板本身没被删坏：末尾还是「已绑信息来源」那一段 ——
const detail = slice("var entry = skillEntryForWorkspace(pickItem.id)", 'var hoverSession = brainHoverSession')
assert.match(detail, /'已绑信息来源'/, 'the sources block is still there')
assert.match(detail, /'绑定技能'/, 'the skill binding block is still there')
/* 0.94.0：详情只留八块，「解析来源 / 生效技能」随任务数、对话显隐一起撤掉。 */
assert.doesNotMatch(detail, /'生效技能'/, 'the inherited-skills row is gone with the other rows')
assert.doesNotMatch(detail, /'解析来源'/, 'the resolve-source row is gone with the other rows')
assert.doesNotMatch(detail, /pickWorkspace\(/, 'the detail panel no longer reaches for the board selection')

// —— toggleView 只剩一个去处，且不会再存成看板 ——
const toggle = slice('function toggleView(next)', 'function createWorkspaceFromDisk(')
assert.match(toggle, /setView\('brain'\)/, 'toggleView always lands on the brain')
assert.doesNotMatch(toggle, /'board'/, 'toggleView can no longer store a board view')
assert.match(toggle, /localStorage\.setItem\(VIEW_KEY, 'brain'\)/, 'the stored view is always brain, so a reload cannot land on the board')
assert.match(toggle, /loadSkills\(\)/, 'the brain still needs the skill data')

// —— 双击工作区：仍能选中，但不再切视图（现在是选中 + 收起/展开子树） ——
const node = slice('/* 双击 = 选中 + 收起 / 展开它后面的所有线路', 'onPointerEnter: function () { setBrainHover(node.id) }')
// 只看函数体：注释里会提到 toggleView，不能算数。
const nodeBody = node.slice(node.indexOf('onDoubleClick: function (event) {'))
assert.match(nodeBody, /pickWorkspace\(node\.id\)/, 'double-clicking a workspace still selects it')
assert.doesNotMatch(nodeBody, /toggleView/, 'double-click no longer tries to open the board')

// —— 页面只渲染大脑，不存在第二个视图 ——
const page = slice('function renderBrain() {', 'function renderSources() {')
assert.ok(page.length > 0, 'renderBrain is still present')
/* 外壳根节点：皮肤系统给它加了主题类（dtb-theme-*），锚点要跟着走。 */
const shell = slice("className: 'dtb-panel dtb-brain-page", 'renderBrainArchives()')
assert.match(shell, /renderBrain\(\)/, 'the page shell renders the brain')
assert.doesNotMatch(shell, /renderBoard|dtb-board/, 'there is no board view left to render')

console.log('PASS: 看板视图下线后，「在看板中打开」与切看板入口都已移除，双击仍可选中工作区')
