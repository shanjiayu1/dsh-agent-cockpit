/**
 * test/transcript-local-time.test.mjs — de_transcript 展示的时间必须是**本地时间**。
 *
 * 2026-11-25 实测踩坑：list/read 之前用 toISOString()（UTC），于是本地 18:24 的会话
 * 显示成「10:24」，被误读成“当天上午那次”。差 8 小时足以毁掉「哪条是最近那次」的
 * 判断，而这个判断正是排查同类任务时的第一步。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { renderTranscriptResult } from '../lib/transcript.js'

const pad = (n) => String(n).padStart(2, '0')

function expectedStamp(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function expectedClock(ms) {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

test('list 用本地时间，不用 UTC', () => {
  const ms = Date.parse('2026-11-25T18:24:00+08:00')
  const out = renderTranscriptResult({
    ok: true,
    action: 'list',
    workspace: '演示',
    count: 1,
    sessions: [{ sessionId: 'session-aaa', bytes: 2048, modifiedAt: ms }],
  })
  const expected = expectedStamp(ms)
  assert.ok(out.includes(expected), `期望本地时间 ${expected}，实际: ${out}`)
  // 若本机时区不是 UTC，输出必须与 UTC 切片不同（防止回退成 toISOString）
  const utc = new Date(ms).toISOString().slice(0, 16).replace('T', ' ')
  if (new Date(ms).getTimezoneOffset() !== 0) {
    assert.ok(!out.includes(`  ${utc}`), `仍在输出 UTC 时间: ${utc}`)
  }
})

test('read 的每条消息用本地时钟', () => {
  const ms = Date.parse('2026-11-25T09:05:00+08:00')
  const out = renderTranscriptResult({
    ok: true,
    action: 'read',
    sessionId: 'session-aaa',
    mode: 'summary',
    group: 'flat',
    turns: [{ time: ms, role: 'user', text: '你好' }],
  })
  const expected = expectedClock(ms)
  assert.ok(out.includes(`[${expected}]`) || out.includes(expected), `期望本地时钟 ${expected}，实际: ${out}`)
})

test('modifiedAt 缺失时给「未知时间」而不是崩', () => {
  const out = renderTranscriptResult({
    ok: true,
    action: 'list',
    workspace: '演示',
    count: 1,
    sessions: [{ sessionId: 'session-bbb', bytes: 0, modifiedAt: 0 }],
  })
  assert.ok(out.includes('未知时间'))
})