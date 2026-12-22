/**
 * de_transcript read 的 group 分组测试。
 *
 * 2026-11-25 新增：read 默认仍是 flat（每条消息一条），但支持 group=node
 * ——以每条 user 消息切一个「需求节点」，其后所有 assistant 文本合并进
 * reply。口径与看板大脑页「修改节点」一致。
 *
 * 为什么需要它：实测同一会话（df304b30）flat 报 935 条、node 报 62 个节点。
 * 一轮里模型会连发十几条中间消息（思考/步骤/工具说明），平铺看会碎成几十条，
 * 按节点看才是「一个要求 + 它引出的一整串动作与结论」，通读时信息更全。
 *
 * 守住三件事：① flat 行为不变；② node 正确合并与计数；③ keyword 在 node
 * 模式下也要能命中「回复」部分（否则关键字在回复里就整个节点都查不到）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { readSessionTranscript } from '../lib/session-read.js'

/** 造一个假 persistence：返回给定事件流。 */
function fakePersistence(events) {
  return {
    async open() {
      return {
        async read() { return { events } },
        async close() {},
      }
    },
  }
}

/** 两轮会话：第 1 轮 3 条助手消息，第 2 轮 2 条。 */
function events() {
  return [
    { type: 'session', time: 1000, data: { cwd: 'C:\\x' } },
    { type: 'turn/start', time: 1000, data: {} },
    { type: 'user/message', time: 1100, data: { content: [{ type: 'text', text: '颜色为什么不对' }], source: { kind: 'user' } } },
    { type: 'assistant/message', time: 1200, data: { message: { content: [{ type: 'text', text: '先看配色逻辑' }] } } },
    { type: 'assistant/message', time: 1300, data: { message: { content: [{ type: 'text', text: '锚点取错了' }] } } },
    { type: 'assistant/message', time: 1400, data: { message: { content: [{ type: 'text', text: '改好了' }] } } },
    { type: 'turn/end', time: 1450, data: {} },
    { type: 'turn/start', time: 1500, data: {} },
    { type: 'user/message', time: 1600, data: { content: [{ type: 'text', text: '再检查一下测试' }], source: { kind: 'user' } } },
    { type: 'assistant/message', time: 1700, data: { message: { content: [{ type: 'text', text: '测试也补了' }] } } },
  ]
}

test('flat 是默认：每条消息一条，行为不变', async () => {
  const result = await readSessionTranscript(fakePersistence(events()), 's-1', { mode: 'summary', limit: 50 })
  assert.equal(result.ok, true)
  assert.equal(result.group, 'flat')
  // 2 条 user + 4 条 assistant
  assert.equal(result.turns.length, 6)
  assert.equal(result.turnCount, 6)
  assert.equal(result.messageCount, 6)
  assert.ok(result.turns.some((t) => t.role === 'assistant' && t.text === '锚点取错了'))
})

test('node 分组：每条 user 一个节点，其后的助手文本合并进 reply', async () => {
  const result = await readSessionTranscript(fakePersistence(events()), 's-1', { mode: 'summary', limit: 50, group: 'node' })
  assert.equal(result.ok, true)
  assert.equal(result.group, 'node')
  assert.equal(result.turns.length, 2, '两个 user 消息 → 两个节点')
  assert.equal(result.turnCount, 2, 'node 模式 turnCount 计节点数')
  assert.equal(result.messageCount, 6, 'messageCount 仍报原始消息总数')

  const first = result.turns[0]
  assert.equal(first.role, 'user')
  assert.equal(first.text, '颜色为什么不对')
  assert.equal(first.replies, 3, '第 1 轮合并了 3 条助手消息')
  assert.ok(first.reply.includes('先看配色逻辑'))
  assert.ok(first.reply.includes('锚点取错了'))
  assert.ok(first.reply.includes('改好了'))

  const second = result.turns[1]
  assert.equal(second.text, '再检查一下测试')
  assert.equal(second.replies, 1)
  assert.ok(second.reply.includes('测试也补了'))
})

test('node 分组：limit 计节点数而不是消息数', async () => {
  const result = await readSessionTranscript(fakePersistence(events()), 's-1', { mode: 'summary', limit: 1, group: 'node' })
  assert.equal(result.turns.length, 1, 'limit=1 只给最后 1 个节点')
  assert.equal(result.turns[0].text, '再检查一下测试')
  assert.equal(result.truncated, true)
})

test('node 分组：keyword 要能命中回复部分', async () => {
  // 「锚点」只出现在第 1 轮的助手消息里，不在任何 user 消息中
  const result = await readSessionTranscript(fakePersistence(events()), 's-1', {
    mode: 'summary', limit: 50, group: 'node', keyword: '锚点',
  })
  assert.equal(result.turns.length, 1, '必须能通过回复命中该节点')
  assert.equal(result.turns[0].text, '颜色为什么不对')
})

test('node 分组：会话中途开始的孤儿助手消息不会造出空节点', async () => {
  const evs = [
    { type: 'session', time: 1000, data: {} },
    // 第一条就是 assistant（截断历史）：不能生成节点
    { type: 'assistant/message', time: 1100, data: { message: { content: [{ type: 'text', text: '孤儿消息' }] } } },
    { type: 'user/message', time: 1200, data: { content: [{ type: 'text', text: '真正的第一问' }], source: { kind: 'user' } } },
    { type: 'assistant/message', time: 1300, data: { message: { content: [{ type: 'text', text: '回答' }] } } },
  ]
  const result = await readSessionTranscript(fakePersistence(evs), 's-2', { mode: 'summary', group: 'node' })
  assert.equal(result.turns.length, 1, '只有一个节点')
  assert.equal(result.turns[0].text, '真正的第一问')
  assert.ok(!result.turns[0].reply.includes('孤儿消息'), '孤儿消息不能混进第一个节点')
})

test('node 分组：空正文的助手消息不制造空行、不计入 replies', async () => {
  const evs = [
    { type: 'session', time: 1000, data: {} },
    { type: 'user/message', time: 1100, data: { content: [{ type: 'text', text: '提个需求' }], source: { kind: 'user' } } },
    { type: 'assistant/message', time: 1200, data: { message: { content: [{ type: 'text', text: '第一段真回复' }] } } },
    // 只有思考/工具、没有正文的中间消息（实测占 94%）
    { type: 'assistant/message', time: 1300, data: { message: { content: [{ type: 'tool-call', name: 'pwsh' }] } } },
    { type: 'assistant/message', time: 1400, data: { message: { content: [] } } },
    { type: 'assistant/message', time: 1500, data: { message: { content: [{ type: 'text', text: '第二段真回复' }] } } },
    { type: 'assistant/message', time: 1600, data: { message: { content: [{ type: 'text', text: '   ' }] } } },
  ]
  const result = await readSessionTranscript(fakePersistence(evs), 's-4', { mode: 'full', group: 'node' })
  const node = result.turns[0]
  assert.equal(node.replies, 2, '只有两条有正文的助手消息计数')
  assert.ok(!node.reply.includes('\n\n\n'), '不应出现连续空行')
  assert.equal(node.reply, '第一段真回复\n\n第二段真回复')
  assert.ok(node.tools.includes('pwsh'), '空正文但带工具调用的消息，工具名仍要收')
})

test('助手正文开头的系统提示复述被剥掉（正文中间的不动）', async () => {
  const evs = [
    { type: 'session', time: 1000, data: {} },
    { type: 'user/message', time: 1100, data: { content: [{ type: 'text', text: '问' }], source: { kind: 'user' } } },
    {
      type: 'assistant/message',
      time: 1200,
      data: { message: { content: [{ type: 'text', text: 'You are a helpful assistant.\n\n真正的内容在这里' }] } },
    },
    {
      type: 'assistant/message',
      time: 1300,
      data: { message: { content: [{ type: 'text', text: '中间提到 You are a helpful assistant. 这句，应当保留' }] } },
    },
  ]
  const result = await readSessionTranscript(fakePersistence(evs), 's-5', { mode: 'messages', group: 'node' })
  const node = result.turns[0]
  assert.ok(!node.reply.startsWith('You are a helpful assistant'), '开头复述必须剥掉')
  assert.ok(node.reply.startsWith('真正的内容在这里'))
  assert.ok(node.reply.includes('中间提到 You are a helpful assistant.'), '正文中间的同样字样不动')
})

test('正文中间「独立成行」的复述也会清掉（句型引用保留）', async () => {
  const evs = [
    { type: 'session', time: 1000, data: {} },
    { type: 'user/message', time: 1100, data: { content: [{ type: 'text', text: '问' }], source: { kind: 'user' } } },
    {
      type: 'assistant/message',
      time: 1200,
      data: { message: { content: [{ type: 'text', text: '前半截内容\n\nYou are a helpful assistant.\n\n后半截内容' }] } },
    },
  ]
  const result = await readSessionTranscript(fakePersistence(evs), 's-6', { mode: 'messages', group: 'node' })
  const reply = result.turns[0].reply
  assert.ok(!/^You are a helpful assistant/m.test(reply))
  assert.ok(!reply.includes('\nYou are a helpful assistant.\n'), '独立成行的复述应被移除')
  assert.ok(reply.includes('前半截内容') && reply.includes('后半截内容'), '真正内容必须保留')
})

test('整条消息只有复述时按空正文处理（不制造空节点内容）', async () => {
  const evs = [
    { type: 'session', time: 1000, data: {} },
    { type: 'user/message', time: 1100, data: { content: [{ type: 'text', text: '问' }], source: { kind: 'user' } } },
    { type: 'assistant/message', time: 1200, data: { message: { content: [{ type: 'text', text: 'You are a helpful assistant.' }] } } },
    { type: 'assistant/message', time: 1300, data: { message: { content: [{ type: 'text', text: '真答案' }] } } },
  ]
  const result = await readSessionTranscript(fakePersistence(evs), 's-7', { mode: 'messages', group: 'node' })
  const node = result.turns[0]
  assert.equal(node.replies, 1, '只有复述的那条不算回复')
  assert.equal(node.reply, '真答案')
})

test('node 分组：宿主注入的 runtime-context 不算 user 节点', async () => {
  const evs = [
    { type: 'session', time: 1000, data: {} },
    { type: 'user/message', time: 1050, data: { content: [{ type: 'text', text: 'Current runtime context. 一大段快照' }], source: { kind: 'runtime-context' } } },
    { type: 'user/message', time: 1100, data: { content: [{ type: 'text', text: '真问题' }], source: { kind: 'user' } } },
    { type: 'assistant/message', time: 1200, data: { message: { content: [{ type: 'text', text: '答案' }] } } },
  ]
  const result = await readSessionTranscript(fakePersistence(evs), 's-3', { mode: 'summary', group: 'node' })
  assert.equal(result.turns.length, 1, '注入快照不能变成一个节点')
  assert.equal(result.turns[0].text, '真问题')
})
