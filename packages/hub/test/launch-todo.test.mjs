import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createTask, getTask } from '../lib/ledger.js'
import * as ledger from '../lib/ledger.js'
import { setBindings } from '../lib/skills.js'
import { launchTask } from '../lib/launcher.js'

/* claim 只接受 queued。以前 launchTask 直接 claim，于是停在 todo 的卡
 * （「待执行任务」里从没跑过的、定时到点的、刚确认落卡的新卡）
 * 一启动就抛 INVALID_TRANSITION，外面只看到“没反应”。
 * 2026-11-25 实测：定时卡 schedule_at 被清掉了，却没有任何 claim 事件。 */

function setup() {
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'ws-launch',
    rootPath: path.join(os.tmpdir(), 'launch-ws'),
    title: 'launch ws',
    now: 100
  })
  return { db, project }
}

/* 最小 ctx：不建真会话，只记录有没有被调到。 */
function fakeCtx(record) {
  return {
    get: () => null,
    agents: {
      get: () => null,
      create: async (input) => {
        record.createdSessionId = input && input.sessionId ? input.sessionId : ''
        record.agentOptions = input && input.agentOptions ? input.agentOptions : null
        record.followups = record.followups || []
        const agent = {
          followup: (message) => {
            const blocks = message && message.content
            const text = Array.isArray(blocks)
              ? blocks.map((b) => (b && b.type === 'text' ? b.text : '')).join('')
              : String(blocks || message || '')
            record.followups.push(text)
          }
        }
        return { agent }
      }
    }
  }
}

test('todo 的卡能直接启动（先自动入队再 claim）', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '美化页面', requirement: '把卡片显示方式改一下', now: 200 }).task
  assert.equal(getTask(db, created.id).state, 'todo', '新卡默认是 todo')

  const record = {}
  const result = await launchTask({ db, ctx: fakeCtx(record), ledger, taskId: created.id, logger: { warn() {} } })

  assert.equal(result.ok, true, '应当启动成功：' + (result.error || ''))
  assert.ok(record.followups && record.followups.length === 1, '应当派发一次需求')
  const kinds = db.prepare('SELECT kind FROM task_events WHERE task_id = ? ORDER BY seq').all(created.id).map((r) => r.kind)
  assert.ok(kinds.includes('enqueue'), '应当留下入队事件')
  assert.ok(kinds.includes('claim'), '应当留下申领事件')
})

test('启动成功后回写 launchedAt 并清掉残留 launchError（已执行卡不冒回待执行）', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '已执行卡', requirement: '做点事', now: 200 }).task
  ledger.enqueueTask(db, { taskId: created.id, actor: 'test', now: 300 })
  /* 模拟上一轮误写的 launchError 残留。 */
  ledger.updateTaskMeta(db, { taskId: created.id, launchError: '无法核实该会话当前的执行轮次', actor: 'test', now: 310 })

  const result = await launchTask({ db, ctx: fakeCtx({}), ledger, taskId: created.id, logger: { warn() {} } })
  assert.equal(result.ok, true, '应当启动成功：' + (result.error || ''))

  const meta = JSON.parse(db.prepare('SELECT card_meta FROM tasks WHERE task_id = ?').get(created.id).card_meta || '{}')
  assert.ok(Number(meta.launchedAt) > 0, 'launchedAt 必须回写，看板 ranBefore 才判得出跑过')
  assert.equal(meta.launchError || '', '', '残留的 launchError 必须清掉')
})

test('queued 的卡不多此一举再入队', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '已排队', requirement: '做点事', now: 200 }).task
  ledger.enqueueTask(db, { taskId: created.id, actor: 'test', now: 300 })
  const before = db.prepare("SELECT COUNT(*) c FROM task_events WHERE task_id = ? AND kind = 'enqueue'").get(created.id).c

  const result = await launchTask({ db, ctx: fakeCtx({}), ledger, taskId: created.id, logger: { warn() {} } })
  assert.equal(result.ok, true, '应当启动成功：' + (result.error || ''))
  const after = db.prepare("SELECT COUNT(*) c FROM task_events WHERE task_id = ? AND kind = 'enqueue'").get(created.id).c
  assert.equal(after, before, 'queued 的卡不应重复入队')
})

/* ctx 里带宿主默认模型：用来验证会话不再“无 provider/model”。 */
function fakeCtxWithModel(record, selection) {
  const base = fakeCtx(record)
  return Object.assign({}, base, {
    get: (name) => (name === 'agentDefaultModel' ? { currentSelection: () => selection } : null)
  })
}

test('启动会话必须带 provider/model（否则第一轮直接报错）', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '定时卡', requirement: '做点事', now: 200 }).task

  const record = {}
  const result = await launchTask({
    db,
    ctx: fakeCtxWithModel(record, { provider: 'baidu', model: 'deepseek-v4.1-flash' }),
    ledger,
    taskId: created.id,
    logger: { warn() {} }
  })
  assert.equal(result.ok, true, '应当启动成功：' + (result.error || ''))
  assert.ok(record.agentOptions, 'create 必须收到 agentOptions')
  assert.equal(record.agentOptions.provider, 'baidu')
  assert.equal(record.agentOptions.model, 'deepseek-v4.1-flash')
})

test('卡片自己记了模型时优先用它', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '带模型', requirement: '做事', now: 200 }).task
  ledger.updateTaskMeta(db, {
    taskId: created.id,
    modelProvider: 'trae',
    modelId: 'deepseek-v4.1-flash',
    actor: 'test',
    now: 300
  })

  const record = {}
  await launchTask({
    db,
    ctx: fakeCtxWithModel(record, { provider: 'baidu', model: 'x' }),
    ledger,
    taskId: created.id,
    logger: { warn() {} }
  })
  assert.equal(record.agentOptions.provider, 'trae', '卡片记的模型优先于宿主默认')
})

test('停过的卡重新启动时 end_reason 被清掉', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '停过的', requirement: '继续做', now: 200 }).task
  ledger.enqueueTask(db, { taskId: created.id, actor: 'test', now: 300 })
  ledger.cancelTask(db, { taskId: created.id, actor: 'user', reason: '手动停', now: 400 })
  const stopped = db.prepare('SELECT state, end_reason FROM tasks WHERE task_id = ?').get(created.id)
  assert.equal(stopped.end_reason, 'stopped')

  const result = await launchTask({ db, ctx: fakeCtx({}), ledger, taskId: created.id, logger: { warn() {} } })
  assert.equal(result.ok, true, '应当能重启：' + (result.error || ''))
  const row = db.prepare('SELECT end_reason FROM tasks WHERE task_id = ?').get(created.id)
  assert.notEqual(row.end_reason, 'stopped', '重启后不该还挂着已停止标记')
})

/* 给已经排好队、干净无标记的卡补一个「几点跑」——追问排时间就走这条。
 * 不加 wantsSchedule 判断的话，enqueue 会直接 early-return，时间根本写不进去。 */

test('干净的 queued 卡也能设置定时', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '待排', requirement: '到点再做', now: 200 }).task
  ledger.enqueueTask(db, { taskId: created.id, actor: 'test', now: 300 })
  assert.equal(db.prepare('SELECT schedule_at FROM tasks WHERE task_id = ?').get(created.id).schedule_at, 0)

  const when = 900000
  ledger.enqueueTask(db, { taskId: created.id, actor: 'user', scheduleAt: when, now: 400 })
  const row = db.prepare('SELECT state, schedule_at FROM tasks WHERE task_id = ?').get(created.id)
  assert.equal(row.state, 'queued')
  assert.equal(row.schedule_at, when, '定时时间要写进去')
})

test('时间没变就不重复入队', (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '同时间', requirement: 'x', now: 200 }).task
  const when = 700000
  ledger.enqueueTask(db, { taskId: created.id, actor: 'test', scheduleAt: when, now: 300 })
  const before = db.prepare("SELECT COUNT(*) c FROM task_events WHERE task_id = ? AND kind = 'enqueue'").get(created.id).c
  ledger.enqueueTask(db, { taskId: created.id, actor: 'test', scheduleAt: when, now: 400 })
  const after = db.prepare("SELECT COUNT(*) c FROM task_events WHERE task_id = ? AND kind = 'enqueue'").get(created.id).c
  assert.equal(after, before, '同一时间重复调用不应再记事件')
})

/* Host 进程启动（落卡确认 / 定时 / 显式追加）用的也是 launcher.js 自己的 buildPrompt，
 * 以前它只发需求原文，于是这批卡都没有技能提示——只有浏览器看板 launchCard 才有。
 * 现在两条路径共用同一形态，且措辞是 index.js SELF_PROMPT_MARKS 认得的标记，
 * 宿主回放时不会被误记成新需求版本。 */
test('落卡启动的 prompt 带卡片级技能提示', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '美化页面', requirement: '把卡片显示方式改一下', now: 200 }).task
  setBindings(db, { scope: 'task', scopeKey: created.id, skills: ['r-package', 'ui-design'] })

  const record = {}
  const result = await launchTask({ db, ctx: fakeCtx(record), ledger, taskId: created.id, logger: { warn() {} } })
  assert.equal(result.ok, true, '应当启动成功：' + (result.error || ''))
  assert.equal(record.followups.length, 1)
  const prompt = record.followups[0]
  assert.ok(prompt.indexOf('相关时优先参考 skill：r-package → ui-design') >= 0,
    '卡片级绑定要以条件提示出现：' + prompt)
  assert.ok(prompt.indexOf('把卡片显示方式改一下') >= 0, '需求原文仍要在')
})

test('没有技能绑定时不拼提示', async (t) => {
  const { db, project } = setup()
  t.after(() => db.close())
  const created = createTask(db, { projectId: project.projectId, title: '普通卡', requirement: '做点事', now: 200 }).task

  const record = {}
  const result = await launchTask({ db, ctx: fakeCtx(record), ledger, taskId: created.id, logger: { warn() {} } })
  assert.equal(result.ok, true)
  assert.equal(record.followups[0].indexOf('相关时优先参考 skill'), -1, '无绑定不该出现空提示')
})