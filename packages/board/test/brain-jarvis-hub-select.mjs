/* 贾维斯界面外圈轨道锁定总网 + 选择器切换对齐「已执行任务」点击效果：
 *   ① 贾维斯二轨工作区与伴生对话始终取 hubProbe（总网全量），不随 2D 子网筛选收缩；
 *   ② 在贾维斯界面点选工作区时，不切子网，而是高亮该工作区最近运行/更新的会话，
 *      并同步切换会话详情页、回复详情页（ensureBrainWorkbench + setBrainPick + setBrainPickSession + setBrainReplyOpen）；
 *   ③ 选中工作区置 selected 标记，即使后台有其他运行中工作区也优先转到正面；
 *   ④ 贾维斯选择器里「其他工作区」可展开，方便直接定位外圈独立项目。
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
vm.runInContext(method('brainPickLatestWorkspaceSession'), c)
vm.runInContext(method('brainFocusTreeRows'), c)

/* —— ① brainPickLatestWorkspaceSession：优先直属运行中 → 直属最近更新 → 子树最近会话 —— */
{
  const kids = {
    core: ['plugin'],
    plugin: ['cockpit'],
    emptyRoot: ['emptyChild'],
    emptyChild: []
  }
  const catalog = {
    phase: 'ready',
    ids: ['s-run', 's-newer-idle', 's-arch', 's-cockpit-old', 's-cockpit-run'],
    byId: {
      's-run': { id: 's-run', title: '运行中直属会话', updatedAt: 1000, running: true, registeredWorkspaceId: 'plugin' },
      's-newer-idle': { id: 's-newer-idle', title: '较新空闲会话', updatedAt: 5000, running: false, registeredWorkspaceId: 'plugin' },
      's-arch': { id: 's-arch', title: '已归档会话', updatedAt: 9999, running: true, registeredWorkspaceId: 'plugin' },
      's-cockpit-old': { id: 's-cockpit-old', title: '子项目旧会话', updatedAt: 2000, registeredWorkspaceId: 'cockpit' },
      's-cockpit-run': { id: 's-cockpit-run', title: '子项目运行中', updatedAt: 1500, registeredWorkspaceId: 'cockpit' }
    }
  }
  const ownerOf = (s) => s.registeredWorkspaceId || ''
  const hasExecOf = () => true
  const acpRuns = { 's-cockpit-run': { running: true } }

  /* 1) 有直属运行中会话：优先选中运行中（压过更新的空闲会话，且忽略已归档） */
  const pickDirectRun = c.brainPickLatestWorkspaceSession('plugin', kids, catalog, { 's-arch': true }, ownerOf, hasExecOf, acpRuns)
  assert.deepEqual(Object.assign({}, pickDirectRun), { workspaceId: 'plugin', sessionId: 's-run' })

  /* 2) 直属会话均空闲：按最近更新时间倒序取最新 */
  const catalogIdle = {
    phase: 'ready',
    ids: ['s-newer-idle', 's-cockpit-old'],
    byId: {
      's-newer-idle': { id: 's-newer-idle', title: '较新空闲会话', updatedAt: 5000, registeredWorkspaceId: 'plugin' },
      's-cockpit-old': { id: 's-cockpit-old', title: '较旧会话', updatedAt: 2000, registeredWorkspaceId: 'plugin' }
    }
  }
  const pickDirectIdle = c.brainPickLatestWorkspaceSession('plugin', kids, catalogIdle, {}, ownerOf, hasExecOf, {})
  assert.deepEqual(Object.assign({}, pickDirectIdle), { workspaceId: 'plugin', sessionId: 's-newer-idle' })

  /* 3) 父工作区本身无直属活跃会话：绝不跳到子工作区，返回该工作区自身 + 空 sessionId，
   *    从而在贾维斯高亮该工作区本身，并把左上「会话详情」替换为「工作区详情」。 */
  const pickParentNoDirect = c.brainPickLatestWorkspaceSession('core', kids, catalog, { 's-arch': true }, ownerOf, hasExecOf, acpRuns)
  assert.deepEqual(Object.assign({}, pickParentNoDirect), { workspaceId: 'core', sessionId: '' },
    '无直属活跃会话的父工作区必须留在自身，不跳转到子工作区')

  /* 4) 空工作区（无任何会话）：仍返回该工作区 id、sessionId 为空 */
  const pickEmpty = c.brainPickLatestWorkspaceSession('emptyRoot', kids, catalog, {}, ownerOf, hasExecOf, {})
  assert.deepEqual(Object.assign({}, pickEmpty), { workspaceId: 'emptyRoot', sessionId: '' })
}

/* —— ② brainFocusTreeRows 在 expandOtherGroup=true 时展开「其他工作区」供贾维斯直达外圈项目 —— */
{
  const rows = c.brainFocusTreeRows({
    rootIds: ['core', '__other_projects__'],
    kids: { core: [] },
    parentOf: {},
    labelOf: (id) => (id === '__other_projects__' ? '其他工作区' : id),
    countOf: (id) => (id === '__other_projects__' ? 2 : 0),
    outerIds: ['Daozai', 'Videos'],
    showOthers: true,
    otherGroupId: '__other_projects__',
    focusRootNow: 'Daozai',
    expanded: {},
    query: '',
    runningOf: {},
    totalCount: 3,
    expandOtherGroup: true
  })
  const otherRow = rows.find((r) => r.id === '__other_projects__')
  assert.equal(otherRow.hasChildren, true, '贾维斯模式下「其他工作区」可展开')
  assert.equal(otherRow.expanded, true, '当前定位到外圈项目时自动展开「其他工作区」')
  assert.ok(rows.some((r) => r.id === 'Daozai' && r.depth === 1), '展开后可直接选中具体外圈工作区')
}

/* —— ③ 源码护栏：贾维斯外圈锁定总网 + 切换行为对齐「已执行任务」 —— */
assert.match(source, /var jFullItems = \(hubProbe && Array\.isArray\(hubProbe\.items\) && hubProbe\.items\.length\) \? hubProbe\.items : drawItems/,
  '贾维斯二轨工作区必须固定取总网 hubProbe.items')
assert.match(source, /var jFullSessions = \(hubProbe && Array\.isArray\(hubProbe\.sessions\)\) \? hubProbe\.sessions : satList/,
  '贾维斯伴生对话必须固定取总网 hubProbe.sessions')

const jSelBlock = source.slice(
  source.indexOf('function selectJarvisFocusTarget(id)'),
  source.indexOf('function handleFocusPick(id)')
)
assert.ok(jSelBlock.length > 80, '应能定位 selectJarvisFocusTarget')
assert.doesNotMatch(jSelBlock, /focusBrainRoot\(/, '贾维斯切换工作区绝不切子网')
assert.match(jSelBlock, /brainPickLatestWorkspaceSession\(/, '取工作区最近运行的会话')
assert.match(jSelBlock, /ensureBrainWorkbench\(\)/, '与已执行任务一致：确保展开左右详情工作台')
assert.match(jSelBlock, /setBrainPick\(id\)/, '始终选中当前点选的工作区本身')
assert.match(jSelBlock, /if \(picked\.sessionId\) \{\s*setBrainPickSession\(picked\.sessionId\)\s*setBrainReplyOpen\(true\)/, '有活跃会话时切换会话详情与回复详情')
assert.match(jSelBlock, /setBrainPickSession\(''\)/, '无活跃会话时清空会话选中态，让左上详情切换为「工作区详情」')
assert.match(source, /if \(jSelectedWs && !jWsMap\[jSelectedWs\]\)/, '所选无会话工作区即使未在初始轨道表里也要补挂高亮')
assert.match(source, /\(prefLabels \|\| ws\.selected\) && ws\.active/, '显式选中的工作区始终显示名称标签')

/* —— ④ JarvisCoreCanvas 优先把显式选中的工作区转到正面 —— */
assert.match(source, /if \(selWsIdx >= 0\) firstActWsIdx = selWsIdx/, '选中工作区优先于后台运行项转正')
assert.match(source, /if \(selWsKey && selWsKey !== prevSelWsSig\) wsManualHold = 0/, '切换选中工作区时立刻解除手动悬停延迟并转正')

console.log('PASS: 贾维斯外圈锁定总网 + 工作区切换高亮最近会话并联动详情/回复页全部通过')
