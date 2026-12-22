import assert from 'node:assert/strict'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { addProjectAlias, registerProject } from '../lib/identity.js'
import {
  answerQuestion,
  appendRequirement,
  claimTask,
  completeTask,
  getQuestion,
  getTask,
  moveTask,
  requestInfo,
  treeStatus,
  verifyTask
} from '../lib/ledger.js'
import {
  WECHAT_INGRESS_CONTRACT,
  classifyRelation,
  ingestRequirement,
  ingestWeChat,
  listPending,
  resolvePending,
  resolveProjectForText
} from '../lib/ingress.js'
import { listSources, normalizeSourceKey, patchSource } from '../lib/sources.js'

function setup() {
  const db = openHubDb()
  const w1 = registerProject(db, {
    workspaceId: 'w1',
    rootPath: 'C:\\fake\\数据分析agent',
    title: '数据分析',
    now: 100
  })
  const w2 = registerProject(db, {
    workspaceId: 'w2',
    rootPath: 'C:\\fake\\示例项目B',
    title: '示例项目B',
    now: 100
  })
  return { db, w1, w2 }
}

function doneTask(db, taskId, actor = 'worker-1', now = 5000) {
  claimTask(db, { taskId, actor, leaseMs: 60_000, now })
  completeTask(db, { taskId, actor, fence: getTask(db, taskId).fence, summary: '完成', now: now + 10 })
  verifyTask(db, { taskId, decision: 'pass', verifier: 'user', now: now + 20 })
}

test('归口：显式 id 优先；标题/目录名命中可自动；多项目无法判断时报候选', () => {
  const { db, w1, w2 } = setup()
  assert.equal(resolveProjectForText(db, '整理示例项目B的数据').project.projectId, w2.projectId)
  assert.equal(resolveProjectForText(db, '数据分析agent 继续跑').project.projectId, w1.projectId)

  const explicit = ingestRequirement(db, {
    text: '做一件不点名的事',
    workspaceId: 'w1',
    now: 200
  })
  assert.equal(explicit.project.projectId, w1.projectId)
  assert.equal(explicit.task.state, 'queued')

  assert.throws(
    () => resolveProjectForText(db, '帮我做一下这个'),
    (error) => error.code === 'WORKSPACE_AMBIGUOUS' && error.details.candidates.length === 2
  )
  db.close()
})

test('别名归口：用户确认过的别名优先于模糊文本', () => {
  const { db, w1 } = setup()
  addProjectAlias(db, { projectId: w1.projectId, alias: '脑图', now: 150 })
  const result = ingestRequirement(db, { text: '脑图再补一页', now: 200 })
  assert.equal(result.project.projectId, w1.projectId)
  assert.equal(result.decision.action, 'create_root')
  db.close()
})

test('串联：子卡 blocked，父卡验收通过后自动 queued', () => {
  const { db, w1 } = setup()
  const parent = ingestRequirement(db, { text: '先做基线分析', workspaceId: 'w1', now: 200 }).task
  const child = ingestRequirement(db, {
    text: '基于上面的结果再做敏感性分析',
    workspaceId: 'w1',
    targetTaskId: parent.id,
    intent: 'serial',
    now: 210
  }).task
  assert.equal(child.relation, 'serial')
  /* 四态模型：串联语义取消，子卡建好即入队（不再有 blocked 等父卡）。 */
  assert.equal(child.state, 'queued')

  doneTask(db, parent.id, 'worker-1', 1000)
  const unblocked = getTask(db, child.id)
  assert.equal(unblocked.state, 'queued')
  assert.ok(treeStatus(db, parent.id).nodes.some((node) => node.id === child.id))
  assert.equal(treeStatus(db, parent.id).complete, false)

  doneTask(db, child.id, 'worker-2', 2000)
  const tree = treeStatus(db, parent.id)
  assert.equal(tree.complete, true)
  assert.equal(tree.counts.done, 2)
  db.close()
})

test('并联：子卡创建即入队，父卡完成不等待子卡', () => {
  const { db, w1 } = setup()
  const parent = ingestRequirement(db, { text: '整理主表', workspaceId: 'w1', now: 200 }).task
  const sibling = ingestRequirement(db, {
    text: '另外把附表也整理一下',
    workspaceId: 'w1',
    targetTaskId: parent.id,
    intent: 'parallel',
    now: 210
  }).task
  assert.equal(sibling.relation, 'parallel')
  assert.equal(sibling.state, 'queued')

  doneTask(db, parent.id, 'worker-1', 1000)
  assert.equal(getTask(db, parent.id).state, 'done')
  assert.equal(getTask(db, sibling.id).state, 'queued')
  assert.equal(treeStatus(db, parent.id).complete, false)

  doneTask(db, sibling.id, 'worker-2', 2000)
  assert.equal(treeStatus(db, parent.id).complete, true)
  db.close()
})

test('追加：同一张卡上增加需求版本，不新建卡', () => {
  const { db, w1 } = setup()
  const task = ingestRequirement(db, { text: '生成分析报告', workspaceId: 'w1', now: 200 }).task
  const appended = ingestRequirement(db, {
    text: '报告里补充一版按访视分组的图',
    workspaceId: 'w1',
    targetTaskId: task.id,
    intent: 'append',
    now: 210
  })
  assert.equal(appended.created, false)
  assert.equal(appended.task.id, task.id)
  assert.equal(appended.task.requirementVersion, 2)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 1)
  db.close()
})

test('关系不明：同一张卡有目标但无 intent 时返回 RELATION_AMBIGUOUS', () => {
  const { db, w1 } = setup()
  const task = ingestRequirement(db, { text: '做 A', workspaceId: 'w1', now: 200 }).task
  assert.throws(
    () =>
      ingestRequirement(db, {
        text: '补充一下口径',
        workspaceId: 'w1',
        targetTaskId: task.id,
        now: 210
      }),
    (error) => error.code === 'RELATION_AMBIGUOUS' && error.details.suggestion.relation === 'append'
  )
  db.close()
})

test('waiting/answer：结构化提问释放租约，回答候选项后回到 queued', () => {
  const { db, w1 } = setup()
  const task = ingestRequirement(db, { text: '做 B', workspaceId: 'w1', now: 200 }).task
  claimTask(db, { taskId: task.id, actor: 'worker-1', leaseMs: 60_000, now: 300 })
  const info = requestInfo(db, {
    taskId: task.id,
    actor: 'worker-1',
    question: '统计口径用哪个？',
    options: [{ id: 'v1', label: '只算访视 1' }, { id: 'all', label: '全部访视' }],
    reason: '缺少口径',
    now: 400
  })
  /* 四态模型：提问不占状态位，卡留在 queued，问题挂在 waitingQuestionId 上。 */
  assert.equal(info.task.state, 'queued')
  assert.equal(info.task.waitingQuestionId, info.question.id)
  assert.equal(info.task.lease, null)
  assert.equal(info.question.options.length, 2)
  assert.equal(info.question.allowCustom, true)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM project_locks').get().n, 0)

  assert.throws(
    () =>
      completeTask(db, {
        taskId: task.id,
        actor: 'worker-1',
        fence: info.task.fence,
        summary: '旧执行',
        now: 410
      }),
    (error) => error.code === 'INVALID_TRANSITION'
  )

  const answered = answerQuestion(db, {
    questionId: info.question.id,
    optionId: 'v1',
    actor: 'user',
    now: 420
  })
  assert.equal(answered.task.state, 'queued')
  assert.equal(answered.task.waitingReason, null)
  assert.equal(answered.requirementVersion, 2)
  assert.equal(getQuestion(db, info.question.id).status, 'answered')
  assert.equal(getQuestion(db, info.question.id).answerOptionId, 'v1')

  // 同一问题重复回答走幂等回放，不新增需求版本
  const replay = answerQuestion(db, { questionId: info.question.id, optionId: 'v1', actor: 'user', now: 430 })
  assert.equal(replay.duplicate, true)
  assert.equal(replay.task.requirementVersion, 2)

  // 自由文本仍可补充需求，但会撤回未回答的问题
  const resumed = appendRequirement(db, {
    taskId: task.id,
    text: '统计口径：只算访视 1',
    actor: 'user',
    now: 440
  })
  assert.equal(resumed.task.state, 'queued')
  assert.equal(resumed.task.waitingReason, null)
  db.close()
})

test('归口纠正：move 移动整棵子树；运行中拒绝移动', () => {
  const { db, w1, w2 } = setup()
  const parent = ingestRequirement(db, { text: '做 C', workspaceId: 'w1', now: 200 }).task
  const child = ingestRequirement(db, {
    text: '接着做 C2',
    workspaceId: 'w1',
    targetTaskId: parent.id,
    intent: 'serial',
    now: 210
  }).task

  const moved = moveTask(db, { taskId: parent.id, targetProjectId: w2.projectId, now: 300 })
  assert.equal(moved.moved, 2)
  assert.equal(getTask(db, parent.id).projectId, w2.projectId)
  assert.equal(getTask(db, child.id).projectId, w2.projectId)

  claimTask(db, { taskId: parent.id, actor: 'worker-1', now: 400 })
  assert.throws(
    () => moveTask(db, { taskId: parent.id, targetProjectId: w1.projectId, now: 410 }),
    (error) => error.code === 'TASK_RUNNING'
  )
  db.close()
})

test('微信适配器只保留契约位：ingestWeChat 仍 501，且不写任务', () => {
  const { db } = setup()
  assert.throws(() => ingestWeChat(), (error) => error.code === 'NOT_IMPLEMENTED')
  assert.equal(WECHAT_INGRESS_CONTRACT.status, 'not-implemented')
  assert.ok(WECHAT_INGRESS_CONTRACT.openQuestions.length >= 5)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 0)
  db.close()
})

test('通用入口接受外部渠道并登记来源：channel 可区分、回执可查', () => {
  const { db } = setup()
  // 建卡模式默认 confirm（保守）；要验证直接落卡，先给渠道切到 auto。
  patchSource(db, { key: 'wecom', createMode: 'auto', now: 150 })
  patchSource(db, { key: 'wechat', createMode: 'auto', now: 150 })
  const result = ingestRequirement(db, {
    text: '数据分析：给附表加一列基线',
    channel: 'wecom',
    sourceLabel: '企业微信',
    sourceRef: 'msg-1001',
    sender: 'zhangsan',
    workspaceId: 'w1',
    now: 200
  })
  assert.equal(result.task.channel, 'wecom')
  // tasks.source 受 CHECK 约束，只表达入库类别；渠道身份看 channel。
  assert.equal(result.task.source, 'direct')
  assert.equal(result.source.key, 'wecom')
  assert.equal(result.source.label, '企业微信')

  const receipt = db
    .prepare('SELECT * FROM ingress_receipts WHERE source = ? AND external_id = ?')
    .get('wecom', 'msg-1001')
  assert.equal(receipt.task_id, result.task.id)
  assert.equal(receipt.sender, 'zhangsan')

  const replay = ingestRequirement(db, {
    text: '数据分析：给附表加一列基线',
    channel: 'wecom',
    sourceRef: 'msg-1001',
    workspaceId: 'w1',
    now: 210
  })
  assert.equal(replay.replayed, true)
  assert.equal(replay.task.id, result.task.id)

  const wechat = ingestRequirement(db, {
    text: '数据分析：补一张趋势图',
    source: 'wechat',
    workspaceId: 'w1',
    now: 220
  })
  assert.equal(wechat.task.source, 'wechat')
  assert.equal(wechat.task.channel, 'wechat')

  const sources = listSources(db)
  const wecom = sources.find((item) => item.key === 'wecom')
  assert.equal(wecom.label, '企业微信')
  assert.ok(wecom.tasks >= 1)
  assert.ok(wecom.receipts >= 1)
  assert.equal(sources.find((item) => item.key === 'direct').kind, 'local')
  db.close()
})

test('未匹配工作区只给建议，绝不建目录/登记工作区', () => {
  const { db } = setup()
  let captured = null
  try {
    ingestRequirement(db, { text: '给这个目录做点事', channel: 'other', now: 300 })
  } catch (error) {
    captured = error
  }
  assert.ok(captured, '应当拒绝需要新建工作区的需求')
  assert.equal(captured.code, 'WORKSPACE_AMBIGUOUS')
  assert.ok(Array.isArray(captured.details.candidates))
  // 建议对象可选访问：字段调整也不会因 TypeError 误判。
  assert.equal(captured.details.suggestion?.canCreateWorkspace, false)
  assert.ok(String(captured.details.suggestion?.hint || '').includes('dsh'))
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 0)
  db.close()
})

test('建卡模式与待确认队列：默认需确认、切自动直接落卡、落卡/驳回可闭环', () => {
  const { db, w1 } = setup()
  // 默认 confirm：判得准也先不落卡，进队列并带上候选与置信度。
  const queued = ingestRequirement(db, {
    text: '数据分析：给附表加一列基线',
    channel: 'wecom',
    sender: 'lisi',
    workspaceId: 'w1',
    now: 400
  })
  assert.equal(queued.created, false)
  assert.equal(queued.task, null)
  assert.equal(queued.pending.reason, 'confirm')
  assert.equal(queued.pending.candidates[0].projectId, w1.projectId)
  assert.equal(queued.pending.candidates[0].score, 1)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 0)

  const list = listPending(db)
  assert.equal(list.count, 1)
  assert.equal(list.pending[0].text, '数据分析：给附表加一列基线')
  assert.equal(list.pending[0].sender, 'lisi')

  // 一键落卡：绕过 confirm 模式，回执与队列状态一起落。
  const resolved = resolvePending(db, { id: queued.pending.id, action: 'confirm', projectId: w1.projectId, now: 410 })
  assert.equal(resolved.task.channel, 'wecom')
  assert.equal(resolved.pending.status, 'resolved')
  assert.equal(resolved.pending.taskId, resolved.task.id)
  assert.equal(listPending(db).count, 0)
  const receipt = db.prepare('SELECT * FROM ingress_receipts WHERE task_id = ?').get(resolved.task.id)
  assert.equal(receipt.source, 'wecom')

  // 驳回：不建卡，留痕，队列清空。
  const second = ingestRequirement(db, { text: '数据分析：再补一张图', channel: 'wecom', workspaceId: 'w1', now: 420 })
  const rejected = resolvePending(db, { id: second.pending.id, action: 'reject', note: '不需要', now: 430 })
  assert.equal(rejected.task, null)
  assert.equal(rejected.pending.status, 'rejected')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 1)

  // 已处理过的项不能重复处理。
  assert.throws(() => resolvePending(db, { id: second.pending.id, action: 'confirm', now: 431 }), (error) => error.code === 'PENDING_CLOSED')

  // 切到自动：高置信直接落卡；判不准仍然进队列并抛候选。
  patchSource(db, { key: 'wecom', createMode: 'auto', now: 440 })
  const auto = ingestRequirement(db, { text: '数据分析：自动模式落卡', channel: 'wecom', workspaceId: 'w1', now: 450 })
  assert.ok(auto.task)
  let ambiguous = null
  try {
    ingestRequirement(db, { text: '这件事你看着办', channel: 'wecom', now: 460 })
  } catch (error) {
    ambiguous = error
  }
  assert.equal(ambiguous.code, 'WORKSPACE_AMBIGUOUS')
  assert.ok(ambiguous.details.pendingId)

  // 同一外部消息不重复排队；内容不一致则报冲突。
  patchSource(db, { key: 'wecom', createMode: 'confirm', now: 470 })
  const dupA = ingestRequirement(db, { text: '数据分析：同一条消息', channel: 'wecom', sourceRef: 'm-9', workspaceId: 'w1', now: 480 })
  const dupB = ingestRequirement(db, { text: '数据分析：同一条消息', channel: 'wecom', sourceRef: 'm-9', workspaceId: 'w1', now: 490 })
  assert.equal(dupA.pending.id, dupB.pending.id)
  assert.throws(
    () => ingestRequirement(db, { text: '数据分析：换了个内容', channel: 'wecom', sourceRef: 'm-9', workspaceId: 'w1', now: 500 }),
    (error) => error.code === 'INGRESS_CONFLICT'
  )
  db.close()
})

test('建卡前确认优先于模型置信度：confirm 渠道高置信也进待确认，auto 渠道直接落卡', () => {
  const { db, w2 } = setup()
  /* 微信设成「建卡前确认」：即便模型判定 0.92 且归属明确，也不许绕过确认。 */
  patchSource(db, { key: 'wechat', createMode: 'confirm', now: 100 })
  const high = ingestRequirement(db, {
    text: 'MG研究：再分析 MSE 持续时间与中位时间',
    channel: 'wechat',
    sender: '群成员',
    attribution: { projectId: w2.projectId, confidence: 0.92, reason: '归 MG 研究' },
    now: 200
  })
  assert.ok(!high.task, 'confirm 渠道不应直接建卡')
  assert.ok(high.pending && high.pending.id, '应进落卡确认队列')
  assert.equal(listPending(db).count, 1)
  const confirmed = resolvePending(db, { id: high.pending.id, action: 'confirm', now: 300 })
  assert.ok(confirmed.task, '人点落卡后才建卡')

  /* 同模型高置信，auto 渠道直接落卡、不进队列。 */
  patchSource(db, { key: 'wecom', createMode: 'auto', now: 400 })
  const auto = ingestRequirement(db, {
    text: 'wecom：高置信直接落卡',
    channel: 'wecom',
    attribution: { projectId: w2.projectId, confidence: 0.92, reason: '归 MG 研究' },
    now: 500
  })
  assert.ok(auto.task, 'auto 渠道高置信应直接建卡')
  assert.ok(!auto.pending, 'auto 渠道不应进队列')
})

test('classifyRelation 只给建议，冲突信号返回低置信度', () => {
  assert.equal(classifyRelation('改成按访视分组').relation, 'append')
  assert.equal(classifyRelation('等基线跑完再做敏感性').relation, 'serial')
  assert.equal(classifyRelation('另外把附表也做一下').relation, 'parallel')
  assert.equal(classifyRelation('同时基于旧结果再改一版').relation, null)
})
