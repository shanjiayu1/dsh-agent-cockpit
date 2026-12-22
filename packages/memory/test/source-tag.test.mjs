/**
 * test/source-tag.test.mjs — 条目来源标记 [src:…] 的行为测试。
 *
 * 覆盖四件事：
 *   ① 会话 ID → 8 位指纹的推导（含各种形态与非法输入）；
 *   ② 标记的插入位置（[id] 之后、时间戳之后、正文之前）与幂等性；
 *   ③ 解析/剥离不误伤正文里出现的同名文本；
 *   ④ 端到端：store.add 写 project/key 时真的盖了标记，且归一化能剥掉它。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  extractSourceTag, insertSourceTag, sourceOfAgent, sourceOfSession, stripSourceTag,
} from '../lib/source-tag.js'
import { normalizeEntryText } from '../lib/session-read.js'
import { MemoryStore } from '../lib/store.js'

test('sourceOfSession：标准 session-<8hex>-… 取第一段', () => {
  assert.equal(sourceOfSession('session-8669f917-1d40-4b11-a25d-c4b17d9de94a'), '8669f917')
  assert.equal(sourceOfSession('session-f7f800c8-0877-4a7a-8a84-263f862b1450'), 'f7f800c8')
})

test('sourceOfSession：裸 UUID 也能取（无 session- 前缀）', () => {
  assert.equal(sourceOfSession('8669f917-1d40-4b11-a25d-c4b17d9de94a'), '8669f917')
})

test('sourceOfSession：大写归一为小写', () => {
  assert.equal(sourceOfSession('session-ABCDEF12-0000-0000-0000-000000000000'), 'abcdef12')
})

test('sourceOfSession：空/非法输入返回 null（绝不抛）', () => {
  assert.equal(sourceOfSession(''), null)
  assert.equal(sourceOfSession(undefined), null)
  assert.equal(sourceOfSession(null), null)
  assert.equal(sourceOfSession('随便一个名字'), null)
  assert.equal(sourceOfSession('session-xyz'), null)
})

test('sourceOfAgent：header.id 优先，回退 session.id / agent.id', () => {
  assert.equal(sourceOfAgent({ session: { header: { id: 'session-aaaaaaaa-1' }, id: 'session-bbbbbbbb-1' } }), 'aaaaaaaa')
  assert.equal(sourceOfAgent({ session: { id: 'session-bbbbbbbb-1' } }), 'bbbbbbbb')
  assert.equal(sourceOfAgent({ id: 'session-cccccccc-1' }), 'cccccccc')
  assert.equal(sourceOfAgent(undefined), null)
  assert.equal(sourceOfAgent({}), null)
})

test('insertSourceTag：插在时间戳之后、正文之前', () => {
  const out = insertSourceTag('[2026-11-19 12:12] 正文内容', 'abcdef12')
  assert.equal(out, '[2026-11-19 12:12] [src:abcdef12] 正文内容')
})

test('insertSourceTag：[id:…] 保持在最前，src 在其后', () => {
  const out = insertSourceTag('[id:12345678] [2026-11-19 12:12] 正文', 'abcdef12')
  assert.equal(out, '[id:12345678] [2026-11-19 12:12] [src:abcdef12] 正文')
})

test('insertSourceTag：[git …] 之前插入（src 紧跟时间戳）', () => {
  const out = insertSourceTag('[2026-11-19 12:12] [git main] 正文', 'abcdef12')
  assert.equal(out, '[2026-11-19 12:12] [src:abcdef12] [git main] 正文')
})

test('insertSourceTag：幂等（已有标记不再插第二个）', () => {
  const once = insertSourceTag('[2026-11-19 12:12] 正文', 'abcdef12')
  const twice = insertSourceTag(once, 'abcdef12')
  assert.equal(twice, once)
  // 换一个指纹也不覆盖（已有归属不被改写）
  assert.equal(insertSourceTag(once, '99999999'), once)
})

test('insertSourceTag：src 为空时原样返回', () => {
  assert.equal(insertSourceTag('[2026-11-19 12:12] 正文', null), '[2026-11-19 12:12] 正文')
  assert.equal(insertSourceTag('[2026-11-19 12:12] 正文', ''), '[2026-11-19 12:12] 正文')
})

test('extractSourceTag：能取出标记，无标记返回 null', () => {
  assert.equal(extractSourceTag('[2026-11-19 12:12] [src:abcdef12] 正文'), 'abcdef12')
  assert.equal(extractSourceTag('[id:12345678] [2026-11-19 12:12] [src:abcdef12] 正文'), 'abcdef12')
  assert.equal(extractSourceTag('[2026-11-19 12:12] 正文'), null)
})

test('extractSourceTag：正文里出现 [src:…] 字样不算（只认头部）', () => {
  assert.equal(extractSourceTag('[2026-11-19 12:12] 说明：格式是 [src:abcdef12] 这种'), null)
})

test('stripSourceTag：剥掉标记，其余原样', () => {
  assert.equal(stripSourceTag('[2026-11-19 12:12] [src:abcdef12] 正文'), '[2026-11-19 12:12] 正文')
  assert.equal(stripSourceTag('[id:12345678] [2026-11-19 12:12] [src:abcdef12] 正文'), '[id:12345678] [2026-11-19 12:12] 正文')
  // 正文里的不动
  assert.equal(
    stripSourceTag('[2026-11-19 12:12] 格式是 [src:abcdef12]'),
    '[2026-11-19 12:12] 格式是 [src:abcdef12]',
  )
})

test('normalizeEntryText：剥掉 [src:…]（否则正文比对全失配）', () => {
  assert.equal(normalizeEntryText('[2026-11-19 12:12] [src:abcdef12] 正文内容'), '正文内容')
  // 与无标记的历史条目归一化结果一致 —— 这是迁移时新旧条目能对齐的关键
  assert.equal(
    normalizeEntryText('[2026-11-19 12:12] [src:abcdef12] 正文内容'),
    normalizeEntryText('[2026-11-19 12:12] 正文内容'),
  )
})

test('端到端：store.add 写 project 轨自动盖来源标记', () => {
  const dir = mkdtempSync(join(tmpdir(), 'src-tag-'))
  try {
    const store = new MemoryStore(dir, { entryDatePrefix: true })
    const agent = { session: { header: { id: 'session-1a2b3c4d-9999', cwd: dir }, id: 'session-1a2b3c4d-9999' } }
    const res = store.add('project', '项目日志正文', agent)
    assert.equal(res.ok, true)
    // project 轨落在 projects/<hash>/MEMORY.md，不在根目录
    const text = readFileSync(store.pathOf('project', agent), 'utf8')
    assert.match(text, /\[src:1a2b3c4d\]/)
    assert.match(text, /项目日志正文/)
    // 时间戳仍在 src 之前（日期过滤依赖它）
    assert.match(text, /\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\] \[src:1a2b3c4d\]/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('端到端：store.add 写 key 轨也盖标记', () => {
  const dir = mkdtempSync(join(tmpdir(), 'src-tag-key-'))
  try {
    const store = new MemoryStore(dir, { entryDatePrefix: true })
    const agent = { session: { header: { id: 'session-deadbeef-9999', cwd: dir } } }
    store.add('key', '关键记忆正文', agent)
    const text = readFileSync(store.pathOf('key', agent), 'utf8')
    assert.match(text, /\[src:deadbeef\]/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('端到端：拿不到会话 ID 时不盖标记，但写入照常成功', () => {
  const dir = mkdtempSync(join(tmpdir(), 'src-tag-none-'))
  try {
    const store = new MemoryStore(dir, { entryDatePrefix: true })
    // 外部执行器场景：有 cwd 能定位目录，但没有会话 ID
    const agent = { session: { header: { cwd: dir } } }
    const res = store.add('project', '外部执行器写的日志', agent)
    assert.equal(res.ok, true)
    const text = readFileSync(store.pathOf('project', agent), 'utf8')
    assert.doesNotMatch(text, /\[src:/)
    assert.match(text, /外部执行器写的日志/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('端到端：daily 轨不盖标记（全局日期日志，不按工作区走）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'src-tag-daily-'))
  try {
    const store = new MemoryStore(dir, { entryDatePrefix: true })
    const agent = { session: { header: { id: 'session-1a2b3c4d-9999', cwd: dir } } }
    store.add('daily', '今日进展', agent)
    const text = readFileSync(join(dir, 'daily', new Date().toISOString().slice(0, 10) + '.md'), 'utf8')
    assert.doesNotMatch(text, /\[src:/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('端到端：带标记的条目仍能被 extractEntryDate 按日期识别', async () => {
  const { extractEntryDate } = await import('../lib/store.js')
  assert.equal(extractEntryDate('[2026-11-19 12:12] [src:abcdef12] 正文'), '2026-11-19')
  assert.equal(extractEntryDate('[id:12345678] [2026-11-19 12:12] [src:abcdef12] 正文'), '2026-11-19')
})
