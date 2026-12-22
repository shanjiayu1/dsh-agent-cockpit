import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { API_PREFIX, createHttpHandler } from '../lib/http.js'

function fakeRequest(method, pathname, body) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')]
  const req = Readable.from(chunks)
  req.method = method
  req.url = pathname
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

async function setup() {
  const db = openHubDb()
  const handler = createHttpHandler({ db, logger: { warn() {} }, now: () => 5000 })
  const project = await call(handler, 'POST', `${API_PREFIX}/projects`, {
    workspaceId: 'w-install',
    rootPath: 'C:\\fake\\install-ready'
  })
  return { db, handler, projectId: project.json.project.projectId }
}

async function createTask(handler, projectId, title = '可安装化验证') {
  const created = await call(handler, 'POST', `${API_PREFIX}/tasks`, {
    projectId,
    title,
    enqueue: true
  })
  assert.equal(created.status, 201)
  return created.json.task
}

test('GET /projects 返回已注册项目，旧调用结构不受影响', async () => {
  const { db, handler, projectId } = await setup()
  const listed = await call(handler, 'GET', `${API_PREFIX}/projects`)
  assert.equal(listed.status, 200)
  assert.equal(listed.json.ok, true)
  assert.equal(listed.json.projects.length, 1)
  assert.equal(listed.json.projects[0].projectId, projectId)
  db.close()
})

test('PATCH meta 只改展示字段：revision+1、state 不变，终态拒绝', async () => {
  const { db, handler, projectId } = await setup()
  const task = await createTask(handler, projectId)

  const patched = await call(handler, 'PATCH', `${API_PREFIX}/tasks/${task.id}/meta`, {
    title: '改名后的卡',
    note: '补充备注',
    priority: 7,
    scheduleAt: 90_000
  })
  assert.equal(patched.status, 200)
  assert.equal(patched.json.task.title, '改名后的卡')
  assert.equal(patched.json.task.note, '补充备注')
  assert.equal(patched.json.task.state, 'queued')
  assert.equal(patched.json.task.revision, task.revision + 1)

  const empty = await call(handler, 'PATCH', `${API_PREFIX}/tasks/${task.id}/meta`, {})
  assert.equal(empty.status, 400)
  assert.equal(empty.json.code, 'VALIDATION')

  const doneTask = await createTask(handler, projectId, '会被验收的卡')
  await call(handler, 'POST', `${API_PREFIX}/tasks/${doneTask.id}/claim`, { actor: 'w', leaseMs: 60_000 })
  const done = await call(handler, 'POST', `${API_PREFIX}/tasks/${doneTask.id}/column`, { column: 'done' })
  assert.equal(done.json.task.state, 'done')

  const closed = await call(handler, 'PATCH', `${API_PREFIX}/tasks/${doneTask.id}/meta`, { title: '偷偷改名' })
  assert.equal(closed.status, 409)
  assert.equal(closed.json.code, 'TASK_CLOSED')
  db.close()
})

test('reopen：done → queued（enqueue）且清空结束原因；非终态拒绝', async () => {
  const { db, handler, projectId } = await setup()
  const task = await createTask(handler, projectId)

  const invalid = await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/reopen`, {})
  assert.equal(invalid.status, 409)
  assert.equal(invalid.json.code, 'INVALID_TRANSITION')

  await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/claim`, { actor: 'w', leaseMs: 60_000 })
  const done = await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/column`, { column: 'done' })
  assert.equal(done.json.task.state, 'done')

  const reopened = await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/reopen`, {
    enqueue: true,
    reason: '验收后发现漏项'
  })
  assert.equal(reopened.status, 200)
  assert.equal(reopened.json.task.state, 'queued')
  assert.equal(reopened.json.task.endReason, null)
  assert.equal(reopened.json.task.retryCount, 0)
  db.close()
})

test('bind-session / launch-report：补绑会话、投递失败不改状态、成功清标记', async () => {
  const { db, handler, projectId } = await setup()
  const task = await createTask(handler, projectId)

  // 未 claim 的 queued 任务：绑定会话等价于带 session 领取。
  const bound = await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/bind-session`, {
    sessionId: 'sess-1',
    actor: 'binder'
  })
  assert.equal(bound.status, 200)
  assert.equal(bound.json.task.state, 'running')
  assert.equal(bound.json.assignment.sessionId, 'sess-1')
  assert.equal(bound.json.task.assignmentSessionId, 'sess-1')

  const failed = await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/launch-report`, {
    ok: false,
    error: 'session-not-ready'
  })
  assert.equal(failed.status, 200)
  assert.equal(failed.json.task.state, 'running')
  assert.equal(failed.json.assignment.delivery.error, 'session-not-ready')

  const ok = await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/launch-report`, {
    ok: true,
    sessionId: 'sess-2'
  })
  assert.equal(ok.status, 200)
  assert.equal(ok.json.assignment.sessionId, 'sess-2')
  assert.equal(ok.json.assignment.delivery, null)
  assert.equal(ok.json.task.assignmentSessionId, 'sess-2')
  db.close()
})

test('launch-report 没有开放派工时返回 NO_ACTIVE_ASSIGNMENT', async () => {
  const { db, handler, projectId } = await setup()
  const task = await createTask(handler, projectId)
  const res = await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/launch-report`, { ok: true })
  assert.equal(res.status, 409)
  assert.equal(res.json.code, 'NO_ACTIVE_ASSIGNMENT')
  db.close()
})

test('GET /board?since=：全量 → 未变 → 增量 → 超前重同步', async () => {
  const { db, handler, projectId } = await setup()
  const task = await createTask(handler, projectId)

  const full = await call(handler, 'GET', `${API_PREFIX}/board`)
  assert.equal(full.status, 200)
  assert.equal(full.json.incremental, false)
  assert.ok(full.json.cursor > 0)
  assert.equal(full.json.board.columns.find((column) => column.id === 'doing').cards.length, 1)

  const unchanged = await call(handler, 'GET', `${API_PREFIX}/board?since=${full.json.cursor}`)
  assert.equal(unchanged.status, 200)
  assert.equal(unchanged.json.incremental, true)
  assert.equal(unchanged.json.unchanged, true)
  assert.equal(unchanged.json.board, null)
  assert.deepEqual(unchanged.json.changed, [])

  await call(handler, 'PATCH', `${API_PREFIX}/tasks/${task.id}/meta`, { title: '增量改名' })
  const delta = await call(handler, 'GET', `${API_PREFIX}/board?since=${full.json.cursor}`)
  assert.equal(delta.json.incremental, true)
  assert.equal(delta.json.unchanged, false)
  assert.equal(delta.json.board, null)
  assert.equal(delta.json.changed.length, 1)
  assert.equal(delta.json.changed[0].card.title, '增量改名')
  assert.ok(delta.json.changed[0].column)
  assert.equal(delta.json.cursor, unchanged.json.cursor + 1)

  const ahead = await call(handler, 'GET', `${API_PREFIX}/board?since=${delta.json.cursor + 99}`)
  assert.equal(ahead.json.incremental, false)
  assert.equal(ahead.json.resync, true)
  assert.ok(ahead.json.board)
  db.close()
})

test('column → done 仍是 verify(pass)：状态与事件双证', async () => {
  const { db, handler, projectId } = await setup()
  const task = await createTask(handler, projectId)
  await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/claim`, { actor: 'w', leaseMs: 60_000 })

  const moved = await call(handler, 'POST', `${API_PREFIX}/tasks/${task.id}/column`, { column: 'done' })
  assert.equal(moved.status, 200)
  assert.equal(moved.json.task.state, 'done')

  const events = await call(handler, 'GET', `${API_PREFIX}/tasks/${task.id}/events`)
  const verifyEvent = events.json.events.find((event) => event.kind === 'verify')
  assert.ok(verifyEvent, '应记录 verify 事件')
  assert.equal(verifyEvent.payload.decision, 'pass')
  assert.equal(verifyEvent.payload.fromActive, true)
  db.close()
})
