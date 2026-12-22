/* 删除的 HTTP 契约：真删（没跑过）/ 软删除（跑过）/ 恢复 / 兼容接口 / 看板过滤。
 *
 * 用户要求（2026-12-03）：定时卡删除是真删，不是隐藏。
 * 这里守住对外接口的形状，避免某天又被改成「各端各自记一笔」。
 */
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
  req.headers = {}
  return req
}

function fakeResponse() {
  const state = { status: 0, body: '' }
  return {
    state,
    writeHead(status) { state.status = status },
    end(chunk) { state.body = chunk ? String(chunk) : '' }
  }
}

async function call(handler, method, pathname, body) {
  const res = fakeResponse()
  await handler(fakeRequest(method, pathname, body), res)
  return { status: res.state.status, json: res.state.body ? JSON.parse(res.state.body) : null }
}

/**
 * @param {{ ran?: boolean }} [options] ran=true 造一张「跑过」的卡（走软删除），
 *   否则是一张没跑过的卡（走真删）。
 */
async function setup(options = {}) {
  const db = openHubDb()
  /* 用真实量级的毫秒时间戳：删除时刻要和 card_meta.launchedAt 比大小，
   * 也从这里守住「不许落成布尔 1 / 秒级时间戳」这件事。 */
  let clock = 1796000000000
  const handler = createHttpHandler({ db, logger: { warn() {} }, now: () => clock })
  const project = await call(handler, 'POST', `${API_PREFIX}/projects`, {
    workspaceId: 'w-del', rootPath: 'C:\\fake\\del'
  })
  const created = await call(handler, 'POST', `${API_PREFIX}/tasks`, {
    projectId: project.json.project.projectId,
    title: '要删的卡',
    enqueue: false
  })
  const taskId = created.json.task.id

  if (options.ran) {
    /* 造出「已启动过」的事实：launchedAt 写进 card_meta，删除才会走软删除。 */
    clock += 100
    await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/enqueue`, { actor: 'test' })
    clock += 100
    await call(handler, 'PATCH', `${API_PREFIX}/tasks/${taskId}/meta`, { launchedAt: clock, actor: 'user' })
  }

  return {
    db,
    handler,
    projectId: project.json.project.projectId,
    taskId,
    cardId: created.json.task.legacyCardId || created.json.task.id,
    tick: (ms) => { clock += ms; return clock }
  }
}

test('删除定时卡（没跑过）：真删，库里不留这一行', async () => {
  const { handler, taskId, db } = await setup()

  const before = await call(handler, 'GET', `${API_PREFIX}/board`)
  assert.equal(before.json.board.columns.flatMap((c) => c.cards).length, 1, '删除前在板上')

  const deleted = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/delete`, {
    actor: 'user', reason: '不要了'
  })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.json.hardDeleted, true, '定时卡要真删，要如实告诉调用方')

  const after = await call(handler, 'GET', `${API_PREFIX}/board`)
  assert.equal(after.json.board.columns.flatMap((c) => c.cards).length, 0, '删除后不在板上')

  /* 连 includeDeleted 都看不到——因为真的没了 */
  const withDeleted = await call(handler, 'GET', `${API_PREFIX}/board?includeDeleted=1`)
  assert.equal(withDeleted.json.board.columns.flatMap((c) => c.cards).length, 0,
    '真删的卡不该在回收站里出现')

  const detail = await call(handler, 'GET', `${API_PREFIX}/tasks/${taskId}`)
  assert.equal(detail.status, 404, '再查这张卡应该是 404')
  db.close()
})

test('删除已执行卡（跑过）：软删除，能恢复', async () => {
  const { handler, taskId, db } = await setup({ ran: true })

  const deleted = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/delete`, { actor: 'user' })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.json.hardDeleted, undefined, '跑过的卡不真删')
  assert.ok(deleted.json.task.deletedAt > 0, '删除时刻要回给调用方')

  const board = await call(handler, 'GET', `${API_PREFIX}/board`)
  assert.equal(board.json.board.columns.flatMap((c) => c.cards).length, 0, '看板上不显示')

  const restored = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/restore`, { actor: 'user' })
  assert.equal(restored.status, 200)
  assert.equal(restored.json.task.deletedAt, 0)
  const back = await call(handler, 'GET', `${API_PREFIX}/board`)
  assert.equal(back.json.board.columns.flatMap((c) => c.cards).length, 1, '恢复后回到板上')
  db.close()
})

test('真删之后恢复不了：那张卡已经不存在了', async () => {
  const { handler, taskId, db } = await setup()
  await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/delete`, { actor: 'user' })
  const restored = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/restore`, { actor: 'user' })
  assert.equal(restored.status, 404, '真删的卡没有恢复这一说')
  db.close()
})

test('删除不挡 claim：已执行卡删掉后重新运行要能跑起来', async () => {
  const { handler, taskId, db } = await setup({ ran: true })
  await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/enqueue`, { actor: 'test' })
  await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/delete`, { actor: 'user' })

  /* 删除只影响列表显示，不禁止启动：已执行任务列表里删掉一条记录之后，
   * 同一个会话重新跑一次，它就该回到列表里。定时卡不会自己跑，是因为
   * 定时扫描按 isDeletedCard 过滤，不是靠 claim 拦。 */
  const claim = await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/claim`, { actor: 'runner' })
  assert.equal(claim.status, 200, '删除的卡仍然可以启动（重新运行 = 撤销删除）')
  assert.equal(claim.json.task.state, 'running')
  db.close()
})

test('旧的 /dismissed-cards 接口转发到同一列（老客户端不改也能删对）', async () => {
  const { handler, taskId, cardId, tick, db } = await setup({ ran: true })

  /* 删除时刻必须晚于 launchedAt 才算「删了这一次执行」——这是判定规则，
   * 所以这里用一个新时刻，而不是写死的旧时间戳。 */
  const stamp = tick(1000)
  const put = await call(handler, 'PUT', `${API_PREFIX}/dismissed-cards`, {
    dismissed: { [cardId]: stamp }
  })
  assert.equal(put.status, 200)
  assert.equal(put.json.applied, 1, '按卡 id 找到任务并标记删除')
  assert.equal(put.json.dismissed[cardId], stamp, 'GET 读回来的形状不变')

  const board = await call(handler, 'GET', `${API_PREFIX}/board`)
  assert.equal(board.json.board.columns.flatMap((c) => c.cards).length, 0, '写旧接口也要真的从看板消失')

  /* DELETE 取消标记 = 恢复 */
  const del = await call(handler, 'DELETE', `${API_PREFIX}/dismissed-cards`, { cardId })
  assert.equal(del.status, 200)
  assert.equal(del.json.dismissed[cardId], undefined, '取消后这张卡不在表里')
  const back = await call(handler, 'GET', `${API_PREFIX}/board`)
  assert.equal(back.json.board.columns.flatMap((c) => c.cards).length, 1, '取消删除要真的回来')

  /* 孤儿标记（任务早没了）不能炸，也不能算作 applied */
  const orphan = await call(handler, 'PUT', `${API_PREFIX}/dismissed-cards`, {
    dismissed: { 'cm-not-exist': 1700000000000 }
  })
  assert.equal(orphan.status, 200)
  assert.equal(orphan.json.applied, 0, '找不到任务的标记忽略掉')
  void taskId
  db.close()
})

test('布尔标记（值 1）按「现在删除」处理，不落成 1970 年', async () => {
  const { handler, cardId, db } = await setup({ ran: true })
  const put = await call(handler, 'PUT', `${API_PREFIX}/dismissed-cards`, {
    dismissed: { [cardId]: 1 }
  })
  assert.equal(put.status, 200)
  const at = Number(put.json.dismissed[cardId])
  assert.ok(at > 1e12, `布尔标记要落成当前毫秒时间戳，实际 ${at}`)
  db.close()
})

test('增量看板：被删的卡走 removed，不再出现在 changed', async () => {
  const { handler, taskId, cardId, db } = await setup()
  const first = await call(handler, 'GET', `${API_PREFIX}/board`)
  const since = first.json.cursor

  await call(handler, 'POST', `${API_PREFIX}/tasks/${taskId}/delete`, { actor: 'user' })
  const next = await call(handler, 'GET', `${API_PREFIX}/board?since=${since}`)
  assert.equal(next.json.incremental, true)
  assert.equal((next.json.changed || []).length, 0, 'changed 里不该再有它')
  assert.ok((next.json.removed || []).includes(cardId),
    '真删的卡必须出现在 removed 里，否则客户端会一直显示它')
  db.close()
})
