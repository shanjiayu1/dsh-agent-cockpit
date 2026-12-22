/* 「编辑追问卡 → 改成立即执行」必须真的发出去（2026-12-05 实测事故）。
 *
 * 事故经过：
 *   1. 用户建了一条定时追问，改了三次内容，最后在编辑框里点「立刻执行」；
 *   2. 桌面端只把 scheduleAt 清成 0 就结束，**什么都没发**；
 *   3. 卡片于是停在待执行里、时间显示「未定时」；
 *   4. 而且因为 scheduleAt=0，isBrainFollowUpCard 不再认它是追问卡，
 *      点「运行」走不到追问分支，卡死在「既不算待执行也不算已执行」的缝里。
 *
 * 这份测试守三件事：
 *   ① 追问卡判定不再要求 scheduleAt>0（改看 source / 索引）；
 *   ② 编辑时把「定时」改成「立刻执行」要触发一次真实投递；
 *   ③ 投递失败要把计划时间还原，不能留一张「未定时又没发」的死卡。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 判定逻辑：立即追问仍算追问 —— */
console.log('\n1. isBrainFollowUpCard 判定')
assert.equal(
  source.includes("if (!card.sessionId || card.launchedAt) return false"),
  true,
  '先按「有没有会话 / 跑没跑过」拦一道'
)
assert.equal(
  source.includes("if (card.source === 'followup') return true"),
  true,
  '中枢 source=followup 时直接认作追问（不再要求定时）'
)
/* 老规则（要求 scheduleAt>0）必须已经消失，否则立即追问又会被漏判。 */
assert.equal(
  source.includes('return !!(card.sessionId && !card.launchedAt && Number(card.scheduleAt) > 0)'),
  false,
  '旧的自愈判定（要求 scheduleAt>0）必须已移除'
)

/* —— ② 编辑分支：定时改立即执行要真发 —— */
console.log('\n2. 编辑追问卡改成「立刻执行」要真的发出去')
assert.equal(
  source.includes('editingScheduleBefore'),
  true,
  '打开编辑框时记下原计划时间'
)
assert.equal(
  source.includes('var wasScheduled = Number(task.editingScheduleBefore) > 0'),
  true,
  '保存时判断是否「原本是定时的」'
)
assert.equal(
  source.includes('if (task.followUpSessionId && wasScheduled && !scheduled)'),
  true,
  '只对「追问卡 + 原本定时 + 现在立刻」这一种组合触发直发'
)
assert.equal(
  source.includes('sendSessionFollowDirect(task.followUpSessionId, sendNow, [])'),
  true,
  '真的投进原会话'
)

/* —— ③ 成功要收尾、失败要还原 —— */
console.log('\n3. 成功收尾 / 失败还原')
assert.equal(
  source.includes("launchError: '', launchedAt: Date.now(), scheduleAt: 0"),
  true,
  '发送成功后标已启动并清时间'
)
assert.equal(
  source.includes("return moveCard(next, task.editingId, 'done', null)"),
  true,
  '发送成功后挪出待执行，避免重复发'
)
assert.equal(
  source.includes('patchCard(prev, task.editingId, { scheduleAt: Number(task.editingScheduleBefore) || 0 })'),
  true,
  '发送失败把计划时间还原，卡片仍可重试'
)
assert.equal(
  source.includes('已保留原定时，可重试'),
  true,
  '失败提示要说清楚已经还原'
)

/* —— ④ 内容同步：追问卡改内容也要记账到中枢 —— */
console.log('\n4. 追问卡编辑内容要同步到中枢')
assert.equal(
  source.includes('var mustSync = editLaunched || !!task.followUpSessionId'),
  true,
  '追问卡即使没跑过也要 append（否则中枢那版需求永远是旧的）'
)
assert.equal(
  source.includes('if (textChanged && !task.followUpSessionId)'),
  false,
  '旧的「追问卡不同步」短路必须已移除'
)

console.log('\nPASS: 编辑追问卡改成立即执行会真的发出去；判定不再依赖 scheduleAt；失败可重试')
