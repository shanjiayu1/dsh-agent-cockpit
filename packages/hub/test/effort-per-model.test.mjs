import assert from 'node:assert/strict'
import test from 'node:test'

/* 推理强度不是固定四档：每个模型支持哪几档由适配器元数据决定。
 * 实测同一路由（qwen-token-plan-cn）内差别很大：
 *   deepseek-v4.1-flash → low / high / max（没有 off）
 *   qwen3.8-flash       → low / medium / xhigh（没有 high、没有 max）
 *   deepseek-v3.2       → 未声明 thinkingLevelMap，继承 pi-ai 默认
 * 2026-12-02 用户质疑「所有模型默认都是 high」，查下来既不全是 high，
 * 也不是所有模型都支持 high。所以界面必须按模型列档位，不能写死。 */

/* 与 client.js 的 effortChoicesFor 同口径的纯函数，便于用测试锁住行为。 */
const FALLBACK = [
  { id: 'off', label: 'Off' },
  { id: 'low', label: 'Low' },
  { id: 'high', label: 'High' },
  { id: 'max', label: 'Max' }
]

function choicesFor(modelGroups, providerId, modelId) {
  const pv = String(providerId || '')
  const mv = String(modelId || '')
  if (!pv || !mv) return FALLBACK
  for (const g of modelGroups) {
    if (!g || g.id !== pv || !Array.isArray(g.models)) continue
    for (const m of g.models) {
      if (!m || m.id !== mv) continue
      const r = m.reasoning
      if (!r || !Array.isArray(r.efforts) || !r.efforts.length) return []
      return r.efforts.map((e) => ({ id: String(e.id || ''), label: String(e.name || e.id || '') }))
    }
  }
  return FALLBACK
}

function defaultEffortFor(modelGroups, providerId, modelId) {
  for (const g of modelGroups) {
    if (!g || g.id !== String(providerId || '') || !Array.isArray(g.models)) continue
    for (const m of g.models) {
      if (!m || m.id !== String(modelId || '')) continue
      const r = m.reasoning
      return String((r && r.defaultEffort) || '')
    }
  }
  return ''
}

const GROUPS = [
  {
    id: 'qwen-token-plan-cn',
    name: 'Qwen',
    models: [
      {
        id: 'deepseek-v4.1-flash',
        reasoning: {
          efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }]
        }
      },
      {
        id: 'qwen3.8-flash',
        reasoning: {
          efforts: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'xhigh', name: 'Xhigh' }]
        }
      },
      { id: 'deepseek-v3.2', reasoning: { efforts: [{ id: 'off', name: 'Off' }] } },
      { id: 'no-reasoning' }
    ]
  }
]

test('deepseek-v4.1-flash 只列它真支持的三档，不含 off', (t) => {
  const list = choicesFor(GROUPS, 'qwen-token-plan-cn', 'deepseek-v4.1-flash')
  assert.deepEqual(list.map((x) => x.id), ['low', 'high', 'max'])
  assert.ok(!list.some((x) => x.id === 'off'), '不能给出模型不支持的 off')
})

test('qwen3.8-flash 不含 high 和 max', (t) => {
  const list = choicesFor(GROUPS, 'qwen-token-plan-cn', 'qwen3.8-flash')
  assert.deepEqual(list.map((x) => x.id), ['low', 'medium', 'xhigh'])
  assert.ok(!list.some((x) => x.id === 'high'), '这个模型不认 high，给了会 UNSUPPORTED_REASONING_EFFORT')
  assert.ok(!list.some((x) => x.id === 'max'), '也不认 max')
})

test('不支持推理的模型返回空列表（界面不显示下拉）', (t) => {
  assert.deepEqual(choicesFor(GROUPS, 'qwen-token-plan-cn', 'no-reasoning'), [])
})

test('没选模型时回落到常见四档，不至于没有可选项', (t) => {
  assert.deepEqual(choicesFor(GROUPS, '', '').map((x) => x.id), ['off', 'low', 'high', 'max'])
})

test('模型没声明默认档位时返回空串，界面显示「模型默认」', (t) => {
  assert.equal(defaultEffortFor(GROUPS, 'qwen-token-plan-cn', 'deepseek-v4.1-flash'), '')
})

test('声明了默认档位就如实返回', (t) => {
  const withDefault = [{
    id: 'p',
    models: [{ id: 'm', reasoning: { efforts: [{ id: 'high', name: 'High' }], defaultEffort: 'high' } }]
  }]
  assert.equal(defaultEffortFor(withDefault, 'p', 'm'), 'high')
})

test('未知模型走回落，不会崩', (t) => {
  assert.deepEqual(choicesFor(GROUPS, 'not-there', 'x').map((x) => x.id), ['off', 'low', 'high', 'max'])
  assert.equal(defaultEffortFor(GROUPS, 'not-there', 'x'), '')
})