/* 待执行里混进「跑过的卡、时间显示未定时」——两个根因都要锁死。
 *
 * 2026-12-04 实测：待执行面板里出现莫名其妙的、已经执行过的任务，时间还是「未定时」。
 *
 * 根因①：brainFollowUpMatched 里写的是
 *        `if (!row.scheduleAt || !at || Math.abs(...) <= WINDOW) return row`
 *        —— 卡片 scheduleAt 是 0 时 `!at` 为真，直接命中同一会话的**任意**一条
 *        追问记录，于是这张跑过的普通卡被当成追问卡，绕过「跑过就排除」的过滤，
 *        带着「未定时」混进待执行。
 * 根因②：dormantCards 只按 sessionId 排除，一张跑过的卡只要还残留 scheduleAt
 *        （或带 launchError）就能继续留在待执行里，和「已执行」重复出现。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '    ') {
  const at = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(at > 0, 'missing function ' + name)
  const end = source.indexOf('\n' + indent + '}\n', at)
  return source.slice(at, end + indent.length + 3)
}

/* —— ① 匹配逻辑：没定时间的卡不能命中「有定时间」的追问记录 —— */
const c = {
  BRAIN_FOLLOWUP_WINDOW: 3 * 60 * 1000,
  readBrainFollowUps: () => c.rows,
  Number, String, Math, Array, Object
}
vm.createContext(c)
vm.runInContext('var BRAIN_FOLLOWUP_WINDOW = 3 * 60 * 1000;\n' + method('brainFollowUpMatched'), c)

/* 一条「定时追问」索引记录（scheduleAt 有值）。 */
c.rows = [{ cardId: 'old-card', sessionId: 'S1', scheduleAt: 1770000000000, at: Date.now() }]

/* 跑过的普通卡：同会话、但自己没定时间（scheduleAt=0）→ 绝不能算追问。 */
assert.equal(c.brainFollowUpMatched({ id: 'c2', sessionId: 'S1', scheduleAt: 0 }), null,
  '没定时间的卡不能命中同会话的定时追问记录（这是「未定时」混进待执行的根因）')

/* 同会话、时间差很多 → 也不是同一条。 */
assert.equal(c.brainFollowUpMatched({ id: 'c3', sessionId: 'S1', scheduleAt: 1770000000000 + 10 * 60 * 1000 }), null,
  '时间差超过窗口的不算同一条')

/* 时间对得上 → 是追问。 */
assert.ok(c.brainFollowUpMatched({ id: 'c4', sessionId: 'S1', scheduleAt: 1770000000000 + 30 * 1000 }),
  '时间在窗口内的才是同一条追问')

/* 两边都没定时间 → 仍是同一条没排期的追问。 */
c.rows = [{ cardId: 'x', sessionId: 'S2', scheduleAt: 0, at: Date.now() }]
assert.ok(c.brainFollowUpMatched({ id: 'c5', sessionId: 'S2', scheduleAt: 0 }),
  '两边都没定时间，仍算同一条追问')
/* 但索引没时间、卡片有别的会话 → 不算。 */
assert.equal(c.brainFollowUpMatched({ id: 'c6', sessionId: 'S3', scheduleAt: 0 }), null, '不同会话不算')

/* cardId 命中仍然优先（同步后 id 没变的情况）。 */
c.rows = [{ cardId: 'same', sessionId: 'S9', scheduleAt: 0, at: Date.now() }]
assert.ok(c.brainFollowUpMatched({ id: 'same', sessionId: 'S9', scheduleAt: 5 }), 'cardId 命中优先')

/* —— ② 源码层面：不能再出现 `!at ||` 这种「没时间就放行」的写法 —— */
const matchedFn = method('brainFollowUpMatched')
assert.doesNotMatch(matchedFn, /!row\.scheduleAt \|\| !at \|\|/, '不能再写「任一边没时间就命中」')
assert.match(matchedFn, /if \(!row\.scheduleAt && !at\) return row/, '只有两边都没时间才算同一条')

/* —— ③ 待执行过滤：跑过的卡一律不进 —— */
const dormantAt = source.indexOf('var dormantCards = []')
const dormant = source.slice(dormantAt, source.indexOf('/* 已执行任务', dormantAt))
assert.match(dormant, /const ranBefore = !!\(dcCard\.sessionId && Number\(dcCard\.launchedAt\) > 0\)/,
  '识别「跑过的卡」= 有会话且真的启动过')
assert.match(dormant, /if \(ranBefore && !dcCard\.launchError\) continue/,
  '跑过的卡不进待执行（除非带启动错误要重试）')

/* —— ④ 追问发出后按「会话 + 时间」清索引，别让老记录继续误配 —— */
assert.match(source, /forgetBrainFollowUpBySession\(followSession, card\.scheduleAt\)/,
  '追问发出后清理索引')
const forgetFn = method('forgetBrainFollowUpBySession', '      ')
assert.match(forgetFn, /row\.sessionId !== sessionId/, '按会话过滤')
assert.match(forgetFn, /Math\.abs\(Number\(row\.scheduleAt\) - at\) <= BRAIN_FOLLOWUP_WINDOW/,
  '按计划时间窗口匹配（cardId 会被中枢换掉，不能只按 id 删）')

console.log('PASS: 待执行不再混入跑过的卡；没定时间的卡不会被误判成定时追问')