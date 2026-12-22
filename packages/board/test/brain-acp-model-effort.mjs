/* 新建任务 NTR/ACP 模式下也能选模型与思考强度（0.96.0）。
 *
 * NTR 的模型/强度不属于 DSH 原生目录，走 dsh-ntr 自己的 /acp RPC：
 *   agent/catalog            → 候选模型（base + agentId@choice variants）与强度档位
 *   session/chat-model-set   → 设模型
 *   session/chat-effort-set  → 设强度
 * 本文件锁住：
 *   ① 弹窗 ACP 分支渲染「NTR 模型 / NTR 思考强度」两个下拉，候选来自 catalog；
 *   ② 字段 acpModel/acpEffort 走 hub 白名单、normalize、create body 三处；
 *   ③ applyAcpChoice 在 bind 之后按 chat-model-set → chat-effort-set 顺序调用，
 *      强度带 agentId，不碰 DSH 原生 selectModel。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 弹窗渲染 —— */
const modal = source.slice(source.indexOf('function renderBrainNewTask('))
assert.match(modal, /acpModelChoices\(agentId\)/, 'ACP 模型下拉从 agent/catalog 取候选')
assert.match(modal, /acpEffortChoices\(agentId, task\.acpModel\)/, 'ACP 强度下拉按所选模型取档位')
assert.match(modal, /'aria-label': 'NTR 模型'/, '有 NTR 模型下拉')
assert.match(modal, /'aria-label': 'NTR 思考强度'/, '有 NTR 思考强度下拉')
assert.match(modal, /patch\('acpModel'/, '模型选择写回 acpModel')
assert.match(modal, /patch\('acpEffort'/, '强度选择写回 acpEffort')
assert.match(modal, /loadAcpCatalog\(task\.agent \|\| defaultAcpAgentId\)/, 'ACP 模式按 Agent 拉 catalog')

/* —— ② 字段流转三处 —— */
assert.match(source, /'acpModel', 'acpEffort'/, '进 hub meta 白名单（可 patch）')
assert.match(source, /acpModel: typeof card\.acpModel === 'string'/, 'hub→card normalize 带上 acpModel')
assert.match(source, /acpEffort: typeof card\.acpEffort === 'string'/, 'hub→card normalize 带上 acpEffort')
assert.match(source, /if \(card\.acpModel\) body\.acpModel = card\.acpModel/, 'create body 带上 acpModel')
assert.match(source, /if \(card\.acpEffort\) body\.acpEffort = card\.acpEffort/, 'create body 带上 acpEffort')

/* —— ③ helper + applyAcpChoice 用 vm 真跑 —— */
function method(name) {
  const start = source.indexOf('      function ' + name + '(')
  assert.ok(start >= 0, 'missing ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}
const ctx = {
  String, Number, Object, Array, Promise, console,
  acpCatalogs: {
    agentA: {
      base: { id: 'agentA', name: 'Agent A 默认' },
      variants: [
        { id: 'agentA@v1', name: 'Model V1' },
        { id: 'agentA@v2', name: 'Model V2' }
      ],
      reasoningByModel: {
        v2: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] }
      },
      reasoning: { efforts: [{ id: 'medium', name: 'Medium' }] }
    }
  },
  connectionSvc: null,
  isAcpCard: (card) => card && card.mode === 'acp',
  setNotice() {},
  notices: []
}
ctx.setNotice = (v) => ctx.notices.push(v)
vm.createContext(ctx)
vm.runInContext(
  method('acpModelChoices') + '\n' + method('acpEffortChoices') + '\n' +
  method('acpModelLabel') + '\n' + method('applyAcpChoice') + '\n' +
  'this.__m = acpModelChoices; this.__e = acpEffortChoices; this.__l = acpModelLabel; this.__apply = applyAcpChoice',
  ctx
)

const ids = (rows) => JSON.parse(JSON.stringify(rows.map((r) => r.id)))
const models = ctx.__m('agentA')
assert.deepEqual(ids(models), ['agentA', 'agentA@v1', 'agentA@v2'], '候选 = base + variants')
assert.equal(ctx.__l('agentA', 'agentA@v2'), 'Model V2', '模型有可读名字')
assert.deepEqual(ids(ctx.__e('agentA', 'agentA@v2')), ['low', 'high'], '强度按所选模型的 reasoningByModel 取')
assert.deepEqual(ids(ctx.__e('agentA', 'agentA@v1')), ['medium'], '未单独记录的模型回退到 agent 级 reasoning')
assert.deepEqual(ids(ctx.__e('agentA', '')), ['medium'], '没选具体模型时用 agent 级强度')
assert.deepEqual(ids(ctx.__e('agentUnknown', 'x')), [], '没 catalog 时不给假候选')

/* applyAcpChoice：顺序、payload、不碰原生 selectModel */
const calls = []
ctx.calls = calls
vm.runInContext(`
  connectionSvc = { rpc: { call: function (channel, method, payload) {
    calls.push({ channel, method, payload });
    return Promise.resolve({ ok: true });
  } } };
`, ctx)
ctx.selectModelCalls = 0
await ctx.__apply('sess-1', { mode: 'acp', acpAgent: 'agentA', acpModel: 'agentA@v2', acpEffort: 'high' })
await new Promise((r) => setTimeout(r, 10))
assert.equal(calls.length, 2, '模型 + 强度两条 RPC')
assert.equal(calls[0].channel, '/acp')
assert.equal(calls[0].method, 'session/chat-model-set')
assert.deepEqual(JSON.parse(JSON.stringify(calls[0].payload)), { dshSessionId: 'sess-1', modelId: 'agentA@v2' })
assert.equal(calls[1].method, 'session/chat-effort-set')
assert.deepEqual(JSON.parse(JSON.stringify(calls[1].payload)), { dshSessionId: 'sess-1', effort: 'high', agentId: 'agentA' }, '强度带 agentId 供未绑定会话兜底')
assert.equal(ctx.notices.length, 0, '成功时不报错')
const applyFn = source.slice(source.indexOf('function applyAcpChoice('), source.indexOf('function prepareLaunch('))
assert.ok(!applyFn.includes('selectModel'), 'applyAcpChoice 不调用 DSH 原生 selectModel')

/* 只设了强度、没选模型：也要能设（不传 modelId）。 */
calls.length = 0
await ctx.__apply('sess-2', { mode: 'acp', acpAgent: 'agentA', acpModel: '', acpEffort: 'low' })
await new Promise((r) => setTimeout(r, 10))
assert.equal(calls.length, 1)
assert.equal(calls[0].method, 'session/chat-effort-set')

/* 非 ACP 卡：什么都不做。 */
calls.length = 0
await ctx.__apply('sess-3', { mode: '', acpModel: 'x', acpEffort: 'y' })
assert.equal(calls.length, 0, '非 ACP 卡不设 NTR 模型/强度')

console.log('PASS: NTR 模式可选模型/强度，候选来自 agent/catalog，启动走 chat-model-set/chat-effort-set')
