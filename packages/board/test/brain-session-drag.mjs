/* 会话卡片「点一下看详情」不能被判成拖动：
 * 按下只记起点，指针走出 SESSION_DRAG_SLOP 才算拖动；
 * 运行中的会话按下不弹提示、不进入拖拽形态，只有真的拖动了才提示「结束后再迁移」。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

// —— 取出真实的拖拽实现：常量 + down/dropTarget/move/up 四个函数 ——
const from = source.indexOf('var SESSION_DRAG_SLOP')
assert.ok(from > 0, 'drag slop constant is missing')
const to = source.indexOf('function moveSession(')
assert.ok(to > from, 'moveSession anchor is missing')
const slice = source.slice(from, to)
for (const name of ['sessionPointerDown', 'sessionPointerMove', 'sessionPointerUp', 'sessionDropTarget']) {
  assert.ok(slice.includes('function ' + name + '('), 'slice is missing ' + name)
}

function makeHarness() {
  const notices = []
  const moves = []
  const views = []
  const sandbox = {
    window: { addEventListener() {}, removeEventListener() {} },
    document: { elementFromPoint: () => null, elementsFromPoint: () => [] },
    Math,
    setNotice: m => notices.push(m),
    setSessionDragView: v => views.push(v),
    moveSession: (id, f, t) => moves.push([id, f, t]),
    sessionDragRef: { current: null },
    sessionSkipClick: { current: false },
    sessionMoveBusy: false,
    brainRef: { current: null }
  }
  vm.createContext(sandbox)
  vm.runInContext(slice, sandbox)
  // 每个手势都要一个能捕获指针的元素。
  const element = {
    setPointerCapture() {},
    releasePointerCapture() {},
    hasPointerCapture: () => false
  }
  const down = (sat, x = 100, y = 100) => sandbox.sessionPointerDown({
    stopPropagation() {}, preventDefault() {}, button: 0, pointerId: 1, clientX: x, clientY: y, currentTarget: element
  }, sat)
  const move = (x, y) => sandbox.sessionPointerMove({ stopPropagation() {}, pointerId: 1, clientX: x, clientY: y })
  const up = (x, y, cancelled = false) => sandbox.sessionPointerUp({ stopPropagation() {}, pointerId: 1, clientX: x, clientY: y }, cancelled)
  return { sandbox, notices, moves, views, down, move, up }
}

const running = { id: 'sess-run', wsId: 'ws-a', running: true }
const idle = { id: 'sess-idle', wsId: 'ws-a', running: false }

// ① 按下就松手（原地点击）——运行中的会话：不提示、不拖、点击照常生效。
{
  const t = makeHarness()
  t.down(running); t.up(100, 100)
  assert.equal(t.notices.length, 0, 'a plain click must not warn about a running session')
  assert.equal(t.sandbox.sessionSkipClick.current, false, 'a plain click must still reach the click handler')
  assert.equal(t.sandbox.sessionDragRef.current, null, 'the gesture ends on pointerup')
}

// ② 手抖几个像素也算点击——这是「太敏感」的主要来源。
for (const jitter of [1, 3, 5, 7, 9]) {
  const t = makeHarness()
  t.down(running)
  t.move(100 + jitter, 100)
  assert.equal(t.views.length, 0, 'no drag ghost for ' + jitter + 'px of jitter')
  t.up(100 + jitter, 100)
  assert.equal(t.notices.length, 0, jitter + 'px of jitter must not be treated as a drag')
  assert.equal(t.sandbox.sessionSkipClick.current, false, jitter + 'px of jitter must keep the click')
}
// 斜向抖同样不算。
{
  const t = makeHarness()
  t.down(running); t.move(107, 106)
  assert.equal(t.views.length, 0, 'diagonal jitter below the slop is still a click')
  t.up(107, 106)
  assert.equal(t.notices.length, 0, 'diagonal jitter below the slop is still a click')
  assert.equal(t.sandbox.sessionSkipClick.current, false)
}

// ③ 真的拖动了运行中的会话：这时才提示，并且不吃掉点击以外的行为（不迁移）。
{
  const t = makeHarness()
  t.down(running)
  t.move(160, 100)
  assert.equal(t.views.length, 0, 'a running session never enters the drag ghost state')
  t.up(160, 100)
  assert.deepEqual(t.notices, ['会话正在运行，结束后再迁移'], 'the warning appears only after a real drag')
  assert.equal(t.moves.length, 0, 'a running session is never migrated')
  assert.equal(t.sandbox.sessionSkipClick.current, true, 'a real drag swallows the click')
}

// ④ 已结束的会话：小抖动仍是点击，真拖动才迁移。
{
  const t = makeHarness()
  t.down(idle); t.move(104, 102); t.up(104, 102)
  assert.equal(t.moves.length, 0, 'jitter must not migrate the session')
  assert.equal(t.sandbox.sessionSkipClick.current, false, 'jitter keeps the click')
}
{
  const t = makeHarness()
  t.down(idle)
  t.move(160, 100)
  assert.ok(t.views.length > 0, 'a real drag shows the ghost')
  t.sandbox.document.elementFromPoint = () => ({ closest: () => null })
  t.up(160, 100)
  assert.equal(t.sandbox.sessionSkipClick.current, true, 'a real drag swallows the click')
}

// ⑤ 阈值就是常量本身，不写死在判断里。
assert.match(slice, /var SESSION_DRAG_SLOP = 10/, 'the slop is a named constant')
assert.equal((slice.match(/SESSION_DRAG_SLOP/g) || []).length >= 3, true, 'both move and up compare against the same constant')
assert.doesNotMatch(slice, /Math\.hypot\([^)]*\)\s*>\s*7/, 'the old 7px threshold is gone')

// ⑥ 按下阶段不再因为 running 提前退出、也不弹提示。
const downBody = slice.slice(slice.indexOf('function sessionPointerDown('), slice.indexOf('function sessionDropTarget('))
assert.doesNotMatch(downBody, /if\s*\(\s*sat\.running\s*\)/, 'pointerdown must not reject a running session')
assert.doesNotMatch(downBody, /setNotice/, 'pointerdown must not warn')
assert.match(downBody, /running: !!sat\.running/, 'the running flag is remembered for later')
assert.match(downBody, /blocked: false/, 'the gesture starts unblocked')

// ⑦ 实际命中目标后同步来源、目标和画布内提示位置；松手才提交迁移。
{
  const t = makeHarness()
  const target = { closest: selector => selector === '[data-workspace-drop]' ? target : null, getAttribute: () => 'ws-b' }
  t.sandbox.brainRef.current = { contains: () => true, getBoundingClientRect: () => ({left:20,top:30}) }
  t.sandbox.document.elementFromPoint = () => target
  t.sandbox.document.elementsFromPoint = () => [target]
  t.down({...idle,title:'示例会话'})
  t.move(180,160)
  const preview = t.views.at(-1)
  assert.equal(preview.from,'ws-a');assert.equal(preview.target,'ws-b')
  assert.equal(preview.title,'示例会话');assert.equal(preview.x,160);assert.equal(preview.y,130)
  assert.equal(t.moves.length,0,'hover feedback does not commit a migration')
  const assignment=source.split('\n').find(line=>line.includes('var dropActive ='))
  const visual={node:{id:'ws-b'},workspaceDragView:null,sessionDragView:preview}
  vm.runInNewContext(assignment,visual)
  assert.equal(visual.dropActive,true,'conversation drag activates the same target marker as workspace drag')
  visual.node.id='ws-a';visual.sessionDragView={...preview,target:'ws-a'}
  vm.runInNewContext(assignment,visual)
  assert.equal(visual.dropActive,false,'the original workspace is not highlighted as a new destination')
  t.up(180,160)
  assert.deepEqual(t.moves,[['sess-idle','ws-a','ws-b']])
  assert.equal(t.views.at(-1),null,'release removes the preview')
}
console.log('PASS: click/drag separation, running guard, destination marker, named migration preview, relative positioning and commit on release')
