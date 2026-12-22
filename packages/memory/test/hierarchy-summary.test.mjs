/**
 * test/hierarchy-summary.test.mjs — 祖先继承段按「摘要」注入。
 *
 * 2026-11-26 改：继承段不再注入全文（母级一条 300~600 字，800 字/层只塞得进
 * 1~3 条），改为每条一行摘要——优先用条目自带的 [summary:…]，没有就取正文首句。
 * 因此 readKeyEntries 必须**保留** [summary:] 标签（旧实现会剥掉它）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { ancestorLine, readKeyEntries, renderAncestorBlock } from '../lib/hierarchy/hierarchy.js'

test('ancestorLine 优先用条目自带的 [summary:…]', () => {
  const entry = '[2026-11-26 10:00] [summary:一句话摘要在这里] 正文很长很长，讲了很多细节……'
  assert.equal(ancestorLine(entry), '- 一句话摘要在这里')
})

test('ancestorLine 没有摘要时取正文首句并单行化', () => {
  const entry = '[2026-11-26 10:00] 第一行正文\n第二行不该出现'
  const line = ancestorLine(entry)
  assert.ok(line.startsWith('- 第一行正文'))
  assert.ok(!line.includes('\n'), '必须单行')
  assert.ok(!line.includes('第二行'), '只取正文第一行')
})

test('ancestorLine 对只有头部的条目返回空串（调用方跳过）', () => {
  assert.equal(ancestorLine('[2026-11-26 10:00] '), '')
})

test('readKeyEntries 保留 [summary:]（否则摘要注入拿不到精准摘要）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hier-key-'))
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'KEY.md'), [
      '[2026-11-26] [summary:甲摘要] 甲的正文',
      '[2026-11-26] [summary:乙摘要] 乙的正文',
    ].join('\n§\n'), 'utf8')
    const entries = readKeyEntries(dir)
    assert.equal(entries.length, 2)
    assert.ok(entries[0].includes('[summary:甲摘要]'), '摘要标签必须保留')
    assert.ok(!entries[0].includes('[id:'), '身份证仍然剥掉')
    assert.equal(ancestorLine(entries[0]), '- 甲摘要')
    assert.equal(ancestorLine(entries[1]), '- 乙摘要')
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('readKeyEntries 跳过分支专用条目与空条目', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hier-key2-'))
  try {
    writeFileSync(join(dir, 'KEY.md'), [
      '[2026-11-26] [summary:通用] 通用规则',
      '[2026-11-26] [branch:main] 只在 main 分支',
      '',
    ].join('\n§\n'), 'utf8')
    const entries = readKeyEntries(dir)
    assert.equal(entries.length, 1)
    assert.ok(entries[0].includes('通用规则'))
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('renderAncestorBlock 预算截断时优先保留最新条目并按正序输出', () => {
  const home = mkdtempSync(join(tmpdir(), 'hier-trunc-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const parentPath = join(home, 'parent')
    const childPath = join(home, 'parent', 'child')
    mkdirSync(childPath, { recursive: true })
    mkdirSync(join(home, 'dsh-super-hub'), { recursive: true })
    mkdirSync(join(home, 'memories', 'projects', '111111111111'), { recursive: true })
    mkdirSync(join(home, 'memories', 'projects', '222222222222'), { recursive: true })
    writeFileSync(join(home, 'dsh-super-hub', 'workspaces.json'), JSON.stringify({
      version: 1,
      nodes: [
        { workspaceId: 'p', path: parentPath, title: '母层', memoryDirName: '111111111111', parentWorkspaceId: null },
        { workspaceId: 'c', path: childPath, title: '子层', memoryDirName: '222222222222', parentWorkspaceId: 'p' },
      ],
    }), 'utf8')
    writeFileSync(join(home, 'memories', 'projects', '111111111111', 'KEY.md'), [
      '[2026-11-01] [summary:第一条很老的规则内容占位文字一二三四五六七八九十甲乙丙丁戊己庚辛壬癸] 正文1',
      '[2026-11-15] [summary:第二条中期的规则内容占位文字一二三四五六七八九十甲乙丙丁戊己庚辛壬癸] 正文2',
      '[2026-12-01] [summary:第三条较新的规则内容占位文字一二三四五六七八九十甲乙丙丁戊己庚辛壬癸] 正文3',
      '[2026-12-09] [summary:第四条最新的规则内容占位文字一二三四五六七八九十甲乙丙丁戊己庚辛壬癸] 正文4',
    ].join('\n§\n') + '\n', 'utf8')

    const agent = { id: 's1', session: { id: 's1', header: { id: 's1', cwd: childPath } } }
    // 预算 125 字：每条约 41 字，刚好装下最新的 3 条（或 2 条），丢掉最老的
    const out = renderAncestorBlock(agent, { layerBudget: 130, totalBudget: 500 })
    assert.ok(out.includes('第四条最新'), '必须保留最新条目')
    assert.ok(out.includes('第三条较新'), '必须保留次新条目')
    assert.ok(!out.includes('第一条很老'), '最老条目应被优先截断')
    assert.ok(out.indexOf('第三条较新') < out.indexOf('第四条最新'), '输出顺序保持正序（旧在前、新在后）')
    assert.ok(out.includes('较早条目因预算省略'), '应提示省略的是较早条目')
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})
