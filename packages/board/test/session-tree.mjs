/* 回归：侧栏会话树（接管 sidebar.workspaces）
 *
 * 这一屏的核心是**层级口径**：母工作区 → 子工作区 → 会话。它必须和脑图同源
 * （中枢 workspaces.json 的 parentWorkspaceId），不能退回「一工作区一平铺」，
 * 否则用户看到的就是两个不同的目录结构。
 *
 * 测什么：
 *   ① 纯函数 sessionTreeModel 的树形、深度、计数、展开、搜索、归档、孤儿；
 *   ② 会话归属优先级：宿主 session→workspace 索引 > cwd 最长路径包含；
 *   ③ 中枢没给父级时按路径包含推断；
 *   ④ 源码契约：以 priority:-1 占位、类名前缀、不含 role="dialog"。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function fn(name, indent = '    ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, '应能找到函数 ' + name)
  const end = source.indexOf('\n' + indent + '}\n', start)
  assert.ok(end > start, '应能找到函数 ' + name + ' 的结尾')
  return source.slice(start, end + indent.length + 2)
}

const ctx = { Date, JSON, Object, Array, String, Number, Math }
ctx.toTime = (value) => (value ? Number(value) : 0)
vm.createContext(ctx)
for (const name of ['stKey', 'stInside', 'stInsideOrSame', 'stTooBroad', 'stBaseName', 'sessionTreeModel']) {
  vm.runInContext(fn(name), ctx, { filename: name + '.js' })
}
const model = ctx.sessionTreeModel

/* —— 数据：一棵三层工作区树 + 若干会话 —— */
const HUB = [
  { workspaceId: 'hub', title: '中枢agent', path: 'C:/work/hub', parentWorkspaceId: '' },
  { workspaceId: 'plug', title: 'DSH插件', path: 'C:/work/hub/plug', parentWorkspaceId: 'hub' },
  { workspaceId: 'core', title: '核心插件', path: 'C:/work/hub/plug/core', parentWorkspaceId: 'plug' },
  /* 中枢没记父级的：应当按路径推断挂到 plug 下 */
  { workspaceId: 'loose', title: '临时目录', path: 'C:/work/hub/plug/loose', parentWorkspaceId: '' },
  { workspaceId: 'other', title: '论文', path: 'C:/work/paper', parentWorkspaceId: '' },
]
/* 运行时 id 与中枢 id 不一定相同：nativeIds 要能映射回去 */
const nativeIds = ['hub', 'n-core-1', 'n-plug-1', 'n-loose-1', 'other']
const NATIVE = [
  { workspaceId: 'hub', title: '中枢agent', path: 'C:/work/hub', sessionIds: ['s-hub-1'] },
  { workspaceId: 'n-plug-1', title: 'DSH插件', path: 'C:/work/hub/plug', sessionIds: [] },
  { workspaceId: 'n-core-1', title: '核心插件', path: 'C:/work/hub/plug/core', sessionIds: ['s-core-1', 's-core-2'] },
  { workspaceId: 'n-loose-1', title: '临时目录', path: 'C:/work/hub/plug/loose', sessionIds: [] },
  { workspaceId: 'other', title: '论文', path: 'C:/work/paper', sessionIds: ['s-paper-1'] },
]
const hubNodes = HUB.map((node) => ({ ...node, nativeIds: node.workspaceId === 'core' ? ['n-core-1'] : node.workspaceId === 'plug' ? ['n-plug-1'] : node.workspaceId === 'loose' ? ['n-loose-1'] : [node.workspaceId] }))

const now = 1_700_000_000_000
const SESSIONS = {
  ids: ['s-hub-1', 's-core-1', 's-core-2', 's-paper-1', 's-loose-1', 's-arch-1', 's-orphan-1', 's-sub-1'],
  byId: {
    's-hub-1': { title: '整理会话列表', updatedAt: now - 5000, running: true, cwd: 'C:/work/hub' },
    's-core-1': { title: '侧栏会话树', updatedAt: now - 4000, cwd: 'C:/work/hub/plug/core' },
    's-core-2': { title: '脑图轨道', updatedAt: now - 9000, cwd: 'C:/work/hub/plug/core' },
    's-paper-1': { title: '文献综述', updatedAt: now - 7000, cwd: 'C:/work/paper' },
    /* 没有宿主成员关系，只能靠 cwd 最长前缀归属 → 应落到 loose（比 plug / hub 更具体） */
    's-loose-1': { title: '临时脚本', updatedAt: now - 8000, cwd: 'C:/work/hub/plug/loose/scripts' },
    's-arch-1': { title: '已归档对话', updatedAt: now - 1000, cwd: 'C:/work/paper' },
    's-orphan-1': { title: '工作区没了的对话', updatedAt: now - 2000, cwd: 'D:/gone' },
    's-sub-1': { title: '子 agent', updatedAt: now - 100, origin: 'subagent', cwd: 'C:/work/hub' },
  },
}

const base = {
  nativeWorkspaces: NATIVE,
  hubNodes,
  sessions: SESSIONS,
  open: {},
  query: '',
  archived: { 's-arch-1': true },
  pinned: { 's-hub-1': true },
}

/* ① 默认全收起：只有顶层工作区行，会话不出现 */
{
  const out = model(base)
  const rows = out.rows
  const wsRows = rows.filter((r) => r.kind === 'workspace')
  assert.equal(wsRows.map((r) => r.id).sort().join('|'), '__orphan|hub|other', '顶层应是三个根（含孤儿块）')
  assert.equal(rows.filter((r) => r.kind === 'session').length, 1, '只有孤儿块默认展开，别的都不展开')
  /* 标题上的数字是总数：收起的分支也算，不跟着收展跳 */
  assert.equal(out.sessionCount, 7, '总数 = 全部非 subagent 会话（8 个里去掉 subagent）')
  const hub = wsRows.find((r) => r.id === 'hub')
  assert.equal(hub.depth, 0)
  assert.equal(hub.hasChildren, true)
  assert.equal(hub.expanded, false, '默认为收起')
  assert.equal(hub.running, true, '有运行中的会话，工作区行要能标出来')
}

/* ② 展开 hub：子工作区（含推断出来的 loose）+ 自己的会话都在，深度递增 */
{
  const out = model({ ...base, open: { hub: true, plug: true } })
  const rows = out.rows
  const hubIndex = rows.findIndex((r) => r.id === 'hub')
  const plugIndex = rows.findIndex((r) => r.id === 'plug')
  const looseIndex = rows.findIndex((r) => r.id === 'loose')
  assert.ok(hubIndex >= 0 && plugIndex > hubIndex, '子工作区排在母工作区下面')
  assert.equal(rows[plugIndex].depth, 1)
  assert.ok(looseIndex > plugIndex, 'loose 按路径推断，挂在 plug 下面而不是另起根')
  assert.equal(rows[looseIndex].depth, 2, '推断出的父级不会把深度算错')
  const hubSession = rows.find((r) => r.kind === 'session' && r.sessionId === 's-hub-1')
  assert.ok(hubSession, 'hub 自己的会话要出现')
  assert.equal(hubSession.depth, 1)
  assert.equal(hubSession.pinned, true, '置顶标记要带过来')
  assert.equal(hubSession.running, true)
  assert.ok(!rows.some((r) => r.sessionId === 's-sub-1'), 'subagent 不进列表')
}

/* ③ 再展开 core：子工作区的会话挂在它自己下面，不跑到母工作区 */
{
  const out = model({ ...base, open: { hub: true, plug: true, core: true } })
  const rows = out.rows
  const coreRow = rows.find((r) => r.id === 'core')
  assert.ok(coreRow && coreRow.expanded)
  assert.equal(coreRow.depth, 2, '三层工作区深度 0/1/2')
  const s1 = rows.find((r) => r.sessionId === 's-core-1')
  const s2 = rows.find((r) => r.sessionId === 's-core-2')
  assert.ok(s1 && s2)
  assert.equal(s1.depth, 3)
  assert.ok(rows.indexOf(s1) > rows.indexOf(coreRow), '会话排在所属工作区行之后')
  assert.ok(rows.indexOf(s1) < rows.indexOf(rows.find((r) => r.id === 'loose')), '子树的会话不会漏到兄弟工作区下面')
  /* 运行中优先 */
  const coreSessions = [s1, s2].map((r) => r.sessionId)
  assert.equal(coreSessions.join('|'), 's-core-1|s-core-2', '同组内按最近活动排（core-1 更新）')
}

/* ④ cwd 归属：s-loose-1 要落到最具体的 loose，而不是 plug / hub */
{
  const out = model({ ...base, open: { hub: true, plug: true, loose: true } })
  const row = out.rows.find((r) => r.sessionId === 's-loose-1')
  assert.ok(row, '靠 cwd 归属的会话也要出现')
  assert.equal(row.workspaceId, 'loose', '取最长路径包含，不是第一个命中的祖先')
}

/* ⑤ 归档会话：跟有归档标记的分组留在所属工作区下，且带 archived 标记 */
{
  const out = model({ ...base, open: { other: true } })
  const rows = out.rows.filter((r) => r.workspaceId === 'other' && r.kind === 'session')
  assert.equal(rows.map((r) => r.sessionId).sort().join('|'), 's-arch-1|s-paper-1')
  assert.equal(rows.find((r) => r.sessionId === 's-arch-1').archived, true)
  const other = model({ ...base }).rows.find((r) => r.id === 'other')
  assert.equal(other.count, 2, '归档会话也算进工作区计数（否则展开后数量对不上）')
}

/* ⑥ 搜索：命中深层会话时，祖先链强制展开 */
{
  const out = model({ ...base, query: '侧栏会话树' })
  const ids = out.rows.map((r) => r.id + ':' + (r.kind))
  assert.ok(ids.includes('hub:workspace'), '命中项在 hub/core 下，祖先 hub 必须出现')
  assert.ok(ids.includes('plug:workspace'), '中间层也必须出现')
  assert.ok(ids.includes('core:workspace'))
  assert.ok(ids.includes('s-core-1:session'), '命中的会话自己要在')
  assert.ok(!ids.includes('s-core-2:session'), '没命中的同组会话不出现')
  assert.ok(!ids.includes('s-paper-1:session'), '其它分支的会话不出现')
  const hub = out.rows.find((r) => r.id === 'hub')
  assert.equal(hub.expanded, true, '搜索时有命中项的祖先链要自动展开')
}

/* ⑦ 搜索工作区名：命中工作区本身，它的会话也要能跟着看到 */
{
  const out = model({ ...base, query: '论文' })
  const other = out.rows.find((r) => r.id === 'other')
  assert.ok(other, '按标题命中工作区')
  assert.equal(other.expanded, true)
  assert.ok(out.rows.some((r) => r.sessionId === 's-paper-1'))
}

/* ⑧ 孤儿：没归属的会话单独兜一块，不会凭空消失 */
{
  const out = model(base)
  const orphan = out.rows.find((r) => r.id === '__orphan')
  assert.ok(orphan, '没有工作区的会话要有兜底块')
  assert.equal(orphan.orphan, true)
  const row = out.rows.find((r) => r.sessionId === 's-orphan-1')
  assert.ok(row && row.depth === 1)
}

/* ⑨ 宿主里新建、中枢还没登记的工作区：按路径挂到已登记母区下 */
{
  const native = NATIVE.concat([{ workspaceId: 'n-new-1', title: '新插件', path: 'C:/work/hub/plug/new', sessionIds: ['s-new-1'] }])
  const sessions = {
    ids: SESSIONS.ids.concat(['s-new-1']),
    byId: { ...SESSIONS.byId, 's-new-1': { title: '新会话', updatedAt: now, cwd: 'C:/work/hub/plug/new' } },
  }
  const out = model({ ...base, nativeWorkspaces: native, sessions, open: { hub: true, plug: true, 'n-new-1': true } })
  const created = out.rows.find((r) => r.id === 'n-new-1')
  assert.ok(created, '未登记的新工作区也要出现')
  assert.equal(created.depth, 2, '按路径推断父级为 plug')
  assert.ok(out.rows.some((r) => r.sessionId === 's-new-1'))
}

/* ⑩ 路径工具：盘符/家目录不当父级，避免整盘都被挂到 c: 下 */
assert.equal(ctx.stTooBroad('C:/'), true)
assert.equal(ctx.stTooBroad('c:'), true)
assert.equal(ctx.stTooBroad('C:/Users/x'), true)
assert.equal(ctx.stTooBroad('C:/work/hub'), false)
assert.equal(ctx.stInside('C:/work/hub', 'C:/work/hub/plug'), true)
assert.equal(ctx.stInside('C:/work/hub', 'C:/work/hubx'), false, '前缀相同但不是子目录，不能算父子')
assert.equal(ctx.stInside('C:/work/hub', 'C:/work/hub'), false, '自己不算自己的子目录')

/* ⑪ 源码契约 */
{
  assert.ok(source.includes("name: 'sidebar.workspaces', priority: -1"),
    '必须以更小 priority 占住 sidebar.workspaces，否则原生列表仍在渲染')
  assert.ok(source.includes('function SessionTreeBrowser('), '应有会话树组件')
  const block = source.slice(source.indexOf('function SessionTreeBrowser('), source.indexOf('function TaskBoard('))
  assert.ok(!block.includes('role="dialog"') && !block.includes("role: 'dialog'"),
    '侧栏不是模态：写 role="dialog" 会被玻璃插件刷实底')
  for (const cls of ['.dtb-st-head', '.dtb-st-row', '.dtb-st-search', '.dtb-st-session-title']) {
    assert.ok(source.includes(cls), '缺样式 ' + cls)
  }
  assert.ok(source.includes("SESSION_TREE_OPEN_KEY = 'dsh.my-taskboard.sessions.open.v1'"), '收展状态要按工作区 id 持久化')
}

console.log('PASS: 侧栏会话树 —— 层级/归属/搜索/归档/孤儿/持久化 全部符合口径')
