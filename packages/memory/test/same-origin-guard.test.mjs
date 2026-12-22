import assert from 'node:assert/strict'
import test from 'node:test'

import { sameOriginGuard } from '../lib/api.js'

/**
 * 写端点的同源/准入校验。
 *
 * 背景（真实故障）：DSH 桌面端把 UI 装在 `dsh-app://app` 自定义 scheme 下，
 * 页面的 POST 经主进程 `forwardWebRequest` 转发到 http://127.0.0.1:<port>，
 * 该函数**主动删除 origin 头**，而 `dsh-app://` 页面又不产生标准 Referer，
 * 于是插件侧 Origin 与 Referer 双空 → 连线报「缺少 Origin 头，已拒绝」。
 *
 * 修法不是放宽校验，而是改用宿主自己的凭证判定：桌面端请求带着主进程注入的
 * `dsh-auth-*` 签名 cookie（HttpOnly; SameSite=Strict），Connection 服务的
 * `requestRejection()` 正是验它。跨站页面既读不到也带不上这个 cookie。
 */

/** 造一个最小的 Node 风格请求。 */
const req = (headers) => ({ headers })

/** 造一个假 Connection 服务：`admit` 结果由 authenticated 决定。 */
const connection = (authenticated) => ({
  requestRejection: () => (authenticated ? undefined : 401),
})

const BODY = { from: 'a', to: 'b' }
const JSON_CT = 'application/json'

test('桌面端转发（Origin 缺失 + Connection 认证通过）→ 放行', () => {
  // forwardWebRequest 删掉 origin，Referer 也不存在，只剩 Host 与签名 cookie。
  const r = req({ host: '127.0.0.1:8652', 'content-type': JSON_CT })
  assert.equal(sameOriginGuard(r, BODY, connection(true)), null)
})

test('Origin 缺失 + Connection 拒绝 → 拒绝（伪造/无凭证请求）', () => {
  const r = req({ host: '127.0.0.1:8652', 'content-type': JSON_CT })
  assert.equal(
    sameOriginGuard(r, BODY, connection(false)),
    '缺少 Origin 头，已拒绝（更新必须由 Web UI 发起）',
  )
})

test('Origin 缺失 + 无 Connection 服务 → 退回 Referer 兜底', () => {
  // headless bundle / 测试环境：没有 connection 服务。
  const desktop = req({ host: '127.0.0.1:8652', 'content-type': JSON_CT, referer: 'dsh-app://app/' })
  assert.equal(sameOriginGuard(desktop, BODY, null), null)

  const sameOrigin = req({ host: '127.0.0.1:8652', 'content-type': JSON_CT, referer: 'http://127.0.0.1:8652/' })
  assert.equal(sameOriginGuard(sameOrigin, BODY, null), null)

  // 双空仍然拒绝——这是修复前就有的正确行为，不能被放松。
  const bare = req({ host: '127.0.0.1:8652', 'content-type': JSON_CT })
  assert.equal(
    sameOriginGuard(bare, BODY, null),
    '缺少 Origin 头，已拒绝（更新必须由 Web UI 发起）',
  )
})

test('Origin 存在且与 Host 同源 → 放行（无需 Connection）', () => {
  const r = req({
    host: '127.0.0.1:8652',
    origin: 'http://127.0.0.1:8652',
    'content-type': JSON_CT,
  })
  assert.equal(sameOriginGuard(r, BODY, null), null)
})

test('Origin 是桌面端 scheme → 放行', () => {
  const r = req({ host: '127.0.0.1:8652', origin: 'dsh-app://app', 'content-type': JSON_CT })
  assert.equal(sameOriginGuard(r, BODY, null), null)
})

test('Origin 跨站 → 拒绝，且不因 Connection 通过而放行', () => {
  // 关键安全断言：Connection 认证不能覆盖一个明确的跨站 Origin。
  const r = req({
    host: '127.0.0.1:8652',
    origin: 'http://evil.example',
    'content-type': JSON_CT,
  })
  assert.equal(sameOriginGuard(r, BODY, connection(true)), '跨站请求已拒绝')

  // 畸形 Origin 同样拒绝，不能靠 try/catch 漏过去。
  const broken = req({ host: '127.0.0.1:8652', origin: 'not a url', 'content-type': JSON_CT })
  assert.equal(sameOriginGuard(broken, BODY, connection(true)), '跨站请求已拒绝')
})

test('Connection 服务抛错时不放行，退回 Referer 判断', () => {
  const throwing = {
    requestRejection: () => {
      throw new Error('service disposed')
    },
  }
  const bare = req({ host: '127.0.0.1:8652', 'content-type': JSON_CT })
  assert.equal(
    sameOriginGuard(bare, BODY, throwing),
    '缺少 Origin 头，已拒绝（更新必须由 Web UI 发起）',
  )
  // 有可信 Referer 时仍可通过兜底路径。
  const withReferer = req({ host: '127.0.0.1:8652', 'content-type': JSON_CT, referer: 'dsh-app://app/' })
  assert.equal(sameOriginGuard(withReferer, BODY, throwing), null)
})

test('Content-Type 必须精确为 application/json', () => {
  const r = req({ host: '127.0.0.1:8652', 'content-type': 'text/plain;charset=json' })
  assert.equal(sameOriginGuard(r, BODY, connection(true)), '请求必须为 application/json')
})

test('请求体必须是 JSON 对象（数组/null/标量都拒绝）', () => {
  const r = req({ host: '127.0.0.1:8652', 'content-type': JSON_CT })
  for (const bad of [[], null, undefined, 'str', 42]) {
    assert.equal(sameOriginGuard(r, bad, connection(true)), '请求体必须是 JSON 对象')
  }
})
