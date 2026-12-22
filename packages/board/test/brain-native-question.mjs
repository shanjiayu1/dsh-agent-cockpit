/* 大脑页回答原生 ask_user_question（项目页那张选择框）：
 * 从 uiSession.sessionStatus 读到待作答提问、单选一键提交、多选累积、
 * 自由输入顶替单选勾选、跳过、整批覆盖每一题、通道异常时的中文提示。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
function method(name, indent = '      ') {
  const a = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(a >= 0, 'missing ' + name)
  const b = source.indexOf('\n' + indent + '}\n', a)
  assert.ok(b > a, 'unterminated ' + name)
  return source.slice(a, b + indent.length + 3)
}

const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity).filter(c => c !== null && c !== false && c !== undefined) })
function find(node, test) {
  if (!node || typeof node !== 'object') return null
  if (test(node)) return node
  for (const child of node.children || []) {
    const hit = find(child, test)
    if (hit) return hit
  }
  return null
}
function findAll(node, test, out = []) {
  if (!node || typeof node !== 'object') return out
  if (test(node)) out.push(node)
  for (const child of node.children || []) findAll(child, test, out)
  return out
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

function makePending(questions, snapshot) {
  const calls = []
  const pending = {
    kind: 'question', callId: 'call-1', questions,
    snapshot: () => Object.assign({ state: 'open', channel: 'waterfall', closed: false }, snapshot),
    answer: answer => { calls.push(['answer', answer]); return pending._fail ? Promise.reject(pending._fail) : Promise.resolve() },
    dismiss: () => { calls.push(['dismiss']); return Promise.resolve() }
  }
  pending.calls = calls
  return pending
}

function fixture(options = {}) {
  const log = []
  const questions = options.questions || [{ id: 'q1', question: '选哪个方案？', options: [{ label: '方案 A' }, { label: '方案 B' }] }]
  const pending = makePending(questions, options.snapshot)
  if (options.fail) pending._fail = options.fail
  const statusMap = new Map([['sess-1', { running: true, pendingInteraction: pending, completionUnread: false }]])
  const listeners = new Set()
  const c = {
    h, Promise, console,
    uiSessionSvc: {
      sessionStatus: {
        getSnapshot: () => statusMap,
        subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener) }
      }
    },
    brainNativeDraft: options.draft === undefined ? null : options.draft,
    setBrainNativeDraft: value => { c.brainNativeDraft = typeof value === 'function' ? value(c.brainNativeDraft) : value; log.push('draft') },
    brainNativeBusy: false,
    setBrainNativeBusy: value => { c.brainNativeBusy = value; log.push('busy:' + value) },
    brainNativeQuestion: null,
    setNativeQuestionTick: () => log.push('tick'),
    setNotice: value => log.push('notice:' + value)
  }
  vm.createContext(c)
  vm.runInContext([
    method('nativeQuestionOf'),
    method('brainNativeDraftOf'),
    method('patchBrainNativeDraft'),
    method('pickBrainNativeOption'),
    method('brainNativeComplete'),
    method('answerBrainNativeQuestion'),
    method('brainNativeBlock')
  ].join('\n'), c)
  return { c, log, pending, statusMap, listeners }
}

// —— 读取：sessionStatus 里有待作答提问就返回，撤下/无通道时给出可用的形状 ——
let f = fixture()
let native = f.c.nativeQuestionOf('sess-1')
assert.ok(native, 'pending question is visible to the brain page')
assert.equal(native.callId, 'call-1')
assert.equal(native.state, 'open')
assert.equal(native.channel, 'waterfall')
assert.equal(native.questions.length, 1)
assert.equal(f.c.nativeQuestionOf(''), null, 'empty session id yields nothing')
assert.equal(f.c.nativeQuestionOf('sess-2'), null, 'session without a pending question yields nothing')
f.statusMap.get('sess-1').pendingInteraction = null
assert.equal(f.c.nativeQuestionOf('sess-1'), null, 'answered question disappears')
f.statusMap.get('sess-1').pendingInteraction = makePending([{ id: 'q1', question: 'x' }], { closed: true })
assert.equal(f.c.nativeQuestionOf('sess-1'), null, 'closed card is not answerable')

// —— 单选：点一下即提交，答案用「标签」而不是 id ——
f = fixture()
native = f.c.nativeQuestionOf('sess-1')
let tree = f.c.brainNativeBlock(native)
const options = findAll(tree, n => n.tag === 'button' && String(n.props.className || '').includes('dtb-brain-option'))
assert.equal(options.length, 2, 'each option renders a button')
options[1].props.onClick()
await flush()
assert.equal(f.pending.calls.length, 1, 'single-select submits immediately')
assert.equal(f.pending.calls[0][0], 'answer')
assert.equal(JSON.stringify(f.pending.calls[0][1]), JSON.stringify({ answers: [{ id: 'q1', selected: ['方案 B'] }] }), 'answer carries labels, not ids')
assert.equal(f.c.brainNativeDraft, null, 'draft is cleared after a successful answer')
assert.ok(f.log.includes('notice:已提交选择'))

// —— 多选：累积勾选，再按提交 ——
f = fixture({ questions: [{ id: 'q1', question: '选哪些？', multiSelect: true, options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] }] })
native = f.c.nativeQuestionOf('sess-1')
tree = f.c.brainNativeBlock(native)
let opts = findAll(tree, n => n.tag === 'button' && String(n.props.className || '').includes('dtb-brain-option'))
opts[0].props.onClick()
assert.equal(f.pending.calls.length, 0, 'multi-select does not submit on the first click')
assert.equal(f.c.brainNativeComplete(native, f.c.brainNativeDraft), true, 'one tick is already a complete answer')
opts[2].props.onClick()
assert.equal(JSON.stringify(f.c.brainNativeDraft.q1.selected), JSON.stringify(['A', 'C']), 'ticks accumulate')
f.c.brainNativeBlock(f.c.nativeQuestionOf('sess-1'))
const submit = find(f.c.brainNativeBlock(native), n => n.tag === 'button' && n.children.includes('提交'))
submit.props.onClick()
await flush()
assert.equal(f.pending.calls.length, 1, 'explicit submit sends the batch')
assert.equal(JSON.stringify(f.pending.calls[0][1]), JSON.stringify({ answers: [{ id: 'q1', selected: ['A', 'C'] }] }))

// —— 取消勾选 ——
f = fixture({ questions: [{ id: 'q1', question: '选哪些？', multiSelect: true, options: [{ label: 'A' }, { label: 'B' }] }] })
native = f.c.nativeQuestionOf('sess-1')
opts = findAll(f.c.brainNativeBlock(native), n => n.tag === 'button' && String(n.props.className || '').includes('dtb-brain-option'))
opts[0].props.onClick(); opts[0].props.onClick()
assert.equal(f.c.brainNativeDraft.q1.selected.length, 0, 'clicking a ticked option unticks it')

// —— 自由输入：单选顶替勾选，多选与勾选并存 ——
f = fixture({ draft: { q1: { selected: ['方案 A'], custom: '  还是自己写一个  ' } } })
native = f.c.nativeQuestionOf('sess-1')
f.c.answerBrainNativeQuestion(native, f.c.brainNativeDraft)
await flush()
assert.equal(JSON.stringify(f.pending.calls[0][1]), JSON.stringify({ answers: [{ id: 'q1', selected: [], custom: '还是自己写一个' }] }), 'single-select custom replaces the tick and is trimmed')
f = fixture({ draft: { q1: { selected: ['A'], custom: '再补一句' } }, questions: [{ id: 'q1', question: 'x', multiSelect: true, options: [{ label: 'A' }] }] })
native = f.c.nativeQuestionOf('sess-1')
f.c.answerBrainNativeQuestion(native, f.c.brainNativeDraft)
await flush()
assert.equal(JSON.stringify(f.pending.calls[0][1]), JSON.stringify({ answers: [{ id: 'q1', selected: ['A'], custom: '再补一句' }] }), 'multi-select keeps both')

// —— 多题：一批必须覆盖每一题，缺一题就提示且不发请求 ——
const twoQuestions = [
  { id: 'q1', question: '第一题？', options: [{ label: 'A' }] },
  { id: 'q2', question: '第二题？', options: [{ label: 'B' }] }
]
f = fixture({ questions: twoQuestions, draft: { q1: { selected: ['A'], custom: '' } } })
native = f.c.nativeQuestionOf('sess-1')
assert.equal(f.c.brainNativeComplete(native, f.c.brainNativeDraft), false, 'a half-filled batch is incomplete')
f.c.answerBrainNativeQuestion(native, f.c.brainNativeDraft)
await flush()
assert.equal(f.pending.calls.length, 0, 'incomplete batch sends nothing')
assert.ok(f.log.some(entry => entry.startsWith('notice:还有题目没答')), 'the missing question is named')
f.c.brainNativeDraft = { q1: { selected: ['A'], custom: '' }, q2: { selected: ['B'], custom: '' } }
f.c.answerBrainNativeQuestion(native, f.c.brainNativeDraft)
await flush()
assert.equal(JSON.stringify(f.pending.calls[0][1].answers.map(a => a.id)), JSON.stringify(['q1', 'q2']), 'every question is named exactly once')

// —— 跳过：每题的 selected 都是空数组 ——
f = fixture({ questions: twoQuestions })
native = f.c.nativeQuestionOf('sess-1')
f.c.answerBrainNativeQuestion(native, {}, true)
await flush()
assert.equal(JSON.stringify(f.pending.calls[0][1]), JSON.stringify({ answers: [{ id: 'q1', selected: [] }, { id: 'q2', selected: [] }] }), 'skip answers every question with an empty selection')

// —— 已继续（rpc）：提交后把卡片撤下 ——
f = fixture({ snapshot: { state: 'continued', channel: 'rpc' } })
native = f.c.nativeQuestionOf('sess-1')
assert.equal(native.state, 'continued')
f.c.answerBrainNativeQuestion(native, { q1: { selected: ['方案 A'], custom: '' } })
await flush()
assert.equal(f.pending.calls.length, 2, 'rpc answers then dismisses')
assert.equal(f.pending.calls[1][0], 'dismiss')

// —— 通道没接上：给中文提示，不静默失败 ——
f = fixture({ fail: new Error('no channel accepts an answer yet') })
native = f.c.nativeQuestionOf('sess-1')
f.c.answerBrainNativeQuestion(native, { q1: { selected: ['方案 A'], custom: '' } })
await flush()
assert.ok(f.log.some(entry => entry === 'notice:提交失败：这个提问还挂在项目页，请回项目页作答'), 'unattached channel points back to the project page')
assert.equal(f.c.brainNativeBusy, false, 'busy flag always clears')

// —— 渲染：提示语跟随状态，plan-review 用确认计划的措辞 ——
f = fixture({ snapshot: { state: 'continued', channel: 'rpc' } })
tree = f.c.brainNativeBlock(f.c.nativeQuestionOf('sess-1'))
assert.ok(JSON.stringify(tree).includes('工具已继续，仍可作答'), 'continued state is explained')
f = fixture({ questions: [{ id: 'q1', question: '批准这个计划？', options: [{ label: '批准' }] }] })
native = f.c.nativeQuestionOf('sess-1')
native.kind = 'plan-review'
tree = f.c.brainNativeBlock(native)
assert.ok(JSON.stringify(tree).includes('等待你确认计划'), 'plan review gets its own heading')
assert.ok(find(tree, n => n.tag === 'input' && String(n.props.placeholder).includes('或直接输入回答')), 'optionless questions still offer free text')

// —— 接线：组件订阅注册表，右栏在选中会话时挂上这个块 ——
assert.ok(source.includes('var brainNativeQuestion = view === \'brain\' && brainPickSession ? nativeQuestionOf(brainPickSession) : null'),
  'the dock derives the pending question from the selected session')
assert.ok(source.includes('status.subscribe(sync)'), 'the registry subscription keeps the dock live')
assert.ok(source.includes('brainNativeQuestion ? brainNativeBlock(brainNativeQuestion) : null'),
  'the session detail dock renders the native question block')
assert.ok(source.includes('|| !!nativeQuestionOf(sat.id)'), 'the satellite dot also fires for native questions')

console.log('PASS: 大脑页可读并作答原生提问（单选即交、多选累积、自由输入顶替、跳过、整批覆盖、rpc 后撤卡、通道异常中文提示）')
