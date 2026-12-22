/**
 * 四态模型冒烟测试：直接验证用户要的行为。
 * 跑在临时库上，不碰真实 hub.sqlite。
 */
import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import {
  TASK_STATES,
  appendRequirement,
  cancelTask,
  claimTask,
  completeTask,
  createTask,
  enqueueTask,
  getTask,
  verifyTask
} from '../lib/ledger.js'
import { projectBoard } from '../lib/board.js'
import { classifyStage } from '../lib/stage.js'

const results = []
function check(name, fn) {
  try {
    fn()
    results.push(['PASS', name, ''])
  } catch (e) {
    results.push(['FAIL', name, e.message])
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}
function eq(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: 期望 ${expected}，实际 ${actual}`)
}

const db = openHubDb()
let projectSeq = 0

function newTask(title) {
  // 每个任务独立项目：项目锁是「同一项目同时只有一个任务在执行」，共用项目会互相阻塞。
  projectSeq++
  const project = registerProject(db, {
    workspaceId: 'smoke-ws-' + projectSeq,
    rootPath: 'C:\\smoke\\ws-' + projectSeq,
    now: 500
  })
  const created = createTask(db, { projectId: project.projectId, title, now: 1000 })
  return created.task.id
}
function queued(title) {
  const id = newTask(title)
  enqueueTask(db, { taskId: id, now: 1050 })
  return id
}
function running(title, owner) {
  const id = queued(title)
  const c = claimTask(db, { taskId: id, actor: owner, sessionId: 'sess-' + owner, leaseMs: 600000, now: 1100 })
  return { id, fence: c.task.fence, actor: owner }
}

// ── 1. 跑完一轮 → queued（不是 review）
check('会话跑完一轮后回到 queued（不再进验收）', () => {
  const { id, fence } = running('跑完一轮', 'w1')
  eq(getTask(db, id).state, 'running', 'claim 后状态')
  completeTask(db, { taskId: id, actor: 'w1', report: 'ready', fence, summary: 'done', now: 1200 })
  eq(getTask(db, id).state, 'queued', 'ready 报告后状态')
})

// ── 2. 终止 → queued + end_reason=stopped
check('终止后回到 queued 并标记 stopped', () => {
  const { id } = running('终止我', 'w2')
  cancelTask(db, { taskId: id, actor: 'user', reason: 'user-stop', now: 1300 })
  const after = getTask(db, id)
  eq(after.state, 'queued', '终止后状态')
  eq(after.endReason, 'stopped', '终止标记')
})

// ── 3. 终止的卡还能追问
check('终止的卡可以继续追问', () => {
  const { id } = running('终止后追问', 'w3')
  cancelTask(db, { taskId: id, actor: 'user', now: 1400 })
  const r = appendRequirement(db, { taskId: id, text: '继续做', actor: 'user', now: 1450 })
  eq(r.task.state, 'queued', '追问后状态')
  eq(r.task.requirementVersion, 2, '需求版本')
  eq(r.task.endReason, null, '追问后清掉停止标记')
})

// ── 4. 跑完的卡还能追问
check('跑完一轮的卡可以继续追问', () => {
  const { id, fence } = running('跑完后追问', 'w4')
  completeTask(db, { taskId: id, actor: 'w4', report: 'ready', fence, summary: 'ok', now: 1500 })
  const r = appendRequirement(db, { taskId: id, text: '再改一版', actor: 'user', now: 1550 })
  eq(r.task.state, 'queued', '追问后状态')
  eq(r.task.requirementVersion, 2, '需求版本')
})

// ── 5. 归档 → done，且不能再追问
check('归档后进入 done 且拒绝追问', () => {
  const id = queued('要归档')
  verifyTask(db, { taskId: id, decision: 'pass', verifier: 'user', now: 1600 })
  eq(getTask(db, id).state, 'done', '归档后状态')
  let rejected = false
  try {
    appendRequirement(db, { taskId: id, text: '还想改', actor: 'user', now: 1650 })
  } catch (e) {
    rejected = e.code === 'TASK_CLOSED' || /结束|归档/.test(e.message)
  }
  assert(rejected, '归档后追问应当被拒绝')
})

// ── 6. 只有 4 个状态
check('状态集合只有 4 个', () => {
  eq(TASK_STATES.length, 4, '状态数量')
  for (const s of ['todo', 'queued', 'running', 'done']) assert(TASK_STATES.includes(s), `缺少 ${s}`)
  for (const s of ['review', 'idle', 'waiting', 'failed', 'blocked', 'dropped', 'cancelled']) {
    assert(!TASK_STATES.includes(s), `不应存在 ${s}`)
  }
})

// ── 7. 三列投影
check('看板只有三列', () => {
  const result = projectBoard(db, { mode: 'hub4' })
  const columns = result.board?.columns ?? result.columns
  assert(Array.isArray(columns), 'projectBoard 应返回 columns 数组')
  eq(columns.map((c) => c.id).join(','), 'todo,doing,done', '列')
})

// ── 8. 阶段判定不再有 review/idle
check('阶段判定只产出 working / ended', () => {
  eq(classifyStage({ state: 'done' }).stage, 'ended', 'done')
  eq(classifyStage({ state: 'queued' }).stage, 'working', 'queued')
  eq(classifyStage({ state: 'running' }).stage, 'working', 'running')
  eq(classifyStage({ state: 'todo' }).stage, 'working', 'todo')
})

// ── 9. todo 的卡也能直接归档
check('待办的卡可以直接归档', () => {
  const id = newTask('待办直接归档')
  verifyTask(db, { taskId: id, decision: 'pass', verifier: 'user', now: 1700 })
  eq(getTask(db, id).state, 'done', '归档后状态')
})

// ── 10. 已归档的卡重复归档是幂等的
check('重复归档不报错', () => {
  const id = queued('重复归档')
  verifyTask(db, { taskId: id, decision: 'pass', verifier: 'user', now: 1800 })
  const again = verifyTask(db, { taskId: id, decision: 'pass', verifier: 'user', now: 1850 })
  eq(again.task.state, 'done', '重复归档后状态')
})

const pass = results.filter((r) => r[0] === 'PASS').length
console.log(`\n冒烟测试：PASS=${pass} FAIL=${results.length - pass}\n`)
for (const [st, name, msg] of results) {
  console.log(`${st === 'PASS' ? '  ok  ' : '  FAIL'} ${name}${msg ? '\n         → ' + msg : ''}`)
}
process.exit(pass === results.length ? 0 : 1)
