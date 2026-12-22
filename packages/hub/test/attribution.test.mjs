import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import { attributeWithModel, buildWorkspaceProfiles, compactPayloadForLlm } from '../lib/attribution.js'
import { openHubDb } from '../lib/db.js'
import { API_PREFIX, createHttpHandler } from '../lib/http.js'
import { registerProject } from '../lib/identity.js'
import { ingestRequirement, listPending, recordPending, resolvePending } from '../lib/ingress.js'
import { listAttributionHistory } from '../lib/attribution-history.js'
import { claimTask, createTask, enqueueTask, getTask, launchReport } from '../lib/ledger.js'

function setup() {
  const db = openHubDb()
  const w1 = registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\数据集整理', title: '数据集整理', now: 100 })
  const w2 = registerProject(db, { workspaceId: 'w2', rootPath: 'C:\\fake\\病例计数', title: '病例计数', now: 100 })
  return { db, w1, w2 }
}

function fakeCtx(reply, options = {}) {
  const prompts = options.prompts || []
  return {
    prompts,
    get(name) {
      if (name === 'sessionController') {
        return {
          prompt: async (request) => {
            if (options.promptFails) throw new Error('prompt down')
            prompts.push(request)
            return { accepted: true }
          }
        }
      }
      if (name === 'llm') {
        return {
          prepareCall: async (config) => ({
            config,
            stream: async function* () {
              if (options.throwOnCall) throw new Error('model down')
              yield { type: 'text-delta', text: JSON.stringify(reply) }
              yield { type: 'finish', reason: { kind: 'stop' } }
            }
          })
        }
      }
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'test-provider', model: 'test-model' }) }
      }
      return undefined
    }
  }
}

function fakeRequest(method, pathname, body) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')]
  const req = Readable.from(chunks)
  req.method = method
  req.url = pathname
  req.headers = {}
  return req
}

async function call(handler, method, pathname, body) {
  const state = { status: 0, body: '' }
  await handler(fakeRequest(method, pathname, body), {
    writeHead(status) { state.status = status },
    end(chunk) { state.body = chunk ? String(chunk) : '' }
  })
  return { status: state.status, json: state.body ? JSON.parse(state.body) : null }
}

test('工作区画像带最近需求，且不发完整本机路径', () => {
  const { db, w2 } = setup()
  createTask(db, {
    projectId: w2.projectId,
    title: '统计 10 月病例',
    requirement: '把 261020 的病例数据按科室统计一下',
    now: 200
  })
  const profiles = buildWorkspaceProfiles(db)
  const item = profiles.workspaces.find((ws) => ws.projectId === w2.projectId)
  assert.equal(item.title, '病例计数')
  assert.equal(item.folder, '病例计数')
  assert.match(item.recent.join('\n'), /按科室统计/)
  assert.doesNotMatch(JSON.stringify(profiles.workspaces), /C:\\\\fake/)
})

test('模型归口：置信度够高自动落卡，并记录理由', () => {
  const { db, w2 } = setup()
  const attribution = {
    projectId: w2.projectId,
    confidence: 0.92,
    reason: '这句是在统计病例，最近该工作区都在做病例计数',
    alternatives: []
  }
  const result = ingestRequirement(db, {
    text: '把上周的门诊病例数按医生汇总',
    attribution,
    now: 300
  })
  assert.equal(result.created, true)
  assert.equal(result.project.projectId, w2.projectId)
  assert.equal(result.decision.reasons[0], 'model-attribution')
  assert.equal(result.decision.attribution.by, 'model')
  assert.equal(listPending(db).count, 0)
})

test('模型归口：判不准进待确认，候选带分数和理由，确认后落卡', () => {
  const { db, w1, w2 } = setup()
  const attribution = {
    projectId: w2.projectId,
    confidence: 0.4,
    reason: '病例和数据都能对上，分不清',
    alternatives: [
      { projectId: w1.projectId, confidence: 0.35, reason: '数据集整理也做过类似汇总' }
    ]
  }
  assert.throws(
    () => ingestRequirement(db, { text: '整理一下这两个表', attribution, now: 300 }),
    (error) => {
      assert.equal(error.code, 'WORKSPACE_AMBIGUOUS')
      assert.equal(error.details.candidates[0].projectId, w2.projectId)
      assert.equal(error.details.candidates[0].reason, '病例和数据都能对上，分不清')
      assert.equal(error.details.candidates[1].projectId, w1.projectId)
      assert.ok(error.details.pendingId)
      return true
    }
  )
  const pending = listPending(db)
  assert.equal(pending.count, 1)
  const resolved = resolvePending(db, { id: pending.pending[0].id, action: 'confirm', projectId: w1.projectId, now: 400 })
  assert.equal(resolved.task.projectId, w1.projectId)
})

test('模型返回未知 id 时不给假结果', async () => {
  const { db } = setup()
  const judged = await attributeWithModel(db, fakeCtx({ projectId: 'not-exist', confidence: 0.99, reason: 'x' }), '随便一条需求')
  assert.equal(judged.ok, false)
})

test('模型调用失败时结构化返回，入口继续可用', async () => {
  const { db, w2 } = setup()
  const judged = await attributeWithModel(db, fakeCtx({}, { throwOnCall: true }), '统计病例')
  assert.equal(judged.ok, false)
  assert.match(judged.error, /model down/)

  const handler = createHttpHandler({ db, ctx: fakeCtx({}, { throwOnCall: true }), logger: { warn() {} }, now: () => 500 })
  const response = await call(handler, 'POST', `${API_PREFIX}/ingress`, { text: '统计病例计数' })
  /* 模型故障后回落到规则：direct 渠道是 auto，仍能按标题命中直接建卡。 */
  assert.equal(response.status, 201)
  assert.equal(response.json.project.projectId, w2.projectId)
  assert.equal(response.json.decision.reasons[0], 'explicit-root')
})

test('HTTP 入口：模型判得准直接 201 建卡，不产生待确认', async () => {
  const { db, w2 } = setup()
  const handler = createHttpHandler({
    db,
    ctx: fakeCtx({ projectId: w2.projectId, confidence: 0.88, reason: '病例统计' }),
    logger: { warn() {} },
    now: () => 600
  })
  const response = await call(handler, 'POST', `${API_PREFIX}/ingress`, { text: '把本周病例数汇总给主任' })
  assert.equal(response.status, 201)
  assert.equal(response.json.project.projectId, w2.projectId)
  assert.equal(response.json.decision.attribution.by, 'model')
  assert.equal(listPending(db).count, 0)
})

test('模型故障又碰上规则歧义时，把模型原因带回界面', async () => {
  const { db } = setup()
  const handler = createHttpHandler({ db, ctx: fakeCtx({}, { throwOnCall: true }), logger: { warn() {} }, now: () => 800 })
  const response = await call(handler, 'POST', `${API_PREFIX}/ingress`, { text: '整理一下这两个表' })
  assert.equal(response.status, 409)
  assert.match(response.json.modelError, /model down/)
  assert.equal(response.json.candidates.length, 2)
})

test('归口模型可单独指定，留空恢复宿主默认', async () => {
  const { db, w2 } = setup()
  const ctx = fakeCtx({ projectId: w2.projectId, confidence: 0.9, reason: 'x' })
  const handler = createHttpHandler({ db, ctx, logger: { warn() {} }, now: () => 700 })

  const empty = await call(handler, 'GET', `${API_PREFIX}/ingress/model`)
  assert.equal(empty.json.selection, null)
  assert.equal(empty.json.default.provider, 'test-provider')

  const saved = await call(handler, 'PATCH', `${API_PREFIX}/ingress/model`, { provider: 'alt', model: 'alt-1' })
  assert.equal(saved.json.selection.provider, 'alt')
  assert.equal(saved.json.selection.model, 'alt-1')

  const judged = await attributeWithModel(db, ctx, '统计病例')
  assert.equal(judged.ok, true)
  assert.equal(judged.route.source, 'ingress_model')
  assert.equal(judged.route.model, 'alt-1')

  const cleared = await call(handler, 'PATCH', `${API_PREFIX}/ingress/model`, { provider: '', model: '' })
  assert.equal(cleared.json.selection, null)
  const again = await attributeWithModel(db, ctx, '统计病例')
  assert.equal(again.route.source, 'agentDefaultModel')
  assert.equal(again.route.model, 'test-model')
})

test('归口历史：自动落卡留一条记录，并进入下次的画像参考', async () => {
  const { db, w2 } = setup()
  const handler = createHttpHandler({
    db,
    ctx: fakeCtx({ projectId: w2.projectId, confidence: 0.88, reason: '病例统计' }),
    logger: { warn() {} },
    now: () => 900
  })
  const created = await call(handler, 'POST', `${API_PREFIX}/ingress`, { text: '统计本周病例数' })
  assert.equal(created.status, 201)

  const history = await call(handler, 'GET', `${API_PREFIX}/ingress/history?limit=10`)
  assert.equal(history.json.history.length, 1)
  const row = history.json.history[0]
  assert.equal(row.text, '统计本周病例数')
  assert.equal(row.by, 'model')
  assert.equal(row.projectTitle, '病例计数')
  assert.equal(row.taskId, created.json.task.id)
  assert.equal(row.confidence, 0.88)
  assert.equal(row.model.model, 'test-model')

  const profiles = buildWorkspaceProfiles(db)
  assert.equal(profiles.placements[0].text, '统计本周病例数')
  assert.equal(profiles.placements[0].workspace, '病例计数')
})

test('归口历史：待确认落卡后回填，不重复记两条', () => {
  const { db, w1, w2 } = setup()
  let pendingId = 0
  assert.throws(
    () => ingestRequirement(db, {
      text: '整理这两个表',
      attribution: { projectId: w2.projectId, confidence: 0.3, reason: '两可' },
      now: 950
    }),
    (error) => {
      pendingId = error.details.pendingId
      return true
    }
  )
  const before = listAttributionHistory(db)
  assert.equal(before.length, 1)
  assert.equal(before[0].by, 'model')
  assert.equal(before[0].taskId, '')

  resolvePending(db, { id: pendingId, action: 'confirm', projectId: w1.projectId, now: 960 })
  const after = listAttributionHistory(db)
  assert.equal(after.length, 1)
  assert.equal(after[0].by, 'confirm')
  assert.equal(after[0].projectTitle, '数据集整理')
  assert.ok(after[0].taskId)
})

test('归口历史：驳回也留痕', () => {
  const { db, w2 } = setup()
  let pendingId = 0
  assert.throws(
    () => ingestRequirement(db, {
      text: '说不清的一句话',
      attribution: { projectId: w2.projectId, confidence: 0.2, reason: '不确定' },
      now: 970
    }),
    (error) => {
      pendingId = error.details.pendingId
      return true
    }
  )
  resolvePending(db, { id: pendingId, action: 'reject', note: '不是需求', now: 980 })
  const rows = listAttributionHistory(db)
  assert.equal(rows[0].by, 'rejected')
  assert.equal(rows[0].reason, '不是需求')
})

test('升级前的老待确认：确认落卡时补一条历史', () => {
  const { db, w1 } = setup()
  const pending = recordPending(db, {
    source: 'direct',
    text: '旧队列里的一条需求',
    candidates: [{ projectId: w1.projectId, workspaceId: 'w1', title: '数据集整理', score: 0.5 }],
    reason: 'low-confidence',
    now: 1100
  })
  assert.equal(listAttributionHistory(db).length, 0)
  resolvePending(db, { id: pending.id, action: 'confirm', projectId: w1.projectId, now: 1110 })
  const rows = listAttributionHistory(db)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].by, 'confirm')
  assert.equal(rows[0].projectTitle, '数据集整理')
  assert.ok(rows[0].taskId)
})

function runningCard(db, projectId, sessionId, text = '统计病例') {
  const created = createTask(db, { projectId, title: '病例统计', requirement: text, now: 1200 })
  enqueueTask(db, { taskId: created.task.id, actor: 'tester', now: 1205 })
  const claimed = claimTask(db, { taskId: created.task.id, actor: 'tester', now: 1210 })
  launchReport(db, {
    taskId: created.task.id,
    assignmentId: claimed.assignment.id,
    sessionId,
    status: 'started',
    actor: 'tester',
    now: 1220
  })
  return getTask(db, created.task.id)
}

test('判准 append：追加到卡片并直接投递到会话', async () => {
  const { db, w2 } = setup()
  const card = runningCard(db, w2.projectId, 'sess-1')
  const ctx = fakeCtx({ action: 'append', targetTaskId: card.id, confidence: 0.9, reason: '是在补病例统计' })
  const handler = createHttpHandler({ db, ctx, logger: { warn() {} }, now: () => 1300 })

  const response = await call(handler, 'POST', `${API_PREFIX}/ingress`, { text: '再按医生拆一列' })
  assert.equal(response.status, 200)
  assert.equal(response.json.decision.action, 'append')
  assert.equal(response.json.task.id, card.id)
  assert.equal(response.json.task.requirementVersion, 2)
  assert.equal(response.json.delivery.delivered, true)
  assert.equal(response.json.delivery.sessionId, 'sess-1')
  assert.equal(ctx.prompts.length, 1)
  assert.equal(ctx.prompts[0].content[0].text, '再按医生拆一列')
  assert.doesNotMatch(ctx.prompts[0].content[0].text, /中枢需求版本|版本 1/)
  assert.equal(listPending(db).count, 0)
})

test('判准 append 但卡片没有会话：需求照样落到卡上', async () => {
  const { db, w2 } = setup()
  const created = createTask(db, { projectId: w2.projectId, title: '无会话卡', requirement: '统计病例', now: 1400 })
  const ctx = fakeCtx({ action: 'append', targetTaskId: created.task.id, confidence: 0.88, reason: '继续' })
  const handler = createHttpHandler({ db, ctx, logger: { warn() {} }, now: () => 1410 })

  const response = await call(handler, 'POST', `${API_PREFIX}/ingress`, { text: '补一句要求' })
  assert.equal(response.status, 200)
  assert.equal(response.json.decision.action, 'append')
  assert.equal(response.json.delivery.delivered, false)
  assert.match(response.json.delivery.reason, /还没有会话/)
  assert.equal(getTask(db, created.task.id).requirementVersion, 2)
})

test('判不准 append：候选是卡片，点选确认后追加并投递', async () => {
  const { db, w2 } = setup()
  const card = runningCard(db, w2.projectId, 'sess-2', '按科室统计病例')
  const ctx = fakeCtx({ action: 'append', targetTaskId: card.id, confidence: 0.4, reason: '可能是补这张卡' })
  const handler = createHttpHandler({ db, ctx, logger: { warn() {} }, now: () => 1500 })

  const ambiguous = await call(handler, 'POST', `${API_PREFIX}/ingress`, { text: '再加一列医生' })
  assert.equal(ambiguous.status, 409)
  assert.equal(ambiguous.json.candidates[0].kind, 'task')
  assert.equal(ambiguous.json.candidates[0].taskId, card.id)

  const pending = listPending(db).pending[0]
  const confirmed = await call(handler, 'POST', `${API_PREFIX}/ingress/pending/${pending.id}/confirm`, {})
  assert.equal(confirmed.status, 200)
  assert.equal(confirmed.json.decision.action, 'append')
  assert.equal(confirmed.json.task.id, card.id)
  assert.equal(confirmed.json.delivery.delivered, true)
  assert.equal(ctx.prompts.length, 1)
})

test('画像包含职责卡、绑定技能、绑定渠道与已归档历史履历（仅作画像不作追加目标）', () => {
  const { db, w1, w2 } = setup()
  db.prepare('INSERT OR REPLACE INTO workspace_nodes(workspace_id, project_id, native_id, native_ids, title, path, previous_paths, memory_dir_name, status, identity) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(w2.workspaceId, w2.projectId, 'nat-2', '["nat-2"]', '病例统计', 'C:/work/case-count', '[]', 'mem222222222', 'available', '负责临床试验病例计数与终点核查')
  db.prepare('INSERT INTO skill_bindings(scope, scope_key, skill, position, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)')
    .run('workspace', w2.workspaceId, 'crf-acrf-annotation', 0, 100, 100)
  db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES('workspace_sources', ?)")
    .run(JSON.stringify({ [w2.workspaceId]: [{ source: 'wecom', name: '示例联系人', username: 'S:123' }] }))

  const archived = createTask(db, { projectId: w2.projectId, title: '病例计数_20261211审阅', requirement: '核查宫颈CIN2病例', now: 1600 })
  db.prepare("UPDATE tasks SET state = 'done', updated_at = 1700 WHERE task_id = ?").run(archived.task.id)

  const profiles = buildWorkspaceProfiles(db, { text: '宫颈病例计数' })
  const ws = profiles.workspaces.find((item) => item.workspaceId === w2.workspaceId)
  assert.equal(ws.identity, '负责临床试验病例计数与终点核查')
  assert.deepEqual(ws.skills, ['crf-acrf-annotation'])
  assert.deepEqual(ws.boundSources, ['wecom:示例联系人'])
  assert.equal(ws.cards.length, 0)
  assert.ok(ws.historicalTopics.some((t) => t.includes('病例计数_20261211审阅')))
  assert.ok(profiles.workspaces.some((item) => item.workspaceId === w1.workspaceId))
})

test('工作区超过 16 个时按相关性粗排保留 Top 16', () => {
  const { db } = setup()
  let targetProjectId = ''
  for (let i = 0; i < 18; i += 1) {
    const proj = registerProject(db, {
      workspaceId: `extra-${i}`,
      rootPath: `C:\\work\\extra-${i}`,
      title: i === 12 ? '微信插件开发' : `无关项目${i}`,
      now: 200 + i
    })
    if (i === 12) targetProjectId = proj.projectId
  }
  const profiles = buildWorkspaceProfiles(db, { text: '修一下微信插件的转发' })
  assert.equal(profiles.workspaces.length, 16)
  assert.ok(profiles.workspaces.some((item) => item.projectId === targetProjectId))
})

test('判准 ask：直投会话、返回统一 delivery/project 并记归口历史，低置信度不误直投', async () => {
  const { db, w2 } = setup()
  const card = runningCard(db, w2.projectId, 'sess-ask-1', '初始需求：统计病例')
  const ctx = fakeCtx({ action: 'ask', targetTaskId: card.id, confidence: 0.9, reason: '追问当前进度' })
  const handler = createHttpHandler({ db, ctx, logger: { warn() {} }, now: () => 1800 })

  const response = await call(handler, 'POST', `${API_PREFIX}/ingress`, { text: '现在统计到哪一步了？' })
  assert.equal(response.status, 200)
  assert.equal(response.json.decision.action, 'ask')
  assert.equal(response.json.project.projectId, w2.projectId)
  assert.equal(response.json.delivery.delivered, true)
  assert.equal(response.json.delivery.sessionId, 'sess-ask-1')
  assert.equal(ctx.prompts.length, 1)
  assert.equal(ctx.prompts[0].content[0].text, '现在统计到哪一步了？')
  assert.equal(listAttributionHistory(db).length, 1)

  // 低置信 ask 不能静默直投，应进待确认队列并保留目标卡片候选
  const lowCtx = fakeCtx({ action: 'ask', targetTaskId: card.id, confidence: 0.45, reason: '可能是追问' })
  const lowHandler = createHttpHandler({ db, ctx: lowCtx, logger: { warn() {} }, now: () => 1850 })
  const ambig = await call(lowHandler, 'POST', `${API_PREFIX}/ingress`, { text: '这个进展怎样' })
  assert.equal(ambig.status, 409)
  assert.equal(lowCtx.prompts.length, 0)
  assert.equal(ambig.json.candidates[0].kind, 'task')
  assert.equal(ambig.json.candidates[0].taskId, card.id)
})

test('归口提速：分层载荷保留全部 16 个工作区且压低体积；默认传 reasoningEffort=off 并支持参数拒绝降级', async () => {
  const { db } = setup()
  for (let i = 0; i < 18; i += 1) {
    const proj = registerProject(db, {
      workspaceId: `tier-${i}`,
      rootPath: `C:\\work\\tier-${i}`,
      title: `项目${i}`,
      now: 200 + i
    })
    createTask(db, { projectId: proj.projectId, title: `任务${i}`, requirement: '详细描述'.repeat(60), now: 300 + i })
  }
  const profiles = buildWorkspaceProfiles(db, { text: '查一下项目5的进度' })
  const compact = compactPayloadForLlm(profiles, '查一下项目5的进度')
  assert.equal(compact.workspaces.length, 16)
  assert.ok(!('recent' in compact.workspaces[0]), '去除与 cards[].recent 重复的 workspace.recent')
  assert.ok(compact.workspaces[10].cards.length > 0 && !compact.workspaces[10].cards[0].brief, '7-16 层卡片保持轻量')
  assert.ok(JSON.stringify(compact).length <= 12500)

  const seenConfigs = []
  let attempts = 0
  const fallbackCtx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'p', model: 'm' }) }
      if (name === 'llm') {
        return {
          prepareCall: async (config) => {
            seenConfigs.push({ ...config })
            attempts += 1
            if (attempts === 1 && config.reasoningEffort === 'off') {
              throw new Error('400 unsupported parameter reasoningEffort')
            }
            return {
              config,
              stream: async function* () {
                yield { type: 'text-delta', text: JSON.stringify({ action: 'new', projectId: profiles.workspaces[0].projectId, confidence: 0.9, reason: '命中' }) }
              }
            }
          }
        }
      }
      return undefined
    }
  }
  const judged = await attributeWithModel(db, fallbackCtx, '查一下项目5的进度')
  assert.equal(judged.ok, true)
  assert.equal(seenConfigs[0].reasoningEffort, 'off')
  assert.equal(seenConfigs[1].reasoningEffort, undefined)
})
