/* 会话详情「修改节点」每一条的右键菜单：分叉 / 取消；分叉后跳到新会话详情。
 *
 * 0.95.0 新增。护栏锁住：
 *   ① 每个节点按钮都绑 onContextMenu → openBrainNodeForkMenu(..., pickSession.id)；
 *   ② 菜单里有「分叉」项，点它调用 forkBrainTurn → sessions.fork({sessionId, atSeq})；
 *   ③ atSeq 取节点 id 的 msg-<seq>，并跨过该节点那一轮的 turn/end（含整节回复）；
 *   ④ fork 回执带新会话 id 时 setBrainPickSession(新 id) 跳到新会话详情。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 每个节点都挂右键菜单，且带会话 id —— */
const chainMarkup = source.slice(source.indexOf("className: 'dtb-brain-chain-list'"))
const stepAt = chainMarkup.indexOf("className: 'dtb-gd-step'")
assert.ok(stepAt >= 0, '节点按钮必须存在')
const stepTag = chainMarkup.slice(stepAt, chainMarkup.indexOf('\n                    )', stepAt))
assert.match(stepTag, /onContextMenu: function \(event\)/, '每个节点都要能右键')
assert.match(stepTag, /openBrainNodeForkMenu\(event,/, '右键打开节点分叉菜单')
assert.match(stepTag, /pickSession\.id/, '右键要把当前会话 id 带进菜单')
assert.match(stepTag, /id: turn\.id/, '右键要把节点 id（msg-<seq>）带进菜单')

/* 菜单渲染进组件树，且有独立的关菜单 effect。 */
const treeAt = source.indexOf('renderBrainNodeForkMenu(),')
assert.ok(treeAt > 0, '节点分叉菜单必须挂进渲染树')
assert.match(source, /\[brainNodeForkMenu\]/, '点别处 / Esc 关菜单的 effect 必须依赖该状态')

/* —— ② / ③ / ④：把 forkBrainTurn 抽进 vm 真跑一遍 —— */
const fnAt = source.indexOf('      function forkBrainTurn(')
assert.ok(fnAt > 0, 'missing forkBrainTurn')
const fnEnd = source.indexOf('\n      }\n', fnAt)
const fnBody = source.slice(fnAt, fnEnd + '      }\n'.length)

const calls = []
const store = { notice: '', pick: '', reply: '', replyOpen: false, turn: 'x' }
const sandbox = {
  console, Number, String, Object, Array, Math, JSON, Date, Promise, RegExp,
  setNotice(v) { store.notice = v },
  ensureBrainWorkbench() { store.workbench = true },
  setBrainPickSession(v) { store.pick = v },
  setBrainReplySessionId(v) { store.reply = v },
  setBrainReplyOpen(v) { store.replyOpen = v },
  setBrainTurn(v) { store.turn = v },
  sessionsSvc: {
    fork(opts) { calls.push(['fork', opts]); return Promise.resolve({ sessionId: 'new-session-1' }) },
    using(sid, meta, cb) {
      calls.push(['using', sid, meta])
      /* 一段事件流：user@10（节点）→ 工具@12 → turn/end@14 → 下一轮 user@20。
       * 分叉点必须跨过 turn/end@14，而不是停在 10 或 12。 */
      const reference = {
        binding: { eventSource: { getSnapshot: () => ({ entries: [
          { type: 'durable', event: { type: 'user/message', seq: 10, time: 1 } },
          { type: 'transient', event: { type: 'assistant/live', seq: 11 } },
          { type: 'durable', event: { type: 'tool/call', seq: 12, time: 2 } },
          { type: 'durable', event: { type: 'turn/end', seq: 14, time: 3 } },
          { type: 'durable', event: { type: 'user/message', seq: 20, time: 4 } }
        ] }) } }
      }
      return Promise.resolve(cb(reference))
    },
    refresh() { calls.push(['refresh']); return Promise.resolve() }
  }
}
vm.createContext(sandbox)
vm.runInContext(fnBody + '\nthis.__fork = forkBrainTurn', sandbox)

sandbox.__fork({ id: 'msg-10', text: '改成用新方案' }, 'source-session')
await new Promise((r) => setTimeout(r, 20))

const forkCall = calls.find((c) => c[0] === 'fork')
assert.ok(forkCall, '必须真的调用 sessionsSvc.fork')
assert.equal(forkCall[1].sessionId, 'source-session', 'fork 的是原会话')
assert.equal(forkCall[1].atSeq, 14, '分叉点跨过该节点的 turn/end（含整节回复）')
assert.equal(store.pick, 'new-session-1', 'fork 后跳到新会话详情')
assert.equal(store.reply, 'new-session-1', '回复详情也跟着切到新会话')
assert.equal(store.replyOpen, true, '回复详情打开')
assert.equal(store.turn, -1, '新会话回到最新一轮')
assert.equal(store.workbench, true, '大屏模式下先退回工作台，否则两栏隐藏看不见')
assert.match(store.notice, /已跳到新会话详情/, '给出跳转反馈')

/* 节点没有稳定序号时不能乱 fork。 */
calls.length = 0
sandbox.__fork({ id: '', text: '未加载' }, 'source-session')
assert.ok(!calls.some((c) => c[0] === 'fork'), '没有 msg-<seq> 的节点不允许分叉')
assert.match(store.notice, /无法分叉/, '给出明确提示')

/* 回归 ①：早期历史节点不在实时事件窗口内（窗口只有 seq 12000..12420）时，
 * 绝不能误扫最新页里的 turn/end@12420，必须落到该节点自己的 endSeq。 */
calls.length = 0
sandbox.sessionsSvc.using = (sid, meta, cb) => {
  calls.push(['using', sid, meta])
  const reference = {
    ready: Promise.resolve(),
    binding: { eventSource: { getSnapshot: () => ({ entries: [
      { type: 'durable', event: { type: 'user/message', seq: 12175, time: 100 } },
      { type: 'durable', event: { type: 'assistant/message', seq: 12418, time: 101 } },
      { type: 'durable', event: { type: 'turn/end', seq: 12420, time: 102 } }
    ] }) } }
  }
  return Promise.resolve(cb(reference))
}
sandbox.__fork({ id: 'msg-9', text: '初始需求', endSeq: 540 }, 'long-session')
await new Promise((r) => setTimeout(r, 20))
const oldFork = calls.find((c) => c[0] === 'fork')
assert.ok(oldFork, '早期节点也能正常分叉')
assert.equal(oldFork[1].atSeq, 540, '早期节点不在实时窗口时必须用自身 endSeq，不能误截到最新页 12420')

/* 回归 ②：当前轮缺 turn/end 后直接紧跟下一条真实用户消息，遇到下一条用户消息必须停止。 */
calls.length = 0
sandbox.sessionsSvc.using = (sid, meta, cb) => {
  const reference = {
    binding: { eventSource: { getSnapshot: () => ({ entries: [
      { type: 'durable', event: { type: 'user/message', seq: 10, time: 1 } },
      { type: 'durable', event: { type: 'user/message', seq: 11, data: { source: { kind: 'system' } }, time: 1 } },
      { type: 'durable', event: { type: 'assistant/message', seq: 12, time: 2 } },
      { type: 'durable', event: { type: 'user/message', seq: 20, data: { source: { kind: 'user' } }, time: 3 } },
      { type: 'durable', event: { type: 'turn/end', seq: 25, time: 4 } }
    ] }) } }
  }
  return Promise.resolve(cb(reference))
}
sandbox.__fork({ id: 'msg-10', text: '第一轮', endSeq: 12 }, 'no-end-session')
await new Promise((r) => setTimeout(r, 20))
const noEndFork = calls.find((c) => c[0] === 'fork')
assert.equal(noEndFork[1].atSeq, 12, '缺 turn/end 时遇到下一条真实用户消息必须停在 12，不能吞进下一轮 25')

console.log('PASS: 修改节点每条可右键 → 分叉 → sessions.fork(atSeq=整节末尾，早期冷节点与缺 turn/end 均不串轮) → 跳到新会话详情')
