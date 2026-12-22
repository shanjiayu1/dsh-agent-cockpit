import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { SuggestionQueue } from '../lib/store.js'
import { enqueueSuggestion, rejectSuggestions } from '../lib/review.js'
import { memorySuggestionAgent } from '../lib/workspace-binding.js'

/**
 * 「中枢提炼 → 记忆插件队列」这条桥的契约测试。
 *
 * 中枢只负责产出 KEY 建议，写文件始终由记忆插件做；两边共用一个
 * SUGGESTIONS.jsonl。这组测试守住三件事：
 *   1. 外部入队与 AI 主动提建议落进同一条队列，字段形状一致；
 *   2. 相同内容去重（含包含关系），不同工作区互不干扰；
 *   3. workspaceId 能通过 memorySuggestionAgent 还原成批准时需要的 agent。
 *
 * 注意：memoryBinding 会读 <DSH_HOME>/dsh-super-hub/workspaces.json。带
 * workspaceId 的 agent 在这份文件缺失时会抛 MEMORY_BINDING_UNAVAILABLE
 * （设计如此：宁可失败也不写错项目），所以需要工作区的用例必须先造出
 * 这份投影文件。
 */

/** 造一个临时 DSH_HOME，含工作区投影表与建议队列。 */
function makeHome(t, nodes = []) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-suggest-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const hubDir = path.join(home, 'dsh-super-hub')
  fs.mkdirSync(hubDir, { recursive: true })
  fs.writeFileSync(path.join(hubDir, 'workspaces.json'), JSON.stringify({ version: 1, nodes }))
  return {
    home,
    queue: new SuggestionQueue(path.join(home, 'SUGGESTIONS.jsonl')),
  }
}

/** 造一个合法的工作区节点（memoryDirName 必须是 12 位 hex、path 必须绝对）。 */
function node(workspaceId, dir, title) {
  return { workspaceId, title, path: path.isAbsolute(dir) ? dir : path.resolve(dir), memoryDirName: 'a1b2c3d4e5f6' }
}

test('外部入队与 AI 主动建议共用一条队列，字段形状一致', (t) => {
  const { home, queue } = makeHome(t, [node('w1', 'C:/proj', '项目一')])
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev })

  // AI 主动提：target=key 走 enqueueSuggestion（无工作区绑定，只带 cwd）
  enqueueSuggestion(queue, 'key', 'AI 提的规则', 'AI 觉得该记', { id: 's1', session: { header: { cwd: 'C:/proj' } } })
  // 外部（中枢提炼）提：同样走 enqueueSuggestion，但绑定工作区
  enqueueSuggestion(queue, 'key', '提炼出的规则', '工作区提炼', memorySuggestionAgent({ cwd: 'C:/proj', workspaceId: 'w1' }, null))

  const entries = queue.read()
  assert.equal(entries.length, 2, '两条建议都在同一条队列里')
  for (const entry of entries) {
    assert.equal(entry.target, 'key')
    assert.equal(typeof entry.content, 'string')
    assert.equal(typeof entry.time, 'string')
    assert.equal(entry.hits, 1)
    assert.ok('firstSeen' in entry && 'lastSeen' in entry, '时间戳字段齐全')
  }
  const extracted = entries.find((e) => e.content === '提炼出的规则')
  assert.equal(extracted.workspaceId, 'w1', '外部条目带工作区归属')
  assert.equal(extracted.cwd, 'C:/proj', 'cwd 保留，批准时才能定位项目')
})

test('相同内容去重：外部重复入队不新增条目，只累加 hits', (t) => {
  const { home, queue } = makeHome(t, [node('w1', 'C:/proj', '项目一')])
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev })

  const agent = memorySuggestionAgent({ cwd: 'C:/proj', workspaceId: 'w1' }, null)
  const first = enqueueSuggestion(queue, 'key', '同一条规则', '第一次', agent)
  assert.equal(first.ok, true)
  assert.equal(queue.read().length, 1)

  const second = enqueueSuggestion(queue, 'key', '同一条规则', '第二次', agent)
  assert.equal(second.ok, true)
  assert.equal(queue.read().length, 1, '没有新增条目')
  assert.equal(queue.read()[0].hits, 2, 'hits 累加')
  // 去重分支带 message，新增分支不带——入队端点靠这个区分 added/deduped
  assert.equal(typeof second.message, 'string')
  assert.equal(first.message, undefined)
})

test('包含关系也算重复：长句包含短句时不重复入队', (t) => {
  const { home, queue } = makeHome(t, [node('w1', 'C:/proj', '项目一')])
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev })

  const agent = memorySuggestionAgent({ cwd: 'C:/proj', workspaceId: 'w1' }, null)
  enqueueSuggestion(queue, 'key', '先核对计数单位', '短', agent)
  enqueueSuggestion(queue, 'key', '先核对计数单位，再检查重复记录。', '长', agent)
  assert.equal(queue.read().length, 1, '包含关系命中去重')
})

test('不同工作区的同名建议互不干扰', (t) => {
  const { home, queue } = makeHome(t, [node('w1', 'C:/a', '项目一'), node('w2', 'C:/b', '项目二')])
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev })

  enqueueSuggestion(queue, 'key', '同名规则', 'w1', memorySuggestionAgent({ cwd: 'C:/a', workspaceId: 'w1' }, null))
  enqueueSuggestion(queue, 'key', '同名规则', 'w2', memorySuggestionAgent({ cwd: 'C:/b', workspaceId: 'w2' }, null))
  const entries = queue.read()
  assert.equal(entries.length, 2, 'key 轨按工作区隔离，不跨项目去重')
  assert.deepEqual(entries.map((e) => e.workspaceId).sort(), ['w1', 'w2'])
})

test('拒绝后条目从队列移除，可回到空队列', (t) => {
  const { home, queue } = makeHome(t, [node('w1', 'C:/proj', '项目一')])
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev })

  enqueueSuggestion(queue, 'key', '待拒绝', null, memorySuggestionAgent({ cwd: 'C:/proj', workspaceId: 'w1' }, null))
  assert.equal(queue.read().length, 1)
  const report = rejectSuggestions(queue, [1])
  assert.equal(report.removed, 1)
  assert.equal(report.remaining, 0)
  assert.equal(queue.read().length, 0)
})

test('工作区归属表缺失时带 workspaceId 入队会失败，不会写错项目', (t) => {
  // 不造 workspaces.json：投影缺失
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-suggest-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const queue = new SuggestionQueue(path.join(home, 'SUGGESTIONS.jsonl'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev })

  assert.throws(
    () => enqueueSuggestion(queue, 'key', '规则', null, memorySuggestionAgent({ cwd: 'C:/proj', workspaceId: 'w1' }, null)),
    /MEMORY_BINDING_UNAVAILABLE/,
    '归属表缺失时必须拒绝，而不是静默写进别的项目',
  )
})

test('memorySuggestionAgent 能还原批准时需要的 agent 形状', () => {
  const both = memorySuggestionAgent({ cwd: 'C:/proj', workspaceId: 'w1' }, null)
  assert.equal(both.memoryWorkspaceId, 'w1')
  assert.equal(both.session.header.cwd, 'C:/proj')

  const onlyWs = memorySuggestionAgent({ workspaceId: 'w2' }, null)
  assert.equal(onlyWs.memoryWorkspaceId, 'w2')

  const fallback = { id: 'sess' }
  assert.equal(memorySuggestionAgent({}, fallback), fallback)
})
