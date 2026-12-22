/* 删除「待执行任务」里的卡之后，它必须真的从列表里消失。
 *
 * 真机现象：点「删除」提示「已删除」，卡片却还挂在待执行任务列表上。
 * 根因：中枢没有硬删除接口，POST /tasks/:id/cancel 只是把任务停回 queued
 * （end_reason='stopped'），而 queued 在 legacy3 投影里落到「进行中」列，
 * 卡片仍然没 session、scheduleAt 也没清掉 —— 于是又被算回「待执行」。
 * 插件里本来有一份 dismissedCards（本地隐藏）机制，但只读不写，成了死代码。
 *
 * 这里守住：
 *   1. 删除路径必须同时做两件事：中枢停机 + 本地标记已删除
 *   2. 三个展示入口（看板列、可见卡、待执行列表）都按同一规则过滤
 *   3. 卡片后来被重新跑过（launchedAt 变新）要能自己回来，不被永久埋掉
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

/* —— ① 删除路径：中枢删除 + 本地标记，两件都要有 —— */
const cancelBody = method('cancelScheduledCard')
assert.ok(/\/delete/.test(cancelBody),
  '删除必须走中枢的软删除接口（tasks.deleted_at）：只调 /cancel 的话，删除只存在于各端自己的隐藏表里')
assert.ok(/dismissCard\(/.test(cancelBody),
  '删除要同时把卡片标记为本地已删除：界面要立刻有反应，不必等下一次整板刷新')
const notifyAt = cancelBody.indexOf("setNotice('已删除")
const dismissAt = cancelBody.indexOf('dismissCard(')
assert.ok(notifyAt >= 0, '应当仍然提示「已删除」')
assert.ok(dismissAt >= 0 && dismissAt < notifyAt,
  '要先在本地隐藏、再提示已删除：提示出现时卡片就应该已经不在列表里了')

/* —— ② 三个展示入口都按同一规则过滤 —— */
const brainColumnsBody = method('brainColumns')
assert.ok(/cardDismissed\(/.test(brainColumnsBody), '看板列必须过滤已删除的卡')

/* 看板渲染用的是渲染函数体里现算的 boardColumns（brainColumns 的兄弟）：
 * 过滤在这层做，visibleCards 直接消费它的结果。 */
const columnsStart = source.indexOf('var boardColumns = rawColumns.map')
assert.ok(columnsStart > 0, '应能找到看板列的构建处')
const columnsBlock = source.slice(columnsStart, source.indexOf('for (var vci', columnsStart))
assert.ok(/cardDismissed\(card\)/.test(columnsBlock),
  '看板列构建时必须过滤已删除的卡，否则卡片从待执行删掉后还留在看板上')

const visibleCardsBody = method('visibleCards')
assert.ok(/boardColumns/.test(visibleCardsBody) && !/rawColumns/.test(visibleCardsBody),
  'visibleCards 必须消费已过滤的 boardColumns，不能自己重算原始列')

/* 待执行列表是内联循环，只能按源码断言 */
const dormantStart = source.indexOf('var dormantCards = []')
const dormantEnd = source.indexOf('var acpExecutionCards', dormantStart)
assert.ok(dormantStart > 0 && dormantEnd > dormantStart, '应能找到待执行列表的构建处')
const dormantBlock = source.slice(dormantStart, dormantEnd)
assert.ok(/cardDismissed\(dcCard\)/.test(dormantBlock),
  '待执行列表必须过滤已删除的卡——漏了这一处就是「提示已删除、卡还在」')
assert.ok(/boardCols\[dc\]\.id === 'done'/.test(dormantBlock),
  '已完成列的卡仍然不算待执行')
/* 有会话的卡不算待执行；三个例外：首轮启动失败（带 launchError）的卡在脑图和
 * 卡片里都点不到，必须留下；追问卡天生带 sessionId（它要发回原会话），也要留；
 * 定了时间的卡此刻在等点（中枢投影里没有 followUp 字段，靠时间兜底）。
 * 注意：追问身份现在走 isBrainFollowUpCard（卡片标记 + 本地索引），
 * 因为中枢投影不返回 followUp。 */
assert.match(dormantBlock, /dcCard\.sessionId && !dcCard\.launchError && !isFollowCard && !waitingSchedule\) continue/,
  '待执行 = 没有会话的卡；带启动错误、追问卡与定时卡仍留在待执行')
assert.match(dormantBlock, /const isFollowCard = isBrainFollowUpCard\(dcCard\)/, '追问身份用合成判定（卡片 + 本地索引）')

/* —— ③ 行为：cardDismissed 的判定规则 —— */
const c = { Number, Object, Date, Math, JSON, String }
vm.createContext(c)
vm.runInContext(method('cardDismissed'), c)

const T = 1700000000000
c.dismissedCards = {}

assert.equal(c.cardDismissed({ id: 'a' }), false, '没删过的卡要照常显示')
assert.equal(c.cardDismissed(null), false, '空卡不能炸')
assert.equal(c.cardDismissed({}), false, '没有 id 的卡不能炸')

/* 服务端已经把删除做成任务属性：它说删了就是删了，别再拿本地旧记录反驳。 */
assert.equal(c.cardDismissed({ id: 'a', deleted: true }), true, '服务端标记已删除的要隐藏')
assert.equal(c.cardDismissed({ id: 'a', deleted: false, launchedAt: 0 }), false,
  '服务端说没删就不能因为本地镜像还留着记录而继续藏')

c.dismissedCards = { a: T }
assert.equal(c.cardDismissed({ id: 'a' }), true, '删过的卡要隐藏')
assert.equal(c.cardDismissed({ id: 'a', launchedAt: 0 }), true, '从没跑过的卡，删了就一直隐藏')
assert.equal(c.cardDismissed({ id: 'a', launchedAt: T - 1000 }), true, '删除前跑过的，仍然隐藏')

/* 删除只对「那一次执行」生效：删完之后又跑过（launchedAt 变新）就自己回来。
 * 这是产品明确要的语义（见 client.js「已执行任务」的两条必须显示规则），
 * 否则误删就再也救不回来。 */
assert.equal(c.cardDismissed({ id: 'a', launchedAt: T + 1000 }), false,
  '删除之后重新跑过的卡必须重新出现（删除只对那一次执行生效）')

c.dismissedCards = { a: 0 }
assert.equal(c.cardDismissed({ id: 'a' }), false, '记成 0 等于没删')

/* —— ④ 行为：dismissCard 要写状态 + 落盘 —— */
const store = {}
const sandbox = {
  Number, Object, Date, Math, JSON, String,
  localStorage: {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v) },
    removeItem: (k) => { delete store[k] }
  },
  DISMISSED_CARDS_KEY: 'dsh.my-taskboard.dismissedCards.v1',
  dismissedCards: {},
  /* 删除记录会顺手同步到中枢；单测只关心本地那份，给个非 hub 的空状态即可。 */
  hubState: { mode: 'local', tasks: {} },
  setDismissedCards(updater) { sandbox.dismissedCards = updater(sandbox.dismissedCards) }
}
vm.createContext(sandbox)
vm.runInContext(method('dismissCard'), sandbox)

sandbox.dismissCard({ id: 'x1' })
assert.ok(sandbox.dismissedCards.x1 > 0, '删除后内存里要有这条记录')
const saved = JSON.parse(store['dsh.my-taskboard.dismissedCards.v1'])
assert.ok(saved.x1 > 0, '删除记录必须落盘，刷新后仍然是删掉的状态')

/* 连删两张不能互相覆盖 */
sandbox.dismissCard({ id: 'x2' })
assert.ok(sandbox.dismissedCards.x1 > 0 && sandbox.dismissedCards.x2 > 0,
  '连删多张要累加，不能后一次把前一次冲掉')

/* 空参数不能炸，也不能写进一条 undefined 键 */
const before = Object.keys(sandbox.dismissedCards).length
sandbox.dismissCard(null)
sandbox.dismissCard({})
assert.equal(Object.keys(sandbox.dismissedCards).length, before, '空卡不该写进任何记录')

console.log('PASS: 删除走中枢软删除（tasks.deleted_at）+ 本地即时隐藏，删除只对那一次执行生效')