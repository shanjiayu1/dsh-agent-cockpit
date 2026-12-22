import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

/* 新建任务的默认模型/强度必须来自中枢输入框的设定，而不是写死空串。
 * 2026-12-05 用户实测：中枢输入框选了模型和强度，新建卡却是空的，
 * 每张卡都要重新选一遍。 */

const file = new URL('../../board/client.js', import.meta.url)

function fnBody(src, name) {
  const lines = src.split('\n')
  const start = lines.findIndex((l) => new RegExp('function\\s+' + name + '\\s*\\(').test(l))
  if (start < 0) return null
  const indent = lines[start].match(/^\s*/)[0].length
  let end = lines.length - 1
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\s*$/.test(lines[i])) continue
    const ind = lines[i].match(/^\s*/)[0].length
    if (ind <= indent && /function\s+\w+\s*\(/.test(lines[i])) { end = i - 1; break }
  }
  return lines.slice(start, end + 1)
}

test('openBrainNewTask 用 ingressModel 拼出默认模型值', (t) => {
  const src = fs.readFileSync(file, 'utf8')
  const body = fnBody(src, 'openBrainNewTask')
  assert.ok(body, '找得到 openBrainNewTask')
  const joined = body.join('\n')
  assert.ok(/ingressModel\s*&&\s*ingressModel\.provider\s*&&\s*ingressModel\.model/.test(joined),
    '应从 ingressModel 取 provider/model')
  assert.ok(/ingressModel\.provider\s*\+\s*'\|'\s*\+\s*ingressModel\.model/.test(joined),
    '应拼成 "provider|model" 供下拉识别')
  assert.ok(/model:\s*defaultModelValue/.test(joined), 'setBrainNewTask 的 model 用这个值')
  assert.ok(/effort:\s*String\(ingressEffort/.test(joined), '强度用 ingressEffort')
})

test('追问卡初始化仍保持空模型（沿用原对话）', (t) => {
  const src = fs.readFileSync(file, 'utf8')
  const lines = src.split('\n')
  const start = lines.findIndex((l) => /followUpSessionId:\s*sessionId/.test(l))
  assert.ok(start > 0, '找得到追问卡的初始化')
  const block = lines.slice(start - 6, start + 18).join('\n')
  assert.ok(/model:\s*''/.test(block), '追问卡不该带中枢默认模型')
})

test('真正被使用的新建入口是 openBrainNewTask', (t) => {
  const src = fs.readFileSync(file, 'utf8')
  const ids = [...src.matchAll(/openBrainNewTask\s*\(/g)].length
  assert.ok(ids >= 2, '至少两处调用（新建任务、定时任务）都走同一个入口，改一处就够')
})