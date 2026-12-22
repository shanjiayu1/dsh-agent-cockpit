/**
 * read 结果缓存（transcript_cache）测试。
 *
 * 2026-11-25 新增：de_transcript read 原先每次都解压整个会话 zstd 再遍历
 * 事件流（实测 295ms/次），加缓存后 2ms（147 倍）。
 *
 * 必须守住的四件事：
 *   ① mtime 完全一致才算命中——DSH 每轮写会话文件，运行中的会话 mtime
 *      一直在变，缓存必须自然失效，绝不能读到旧内容还以为新；
 *   ② 缓存存**未截断全量**，同一份能服务任意 mode/limit/group；
 *   ③ mode=full 的 tools 能从缓存里取到（不能因为先 summary 过一次就丢）；
 *   ④ 缓存坏了/不可用时静默回退读原文，不影响读取。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { TranscriptIndex } from '../lib/transcript-index.js'
import { parseSessionEvents, buildTranscriptResult } from '../lib/session-read.js'

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'dsh-read-cache-'))
}

/** 造两轮会话：第 1 轮 2 条助手消息（含工具调用），第 2 轮 1 条。 */
function events() {
  return [
    { type: 'session', time: 1000, data: { cwd: 'C:\\x' } },
    { type: 'session/title', time: 1001, data: { title: '测试会话' } },
    { type: 'turn/start', time: 1000, data: {} },
    { type: 'user/message', time: 1100, data: { content: [{ type: 'text', text: '第一问：为什么颜色不对' }], source: { kind: 'user' } } },
    { type: 'assistant/message', time: 1200, data: { message: { content: [{ type: 'text', text: '先看配色逻辑' }, { type: 'tool-call', name: 'read' }] } } },
    { type: 'assistant/message', time: 1300, data: { message: { content: [{ type: 'text', text: '改好了' }, { type: 'tool-call', name: 'write' }] } } },
    { type: 'turn/end', time: 1350, data: {} },
    { type: 'turn/start', time: 1400, data: {} },
    { type: 'user/message', time: 1500, data: { content: [{ type: 'text', text: '第二问：测试呢' }], source: { kind: 'user' } } },
    { type: 'assistant/message', time: 1600, data: { message: { content: [{ type: 'text', text: '测试补了' }] } } },
    // 宿主注入：不能当节点
    { type: 'user/message', time: 1650, data: { content: [{ type: 'text', text: 'model-selection 注入的正文' }], source: { kind: 'model-selection' } } },
  ]
}

function withIndex(fn) {
  const dir = tempDir()
  const index = new TranscriptIndex(join(dir, 'idx.sqlite'))
  try {
    return fn(index, dir)
  } finally {
    index.close()
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* Windows 偶发 EBUSY */ }
  }
}

test('cachePut/cacheGet：mtime 一致才命中', () => withIndex((index) => {
  const parsed = parseSessionEvents(events())
  const put = index.cachePut('s-1', 5000, parsed)
  assert.equal(put.ok, true)

  // mtime 一致 → 命中
  const hit = index.cacheGet('s-1', 5000)
  assert.notEqual(hit, null)
  assert.equal(hit.turns.length, parsed.turns.length)
  assert.equal(hit.title, '测试会话')

  // mtime 变了 → 不命中（这是防止读到旧内容的核心）
  assert.equal(index.cacheGet('s-1', 5001), null, 'mtime 变化必须失效')
  assert.equal(index.cacheGet('s-1', 4000), null, 'mtime 回退也必须失效')
  // 未知会话
  assert.equal(index.cacheGet('s-x', 5000), null)
}))

test('cachePut：mtime 无效时拒绝写入（否则下次会被误判命中）', () => withIndex((index) => {
  const parsed = parseSessionEvents(events())
  assert.equal(index.cachePut('s-1', 0, parsed).ok, false)
  assert.equal(index.cachePut('s-1', NaN, parsed).ok, false)
  assert.equal(index.cachePut('s-1', -1, parsed).ok, false)
  assert.equal(index.cacheCount(), 0, '无效 mtime 不能留下缓存条目')
}))

test('缓存存的是未截断全量：不同 mode/limit 复用同一份', () => withIndex((index) => {
  const parsed = parseSessionEvents(events())
  index.cachePut('s-1', 5000, parsed)
  const cached = index.cacheGet('s-1', 5000)

  // summary + limit=1（flat）：取的是「最后 1 条消息」，也就是第 2 轮的助手回复。
  // 注意这不是 bug：flat 的 limit 一直是「取最后 N 条」，用户要看最后发生了什么。
  const a = buildTranscriptResult(cached, { mode: 'summary', limit: 1, sessionId: 's-1' })
  assert.equal(a.turns.length, 1, 'limit 在渲染时生效，不是缓存时')
  assert.equal(a.turns[0].role, 'assistant')
  assert.equal(a.turns[0].text, '测试补了')

  // 要看「最后 1 个需求节点」得用 group=node
  const nodeOne = buildTranscriptResult(cached, { mode: 'summary', limit: 1, group: 'node', sessionId: 's-1' })
  assert.equal(nodeOne.turns.length, 1)
  assert.equal(nodeOne.turns[0].text, '第二问：测试呢', 'node 的 limit 计节点数')

  // full + group=node + 全量
  const b = buildTranscriptResult(cached, { mode: 'full', limit: 200, group: 'node', sessionId: 's-1' })
  assert.equal(b.turns.length, 2, '两个真人节点（注入消息不算）')
  assert.equal(b.turns[0].replies, 2, '第 1 轮合并 2 条助手消息')
  assert.ok(b.turns[0].reply.includes('先看配色逻辑'))
  assert.ok(b.turns[0].reply.includes('改好了'))

  // 同一份缓存、同一参数 → 输出必须完全一致（缓存不能改变答案）
  const c = buildTranscriptResult(cached, { mode: 'summary', limit: 1, sessionId: 's-1' })
  assert.equal(JSON.stringify(a.turns), JSON.stringify(c.turns))
}))

test('mode=full 的 tools 存在缓存里：先 summary 后 full 不丢工具名', () => withIndex((index) => {
  const parsed = parseSessionEvents(events())
  index.cachePut('s-1', 5000, parsed)
  const cached = index.cacheGet('s-1', 5000)

  // 先按 summary 读（工具名不输出）
  const s = buildTranscriptResult(cached, { mode: 'summary', limit: 200, group: 'node', sessionId: 's-1' })
  assert.equal(s.turns[0].tools, undefined, 'summary 模式不输出 tools')

  // 再按 full 读，工具名必须还在
  const f = buildTranscriptResult(cached, { mode: 'full', limit: 200, group: 'node', sessionId: 's-1' })
  assert.ok(Array.isArray(f.turns[0].tools), 'full 模式必须能取到 tools')
  assert.deepEqual(f.turns[0].tools.sort(), ['read', 'write'], '工具名并集也要对')
}))

test('缓存损坏：cacheGet 返回 null 而不是抛异常', () => withIndex((index, dir) => {
  index.cachePut('s-1', 5000, parseSessionEvents(events()))
  // 直接把 payload 改坏
  index.db.prepare('UPDATE transcript_cache SET payload = ? WHERE session_id = ?').run('{坏掉的 json', 's-1')
  assert.equal(index.cacheGet('s-1', 5000), null, '坏缓存当未命中，让调用方读原文重建')
}))

test('cacheTrim：超量时按 cached_at 从旧到新删', () => withIndex((index) => {
  const parsed = parseSessionEvents(events())
  for (let i = 0; i < 5; i++) {
    index.cachePut('s-' + i, 5000, parsed)
    // 让每条的 cached_at 递增（真实场景本来就有先后）
    index.db.prepare('UPDATE transcript_cache SET cached_at = ? WHERE session_id = ?').run(1000 + i, 's-' + i)
  }
  assert.equal(index.cacheCount(), 5)
  const removed = index.cacheTrim({ maxEntries: 2 })
  assert.equal(removed, 3, '5 → 2 要删 3 条')
  assert.equal(index.cacheCount(), 2)
  // 留下的应该是最新的两个
  assert.notEqual(index.cacheGet('s-3', 5000), null)
  assert.notEqual(index.cacheGet('s-4', 5000), null)
  assert.equal(index.cacheGet('s-0', 5000), null, '最旧的应被删')
}))

test('索引不可用时缓存全线降级（不抛异常）', () => {
  const index = new TranscriptIndex('')   // 空路径 = 不可用
  assert.equal(index.cacheGet('s-1', 5000), null)
  assert.equal(index.cachePut('s-1', 5000, { turns: [] }).ok, false)
  assert.equal(index.cacheCount(), 0)
  assert.equal(index.cacheTrim(), 0)
})