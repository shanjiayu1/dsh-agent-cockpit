/* 待执行任务：右键菜单把「新建任务」提到第一位、新建任务对话框带时间选择（默认立刻执行）、
   左下工具条在待确认记忆右边常驻「待执行任务」入口，面板可删除 / 改时间。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function slice(from, to) {
  const at = source.indexOf(from)
  assert.ok(at >= 0, 'missing anchor ' + from)
  return source.slice(at, source.indexOf(to, at))
}

// —— 右键工作区菜单：新建任务排在第一个菜单项 ——
const menu = slice('function renderBrainWorkspaceMenu()', 'function answerBrainQuestion(')
const labelAt = menu.indexOf("className: 'dtb-menu-label'")
assert.ok(labelAt >= 0, 'the menu still shows the workspace name')
const firstItem = menu.indexOf("className: 'dtb-menu-item'", labelAt)
assert.ok(firstItem >= 0, 'the menu has items after the label')
const firstItemBlock = menu.slice(firstItem, menu.indexOf('},', menu.indexOf('},', firstItem) + 2) + 2)
assert.match(firstItemBlock, /openBrainNewTask\(menu\.workspaceId, menu\.title\)/, '新建任务 is the first menu item')
assert.match(firstItemBlock, /'新建任务'/, 'the first item is still labelled 新建任务')
const order = ['新建任务', '选择技能', '归档工作区', '新建子工作区', '信息来源']
let cursor = -1
for (const name of order) {
  const at = menu.indexOf("'" + name + "'")
  assert.ok(at > cursor, name + ' is out of the expected order')
  cursor = at
}
assert.equal(menu.split("'新建任务'").length - 1, 1, '新建任务 appears exactly once in the menu')

// —— 新建任务对话框：默认立刻执行，可选定时（或从「添加定时任务」直接进定时） ——
const open = slice('function openBrainNewTask(', 'function submitBrainNewTask(')
assert.match(open, /var scheduleAt = 0/, 'a new task defaults to run-now (scheduleAt = 0)')
assert.match(open, /var scheduled = !!\(options && options\.schedule\)/, '「添加定时任务」打开时直接进入定时模式')
assert.match(open, /scheduleAt: scheduleAt/, 'the chosen default is written onto the dialog state')

const submit = slice('function submitBrainNewTask(', 'function renderBrainNewTask(')
assert.match(submit, /var scheduleAt = Number\.isFinite\(task\.scheduleAt\)/, 'the dialog time is read on submit')
assert.match(submit, /scheduleAt: scheduleAt/, 'the schedule time is written onto the card')
assert.match(submit, /if \(scheduled\) \{/, 'scheduled cards take a different path than run-now')
assert.match(
  submit,
  /if \(scheduled\) \{[\s\S]*?return[\s\S]*?\}\s*var fresh = findCardById/,
  'a scheduled card is never launched immediately'
)
assert.match(submit, /已排定任务/, 'the user is told the task was only scheduled')

const dialog = slice('function renderBrainNewTask()', 'function saveBrainWorkspaceArchive(')
assert.match(dialog, /dtb-brain-task-when/, 'the dialog has a time row')
assert.match(dialog, /'立刻执行'/, 'the run-now option exists')
assert.match(dialog, /'定时'/, 'the scheduled option exists')
assert.match(dialog, /type: 'datetime-local'/, 'a real time picker is offered')
assert.match(dialog, /newTaskScheduleValue\(task\)/, 'the picker reflects the chosen time')
assert.match(dialog, /newTaskScheduleAt\(event\.target\.value\)/, 'the picker value is parsed back to ms')
assert.match(
  dialog,
  /task\.scheduleAt \? '创建并排定' : '创建并运行'/,
  'the submit label follows the chosen mode'
)
assert.match(dialog, /newTaskScheduleValue/, 'a helper formats ms for the picker')
assert.match(slice('function newTaskScheduleValue(', 'function renderBrainNewTask()'), /getFullYear\(\)/, 'the picker value is local time, not UTC')

/* 工作区选择：按脑图层级逐层展开，不把全部子工作区平铺出来。 */
assert.match(source, /brainWorkspaceTreeRows\(hubProbe\.items, hubProbe\.parentOf, brainNewTask\.wsExpanded, brainNewTask\.workspaceId\)/, 'the picker builds a hierarchical tree on the full network')
assert.match(dialog, /var taskWsRows = typeof brainNewTaskWsRows/, 'the dialog paints the rows computed by renderBrain')
assert.match(dialog, /dtb-brain-task-ws-tree/, 'the tree renders inside the dialog')
assert.match(dialog, /dtb-brain-task-ws-caret-btn/, 'each parent row has a caret to expand one level')
assert.match(dialog, /style: \{ paddingLeft: \(5 \+ row\.depth \* 16\) \+ 'px' \}/, 'rows are indented per depth')
assert.match(dialog, /workspaceId: id, workspaceTitle: title, wsOpen: false/, 'clicking a row selects the workspace and closes the tree')
assert.match(slice('function submitBrainNewTask(', 'function renderBrainNewTask('), /请先选择任务所属的工作区/, 'a new task cannot be created without a workspace')
assert.match(dialog, /创建后不可改/, 'editing keeps the original workspace read-only')

/* 入口已经挪到会话详情框下方那一排（工作台改版），工具栏里不再重复。 */
const tabsAt = source.indexOf("className: 'dtb-brain-tabs'")
assert.ok(tabsAt >= 0, 'the entry row still exists')
const tabs = source.slice(tabsAt, source.indexOf('var brainPermissionPanel', tabsAt))
assert.ok(tabs.indexOf('待执行 · ') >= 0, 'the scheduled-tasks entry lives in the entry row')
assert.ok(tabs.indexOf('待执行任务 · ') === -1, 'the row uses the short label 待执行, not 待执行任务')
const taskAt2 = tabs.indexOf("'待执行 · '")
const taskBlock = tabs.slice(Math.max(0, tabs.lastIndexOf("h('button'", taskAt2)), taskAt2 + 40)
assert.match(taskBlock, /setBrainCardsOpen\(!brainCardsOpen\)/, 'it toggles the panel')
assert.match(taskBlock, /'待执行 · ' \+ dormantCards\.length/, 'it shows the pending count')
assert.doesNotMatch(taskBlock, /\? h\('button'|\) : null/, 'the entry must not be hidden when nothing is scheduled')

/* 工具栏里不能再有同一份入口，否则功能重叠。 */
const barAt = source.indexOf("'aria-label': '画布视野'")
assert.ok(barAt >= 0, 'the toolbar group still exists')
const bar = source.slice(barAt, source.indexOf("return h('div', {", barAt))
assert.equal(bar.indexOf('待执行任务'), -1, 'the toolbar no longer duplicates the scheduled-tasks entry')
assert.equal(bar.indexOf('待确认记忆'), -1, '待确认记忆 also moved to the entry row')

// —— 面板：空态、删除、改时间，以及「添加定时任务」入口 ——
const panelAt = source.indexOf('var createScheduledTask')
assert.ok(panelAt >= 0, 'the panel has a create-scheduled-task entry')
const panel = source.slice(panelAt, source.indexOf('var brainToolsBar', panelAt))
assert.match(panel, /'待执行任务 · ' \+ dormantCards\.length/, 'the panel title matches the toolbar entry')
assert.match(panel, /'＋ 添加定时任务'/, 'the panel head has an add-scheduled-task button')
assert.match(panel, /openBrainNewTask\(seedWs, wsLabel\(seedWs\), '', \{ schedule: true \}\)/, 'the button opens the dialog already in 定时 mode')
assert.match(panel, /dormantCards\.length === 0/, 'an empty list still renders an explanation')
assert.match(panel, /暂无待执行任务/, 'the empty state is explained')
assert.match(panel, /cancelScheduledCard\(entry\)/, 'each row can be deleted')
assert.match(panel, /openBrainEditTask\(entry\)/, 'each row opens the edit dialog')
assert.match(panel, /launchCard\(entry, \[\]\)/, 'the manual run action survives')
/* 行内「改时间」已删除：编辑弹窗里就能改时间，两个入口重复。 */
assert.doesNotMatch(panel, /rescheduleCard\(/, '行内改时间已删除，时间改由编辑弹窗负责')
assert.doesNotMatch(panel, /type: 'datetime-local'/, '行内不再有时间选择器')
assert.doesNotMatch(panel, /'改时间'/, '不再有「改时间」按钮')

// —— 改时间改由编辑弹窗负责：它写的是卡片自己的 scheduleAt ——
const editSubmit = slice('function submitBrainNewTask(event) {', 'function renderBrainNewTask()')
assert.match(editSubmit, /scheduleAt: scheduleAt/, '编辑弹窗会写回 scheduleAt')
assert.match(editSubmit, /if \(scheduled && scheduleAt <= Date\.now\(\)\)/, '过去的计划时间会被拒绝')

// —— 卡片映射带上 scheduleAt，中枢投影才不会把计划时间吃掉 ——
const hubCard = slice('function hubCard(', 'function toLegacyBoard(')
assert.match(hubCard, /scheduleAt: Number\.isFinite\(card\.scheduleAt\) \? card\.scheduleAt : 0/, 'the card mapper keeps scheduleAt')
assert.match(source, /'launchedAt', 'launchError', 'scheduleAt',/, 'scheduleAt is synced to the hub with the other meta fields')
assert.match(slice('function hubCreateCard(', 'function hubRetryRevision('), /body\.scheduleAt = card\.scheduleAt/, 'a scheduled card is created with its time in one command')

console.log('PASS: 新建任务置顶、对话框可选定时（默认立刻执行）、待执行任务可编辑/运行/删除（行内改时间已并入编辑弹窗）')
