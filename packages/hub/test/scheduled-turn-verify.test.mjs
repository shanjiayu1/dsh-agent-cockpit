import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

/* 「投递成功 ≠ 那一轮跑起来了」的回归测试。
 *
 * 事故（2026-12-08 22:46，super agent 工作区的定时追问 3be1a9af）：
 *   deliverRequirement 返回 delivered:true（消息进了会话队列），
 *   紧接着 turn/start → turn/end(kind=error) 只隔 0.12 秒
 *   （skill provider "skill-scoped" 抛 TypeError），AI 一个字都没干。
 *   但 launchedAt 已经写好了，于是：
 *     · 待执行面板按 ranBefore（sessionId + launchedAt>0）把它排除 → 看不见
 *     · 看板 state=queued 又把它留在「进行中」列
 *     · 中枢 endReason / failureKind 全是空
 *   一张「看着跑过、实际没跑、也不会再跑」的僵尸卡，用户以为卡丢了。
 *
 * 修复：投递后延迟确认那一轮的 turn/end；失败就撤回 launchedAt + 写 launchError，
 * 让卡片回到待执行面板可以重试。
 */

const file = new URL('../index.js', import.meta.url)

function source() {
  return fs.readFileSync(file, 'utf8')
}

test('定时投递后会调用回合确认', () => {
  const lines = source().split('\n')
  const di = lines.findIndex((l) => /deliverRequirement\(db, ctx, \{ taskId: row\.task_id/.test(l))
  assert.ok(di > 0, '找得到定时分支的 deliverRequirement')
  const window = lines.slice(di, di + 40).join('\n')
  assert.ok(/verifyScheduledTurn\(/.test(window),
    '投递成功后必须回头确认那一轮有没有真的跑起来')
})

test('确认逻辑存在且会读 turn/end', () => {
  const src = source()
  assert.ok(/function verifyScheduledTurn\(/.test(src), '应有 verifyScheduledTurn')
  const i = src.indexOf('function verifyScheduledTurn(')
  const body = src.slice(i, i + 2200)
  assert.ok(/turn\/end/.test(body), '要读 turn/end 事件')
  assert.ok(/ownEvents/.test(body), '从会话自己的事件流里读')
})

test('只认这一轮：事件时间不早于投递时刻', () => {
  const src = source()
  const i = src.indexOf('function verifyScheduledTurn(')
  const body = src.slice(i, i + 2200)
  assert.ok(/Number\(event\.time\)\s*>=\s*since/.test(body),
    '必须按 firedAt 过滤，不能把上一轮的失败算到这一轮头上')
  assert.ok(/const since = Number\(firedAt\)/.test(body), 'since 来自 firedAt')
})

test('失败才撤回：completed / blocked 不动', () => {
  const src = source()
  const i = src.indexOf('function verifyScheduledTurn(')
  const body = src.slice(i, i + 2200)
  assert.ok(/kind === 'completed'/.test(body) && /kind === 'blocked'/.test(body),
    '正常收尾和等人在处理都不该被当成失败')
})

test('失败时撤回 launchedAt 并写 launchError', () => {
  const src = source()
  const i = src.indexOf('function verifyScheduledTurn(')
  const body = src.slice(i, i + 2600)
  assert.ok(/launchedAt:\s*0/.test(body), '失败要把 launchedAt 撤回 0，卡片才能回待执行')
  assert.ok(/launchError:\s*message/.test(body), '失败要记下原因，面板上能看出为什么没跑')
})

test('读不到事件就不乱改（别把正在跑的任务标成失败）', () => {
  const src = source()
  const i = src.indexOf('function verifyScheduledTurn(')
  const body = src.slice(i, i + 2200)
  /* 没有 live session / 没有事件 / 没有 turn/end 时都要直接 return。 */
  const returns = (body.match(/if \(![\w.]*\) return/g) || []).length
  assert.ok(returns >= 2, '缺少前置数据时要提前 return，不能凭猜测改状态')
  assert.ok(/if \(!end\) return/.test(body), '还没收尾（可能真在跑）时不能动')
})

test('撤回失败只 warn，不影响定时主流程', () => {
  const src = source()
  const i = src.indexOf('function verifyScheduledTurn(')
  const body = src.slice(i, i + 2600)
  assert.ok(/catch \(error\)/.test(body), '要包 try/catch')
  assert.ok(/logger\.warn/.test(body), '失败只记日志')
})

test('确认是延迟执行的，不阻塞扫描循环', () => {
  const src = source()
  const i = src.indexOf('function verifyScheduledTurn(')
  const body = src.slice(i, i + 2600)
  assert.ok(/setTimeout\(/.test(body), '要用 setTimeout 延迟确认')
  assert.ok(/unref/.test(body), '定时器要 unref，别拖住宿主退出')
  /* 调用处不能 await：await 会把整个扫描循环卡住几秒。 */
  const lines = src.split('\n')
  const di = lines.findIndex((l) => /deliverRequirement\(db, ctx, \{ taskId: row\.task_id/.test(l))
  const window = lines.slice(di, di + 40).join('\n')
  assert.ok(/^\s*verifyScheduledTurn\(/m.test(window) && !/await verifyScheduledTurn/.test(window),
    '调用不能 await，扫描循环不该等它')
})
