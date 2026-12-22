/* 收起的工作区下面有对话在跑时，运行光效不能整段消失。
 *
 * 真机上报的现象：收起「核心能力」这个工作区之后，中枢到核心能力之间
 * 那条运行光效没了。原因是点亮路径的函数一路上行时要求节点「有坐标」，
 * 而收起恰恰就是把这些节点从 layout 里拿掉、没有坐标了，于是循环第一圈
 * 就退出，连被收起的那颗球（它自己还在画面上）都不点亮。
 *
 * 修法：按收起前的完整父子关系 fullParentOf 上行，只在「确实会画出来」
 * 的节点上打标记。这里把这个纯逻辑抽出来单独验证。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* 从源码里取出真正的 markNeuralRoute 与它的调用段，不另写一份副本——
 * 否则改了源码这里还能通过，测试就白写了。 */
function routeBlock() {
  const start = source.indexOf('var running = brainRunning()')
  /* 锚点只认「calm 的判定语句」，不要连阈值数字一起写死：
   * 降噪阈值是可以调的（调过一次），调一次就让测试挂掉没有意义。 */
  const end = source.indexOf('var calm = drawItems.length >', start)
  assert.ok(start >= 0 && end > start, 'missing the route-marking block')
  return source.slice(start, end)
}
const block = routeBlock()
assert.match(block, /layout\.fullParentOf \|\| layout\.parentOf/, 'route marking walks the pre-collapse tree')
assert.match(block, /if \(layout\.pos\[cursor\]\) neuralActive\[cursor\] = true/, 'only nodes that are actually drawn get marked')

/* 把这段代码放进沙箱跑。sandbox 里只需要 layout、running、satList、neural。 */
function run({ pos, parentOf, fullParentOf, running, satList }) {
  const layout = { pos, parentOf, fullParentOf }
  const c = {
    layout, running, satList: satList || [], neural: true,
    brainRunning: () => running,
    neuralActive: {},
    Object, console
  }
  c.neuralActive = {}
  vm.createContext(c)
  // neuralActive 在块内用 var 声明，跑完从上下文里取回来。
  vm.runInContext(block.replace('var neuralActive = {}', 'neuralActive = {}'), c)
  return c.neuralActive
}

/* 三层树 root → child → grandchild，外加无关的 other。
 * 收起 root 后：只有 root 与 other 有坐标。 */
const tree = () => ({
  parentOf: { root: '', child: 'root', grandchild: 'child', other: '' },
  fullParentOf: { root: '', child: 'root', grandchild: 'child', other: '' }
})
const allPos = { root: {}, child: {}, grandchild: {}, other: {} }
const foldedPos = { root: {}, other: {} }

// —— 没收起时：从 grandchild 一路点亮到 root ——
{
  const t = tree()
  const active = run({ pos: allPos, parentOf: t.parentOf, fullParentOf: t.fullParentOf, running: { grandchild: 1 } })
  assert.ok(active.grandchild && active.child && active.root, 'the whole route lights up when nothing is collapsed')
  assert.ok(!active.other, 'unrelated workspaces stay dark')
}

// —— 收起 root 后：root 自己必须仍然点亮（就是这条线路的终点）——
{
  const t = tree()
  const active = run({ pos: foldedPos, parentOf: { root: '', other: '' }, fullParentOf: t.fullParentOf, running: { grandchild: 1 } })
  assert.ok(active.root, 'the collapsed workspace itself still lights up — this is the reported bug')
  assert.ok(!active.child && !active.grandchild, 'hidden nodes are not marked, they are not drawn anyway')
  assert.ok(!active.other, 'unrelated workspaces stay dark')
}

// —— 收起 child：root 与 child 都该亮，grandchild 不亮 ——
{
  const t = tree()
  const active = run({ pos: { root: {}, child: {}, other: {} }, parentOf: { root: '', child: 'root', other: '' }, fullParentOf: t.fullParentOf, running: { grandchild: 1 } })
  assert.ok(active.root && active.child, 'the visible part of the route lights up')
  assert.ok(!active.grandchild, 'the hidden tail is not marked')
}

// —— 运行的正是被收起的那颗球本身 ——
{
  const t = tree()
  const active = run({ pos: foldedPos, parentOf: { root: '', other: '' }, fullParentOf: t.fullParentOf, running: { root: 1 } })
  assert.ok(active.root, 'a collapsed workspace that is itself running still lights up')
}

// —— 环状父子关系不能死循环 ——
{
  const active = run({ pos: { a: {}, b: {} }, parentOf: { a: 'b', b: 'a' }, fullParentOf: { a: 'b', b: 'a' }, running: { a: 1 } })
  assert.ok(active.a && active.b, 'a parent cycle terminates and marks both ends')
}

// —— 隐藏节点下面的对话在跑，也要点亮到可见祖先 ——
{
  const t = tree()
  const active = run({ pos: foldedPos, parentOf: { root: '', other: '' }, fullParentOf: t.fullParentOf, running: {}, satList: [{ wsId: 'grandchild', running: true, fold: false }] })
  assert.ok(active.root, 'a running conversation under a collapsed node still lights its visible ancestor')
}

console.log('PASS: 收起后运行光效仍在——被收起的节点自己会亮、隐藏的尾巴不画、环状父子不死循环')
