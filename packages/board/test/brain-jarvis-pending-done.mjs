/* 贾维斯「运行中任务」跑完后保留「已完成待查看」，点开看过才消失。 */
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

// —— 状态与关闭清理 ——
assert.match(source, /var jarvisPendingDoneRef = useRef\(\{\}\)/, '待查看任务有独立引用状态')
assert.match(source, /function clearJarvisPendingDone\(sid\) \{/, '点开后按会话清理')
assert.match(source, /return function \(\) \{ alive = false; clearInterval\(iv\); jarvisRunSidsRef\.current = \[\] \}/, '关闭贾维斯时清空运行集合，避免重开误标')

// —— 运行中 → 完成检测 ——
const detect = slice('var jNowRunSet = {}', 'var jNeedAttn =')
assert.match(detect, /jPrevRunSids\.forEach/, '只认上一帧还在跑的会话，关闭期间结束的老任务不误标')
assert.match(detect, /tag: '已完成待查看'/, '完成后标「已完成待查看」')
assert.match(detect, /done: true/, '标记 done 态供样式与菜单区分')
assert.match(detect, /var jRunRows = jLiveRuns\.concat\(jDoneRows\)/, '运行中项与待查看项合并展示')
assert.match(detect, /jNowRunSet\[row\.sid\]/, '一旦又重新运行就撤掉待查看态')

// —— 渲染与点开消失 ——
assert.match(source, /var jShowRunCard = !!\(\s*jRunRows\.length > 0\s*\)|var jShowRunCard = !!!?\(jRunRows\.length > 0\)/, '有待查看项时卡片仍显示')
const card = slice("h('span', {}, '运行中任务')", 'jShowTraceCard')
assert.match(card, /jRunRows\.slice\(0, 6\)/, '列表渲染运行中 + 待查看')
assert.match(card, /已完成待查看 · 点击查看后消失/, '提示点开后消失')
assert.match(card, /className: 'dtb-jarvis-run-item' \+ \(run\.done \? ' done' : ''\)/, '待查看项有独立样式')
const pick = slice('function pickJarvisSession(sid) {', 'ensureBrainWorkbench()')
assert.match(pick, /clearJarvisPendingDone\(sid\)/, '点开会话即清掉待查看标记')

// —— 右键菜单与样式 ——
const menu = slice('function openJarvisRunMenu(event, run)', 'function terminateBrainTask(entry)')
assert.match(menu, /running: !run\.done/, '待查看项不带运行中态')
assert.match(menu, /disabled: !menu\.running/, '已完成任务禁用终止')
assert.match(menu, /running: !!menu\.running/, '引导按状态选 steer / queue')
assert.match(source, /\.dtb-jarvis-backdrop \.dtb-jarvis-run-item\.done\{/, '待查看项有独立绿色样式')

console.log('PASS: 贾维斯运行中任务——跑完保留「已完成待查看」，查看后消失')
