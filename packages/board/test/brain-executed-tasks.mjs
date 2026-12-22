/* 已执行任务：左下工具条在待执行任务右边常驻入口；面板列所有跑过的任务
   （含正在执行的，跨天也要显示），同一会话只留一条；点一条把左窗「回复详情」
   切到那个会话，删除只隐藏那一次执行、不删会话，同一会话再跑就重新出现。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function slice(from, to) {
  const at = source.indexOf(from)
  assert.ok(at >= 0, 'missing anchor ' + from)
  return source.slice(at, source.indexOf(to, at))
}

// —— 工具条：待执行任务右边常驻「已执行任务」 ——
/* 入口已经从底部工具栏挪到会话详情框下方那一排（工作台改版）。
 * 这里改成在入口行里找，顺便确认工具栏里没有重复的一份。 */
const tabsAt = source.indexOf("className: 'dtb-brain-tabs'")
assert.ok(tabsAt >= 0, 'the pending/executed entry row still exists')
const tabs = source.slice(tabsAt, source.indexOf('var brainPermissionPanel', tabsAt))
const taskAt = tabs.indexOf('待执行 · ')
const doneAt = tabs.indexOf('已执行 · ')
assert.ok(taskAt >= 0, 'the pending entry stays')
assert.ok(doneAt > taskAt, '已执行 sits to the right of 待执行')
/* 按钮是多行的，按「已执行」后面的整段找，别只取单行。 */
const doneAt2 = tabs.indexOf("'已执行 · '")
assert.ok(doneAt2 >= 0, 'the entry row has a 已执行 button')
const doneBlock = tabs.slice(Math.max(0, tabs.lastIndexOf("h('button'", doneAt2)), doneAt2 + 260)
assert.match(doneBlock, /setBrainDoneOpen\(!brainDoneOpen\)/, 'it toggles the panel')
assert.match(doneBlock, /'已执行 · ' \+ executedToday\.length/, 'it shows how many ran')
assert.match(doneBlock, /运行中 ' \+ runningExecutedCount/, 'the tab title also reports how many of them are still running')
assert.doesNotMatch(doneBlock, /\? h\('button'|\) : null/, 'the entry must not be hidden when nothing ran')
/* 工具栏里不该再有同一份入口，否则功能重叠、用户不知道点哪个。 */
const barAt = source.indexOf("'aria-label': '画布视野'")
const bar = source.slice(barAt, source.indexOf("return h('div', {", barAt))
assert.equal(bar.indexOf('已执行任务'), -1, 'the toolbar no longer duplicates the executed-tasks entry')
assert.equal(bar.indexOf('待执行任务'), -1, 'the toolbar no longer duplicates the scheduled-tasks entry')

// —— 跑过的任务一直显示，不自己消失 ——
const helper = slice('function startOfToday(', 'function brainExecutedToday(')
assert.match(helper, /setHours\(0, 0, 0, 0\)/, '今天仍按本机零点切')
assert.match(helper, /if \(t >= startOfToday\(Date\.now\(\)\)\) return clock/, '跨天的记录补上日期，不和今天混淆')
const executed = slice('function brainExecutedToday(', 'function toTime(')
assert.match(executed, /var running = !!\(isRunning && isRunning\(sessionId\)\)/, 'the list asks whether the session is running')
assert.doesNotMatch(executed, /at < from/, 'a finished task is never dropped for being old')
assert.doesNotMatch(executed, /var from = startOfToday/, 'the list is no longer cut at midnight')
assert.match(executed, /running: running/, 'each entry remembers whether it is still running')
assert.match(executed, /best\[sessionId\]/, 'rows are keyed by session')
assert.match(executed, /if \(!prev \|\| at > prev\.at\)/, 'a session keeps only its newest entry')
assert.match(executed, /if \(!card \|\| !card\.sessionId\) continue/, 'only real task cards count, not every chat')
assert.doesNotMatch(executed, /summaries/, 'plain conversations are not mistaken for executed tasks')
assert.match(executed, /return b\.at - a\.at/, 'newest first')

// —— 删除只隐藏「那一次执行」，同一会话再跑就回来 ——
assert.doesNotMatch(executed, /if \(entry\.running\) return true/, 'running status alone cannot restore a deleted execution')
assert.match(executed, /var hiddenAt = hidden \? Number\(hidden\[entry\.sessionId\]\) : 0/, 'the hide record stores a timestamp')
assert.match(executed, /return !\(hiddenAt > 0 && entry\.at <= hiddenAt\)/, 'only a newer execution can reappear')
const hide = slice('function hideBrainDoneTask(', '/* 入口层')
assert.match(hide, /function hideBrainDoneTask\(sessionId, at\)/, 'hiding records when it happened')
assert.match(hide, /var stamp = Number\(at\) > 0 \? Number\(at\) : Date\.now\(\)/, 'the removal timestamp is the run time')
assert.match(hide, /if \(Number\(next\[sessionId\]\) === stamp\) return prev/, 'hiding the same run twice is a no-op')
assert.doesNotMatch(hide, />= stamp/, 'hiding an older run still records it')
assert.match(hide, /localStorage\.setItem\(BRAIN_DONE_HIDDEN_KEY/, 'the hide list persists')
assert.doesNotMatch(hide, /cancelScheduledCard|sessionsSvc|removeCard/, 'hiding never touches the session or the card')
assert.match(source, /var BRAIN_DONE_HIDDEN_KEY = 'dsh\.my-taskboard\.brain\.doneHidden\.v1'/, 'the hide list has its own storage key')
assert.match(slice('function readBrainDoneHidden(', 'function startOfToday('), /localStorage\.getItem\(BRAIN_DONE_HIDDEN_KEY\)/, 'the hide list is read back on load')

// —— 面板：标题、空态、运行中、点开看详情、删除 ——
const panelAt = source.indexOf('var brainDonePanel = brainDoneOpen')
assert.ok(panelAt >= 0, 'the executed panel is gated by its own flag')
const panel = source.slice(panelAt, source.indexOf('var brainCardsPanel = brainCardsOpen', panelAt))
assert.match(panel, /'已执行任务 · ' \+ executedToday\.length/, 'the panel title matches the toolbar entry')
assert.match(panel, /executedToday\.length === 0/, 'an empty list still renders an explanation')
assert.match(panel, /还没有已执行的任务/, 'the empty state is explained')
assert.match(panel, /setBrainPick\(rowWs\)/, 'a row selects the workspace')
assert.match(panel, /setBrainPickSession\(entry\.sessionId\)/, 'a row selects the session')
assert.match(panel, /setBrainReplyOpen\(true\)/, 'a row opens the left reply panel')
assert.match(panel, /entry\.running[\s\S]{0,160}?'运行中'[\s\S]{0,200}?'已中断 · ' \+ \(executedTimeText\(at\)[\s\S]{0,80}?'已结束 · ' \+ \(executedTimeText\(at\)/, 'finished rows have an explicit status (interrupted vs ended) instead of only a clock')
assert.match(panel, /dtb-brain-cards-interrupt-dot/, 'interrupted rows carry a visible marker')
assert.match(panel, /已中断 ' \+ interruptedExecutedCount/, 'the header counts interrupted runs separately')
assert.match(panel, /entry\.running \? h\('i', \{ className: 'dtb-brain-cards-running-dot'/, 'only running rows show a green dot')
assert.doesNotMatch(panel, /恢复已隐藏|setBrainDoneHidden\(\{\}\)/, 'there is no manual recovery entry')
assert.match(panel, /hideBrainDoneTask\(entry\.sessionId, at\)/, 'each row can be removed, recording its run time')
assert.match(panel, /disabled: !!entry\.running/, 'a running task cannot be removed')
assert.match(panel, /'删除'/, 'the remove action is labelled in Chinese')
assert.match(panel, /key: entry\.sessionId/, 'rows are keyed by session so a session never repeats')

// —— 调用点：把会话的运行状态喂进去 ——
assert.match(source, /brainExecutedToday\(board, brainDoneHidden, Date\.now\(\), function \(sessionId\) \{/, 'the caller passes a running check')
assert.match(source, /return !!\(summary && summary\.running\)/, 'running is read from the session catalog')

// —— 面板挂进画布根节点 ——
assert.match(source, /brainCardsPanel,\n\s+brainDonePanel,/, 'the executed panel is rendered next to the pending one')

console.log('PASS: 「已执行任务」显示所有跑过的任务（含正在执行的、跨天），删除只藏那一次、再跑就回来')
