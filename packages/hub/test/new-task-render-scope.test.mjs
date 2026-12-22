import assert from 'node:assert/strict'
import test from 'node:test'

/* 回归：新建任务弹窗里读模型/强度必须只依赖 task.model。
 *
 * 2026-12-02 实际故障：渲染函数里写了
 *   var selProvider = provider
 *   var selModel = modelId
 * 但 provider / modelId 只是 submitBrainNewTask 里的局部变量，
 * 渲染时根本不存在 → ReferenceError → 整个「工作台渲染失败」，新建任务打不开。
 *
 * 这里用一个最小复现锁住「渲染只能从 task.model 解析」这条约束。 */

function splitModelValue(value) {
  const raw = String(value || '')
  const cut = raw.indexOf('|')
  if (cut <= 0 || cut >= raw.length - 1) return null
  return { provider: raw.slice(0, cut), model: raw.slice(cut + 1) }
}

/* 模拟渲染期取选中模型：只读 task.model。 */
function selectionFromTask(task) {
  const picked = splitModelValue(task && task.model)
  return { provider: picked ? picked.provider : '', model: picked ? picked.model : '' }
}

test('空任务不炸，返回空选择', (t) => {
  assert.deepEqual(selectionFromTask(null), { provider: '', model: '' })
  assert.deepEqual(selectionFromTask({}), { provider: '', model: '' })
  assert.deepEqual(selectionFromTask({ model: '' }), { provider: '', model: '' })
})

test('从 task.model 正确拆出 provider 与 model', (t) => {
  const sel = selectionFromTask({ model: 'qwen-token-plan-cn|deepseek-v4.1-flash' })
  assert.equal(sel.provider, 'qwen-token-plan-cn')
  assert.equal(sel.model, 'deepseek-v4.1-flash')
})

test('model 字段残缺时不抛错（宁可当没选）', (t) => {
  assert.deepEqual(selectionFromTask({ model: 'no-pipe' }), { provider: '', model: '' })
  assert.deepEqual(selectionFromTask({ model: '|onlymodel' }), { provider: '', model: '' })
  assert.deepEqual(selectionFromTask({ model: 'onlyprovider|' }), { provider: '', model: '' })
})

test('渲染期绝不依赖 submit 函数的局部变量（此处用全局查找防止回归）', async (t) => {
  const fs = await import('node:fs')
  const file = new URL('../../board/client.js', import.meta.url)
  const src = fs.readFileSync(file, 'utf8')
  const lines = src.split('\n')
  const start = lines.findIndex((l) => /function\s+renderBrainNewTask\s*\(/.test(l))
  assert.ok(start > 0, '找得到 renderBrainNewTask')
  /* 找到下一个同缩进 function 作为结束 */
  const indent = lines[start].match(/^\s*/)[0].length
  let end = lines.length - 1
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\s*$/.test(lines[i])) continue
    const ind = lines[i].match(/^\s*/)[0].length
    if (ind <= indent && /function\s+\w+\s*\(/.test(lines[i])) { end = i - 1; break }
  }
  const body = lines.slice(start, end + 1)
  /* 只查裸变量引用：`= provider` 这种右侧直接是标识符的赋值。
   * `picked.provider` / 注释里的字样不算。 */
  const bad = []
  for (let i = 0; i < body.length; i += 1) {
    const raw = body[i]
    if (/^\s*\*/.test(raw) || /^\s*\/\//.test(raw)) continue
    if (/=\s*provider\b(?!\s*[.:])/.test(raw) && !/var\s+provider\b/.test(raw)) bad.push(raw.trim())
    if (/=\s*modelId\b(?!\s*[.:])/.test(raw) && !/var\s+modelId\b/.test(raw)) bad.push(raw.trim())
  }
  assert.deepEqual(bad, [], '渲染函数里不能直接引用 provider / modelId')
})