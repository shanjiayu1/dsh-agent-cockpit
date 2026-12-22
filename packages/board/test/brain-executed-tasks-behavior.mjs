/* 行为验证：brainExecutedToday 的三条规则
   ① 跑过的任务一直显示——不因为跨过零点、执行结束而自己消失；
   ② 同一会话只留最新一条；
   ③ 删除只藏「那一次执行」（时间一模一样），别的执行照常显示。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function grab(name) {
  const start = source.indexOf('function ' + name + '(')
  assert.ok(start >= 0, 'missing ' + name)
  const end = source.indexOf('\n    }\n', start)
  return source.slice(start, end + 6)
}

const ctx = { Date, Number, Object, Array, Math }
vm.createContext(ctx)
vm.runInContext('function toTime(value){var t=Number(value);return Number.isFinite(t)&&t>0?t:0}', ctx)
vm.runInContext(grab('startOfToday'), ctx)
vm.runInContext(grab('brainExecutedToday'), ctx)
vm.runInContext(grab('brainSessionHasExecution'), ctx)
vm.runInContext(grab('updateBrainAcpRuns'), ctx)

const now = new Date(2026, 10, 18, 14, 0, 0).getTime() // 2026-11-18 14:00 本地
const todayAt = new Date(2026, 10, 18, 9, 30, 0).getTime()
const yesterdayAt = new Date(2026, 10, 17, 22, 0, 0).getTime()

function board(cards) {
  return { columns: [{ id: 'todo', title: '待办', cards: cards }] }
}
function card(sessionId, launchedAt, title) {
  return { id: 'c-' + sessionId, sessionId: sessionId, launchedAt: launchedAt, title: title || sessionId }
}
const runningOf = (set) => (sessionId) => set.indexOf(sessionId) >= 0

// ① 跨天：昨天的任务跑完也还在，不会因为过了零点就消失
let rows = ctx.brainExecutedToday(
  board([card('s-yesterday', yesterdayAt), card('s-today', todayAt)]),
  {},
  now,
  runningOf(['s-yesterday'])
)
assert.deepEqual(rows.map((r) => r.sessionId).sort(), ['s-today', 's-yesterday'], 'a running task from yesterday is still listed')
assert.equal(rows.find((r) => r.sessionId === 's-yesterday').running, true, 'the entry knows it is running')

rows = ctx.brainExecutedToday(board([card('s-yesterday', yesterdayAt)]), {}, now, runningOf([]))
assert.deepEqual(rows.map((r) => r.sessionId), ['s-yesterday'], 'a finished task from yesterday stays listed')

// 执行结束不该让一条已经显示的行消失
const before = ctx.brainExecutedToday(board([card('s-today', todayAt)]), {}, now, runningOf(['s-today']))
const after = ctx.brainExecutedToday(board([card('s-today', todayAt)]), {}, now, runningOf([]))
assert.equal(before.length, 1, 'a running task is listed')
assert.equal(after.length, 1, 'the same task is still listed once it finishes')
assert.equal(after[0].running, false, 'but it no longer claims to be running')

// ② 删除只藏那一次执行（时间一模一样）
const hidden = { 's-today': todayAt }
rows = ctx.brainExecutedToday(board([card('s-today', todayAt)]), hidden, now, runningOf([]))
assert.deepEqual(rows, [], 'the run that was deleted stays hidden')

// 同一会话再跑一次（时间更新）→ 重新出现，不管之前删过
const rerunAt = new Date(2026, 10, 18, 13, 0, 0).getTime()
rows = ctx.brainExecutedToday(board([card('s-today', rerunAt)]), hidden, now, runningOf([]))
assert.deepEqual(rows.map((r) => r.sessionId), ['s-today'], 'a newer run of the same session reappears even after deletion')

// 陈旧快照不能让被删的会话回来
rows = ctx.brainExecutedToday(board([card('s-today', todayAt - 3600000)]), hidden, now, runningOf([]))
assert.deepEqual(rows.map((r) => r.sessionId), [], 'an earlier snapshot stays hidden')

// 仅刷新运行标记不能恢复相同的一次执行
rows = ctx.brainExecutedToday(board([card('s-today', todayAt)]), hidden, now, runningOf(['s-today']))
assert.deepEqual(rows.map((r) => r.sessionId), [], 'the same execution stays hidden even if its running flag changes')
rows = ctx.brainExecutedToday(board([card('s-today', rerunAt)]), hidden, now, runningOf(['s-today']))
assert.deepEqual(rows.map((r) => r.sessionId), ['s-today'], 'a genuinely newer running execution reappears')

// 同一会话多张卡只留最新一条
rows = ctx.brainExecutedToday(
  board([card('s-multi', todayAt), card('s-multi', rerunAt)]),
  {},
  now,
  runningOf([])
)
assert.equal(rows.length, 1, 'one row per session')
assert.equal(rows[0].at, rerunAt, 'the newest run wins')

rows=ctx.brainExecutedToday(board([
  card('ended-new',now+100),card('run-old',yesterdayAt),card('ended-old',todayAt),card('run-new',now)
]),{},now,runningOf(['run-old','run-new']))
assert.deepEqual(rows.map(r=>r.sessionId),['run-new','run-old','ended-new','ended-old'],'running tasks come first; each group remains newest first')

// ACP 直接在项目页运行，无任务卡也应进入执行历史；普通会话不混入。
const catalog=(running,updatedAt=now,title='ACP task')=>({phase:'ready',byId:{
  external:{id:'external',title,updatedAt,running,blank:false,projectionValues:{agentPreset:'acp'}},
  plain:{id:'plain',title:'empty conversation',updatedAt,running:false,blank:true},
  staged:{id:'staged',title:'new ACP',updatedAt,running:false,blank:true,agentPreset:'acp'},
  future:{id:'future',title:'not executed with ACP',updatedAt,blank:true,projectionValues:{modelSelection:{next:{provider:'acp'}}}}
}})
let acp=ctx.updateBrainAcpRuns({},catalog(true),now)
assert.deepEqual(Object.keys(acp),['external'])
const firstAt=acp.external.at
const cardsOf=r=>Object.keys(r).map(id=>({sessionId:id,title:r[id].title,launchedAt:r[id].at}))
rows=ctx.brainExecutedToday(board([]),{},now,runningOf(['external']),cardsOf(acp))
assert.equal(rows.length,1);assert.equal(rows[0].running,true,'ACP without a task card is listed as running')
const completed=ctx.updateBrainAcpRuns(acp,catalog(false,now+1000),now+1000)
assert.equal(completed.external.at,firstAt,'completion does not create another execution')
const renamed=ctx.updateBrainAcpRuns(completed,catalog(false,now+2000,'renamed'),now+2000)
assert.equal(renamed.external.at,firstAt,'stream timestamps and renames do not resurrect deleted runs')
rows=ctx.brainExecutedToday(board([]),{external:firstAt},now+2000,runningOf([]),cardsOf(renamed))
assert.equal(rows.length,0)
const restarted=ctx.updateBrainAcpRuns(renamed,catalog(true,now+3000),now+3000)
assert.ok(restarted.external.at>firstAt)
rows=ctx.brainExecutedToday(board([card('external',firstAt)]),{external:firstAt},now+3000,runningOf(['external']),cardsOf(restarted))
assert.equal(rows.length,1,'a new ACP execution returns, deduplicated against its task card')
assert.equal(rows[0].at,restarted.external.at)
assert.equal(ctx.updateBrainAcpRuns(restarted,{phase:'pending',byId:{}},now+4000),restarted,'catalog refresh cannot erase or end recorded runs')
const projected=ctx.updateBrainAcpRuns({}, {phase:'ready',byId:{model:{id:'model',blank:false,updatedAt:now,projectionValues:{modelSelection:{lastUsed:{provider:'acp'}}}}}},now)
assert.equal(Object.keys(projected).length,1,'actual ACP model provenance is recognized')
const nativeCatalog={phase:'ready',byId:{
  interrupted:{id:'interrupted',title:'Interrupted native task',blank:false,running:false,updatedAt:now,projectionValues:{modelSelection:{lastUsed:{provider:'deepseek',model:'test'}}}},
  accepted:{id:'accepted',blank:true,running:true,updatedAt:now},
  blank:{id:'blank',blank:true,running:false,updatedAt:now},
  historical:{id:'historical',blank:false,running:false,updatedAt:now},
  sub:{id:'sub',origin:'subagent',running:true,updatedAt:now}
}}
const nativeRuns=ctx.updateBrainAcpRuns({},nativeCatalog,now)
assert.deepEqual(Object.keys(nativeRuns),['interrupted','accepted','historical'],'interrupted and historical native runs do not require ACP or hydrated model projections')
assert.equal(nativeRuns.interrupted.running,false)
const stopped=ctx.updateBrainAcpRuns(nativeRuns,{phase:'ready',byId:{accepted:{id:'accepted',blank:true,running:false,updatedAt:now+1000}}},now+1000)
assert.equal(stopped.accepted.at,nativeRuns.accepted.at,'interruption preserves the execution identity even if the summary remains blank')
assert.ok(stopped.interrupted,'partial catalogs cannot erase executed history')
console.log('PASS: execution history includes interrupted native and ACP runs, preserves delete/new-run rules and survives partial catalogs')
