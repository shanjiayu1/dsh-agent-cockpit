import assert from 'node:assert/strict'
import test from 'node:test'
import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { latestAssignment, openAssignment } from '../lib/assignments.js'
import { appendRequirement, claimTask, createTask, enqueueTask, getTask, releaseTask } from '../lib/ledger.js'
import { deliverRequirement } from '../lib/delivery.js'

function setup(t, queued = false) {
  const db = openHubDb()
  t.after(() => db.close())
  const project = registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\delivery', now: 100 })
  const { task } = createTask(db, { projectId: project.projectId, title: '图谱优化', now: 200 })
  enqueueTask(db, { taskId: task.id, now: 300 })
  const claim = claimTask(db, { taskId: task.id, actor: 'board', sessionId: 's1', leaseMs: 60000, now: 400 })
  if (queued) releaseTask(db, { taskId: task.id, actor: 'board', fence: claim.task.fence, now: 450 })
  appendRequirement(db, { taskId: task.id, text: '优化图谱', now: 500 })
  return { db, taskId: task.id, project }
}

test('投递传入宿主要求的 AbortSignal，并确认已有执行轮次的准确版本', async t => {
  const { db, taskId } = setup(t)
  let request
  const result = await deliverRequirement(db, { sessionController: {
    async prompt(value, signal) {
      signal.throwIfAborted()
      request = value
      return { accepted: true }
    }
  } }, { taskId, now: 600 })
  assert.equal(result.delivered, true)
  assert.equal(request.sessionId, 's1')
  assert.match(request.content[0].text, /优化图谱/)
  assert.doesNotMatch(request.content[0].text, /undefined/)
  assert.equal(latestAssignment(db, taskId).acknowledgedRequirementVersion, 2)
})

test('发送期间新增需求不会被误确认为已投递', async t => {
  const { db, taskId } = setup(t)
  const result = await deliverRequirement(db, { sessionController: {
    async prompt(request, signal) {
      signal.throwIfAborted()
      appendRequirement(db, { taskId, text: '下一条要求', now: 650 })
      return { accepted: true }
    }
  } }, { taskId, now: 600 })
  assert.equal(result.delivered, true)
  assert.equal(getTask(db, taskId).requirementVersion, 3)
  assert.equal(latestAssignment(db, taskId).acknowledgedRequirementVersion, 2)
})

test('宿主拒绝投递时保留需求，不申领或释放任何锁', async t => {
  const { db, taskId } = setup(t, true)
  const result = await deliverRequirement(db, { sessionController: {
    async prompt(request, signal) { signal.throwIfAborted(); return { accepted: false } }
  } }, { taskId, now: 600 })
  assert.equal(result.delivered, false)
  assert.equal(getTask(db, taskId).state, 'queued')
  assert.equal(getTask(db, taskId).requirementVersion, 2)
})

test('项目被其他任务占用时仍直接进入目标会话队列，不改变别人的执行', async t => {
  const { db, taskId, project } = setup(t, true)
  const other = createTask(db, { projectId: project.projectId, title: '占用项目', now: 510 }).task
  enqueueTask(db, { taskId: other.id, now: 520 })
  claimTask(db, { taskId: other.id, actor: 'other', sessionId: 'other-session', now: 530 })
  let sent = false
  const result = await deliverRequirement(db, { sessionController: {
    async prompt(request) { assert.equal(request.mode, 'queue'); assert.equal(request.sessionId, 's1'); sent = true; return { accepted: true } }
  } }, { taskId, now: 600 })
  assert.equal(result.delivered, true)
  assert.equal(sent, true)
  assert.equal(getTask(db, other.id).state, 'running')
  assert.equal(db.prepare('SELECT task_id FROM project_locks').get().task_id, other.id)
  assert.equal(getTask(db, taskId).requirementVersion, 2)
})

test('已取消的调用不发送且不释放他人的执行租约', async t => {
  const { db, taskId } = setup(t)
  const abort = new AbortController()
  abort.abort(new Error('cancelled'))
  const result = await deliverRequirement(db, { sessionController: {
    async prompt(request, signal) { signal.throwIfAborted(); assert.fail('不应投递') }
  } }, { taskId, signal: abort.signal, now: 600 })
  assert.equal(result.delivered, false)
  assert.match(result.reason, /cancelled/)
  assert.equal(getTask(db, taskId).lease.owner, 'board')
  assert.equal(latestAssignment(db, taskId).acknowledgedRequirementVersion, 1)
})

test('会话追问不受旧执行租约过期影响，也不续租', async t => {
  const { db, taskId } = setup(t)
  const expiresAt = getTask(db, taskId).lease.expiresAt
  const result = await deliverRequirement(db, { sessionController: {
    async prompt(request) { assert.equal(request.mode, 'queue'); return { accepted: true } }
  } }, { taskId, now: 100000 })
  assert.equal(result.delivered, true)
  assert.equal(getTask(db, taskId).lease.expiresAt, expiresAt)
})

test('会话已移入其他工作区时不向旧卡关联会话投递', async t => {
  const { db, taskId } = setup(t)
  db.prepare('INSERT INTO session_workspace_claims(session_id,workspace_id,created_at,updated_at) VALUES(?,?,?,?)').run('s1', 'different-workspace', 550, 550)
  const result = await deliverRequirement(db, { sessionController: {
    async prompt() { assert.fail('不能投给归属冲突的会话') }
  } }, { taskId, now: 600 })
  assert.equal(result.delivered, false)
  assert.match(result.reason, /归属不一致/)
})

function busyProject(t, alive) {
  const db = openHubDb()
  t.after(() => db.close())
  const project = registerProject(db, { workspaceId: 'w1', rootPath: 'C:\fake\busy', now: 100 })
  /* 占着项目锁的卡：状态 running，有会话。 */
  const holder = createTask(db, { projectId: project.projectId, title: '[codex]任务看板优化', now: 150 }).task
  enqueueTask(db, { taskId: holder.id, now: 160 })
  claimTask(db, { taskId: holder.id, actor: 'board', sessionId: 'holder-session', leaseMs: 60000, now: 170 })

  /* 要投递的卡：有自己的历史会话，但这一轮没在跑。 */
  const target = createTask(db, { projectId: project.projectId, title: '任务看板', now: 200 }).task
  appendRequirement(db, { taskId: target.id, text: '把版本信息去掉', now: 210 })
  openAssignment(db, { taskId: target.id, sessionId: 'target-session', state: 'running', owner: 'board', now: 220 })
  return { db, holder, target }
}

test('其他会话是否空闲都不需要先释放它的锁才能排队', async t => {
  const { db, holder, target } = busyProject(t, false)
  const prompts = []
  const result = await deliverRequirement(db, {
    agents: { get: () => undefined },
    sessionController: { async prompt(request) { prompts.push(request); return { accepted: true } } }
  }, { taskId: target.id, now: 400 })
  assert.equal(result.delivered, true)
  assert.equal(prompts[0].sessionId, 'target-session')
  assert.equal(getTask(db, holder.id).state, 'running')
  /* 四态模型：投递即排队，卡从 todo 进入 queued（不再停在 todo 等验收）。 */
  assert.equal(getTask(db, target.id).state, 'queued')
  assert.equal(db.prepare('SELECT COUNT(*) n FROM task_input_deliveries WHERE task_id=?').get(target.id).n, 1)
})

test('同项目其他会话确实在跑，目标消息仍交由原生会话队列接受', async t => {
  const { db, holder, target } = busyProject(t, true)
  const prompts = []
  const result = await deliverRequirement(db, {
    agents: { get: () => ({ status: 'running' }) },
    sessionController: { async prompt(request) { prompts.push(request); return { accepted: true } } }
  }, { taskId: target.id, now: 400 })
  assert.equal(result.delivered, true)
  assert.equal(result.queued, true)
  assert.equal(prompts.length, 1)
  assert.equal(prompts[0].mode, 'queue')
  assert.equal(getTask(db, holder.id).state, 'running')
})

test('同一忙碌会话连续追加消息，均入原生 queue 而不新建派工或锁', async t => {
  const { db, taskId } = setup(t, true)
  const before = db.prepare('SELECT COUNT(*) n FROM assignments').get().n
  const requests = []
  const ctx = { sessionController: { async prompt(request, signal) {
    signal.throwIfAborted(); requests.push(request); return { accepted: true }
  } } }
  await deliverRequirement(db, ctx, { taskId, text: '第一条修改', now: 600 })
  await deliverRequirement(db, ctx, { taskId, text: '第二条修改', now: 700 })
  assert.deepEqual(requests.map(r => r.content[0].text), ['第一条修改', '第二条修改'])
  assert.ok(requests.every(r => r.mode === 'queue' && r.sessionId === 's1'))
  assert.equal(db.prepare('SELECT COUNT(*) n FROM assignments').get().n, before)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM project_locks').get().n, 0)
  assert.equal(getTask(db, taskId).state, 'queued')
})
