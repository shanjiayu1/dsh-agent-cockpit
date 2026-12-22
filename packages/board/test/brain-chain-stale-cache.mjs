/* 回归：会话在缓存之后又长了，陈旧缓存的 hasMore:false 不能挡住补历史。
 *
 * 视频工作区的长会话（如 super agent 的 EAC 视频会话）归档里有 13 个真人节点，
 * 但宿主热窗只覆盖末尾 2 个。若之前缓存是按「短会话、hasMore:false」写下的，
 * 再次选中该会话时缓存复用 hasMore:false → loadHistory 直接返回 → 中段节点
 * 永远补不回来，用户看到的就是「修改节点不全」。
 *
 * 修复：缓存写入时记 lastSeq（当时事件窗末尾 seq）；下次进入若发现末尾变大，
 * 判定缓存陈旧、丢弃后从头分页。本测试锁住这条链路。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
function method(name) {
  const start = source.indexOf('function ' + name + '(')
  assert.ok(start >= 0, 'missing ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}

/* 源码必须带缓存失效逻辑（防止有人删掉又回退） */
assert.match(source, /lastSeq: maxSeqOf\(snapshot\.entries\)/, 'cache records lastSeq')
assert.match(source, /maxSeqOf\(nowEntries\) > cached\.lastSeq/, 'stale cache is detected by a grown tail')
assert.match(source, /historyMessages = \[\][\s\S]{0,120}historyHasMore = null/, 'stale cache is dropped for a full re-page')

let effect, cleanup, timer = 0
const references = {}
const c = {
  view: 'brain', brainPickSession: '', brainReplySessionId: '', brainTurn: -1, brainReply: {},
  brainHistoryLoader: { current: null }, Promise, AbortController, TRANSCRIPT_LIMIT: 60,
  withTimeout: p => p, setTimeout: () => ++timer, clearTimeout() {},
  brainBrowseMemory: { loadedSession: '' },
  brainTurnCache: {}, brainChainTurns: {},
  brainTurnCachePut(sid, value) { c.brainTurnCache[sid] = value },
  useEffect: fn => { effect = fn },
  setBrainTurn: v => { c.brainTurn = v },
  setBrainReply: v => { c.brainReply = v },
  sessionsSvc: { retain: id => references[id] }
}

/* 装进沙箱：过滤/合并 helper + 组件作用域的 maxSeqOf + 读取 effect */
vm.createContext(c)
for (const name of ['blocksText', 'hasAttachmentBlocks', 'eventText', 'collectTranscript',
  'latestAssistantText', 'mergeBrainMessages', 'brainReplyForTurn', 'maxSeqOf']) {
  vm.runInContext(method(name), c)
}
const begin = source.indexOf('      /* 只在选中会话卡片时保留该会话的引用')
const a = source.indexOf('      useEffect(', begin)
const b = source.indexOf('      var brainRef = useRef(', a)
vm.runInContext(source.slice(a, b), c)

/* 真人节点：seq 1, 50, 100（旧缓存只知道 1）；会话又长了，热窗末尾到 seq 300 */
function evt(seq, role, text, kind = 'user') {
  return { type: role + '/message', seq, time: seq, data: role === 'user'
    ? { source: { kind }, content: [{ type: 'text', text }] }
    : { message: { content: [{ type: 'text', text }] } } }
}
function wrap(e) { return { type: 'durable', event: e } }

/* 陈旧缓存：hasMore:false、lastSeq:100（旧会话末尾），只有 1 个节点 */
c.brainTurnCache['s1'] = {
  hasMore: false, beforeSeq: 100, lastSeq: 100,
  messages: [wrap(evt(1, 'user', '旧节点'))],
  turns: [{ id: 'msg-1', text: '旧节点', reply: '' }],
  seenTurns: 1, process: null, prompt: '旧节点', reply: '', at: Date.now() - 10000
}

/* 宿主热窗：seq 250-300，末尾 300 > 缓存 100（会话变长了），hasMore:true */
const hot = [250, 260, 270, 280, 290, 300].filter(s => s !== 260 && s !== 280)
  .flatMap(s => [wrap(evt(s, 'user', '节点' + s)), wrap(evt(s + 1, 'assistant', '回复' + s))])
const ref = {
  entries: hot, released: 0, listeners: [], calls: 0,
  ready: Promise.resolve(),
  release() { this.released++ },
  binding: {
    eventSource: {
      getSnapshot: () => ({ entries: ref.entries, hasMore: true }),
      subscribe: fn => { ref.listeners.push(fn); return () => {} }
    },
    session: { getSnapshot: () => ({ hasMore: true, openState: 'open' }) }
  }
}
ref.page = async request => {
  ref.calls++
  /* 更早的三页，把 seq 150/50/1 的节点补回来 */
  if (ref.calls === 1) {
    return { ok: true, value: { records: [wrap(evt(150, 'user', '节点150')), wrap(evt(151, 'assistant', '回复150'))], hasMore: true } }
  }
  if (ref.calls === 2) {
    return { ok: true, value: { records: [wrap(evt(50, 'user', '节点50')), wrap(evt(51, 'assistant', '回复51'))], hasMore: true } }
  }
  return { ok: true, value: { records: [wrap(evt(1, 'user', '旧节点')), wrap(evt(2, 'assistant', '回复1'))], hasMore: false } }
}
references['s1'] = ref
c.modelApiSvc = { page: async (request, signal) => ref.page(request, signal) }

if (cleanup) cleanup()
c.brainPickSession = 's1'
cleanup = effect()

/* 等分页收敛 */
async function until(predicate) { for (let i = 0; i < 2000; i++) { await Promise.resolve(); if (predicate()) return } assert.fail('paging did not settle') }
await until(() => !c.brainReply.historyLoading && c.brainReply.turns.length >= 4)

/* 陈旧缓存被丢弃 → 重新分页（page 被调用），中段节点回来了 */
assert.ok(ref.calls >= 2, 'stale cache must trigger cold paging (page called)')
const got = c.brainReply.turns.map(t => Number(String(t.id).replace('msg-', '')))
assert.ok(got.includes(1) && got.includes(50) && got.includes(150),
  'middle nodes restored; got=' + JSON.stringify(got))
assert.equal(c.brainReply.hasMore, false, 'paging reached the beginning')
/* 缓存已刷新：lastSeq 更新到当前末尾，不会再被误判为陈旧 */
assert.ok(c.brainTurnCache['s1'].lastSeq >= 300, 'cache lastSeq refreshed to current tail')

if (cleanup) cleanup()
console.log('PASS: 陈旧缓存（hasMore:false）不再挡住补历史，会话变长后中段节点全部补回')
