/* 会话详情「选择」按钮 + 任务弹窗的工作区层级树。
 *
 * ① 对话详情标题右侧要有「选择」：只列**同一工作区**的其他对话，点一条就切过去；
 * ② 新建/定时任务要能选工作区，但**不能把全部子工作区平铺**——按脑图父子关系
 *    一层层展开，点箭头才出下一层；当前选中项的祖先链始终展开；
 * ③ 待执行任务面板要有「添加定时任务」入口，打开就是定时模式。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const css = source.slice(source.indexOf('var CSS = ['), source.indexOf("].join('\\n')"))

function block(from, to) {
  const at = source.indexOf(from)
  assert.ok(at >= 0, 'missing anchor ' + from)
  const end = to ? source.indexOf(to, at) : source.length
  assert.ok(end > at, 'missing end anchor ' + to)
  return source.slice(at, end)
}
function method(name, indent = '    ') {
  const at = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(at >= 0, 'missing ' + name)
  const end = source.indexOf('\n' + indent + '}\n', at)
  assert.ok(end > at, 'unterminated ' + name)
  return source.slice(at, end + indent.length + 2)
}

/* ── ① 工作区树 helper：纯函数，单独跑 ───────────────────────────── */
const context = { Array, Object, String, JSON }
vm.createContext(context)
vm.runInContext(method('brainWorkspaceTreeRows'), context)

const items = [
  { id: 'root', title: '根工作区' },
  { id: 'kid-a', title: '甲子区' },
  { id: 'kid-b', title: '乙子区' },
  { id: 'grand', title: '孙区' },
  { id: 'lonely', title: '独立区' }
]
const parentOf = { root: '', 'kid-a': 'root', 'kid-b': 'root', grand: 'kid-a', lonely: '' }

/* 默认只露第一层：子工作区不能一次全平铺出来。 */
let rows = context.brainWorkspaceTreeRows(items, parentOf, {}, '')
assert.equal(rows.map((r) => r.id).join(','), 'lonely,root', '只渲染顶层（按标题排序），子区默认收起')
assert.equal(rows.find((r) => r.id === 'root').hasChildren, true, '有子级的行要标记可展开')
assert.equal(rows.find((r) => r.id === 'root').count, 2, '标记该层有几个子工作区')
assert.equal(rows.find((r) => r.id === 'root').depth, 0, '顶层 depth=0')

/* 点开一个才出下一层。 */
rows = context.brainWorkspaceTreeRows(items, parentOf, { root: true }, '')
assert.equal(rows.map((r) => r.id).join(','), 'lonely,root,kid-a,kid-b', '展开 root 只多一层，孙区仍收起')
assert.equal(rows.find((r) => r.id === 'kid-a').depth, 1, '子级 depth=1（缩进一层）')
assert.equal(rows.find((r) => r.id === 'kid-b').expanded, false, '乙子区没被点开，仍是收起态')

/* 再点开 kid-a 才见孙区。 */
rows = context.brainWorkspaceTreeRows(items, parentOf, { root: true, 'kid-a': true }, '')
assert.equal(rows.map((r) => r.id).join(','), 'lonely,root,kid-a,grand,kid-b', '一层层展开，孙区最后出现')
assert.equal(rows.find((r) => r.id === 'grand').depth, 2, '孙级 depth=2')

/* revealId 的祖先链必须自动展开，否则选完再打开看不到自己。 */
rows = context.brainWorkspaceTreeRows(items, parentOf, {}, 'grand')
assert.equal(rows.map((r) => r.id).join(','), 'lonely,root,kid-a,grand,kid-b', '当前选中项所在的整条链自动展开（同层兄弟也一起露出）')

/* 父子互指的坏数据不能把节点吞掉。 */
const dirty = [
  { id: 'a', title: 'A' },
  { id: 'b', title: 'B' }
]
rows = context.brainWorkspaceTreeRows(dirty, { a: 'b', b: 'a' }, {}, '')
assert.equal(rows.map((r) => r.id).sort().join(','), 'a,b', '环里的工作区一个都不能漏')

/* ── ② 会话详情标题右侧的「选择」入口 ───────────────────────────── */
assert.match(source, /className: 'dtb-brain-side-titlebar'/, '标题行单独一层，右端放选择按钮')
assert.match(source, /className: 'dtb-brain-side-switch'[\s\S]{0,400}setBrainSessionSwitchOpen\(!brainSessionSwitchOpen\)/, '「选择」按钮切换清单')
assert.match(source, /var brainSessionSwitchOpen = _bspick\[0\]/, '清单开合是独立状态')

const switcher = block('var pickSiblings = []', 'side = h(')
assert.match(switcher, /brainConversationCatalog\(sessionList, workspaces, brainAcpRuns\)/, '候选来自同一份会话目录')
assert.match(switcher, /if \(swOwner !== pickSessionWs\) continue/, '只列同一工作区的对话')
assert.match(switcher, /swId === brainPickSession/, '不把当前对话列进去')
assert.match(switcher, /archivedSet\[swId\]/, '已归档会话不出现')
assert.ok(source.includes("className: 'dtb-brain-session-pick'"), '清单容器存在')
assert.match(source, /setBrainPickSession\(sib\.id\)/, '点一条就切到那个对话')
assert.match(source, /stopEvent\(event\);\s*\n\s*setBrainSessionSwitchOpen\(!brainSessionSwitchOpen\)|stopEvent\(event\); setBrainSessionSwitchOpen\(!brainSessionSwitchOpen\)/, '点选择按钮不触发画布拖动')
assert.match(source, /target\.closest\('\.dtb-brain-session-pick,\.dtb-brain-side-switch'\)/, '点别处（画布 / 别的会话）自动收起清单')

/* ── ③ 样式：清单、按钮、进度条 ──────────────────────────────────── */
for (const selector of [
  '.dtb-brain-side-titlebar{',
  '.dtb-brain-side-switch{',
  '.dtb-brain-session-pick{',
  '.dtb-brain-session-pick-row{',
  '.dtb-brain-task-ws-tree{',
  '.dtb-brain-task-ws-caret-btn{',
  '.dtb-brain-task-ws-pick{',
  '.dtb-brain-cards-add{',
  '.dtb-brain-side.dtb-brain-side-session::-webkit-scrollbar-thumb{'
]) {
  assert.ok(css.includes(selector), 'CSS 缺少 ' + selector)
}

/* ── ④ 待执行任务面板的「添加定时任务」 ──────────────────────────── */
const panel = block('var createScheduledTask', 'var brainToolsBar')
assert.match(panel, /'＋ 添加定时任务'/, '面板头上要有添加按钮')
assert.match(panel, /\{ schedule: true \}/, '打开就进入定时模式（先给一小时后）')
assert.match(panel, /dtb-brain-cards-head-actions/, '按钮和关闭键放在同一组里，标题不会被挤走')

/* ── ⑤ 弹窗里的工作区树：一层层、能展开、能选中 ──────────────────── */
const dialog = block('function renderBrainNewTask()', 'function saveBrainWorkspaceArchive(')
assert.match(dialog, /task\.wsOpen/, '树的开合由弹窗状态控制')
assert.match(dialog, /toggleTaskWorkspace\(row\.id, event\)/, '点箭头只展开/收起这一层，不选中')
assert.match(dialog, /chooseTaskWorkspace\(row\.id, row\.title\)/, '点名字才选中')
assert.match(dialog, /role: 'tree'/, '树有 tree 语义')
assert.match(dialog, /'aria-level': String\(row\.depth \+ 1\)/, '层级写进 aria-level')

console.log('PASS: 会话详情可切同工作区其他对话；任务弹窗工作区按层级展开；待执行面板可添加定时任务')



