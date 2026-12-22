/* ACP（NTR）的待确认要能在**会话详情栏**里直接作答，和标准模式一样。
 *
 * 2026-12-12 用户反馈：待处理页签能看到 ACP 待确认了，但点进去后
 * 会话详情栏里没有确认按钮，还是只能回 DSH 设置 → NTR 页面作答。
 *
 * 原因：详情栏只渲染 brainNativePermission / brainNativeQuestion，两者都来自
 * 宿主的 uiSessionSvc.sessionStatus；ACP 那批不在那里，所以是空的。
 *
 * 修法：把 acpPending 里属于当前会话（dshSessionId 相同）的条目，用同一套
 * 样式渲染在详情栏同一位置，作答走 ntr 的 permission/respond。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 静态：接入点与作用域 —— */
assert.match(source, /acpPendingBlock\(acpPendingForSession\(pickSession\.id\)\)/,
  '详情栏要渲染当前会话的 ACP 待确认')

const blockAt = source.indexOf('function acpPendingBlock')
const helperAt = source.indexOf('function acpPendingForSession')
const answerAt = source.indexOf('function answerAcpPending')
assert.ok(blockAt > 0 && helperAt > 0 && answerAt > 0, '三个函数都要在')

/* 必须都在组件作用域（缩进 6），否则详情栏那个作用域调不到。 */
for (const [name, at] of [['acpPendingBlock', blockAt], ['acpPendingForSession', helperAt], ['answerAcpPending', answerAt]]) {
  const line = source.slice(0, at).split('\n').length
  const indent = source.split('\n')[line - 1].match(/^\s*/)[0].length
  assert.equal(indent, 6, name + ' 必须在组件作用域（缩进 6），实际 ' + indent)
}

/* 作答走 ntr 自己的端点，不是宿主的。 */
assert.match(source, /rpc\.call\('\/acp',\s*'permission\/respond'/, '作答要调 ntr 的 permission/respond')
assert.match(source, /requestId: row\.requestId/, '要带 requestId')

/* 提交后必须重拉，不能乐观删除：ntr 可能因超时/关会话先撤了它。 */
assert.match(source, /setAcpAnswerBusy\(''\)\s*\n\s*fetchAcpPending\(\)/, '提交后要重拉列表')

/* 选项不能写死「允许/拒绝」：agent 声明的选项各不相同。 */
assert.doesNotMatch(source, /acpPendingBlock[\s\S]{0,2000}'允许一次'/, 'ACP 块不能写死「允许一次」')
assert.match(source, /options\.map\(function \(option, index\)/, '要照 agent 给的选项逐个渲染')

/* 没绑对话的要能就地作答（它不属于任何会话，没有详情栏可去）。 */
assert.match(source, /className: 'dtb-brain-acp-inline'/, '页签行尾要有内联作答区')
assert.match(source, /用右侧按钮直接作答/, '无对话的要指向行尾按钮')
assert.match(source, /'acp-inline-' \+ row\.requestId/, '内联按钮要有稳定 key')

/* —— ② 动态：真渲染 + 真点击 —— */
const helperSrc = source.slice(helperAt, source.indexOf('\n      }\n', helperAt) + '\n      }\n'.length)
const answerSrc = source.slice(answerAt, source.indexOf('\n      }\n', answerAt) + '\n      }\n'.length)
const blockSrc = source.slice(blockAt, source.indexOf('\n      }\n', source.indexOf("return h('div', { className: 'dtb-brain-side-block dtb-brain-question dtb-brain-permission'", blockAt)) + '\n      }\n'.length)

const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity) })
const calls = []
const store = { busy: '', notice: '' }

const sandbox = {
  h, console, Number, String, Object, Array, Math, JSON, Date, Promise,
  acpPending: [
    {
      requestId: 'req-bound', sessionId: 'acp-1', dshSessionId: 'dsh-A',
      agentId: 'codex', toolName: 'Shell', reason: 'run tests',
      options: [{ optionId: 'allow', name: '允许执行', kind: 'allow_once' },
                { optionId: 'deny', name: '拒绝', kind: 'reject_once' }]
    },
    {
      requestId: 'req-other', sessionId: 'acp-2', dshSessionId: 'dsh-B',
      toolName: 'Write', options: [{ optionId: 'ok', name: '好' }]
    },
    {
      requestId: 'req-orphan', sessionId: 'acp-3', toolName: 'Read', options: []
    }
  ],
  connectionSvc: { rpc: { call: (channel, endpoint, body) => { calls.push([channel, endpoint, body]); return Promise.resolve({ ok: true, value: {} }) } } },
  setNotice: (text) => { store.notice = text },
  fetchAcpPending: () => { calls.push(['refetch']) },
  setAcpAnswerBusy: (v) => { store.busy = v }
}
Object.defineProperty(sandbox, 'acpAnswerBusy', { get: () => store.busy, configurable: true })
vm.createContext(sandbox)
vm.runInContext(helperSrc + '\n' + answerSrc + '\n' + blockSrc + '\nthis.__helper = acpPendingForSession; this.__block = acpPendingBlock; this.__answer = answerAcpPending', sandbox)

/* 只挑属于 dsh-A 的：orphan（没绑对话）不能混进来。 */
const mine = sandbox.__helper('dsh-A')
assert.equal(mine.length, 1, '只挑当前会话的')
assert.equal(mine[0].requestId, 'req-bound')
assert.equal(sandbox.__helper('dsh-unknown').length, 0, '别的会话不串')
assert.equal(sandbox.__helper('').length, 0, '空 sid 返回空')

/* 渲染：按钮来自 agent 的选项，不是写死的。 */
const tree = sandbox.__block(mine)
assert.ok(tree, '有货时要渲染')
const walk = (n, out = []) => { if (!n || typeof n !== 'object') return out; out.push(n); (n.children || []).forEach((c) => walk(c, out)); return out }
const buttons = walk(tree).filter((n) => n.tag === 'button')
assert.equal(buttons.length, 2, '两个选项两个按钮')
assert.deepEqual(buttons.map((b) => b.children.join('')), ['允许执行', '拒绝'], '文案照 agent 的 name')

/* 点「允许执行」→ 调 permission/respond，带 requestId + optionId。 */
buttons[0].props.onClick()
assert.equal(store.busy, 'req-bound', '点击后进入 busy')
await new Promise((r) => setTimeout(r, 10))
const resp = calls.find((c) => c[1] === 'permission/respond')
assert.ok(resp, '要发出 permission/respond')
assert.equal(resp[0], '/acp', '走 /acp 通道')
assert.deepEqual(JSON.parse(JSON.stringify(resp[2])), { requestId: 'req-bound', optionId: 'allow' }, '参数要对')
assert.ok(calls.some((c) => c[0] === 'refetch'), '提交后要重拉')
assert.equal(store.busy, '', 'busy 要复位')

/* 空列表不渲染。 */
assert.equal(sandbox.__block([]), null, '空列表渲染 null')

console.log('PASS: ACP 待确认在会话详情栏可直接作答（选项来自 agent，作答走 permission/respond）')