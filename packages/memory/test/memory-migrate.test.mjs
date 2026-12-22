/**
 * 会话迁移记忆搬迁的单元测试。
 *
 * 覆盖：归属识别（只搬本会话写过的条目）、数据守恒（搬移不增不减）、
 * 幂等性（重复搬迁不重复）、目标已有条目不被破坏、无法归属时不瞎搬。
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { planMemoryMigration, applyMemoryMigration, logMigration } from '../lib/memory-migrate.js'
import { memoryWritesOf, normalizeEntryText } from '../lib/session-read.js'

const DELIM = '\n§\n'

/** 造一条 memory 工具写入事件（模拟 tool/call）。 */
function memoryCall(target, content, action = 'add') {
  return {
    type: 'tool/call',
    data: { name: 'memory', arguments: JSON.stringify({ action, target, content }) },
  }
}

/** 造一次批量写入事件（entries 数组）。 */
function memoryBatch(entries) {
  return { type: 'tool/call', data: { name: 'memory', arguments: JSON.stringify({ action: 'add', entries }) } }
}

function writeEntries(file, entries) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, entries.join(DELIM) + '\n')
}

function readEntries(file) {
  return fs.readFileSync(file, 'utf8').split(DELIM).map((e) => e.trim()).filter(Boolean)
}

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memig-test-'))
  return { root, fromDir: path.join(root, 'from'), toDir: path.join(root, 'to') }
}

test('normalizeEntryText 剥离全部程序前缀', () => {
  assert.equal(normalizeEntryText('[2026-11-17 09:00] 正文内容'), '正文内容')
  assert.equal(normalizeEntryText('[2026-11-17] 正文内容'), '正文内容')
  assert.equal(normalizeEntryText('[id:1a2b3c4d] [2026-11-17 09:00] [git main] 正文'), '正文')
  assert.equal(normalizeEntryText('[2026-11-17] [branch:main,dev] [dsh-only] 正文'), '正文')
  assert.equal(normalizeEntryText('[2026-11-17] [summary:一句话] 正文'), '正文')
  assert.equal(normalizeEntryText('  无前缀   正文  '), '无前缀 正文')
  assert.equal(normalizeEntryText(''), '')
  assert.equal(normalizeEntryText(null), '')
})

test('memoryWritesOf 只认 action=add，覆盖单轨与批量', () => {
  const events = [
    memoryCall('project', '单轨写入'),
    memoryBatch([{ target: 'project', content: '批量一' }, { target: 'key', content: '批量二' }]),
    memoryCall('project', '被替换的旧文', 'replace'),
    { type: 'tool/call', data: { name: 'pwsh', arguments: '{}' } },
    { type: 'user/message', data: { content: '不是工具调用' } },
  ]
  const { targets, texts, byTarget } = memoryWritesOf(events)
  assert.equal(texts.has('单轨写入'), true)
  assert.equal(texts.has('批量一'), true)
  assert.equal(texts.has('批量二'), true)
  assert.equal(texts.has('被替换的旧文'), false, 'replace 不算新增归属')
  assert.equal(texts.size, 3)
  assert.equal(targets.has('key'), true)
  assert.equal(byTarget.get('project').size, 2)
  assert.equal(byTarget.get('key').size, 1)
})

test('memoryWritesOf 容忍坏 JSON 与非数组输入', () => {
  const bad = { type: 'tool/call', data: { name: 'memory', arguments: '{not json' } }
  assert.equal(memoryWritesOf([bad]).texts.size, 0)
  assert.equal(memoryWritesOf(null).texts.size, 0)
  assert.equal(memoryWritesOf([]).texts.size, 0)
})

test('plan 只挑出本会话写过的条目，不碰其他会话的', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), [
      '[2026-11-10 10:00] 会话 A 写的条目',
      '[2026-11-11 11:00] 会话 B 写的条目',
      '[2026-11-12 12:00] 会话 A 写的第二条',
    ])
    const events = [memoryCall('project', '会话 A 写的条目'), memoryCall('project', '会话 A 写的第二条')]
    const plan = planMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    assert.equal(plan.ok, true)
    assert.equal(plan.total, 2)
    const texts = plan.tracks[0].entries.map((e) => e.text)
    assert.deepEqual(texts.sort(), ['会话 A 写的第二条', '会话 A 写的条目'].sort())
    assert.equal(texts.includes('会话 B 写的条目'), false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('apply 搬移后数据守恒且目标原有条目保留', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), ['[2026-11-10 10:00] 要搬的', '[2026-11-11 11:00] 留下的'])
    writeEntries(path.join(toDir, 'MEMORY.md'), ['[2026-11-17 09:00] 目标原有'])
    const events = [memoryCall('project', '要搬的')]
    const result = applyMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    assert.equal(result.ok, true)
    assert.equal(result.movedCount, 1)

    const from = readEntries(path.join(fromDir, 'MEMORY.md'))
    const to = readEntries(path.join(toDir, 'MEMORY.md'))
    assert.equal(from.length, 1)
    assert.equal(to.length, 2)
    assert.equal(from[0].includes('留下的'), true)
    assert.equal(to.some((e) => e.includes('目标原有')), true)
    assert.equal(to.some((e) => e.includes('要搬的')), true)
    assert.equal(from.length + to.length, 3, '总量守恒')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('apply 幂等：第二次没有可搬内容', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), ['[2026-11-10 10:00] 只搬一次'])
    const events = [memoryCall('project', '只搬一次')]
    const first = applyMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    assert.equal(first.movedCount, 1)
    const second = applyMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    assert.equal(second.ok, false)
    assert.equal(second.reason, 'nothing-to-move')
    assert.equal(readEntries(path.join(toDir, 'MEMORY.md')).length, 1)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('目标已有同一条目时标记 duplicate 且不重复写入', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), ['[2026-11-10 10:00] 两边都有的内容'])
    writeEntries(path.join(toDir, 'MEMORY.md'), ['[2026-11-09 08:00] 两边都有的内容'])
    const events = [memoryCall('project', '两边都有的内容')]
    const plan = planMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    assert.equal(plan.tracks[0].entries[0].duplicate, true)
    assert.equal(plan.total, 0, '重复条目不计入可搬数')
    assert.equal(plan.ok, false)
    assert.equal(plan.reason, 'nothing-to-move')
    const result = applyMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    assert.equal(result.ok, false)
    assert.equal(readEntries(path.join(toDir, 'MEMORY.md')).length, 1)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('会话没写过记忆时如实报错，不瞎搬', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), ['[2026-11-10 10:00] 别的会话写的'])
    const plan = planMemoryMigration({ sessionId: 's-x', fromDir, toDir, events: [] })
    assert.equal(plan.ok, false)
    // 2026-11-19 起：不再因「事件流为空」提前返回，而是扫完发现既无来源标记
    // 也无正文命中 → nothing-to-move，并在消息里说明是缺 [src:…] 导致的。
    assert.equal(plan.reason, 'nothing-to-move')
    assert.match(plan.message, /外部执行器|来源标记/)
    assert.equal(readEntries(path.join(fromDir, 'MEMORY.md')).length, 1, '原文件不动')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('条目带 [src:…] 时，即使事件流为空也能精确搬迁（来源标记优先）', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), [
      '[2026-11-10 10:00] [src:1a2b3c4d] 本会话写的',
      '[2026-11-10 11:00] [src:99999999] 别的会话写的',
      '[2026-11-10 12:00] 历史条目无标记',
    ])
    // 事件流为空（模拟会话文件已删/跨机同步），仅靠来源标记归属
    const plan = planMemoryMigration({
      sessionId: 'session-1a2b3c4d-0000-0000-0000-000000000000',
      fromDir, toDir, events: [],
    })
    assert.equal(plan.ok, true)
    assert.equal(plan.total, 1, '只搬指纹匹配的那一条')
    const project = plan.tracks.find((t) => t.track === 'project')
    assert.equal(project.matched, 1)
    assert.equal(project.entries[0].matchedBy, 'source')
    assert.match(project.entries[0].text, /本会话写的/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('无来源标记的历史条目仍走正文反查（向后兼容）', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), ['[2026-11-10 10:00] 历史正文内容'])
    const plan = planMemoryMigration({
      sessionId: 'session-1a2b3c4d-0000-0000-0000-000000000000',
      fromDir, toDir, events: [memoryCall('project', '历史正文内容')],
    })
    assert.equal(plan.ok, true)
    assert.equal(plan.total, 1)
    const project = plan.tracks.find((t) => t.track === 'project')
    assert.equal(project.entries[0].matchedBy, 'content')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('新旧目录相同时拒绝搬迁', () => {
  const { fromDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), ['[2026-11-10 10:00] 内容'])
    const plan = planMemoryMigration({ sessionId: 's-a', fromDir, toDir: fromDir, events: [memoryCall('project', '内容')] })
    assert.equal(plan.ok, false)
    assert.equal(plan.reason, 'same-dir')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('missing-session / missing-dir 参数校验', () => {
  assert.equal(planMemoryMigration({}).reason, 'missing-session')
  assert.equal(planMemoryMigration({ sessionId: 's-a' }).reason, 'missing-dir')
})

test('key 轨与 project 轨分别搬迁', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), ['[2026-11-10 10:00] 日志条目'])
    writeEntries(path.join(fromDir, 'KEY.md'), ['[2026-11-10] 关键记忆条目'])
    const events = [memoryCall('project', '日志条目'), memoryCall('key', '关键记忆条目')]
    const plan = planMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    assert.equal(plan.total, 2)
    const byTrack = Object.fromEntries(plan.tracks.map((t) => [t.track, t.movable]))
    assert.equal(byTrack.project, 1)
    assert.equal(byTrack.key, 1)
    const result = applyMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    assert.equal(result.movedCount, 2)
    assert.equal(readEntries(path.join(toDir, 'MEMORY.md')).length, 1)
    assert.equal(readEntries(path.join(toDir, 'KEY.md')).length, 1)
    assert.equal(readEntries(path.join(fromDir, 'MEMORY.md')).length, 0)
    assert.equal(readEntries(path.join(fromDir, 'KEY.md')).length, 0)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('only 参数只搬指定条目', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), ['[2026-11-10 10:00] 甲', '[2026-11-11 11:00] 乙'])
    const events = [memoryCall('project', '甲'), memoryCall('project', '乙')]
    const result = applyMemoryMigration({ sessionId: 's-a', fromDir, toDir, events, only: ['甲'] })
    assert.equal(result.movedCount, 1)
    assert.equal(readEntries(path.join(toDir, 'MEMORY.md')).length, 1)
    assert.equal(readEntries(path.join(fromDir, 'MEMORY.md')).length, 1)
    assert.equal(readEntries(path.join(fromDir, 'MEMORY.md'))[0].includes('乙'), true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('logMigration 只记计数不记正文', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    writeEntries(path.join(fromDir, 'MEMORY.md'), ['[2026-11-10 10:00] 机密内容不该进日志'])
    const events = [memoryCall('project', '机密内容不该进日志')]
    const result = applyMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    const root2 = path.join(root, 'memories')
    assert.equal(logMigration(root2, result), true)
    const log = fs.readFileSync(path.join(root2, 'migrate-log.jsonl'), 'utf8')
    assert.equal(log.includes('机密内容'), false, '日志不含正文')
    assert.equal(log.includes('s-a'), true)
    const row = JSON.parse(log.trim())
    assert.equal(row.count, 1)
    assert.equal(logMigration(root2, { ok: true, moved: [] }), false, '空搬迁不写日志')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('源文件缺失时当作空目录，不抛错', () => {
  const { fromDir, toDir, root } = sandbox()
  try {
    fs.mkdirSync(fromDir, { recursive: true })
    fs.mkdirSync(toDir, { recursive: true })
    const events = [memoryCall('project', '不存在的条目')]
    const plan = planMemoryMigration({ sessionId: 's-a', fromDir, toDir, events })
    assert.equal(plan.ok, false)
    assert.equal(plan.reason, 'nothing-to-move')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
