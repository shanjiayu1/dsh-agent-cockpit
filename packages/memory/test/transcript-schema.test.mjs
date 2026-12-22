/**
 * test/transcript-schema.test.mjs — de_transcript 输出 schema 与真实返回结构的一致性。
 *
 * 背景（2026-11-25 实测踩坑）：output schema 是 additionalProperties:false，
 * 返回里多一个未声明的字段，**整次工具调用**会被判为非法输出（模型侧直接报错，
 * 拿不到任何结果）。当时 search 返回的 turns 带 `turn`（索引行自带），schema
 * 里没声明，于是搜索整体失败。这个文件用来钉住「声明的字段 ⊇ 实际会出现的字段」。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { transcriptToolDefinition, encodeSessionDirName } from '../lib/transcript.js'

const def = transcriptToolDefinition({ getPersistence: () => null, getIndex: () => null })

/** 收集一段 schema 允许的字段名。 */
function allowedKeys(node) {
  return new Set(Object.keys(node?.properties ?? {}))
}

test('search 命中行的 turns 允许 turn 字段（索引行会透传）', () => {
  const schema = def.output.schema
  const hitsItem = schema.properties.hits.items
  const turnItem = hitsItem.properties.turns.items
  assert.equal(turnItem.additionalProperties, false)
  const keys = allowedKeys(turnItem)
  for (const key of ['time', 'role', 'text', 'turn']) {
    assert.ok(keys.has(key), `hits[].turns[] 缺少字段声明: ${key}`)
  }
})

test('read 返回的 turns 允许 flat 与 node 两种形态的字段', () => {
  const turnItem = def.output.schema.properties.turns.items
  assert.equal(turnItem.additionalProperties, false)
  const keys = allowedKeys(turnItem)
  // flat：time/role/text/turn/tools；node：外加 reply/replies
  for (const key of ['time', 'role', 'text', 'turn', 'tools', 'reply', 'replies']) {
    assert.ok(keys.has(key), `turns[] 缺少字段声明: ${key}`)
  }
  assert.deepEqual(turnItem.required, ['time', 'role', 'text'])
})

test('真实会出现的字段全部被 schema 覆盖（防再次漏声明）', () => {
  const schema = def.output.schema
  const emitted = {
    // searchTranscripts → normalizeTurns 透传索引行
    searchHitTurn: { time: 1, role: 'user', text: 'x', turn: 3 },
    // read flat 模式：assistant 轮带 tools
    readFlatTurn: { time: 1, role: 'assistant', text: 'x', tools: ['pwsh'] },
    // read node 模式
    readNodeTurn: { time: 1, role: 'user', text: 'x', reply: 'y', replies: 2, tools: ['pwsh'] },
  }
  const hitsTurnKeys = allowedKeys(schema.properties.hits.items.properties.turns.items)
  const readTurnKeys = allowedKeys(schema.properties.turns.items)
  for (const key of Object.keys(emitted.searchHitTurn)) {
    assert.ok(hitsTurnKeys.has(key), `search hit turn 字段未声明: ${key}`)
  }
  for (const key of Object.keys(emitted.readFlatTurn)) {
    assert.ok(readTurnKeys.has(key), `read flat turn 字段未声明: ${key}`)
  }
  for (const key of Object.keys(emitted.readNodeTurn)) {
    assert.ok(readTurnKeys.has(key), `read node turn 字段未声明: ${key}`)
  }
})

test('顶层可选字段（cached/group/reply 等）都已声明', () => {
  const keys = allowedKeys(def.output.schema)
  for (const key of [
    'ok', 'message', 'action', 'workspace', 'workspaceId', 'cwd', 'sessions',
    'count', 'sessionId', 'title', 'mode', 'group', 'turns', 'eventCount',
    'turnCount', 'messageCount', 'truncated', 'cached', 'hits', 'scanned',
  ]) {
    assert.ok(keys.has(key), `顶层字段未声明: ${key}`)
  }
  const hitsKeys = allowedKeys(def.output.schema.properties.hits.items)
  assert.ok(hitsKeys.has('workspace'), 'hits[] 缺少跨区检索 workspace 字段声明')
})

test('encodeSessionDirName 与宿主 escapeCwd 规则一致（连续分隔符/下划线/点/UTF-16）', () => {
  assert.equal(encodeSessionDirName(''), '')
  assert.equal(encodeSessionDirName('C:\\Users\\a_b.c\\foo--bar'), '--C-Users-a_b.c-foo--bar--')
  assert.equal(encodeSessionDirName('C:\\\\a///b'), '--C-a-b--')
  assert.equal(encodeSessionDirName('C:\\a~b'), '--C-a~007Eb--')
})