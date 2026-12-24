/* 落卡确认「自定义」面板护栏：
 *   ① 修复已有会话恒为 0：改为读取 sessionList.byId + archivedSet（原代码误读不存在的 sessionList.items 与 wsState.archivedSessionIds）；
 *   ② 过滤已归档、无归属子代理、空白未执行会话，按「运行中优先 → 最近更新倒序」排序；
 *   ③ 工作区选择升级为紧凑「搜索 + 树形直选」（支持跨层分词、展开外层独立项目、新建模式回车直提）；
 *   ④ 样式全部改用独立 .dtb-pending-*，不再耦合已退役的旧 .dtb-brain-focuschip / .dtb-brain-focusopt。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '    ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, 'missing method ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}

const c = { Math, JSON, Object, Array, String, Number, isFinite, Infinity, Set, Map }
vm.createContext(c)
vm.runInContext(method('brainPickerSessions'), c)
vm.runInContext(method('brainPickerWorkspaceRows'), c)

/* —— ① brainPickerSessions：从真实 sessionList.byId 读取未归档会话 —— */
{
  const catalog = {
    phase: 'ready',
    ids: ['s-old', 's-arch', 's-run', 's-other', 's-sub', 's-blank', 's-acp'],
    byId: {
      's-old': { id: 's-old', title: '较早的讨论', updatedAt: 1000, registeredWorkspaceId: 'ws-a' },
      's-arch': { id: 's-arch', title: '已归档会话', updatedAt: 5000, registeredWorkspaceId: 'ws-a' },
      's-run': { id: 's-run', title: '正在运行的任务', updatedAt: 2000, running: true, registeredWorkspaceId: 'ws-a' },
      's-other': { id: 's-other', title: '别的工作区会话', updatedAt: 9000, registeredWorkspaceId: 'ws-b' },
      's-sub': { id: 's-sub', title: '子代理临时会话', updatedAt: 8000, origin: 'subagent' },
      's-blank': { id: 's-blank', title: '空白未跑会话', updatedAt: 7000, blank: true },
      's-acp': { id: 's-acp', title: 'ACP 活跃会话', updatedAt: 3000, registeredWorkspaceId: 'ws-a' }
    }
  }
  const ownerOf = (s) => s.registeredWorkspaceId || (s.id === 's-blank' ? 'ws-a' : '')
  const hasExecOf = (s) => !s.blank
  const res = c.brainPickerSessions('ws-a', catalog, { 's-arch': true }, ownerOf, hasExecOf, { 's-acp': { running: true } })
  assert.deepEqual(Array.from(res, (x) => x.sessionId), ['s-acp', 's-run', 's-old'],
    '应从 sessionList.byId 正确读出会话，过滤已归档/空白/其他工作区，且运行中优先、时间倒序')
  assert.equal(res[0].running, true, 'ACP 运行中标记生效')
  assert.equal(res[1].running, true, '原生运行中标记生效')
  assert.equal(res[2].running, false)

  /* 即使 ids 缺失、只有 byId 也能正常读出 */
  const noIdsRes = c.brainPickerSessions('ws-b', { byId: catalog.byId }, {}, ownerOf, hasExecOf, {})
  assert.deepEqual(Array.from(noIdsRes, (x) => x.sessionId), ['s-other'])
}

/* —— ② brainPickerWorkspaceRows：紧凑「搜索 + 树形直选」 —— */
{
  const byId = {
    core: { workspaceId: 'core', parentId: '', title: '核心', isVirtual: false },
    plugin: { workspaceId: 'plugin', parentId: 'core', title: 'DSH插件', isVirtual: false },
    cockpit: { workspaceId: 'cockpit', parentId: 'plugin', title: 'dsh-agent-cockpit', isVirtual: false },
    sci: { workspaceId: 'sci', parentId: '', title: '科研', isVirtual: false },
    __other_projects__: { workspaceId: '__other_projects__', parentId: '', title: '其他工作区', isVirtual: true },
    daozai: { workspaceId: 'daozai', parentId: '__other_projects__', title: 'Daozai', isVirtual: false }
  }
  const kids = {
    '': ['core', 'sci', '__other_projects__'],
    core: ['plugin'],
    plugin: ['cockpit'],
    __other_projects__: ['daozai']
  }
  const descCount = (id) => {
    let n = 0
    const st = (kids[id] || []).slice()
    while (st.length) {
      const x = st.pop()
      n++
      ;(kids[x] || []).forEach((k) => st.push(k))
    }
    return n
  }

  /* 树形模式：自动展开当前选中工作区的祖先链，叶子 count=0 */
  const treeRows = c.brainPickerWorkspaceRows({ byId, kids, selectedId: 'cockpit', expanded: {}, descCount, query: '' })
  assert.deepEqual(Array.from(treeRows, (r) => r.id), ['core', 'plugin', 'cockpit', 'sci', '__other_projects__'])
  assert.equal(treeRows.find((r) => r.id === 'cockpit').count, 0, '叶子不伪造计数 1')
  assert.equal(treeRows.find((r) => r.id === 'cockpit').depth, 2)
  assert.equal(treeRows.find((r) => r.id === '__other_projects__').hasChildren, true, '其他工作区在自定义弹窗里可展开选具体项目')

  /* 手动展开其他工作区 */
  const expOther = c.brainPickerWorkspaceRows({ byId, kids, selectedId: '', expanded: { __other_projects__: true }, descCount, query: '' })
  assert.ok(expOther.some((r) => r.id === 'daozai' && r.depth === 1), '展开其他工作区后可选中具体外层项目')

  /* 搜索模式：跳过虚拟分组头、跨层命中外层项目与深层工作区 */
  const searchOuter = c.brainPickerWorkspaceRows({ byId, kids, selectedId: '', expanded: {}, descCount, query: 'daozai' })
  assert.deepEqual(Array.from(searchOuter, (r) => r.id), ['daozai'])
  assert.equal(searchOuter[0].path, '其他工作区')

  const searchDeep = c.brainPickerWorkspaceRows({ byId, kids, selectedId: '', expanded: {}, descCount, query: '核心 cockpit' })
  assert.deepEqual(Array.from(searchDeep, (r) => r.id), ['cockpit'])
  assert.equal(searchDeep[0].path, '核心 / DSH插件')
}

/* —— ③ 源码护栏：彻底根除旧字段误读与旧类名耦合 —— */
const pickerFnBlock = source.slice(
  source.indexOf('function sessionsForPickerWorkspace('),
  source.indexOf('useEffect(function () {\n        if (view === \'sources\')')
)
assert.ok(pickerFnBlock.length > 200, '应能定位落卡自定义弹窗源码区')
assert.doesNotMatch(pickerFnBlock, /sessionList\.items\b/, '落卡自定义弹窗不允许再误读不存在的 sessionList.items')
assert.doesNotMatch(pickerFnBlock, /wsState\.archivedSessionIds\b/, '落卡自定义弹窗应统一使用 archivedSet 过滤已归档会话')
assert.match(pickerFnBlock, /function sessionsForPickerWorkspace\(wsId\) \{\s*\n\s*return brainPickerSessions\(wsId, sessionList, archivedSet, brainOwner, brainSessionHasExecution, brainAcpRuns\)/,
  'sessionsForPickerWorkspace 必须走 brainPickerSessions + sessionList + archivedSet')

const pickerStart = source.indexOf('function renderPendingPicker(row)')
const pickerEnd = source.indexOf('useEffect(function () {\n        if (view === \'sources\')', pickerStart)
assert.ok(pickerStart > 0 && pickerEnd > pickerStart, '应能定位 renderPendingPicker')
const pickerBody = source.slice(pickerStart, pickerEnd)
assert.doesNotMatch(pickerBody, /dtb-brain-focuschip|dtb-brain-focusopt|dtb-brain-focusempty/,
  'renderPendingPicker 不再依赖已退役的旧子网选择器类名')
assert.match(pickerBody, /dtb-pending-modebar/, '提供清晰的双模式切换（落到已有工作区 / 新建工作区）')
assert.match(pickerBody, /dtb-pending-tree/, '提供紧凑树形工作区列表')
assert.match(pickerBody, /dtb-pending-sesslist/, '选定工作区后直接内嵌会话列表，无需二级展开')
assert.match(pickerBody, /e\.key === 'Enter'[\s\S]{0,80}submitPendingPicker\(\)/, '新建工作区名称框支持回车直接提交')

console.log('PASS: 落卡确认「自定义」面板 —— 已有会话真实读取、紧凑树形搜索、内嵌会话直选与独立样式全部通过')
