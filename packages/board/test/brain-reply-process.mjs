/* 回复详情里的「运行过程」：
 *  · 运行中：显示步骤流（思考 / 读取 / 运行命令…），没有正式回复；
 *  · 正式回复一出现（durable 或流式 text-delta）：整块过程隐藏，只显示正文；
 *  · 中断：过程留着当诊断，标题写「已中断」并给原因。
 * 这里直接拿真机事件形状（durable + transient live-chunk）过一遍判定，
 * 再用假 h 渲染回复详情验证 DOM 结构。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function grabFn(name, indent) {
  const pad = indent || '    '
  const at = source.indexOf(pad + 'function ' + name + '(')
  assert.ok(at > 0, name + ' 应存在')
  let depth = 0
  for (let i = source.indexOf('{', at); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(at, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}

const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity).filter(c => c !== null && c !== false && c !== undefined) })
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : node && Array.isArray(node.children) ? node.children.map(text).join(' ') : ''
const classes = node => {
  const out = []
  const walk = current => {
    if (!current || typeof current !== 'object') return
    const cls = current.props && current.props.className
    if (typeof cls === 'string') out.push(cls)
    if (Array.isArray(current.children)) current.children.forEach(walk)
  }
  walk(node)
  return out
}

const c = {
  h,
  view: 'brain',
  brainPickSession: 's1',
  brainTurn: -1,
  brainReplyBox: { font: 13 },
  BRAIN_REPLY_BOX_DEFAULT: { font: 13 },
  brainReply: { sessionId: 's1', loading: false, prompt: '做一个页面', reply: '', turns: [{ id: 'msg-1', text: '做一个页面', reply: '' }], process: null, error: '' },
  renderMarkdown: value => h('pre', {}, value),
  sessionRootOf: () => '',
  stopEvent() {},
  setBrainReplyFont() {},
  openBrainReplyFile() {},
  setBrainReplyOpen() {},
}
vm.createContext(c)
const catalogStart = source.indexOf('    var PROCESS_DETAIL_KEYS')
const catalogEnd = source.indexOf('    function processClip')
assert.ok(catalogStart > 0 && catalogEnd > catalogStart)
vm.runInContext(source.slice(catalogStart, catalogEnd), c)
for (const name of ['processClip', 'processToolActivity', 'processActivityText', 'processToolDetail', 'processDurationText', 'collectTurnProcess', 'turnEndReasonText', 'brainReplyForTurn']) {
  vm.runInContext(grabFn(name), c)
}
vm.runInContext(grabFn('processStepsRef', '      ') + '\n' + grabFn('renderBrainProcessBlock', '      ') + '\n' + grabFn('renderBrainReplyDock', '      '), c)

/* —— 真机事件形状 —— */
let seq = 0
const t0 = 1_800_000_000_000
const durable = (type, data, time) => ({ type: 'event', event: { type, data: data || {}, seq: ++seq, time: time === undefined ? t0 + seq : time } })
const transient = (type, data, time) => ({ type: 'transient', event: { type, data: data || {}, seq: ++seq, time: time === undefined ? t0 + seq : time } })

function runningEntries() {
  seq = 0
  return [
    durable('user/message', { content: [{ type: 'text', text: '做一个页面' }] }),
    durable('turn/start', { turn: 7 }),
    durable('step/start', { turn: 7, step: 1 }),
    durable('assistant/message', { turn: 7, step: 1, message: { content: [
      { type: 'reasoning', text: '先看看现有文件。\n\n再决定怎么改。' },
      { type: 'tool-call', id: 'c1', name: 'read', arguments: {} },
    ] } }),
    durable('tool/call', { turn: 7, step: 1, callId: 'c1', name: 'read', arguments: { file_path: 'C:/work/a.txt' } }),
    durable('tool/result', { turn: 7, step: 1, message: { source: { callId: 'c1' }, content: [{ type: 'text', text: '文件内容' }] } }),
    durable('step/end', { turn: 7, step: 1 }),
    durable('step/start', { turn: 7, step: 2 }),
    durable('assistant/message', { turn: 7, step: 2, message: { content: [
      { type: 'reasoning', text: '再看一下目录。' },
      { type: 'tool-call', id: 'c2', name: 'pwsh', arguments: {} },
    ] } }),
    durable('tool/call', { turn: 7, step: 2, callId: 'c2', name: 'pwsh', arguments: { command: 'Get-ChildItem' } }),
  ]
}

const live = vm.runInContext('collectTurnProcess', c)(runningEntries(), t0 + 9000)
assert.ok(live, 'the process is derived from the window')
assert.equal(live.turn, 7)
assert.equal(live.running, true)
assert.equal(live.hasFormalReply, false, 'no reply yet → process stays')
assert.equal(live.counts.tool, 2)
assert.equal(live.rows.length, 4, 'two reasoning rows + two tool rows')
assert.equal(live.rows[1].kind, 'read')
assert.equal(live.rows[1].text, 'C:/work/a.txt')
assert.equal(live.rows[1].status, 'done')
assert.equal(live.rows[3].kind, 'commands')
assert.equal(live.rows[3].text, 'Get-ChildItem')
assert.equal(live.rows[3].status, 'running', 'the latest call is still executing')
assert.equal(live.activity, 'commands')
assert.equal(live.detail, 'Get-ChildItem')

/* 回复详情：运行中显示过程，不显示「最新回复」。 */
c.brainReply.process = live
let dock = c.renderBrainReplyDock({ id: 's1', title: '会话' }, '工作区')
let cls = classes(dock)
assert.ok(cls.includes('dtb-brain-replybox-process'), 'the process block is rendered while running')
assert.ok(text(dock).includes('运行过程 · 运行中'))
assert.ok(text(dock).includes('读取') && text(dock).includes('C:/work/a.txt'))
assert.ok(text(dock).includes('运行命令') && text(dock).includes('Get-ChildItem'))
assert.ok(!text(dock).includes('最新回复'), 'no reply label before the answer exists')
assert.ok(text(dock).includes('回复详情 · 最新 · 运行中'))

/* 流式正式文本一出现：过程立刻隐藏，正文顶上来。 */
const withStream = runningEntries()
withStream.push(durable('step/end', { turn: 7, step: 2 }))
withStream.push(durable('step/start', { turn: 7, step: 3 }))
withStream.push(transient('assistant/live-chunk', { turn: 7, step: 3, attemptId: 'a1', chunk: { type: 'text-delta', text: '这是正式回复的开头' } }))
const streaming = vm.runInContext('collectTurnProcess', c)(withStream, t0 + 9000)
assert.equal(streaming.hasFormalReply, true, 'a streaming text-delta is already the formal reply')
assert.equal(streaming.replyText, '这是正式回复的开头')
c.brainReply.process = streaming
dock = c.renderBrainReplyDock({ id: 's1', title: '会话' }, '工作区')
assert.ok(!classes(dock).includes('dtb-brain-replybox-process'), 'the process hides as soon as the answer streams')
assert.ok(text(dock).includes('这是正式回复的开头'), 'the streaming answer is shown')
assert.ok(text(dock).includes('最新回复'))

/* 中断：没有正式回复，过程留着，标题写明已中断与原因。 */
const broken = runningEntries()
broken.push(durable('step/end', { turn: 7, step: 2 }))
broken.push(durable('turn/end', { turn: 7, reason: { kind: 'error', error: { message: '429: token plan rate limit exceeded', code: 'QUOTA' } } }))
const interrupted = vm.runInContext('collectTurnProcess', c)(broken, t0 + 20000)
assert.equal(interrupted.running, false)
assert.equal(interrupted.hasFormalReply, false)
assert.equal(interrupted.endKind, 'error')
assert.equal(interrupted.endReason, '429: token plan rate limit exceeded')
c.brainReply.process = interrupted
dock = c.renderBrainReplyDock({ id: 's1', title: '会话' }, '工作区')
assert.ok(classes(dock).includes('dtb-brain-replybox-process'), 'an interrupted run keeps the process for diagnosis')
assert.ok(text(dock).includes('运行过程 · 已中断'))
assert.ok(text(dock).includes('429: token plan rate limit exceeded'))

/* 选了更早的修改节点：只看那一轮的回复，不把最新一轮的过程搬过去。 */
c.brainReply.turns = [{ id: 'msg-1', text: '第一轮', reply: '第一轮回复' }, { id: 'msg-2', text: '第二轮', reply: '' }]
c.brainTurn = 'msg-1'
c.brainReply.process = live
dock = c.renderBrainReplyDock({ id: 's1', title: '会话' }, '工作区')
assert.ok(!classes(dock).includes('dtb-brain-replybox-process'), 'older nodes never show the latest process')
assert.ok(text(dock).includes('第一轮回复'))

/* 工具分类与详情口径对齐项目页。 */
const activity = vm.runInContext('processToolActivity', c)
assert.equal(activity('read'), 'read')
assert.equal(activity('grep'), 'search')
assert.equal(activity('glob'), 'search')
assert.equal(activity('apply_patch'), 'edit')
assert.equal(activity('pwsh'), 'commands')
assert.equal(activity('run_code'), 'code')
assert.equal(activity('web_search'), 'webSearch')
assert.equal(activity('subagent'), 'subagents')
assert.equal(activity('todo_write'), 'plan')
assert.equal(activity('ask_user_question'), 'questions')
assert.equal(activity('memory'), 'tools')
const detail = vm.runInContext('processToolDetail', c)
assert.equal(detail({ file_path: 'C:/a.txt' }), 'C:/a.txt')
assert.equal(detail({ command: 'npm test' }), 'npm test')
assert.equal(detail('{"query":"abc"}'), 'abc')
assert.equal(detail({ questions: [{ question: '选哪一个？' }] }), '选哪一个？')
assert.ok(detail({ prompt: 'x'.repeat(200) }).endsWith('…'))
assert.equal(vm.runInContext('processDurationText', c)(42_000), '42 秒')
assert.equal(vm.runInContext('processDurationText', c)(72_000), '1 分 12 秒')

/* CSS 必须真的存在（玻璃插件的规则不能把步骤区压成一条黑底）。 */
for (const rule of ['.dtb-brain-replybox-process{', '.dtb-brain-replybox-steps{', '.dtb-brain-replybox-step-detail{', '.dtb-brain-replybox-process-dot.running{']) {
  assert.ok(source.includes(rule), 'missing CSS rule ' + rule)
}

console.log('PASS: 运行过程按项目页口径显示步骤，正式回复（含流式）出现即隐藏，中断保留诊断；更早节点不串过程')