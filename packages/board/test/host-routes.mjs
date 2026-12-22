/* Host 侧路由与 normalizeBoard 校验回归测试。
 *
 * 覆盖：
 *   1. normalizeBoard 合法化、字段裁剪、跨列重复 card.id 校验、上限校验；
 *   2. /dsh-my-taskboard/source 在 hub / legacy 模式下的探活与只读状态；
 *   3. /dsh-my-taskboard/board 的 GET / POST（hub 409、legacy 读写、非法 JSON/重复 ID 400、405）；
 *   4. 并发写入 board.json 不发生临时文件名碰撞、不遗留 .tmp 垃圾文件。
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply, normalizeBoard } from '../index.js'

/* ── 1. normalizeBoard 校验 ── */
{
  assert.throws(() => normalizeBoard(null), /board must be an object/)
  assert.throws(() => normalizeBoard([]), /board must be an object/)
  assert.throws(() => normalizeBoard({ columns: [] }), /columns must be a non-empty array/)
  assert.throws(
    () => normalizeBoard({ columns: Array.from({ length: 13 }, (_, i) => ({ id: 'c' + i, title: 'T', cards: [] })) }),
    /columns must be a non-empty array/
  )
  assert.throws(() => normalizeBoard({ columns: [{ id: '', title: '待办', cards: [] }] }), /invalid column id/)
  assert.throws(() => normalizeBoard({ columns: [{ id: 'todo', title: 123, cards: [] }] }), /invalid column title/)
  assert.throws(
    () => normalizeBoard({ columns: [{ id: 'todo', title: '待办', cards: [{ id: '', title: 'x' }] }] }),
    /invalid card id/
  )
  assert.throws(
    () => normalizeBoard({ columns: [{ id: 'todo', title: '待办', cards: [{ id: 'a', title: null }] }] }),
    /invalid card title/
  )

  /* 同列重复 card.id */
  assert.throws(
    () =>
      normalizeBoard({
        columns: [
          {
            id: 'todo',
            title: '待办',
            cards: [
              { id: 'dup-1', title: '卡1' },
              { id: 'dup-1', title: '卡2' }
            ]
          }
        ]
      }),
    /duplicate card id/
  )

  /* 跨列重复 card.id（回归修复：seen 必须在列循环外） */
  assert.throws(
    () =>
      normalizeBoard({
        columns: [
          { id: 'todo', title: '待办', cards: [{ id: 'cross-1', title: '卡1' }] },
          { id: 'doing', title: '进行中', cards: [{ id: 'cross-1', title: '卡2' }] }
        ]
      }),
    /duplicate card id/
  )

  /* 卡片总数超过 500 */
  const tooMany = Array.from({ length: 501 }, (_, i) => ({ id: 'c-' + i, title: 'T' + i }))
  assert.throws(
    () => normalizeBoard({ columns: [{ id: 'todo', title: '待办', cards: tooMany }] }),
    /too many cards/
  )

  /* 合法板归一化与历史保留 */
  const normalized = normalizeBoard({
    columns: [
      {
        id: 'todo',
        title: '待办',
        cards: [
          {
            id: 'card-1',
            title: '任务一',
            note: '说明',
            createdAt: 1000,
            forkSourceAfterSeq: 5,
            forkAtSeq: 8,
            history: [
              { id: 'h1', kind: 'task', text: '初始需求', at: 1001 },
              { id: 'h2', kind: 'followup', text: '追问', at: 1002 },
              { id: '', kind: 'task', text: '缺 id 应丢弃', at: 1003 }
            ]
          }
        ]
      }
    ]
  })
  assert.equal(normalized.version, 1)
  assert.equal(normalized.columns.length, 1)
  assert.equal(normalized.columns[0].cards[0].history.length, 2)
  assert.equal(normalized.columns[0].cards[0].forkSourceAfterSeq, 5)
  assert.equal(normalized.columns[0].cards[0].forkAtSeq, 8)
}

/* ── 2. Host 路由测试 ── */
const prevDshHome = process.env.DSH_HOME
const prevSource = process.env.DSH_TASKBOARD_SOURCE
const hubSym = Symbol.for('dsh.superHubHttp')
const prevLocalHub = globalThis[hubSym]
const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-taskboard-routes-'))

function makeReq(method, url, body, headers = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = headers
  req.destroy = () => {}
  process.nextTick(() => {
    if (body !== undefined) {
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8')
      req.emit('data', buf)
    }
    req.emit('end')
  })
  return req
}

function makeRes() {
  let status = 0
  let headers = {}
  let raw = ''
  let resolveDone
  const done = new Promise((resolve) => {
    resolveDone = resolve
  })
  const res = {
    writeHead(code, hdrs) {
      status = code
      headers = hdrs || {}
    },
    end(chunk) {
      if (chunk) raw += String(chunk)
      resolveDone({
        status,
        headers,
        body: raw,
        json() {
          return JSON.parse(raw)
        }
      })
    }
  }
  return { res, done }
}

try {
  process.env.DSH_HOME = tempHome
  delete process.env.DSH_TASKBOARD_SOURCE

  const routes = new Map()
  const cleanups = []
  let hubOk = true
  globalThis[hubSym] = {
    dispatch: async ({ path: p, method }) => {
      if (p === '/dsh-super-hub/api/v1/projects' && method === 'GET') {
        return hubOk ? { status: 200, payload: { ok: true, projects: [] } } : { status: 503, payload: { ok: false } }
      }
      return { status: 404, payload: { ok: false } }
    }
  }

  apply({
    webServer: {
      register(def) {
        routes.set(def.path, def.handler)
        return () => routes.delete(def.path)
      }
    },
    effect(fn) {
      cleanups.push(fn())
    },
    logger: { warn() {} }
  })

  assert.ok(routes.has('/dsh-my-taskboard/source'), '应注册 /source 路由')
  assert.ok(routes.has('/dsh-my-taskboard/board'), '应注册 /board 路由')

  async function call(routePath, method, url, body) {
    const handler = routes.get(routePath)
    const { res, done } = makeRes()
    await handler(makeReq(method, url, body), res)
    return done
  }

  /* /source: 默认 hub 模式且中枢可达 */
  const srcHub = await call('/dsh-my-taskboard/source', 'GET', '/dsh-my-taskboard/source')
  assert.equal(srcHub.status, 200)
  assert.equal(srcHub.json().mode, 'hub')
  assert.equal(srcHub.json().hubReachable, true)
  assert.equal(srcHub.json().readOnly, false)

  /* /source: ?boardSource=legacy 不探活且可写 */
  const srcLegacy = await call('/dsh-my-taskboard/source', 'GET', '/dsh-my-taskboard/source?boardSource=legacy')
  assert.equal(srcLegacy.status, 200)
  assert.equal(srcLegacy.json().mode, 'legacy')
  assert.equal(srcLegacy.json().hubReachable, null)
  assert.equal(srcLegacy.json().readOnly, false)

  /* /board GET: 无文件时返回默认 3 列 */
  const getDefault = await call('/dsh-my-taskboard/board', 'GET', '/dsh-my-taskboard/board')
  assert.equal(getDefault.status, 200)
  assert.equal(getDefault.json().board.columns.length, 3)

  /* /board PUT: 405 */
  const putRes = await call('/dsh-my-taskboard/board', 'PUT', '/dsh-my-taskboard/board')
  assert.equal(putRes.status, 405)

  /* /board POST (hub 模式): 409 HUB_READ_ONLY */
  const postHub = await call('/dsh-my-taskboard/board', 'POST', '/dsh-my-taskboard/board', {
    board: { columns: [{ id: 'todo', title: '待办', cards: [] }] }
  })
  assert.equal(postHub.status, 409)
  assert.equal(postHub.json().code, 'HUB_READ_ONLY')

  /* /board POST (?boardSource=legacy): 非法 JSON 返回 400 */
  const badJson = await call('/dsh-my-taskboard/board', 'POST', '/dsh-my-taskboard/board?boardSource=legacy', '{broken')
  assert.equal(badJson.status, 400)

  /* /board POST (?boardSource=legacy): 跨列重复 card.id 返回 400 */
  const dupCross = await call('/dsh-my-taskboard/board', 'POST', '/dsh-my-taskboard/board?boardSource=legacy', {
    board: {
      columns: [
        { id: 'todo', title: '待办', cards: [{ id: 'same-id', title: 'A' }] },
        { id: 'done', title: '完成', cards: [{ id: 'same-id', title: 'B' }] }
      ]
    }
  })
  assert.equal(dupCross.status, 400)
  assert.match(dupCross.json().error, /duplicate card id/)

  /* /board POST (?boardSource=legacy): 合法写入并能读回 */
  const validBoard = {
    columns: [
      { id: 'todo', title: '待办', cards: [{ id: 'c1', title: '第一张卡' }] },
      { id: 'doing', title: '进行中', cards: [{ id: 'c2', title: '第二张卡' }] }
    ]
  }
  const postOk = await call('/dsh-my-taskboard/board', 'POST', '/dsh-my-taskboard/board?boardSource=legacy', {
    board: validBoard
  })
  assert.equal(postOk.status, 200)
  assert.equal(postOk.json().ok, true)

  const getSaved = await call('/dsh-my-taskboard/board', 'GET', '/dsh-my-taskboard/board')
  assert.equal(getSaved.status, 200)
  assert.equal(getSaved.json().board.columns[0].cards[0].id, 'c1')
  assert.equal(getSaved.json().board.columns[1].cards[0].id, 'c2')

  /* 并发写入不碰撞且不留 .tmp 文件 */
  const concurrent = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      call('/dsh-my-taskboard/board', 'POST', '/dsh-my-taskboard/board?boardSource=legacy', {
        board: {
          columns: [{ id: 'todo', title: '待办', cards: [{ id: 'card-' + i, title: '并发 ' + i }] }]
        }
      })
    )
  )
  for (const r of concurrent) assert.equal(r.status, 200)
  const dirFiles = fs.readdirSync(path.join(tempHome, 'dsh-my-taskboard'))
  assert.ok(dirFiles.includes('board.json'), 'board.json 应存在')
  assert.equal(dirFiles.filter((f) => f.endsWith('.tmp')).length, 0, '不应遗留 .tmp 临时文件')

  /* 卸载清理 */
  for (const fn of cleanups) if (typeof fn === 'function') fn()
  assert.equal(routes.size, 0, 'effect 卸载应反注册全部路由')
} finally {
  if (prevDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevDshHome
  if (prevSource === undefined) delete process.env.DSH_TASKBOARD_SOURCE
  else process.env.DSH_TASKBOARD_SOURCE = prevSource
  if (prevLocalHub === undefined) delete globalThis[hubSym]
  else globalThis[hubSym] = prevLocalHub
  fs.rmSync(tempHome, { recursive: true, force: true })
}

console.log('PASS: host routes (/source, /board) 与 normalizeBoard 校验（含跨列去重、并发落盘）全部通过')
