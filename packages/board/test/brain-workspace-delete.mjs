/* 删除工作区（移除登记，不是归档）
 *
 * 用户问「为什么没有删除工作区的选项」——原来工作区球右键只有「归档工作区」
 * （只改显示、可恢复）。现在补上真正的删除：走宿主 workspaces.delete()，
 * 与宿主语义一致——只移除工作区登记，文件夹、会话日志、记忆全部保留，
 * 它的对话回到「未分组」。
 *
 * 三条必须守住的东西：
 *   ① 入口在工作区球右键菜单（不是中枢菜单——中枢菜单已精简成一个开关）；
 *   ② 删除前必须弹确认框，说清「目录/日志/记忆保留」「对话回到未分组」；
 *   ③ 确认后只调一次 workspaces.delete，并清掉本地配套状态（归档记录、
 *      收展状态、隐藏对话、当前选中），绝不顺手删会话或记忆。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '      ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, 'missing method ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced method ' + name)
}

const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity).filter(x => x != null && x !== false) })
const walk = (tree) => (tree && typeof tree === 'object' ? [tree, ...tree.children.flatMap(walk)] : [])
const textOf = (tree) => {
  if (tree == null || tree === false) return ''
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree)
  return (tree.children || []).map(textOf).join(' | ')
}
const button = (tree, label) => walk(tree).find(n => n.tag === 'button' && n.children.includes(label))

function makeSandbox(overrides) {
  const notices = []
  const c = {
    Promise, Date, h, JSON, Object, Array, String, Number, Math, isFinite,
    stopEvent() {},
    brainArchives: {},
    brainCollapsed: {},
    brainHiddenSessions: {},
    brainPick: '',
    brainPickSession: 'sRoot',
    brainFocused: true,
    BRAIN_ARCHIVES_KEY: 'archive',
    BRAIN_COLLAPSED_KEY: 'collapsed',
    BRAIN_HIDDEN_SESSIONS_KEY: 'hidden',
    archiveWrites: [],
    deleteCalls: [],
    workspaces: [
      { workspaceId: 'w', title: 'Root', path: 'D:/root', sessionIds: ['sRoot', 'sChild'] },
      { workspaceId: 'other', title: 'Other', path: 'D:/other', sessionIds: ['sOther'] }
    ],
    sessionList: { byId: { sRoot: { id: 'sRoot' }, sChild: { id: 'sChild' }, sOther: { id: 'sOther' } } },
    ownerOf: { sRoot: 'w', sChild: 'w', sOther: 'other' },
    brainClaims: {},
    workspaceRegistryState: {
      nodes: [
        { workspaceId: 'w', parentWorkspaceId: null },
        { workspaceId: 'c1', parentWorkspaceId: 'w' },
        { workspaceId: 'c2', parentWorkspaceId: 'w' },
        { workspaceId: 'other', parentWorkspaceId: null }
      ]
    },
    workspacesSvc: {
      delete(id) { c.deleteCalls.push(id); return Promise.resolve() },
      archiveSession(id) { return Promise.resolve({ ok: true }) },
      unarchiveSession(id) { return Promise.resolve({ ok: true }) }
    },
    localStorage: {
      getItem: () => '{}',
      setItem: (key, value) => { c.archiveWrites.push([key, value]) },
      removeItem() {}
    },
    workspacePathOf: id => ({ w: { path: 'D:/root' }, other: { path: 'D:/other' } })[id] || null,
    wsLabel: id => id,
    sessionWorkspaceId: summary => c.ownerOf[summary && summary.id] || '',
    saveBrainWorkspaceArchive: next => { c.brainArchives = next; return true },
    saveBrainCollapsed: map => { c.brainCollapsed = map },
    saveBrainHiddenSessions: map => { c.brainHiddenSessions = map },
    setBrainArchives: next => { c.brainArchives = next },
    setBrainCollapsed: next => { c.brainCollapsed = typeof next === 'function' ? next(c.brainCollapsed) : next },
    setBrainHiddenSessions: next => { c.brainHiddenSessions = typeof next === 'function' ? next(c.brainHiddenSessions) : next },
    setBrainPick: value => { c.brainPick = typeof value === 'function' ? value(c.brainPick) : value },
    setBrainPickSession: value => { c.brainPickSession = value },
    setBrainReplyOpen: value => { c.replyOpen = value },
    setNotice: text => notices.push(text),
    setBrainWsDeleteConfirm: value => {
      c.brainWsDeleteConfirm = typeof value === 'function' ? value(c.brainWsDeleteConfirm) : value
    }
  }
  Object.assign(c, overrides || {})
  c.notices = notices
  vm.createContext(c)
  for (const name of ['deleteWorkspaceService', 'brainWorkspaceDeleteScope', 'openBrainWorkspaceDeleteConfirm',
    'confirmBrainWorkspaceDelete', 'renderBrainWorkspaceDeleteConfirm', 'renderBrainWorkspaceMenu']) {
    vm.runInContext(method(name), c)
  }
  return c
}

// —— ① 入口在工作区菜单里，而且是危险项 ——
const menuSandbox = makeSandbox()
menuSandbox.brainMenu = {
  workspaceId: 'w', title: 'Root', descendants: 2, collapsed: false,
  onToggleCollapse: function () {}, parentOf: {}
}
const menuTree = menuSandbox.renderBrainWorkspaceMenu()
const deleteItem = button(menuTree, '删除工作区')
assert.ok(deleteItem, '工作区右键菜单必须有「删除工作区」')
assert.match(deleteItem.props.className, /danger/, '删除是危险动作，要标成 danger')
assert.ok(button(menuTree, '归档工作区'), '归档入口保留——它是可恢复的那个')

// 顺序：删除排在归档之后、新建子工作区之前（别把危险项放最前）
const order = ['新建任务', '选择技能', '归档工作区', '删除工作区', '新建子工作区', '信息来源']
let cursor = -1
for (const name of order) {
  const at = menuTree.children.findIndex(n => n && n.children && n.children.includes(name))
  assert.ok(at > cursor, name + ' 的位置不对')
  cursor = at
}

// 中枢菜单里不许出现：那个菜单只剩一个开关
assert.ok(!source.slice(source.indexOf('function renderBrainCoreMenu()'), source.indexOf('function renderBrainWorkspaceMenu()'))
  .includes('删除工作区'), '中枢菜单保持精简，删除工作区只放工作区菜单')

// —— ② 打开确认框：什么都不删，只收集影响面 ——
let c = makeSandbox()
c.openBrainWorkspaceDeleteConfirm('w', 'Root')
assert.equal(c.deleteCalls.length, 0, '弹框阶段绝不删任何东西')
assert.equal(c.brainWsDeleteConfirm.workspaceId, 'w')
assert.equal(c.brainWsDeleteConfirm.title, 'Root')
assert.equal(c.brainWsDeleteConfirm.path, 'D:/root', '确认框要写明是哪个目录')
assert.deepEqual(Array.from(c.brainWsDeleteConfirm.sessions).sort(), ['sChild', 'sRoot'], '列出会回到未分组的对话')
assert.equal(c.brainWsDeleteConfirm.childCount, 2, '子工作区数按中枢登记的母子关系算')

let dialog = c.renderBrainWorkspaceDeleteConfirm()
assert.ok(dialog, '确认框要渲染出来')
const dialogText = textOf(dialog)
assert.ok(dialogText.includes('文件夹、会话日志和记忆全部保留'), '必须说清目录与记忆保留')
assert.ok(dialogText.includes('2 个对话会回到「未分组」'), '必须说清对话会去哪')
assert.ok(dialogText.includes('2 个子工作区不受影响'), '必须说清子工作区会变顶层')
assert.ok(dialogText.includes('归档工作区'), '要指路：想能找回来就用归档')
assert.ok(button(dialog, '删除工作区'), '确认按钮文案就是「删除工作区」')
assert.ok(button(dialog, '取消'))

// —— ③ 取消：状态清空，什么都不动 ——
c.brainWsDeleteConfirm = null
assert.equal(c.renderBrainWorkspaceDeleteConfirm(), null, '没有状态就不渲染')

// —— ④ 确认：只调一次 delete，并清掉本地配套状态 ——
c = makeSandbox()
c.brainArchives = { w: { title: 'Root', at: 1 } }
c.brainCollapsed = { w: true }
c.brainHiddenSessions = { w: 1 }
c.brainPick = 'w'
c.openBrainWorkspaceDeleteConfirm('w', 'Root')
c.confirmBrainWorkspaceDelete()
assert.equal(c.brainWsDeleteConfirm.busy, true, '提交中要锁住按钮')
await new Promise(resolve => setTimeout(resolve, 0))
await new Promise(resolve => setTimeout(resolve, 0))
assert.deepEqual(c.deleteCalls, ['w'], '只调用一次 workspaces.delete，且只删这一个')
assert.equal(c.brainWsDeleteConfirm, null, '成功后关闭确认框')
assert.equal(c.brainArchives.w, undefined, '归档记录里的这条一并清掉')
assert.equal(c.brainCollapsed.w, undefined, '收展状态清掉')
assert.equal(c.brainHiddenSessions.w, undefined, '隐藏对话标记清掉')
assert.equal(c.brainPick, '', '当前选中指向它时要清空')
assert.equal(c.brainPickSession, '', '选中会话也一起收掉')
assert.ok(c.notices.some(n => n.includes('文件夹、会话日志和记忆都保留')), '提示要说清保留了什么')
assert.ok(c.notices.some(n => n.includes('2 个对话已回到未分组')), '提示要报出影响到的对话数')

// 会话与记忆一个都不能删：整个流程里没有 archiveSession/uning 之类的调用
assert.equal(c.deleteCalls.length, 1, '没有任何连带删除会话的请求')

// —— ⑤ 失败：留在框里显示错误，不清状态、不谎报成功 ——
c = makeSandbox({
  workspacesSvc: { delete() { return Promise.reject(new Error('workspace not found')) } }
})
c.openBrainWorkspaceDeleteConfirm('w', 'Root')
c.confirmBrainWorkspaceDelete()
await new Promise(resolve => setTimeout(resolve, 0))
await new Promise(resolve => setTimeout(resolve, 0))
assert.ok(c.brainWsDeleteConfirm, '失败时确认框不能关')
assert.equal(c.brainWsDeleteConfirm.busy, false, '失败后按钮要解锁')
assert.match(c.brainWsDeleteConfirm.error, /删除失败.*workspace not found/, '错误写回框里：' + c.brainWsDeleteConfirm.error)
assert.equal(c.notices.length, 0, '失败不能报成功')

// —— ⑥ 服务不可用：连框都不弹，直接提示 ——
c = makeSandbox({ workspacesSvc: null, workspaceNav: null })
c.openBrainWorkspaceDeleteConfirm('w', 'Root')
assert.equal(c.brainWsDeleteConfirm, undefined, '没有服务时不该弹框')
assert.ok(c.notices.some(n => n.includes('工作区服务不可用')), '要如实说明不可用')

// —— ⑦ 单个工作区（没有子工作区、没有对话）也要能删 ——
c = makeSandbox({
  workspaces: [{ workspaceId: 'solo', title: 'Solo', path: 'D:/solo', sessionIds: [] }],
  sessionList: { byId: {} },
  workspacePathOf: () => ({ path: 'D:/solo' })
})
c.openBrainWorkspaceDeleteConfirm('solo', 'Solo')
assert.equal(c.brainWsDeleteConfirm.childCount, 0)
assert.deepEqual(Array.from(c.brainWsDeleteConfirm.sessions), [])
dialog = c.renderBrainWorkspaceDeleteConfirm()
assert.ok(textOf(dialog).includes('它下面的对话会回到「未分组」'), '没有对话时也要说明去向，不能留空')
c.confirmBrainWorkspaceDelete()
await new Promise(resolve => setTimeout(resolve, 0))
assert.deepEqual(c.deleteCalls, ['solo'])

console.log('PASS: 删除工作区 = 移除登记（弹确认框、只调一次 delete、清本地配套状态、保留目录与记忆）')
