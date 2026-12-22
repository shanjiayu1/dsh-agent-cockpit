/* 脑图页必须把主栏让给会话（真机事故：Ctrl+Alt+B 在脑图页按了没反应）。
 *
 * 根因链：
 *  1. 桌面端宿主把所有已登记快捷键在 Electron 主进程的 before-input-event 里
 *     preventDefault，页面根本收不到 keydown，插件在 window 捕获阶段挂监听没用；
 *  2. 真正执行的是 Host 的 sidebar.right.toggle，它靠 commandTarget 找右侧栏
 *     挂着的会话；
 *  3. 而宿主 ui-sidebar-right 的 show() 在 activePanelId !== null（插件 main
 *     面板占着主栏）时把 mounted 置成 undefined → 命令 blocked → 静默无反应。
 *
 * 修法：脑图面板一被激活就退回「会话 + 看板浮层」，右侧栏始终有会话可切。
 * 本测试守这些不变量，防止以后又把看板塞回 main 面板。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const at = source.indexOf('function TaskBoardSurface(props)')
assert.ok(at > 0, 'missing TaskBoardSurface')
const end = source.indexOf('\n    return {\n      inject:', at)
assert.ok(end > at, 'cannot bound TaskBoardSurface')
const surface = source.slice(at, end)
const helpers = source.slice(source.indexOf('function brainPanelSession()'), at)

// —— 1. 面板被激活 → 立刻退回会话视图，不再停留在面板模式 ——
assert.match(surface, /React\.useEffect\(function \(\) \{\s*\n\s*if \(info\.activePanelId !== PANEL_ID\) return/, '面板激活时要有一个专门的清零 effect')
assert.match(surface, /var plan = brainPanelSession\(\)[\s\S]*?leaveBrainPanel\(plan\.id, plan\.live\)/, '激活后要退回会话并挂好看板')
assert.match(helpers, /function leaveBrainPanel\(id, live\)[\s\S]*?boardNativeSession = sessionId[\s\S]*?closeBrainPanel\(\)/, '退回时先挂好看板再把主栏还给会话')
assert.match(helpers, /layoutSvc\.selectPanel\(null\)/, '把主栏还给会话必须走宿主 layout.selectPanel(null)')
assert.match(helpers, /workspaceNav\.openSession\(sessionId\)/, '会话不在主视图上时要显式打开它，宿主才会重新挂右侧栏')

// —— 2. 只有切到「别的」面板才清 boardNativeSession，自己的面板不清 ——
assert.match(surface, /if \(info\.activePanelId !== null && info\.activePanelId !== PANEL_ID\) boardNativeSession = ''/, '自己的面板正在退出，不能先把看板挂着的会话清掉')

// —— 3. 一个会话都没有时先让宿主开一个，接上后再挂 ——
assert.match(surface, /brainAttachAt = Date\.now\(\)[\s\S]*?workspaceNav\.startSession\(\)/, '没有会话时要先开一个，右侧栏才有东西可挂')
assert.match(surface, /if \(!brainAttachAt \|\| !selected\) return[\s\S]*?leaveBrainPanel\(String\(selected\), true\)/, '新会话接上后要把看板挂过去')
assert.match(surface, /Date\.now\(\) - brainAttachAt > 8000/, '等待接会话的标记要会过期，用户中途切走时不能挂错')

// —— 4. 兜底：宿主没把主栏切回来时也别让右侧栏一直空着 ——
assert.match(helpers, /\}, 150\)/, '要有一次短延迟兜底，防止会话切不动时右侧栏一直无会话')
assert.match(helpers, /brainExitUntil = Date\.now\(\) \+ 800/, '交接期要给看板一个明确的保护窗口')
assert.match(surface, /brainExitUntil > Date\.now\(\)/, '交接期里不能按 160ms 宽限把看板卸掉（卸了会丢视图状态）')

// —— 5. 目标会话按「当前 → 上一次显示 → 看板记住 → 列表最近」挑 ——
assert.match(helpers, /if \(live\) return \{ id: live, live: true \}/, '优先用宿主当前主视图的会话（只切视图、不重复导航）')
assert.match(helpers, /if \(lastMainSessionId\) return/, '面板占着主栏时 uiSession 可能为空，得留着上一次显示过的会话')
assert.match(helpers, /if \(boardNativeSession\) return/, '再看板记住的浏览会话')
assert.match(helpers, /if \(summary && !summary\.blank\) return/, '最后才从会话列表里挑最近一条')

// —— 6. apply() 必须拿到宿主 layout（selectPanel 住在那儿）——
assert.match(source, /layoutSvc = \(typeof ctx\.get === 'function' \? ctx\.get\('layout'\) : null\) \|\| ctx\.layout \|\| null/, 'apply() 要拿到 ctx.layout')
assert.ok(String(source).indexOf("'layout'") >= 0, 'layout 服务必须在 inject 里声明')

// —— 7. 看板常驻层仍然认「面板在屏」这一档，退出前不能黑一帧 ——
assert.match(surface, /var rawActive = info\.activePanelId === PANEL_ID \|\|/, '退出过程里看板要一直在屏')

console.log('PASS: 脑图面板会退回会话视图（右侧栏始终有会话），Ctrl+Alt+B 走宿主原生路径')