/* 大脑页不再闪回会话界面：宿主把 activePanelId 短暂抹成 null 时，
 * 常驻层要撑住这一帧，只有真的持续离开才卸。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const at = source.indexOf('function TaskBoardSurface(props)')
assert.ok(at > 0, 'missing TaskBoardSurface')
const end = source.indexOf('\n    return {\n      inject:', at)
assert.ok(end > at, 'cannot bound TaskBoardSurface')
const surface = source.slice(at, end)

// —— 选中态分两层：宿主的原始判断 + 插件自己的闩 ——
assert.match(surface, /var rawActive = info\.activePanelId === PANEL_ID \|\|/, 'the host verdict stays its own value')
assert.match(surface, /var active = rawActive \|\| surfaceLatch\.active/, 'the visible state is the latch, not the raw verdict')
assert.match(source, /var SURFACE_GRACE_MS = \d+/, 'the grace window is a named constant')
assert.match(source, /var surfaceLatch = \{ active: false, timer: null \}/, 'the latch is one shared record')
assert.ok(source.indexOf('var SURFACE_GRACE_MS') < at, 'the latch outlives every render')

// —— 真选中立刻上闩；瞬时 null 走宽限；明确切走立刻让位 ——
assert.match(surface, /if \(rawActive\) \{\s*\n\s*surfaceLatch\.active = true\s*\n\s*clearSurfaceLatch\(\)\s*\n\s*return/, 'a real selection arms the latch and cancels any pending release')
assert.match(surface, /if \(info\.activePanelId !== null\) \{[\s\S]*?surfaceLatch\.active = false[\s\S]*?\n\s*\}\s*\n\s*return/, 'switching to another panel releases immediately instead of covering it')
assert.match(surface, /var wait = SURFACE_GRACE_MS/, 'the default release still waits for the grace window')
assert.match(surface, /surfaceLatch\.timer = setTimeout\(function \(\) \{[\s\S]*?surfaceLatch\.active = false[\s\S]*?\}, wait\)/, 'a null gap only releases after the (possibly extended) grace window')
assert.match(surface, /brainExitUntil > Date\.now\(\)/, 'a brain-panel hand-off may extend the window, never shorten it')
assert.match(surface, /if \(!surfaceLatch\.active \|\| surfaceLatch\.timer\) return/, 'an armed timer is not re-armed on every render')

// —— 宿主重建主面板节点时，常驻层挂回去 ——
assert.match(surface, /if \(boardHost && !boardHost\.isConnected\)/, 'a detached host is detected')
assert.match(surface, /document\.querySelector\('\[class\*="_mainPanel"\]'\)/, 'the new main column is looked up')
assert.match(surface, /moveBoardHost\(anchor\)/, 'the persistent surface is re-attached instead of vanishing')

// —— 换主面板要把旧节点上的遮罩类摘掉，别让旧会话内容一直隐身 ——
assert.match(source, /function moveBoardHost\(parent\) \{[\s\S]*?parent\.appendChild\(boardHost\)[\s\S]*?previous\.classList\.remove\('dtb-main-active'/, 'the new column takes the surface before the old cover class is dropped')

// —— 卸载也走宽限：插槽重新注册不该让画面黑一帧 ——
assert.match(surface, /var _ready = useState\(function \(\) \{ return surfaceLatch\.active \}\)/, 'a remount inside the grace window resumes the old picture')
assert.match(surface, /return function \(\) \{ armSurfaceRelease\(\) \}/, 'unmount arms the grace instead of dropping instantly')
assert.match(source, /function armSurfaceRelease\(\) \{[\s\S]*?boardHost\.style\.display = 'none'[\s\S]*?parent\.classList\.remove\('dtb-main-active'[\s\S]*?notifyBoardSurface\(\)/, 'the grace timeout hides the surface, drops the cover and asks the shell to re-render')
assert.match(surface, /React\.useLayoutEffect\(function \(\) \{ clearSurfaceLatch\(\) \}, \[\]\)/, 'a fresh mount restarts the grace window instead of inheriting the old half-spent one')

// —— 座位节点重复注册时也要把常驻层挪到新的主面板 ——
const seat = source.slice(source.indexOf('function TaskBoardSeat()'), at)
assert.match(seat, /if \(boardHost\) \{/, 'the seat tolerates an existing host')
assert.match(seat, /if \(moveBoardHost\(parent\)\) notifyBoardSurface\(\)/, 'it moves the surface with the main column')

// —— 隐藏时仍然只是 display:none，不能靠卸载子树来藏 ——
assert.match(surface, /boardHost\.style\.display = active \? 'block' : 'none'/, 'visibility is a style flip on the persistent node')

// —— 插件卸载时连闩一起清，别把计时器留到下一次加载 ——
const teardown = source.slice(source.indexOf("ctx.effect(function () {"), source.indexOf('\n        }\n      }\n    }\n  }\n})'))
assert.ok(teardown.length > 0, 'teardown block found')
assert.match(teardown, /clearSurfaceLatch\(\)/, 'teardown stops a pending release timer')
assert.match(teardown, /surfaceLatch\.active = false/, 'teardown drops the latch state')

console.log('PASS: 大脑页常驻层对宿主的瞬时 null 设闩，明确切走立刻让位，主面板节点重建后自动挂回')
