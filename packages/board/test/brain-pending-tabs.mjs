/* 验收：底部入口行的文案与「点任务只切会话、不跳项目页」。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const tabsAt = source.indexOf("'aria-label': '待处理'")
assert.ok(tabsAt > 0, 'tab bar exists')
const tabs = source.slice(tabsAt, source.indexOf('var brainPermissionPanel', tabsAt))

/* 已执行标题带「运行中」。 */
assert.match(tabs, /'已执行 · ' \+ executedToday\.length \+ \(runningExecutedCount \? ' · 运行中 ' \+ runningExecutedCount : ''\)/,
  'the executed tab shows the running count too')

/* 待授权与待确认合并成一个「待处理」入口，不再各占一行。 */
assert.equal(tabs.split("'待授权 · '").length - 1, 0, 'no standalone 待授权 tab')
assert.equal(tabs.split("'待确认 · '").length - 1, 0, 'no standalone 待确认 tab')
assert.match(tabs, /'待处理 · ' \+ pendingTotalCount/, 'the merged 待处理 tab shows the total')
assert.match(tabs, /授权 ' \+ permissionCount/, 'the merged tab breaks the total down by 授权')
assert.match(tabs, /确认 ' \+ questionCount/, 'the merged tab breaks the total down by 确认')
/* ACP（NTR）那批也并进同一个入口（2026-12-10）。 */
assert.match(tabs, /' · ACP ' \+ acpPendingCount/, 'the merged tab also reports ACP asks')

/* 点列表里的一条只切会话，绝不跳项目页。 */
const panel = source.slice(source.indexOf('var brainPermissionPanel'), source.indexOf('var brainToolsBar'))
assert.equal(panel.indexOf('openSession('), -1, 'clicking a task must not open the project page')
assert.match(panel, /setBrainPick\(owner\)[\s\S]{0,120}setBrainPickSession\(sid\)/, 'it selects the workspace and session like the executed panel')
assert.match(panel, /setBrainReplyOpen\(true\)/, 'it opens the reply pane so the detail is visible')

/* 大屏脑图里两栏是隐藏的：点任务必须先退回工作台，否则看不到任何东西。 */
assert.match(panel, /ensureBrainWorkbench\(\)/, 'clicking a task leaves the full-screen map so the panes are visible')
assert.equal(panel.split('ensureBrainWorkbench()').length - 1, 3, 'permission, question and ACP rows all call it')

const donePanel = source.slice(source.indexOf('var brainDonePanel'), source.indexOf('var brainCardsPanel'))
assert.match(donePanel, /ensureBrainWorkbench\(\)/, 'the executed panel also returns to the workbench first')

assert.match(source, /function ensureBrainWorkbench\(\)[\s\S]{0,220}setBrainFullView\(false\)/, 'the helper leaves the full-screen mode')
assert.match(source, /function ensureBrainWorkbench\(\)[\s\S]{0,320}localStorage\.removeItem\(BRAIN_FULL_BRAIN_KEY\)/, 'it also clears the stored preference so a reload stays on the workbench')

console.log('PASS: 已执行标题带运行中；待授权/待确认合并为待处理；点任务只切会话不跳项目页')