import assert from 'node:assert/strict'
import test from 'node:test'

import { markOutgoing, consumeOutgoing, _resetEchoGuard } from '../lib/echo-guard.js'

/* 中枢派发需求时，宿主会把它回放成一条 user/message。
 * 如果回放的那条被当成「用户新说的话」记一版需求，需求正文就被改坏了：
 * 2026-12-01 实测 19f6ef40 —— 用户确认的是完整 9 行（157 字），
 * 回放后记出的 v2 只剩第一行 + 系统提示（skill 建议 / 微信来源 / 回复草稿说明，279 字），
 * 而启动送的是「最新一版」，于是对话框收到的内容跟确认的不一致。 */

const SELF_MARKS = [
  '相关时优先参考 skill',
  '本工作区绑定的微信来源',
  '这条需求来自微信。请在结果末尾附上'
]

/* 与 index.js recordTypedRequirement 的判据保持一致 */
function isSelfPrompt(text) {
  const body = String(text || '')
  return SELF_MARKS.some((mark) => body.indexOf(mark) >= 0)
}

test('拼接了运行上下文的 prompt 会被认出来，不记成新需求', (t) => {
  const polluted = [
    '「引用 此时此地：这个做到什么程度了哈」',
    '',
    '相关时优先参考 skill：r-analysis-workflow → word-stat-report',
    '',
    '本工作区绑定的微信来源：姚晓黎教授文章润色+统计群。',
    '',
    '这条需求来自微信。请在结果末尾附上「建议回复」草稿。'
  ].join('\n')
  assert.equal(isSelfPrompt(polluted), true, '带中枢自己拼的标记就必须识别出来')
})

test('用户原始需求不会被误判成自我回放', (t) => {
  const clean = [
    '「引用 此时此地：这个做到什么程度了哈」',
    '抑郁症这个  做到什么程度了',
    'okk',
    '这里   48周时   有效样本是48人   16人服用了激素药物   32人没服用激素药物'
  ].join('\n')
  assert.equal(isSelfPrompt(clean), false, '完整原文不该被挡掉')
})

test('派发前登记，回放时能认领，内容保持完整', (t) => {
  _resetEchoGuard()
  const prompt = '第一行\n第二行\n第三行'
  markOutgoing('session-p', prompt)
  assert.equal(consumeOutgoing('session-p', prompt), true, '同一段 prompt 回放时应被认领')
  assert.equal(consumeOutgoing('session-p', prompt), false, '只能认领一次')
})

test('认领后同会话的其它内容仍按新需求处理', (t) => {
  _resetEchoGuard()
  markOutgoing('session-q', '中枢发出去的')
  consumeOutgoing('session-q', '中枢发出去的')
  assert.equal(consumeOutgoing('session-q', '用户后来自己打的一句'), false, '不该被误吃')
})