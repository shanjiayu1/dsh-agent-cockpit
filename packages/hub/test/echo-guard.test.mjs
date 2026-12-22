import assert from 'node:assert/strict'
import test from 'node:test'

import { markOutgoing, consumeOutgoing, _resetEchoGuard } from '../lib/echo-guard.js'

/* 中枢把需求投进会话时，宿主会回放一条 user/message。
 * 如果那条也被当成「用户新说的」记一版，版本号每投递一次就涨一次，
 * 需求和会话两套计数永远对不上（2026-11-30 MG 卡实测 49 vs 28）。 */

test('自己投出去的内容会被认领掉', (t) => {
  _resetEchoGuard()
  markOutgoing('session-a', '这里44周可以换48周吗')
  assert.equal(consumeOutgoing('session-a', '这里44周可以换48周吗'), true, '应认领成功')
  assert.equal(consumeOutgoing('session-a', '这里44周可以换48周吗'), false, '只能认领一次')
})

test('用户自己打的字不会被误认领', (t) => {
  _resetEchoGuard()
  markOutgoing('session-b', '中枢投出去的这句')
  assert.equal(consumeOutgoing('session-b', '用户自己打的一句'), false)
})

test('空白差异不算不同', (t) => {
  _resetEchoGuard()
  markOutgoing('session-c', '这里  44周\n可以换48周')
  assert.equal(consumeOutgoing('session-c', '这里 44周 可以换48周'), true, '归一化空白后应一致')
})

test('不同会话互不串味', (t) => {
  _resetEchoGuard()
  markOutgoing('session-d', '同一句话')
  assert.equal(consumeOutgoing('session-e', '同一句话'), false, '别的会话不能认领')
})

test('只认较早登记的，超量后旧记录被挤掉', (t) => {
  _resetEchoGuard()
  for (let i = 0; i < 45; i += 1) markOutgoing('session-f', 'msg-' + i)
  assert.equal(consumeOutgoing('session-f', 'msg-44'), true, '最新一条应还在')
  assert.equal(consumeOutgoing('session-f', 'msg-0'), false, '最早的应已被挤掉')
})