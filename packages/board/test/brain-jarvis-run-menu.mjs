/* 贾维斯「运行中任务」右键菜单：终止任务 / 补充引导。
 * 动作复用「已执行任务」的 terminate / guide 流程，但入口是 HUD 右侧的运行项；
 * 左键行为不变（定位到对应会话）。 */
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

// —— 运行项：左键定位、右键开菜单 ——
const items = slice("key: 'jvr-' + run.sid", 'jShowTraceCard')
assert.match(items, /onContextMenu: function \(event\) \{ openJarvisRunMenu\(event, run\) \}/, 'each running row opens the menu on right click')
assert.match(items, /onClick: function \(\) \{ pickJarvisSession\(run\.sid\) \}/, 'left click still locates the session')
assert.match(items, /右键：终止任务 \/ 补充引导/, 'the row tooltip tells the user the menu exists')

// —— 菜单：只有两项，动作复用已执行任务的流程 ——
const menu = slice('function openJarvisRunMenu(event, run)', 'function terminateBrainTask(entry)')
assert.match(menu, /className: 'dtb-menu'/, 'it reuses the shared menu styling')
assert.match(menu, /'终止任务'/, 'the terminate action is labelled in Chinese')
assert.match(menu, /'补充引导'/, 'the guidance action is labelled in Chinese')
assert.equal((menu.match(/className: 'dtb-menu-item/g) || []).length, 2, 'the menu holds exactly two actions')
assert.match(menu, /terminateBrainTask\(\{ sessionId: menu\.sessionId, title: menu\.title, running: true \}\)/, 'terminate reuses the full stop+archive flow')
assert.match(menu, /setBrainDoneGuide\(\{ sessionId: menu\.sessionId, title: menu\.title, running: !!menu\.running, draft: '', busy: false, error: '' \}\)/, 'guidance picks steer or queue by run state')
assert.match(menu, /onContextMenu: function \(event\) \{ event\.preventDefault\(\); event\.stopPropagation\(\) \}/, 'right clicking the menu does not reopen another one')

// —— 状态、挂载、关闭 ——
assert.match(source, /var _jrm = useState\(null\)\n\s*var jarvisRunMenu = _jrm\[0\]/, 'the menu has its own state')
assert.match(source, /^\s+renderJarvisRunMenu\(\),$/m, 'the menu is mounted in the render tree')
assert.match(source, /if \(!jarvisRunMenu\) return[\s\S]{0,600}\}, \[jarvisRunMenu\]\)/, 'the menu closes on outside click or Escape')

console.log('PASS: 贾维斯运行中任务右键菜单——终止任务 / 补充引导')
