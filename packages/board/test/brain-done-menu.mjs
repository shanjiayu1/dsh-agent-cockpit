/* 「已执行任务」每行的右键菜单：终止任务 / 补充引导。
   终止 = 先 Session.cancel 掐当前这一轮，再把中枢任务收尾（只做一半会让卡片
   挂在「进行中」）；只有正在执行的行才给终止。补充引导 = 直接往会话补一条
   要求，正在跑用 steer 插进这一轮、已结束用 queue 排在后面，都不新起任务。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function slice(from, to) {
  const at = source.indexOf(from)
  assert.ok(at >= 0, 'missing anchor ' + from)
  const end = source.indexOf(to, at)
  assert.ok(end > at, 'missing end anchor ' + to)
  return source.slice(at, end)
}

// —— 行上挂右键，菜单在页面层渲染（不能被 .dtb-brain 的指针捕获吃掉） ——
const panel = slice('var brainDonePanel = brainDoneOpen', 'var brainCardsPanel = brainCardsOpen')
assert.match(panel, /onContextMenu: function \(event\) \{ openBrainDoneMenu\(event, entry\) \}/, 'each executed row opens the menu on right click')
assert.match(panel, /key: entry\.sessionId/, 'the row stays keyed by session')
assert.match(panel, /右键可终止任务或补充引导/, 'the row tooltip tells the user the menu exists')

const brain = slice('function renderBrain() {', 'function renderSources()')
assert.match(brain, /^\s+renderBrainDoneMenu\(\),$/m, 'the menu is mounted in the brain tree')
assert.match(brain, /^\s+renderBrainDoneGuide\(\),$/m, 'the guidance dialog is mounted there too')
assert.match(brain, /^\s+renderBrainSessionMenu\(\),$/m, 'the existing session menu still mounts')

// —— 菜单只有四项：终止任务、归档任务、补充引导、定时追问 ——
const menu = slice('function renderBrainDoneMenu()', 'function renderBrainDoneGuide()')
assert.match(menu, /'终止任务'/, 'the terminate action is labelled in Chinese')
assert.match(menu, /'归档任务'/, 'the archive action is labelled in Chinese')
assert.match(menu, /'补充引导'/, 'the guidance action is labelled in Chinese')
assert.match(menu, /'定时追问'/, 'the scheduled follow-up action is labelled in Chinese')
assert.match(menu, /openBrainFollowUpTask\(sid, t, \{ schedule: true \}\)/, 'scheduled follow-up opens the follow-up modal with default schedule')
assert.equal((menu.match(/className: 'dtb-menu-item/g) || []).length, 4, 'the menu holds exactly four actions')
assert.doesNotMatch(menu, /'查看回复详情'|'从列表移除'|'取消'/, 'no extra entries creep back in')
assert.match(menu, /disabled: !menu\.running/, 'a finished task cannot be terminated')
assert.match(menu, /if \(!menu\.running\) return/, 'clicking the disabled terminate entry does nothing')
assert.match(menu, /setBrainDoneMenu\(null\)\s*\n\s*terminateBrainTask\(menu\)/, 'terminate runs against the clicked row')
assert.match(menu, /setBrainDoneGuide\(\{ sessionId: menu\.sessionId, title: menu\.title, running: menu\.running/, 'the dialog inherits the run state so it can pick steer vs queue')
assert.match(menu, /className: 'dtb-menu'/, 'it reuses the shared menu styling')
assert.match(menu, /onContextMenu: function \(event\) \{ event\.preventDefault\(\); event\.stopPropagation\(\) \}/, 'right clicking the menu does not reopen another one')

// —— 终止：先停会话，再收中枢；只做一半会留下永久「进行中」 ——
const terminate = slice('function terminateBrainTask(entry)', 'function sendBrainDoneGuide()')
assert.match(terminate, /if \(entry\.running !== true\) \{ setNotice\('这条任务已经结束了，不需要终止'\); return \}/, 'a finished task is refused instead of silently doing nothing')
assert.match(terminate, /sessionsSvc\.using\(sessionId, \{ source: 'dsh-my-taskboard-brain' \}/, 'terminate goes through the session service')
assert.match(terminate, /session\.cancel\(\)/, 'the live turn is cancelled, not just the hub record')
assert.ok(terminate.indexOf('session.cancel()') < terminate.indexOf('/cancel'), 'the session is stopped before the hub task is closed')
assert.match(terminate, /reason: 'terminated-from-brain'/, 'the hub cancel records why')
assert.match(terminate, /TASK_CLOSED/, 'an already-closed hub task counts as success')
assert.match(terminate, /TASK_NOT_FOUND/, 'a vanished hub task counts as success too')
assert.match(terminate, /return hubLoad\(true\)/, 'the board refreshes after terminating')
assert.doesNotMatch(terminate, /cancelScheduledCard|removeCard|hideBrainDoneTask/, 'terminating never deletes the row or the card')

// —— 补充引导：正在跑用 steer，已结束用 queue，都不新起任务 ——
const guide = slice('function sendBrainDoneGuide()', '/* 没有任务卡的会话')
assert.match(guide, /var mode = guide\.running \? 'steer' : 'queue'/, 'a running task is steered, a finished one is queued')
assert.match(guide, /session\.prompt\(content, mode\)/, 'the guidance is sent into the same session')
assert.match(guide, /buildPromptContent\(sessionId, text, \[\]\)/, 'it reuses the shared prompt builder')
assert.doesNotMatch(guide, /hubAcquireExecution|hubBindExecution|launchCard/, 'guidance never acquires a new execution')
assert.match(guide, /setNotice\(\(mode === 'steer' \? '已插入引导：' : '已补充引导：'\)/, 'the notice says which way it went')

// —— 弹层：Esc / 遮罩可关，Ctrl+Enter 发送 ——
const dialog = slice('function renderBrainDoneGuide()', '/* 没有任务卡的会话')
assert.match(dialog, /'aria-label': '补充引导'/, 'the dialog is labelled for screen readers')
assert.match(dialog, /if \(event\.key === 'Escape'\)/, 'Escape closes the dialog')
assert.match(dialog, /event\.key === 'Enter' && \(event\.ctrlKey \|\| event\.metaKey\)/, 'Ctrl+Enter sends')
assert.match(dialog, /不会新起任务/, 'the dialog states it will not create a new task')
assert.match(dialog, /disabled: guide\.busy \|\| !String\(guide\.draft \|\| ''\)\.trim\(\)/, 'an empty guidance cannot be sent')

// —— 菜单关掉：点别处 / Esc ——
assert.match(source, /if \(!brainDoneMenu\) return[\s\S]{0,600}\}, \[brainDoneMenu\]\)/, 'the menu closes on outside click or Escape')

// —— 新状态必须存在，否则菜单渲染会 ReferenceError ——
assert.match(source, /var _bdm = useState\(null\)\n\s*var brainDoneMenu = _bdm\[0\]/, 'the menu has its own state')
assert.match(source, /var brainDoneGuide = _bdg\[0\]/, 'the guidance dialog has its own state')

console.log('PASS: 「已执行任务」右键菜单——终止任务（停会话+收中枢）与补充引导（steer/queue）')
