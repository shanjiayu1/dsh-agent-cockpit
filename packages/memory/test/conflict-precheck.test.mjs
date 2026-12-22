import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ArchiveStore, MemoryStore, SuggestionQueue } from '../lib/store.js'
import { approveSuggestions, enqueueSuggestion, findSimilarMemoryEntries } from '../lib/review.js'

test('findSimilarMemoryEntries 检出相似或可能冲突的现有记忆并过滤无关条目', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-conflict-'))
  try {
    const store = new MemoryStore(dir, { entryIdMode: 'on' })
    store.add('memory', 'DSH 数据库连接超时阈值设为 5000ms，禁止无限重试')
    store.add('memory', '用户偏好中文简洁回答，先给结论再给细节')

    const hits = findSimilarMemoryEntries(
      store,
      'memory',
      'DSH 数据库连接超时阈值调整为 3000ms，最多重试 2 次',
      undefined,
    )
    assert.ok(hits.length >= 1, '应检出相似的数据库超时规则')
    assert.ok(hits[0].excerpt.includes('数据库连接超时阈值'), '首位命中应为数据库超时规则')
    assert.ok(hits[0].score >= 0.25)
    assert.equal(typeof hits[0].match, 'string')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('approveSuggestions 传入 replaceMatches 时写入新条并把旧条安全归档', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-replace-'))
  try {
    const store = new MemoryStore(dir, { entryIdMode: 'on' })
    const archive = new ArchiveStore(dir)
    const queue = new SuggestionQueue(join(dir, 'SUGGESTIONS.jsonl'))

    store.add('memory', '旧规则：部署前必须手动重启 3080 端口服务')
    const conflicts = findSimilarMemoryEntries(
      store,
      'memory',
      '新规则：部署前必须自动重启 3080 端口服务并检查健康接口',
      undefined,
    )
    assert.equal(conflicts.length, 1)

    enqueueSuggestion(
      queue,
      'memory',
      '新规则：部署前必须自动重启 3080 端口服务并检查健康接口',
      '更新部署流程',
      undefined,
      'test',
    )

    const report = approveSuggestions(
      store,
      null,
      queue,
      [1],
      undefined,
      undefined,
      undefined,
      {
        archive,
        replaceMatches: new Map([[1, conflicts[0].match]]),
      },
    )
    assert.equal(report.remaining, 0)
    assert.ok(report.lines[0].includes('已归档旧条目'))

    const mainEntries = store.reload('memory').entries
    assert.equal(mainEntries.length, 1)
    assert.ok(mainEntries[0].includes('自动重启 3080 端口服务'))

    const archived = archive.entriesOf('memory')
    assert.equal(archived.length, 1)
    assert.ok(archived[0].includes('手动重启 3080 端口服务'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
