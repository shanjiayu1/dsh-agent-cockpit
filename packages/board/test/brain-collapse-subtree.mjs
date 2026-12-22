/* 双击工作区收起 / 展开它后面的整棵子树。
 *
 * 语义：双击一个工作区，把它后面的所有线路（子工作区、孙工作区……以及挂在
 * 这些节点上的对话卡片）从画面上收起来，只留它自己当入口；再双击还原。
 * 这里守住四件事：
 *   1. 收起的是整棵子树，不是一层；被收起的根自己必须留着
 *   2. 叶子星球没有后续可收，双击不能把画面弄空
 *   3. 收起只影响绘图，不动中枢里记录的真实父子关系
 *   4. 已归档的分支不会因为「收起」而复活，收起集合里陈旧的键也不报错
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* brainLayout 内部有缩进更深的闭合行，按「6 空格 } 换行」找结尾会截断，
 * 这里改用花括号配对，取到函数真正闭合的位置。 */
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

const c = { Math, JSON, Object, Array, String, Number, isFinite }
vm.createContext(c)
/* brainLayout 在组件内（6 空格缩进），它依赖的几个辅助函数在模块级（4 空格）。
 * 两者都要抽进来，否则沙箱里跑不起来。 */
for (const name of ['brainVisibleParents', 'brainArchiveMask', 'reconcileBrainWorkspaceArchives', 'brainConversationCatalog', 'brainTooBroad', 'brainKey', 'brainInside', 'brainDescendantCount']) {
  vm.runInContext(method(name, '    '), c)
}
/* brainOwner 依赖 sessionWorkspaceId（后者要用 claims、ownerOf、路径归一化一整套）。
 * 这个用例只关心「卡片挂在哪个工作区」，而每个 summary 都已经带了
 * registeredWorkspaceId，直接按它取归属即可，不必把整条链路搬进沙箱。 */
c.brainOwner = summary => (summary && summary.registeredWorkspaceId) || ''
vm.runInContext(method('brainLayout'), c)

/* 一棵三层的树：root → child → grandchild，另外挂一个无关的 other。
 * root 名下有 1 个对话，grandchild 名下也有 1 个，收起 root 时两张卡片都该消失。 */
function makeTree() {
  Object.assign(c, {
    archivedSet: {},
    archivedIds: [],
    brainSessionHasExecution: () => true,
    brainSkin: 'radial3d',
    workspaces: [
      { workspaceId: 'root', title: '根', path: 'D:/tree/root', managed: true },
      { workspaceId: 'child', title: '子', path: 'D:/tree/root/child', managed: true, parentWorkspaceId: 'root' },
      { workspaceId: 'grandchild', title: '孙', path: 'D:/tree/root/child/grand', managed: true, parentWorkspaceId: 'child' },
      { workspaceId: 'other', title: '无关', path: 'D:/tree/other', managed: true }
    ],
    wsTitle: {}, brainAliases: {}, brainAliasKey: x => x, localParents: {},
    brainArchives: {}, brainHiddenSessions: {}, brainAcpRuns: {},
    brainTooBroad: () => false, brainInside: (a, b) => a !== b && a.startsWith(b + '/'), brainKey: x => x,
    sessionList: {
      phase: 'ready',
      ids: ['s-root', 's-grand'],
      byId: {
        's-root': { id: 's-root', title: '根的对话', cwd: 'D:/tree/root', updatedAt: 1, registeredWorkspaceId: 'root' },
        's-grand': { id: 's-grand', title: '孙的对话', cwd: 'D:/tree/root/child/grand', updatedAt: 2, registeredWorkspaceId: 'grandchild' }
      }
    }
  })
}

makeTree()
const ids = scene => Array.from(scene.items, n => n.id).sort()
const satIds = scene => Array.from(scene.sessions || [], s => s.id).sort()

// —— 基线：什么都没收起 ——
let scene = c.brainLayout(true, {})
assert.deepEqual(ids(scene), ['child', 'grandchild', 'other', 'root'], 'without collapsing the whole tree renders')
assert.deepEqual(satIds(scene), ['s-grand', 's-root'], 'both dialogue cards render')

// —— 收起 root：整棵子树消失，root 自己（连同它自己的对话）留下 ——
scene = c.brainLayout(true, { root: 1 })
assert.deepEqual(ids(scene), ['other', 'root'], 'collapsing hides the whole subtree, not just one level')
assert.deepEqual(satIds(scene), ['s-root'], 'the collapsed root keeps its own cards; the hidden subtree loses theirs')

// —— 收起 child：只收 child 那一段，root 与 other 不动 ——
scene = c.brainLayout(true, { child: 1 })
assert.deepEqual(ids(scene), ['child', 'other', 'root'], 'collapsing a middle node keeps its ancestors')
assert.deepEqual(satIds(scene), ['s-root'], 'the collapsed subtree loses its cards, the rest keep theirs')

// —— 叶子星球没有后续可收 ——
scene = c.brainLayout(true, { other: 1 })
assert.deepEqual(ids(scene), ['child', 'grandchild', 'other', 'root'], 'collapsing a leaf changes nothing')

// —— 两个根同时收起 ——
scene = c.brainLayout(true, { root: 1, other: 1 })
assert.deepEqual(ids(scene), ['other', 'root'], 'several collapsed roots are all honoured')

// —— 收起只影响绘图，不改真实父子关系 ——
const before = c.brainLayout(true, {})
scene = c.brainLayout(true, { root: 1 })
assert.equal(before.parentOf.grandchild, 'child', 'the stored parent is unchanged')
assert.equal(scene.parentOf.root, '', 'root stays a root')
assert.equal(c.workspaces.find(w => w.workspaceId === 'grandchild').parentWorkspaceId, 'child', 'hub parent untouched')

// —— 陈旧键：收起一个已不存在的工作区，不报错也不影响画面 ——
scene = c.brainLayout(true, { 'deleted-workspace': 1 })
assert.deepEqual(ids(scene), ['child', 'grandchild', 'other', 'root'], 'a stale collapsed key is harmless')

// —— 已归档的分支不会因为收起而复活 ——
Object.assign(c, { brainArchives: { root: { title: '根', path: 'D:/tree/root' } } })
scene = c.brainLayout(true, {})
assert.deepEqual(ids(scene), ['other'], 'the archived subtree stays archived')
scene = c.brainLayout(true, { other: 1 })
assert.deepEqual(ids(scene), ['other'], 'collapsing an unrelated node does not resurrect the archive')

// —— 子孙计数：双击提示要用它 ——
makeTree()
const plain = c.brainLayout(true, {})
assert.equal(c.brainDescendantCount(plain.parentOf, 'root'), 2, 'root has two descendants')
assert.equal(c.brainDescendantCount(plain.parentOf, 'child'), 1, 'child has one descendant')
assert.equal(c.brainDescendantCount(plain.parentOf, 'grandchild'), 0, 'a leaf has none')

/* —— 收起之后仍然算得出后续节点数，否则展开永远点不动 ——
 * 这是真机上报过的 bug：收起后 parentOf 里已经没有子孙，双击时按它算
 * 得到 0，代码判定「没有后续可收」直接 return，于是收起就再也展不开。
 * 子孙数必须查 fullParentOf（收起前的完整父子关系）。 */
makeTree()
const folded = c.brainLayout(true, { root: 1 })
assert.deepEqual(ids(folded), ['other', 'root'], 'root is collapsed')
assert.equal(c.brainDescendantCount(folded.parentOf, 'root'), 0, 'parentOf really has lost the subtree')
assert.equal(c.brainDescendantCount(folded.fullParentOf, 'root'), 2, 'fullParentOf still knows the two descendants')
assert.equal(c.brainDescendantCount(folded.fullParentOf, 'child'), 1, 'and the nested one too')
// 收起状态下展开：清掉键之后子树必须原样回来。
const reopened = c.brainLayout(true, {})
assert.deepEqual(ids(reopened), ['child', 'grandchild', 'other', 'root'], 'clearing the key brings the whole subtree back')
assert.deepEqual(satIds(reopened), ['s-grand', 's-root'], 'and the cards come back with it')

// —— 收起与展开往返多次不漂移 ——
makeTree()
for (let round = 0; round < 3; round++) {
  const shut = c.brainLayout(true, { root: 1 })
  assert.deepEqual(ids(shut), ['other', 'root'], 'round ' + round + ': collapsed state is stable')
  assert.equal(c.brainDescendantCount(shut.fullParentOf, 'root'), 2, 'round ' + round + ': still expandable')
  const open = c.brainLayout(true, {})
  assert.deepEqual(ids(open), ['child', 'grandchild', 'other', 'root'], 'round ' + round + ': expanded state is stable')
}

// —— 默认不收起：不传第二个参数时行为和以前完全一样 ——
makeTree()
assert.deepEqual(ids(c.brainLayout(true)), ['child', 'grandchild', 'other', 'root'], 'omitting the collapse map keeps every node')

console.log('PASS: 双击收起 / 展开整棵子树——多层一起收、叶子无副作用、真实父子关系不动、陈旧键与归档互不干扰')
