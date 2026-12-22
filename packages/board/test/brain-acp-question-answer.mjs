/* ACP 的「提问」确认要能在工作台作答，不只是权限审批。
 *
 * 2026-12-12 用户问「acp 的提问确认呢」。
 *
 * ACP 的待确认其实有三种形态，之前只做了第一种：
 *   ① 审批：optionId 本身就是答案 → 点一个就提交；
 *   ② 提问（CodeBuddy 式）：真正的选项在 questions 里，options 只是
 *      允许/拒绝 → 答案不在 options 中，必须走 permission/respond 的
 *      answers 字段，且 **每个问题都要答**（ntr normalizeCodebuddyAnswers
 *      里 chosen.size !== questions.length 直接拒）；
 *   ③ 表单（elicitation）：走 elicitation/respond，action=accept/decline，
 *      content 是「字段名 → 值」，必填字段不能空。
 *
 * 这个测试把三种都锁住。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 静态 —— */
assert.match(source, /function acpQuestionBlock/, '要有提问块')
assert.match(source, /function acpFormBlock/, '要有表单块')
assert.match(source, /function answerAcpQuestion/, '提问作答函数')
assert.match(source, /function answerAcpForm/, '表单作答函数')

/* 提问走 answers，不是 optionId。 */
assert.match(source, /rpc\.call\('\/acp',\s*'permission\/respond',\s*\{ requestId: row\.requestId, answers: answers \}\)/,
  '提问要发 answers 字段')
/* 表单走 elicitation/respond。 */
assert.match(source, /rpc\.call\('\/acp',\s*'elicitation\/respond'/, '表单要发 elicitation/respond')
assert.match(source, /action: action/, '要带 action')
assert.match(source, /action === 'accept' \? \{ content: content \}/, '只有 accept 才带 content')

/* 每题都要答：少一题就不许提交。 */
assert.match(source, /questions\.every\(function \(question, index\)/, '要检查每题都有答案')
assert.match(source, /第 ' \+ \(i \+ 1\) \+ ' 题还没选/, '缺题要指出是第几题')

/* 表单的 fields 必须从 permission/list 拉回来。 */
assert.match(source, /fields: Array\.isArray\(item\.fields\) \? item\.fields : \[\]/, '要拉回表单字段')
assert.match(source, /「' \+ \(field\.title \|\| name\) \+ '」还没填/, '必填未填要指名')

/* 三种形态互斥渲染，不能叠加。 */
assert.match(source, /!fields\.length && !questions\.length/, '审批只在既无表单又无提问时渲染')

/* —— ② 动态：提问作答 payload —— */
const pick = (name) => {
  const at = source.indexOf('function ' + name)
  assert.ok(at > 0, name + ' 要在')
  const end = source.indexOf('\n      }\n', at)
  return source.slice(at, end + '\n      }\n'.length)
}

const store = { busy: '', notice: '', drafts: {}, forms: {} }
const calls = []
const sandbox = {
  console, Number, String, Object, Array, Math, JSON, Date, Promise, RegExp,
  connectionSvc: {
    rpc: { call: (channel, endpoint, body) => { calls.push([channel, endpoint, body]); return Promise.resolve({ ok: true, value: {} }) } }
  },
  setNotice: (t) => { store.notice = t },
  fetchAcpPending: () => { calls.push(['refetch']) },
  setAcpAnswerBusy: (v) => { store.busy = v },
  setAcpQuestionDraft: (fn) => { store.drafts = fn(store.drafts) },
  setAcpFormDraft: (fn) => { store.forms = fn(store.forms) }
}
Object.defineProperty(sandbox, 'acpAnswerBusy', { get: () => store.busy, configurable: true })
Object.defineProperty(sandbox, 'acpQuestionDraft', { get: () => store.drafts, configurable: true })
Object.defineProperty(sandbox, 'acpFormDraft', { get: () => store.forms, configurable: true })
vm.createContext(sandbox)
vm.runInContext([pick('answerAcpQuestion'), pick('answerAcpForm')].join('\n') +
  '\nthis.__q = answerAcpQuestion; this.__f = answerAcpForm', sandbox)

/* 两条问题，只答一条 → 拒绝提交，且不发请求。 */
const ask = {
  requestId: 'r-q', toolName: 'AskUser',
  questions: [
    { question: '用哪个数据库？', options: [{ label: 'Postgres' }, { label: 'SQLite' }] },
    { question: '要迁移数据吗？', multiSelect: false, options: [{ label: '要' }, { label: '不要' }] }
  ]
}
store.drafts = { 'r-q': { 0: ['Postgres'] } }
calls.length = 0
sandbox.__q(ask)
assert.equal(calls.length, 0, '只答一题不能发请求')
assert.match(store.notice, /第 2 题还没选/, '要指出缺第 2 题')

/* 两题都答 → answers 键为 q_0/q_1，单选给字符串。 */
store.drafts = { 'r-q': { 0: ['Postgres'], 1: ['要'] } }
calls.length = 0
sandbox.__q(ask)
await new Promise((r) => setTimeout(r, 10))
const sent = calls.find((c) => c[1] === 'permission/respond')
assert.ok(sent, '两题答完要发请求')
assert.deepEqual(JSON.parse(JSON.stringify(sent[2])), {
  requestId: 'r-q', answers: { q_0: 'Postgres', q_1: '要' }
}, 'answers 结构与 ntr 期望一致（单选给字符串）')

/* 多选 → 给数组。 */
store.drafts = { 'r-q': { 0: ['Postgres', 'SQLite'], 1: ['要'] } }
calls.length = 0
sandbox.__q({ ...ask, questions: [{ ...ask.questions[0], multiSelect: true }, ask.questions[1]] })
await new Promise((r) => setTimeout(r, 10))
const multi = calls.find((c) => c[1] === 'permission/respond')
assert.deepEqual(JSON.parse(JSON.stringify(multi[2].answers.q_0)), ['Postgres', 'SQLite'], '多选给数组')

/* —— ③ 表单作答 —— */
const form = {
  requestId: 'r-f', toolName: '表单',
  fields: [
    { name: 'env', kind: 'single-select', title: '环境', required: true, options: [{ value: 'dev', label: '开发' }] },
    { name: 'note', kind: 'string', title: '备注', required: false }
  ]
}
store.forms = { 'r-f': { note: '随便' } }
calls.length = 0
sandbox.__f(form, 'accept')
assert.equal(calls.length, 0, '必填项没填不能提交')
assert.match(store.notice, /「环境」还没填/, '要指出哪个必填项没填')

store.forms = { 'r-f': { env: 'dev', note: '随便' } }
calls.length = 0
sandbox.__f(form, 'accept')
await new Promise((r) => setTimeout(r, 10))
const formSent = calls.find((c) => c[1] === 'elicitation/respond')
assert.ok(formSent, '填完要发 elicitation/respond')
assert.deepEqual(JSON.parse(JSON.stringify(formSent[2])), {
  requestId: 'r-f', action: 'accept', content: { env: 'dev', note: '随便' }
}, 'content 是「字段名 → 值」')

/* 拒绝：不带 content。 */
calls.length = 0
sandbox.__f(form, 'decline')
await new Promise((r) => setTimeout(r, 10))
const declineSent = calls.find((c) => c[1] === 'elicitation/respond')
assert.deepEqual(JSON.parse(JSON.stringify(declineSent[2])), { requestId: 'r-f', action: 'decline' }, '拒绝不带 content')

console.log('PASS: ACP 提问（answers）与表单（elicitation/respond）都能在工作台作答，每题必答、必填必填')