/* 中枢的两个整图开关：
 *   ① 双击中枢 → 收起整张图（工作区、对话、连线全收，只留中枢一个点）
 *   ② 右键中枢 → 只画「今天跑过的工作区」，其余暂时不画
 *
 * 两者都通过 brainLayout 的第三个参数 keepOnly 实现，这里守住三件事：
 *   1. keepOnly 传 null/undefined = 不过滤（关掉开关时必须回到原样）
 *   2. keepOnly 传 {} = 一个都不留（中枢双击收起用这个语义）
 *   3. 传了具体集合时，被保留节点在树上的所有祖先也必须留下，
 *      否则子工作区会失去挂靠点、缩进层级跳掉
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

const c = { Math, JSON, Object, Array, String, Number, isFinite }
vm.createContext(c)
for (const name of ['brainVisibleParents', 'brainArchiveMask', 'reconcileBrainWorkspaceArchives', 'brainConversationCatalog', 'brainTooBroad', 'brainKey', 'brainInside', 'brainDescendantCount']) {
  vm.runInContext(method(name, '    '), c)
}
c.brainOwner = summary => (summary && summary.registeredWorkspaceId) || ''
vm.runInContext(method('brainLayout'), c)

/* 三层树：root → child → grandchild，另挂一个无关的 other。
 * 每个工作区各挂一个对话，用来验证「留下的节点才画它自己的对话」。 */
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
    ids: ['s-root', 's-child', 's-grand', 's-other'],
    byId: {
      's-root': { id: 's-root', title: '根的对话', cwd: 'D:/tree/root', updatedAt: 1, registeredWorkspaceId: 'root' },
      's-child': { id: 's-child', title: '子的对话', cwd: 'D:/tree/root/child', updatedAt: 2, registeredWorkspaceId: 'child' },
      's-grand': { id: 's-grand', title: '孙的对话', cwd: 'D:/tree/root/child/grand', updatedAt: 3, registeredWorkspaceId: 'grandchild' },
      's-other': { id: 's-other', title: '无关的对话', cwd: 'D:/tree/other', updatedAt: 4, registeredWorkspaceId: 'other' }
    }
  }
})

const ids = scene => Array.from(scene.items, n => n.id).sort()
const satIds = scene => Array.from(scene.sessions || [], s => s.id).sort()

// —— ① 不过滤：第三个参数省略 / 传 null，都必须保持原样 ——
assert.deepEqual(ids(c.brainLayout(true, {})), ['child', 'grandchild', 'other', 'root'],
  'omitting keepOnly keeps every node')
assert.deepEqual(ids(c.brainLayout(true, {}, null)), ['child', 'grandchild', 'other', 'root'],
  'keepOnly = null must not filter anything')
assert.deepEqual(satIds(c.brainLayout(true, {}, null)), ['s-child', 's-grand', 's-other', 's-root'],
  'keepOnly = null keeps every conversation')

// —— ② 空集合 = 一个都不留（中枢收起整张图） ——
let scene = c.brainLayout(true, {}, {})
assert.deepEqual(ids(scene), [], 'empty keepOnly collapses the whole graph')
assert.deepEqual(satIds(scene), [], 'empty keepOnly also hides every conversation')

// —— ③ 只留 child：child 自己 + 它的祖先 root，grandchild 与 other 消失 ——
scene = c.brainLayout(true, {}, { child: 1 })
assert.deepEqual(ids(scene), ['child', 'root'],
  'keeping a node also keeps its ancestor so the tree never loses its parent')
assert.deepEqual(satIds(scene), ['s-child', 's-root'],
  'only the kept workspaces draw their own conversations')

// —— ④ 只留最深层的孙：整条祖先链（root / child / grandchild）都要留下 ——
scene = c.brainLayout(true, {}, { grandchild: 1 })
assert.deepEqual(ids(scene), ['child', 'grandchild', 'root'],
  'keeping a deep node keeps the whole ancestor chain')
assert.deepEqual(satIds(scene), ['s-child', 's-grand', 's-root'],
  'every kept workspace keeps its conversation')

// —— ⑤ 留下无关分支：它自己是顶层，没有祖先要补 ——
scene = c.brainLayout(true, {}, { other: 1 })
assert.deepEqual(ids(scene), ['other'], 'keeping a root-level node keeps only itself')
assert.deepEqual(satIds(scene), ['s-other'], 'and only its own conversation')

// —— ⑥ 多个工作区混着留 ——
scene = c.brainLayout(true, {}, { grandchild: 1, other: 1 })
assert.deepEqual(ids(scene), ['child', 'grandchild', 'other', 'root'],
  'multiple kept branches union their ancestor chains')
assert.deepEqual(satIds(scene), ['s-child', 's-grand', 's-other', 's-root'],
  'every visible workspace draws its conversation')

// —— ⑦ 与收起同时生效：收起 root 后，即使只保留孙，也只有 root 自己留下 ——
/* 收起保留「被收的那个根」本身，只藏它后面的子树；keepOnly 又只留了孙，
 * 孙在 root 的收起集合里，所以最后剩下 root 一个。 */
assert.deepEqual(ids(c.brainLayout(true, { root: 1 }, { grandchild: 1 })), ['root'],
  'a collapsed root itself stays visible; its hidden subtree stays hidden even if it is on the keep list')

// —— ⑧ 与归档同时生效：归档会带走整棵子树，被保留的节点不会因此复活 ——
c.brainArchives = { child: { at: 1, title: '子' } }
assert.deepEqual(ids(c.brainLayout(true, {}, { grandchild: 1 })), [],
  'archiving an ancestor keeps its whole subtree archived, even when a node inside it is on the keep list')
/* 归档一条无关分支不影响另一条被保留的分支。 */
c.brainArchives = { other: { at: 1, title: '无关' } }
scene = c.brainLayout(true, {}, { grandchild: 1, other: 1 })
assert.deepEqual(ids(scene), ['child', 'grandchild', 'root'],
  'an archived unrelated branch does not affect the kept branch')
c.brainArchives = {}

// —— ⑨ 集合里带空键不该把图清空逻辑带歪 ——
scene = c.brainLayout(true, {}, { '': 1, child: 1 })
assert.deepEqual(ids(scene), ['child', 'root'], 'an empty id in the keep set is ignored')

console.log('PASS: 中枢收起 / 只看今天跑过的工作区 —— keepOnly 语义与祖先保留规则正确')