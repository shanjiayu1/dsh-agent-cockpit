import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { API_PREFIX, createHttpHandler } from '../lib/http.js'

function fakeRequest(method, pathname, body) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')]
  const req = Readable.from(chunks)
  req.method = method
  req.url = pathname
  /* 真实 IncomingMessage 一定有 headers；假请求也要给，路由会读 idempotency-key。 */
  req.headers = {}
  return req
}

function fakeResponse() {
  const state = { status: 0, body: '' }
  return {
    state,
    writeHead(status) {
      state.status = status
    },
    end(chunk) {
      state.body = chunk ? String(chunk) : ''
    }
  }
}

async function call(handler, method, pathname, body) {
  const res = fakeResponse()
  await handler(fakeRequest(method, pathname, body), res)
  return { status: res.state.status, json: res.state.body ? JSON.parse(res.state.body) : null }
}

test('HTTP 契约：注册项目 → 建卡 → 入队 → 领取 → 提交 → 验收', async () => {
  const db = openHubDb()
  const handler = createHttpHandler({ db, logger: { warn() {} }, now: () => 5000 })

  const project = await call(handler, 'POST', `${API_PREFIX}/projects`, {
    workspaceId: 'w1',
    rootPath: 'C:\\fake\\project-a'
  })
  assert.equal(project.status, 201)
  assert.equal(project.json.project.workspaceId, 'w1')

  const created = await call(handler, 'POST', `${API_PREFIX}/tasks`, {
    projectId: project.json.project.projectId,
    title: '分析 A',
    enqueue: false
  })
  assert.equal(created.status, 201)
  const taskId = created.json.task.id
  assert.equal(created.json.task.state, 'todo')

  const enqueued = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/enqueue`, {})
  assert.equal(enqueued.json.task.state, 'queued')

  const claimed = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/claim`, {
    actor: 'worker-1',
    leaseMs: 60_000
  })
  assert.equal(claimed.status, 200)
  const fence = claimed.json.lease.fence

  const appended = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/append`, {
    text: '加一张图',
    expectedRevision: claimed.json.task.revision,
    idempotencyKey: 'append-1'
  })
  assert.equal(appended.json.requirementVersion, 2)

  const unprocessed = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/complete`, {
    actor: 'worker-1', fence, report: 'ready'
  })
  assert.equal(unprocessed.status, 409)
  assert.equal(unprocessed.json.code, 'REQUIREMENTS_UNPROCESSED')
  const acknowledged = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/acknowledge`, {
    actor: 'worker-1', fence, assignmentId: claimed.json.assignment.id, requirementVersion: 2
  })
  assert.equal(acknowledged.status, 200)

  const completed = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/complete`, {
    actor: 'worker-1',
    fence,
    summary: '初稿完成',
    processedRequirementVersion: 2,
    artifacts: ['产物/报告.xlsx']
  })
  /* 四态模型：跑完一轮回到 queued，归档才进 done。 */
  assert.equal(completed.json.task.state, 'queued')

  const staleVerify = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/verify`, {
    decision: 'pass',
    verifier: 'user',
    expectedRevision: 1
  })
  assert.equal(staleVerify.status, 409)
  assert.equal(staleVerify.json.code, 'REVISION_CONFLICT')

  const verified = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/verify`, {
    decision: 'pass',
    verifier: 'user'
  })
  assert.equal(verified.json.task.state, 'done')

  const board = await call(handler, 'GET', `${API_PREFIX}/board`)
  assert.equal(board.status, 200)
  assert.equal(board.json.board.columns.find((column) => column.id === 'done').cards.length, 1)

  const detail = await call(handler, 'GET', `${API_PREFIX}/tasks/${taskId}`)
  assert.equal(detail.json.task.state, 'done')
  assert.equal(detail.json.requirements.length, 2)

  db.close()
})

test('HTTP 错误映射：参数错误 400、未知路由 404、命令冲突 409', async () => {
  const db = openHubDb()
  const handler = createHttpHandler({ db, logger: { warn() {} }, now: () => 1000 })

  const notFound = await call(handler, 'GET', `${API_PREFIX}/unknown`)
  assert.equal(notFound.status, 404)

  const project = await call(handler, 'POST', `${API_PREFIX}/projects`, {
    workspaceId: 'w1',
    rootPath: 'C:\\fake\\project-a'
  })

  const emptyTitle = await call(handler, 'POST', `${API_PREFIX}/tasks`, {
    projectId: project.json.project.projectId,
    title: ''
  })
  assert.equal(emptyTitle.status, 400)
  assert.equal(emptyTitle.json.code, 'VALIDATION')

  const unknownProject = await call(handler, 'POST', `${API_PREFIX}/tasks`, {
    projectId: 'nope',
    title: '合法标题'
  })
  assert.equal(unknownProject.status, 404)

  const created = await call(handler, 'POST', `${API_PREFIX}/tasks`, {
    projectId: project.json.project.projectId,
    title: '未入队任务'
  })
  const claim = await call(handler, 'POST', `${API_PREFIX}/tasks/${created.json.task.id}/claim`, {})
  assert.equal(claim.status, 409)
  assert.equal(claim.json.code, 'INVALID_TRANSITION')

  db.close()
})

test('来源页签契约：清单用量、准入开关可回退、回执带卡片信息', async () => {
  const db = openHubDb()
  const handler = createHttpHandler({ db, logger: { warn() {} }, now: () => 5000 })

  const project = await call(handler, 'POST', `${API_PREFIX}/projects`, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a' })
  const projectId = project.json.project.projectId

  // 外部渠道默认 confirm：先收进待确认队列，不建卡。
  const first = await call(handler, 'POST', `${API_PREFIX}/ingress`, {
    text: 'project-a 里处理一条企业微信需求',
    source: 'wecom',
    sender: 'zhangsan',
    sourceRef: 'msg-1'
  })
  assert.equal(first.status, 202)
  assert.equal(first.json.task, null)
  assert.equal(first.json.pending.reason, 'confirm')
  assert.equal(first.json.pending.candidates[0].projectId, projectId)

  const pendingList = await call(handler, 'GET', `${API_PREFIX}/ingress/pending?limit=10`)
  assert.equal(pendingList.json.count, 1)
  assert.equal(pendingList.json.pending[0].text, 'project-a 里处理一条企业微信需求')
  assert.equal(pendingList.json.pending[0].sender, 'zhangsan')

  const confirmed = await call(handler, 'POST', `${API_PREFIX}/ingress/pending/${first.json.pending.id}/confirm`, {
    projectId
  })
  assert.equal(confirmed.status, 200)
  assert.equal(confirmed.json.pending.status, 'resolved')
  assert.equal(confirmed.json.task.id, confirmed.json.pending.taskId)
  assert.equal((await call(handler, 'GET', `${API_PREFIX}/ingress/pending`)).json.count, 0)

  const sources = await call(handler, 'GET', `${API_PREFIX}/sources`)
  const wecom = sources.json.sources.find((row) => row.key === 'wecom')
  assert.equal(wecom.enabled, true)
  assert.equal(wecom.createMode, 'confirm')
  assert.equal(wecom.tasks, 1)
  assert.equal(wecom.label, '企业微信')

  const receipts = await call(handler, 'GET', `${API_PREFIX}/ingress/receipts?limit=10`)
  assert.equal(receipts.json.receipts.length, 1)
  assert.equal(receipts.json.receipts[0].taskTitle, confirmed.json.task.title)
  assert.equal(receipts.json.receipts[0].sender, 'zhangsan')

  // 切到自动：高置信直接落卡。
  const auto = await call(handler, 'PATCH', `${API_PREFIX}/sources/wecom`, { createMode: 'auto' })
  assert.equal(auto.status, 200)
  assert.equal(auto.json.source.createMode, 'auto')
  assert.equal(auto.json.previous.createMode, 'confirm')
  const created = await call(handler, 'POST', `${API_PREFIX}/ingress`, {
    text: 'project-a 自动模式直接落卡',
    source: 'wecom'
  })
  assert.equal(created.status, 201)
  assert.ok(created.json.task.id)

  // 停用即生效：同一来源再投递被拒。
  const off = await call(handler, 'PATCH', `${API_PREFIX}/sources/wecom`, { enabled: false })
  assert.equal(off.status, 200)
  assert.equal(off.json.source.enabled, false)
  assert.equal(off.json.previous.enabled, true)

  const blocked = await call(handler, 'POST', `${API_PREFIX}/ingress`, {
    text: 'project-a 再来一条',
    source: 'wecom'
  })
  assert.equal(blocked.status, 403)
  assert.equal(blocked.json.code, 'SOURCE_DISABLED')

  // 回退：用返回的旧值写回。
  const back = await call(handler, 'PATCH', `${API_PREFIX}/sources/wecom`, {
    enabled: off.json.previous.enabled,
    createMode: off.json.previous.createMode
  })
  assert.equal(back.json.source.enabled, true)
  const accepted = await call(handler, 'POST', `${API_PREFIX}/ingress`, {
    text: 'project-a 恢复后再投一条',
    source: 'wecom'
  })
  assert.equal(accepted.status, 201)

  const unknown = await call(handler, 'PATCH', `${API_PREFIX}/sources/never-seen`, { enabled: false })
  assert.equal(unknown.status, 404)
  assert.equal(unknown.json.code, 'SOURCE_NOT_FOUND')

  db.close()
})

test('消息合并契约：逐条攒批、冷却可配、到期合并落卡、回执可追溯到每条原文', async () => {
  const db = openHubDb()
  const handler = createHttpHandler({ db, logger: { warn() {} }, now: () => 5000 })

  const project = await call(handler, 'POST', `${API_PREFIX}/projects`, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a' })
  assert.equal(project.status, 201)
  await call(handler, 'PATCH', `${API_PREFIX}/sources/wechat`, { createMode: 'auto' })

  // 冷却时长可配，不写死。
  const configured = await call(handler, 'PATCH', `${API_PREFIX}/ingress/coalesce`, { cooldownMs: 60_000 })
  assert.equal(configured.status, 200)
  assert.equal(configured.json.cooldownMs, 60_000)
  assert.equal((await call(handler, 'GET', `${API_PREFIX}/ingress/coalesce`)).json.cooldownMs, 60_000)
  assert.equal(
    (await call(handler, 'PATCH', `${API_PREFIX}/ingress/coalesce`, { cooldownMs: -5 })).status,
    400
  )

  const first = await call(handler, 'POST', `${API_PREFIX}/ingress/message`, {
    source: 'wechat',
    conversationId: 'group-a',
    sender: 'alice',
    sourceRef: 'wx-1',
    text: 'project-a 里整理一下数据'
  })
  assert.equal(first.status, 202)
  const second = await call(handler, 'POST', `${API_PREFIX}/ingress/message`, {
    source: 'wechat',
    conversationId: 'group-a',
    sender: 'alice',
    sourceRef: 'wx-2',
    text: '顺带把缺失值补上'
  })
  assert.equal(second.json.batchId, first.json.batchId, '同来源同会话进同一批')

  const open = await call(handler, 'GET', `${API_PREFIX}/ingress/coalesce`)
  assert.equal(open.json.batches.length, 1)
  assert.equal(open.json.batches[0].items, 2)

  // 本机入口不参与合并。
  const direct = await call(handler, 'POST', `${API_PREFIX}/ingress/message`, {
    source: 'direct',
    conversationId: 'me',
    text: '看板提交'
  })
  assert.equal(direct.status, 400)
  assert.equal(direct.json.code, 'VALIDATION')

  // 到期结算：按时间顺序合并成一条需求去判定。
  const flushed = await call(handler, 'POST', `${API_PREFIX}/ingress/coalesce/flush`, { now: 999_999 })
  assert.equal(flushed.json.flushed.length, 1)
  assert.ok(flushed.json.flushed[0].taskId)

  const detail = await call(handler, 'GET', `${API_PREFIX}/ingress/batches/${first.json.batchId}`)
  assert.equal(detail.status, 200)
  assert.deepEqual(
    detail.json.items.map((item) => item.text),
    ['project-a 里整理一下数据', '顺带把缺失值补上']
  )
  assert.equal(detail.json.receipt.taskId, flushed.json.flushed[0].taskId)

  const receipts = await call(handler, 'GET', `${API_PREFIX}/ingress/receipts?limit=5`)
  const receipt = receipts.json.receipts.find((row) => row.batchId === first.json.batchId)
  assert.ok(receipt, '回执记下了批次号')
  assert.equal(receipt.batchItems, 2, '回执能看出由几条消息合并而来')

  db.close()
})

test('技能绑定契约：工作区有序绑定、祖先继承、全局兜底、卡片覆盖', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-skill-http-'))
  const root = path.join(base, 'repo')
  const child = path.join(root, 'pkg')
  fs.mkdirSync(child, { recursive: true })
  fs.mkdirSync(path.join(base, 'storages'), { recursive: true })
  fs.writeFileSync(
    path.join(base, 'storages', 'workspace.json'),
    JSON.stringify({
      tables: {
        workspaces: {
          'w-root': { id: 'w-root', path: root, title: '母工作区' },
          'w-child': { id: 'w-child', path: child, title: '子工作区' }
        }
      }
    })
  )

  const db = openHubDb()
  const handler = createHttpHandler({ db, logger: { warn() {} }, now: () => 5000, workspacesHome: base })

  const project = await call(handler, 'POST', `${API_PREFIX}/projects`, { workspaceId: 'w-child', rootPath: child })
  const projectId = project.json.project.projectId

  // 顺序即优先级；返回旧值便于回退。
  const rootBind = await call(handler, 'PUT', `${API_PREFIX}/workspaces/w-root/skills`, {
    skills: ['nature-figure', 'r-package-development']
  })
  assert.equal(rootBind.status, 200)
  assert.deepEqual(rootBind.json.skills, ['nature-figure', 'r-package-development'])

  let index = await call(handler, 'GET', `${API_PREFIX}/skills`)
  let childEntry = index.json.workspaces.find((w) => w.workspaceId === 'w-child')
  assert.deepEqual(childEntry.skills, [])
  assert.deepEqual(childEntry.resolved.skills, ['nature-figure', 'r-package-development'])
  assert.equal(childEntry.resolved.source, 'ancestor')
  assert.equal(childEntry.resolved.from.workspaceId, 'w-root')

  // 本层绑定优先，母层技能仍按「子 → 母」顺序追加在后面
  await call(handler, 'PUT', `${API_PREFIX}/workspaces/w-child/skills`, { skills: ['nature-writing'] })
  index = await call(handler, 'GET', `${API_PREFIX}/skills`)
  childEntry = index.json.workspaces.find((w) => w.workspaceId === 'w-child')
  assert.deepEqual(
    childEntry.resolved.skills,
    ['nature-writing', 'nature-figure', 'r-package-development'],
    '子层自己的绑定排最前，母层继承的追加在后'
  )
  assert.equal(childEntry.resolved.source, 'workspace')

  // 卡片覆盖 > 工作区
  const created = await call(handler, 'POST', `${API_PREFIX}/tasks`, { projectId, title: '整理数据' })
  const taskId = created.json.task.id
  const overridden = await call(handler, 'GET', `${API_PREFIX}/tasks/${taskId}/skills`)
  assert.deepEqual(
    overridden.json.skills,
    ['nature-writing', 'nature-figure', 'r-package-development'],
    '未覆盖时跟随工作区（含母层继承）'
  )

  await call(handler, 'PUT', `${API_PREFIX}/tasks/${taskId}/skills`, { skills: ['nature-polishing'] })
  const cardSkills = await call(handler, 'GET', `${API_PREFIX}/tasks/${taskId}/skills`)
  assert.deepEqual(cardSkills.json.skills, ['nature-polishing'])
  assert.equal(cardSkills.json.source, 'task')

  // 清空覆盖 → 回到跟随工作区
  await call(handler, 'PUT', `${API_PREFIX}/tasks/${taskId}/skills`, { skills: [] })
  assert.equal((await call(handler, 'GET', `${API_PREFIX}/tasks/${taskId}/skills`)).json.source, 'workspace')

  // 母层没有 → 全局兜底
  await call(handler, 'PUT', `${API_PREFIX}/workspaces/w-child/skills`, { skills: [] })
  await call(handler, 'PUT', `${API_PREFIX}/workspaces/w-root/skills`, { skills: [] })
  const global = await call(handler, 'PUT', `${API_PREFIX}/skills/global`, { skills: ['r-tidyverse-style'] })
  assert.equal(global.status, 200)
  assert.deepEqual((await call(handler, 'GET', `${API_PREFIX}/tasks/${taskId}/skills`)).json.skills, ['r-tidyverse-style'])

  // 未登记工作区 / 不存在的任务
  assert.equal(
    (await call(handler, 'PUT', `${API_PREFIX}/workspaces/w-missing/skills`, { skills: ['x'] })).status,
    404
  )
  assert.equal((await call(handler, 'PUT', `${API_PREFIX}/tasks/nope/skills`, { skills: ['x'] })).status, 404)
  assert.equal((await call(handler, 'PUT', `${API_PREFIX}/skills/global`, { skills: 'oops' })).status, 400)

  db.close()
  fs.rmSync(base, { recursive: true, force: true })
})
