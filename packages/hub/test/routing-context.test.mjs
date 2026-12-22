import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createTask, appendRequirement, enqueueTask, claimTask } from '../lib/ledger.js'
import { buildWorkspaceProfiles, validateModelAttribution, attributeWithModel } from '../lib/attribution.js'
import { recordAttribution, recentPlacements, rejectedPlacements } from '../lib/attribution-history.js'
import { ingestRequirement, recordPending, resolvePending } from '../lib/ingress.js'
import { searchRoutingSessions } from '../lib/routing-context.js'
import { reconcileSessionClaims } from '../lib/session-claims.js'

function setup(t) {
  const db = openHubDb()
  t.after(() => db.close())
  const a = registerProject(db, { workspaceId: 'wa', rootPath: 'C:\\fake\\plugins', title: '插件制作', now: 100 })
  const b = registerProject(db, { workspaceId: 'wb', rootPath: 'C:\\fake\\clinical', title: '临床分析', now: 100 })
  return { db, a, b }
}
const flat = profiles => profiles.workspaces.flatMap(w => w.cards)

test('检索较早相关卡及历史要求，不受每工作区最近三张限制', t => {
  const { db, a } = setup(t)
  const old = createTask(db, { projectId: a.projectId, title: '关系图谱修复', requirement: '突触圆点与对话框对位', now: 200 }).task
  for (let i = 0; i < 12; i++) appendRequirement(db, { taskId: old.id, text: i === 7 ? '突触连线坐标偏移' : `普通补充${i}`, now: 300 + i })
  for (let i = 0; i < 10; i++) createTask(db, { projectId: a.projectId, title: `其他插件${i}`, now: 500 + i })
  const profiles = buildWorkspaceProfiles(db, { text: '突触圆点坐标偏移' })
  assert.equal(profiles.coverage.visibleCards, 11)
  assert.equal(profiles.coverage.omittedCards, 0)
  assert.equal(flat(profiles)[0].taskId, old.id)
  assert.match(flat(profiles)[0].recent.join('\n'), /突触连线/)
  assert.match(flat(profiles)[0].brief, /突触圆点/)
})

test('当前归属随会话拖动更新，冲突会强制降低置信度而不是自动写错卡', t => {
  const { db, a } = setup(t)
  const task = createTask(db, { projectId: a.projectId, title: '图谱', now: 200 }).task
  enqueueTask(db, { taskId: task.id, now: 210 })
  claimTask(db, { taskId: task.id, actor: 'board', sessionId: 's1', now: 220 })
  db.prepare('INSERT INTO session_workspace_claims(session_id,workspace_id,created_at,updated_at) VALUES(?,?,?,?)').run('s1', 'wb', 300, 300)
  const profiles = buildWorkspaceProfiles(db, { text: '图谱' })
  assert.equal(flat(profiles)[0].sessionWorkspaceId, 'wb')
  assert.equal(flat(profiles)[0].locationConflict, true)
  const result = validateModelAttribution(db, { action: 'append', targetTaskId: task.id, confidence: 0.99 }, profiles.active, profiles)
  assert.equal(result.confidence, 0.4)
})

test('归口历史携带实际卡片和会话，区分人工确认与模型猜测，排除未落卡记录', t => {
  const { db, a } = setup(t)
  const task = createTask(db, { projectId: a.projectId, title: '关系图谱', now: 200 }).task
  recordAttribution(db, { text: '突触对位', decidedBy: 'confirm', chosenProjectId: a.projectId, taskId: task.id, now: 300 })
  recordAttribution(db, { text: '待确认', decidedBy: 'model', chosenProjectId: a.projectId, now: 400 })
  recordAttribution(db, { text: '突触颜色', decidedBy: 'model', chosenProjectId: a.projectId, taskId: task.id, now: 500 })
  const examples = recentPlacements(db, { query: '突触' })
  assert.equal(examples.length, 2)
  assert.equal(examples[0].evidence, 'human-confirmed')
  assert.equal(examples[0].taskId, task.id)
  assert.equal(examples[1].evidence, 'unconfirmed-prediction')
})

test('驳回记录可检索且保留备注，不把普通驳回当作工作区永久禁用', t => {
  const { db, a } = setup(t)
  recordAttribution(db, { text: '突触圆点偏移', decidedBy: 'rejected', reason: '应该继续原图谱卡', candidates: [{ projectId: a.projectId }], now: 300 })
  const records = rejectedPlacements(db, { query: '圆点偏移' })
  assert.equal(records.length, 1)
  assert.match(records[0].note, /原图谱卡/)
  assert.match(records[0].meaning, /不等于/)
  assert.deepEqual(rejectedPlacements(db, { query: '临床病例统计' }), [])
})

test('相近候选和不在本次上下文的目标不允许高置信自动路由', t => {
  const { db, a, b } = setup(t)
  const task = createTask(db, { projectId: a.projectId, title: '图谱', now: 200 }).task
  const profiles = buildWorkspaceProfiles(db)
  const result = validateModelAttribution(db, { action: 'new', projectId: a.projectId, confidence: 0.9,
    alternatives: [{ action: 'new', projectId: b.projectId, confidence: 0.86 }] }, profiles.active, profiles)
  assert.equal(result.confidence, 0.6)
  profiles.workspaces.forEach(w => { w.cards = [] })
  const missing = validateModelAttribution(db, { action: 'append', targetTaskId: task.id, projectId: a.projectId, confidence: 0.99 }, profiles.active, profiles)
  assert.equal(missing.project, null)
  assert.equal(missing.confidence, 0)
})

test('项目日志及母子关系可供归口参考，只读且不跨越记忆根目录', t => {
  const { db, a, b } = setup(t)
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-routing-memory-'))
  t.after(() => { assert.ok(path.basename(root).startsWith('hub-routing-memory-')); fs.rmSync(root, { recursive: true, force: true }) })
  const dir = path.join(root, 'projects', 'abcdef123456')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'KEY.md'), '此项目负责关系图谱与突触坐标', 'utf8')
  fs.writeFileSync(path.join(dir, 'MEMORY.md'), '最近已处理突触定位，下一步检查圆点', 'utf8')
  db.prepare(`INSERT INTO workspace_nodes(workspace_id,project_id,native_id,title,path,memory_dir_name,parent_id) VALUES(?,?,?,?,?,?,?)`)
    .run('wa', a.projectId, 'wa', '图谱', 'C:\\fake\\plugins', 'abcdef123456', 'wb')
  const profiles = buildWorkspaceProfiles(db, { text: '突触定位', memoriesRoot: root })
  const item = profiles.workspaces.find(w => w.projectId === a.projectId)
  assert.equal(item.parentWorkspaceId, 'wb')
  assert.match(item.memory, /突触坐标/)
  assert.match(item.progress, /下一步检查/)
  assert.equal(fs.readFileSync(path.join(dir, 'KEY.md'), 'utf8'), '此项目负责关系图谱与突触坐标')
})

test('宿主会话检索传入 AbortSignal，降级时不影响归口', async () => {
  const evidence = await searchRoutingSessions({ sessionController: { async search(request, signal) {
    signal.throwIfAborted()
    return { items: [{ sessionId: 's1', snippet: '关系图谱圆点对位修复' }] }
  } } }, '关系图谱圆点')
  assert.equal(evidence.s1.length, 1)
  assert.deepEqual(await searchRoutingSessions({ sessionController: { async search() { throw new Error('unavailable') } } }, '关系图谱'), {})
  assert.deepEqual(await searchRoutingSessions({ sessionController: { search() { throw new Error('sync failure') } } }, '关系图谱'), {})
})

test('模型能区分追加、串联和并联；低置信确认后保留关系类型', async t => {
  const { db, a } = setup(t)
  const parent = createTask(db, { projectId: a.projectId, title: '图谱修复', now: 200 }).task
  for (const action of ['serial', 'parallel']) {
    let payload
    const judged = await attributeWithModel(db, { agentDefaultModel: { currentSelection: () => ({ provider: 'test', model: 'test' }) }, llm: {
      async prepareCall(config, signal) { signal.throwIfAborted(); return { config, stream: async function* (input) {
        payload = JSON.parse(input.messages[0].content[0].text)
        yield { type: 'text-delta', text: JSON.stringify({ action, targetTaskId: parent.id, confidence: 0.9, reason: '明确关系' }) }
      } } }
    } }, '图谱修复后再做交付')
    assert.equal(judged.attribution.action, action)
    assert.ok(payload.coverage)
    assert.ok(Array.isArray(payload.rejectedPlacements))
    const result = ingestRequirement(db, { text: `新交付${action}`, attribution: judged.attribution, now: 400 })
    assert.equal(result.task.relation, action)
    assert.equal(result.task.parentTaskId, parent.id)
    let pendingId
    try { ingestRequirement(db, { text: `低置信${action}`, attribution: { ...judged.attribution, confidence: 0.4 }, now: 500 }) }
    catch (error) { pendingId = error.details.pendingId }
    assert.ok(pendingId)
    const confirmed = resolvePending(db, { id: pendingId, action: 'confirm', now: 600 })
    assert.equal(confirmed.task.relation, action)
  }
})

test('人工改选其他工作区不会沿用首个候选卡片', t => {
  const { db, a, b } = setup(t)
  const parent = createTask(db, { projectId: a.projectId, title: '图谱修复', now: 200 }).task
  const pending = recordPending(db, { text: '另一件独立任务', source: 'direct', candidates: [
    { kind: 'task', taskId: parent.id, projectId: a.projectId, intent: 'append' },
    { kind: 'project', projectId: b.projectId }
  ], reason: 'low-confidence', now: 300 })
  const result = resolvePending(db, { id: pending.id, action: 'confirm', projectId: b.projectId, now: 400 })
  assert.equal(result.task.projectId, b.projectId)
  assert.notEqual(result.task.id, parent.id)
})

test('相同需求曾被驳回时必须确认，后续人工纠正可解除此限制', async t => {
  const { db, a } = setup(t)
  const task = createTask(db, { projectId: a.projectId, title: '图谱', now: 200 }).task
  const text = '修复突触圆点对位'
  recordAttribution(db, { text, decidedBy: 'rejected', reason: '目标不对', now: 300 })
  const ctx = { agentDefaultModel: { currentSelection: () => ({ provider: 'test', model: 'test' }) }, llm: {
    async prepareCall(config) { return { config, stream: async function* () {
      yield { type: 'text-delta', text: JSON.stringify({ action: 'append', targetTaskId: task.id, confidence: 0.99 }) }
    } } }
  } }
  const before = await attributeWithModel(db, ctx, text)
  assert.equal(before.attribution.confidence, 0.5)
  recordAttribution(db, { text, decidedBy: 'confirm', chosenProjectId: a.projectId, taskId: task.id, now: 400 })
  const after = await attributeWithModel(db, ctx, text)
  assert.equal(after.attribution.confidence, 0.99)
})

test('卡片过多时保留最相关旧卡，并明确报告上下文未包含的数量', t => {
  const { db, a } = setup(t)
  const old = createTask(db, { projectId: a.projectId, title: '突触圆点对位', now: 200 }).task
  for (let i = 0; i < 100; i++) createTask(db, { projectId: a.projectId, title: `其他任务${i}`, requirement: '普通需求'.repeat(80), now: 300 + i })
  const profiles = buildWorkspaceProfiles(db, { text: '突触圆点' })
  assert.equal(flat(profiles)[0].taskId, old.id)
  assert.ok(profiles.coverage.omittedCards > 0)
  assert.ok(JSON.stringify(profiles.workspaces).length <= 32000)
})

test('用户拖动的会话同步非执行卡片归属，运行中任务延后且不修改需求', t => {
  const { db, a, b } = setup(t)
  db.prepare(`INSERT INTO workspace_nodes(workspace_id,project_id,native_id,title,path,memory_dir_name) VALUES(?,?,?,?,?,?)`)
    .run('wb', b.projectId, 'wb', '临床分析', 'C:\\fake\\clinical', 'abcdef123456')
  const idle = createTask(db, { projectId: a.projectId, title: '旧位置', requirement: '保留需求', now: 200 }).task
  recordAttribution(db, { text: '保留需求', decidedBy: 'confirm', chosenProjectId: a.projectId, taskId: idle.id, now: 250 })
  db.prepare('UPDATE tasks SET assignment_session_id=? WHERE task_id=?').run('idle-session', idle.id)
  const busy = createTask(db, { projectId: a.projectId, title: '正在运行', now: 210 }).task
  enqueueTask(db, { taskId: busy.id, now: 220 })
  claimTask(db, { taskId: busy.id, actor: 'worker', sessionId: 'busy-session', now: 230 })
  for (const sid of ['idle-session', 'busy-session']) db.prepare('INSERT INTO session_workspace_claims(session_id,workspace_id,created_at,updated_at) VALUES(?,?,?,?)').run(sid, 'wb', 300, 300)
  const result = reconcileSessionClaims(db, { now: 400 })
  assert.deepEqual(result.moved, [idle.id])
  assert.equal(result.pending[0].taskId, busy.id)
  assert.equal(db.prepare('SELECT project_id FROM tasks WHERE task_id=?').get(idle.id).project_id, b.projectId)
  assert.equal(db.prepare('SELECT project_id FROM tasks WHERE task_id=?').get(busy.id).project_id, a.projectId)
  assert.equal(db.prepare('SELECT text FROM requirements WHERE task_id=?').get(idle.id).text, '保留需求')
  const example = recentPlacements(db, { query: '保留需求' })[0]
  assert.equal(example.projectId, b.projectId)
  assert.equal(example.previousProjectId, a.projectId)
  assert.equal(example.workspace, b.title)
  assert.equal(reconcileSessionClaims(db, { now: 500 }).moved.length, 0)
})
