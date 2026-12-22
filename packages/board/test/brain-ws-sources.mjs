/* 右键工作区菜单：「新建空对话」去掉，换成「信息来源」；
   点开可以指定这个工作区接收哪些微信联系人 / 群的消息。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function slice(from, to) {
  const at = source.indexOf(from)
  assert.ok(at >= 0, 'missing anchor ' + from)
  return source.slice(at, source.indexOf(to, at))
}

// —— 菜单：新建空对话下线，信息来源上线 ——
const menu = slice('function renderBrainWorkspaceMenu()', 'function answerBrainQuestion(')
assert.doesNotMatch(menu, /新建空对话/, 'the 新建空对话 entry is gone from the workspace menu')
assert.doesNotMatch(menu, /createConversationInWorkspace/, 'nothing in the menu creates an empty conversation anymore')
assert.match(menu, /'信息来源'/, 'the menu has a 信息来源 entry')
const sourcesItem = menu.slice(menu.indexOf("'信息来源'") - 420, menu.indexOf("'信息来源'") + 12)
assert.match(sourcesItem, /openWsSources\(menu\.workspaceId, menu\.title\)/, '信息来源 opens the source picker for that workspace')
assert.match(sourcesItem, /className: 'dtb-menu-item'/, '信息来源 is a normal menu item')

// —— 来源表：按工作区存，只记配置，不碰会话与任务卡 ——
assert.match(source, /var BRAIN_WS_SOURCES_KEY = 'dsh\.my-taskboard\.brain\.wsSources\.v1'/, 'the source table has its own storage key')
const read = slice('function readBrainWsSources(', 'function saveBrainWsSources(')
assert.match(read, /localStorage\.getItem\(BRAIN_WS_SOURCES_KEY\)/, 'the source table is read back on load')
assert.match(read, /!Array\.isArray\(value\) \? value : \{\}/, 'a malformed table falls back to an empty one')
const save = slice('function saveBrainWsSources(', 'function wsSourceKey(')
assert.match(save, /localStorage\.setItem\(BRAIN_WS_SOURCES_KEY/, 'the source table persists')

const toggle = slice('function toggleWsSource(', 'function removeWsSource(')
assert.match(toggle, /wsSourceKey\(list\[i\]\) === key/, 'the same channel + session is never added twice')
assert.match(toggle, /list\.splice\(at, 1\)/, 'clicking a picked source removes it')
assert.match(toggle, /saveBrainWsSources\(next\)/, 'the change is written straight away')
assert.doesNotMatch(toggle, /removeCard|cancelScheduledCard|sessionsSvc/, 'sources never touch tasks or sessions')

const remove = slice('function removeWsSource(', 'function renderWsSources(')
assert.match(remove, /filter\(function \(item\) \{\s*return wsSourceKey\(item\) !== key/, 'a source can be removed from the chips')
assert.doesNotMatch(remove, /removeCard|cancelScheduledCard|sessionsSvc/, 'removing a source never touches tasks or sessions')

// —— 候选列表：只列微信插件里已订阅（筛过）的会话 ——
const load = slice('function loadWsSourceCands(', 'function searchWsSource(')
assert.match(load, /fetch\('\/wechat\/subscriptions'/, 'candidates come from the wechat plugin subscriptions')
assert.doesNotMatch(load, /\/wechat\/contacts/, 'the raw address book is never listed')
assert.match(load, /payload\.subscriptions/, 'the subscribed list is what gets shown')
assert.match(load, /item\.kind === 'group' \|\| item\.kind === 'official'/, 'groups and official accounts keep their kind')
assert.match(load, /读取微信订阅失败/, 'a missing plugin is reported instead of failing silently')

const search = slice('function searchWsSource(', 'function wsSourcesOf(')
assert.doesNotMatch(search, /fetch\(|setTimeout/, 'searching filters the local list instead of hitting the plugin')

// —— 弹窗：类型筛选、搜索、已选标签、候选勾选 ——
const panel = slice('function renderWsSources(', 'function openBrainNewTask(')
assert.match(panel, /if \(!wsSourcesOpen\) return null/, 'the panel is gated by its own state')
assert.match(panel, /'信息来源 · ' \+ wsSourcesOpen\.title/, 'the panel names the workspace it configures')
assert.match(panel, /\['all', '全部'\], \['contact', '联系人'\], \['group', '群聊'\], \['official', '公众号'\]/, 'the kind filter covers every subscribed kind')
assert.match(panel, /'在已订阅的会话里搜索'/, 'there is a search box scoped to the subscribed list')
assert.match(panel, /'候选只列微信插件里已经订阅过的会话；要加新的，先去微信插件订阅。'/, 'the panel says where candidates come from')
assert.match(panel, /'已指定 ' \+ picked\.length/, 'the picked sources are counted')
assert.match(panel, /toggleWsSource\(workspaceId, item\)/, 'a candidate can be added or removed by clicking it')
assert.match(panel, /removeWsSource\(workspaceId, item\)/, 'a picked source can be removed from its chip')
assert.match(panel, /wsSourceKindText\(item\.kind\)/, 'each row says whether it is a contact, group or official account')
assert.match(panel, /还没指定来源：这个工作区目前不接收外部会话的消息。/, 'an empty state explains what an empty list means')
assert.match(panel, /微信插件还没有订阅任何会话/, 'an empty subscription list tells the user to subscribe in the plugin first')

// —— 能关掉：遮罩和面板都不能被画布的指针捕获吃掉 ——
assert.match(panel, /onMouseDown: function \(event\) \{ event\.stopPropagation\(\); setWsSourcesOpen\(null\) \}/, 'clicking the mask closes the panel')
assert.match(panel, /onMouseDown: stopEvent,/, 'presses inside the panel never reach the canvas')
assert.match(panel, /onPointerDown: stopEvent,/, 'pointer presses inside the panel never reach the canvas')
assert.match(panel, /'aria-label': '关闭信息来源'/, 'the × button closes the panel')
assert.match(panel, /'完成'/, 'the 完成 button closes the panel')

// —— 弹窗挂在页面层，不在画布拖动容器里面 ——
assert.match(source, /renderBrainArchives\(\),\n\n\s+renderWsSources\(\),/, 'the source picker mounts beside the archive dialog at page level')
const brainBlock = source.slice(source.indexOf('function renderBrain() {'), source.indexOf('function renderSources() {'))
assert.doesNotMatch(brainBlock, /renderWsSources\(\)/, 'the picker is not nested inside the canvas that captures pointers')
assert.match(source, /\.dtb-wssrc-panel\{/, 'the picker has its own styling')

console.log('PASS: 右键「信息来源」可指定工作区接收哪些微信已订阅会话的消息，且弹窗能正常关闭')
