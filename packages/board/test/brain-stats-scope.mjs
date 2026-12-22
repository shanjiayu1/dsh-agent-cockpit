/* 回归：脑图统计函数不能依赖渲染函数里的局部变量。
 * 曾经把 boardColumns 当自由变量用，一点渲染就 ReferenceError → 「任务看板渲染失败」。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const lines = source.split('\n')

function sliceFn(name) {
  const start = source.indexOf('function ' + name + '(')
  assert.ok(start >= 0, '源码里应有 ' + name)
  let p = source.indexOf('{', start), depth = 0, end = -1
  for (let k = p; k < source.length; k++) {
    if (source[k] === '{') depth++
    else if (source[k] === '}') { depth--; if (depth === 0) { end = k; break } }
  }
  assert.ok(end > start, name + ' 应有完整函数体')
  return source.slice(start, end + 1)
}

/* ① 静态约束：两个统计函数体内不得直接裸用 boardColumns */
for (const name of ['brainTaskCounts', 'brainRunning']) {
  const body = sliceFn(name)
  const declaresOwn = /var boardColumns\s*=\s*brainColumns\(\)/.test(body)
  assert.ok(declaresOwn, name + ' 必须自己从 brainColumns() 取列，不能靠外层局部变量')
  const bare = body.replace(/var boardColumns\s*=\s*brainColumns\(\)/, '')
  assert.ok(!/\bboardColumns\b/.test(bare.replace(/boardColumns\[[^\]]*\]|\bboardColumns\.length/g, '')),
    name + ' 里除本地声明外不应再有别的 boardColumns 来源')
}

/* ② 行为验证：用真实结构跑一遍，必须不抛异常且结果正确 */
const ctx = {
  Object, Array, String, Number, Math, JSON, Date, console,
  board: {
    columns: [
      { id: 'todo', cards: [{ id: 'c1', sessionId: 's1', workspaceId: 'w1', title: '任务一' }] },
      { id: 'done', cards: [{ id: 'c2', sessionId: 's2', workspaceId: 'w2', title: '任务二' }, { id: 'c3', workspaceId: 'w1' }] }
    ]
  },
  dismissedCards: { c3: 1700000000000 },
  cardWorkspaceId: (card) => card.workspaceId || '',
  sessionOf: (card, list) => (list && list.byId ? list.byId[card.sessionId] : null),
  sessionList: {
    byId: {
      s1: { sessionId: 's1', running: true, workspaceId: 'w1' },
      s2: { sessionId: 's2', running: false, workspaceId: 'w2' },
      s3: { sessionId: 's3', running: true, workspaceId: 'w3' }
    }
  },
  archivedSet: {},
  brainHiddenSessions: {},
  brainAcpRuns: {},
  brainSessionHasExecution: () => false,
  sessionWorkspaceId: (s) => (s && s.workspaceId) || ''
}
ctx.brainOwner = (summary) => ctx.sessionWorkspaceId(summary)
vm.createContext(ctx)
/* cardDismissed 是 brainColumns 现在的过滤依据，直接从源码里取，
 * 不要在测试里另写一份（否则过滤规则改了这里还能通过）。 */
for (const name of ['cardDismissed', 'brainColumns', 'brainTaskCounts', 'brainRunning']) vm.runInContext(sliceFn(name), ctx)

const cols = ctx.brainColumns()
assert.equal(cols.length, 2, '两个列都应保留')
assert.equal(cols[1].cards.map((c) => c.id).join(','), 'c2', '被 dismiss 的卡不应进入统计列')

const counts = ctx.brainTaskCounts()
assert.ok(counts.w1 >= 1, '手工卡应计入所在工作区')
assert.ok(counts.w2 >= 1, '会话应计入所在工作区')
assert.ok(counts.w3 >= 1, '未建卡的运行会话也要计入')

const running = ctx.brainRunning()
assert.equal(running.w1, 1, 'w1 有一张在跑的卡')
assert.equal(running.w3, 1, 'w3 的会话在跑，要亮运行灯')
assert.ok(!running.w2, '已结束的会话不算运行')

/* ③ 真正的约束：脑图统计函数必须自己声明 boardColumns。
 * 背景：boardColumns 是渲染函数体里算出来的局部量，脑图统计（第 6000 行一带）
 * 隔了上千行，靠 var 提升虽能跑，但一旦渲染函数提前返回就会拿到 undefined，
 * 一点渲染就 TypeError → 「任务看板渲染失败」。所以这两个函数必须自带取数。 */
for (const fn of ['brainTaskCounts', 'brainRunning']) {
  const body = sliceFn(fn)
  assert.match(body, /var boardColumns\s*=\s*brainColumns\(\)/,
    fn + ' 必须自己声明 boardColumns（跨作用域裸用会 ReferenceError）')
}

/* brainColumns() 自身必须能从 board 现算，不依赖任何渲染局部量 */
const colsBody = sliceFn('brainColumns')
assert.match(colsBody, /board && Array\.isArray\(board\.columns\)/, 'brainColumns 必须从 board 现算')
assert.doesNotMatch(colsBody, /rawColumns|autoCards|selectedWs|hideArchived/,
  'brainColumns 不能依赖渲染函数里的局部变量')

console.log('PASS: 脑图统计函数自带取数、不再依赖渲染局部变量，且计数与运行灯结果正确')
