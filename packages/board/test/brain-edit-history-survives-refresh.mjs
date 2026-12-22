/* 中枢刷新不能冲掉本地刚改的那一版需求。
 *
 * 2026-12-09 用户实测：编辑一张待执行任务，改完保存，再点「编辑」发现
 * 输入框里只剩标题（正文没了）。
 *
 * 根因：编辑保存时本地往 card.history 追加一版新需求并立刻生效；但
 * 「没跑过」的普通定时卡不会调 /append（那会把 todo 提前推进 queued），
 * 中枢那份 history 还是旧的。下一次 /board 刷新时 hubCard 直接用中枢的
 * history 重建卡片，本地刚写的那版被整个丢掉 —— 再打开编辑框，
 * editLatest 取不到内容，就只剩标题。
 *
 * 修法：mergeHubChanged 里把「本地有、中枢没有」的 entries 合并回来
 * （按 id 和 text 双重判重）。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* 取 mergeHubChanged 的整段（模块作用域，缩进 4 格）。 */
const at = source.indexOf('    function mergeHubChanged(snapshot, changed, removed) {')
assert.ok(at > 0, 'missing mergeHubChanged')
const end = source.indexOf('\n    }\n', at)
const fnBody = source.slice(at, end + '\n    }\n'.length)

/* hubCard 也要真实跑：它就是「用中枢数据重建卡片」的那一步。 */
const hcAt = source.indexOf('    function hubCard(card, hub) {')
assert.ok(hcAt > 0, 'missing hubCard')
const hcEnd = source.indexOf('\n    }\n', hcAt)
const hcBody = source.slice(hcAt, hcEnd + '\n    }\n'.length)

const sandbox = {
  console, Number, String, Object, Array, Math, JSON, Date,
  recordHubTask() {},
  hubState: { tasks: {} }
}
vm.createContext(sandbox)
vm.runInContext(hcBody + '\n' + fnBody + '\nthis.__merge = mergeHubChanged', sandbox)

const oldEntry = { id: 'h-old', kind: 'task', text: '原来的任务正文', at: 1000 }
const newEntry = { id: 'h-new', kind: 'task', text: '我改过的新正文', at: 2000 }

/* 本地快照：编辑保存后，history 里多了一版新需求。 */
const localSnapshot = {
  version: 1,
  columns: [{
    id: 'todo',
    title: '待执行',
    cards: [{
      id: 'card-1', title: '任务', workspaceId: 'W1',
      scheduleAt: 9999999999999, history: [oldEntry, newEntry]
    }]
  }]
}

/* 中枢那一份还是旧的：只有老那版（没跑过的卡不会 /append）。 */
const changed = [{
  column: 'todo',
  card: {
    id: 'card-1', title: '任务', workspaceId: 'W1',
    scheduleAt: 9999999999999, history: [oldEntry]
  },
  hub: { taskId: 'T-1', state: 'todo', revision: 1 }
}]

const merged = sandbox.__merge(localSnapshot, changed, [])
const card = merged.columns[0].cards.find((c) => c.id === 'card-1')
assert.ok(card, '卡片还在')

/* —— ① 本地那版新需求必须保住 —— */
assert.equal(card.history.length, 2, '本地新增的那版不能被冲掉')
assert.equal(card.history[card.history.length - 1].text, '我改过的新正文',
  '最后一版必须是用户改过的那条（编辑框读的就是它）')

/* —— ② 不能重复堆同一版 —— */
assert.equal(card.history.filter((e) => e.text === '原来的任务正文').length, 1,
  '中枢已有的条目不能重复')

/* —— ③ 中枢已经有这一版时不重复追加（按 text 判重） —— */
const changedBoth = [{
  column: 'todo',
  card: { id: 'card-1', title: '任务', history: [oldEntry, newEntry] },
  hub: { taskId: 'T-1', state: 'todo', revision: 2 }
}]
const merged2 = sandbox.__merge(localSnapshot, changedBoth, [])
const card2 = merged2.columns[0].cards.find((c) => c.id === 'card-1')
assert.equal(card2.history.length, 2, '两边一致时不能变成 4 条')

/* —— ④ 本地没改过（history 一样）时结果不变 —— */
const sameSnapshot = {
  version: 1,
  columns: [{ id: 'todo', title: '待执行', cards: [{ id: 'card-1', history: [oldEntry] }] }]
}
const merged3 = sandbox.__merge(sameSnapshot, changed, [])
const card3 = merged3.columns[0].cards.find((c) => c.id === 'card-1')
assert.equal(card3.history.length, 1, '没改过就不该多出条目')

/* —— ⑤ 本地历史为空时也不出错 —— */
const emptySnapshot = {
  version: 1,
  columns: [{ id: 'todo', title: '待执行', cards: [{ id: 'card-1', history: [] }] }]
}
const merged4 = sandbox.__merge(emptySnapshot, changed, [])
const card4 = merged4.columns[0].cards.find((c) => c.id === 'card-1')
assert.equal(card4.history.length, 1, '本地空时用中枢那份')

console.log('PASS: 中枢刷新保留本地新增的需求版本（编辑后正文不再被冲掉）')