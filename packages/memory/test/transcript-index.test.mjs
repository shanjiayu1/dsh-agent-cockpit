/**
 * 会话全文索引（FTS5）测试。
 *
 * 2026-11-24 新增：de_transcript search 从「线性扫全文」改成「查 FTS5 索引」。
 * 本文件守住四件事：
 *   ① 只收**真人 user 消息**与**每轮最后一条助手文本**——宿主注入的
 *      runtime-context 快照、中间 step 消息都不能进索引；
 *   ② 中文子串可搜（trigram），1–2 字查询自动回退 LIKE；
 *   ③ 重复写入幂等、mtime 未变则跳过；
 *   ④ 索引坏了/不可用时不抛异常，调用方可以安全回退线性扫描。
 *
 * ⚠️ Windows 专属注意：SQLite 句柄不关就删文件会 EBUSY，所以每个用例都必须
 * close()（用 withIndex 包一层，finally 里关）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { TranscriptIndex, extractIndexRows } from '../lib/transcript-index.js'

/**
 * 在临时目录里跑一个用例，结束无论成败都先关索引再删目录。
 * @param {(index: TranscriptIndex, dir: string) => void|Promise<void>} fn
 */
async function withIndex(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-transcript-index-'))
  const index = new TranscriptIndex(join(dir, 'idx.sqlite'))
  try {
    await fn(index, dir)
  } finally {
    index.close()
    // close() 之后 WAL/SHM 也需要一点时间释放；失败不掩盖测试结果。
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        rmSync(dir, { recursive: true, force: true })
        break
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
  }
}

/** 造一个最小会话事件流：1 轮里 2 条助手消息（中间 + 最终）。 */
function sampleEvents() {
  return [
    { type: 'session', time: 1000, data: { cwd: 'C:\\x' } },
    { type: 'turn/start', time: 1000, data: {} },
    { type: 'user/message', time: 1100, data: { content: [{ type: 'text', text: '工作台布局要怎么改' }], source: { kind: 'user' } } },
    // 宿主注入的快照：绝不能被索引
    { type: 'user/message', time: 1150, data: { content: [{ type: 'text', text: 'Current runtime context. 工作台布局快照' }], source: { kind: 'runtime-context' } } },
    // 同一轮的中间消息：含关键字，但按「每轮只留最后一条」应被丢弃
    { type: 'assistant/message', time: 1200, data: { message: { role: 'assistant', content: [{ type: 'text', text: '我先看一下布局代码' }] } } },
    { type: 'assistant/message', time: 1300, data: { message: { role: 'assistant', content: [{ type: 'reasoning', text: '思考中' }, { type: 'text', text: '改好了，布局用纵向流式排列' }] } } },
    { type: 'turn/end', time: 1350, data: { reason: { kind: 'completed' } } },
    { type: 'turn/start', time: 1400, data: {} },
    { type: 'user/message', time: 1500, data: { content: [{ type: 'text', text: '还有 FTS5 索引吗' }], source: { kind: 'user' } } },
    { type: 'assistant/message', time: 1600, data: { message: { role: 'assistant', content: [{ type: 'text', text: '有，索引覆盖全部会话' }] } } },
  ]
}

test('extractIndexRows：只收真人消息 + 每轮最后一条助手文本', () => {
  const rows = extractIndexRows(sampleEvents())
  const texts = rows.map((row) => row.text)
  // 真人用户消息两条都在
  assert.ok(texts.some((t) => t.includes('工作台布局要怎么改')))
  assert.ok(texts.some((t) => t.includes('还有 FTS5 索引吗')))
  // 宿主注入的 runtime-context 快照绝不能进索引
  assert.ok(!texts.some((t) => t.includes('Current runtime context')), '宿主快照不是用户说的话')
  // 同一轮只保留最后一条助手消息
  assert.ok(texts.some((t) => t.includes('布局用纵向流式排列')), '该轮最终回复必须在')
  assert.ok(!texts.some((t) => t === '我先看一下布局代码'), '中间消息应被丢弃')
  // reasoning 块不算正文
  assert.ok(!texts.some((t) => t.includes('思考中')))
  // 轮次编号正确
  const finalTurn = rows.find((row) => row.text.includes('布局用纵向流式排列'))
  assert.equal(finalTurn.turn, 1)
  assert.equal(finalTurn.role, 'assistant')
})

test('索引可用性探测：FTS5 与 trigram 都在才算可用', async () => {
  await withIndex((index) => {
    assert.equal(index.available, true, `索引应可用（原因：${index.reason}）`)
    assert.equal(index.fts, true, 'FTS5 必须可用')
  })
})

test('写入 + 搜索：中文子串走 trigram，长查询命中', async () => {
  await withIndex((index) => {
    const rows = extractIndexRows(sampleEvents())
    const put = index.put('session-aaaa1111-1', 1000, rows)
    assert.equal(put.ok, true)

    const hit = index.search('布局用纵向', { sessionIds: ['session-aaaa1111-1'] })
    assert.equal(hit.ok, true)
    assert.equal(hit.mode, 'fts', '≥3 字应走 trigram MATCH')
    assert.equal(hit.hits.length, 1)
    assert.equal(hit.hits[0].sessionId, 'session-aaaa1111-1')
  })
})

test('搜索：1–2 字查询自动回退 LIKE（trigram 建不出词元）', async () => {
  await withIndex((index) => {
    index.put('session-aaaa1111-1', 1000, extractIndexRows(sampleEvents()))
    // 「布局」只有 2 个字
    const short = index.search('布局', { sessionIds: ['session-aaaa1111-1'] })
    assert.equal(short.ok, true)
    assert.equal(short.mode, 'like', '2 字必须回退 LIKE')
    assert.equal(short.hits.length, 1)
  })
})

test('搜索：会话范围过滤生效（工作区隔离）', async () => {
  await withIndex((index) => {
    index.put('session-aaaa1111-1', 1000, extractIndexRows(sampleEvents()))
    index.put('session-bbbb2222-2', 1000, [
      { turn: 1, role: 'user', time: 1000, text: '另一个工作区里也提到工作台布局' },
    ])

    const scoped = index.search('工作台布局', { sessionIds: ['session-aaaa1111-1'] })
    assert.equal(scoped.hits.length, 1, '只应返回限定范围内的会话')
    assert.equal(scoped.hits[0].sessionId, 'session-aaaa1111-1')

    const all = index.search('工作台布局', {})
    assert.equal(all.hits.length, 2, '不限范围时两个会话都该命中')
  })
})

test('幂等：同一会话重复写入不产生重复条目', async () => {
  await withIndex((index) => {
    const rows = extractIndexRows(sampleEvents())
    index.put('session-aaaa1111-1', 1000, rows)
    index.put('session-aaaa1111-1', 1000, rows)
    index.put('session-aaaa1111-1', 1000, rows)

    // 关键：重复写入若不去重，同一句会命中 3 次。
    // 「工作台布局要怎么改」只在第一条用户消息里出现一次。
    const result = index.search('工作台布局要怎么改', { sessionIds: ['session-aaaa1111-1'] })
    assert.equal(result.hits.length, 1, '同一会话只算一个命中')
    assert.equal(result.hits[0].matched, 1, `重复写入不能翻倍（实际 ${result.hits[0].matched}）`)
    // 元数据表也只应有一行
    assert.equal(index.count(), 1)
  })
})

test('isFresh：mtime 未变视为已索引，变了需要重建', async () => {
  await withIndex((index) => {
    index.put('session-aaaa1111-1', 1000, extractIndexRows(sampleEvents()))
    assert.equal(index.isFresh('session-aaaa1111-1', 1000), true)
    assert.equal(index.isFresh('session-aaaa1111-1', 2000), false, 'mtime 变化必须重建')
    assert.equal(index.isFresh('session-不存在', 1000), false)
  })
})

test('空关键字：返回 ok=false 而不是抛异常', async () => {
  await withIndex((index) => {
    const result = index.search('   ', {})
    assert.equal(result.ok, false)
    assert.equal(result.hits.length, 0)
  })
})

test('prune：清掉索引里已不存在的会话', async () => {
  await withIndex((index) => {
    index.put('session-keep-1', 1000, [{ turn: 1, role: 'user', time: 1, text: '保留我' }])
    index.put('session-gone-2', 1000, [{ turn: 1, role: 'user', time: 1, text: '删掉我' }])
    assert.equal(index.count(), 2)

    const removed = index.prune(['session-keep-1'])
    assert.equal(removed, 1)
    assert.equal(index.count(), 1)
    assert.equal(index.search('删掉我', {}).hits.length, 0)
  })
})

test('索引路径为空：不可用但不抛异常（调用方可回退）', () => {
  const index = new TranscriptIndex('')
  assert.equal(index.available, false)
  assert.equal(index.search('任意').ok, false)
  assert.equal(index.count(), 0)
  assert.equal(index.put('s', 1, []).ok, false)
})

test('多词空格 AND：支持全长词(fts)、长短混排(fts+like)、全短词(like)', async () => {
  await withIndex((index) => {
    index.put('session-multi-1', 1000, [
      { turn: 1, role: 'user', time: 1000, text: '工作台布局改成纵向流式并且保留颜色变量' },
      { turn: 2, role: 'user', time: 1100, text: '只聊了工作台布局没提色彩' },
    ])
    // 全 ≥3 字：走 fts AND
    const r1 = index.search('工作台 纵向流式', {})
    assert.equal(r1.ok, true)
    assert.equal(r1.mode, 'fts')
    assert.equal(r1.hits.length, 1)
    assert.equal(r1.hits[0].turns.length, 1)
    // 长 + 短（≥3 字 + 2 字）：走 fts + LIKE
    const r2 = index.search('工作台 颜色', {})
    assert.equal(r2.ok, true)
    assert.equal(r2.mode, 'fts')
    assert.equal(r2.hits[0].turns.length, 1)
    // 全短词（2 字 + 2 字）：走 LIKE AND
    const r3 = index.search('布局 颜色', {})
    assert.equal(r3.ok, true)
    assert.equal(r3.mode, 'like')
    assert.equal(r3.hits[0].turns.length, 1)
    // 缺任一词不命中
    const r4 = index.search('布局 不存在词', {})
    assert.equal(r4.ok, true)
    assert.equal(r4.hits.length, 0)
  })
})
