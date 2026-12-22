/* 「已执行任务」里的「已中断」判定：必须能认出异常收尾（模型额度用尽等），
 * 同时不能把跑完的、等人的任务误标成中断。
 *
 * 2026-11-26 真机复盘（localStorage 里的标记 + 会话归档对照）发现两类问题：
 *   ① 误标：探测在 turn/end 落盘前读到「上一轮的旧失败」，却用 Date.now()
 *      写标记，于是刚跑成功的执行被标成已中断；
 *   ② 漏标：面板打开只补探 12 条、按看板列顺序取，最近跑的那条常常探不到；
 *      而且只在「打开面板」那一下探，unknown 也不重试。
 * 现在的口径：
 *   • 标记时间 = 失败事件自己的时间（不是探测时间），早于本轮开始的失败不算；
 *   • 探测结果带原因；completed / waiting 双向落地，unknown 延时重试；
 *   • blocked（等人）与 max-tokens（截断但已产出）都不算中断；
 *   • 面板补探按执行时间从新到旧、放宽到 24 条，并跟着会话元数据继续复核。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— 抽出判定函数 —— */
/* sessionTurnState 依赖模块级的 turnEndLooksInterrupted / sessionTurnVerdict，
 * 这几个都要装进 vm（只切一个函数会 ReferenceError）。 */
function grabFn(name) {
  const at = source.indexOf('    function ' + name + '(')
  assert.ok(at > 0, name + ' 应存在')
  let depth = 0
  for (let i = source.indexOf('{', at); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(at, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}
const ctx = {}
vm.createContext(ctx)
/* 这两个是模块级常量，判定函数会读，一并装进去。 */
for (const [name, pattern] of [['OPEN_TURN_GRACE_MS', /var OPEN_TURN_GRACE_MS = (\d+)/], ['USER_TURN_GRACE_MS', /var USER_TURN_GRACE_MS = (\d+)/]]) {
  const match = source.match(pattern)
  assert.ok(match, name + ' 应存在')
  vm.runInContext('var ' + name + ' = ' + match[1], ctx)
}
for (const name of [
  'turnEndLooksInterrupted', 'turnEndReasonText', 'sessionTurnBoundary', 'turnAwaitsHuman',
  'sessionTurnVerdict', 'sessionTurnState', 'sessionLooksInterrupted',
  'brainMarkerValue', 'brainExecutionInterrupted', 'brainExecutionInterruptReason',
]) {
  vm.runInContext(grabFn(name), ctx)
}
const looks = ctx.sessionLooksInterrupted
const boundaryOf = ctx.sessionTurnBoundary
const verdictOf = ctx.sessionTurnVerdict
const stateOf = ctx.sessionTurnState
const awaitsHuman = ctx.turnAwaitsHuman
const interruptedOf = ctx.brainExecutionInterrupted
const reasonOf = ctx.brainExecutionInterruptReason
assert.equal(typeof looks, 'function')

function ref(entries) {
  return { binding: { eventSource: { getSnapshot: () => ({ entries }) } } }
}
const durable = (type, data, time) => ({ type: 'event', event: { type, data: data || {}, ...time === undefined ? {} : { time } } })

/* 正常跑完：turn/end(completed)。 */
assert.equal(looks(ref([
  durable('user/message'),
  durable('assistant/message', { message: { content: 'done' } }),
  durable('turn/end', { turn: 1, reason: { kind: 'completed' } }, 1000),
])), false, 'a completed turn is not an interruption')

/* 失败收尾：error / aborted / interrupted 才算中断。 */
for (const kind of ['error', 'aborted', 'interrupted', 'failed']) {
  assert.equal(looks(ref([durable('user/message'), durable('turn/end', { turn: 1, reason: { kind } }, 1000)])), true,
    'turn/end with reason.kind=' + kind + ' is an interruption')
}
/* blocked（等人在处理）与 max-tokens（已产出、被截断）不是中断。 */
for (const kind of ['blocked', 'max-tokens', 'forked']) {
  assert.equal(looks(ref([durable('user/message'), durable('turn/end', { turn: 1, reason: { kind } }, 1000)])), false,
    'turn/end with reason.kind=' + kind + ' is not an interruption')
}
assert.equal(looks(ref([durable('turn/end', { turn: 3 })])), false, 'a turn/end without a reason stays conservative')

/* —— 真机复现：记忆系统那次 QUOTA 失败 ——
 * turn/end(error) 之后还有一条 workspace/changes，必须跳过尾巴找到边界。 */
const quotaTail = [
  durable('user/message', { content: 'go' }),
  durable('step/start', { turn: 42, step: 6 }),
  durable('assistant/attempt', { turn: 42, step: 6, stream: [] }),
  durable('step/end', { turn: 42, step: 6 }),
  durable('turn/end', { turn: 42, reason: { kind: 'error', error: { code: 'QUOTA', message: '429: rate limit exceeded', type: 'quota_exceeded' } } }, 5000),
  durable('workspace/changes', {}, 9000),
]
assert.equal(looks(ref(quotaTail)), true, 'a QUOTA failure whose turn/end is followed by workspace/changes is still an interruption')
assert.equal(boundaryOf(quotaTail).state, 'interrupted', 'the boundary scan skips trailing metadata')
assert.equal(boundaryOf(quotaTail).reason, '429: rate limit exceeded', 'the boundary carries the provider message')
/* 标记用的时间必须是失败事件自己的时间，而不是探测时间。 */
assert.equal(boundaryOf(quotaTail).time, 5000, 'the boundary keeps the turn/end time, not the tail metadata time')
assert.equal(verdictOf(quotaTail, 999999999).at, 5000, 'the verdict carries the failure event time')

/* 同一形态但正常完成：尾巴同样是 workspace/changes，不能被误标。 */
assert.equal(looks(ref([
  durable('assistant/message', { message: { content: 'ok' } }),
  durable('turn/end', { turn: 42, reason: { kind: 'completed' } }, 5000),
  durable('workspace/changes', {}, 9000),
])), false, 'a completed turn with a trailing metadata event stays ended')

/* 只有 turn/start 没有 turn/end（崩溃 / 被杀）：宽限期内算 unknown，久了才算中断。 */
const NOW = 1_800_000_000_000
const openTurn = (ageMs) => ref([
  durable('user/message', { content: 'go' }, NOW - ageMs),
  durable('turn/start', { turn: 5 }, NOW - ageMs),
])
assert.equal(stateOf(openTurn(500), NOW), 'unknown', 'just-started turn is not an interruption')
assert.equal(stateOf(openTurn(0), NOW), 'unknown', 'a turn that is still streaming stays unknown')
assert.equal(stateOf(openTurn(60000), NOW), 'interrupted', 'a turn left open for a minute is a crash')
assert.equal(stateOf(ref([durable('user/message'), durable('turn/start', { turn: 5 })])), 'interrupted',
  'an open turn without timestamps falls back to interrupted')

/* 等人（项目页提问 / 权限确认）时回合一直开着，但这不是中断。 */
assert.equal(awaitsHuman([
  durable('user/message'),
  durable('tool/call', { turn: 5, step: 1, callId: 'q1', name: 'ask_user_question', arguments: {} }),
]), true, 'an unanswered ask_user_question means the turn is waiting for a human')
assert.equal(verdictOf([
  durable('user/message', {}, NOW - 60000),
  durable('turn/start', { turn: 5 }, NOW - 60000),
  durable('tool/call', { turn: 5, step: 1, callId: 'q1', name: 'ask_user_question', arguments: {} }),
], NOW).state, 'waiting', 'a turn waiting for an answer is not an interruption')
assert.equal(awaitsHuman([
  durable('tool/call', { turn: 5, step: 1, callId: 'q1', name: 'ask_user_question', arguments: {} }),
  durable('tool/result', { turn: 5, step: 1, message: { source: { callId: 'q1' }, content: [] } }),
]), false, 'an answered question is no longer waiting')
assert.equal(verdictOf([
  durable('user/message', {}, NOW - 60000),
  durable('turn/start', { turn: 5 }, NOW - 60000),
  durable('approval/asked', { turn: 5 }, NOW - 50000),
], NOW).state, 'waiting', 'a pending approval is not an interruption')

/* 只有用户消息、没有回复：刚发出去的时间窗内是 unknown，久了才判中断。 */
assert.equal(verdictOf([durable('user/message', {}, NOW - 1000)], NOW).state, 'unknown', 'a fresh user message is not an interruption yet')
assert.equal(verdictOf([durable('user/message', {}, NOW - 120000)], NOW).state, 'interrupted', 'a user message left with no reply is an interruption')
assert.equal(looks(ref([durable('user/message', { content: 'go' })])), true, 'a turn with no timestamps and no reply counts as interrupted')

/* 末条是错误事件 / 带 failure 的收尾 → 中断（模型额度用尽就是这一种）。 */
assert.equal(looks(ref([durable('user/message'), durable('turn/error', { message: 'usage limit reached' })])), true, 'an error event at the end is an interruption')
assert.equal(looks(ref([durable('assistant/message', { failure: { code: 'quota_exceeded' } })])), true, 'an assistant message carrying a failure is an interruption')
assert.equal(looks(ref([durable('turn/aborted')])), true, 'an aborted turn is an interruption')
/* transient 事件不该被当成最后一条。 */
assert.equal(looks(ref([durable('assistant/message', { message: { content: 'ok' } }), { type: 'transient', event: { type: 'user/message' } }])), false, 'transient entries are skipped')
assert.equal(looks(ref([])), false, 'an empty session is not an interruption')
assert.equal(looks({}), false, 'a missing eventSource is not an interruption')
assert.equal(looks({ binding: { eventSource: { getSnapshot: () => { throw new Error('x') } } } }), false, 'a throwing snapshot is not an interruption')

/* —— 标记时间必须按「这一轮」过滤 —— */
const entry = { sessionId: 's1', at: 1000 }
assert.equal(interruptedOf(entry, 0, null, 1000), false, 'nothing recorded → normal finish')
assert.equal(interruptedOf(entry, { at: 1000, reason: '' }, null, 1000), true, 'a failure inside this run counts')
assert.equal(interruptedOf(entry, { at: 1000 }, null, 1000), true, 'the legacy numeric timestamp still works through brainMarkerValue')
assert.equal(interruptedOf(entry, { at: 900, reason: '' }, null, 1000), false, 'a failure that predates this run must not taint it — this was the false 「已中断」')
assert.equal(interruptedOf({ sessionId: 's1', at: 1000, running: true }, { at: 1000 }, null, 1000), false, 'a running task is not interrupted yet')
/* 中枢 / 卡片的失败事实。 */
assert.equal(interruptedOf(entry, 0, { failureKind: 'error' }, 1000), true, 'a Hub failureKind means the round did not finish')
assert.equal(interruptedOf(entry, 0, { endReason: 'usage limit reached' }, 1000), true, 'an error text in endReason counts')
assert.equal(interruptedOf(entry, 0, { endReason: 'stopped' }, 1000), true, 'a stopped round counts')
assert.equal(interruptedOf(entry, 0, { endReason: 'blocked' }, 1000), false, 'blocked is waiting for a human, not an interruption')
assert.equal(interruptedOf(entry, 0, { endReason: '', failureKind: '' }, 1000), false, 'a clean Hub task stays ended')
assert.equal(interruptedOf({ sessionId: 's1', at: 1000, card: { failureKind: 'error' } }, 0, null, 1000), true, 'card failureKind counts')
assert.equal(interruptedOf({ sessionId: 's1', at: 1000, card: { endReason: 'provider error' } }, 0, null, 1000), true, 'card endReason counts')
assert.equal(interruptedOf({ sessionId: 's1', at: 1000, card: { endReason: 'blocked' } }, 0, null, 1000), false, 'card blocked endReason is not an interruption')
assert.equal(interruptedOf({ sessionId: 's1', at: 1000, card: { executionStatus: 'failed' } }, 0, null, 1000), true, 'an explicit failed status counts')
assert.equal(interruptedOf({ sessionId: 's1', at: 1000, card: { executionStatus: 'error-free' } }, 0, null, 1000), false, 'the old substring check must not flag normal wording')
assert.equal(interruptedOf({ sessionId: 's1', at: 1000, card: { launchError: '模型设置失败' } }, 0, null, 1000), true, 'a card that never actually sent its prompt counts as interrupted')

/* —— 原因文字：探测到的 provider 文案优先 —— */
assert.equal(reasonOf({ card: null }, { endReason: 'usage limit reached' }, { at: 1, reason: '429: quota_exceeded' }), '429: quota_exceeded', 'the probed reason wins')
assert.equal(reasonOf({ card: null }, { endReason: 'usage limit reached' }, 0), 'usage limit reached', 'the Hub text is the fallback')
assert.equal(reasonOf({ card: { endReason: 'provider error' } }, null, 0), 'provider error', 'the card text is the fallback')
assert.equal(reasonOf({ card: null }, { endReason: 'blocked' }, 0), '', 'blocked is not an interruption reason')
assert.equal(reasonOf({ card: null }, { failureKind: 'error' }, 0), '运行出错', 'a bare failureKind still explains itself')
assert.equal(reasonOf({ card: null }, { failureKind: 'unavailable' }, 0), '重试次数用尽', 'run-out-of-retries reads differently')
assert.equal(reasonOf({ card: null }, null, 0), '', 'a clean run has no reason')

/* —— 接线：探测、重试、补探覆盖 —— */
assert.match(source, /function probeSessionInterrupted\(sessionId, executionAt, attempt\)/, 'the probe takes the execution start for run-scoped scoping')
assert.match(source, /if \(before && !running\) \{[\s\S]{0,400}probeSessionInterrupted\(id, at, 0\)/, 'stopping a running session triggers the probe with its execution time')
assert.match(source, /markBrainInterrupted\(sessionId, value\.at \|\| Date\.now\(\), value\.reason\)/, 'the probe marks with the failure event time and reason')
assert.match(source, /function scheduleInterruptRetry\(sessionId, runAt, attempt\)/, 'unknown verdicts are retried instead of being forgotten')
assert.match(source, /if \(value\.state === 'waiting'\) return value/, 'waiting keeps the marker untouched')
assert.match(source, /if \(runAt > 0 && value\.at > 0 && value\.at < runAt\)/, 'failures older than this run are ignored')
assert.match(source, /cancelInterruptRetry\(sessionId\)[\s\S]{0,120}markBrainInterrupted\(sessionId, Date\.now\(\), '被手动终止'\)/, 'manual termination records a reason')

/* 面板补探：按执行时间从新到旧、最多 24 条、跟着会话元数据复核。 */
const doneEffectStart = source.indexOf("if (!brainDoneOpen || view !== 'brain') return")
assert.ok(doneEffectStart > 0, 'the backfill effect exists')
const doneEffect = source.slice(doneEffectStart, source.indexOf('}, [brainDoneOpen, sessionList])', doneEffectStart))
assert.match(doneEffect, /\.sort\(function \(a, b\) \{ return \(rows\[b\] \|\| 0\) - \(rows\[a\] \|\| 0\) \}\)\.slice\(0, 24\)/, 'candidates are newest-first and capped at 24')
assert.match(doneEffect, /Object\.keys\(brainAcpRuns \|\| \{\}\)\.forEach/, 'session-only runs are probed too')
assert.match(doneEffect, /Object\.keys\(brainInterrupted \|\| \{\}\)\.forEach/, 'already-marked sessions are re-checked')
assert.match(source, /}, \[brainDoneOpen, sessionList\]\)/, 'the panel re-checks while it stays open')

/* 标记可回收；新一轮开始作废旧标记。 */
assert.match(source, /function clearBrainInterrupted\(sessionId\)/, 'there is a way to drop a stale marker')
assert.match(source, /if \(running && !before\) \{[\s\S]{0,200}clearBrainInterrupted\(id\)/, 'a new run clears the previous interruption marker')
assert.match(source, /next\[sessionId\] = \{ at: stamp, reason: text \|\| before\.reason \}/, 'markers store a reason and never move backwards in time')
assert.match(source, /function readBrainInterrupted\(\)[\s\S]{0,500}raw && typeof raw === 'object' \? raw\.at : raw/, 'the old numeric markers still load')

/* —— 运行过程（需求 1）的判定口径 —— */
assert.match(source, /function collectTurnProcess\(entries, now\)/, 'the run process is derived from the same event window')
assert.match(source, /model\.hasFormalReply = true/, 'the formal reply boundary is recorded')
assert.match(source, /if \(reply && !last\.hasToolBlocks && !last\.tools\.length\)/, 'only the final tool-free step counts as the formal reply')
assert.match(source, /var showProcess = !!proc && !proc\.hasFormalReply/, 'the process hides once the formal reply exists')
assert.match(source, /process: process,/, 'the reply snapshot carries the run process')

console.log('PASS: 额度/报错/崩溃会标「已中断」，跑成功与等人的不会被误标；运行过程只在正式回复出现前显示')