/* 编辑待执行任务后，界面必须真的变。
 *
 * 起因（2026-12-03 实测）：用户编辑定时任务、点确定，列表还是原话。
 * 原因是编辑分支只 patch 了 title / scheduleAt / mode / model，**没写 history**；
 * 而「待执行」列表显示的是 history 最后一条（真正会被 buildPrompt 送进会话的那条），
 * 编辑框回填的也是它——所以改了等于没改。
 *
 * 这里把真实的 submitBrainNewTask + patchCard + newHistoryEntry 装进沙箱跑一遍，
 * 断言：保存后 history 多一条、内容是新写的、列表取到新内容。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '      ') {
  const at = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(at > 0, 'missing function ' + name)
  const end = source.indexOf('\n' + indent + '}\n', at)
  return source.slice(at, end + indent.length + 3)
}

/* —— 组装沙箱：真实的 patchCard / newHistoryEntry / moveCard 等纯函数 —— */
const c = {
  Promise, String, Number, Object, Array, Math, Date, JSON, console,
  boardRef: { current: null },
  hubState: { mode: 'hub', tasks: {} },
  pendingFor: () => [],
  setBrainNewTask() {},
  notices: [],
  setNotice(v) { c.notices.push(String(v)) },
  calls: [],
  hubFetch(url, opts) { c.calls.push([url, opts]); return Promise.resolve({ ok: true }) },
  findCardById(id) { return c.findIn(c.boardRef.current, id) },
  findIn(board, id) {
    for (const col of board.columns) for (const card of col.cards) if (card.id === id) return card
    return null
  }
}

/* 真实的板操作与 history 构造都从 client.js 里抠出来，避免测试自己实现一套。 */
vm.createContext(c)
vm.runInContext([
  method('patchCard', '    '),
  method('newHistoryEntry', '    '),
  method('findCardByIdIn'),
  method('submitBrainNewTask')
].join('\n'), c)

/* —— 一张「待执行」卡：有原始需求，定了时间 —— */
const card = {
  id: 'c1', title: '原任务', note: '', workspaceId: 'ws1', sessionId: '',
  mode: '', modelProvider: '', modelId: '', modelEffort: '', acpAgent: '',
  launchedAt: 0, launchError: '', scheduleAt: 1770000000000,
  history: [{ id: 'h1', kind: 'task', text: '原来的需求内容', at: 1, error: '' }]
}
c.boardRef.current = { version: 1, columns: [{ id: 'todo', title: '待办', cards: [card] }] }
c.hubState.tasks.c1 = { taskId: 'T-abc', revision: 3, state: 'queued' }

/* commit 走真实 patchCard 链路：和组件里的 commit 一样把结果写回 boardRef。 */
let committed = null
c.commit = function (next) {
  const value = typeof next === 'function' ? next(c.boardRef.current) : next
  committed = value
  c.boardRef.current = value
}

/* —— 执行一次「编辑并保存」 —— */
c.brainNewTask = {
  editingId: 'c1',
  editingLaunchedAt: 0,
  editingBaseText: '原来的需求内容',
  followUpSessionId: '',
  workspaceId: 'ws1', workspaceTitle: '工作区',
  text: '改完以后的新需求',
  mode: '', model: '', effort: '', agent: '',
  scheduleAt: 1770000000000,
  busy: false
}
c.submitBrainNewTask({ preventDefault() {} })

const saved = c.findIn(committed, 'c1')
assert.ok(saved, '卡片还在板上')

/* —— ① history 真的多了一条，内容是新写的 —— */
assert.equal(saved.history.length, 2, '保存后 history 应该多一条需求')
assert.equal(saved.history[1].text, '改完以后的新需求', '新需求内容正确')
assert.equal(saved.history[0].text, '原来的需求内容', '旧需求保留，不覆盖')

/* —— ② 列表显示口径（history 最后一条）= 新内容 —— */
const shown = String(saved.history[saved.history.length - 1].text || '').trim()
assert.equal(shown, '改完以后的新需求', '待执行列表会显示改后的内容')

/* —— ③ 标题也同步了 —— */
assert.equal(saved.title, '改完以后的新需求', 'title 跟着更新')
assert.equal(saved.scheduleAt, 1770000000000, '时间保持原样')

/* —— ④ 没跑过的定时卡：本地改完即可，不要打 /append（它会改状态、提前排队） —— */
const appendCalls = c.calls.filter(([url]) => String(url).indexOf('/append') >= 0)
assert.equal(appendCalls.length, 0, '没启动过的定时卡不向中枢追加需求')

/* —— ⑤ 跑过的卡：用中枢 taskId 追加，不是本地卡 id —— */
c.calls.length = 0
committed = null
c.brainNewTask = Object.assign({}, c.brainNewTask, {
  editingLaunchedAt: 1770000000000,
  text: '再改一版内容',
  editingBaseText: '改完以后的新需求'
})
c.submitBrainNewTask({ preventDefault() {} })
const appendCalls2 = c.calls.filter(([url]) => String(url).indexOf('/append') >= 0)
assert.equal(appendCalls2.length, 1, '跑过的卡向中枢追加一次')
assert.match(String(appendCalls2[0][0]), /\/tasks\/T-abc\/append/, '用的是中枢 taskId')
assert.doesNotMatch(String(appendCalls2[0][0]), /\/tasks\/c1\/append/, '不能拿本地卡 id 当 taskId')
assert.equal(appendCalls2[0][1].body.text, '再改一版内容', '中枢记的是新内容')

/* —— ⑥ 内容没改时不要堆重复需求 —— */
c.calls.length = 0
committed = null
c.brainNewTask = Object.assign({}, c.brainNewTask, { text: '再改一版内容', editingBaseText: '再改一版内容' })
c.submitBrainNewTask({ preventDefault() {} })
const again = c.findIn(committed, 'c1')
assert.equal(again.history.length, 3, '内容没变就不再加需求')
assert.equal(c.calls.filter(([url]) => String(url).indexOf('/append') >= 0).length, 0, '内容没变就不打中枢')

console.log('PASS: 编辑待执行任务后 history 真的追加，列表立刻显示新内容；没跑过的卡不动中枢状态')