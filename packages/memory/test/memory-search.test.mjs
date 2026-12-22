/**
 * test/memory-search.test.mjs — 记忆全局检索（memory action=search → lib/memory-search.js）
 *
 * 覆盖：中文子串、AND 多词、大小写、target 范围、workspace 限定、
 * limit 截断、未登记目录、母链与「已在继承上下文」标记、身份卡附带、
 * 日报双括号归属、零命中统计。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { collectMemoryFiles, formatSearchHit, searchMemory } from '../lib/memory-search.js'

const DEMO_KEY = [
  '[2026-11-20] 脑图配色用锚点哈希分配色相，localStorage 缓存',
  '[2026-11-21] [src:abc12345] Scene Anchor 的 real bug: 测试数据比真实数据更配合',
].join('\n§\n')

const DEMO_LOG = [
  '[2026-11-22 10:52] 修复脑图配色断层：super agent 不再自成锚点',
  '[2026-11-23 09:10] 全量 32 个测试通过，备份 client.js.bak',
].join('\n§\n')

const CHILD_KEY = '[2026-11-24] 子项目自有约定：日志必须同轮伴写'

const DAILY = [
  '[08:19] [母项目] 用户说要查脑图配色',
  '[08:32] [别的项目] 无关记录：今天修了任务看板',
].join('\n§\n')

/** 搭一个最小记忆树 + 登记表。 */
function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'mem-search-'))
  const home = join(base, 'home')
  const root = join(home, 'memories')
  const write = (path, text) => {
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, text, 'utf8')
  }
  write(join(root, 'projects', 'aaa111bbb222', 'KEY.md'), DEMO_KEY)
  write(join(root, 'projects', 'aaa111bbb222', 'MEMORY.md'), DEMO_LOG)
  write(join(root, 'projects', 'ccc333ddd444', 'KEY.md'), CHILD_KEY)
  write(join(root, 'projects', 'fff999eee888', 'KEY.md'), '[2026-11-01] 未登记目录里的一条记录')
  write(join(root, 'projects', 'aaa111bbb222', 'KEY-archive.md'), '[2026-10-01] 归档内容不该被搜到')
  write(join(root, 'daily', '2026-11-25.md'), DAILY)
  write(join(root, 'USER.md'), '[2026-11-05] 用户偏好：视频推荐只看三行')
  const registry = {
    version: 1,
    nodes: [
      { workspaceId: 'w-mother', title: '母项目', path: '/x/母项目', memoryDirName: 'aaa111bbb222', identity: '', parentWorkspaceId: null },
      { workspaceId: 'w-child', title: '子项目', path: '/x/母项目/子项目', memoryDirName: 'ccc333ddd444', identity: '负责子项目的全部实现与测试', parentWorkspaceId: 'w-mother' },
    ],
  }
  write(join(home, 'dsh-super-hub', 'workspaces.json'), JSON.stringify(registry))
  return { base, home, root, cleanup: () => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) }
}

test('中文子串命中，并归属到正确工作区', () => {
  const f = fixture()
  try {
    // 「brain 配色」= AND 两词：KEY 首条有「配色」但无 brain → 不该命中
    const andMiss = searchMemory({ root: f.root, home: f.home, keyword: 'brain 配色', target: 'all', selfWorkspaceId: 'w-child' })
    assert.equal(andMiss.ok, true)
    assert.equal(andMiss.total, 0)

    const res = searchMemory({ root: f.root, home: f.home, keyword: '脑图配色', target: 'all', selfWorkspaceId: 'w-child' })
    assert.equal(res.ok, true)
    assert.ok(res.total >= 2)
    const hit = res.hits.find((h) => h.track === 'key')
    assert.equal(hit.workspace, '母项目')
    assert.equal(hit.workspaceId, 'w-mother')
    assert.match(hit.snippet, /脑图配色/)
  } finally {
    f.cleanup()
  }
})

test('空格分词 = AND（顺序无关，全部出现才命中）', () => {
  const f = fixture()
  try {
    const both = searchMemory({ root: f.root, home: f.home, keyword: '测试 真实', target: 'all' })
    assert.equal(both.ok, true)
    assert.equal(both.total, 1)
    assert.match(both.hits[0].snippet, /测试数据比真实数据/)

    const reversed = searchMemory({ root: f.root, home: f.home, keyword: '真实 测试', target: 'all' })
    assert.equal(reversed.total, 1)

    const missing = searchMemory({ root: f.root, home: f.home, keyword: '测试 不存在的词', target: 'all' })
    assert.equal(missing.ok, true)
    assert.equal(missing.total, 0)
    assert.match(missing.message, /没有命中/)
  } finally {
    f.cleanup()
  }
})

test('大小写不敏感', () => {
  const f = fixture()
  try {
    const lower = searchMemory({ root: f.root, home: f.home, keyword: 'scene anchor', target: 'all' })
    const upper = searchMemory({ root: f.root, home: f.home, keyword: 'SCENE ANCHOR', target: 'all' })
    assert.equal(lower.total, upper.total)
    assert.equal(lower.total, 1)
  } finally {
    f.cleanup()
  }
})

test('target 限定单轨；all 时 key 排在 project 前', () => {
  const f = fixture()
  try {
    const onlyKey = searchMemory({ root: f.root, home: f.home, keyword: '脑图配色', target: 'key' })
    assert.ok(onlyKey.hits.every((h) => h.track === 'key'))

    const onlyLog = searchMemory({ root: f.root, home: f.home, keyword: '脑图配色', target: 'project' })
    assert.ok(onlyLog.hits.every((h) => h.track === 'project'))

    const all = searchMemory({ root: f.root, home: f.home, keyword: '脑图配色', target: 'all' })
    const ranks = all.hits.map((h) => h.track)
    assert.equal(ranks[0], 'key') // key 优先，日报不会淹没关键记忆
    assert.ok(ranks.indexOf('key') < ranks.indexOf('project'))
  } finally {
    f.cleanup()
  }
})

test('非法 target 给出明确错误', () => {
  const f = fixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: 'x', target: 'archive' })
    assert.equal(res.ok, false)
    assert.match(res.message, /target 只支持/)
  } finally {
    f.cleanup()
  }
})

test('workspace 限定：标题子串命中多个则都在范围内，无匹配时报可用名字', () => {
  const f = fixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '脑图配色', target: 'all', workspace: '母项目' })
    assert.ok(res.total >= 1)
    assert.ok(res.hits.every((h) => h.workspace === '母项目' || h.track === 'daily'))

    const miss = searchMemory({ root: f.root, home: f.home, keyword: '脑图配色', workspace: '不存在的项目' })
    assert.equal(miss.ok, false)
    assert.match(miss.message, /没有找到工作区「不存在的项目」/)
    assert.match(miss.message, /可用的是/)
  } finally {
    f.cleanup()
  }
})

test('workspace 限定：包含子孙工作区（说「在母项目下面找」= 整条分支）', () => {
  const f = fixture()
  try {
    // 子项目的条目不该在「限定母项目但不含子孙」的情况下被漏掉
    const res = searchMemory({ root: f.root, home: f.home, keyword: '子项目自有约定', target: 'key', workspace: '母项目' })
    assert.equal(res.ok, true)
    assert.equal(res.total, 1)
    assert.equal(res.hits[0].workspace, '子项目')
    assert.match(res.message, /含 1 个子工作区/)
  } finally {
    f.cleanup()
  }
})

test('limit 截断并给出未显示条数', () => {
  const f = fixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '脑图配色', limit: 1 })
    assert.equal(res.matches.length, 1)
    assert.match(res.message, /另有 \d+ 条未显示/)
  } finally {
    f.cleanup()
  }
})

test('未登记目录显示「未登记 <hex>」，归档文件不参与检索', () => {
  const f = fixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '未登记目录里的一条记录' })
    assert.equal(res.total, 1)
    assert.match(res.hits[0].workspace, /^未登记 fff999eee888$/)

    const archived = searchMemory({ root: f.root, home: f.home, keyword: '归档内容不该被搜到' })
    assert.equal(archived.total, 0)
  } finally {
    f.cleanup()
  }
})

test('母链与「已在继承上下文」标记：子项目搜到母项目 KEY 时标注', () => {
  const f = fixture()
  try {
    const asChild = searchMemory({ root: f.root, home: f.home, keyword: '脑图配色', target: 'key', selfWorkspaceId: 'w-child' })
    const motherHit = asChild.hits.find((h) => h.workspace === '母项目')
    assert.ok(motherHit)
    assert.equal(motherHit.chain, '') // 母项目自己是根，没有母链
    assert.equal(motherHit.inherited, true) // 但它是子项目的祖先 → 子会话里已继承
    assert.match(formatSearchHit(motherHit), /（母级规则 · 已在继承上下文）/)

    // 命中标在子项目自己身上时，能看到它的母链
    const childHit = searchMemory({ root: f.root, home: f.home, keyword: '子项目自有约定', target: 'key', selfWorkspaceId: 'w-child' }).hits[0]
    assert.equal(childHit.chain, '母项目')
    assert.equal(childHit.inherited, false)

    // 同一条命中，在母项目自己的会话里不算「已继承」
    const asMother = searchMemory({ root: f.root, home: f.home, keyword: '脑图配色', target: 'key', selfWorkspaceId: 'w-mother' })
    const selfHit = asMother.hits.find((h) => h.workspace === '母项目')
    assert.equal(selfHit.isSelf, true)
    assert.equal(selfHit.inherited, false)
  } finally {
    f.cleanup()
  }
})

test('身份卡随命中返回，用于判断该找谁', () => {
  const f = fixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '子项目自有约定', target: 'key' })
    assert.equal(res.total, 1)
    assert.equal(res.hits[0].identity, '负责子项目的全部实现与测试')
    const line = formatSearchHit(res.hits[0])
    assert.match(line, /母项目/)
    assert.match(line, /职责:负责子项目的全部实现与测试/)
  } finally {
    f.cleanup()
  }
})

test('日报：归属取第二个括号，日期取文件名', () => {
  const f = fixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '用户说要查脑图配色', target: 'daily' })
    assert.equal(res.total, 1)
    assert.equal(res.hits[0].workspace, '母项目')
    assert.equal(res.hits[0].when, '2026-11-25 08:19')
    assert.equal(res.hits[0].isSelf, false) // daily 条目不按 hex 归属，不标「本项目」
  } finally {
    f.cleanup()
  }
})

test('零命中时返回扫描统计，便于区分「真没有」和「扫漏」', () => {
  const f = fixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '完全不存在的关键词' })
    assert.equal(res.ok, true)
    assert.equal(res.total, 0)
    assert.match(res.message, /扫描 \d+ 个文件 \/ \d+ 条/)
    assert.equal(res.matches, undefined)
  } finally {
    f.cleanup()
  }
})

test('keyword 为空时拒绝', () => {
  const f = fixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '   ' })
    assert.equal(res.ok, false)
    assert.match(res.message, /需要 keyword/)
  } finally {
    f.cleanup()
  }
})

test('collectMemoryFiles 只收记忆正文，跳过归档与元数据', () => {
  const f = fixture()
  try {
    const files = collectMemoryFiles(f.root)
    const names = files.map((item) => item.path.replace(f.root, '').replace(/\\/g, '/'))
    assert.ok(names.some((n) => n.endsWith('/projects/aaa111bbb222/KEY.md')))
    assert.ok(names.some((n) => n.endsWith('/daily/2026-11-25.md')))
    assert.ok(!names.some((n) => n.includes('archive')))
    assert.ok(!names.some((n) => n.includes('SUGGESTIONS')))
    const daily = files.find((item) => item.track === 'daily')
    assert.equal(daily.fileDate, '2026-11-25')
  } finally {
    f.cleanup()
  }
})

// ── 圈层（progressive widening）────────────────────────────────────────────
// 层级：集团(根) → 部门 → 我；部门下还有兄弟；另有一个根级「无关项目」。
// 从「我」出发的圈：0=我 / 1=部门分支(部门+我+兄弟) / 2=集团分支 / 3=其余(无关项目)

function ringFixture() {
  const base = mkdtempSync(join(tmpdir(), 'mem-ring-'))
  const home = join(base, 'home')
  const root = join(home, 'memories')
  const write = (path, text) => {
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, text, 'utf8')
  }
  // 每个工作区一条 KEY，关键词都是「苹果」，用不同日期控制同圈内顺序
  const nodes = [
    { id: 'w-group', title: '集团', dir: 'aaa000000001', parent: null, date: '2026-11-01' },
    { id: 'w-dept', title: '部门', dir: 'aaa000000002', parent: 'w-group', date: '2026-11-02' },
    { id: 'w-me', title: '我', dir: 'aaa000000003', parent: 'w-dept', date: '2026-11-03' },
    { id: 'w-sib', title: '兄弟', dir: 'aaa000000004', parent: 'w-dept', date: '2026-11-04' },
    { id: 'w-other', title: '无关项目', dir: 'aaa000000005', parent: null, date: '2026-11-05' },
  ]
  const registry = { version: 1, nodes: nodes.map((n) => ({
    workspaceId: n.id, title: n.title, path: `/x/${n.title}`, memoryDirName: n.dir,
    identity: '', parentWorkspaceId: n.parent,
  })) }
  for (const n of nodes) write(join(root, 'projects', n.dir, 'KEY.md'), `[${n.date}] ${n.title}的苹果记录`)
  write(join(home, 'dsh-super-hub', 'workspaces.json'), JSON.stringify(registry))
  return { base, home, root, cleanup: () => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) }
}

test('默认 expand：按圈层由近到远排序（我 → 部门分支 → 集团 → 无关）', () => {
  const f = ringFixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '苹果', selfWorkspaceId: 'w-me' })
    assert.equal(res.ok, true)
    assert.equal(res.total, 5)
    const order = res.hits.map((h) => h.workspace)
    assert.deepEqual(order, ['我', '兄弟', '部门', '集团', '无关项目'])
    assert.deepEqual(res.hits.map((h) => h.ring), [0, 1, 1, 2, 3])
  } finally {
    f.cleanup()
  }
})

test('expand：limit 截断后 message 说明覆盖到哪一圈、外层还剩多少', () => {
  const f = ringFixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '苹果', selfWorkspaceId: 'w-me', limit: 2 })
    assert.equal(res.hits.length, 2)
    assert.match(res.message, /覆盖圈层 本项目→部门分支/)
    // 显示 2 条只覆盖到圈 1；圈 2（集团）与圈 3（无关项目）还在外面
    assert.match(res.message, /更外层还有 2 条/)
    assert.match(res.message, /scope=all/)
  } finally {
    f.cleanup()
  }
})

test('scope=all：退回全量平扫，所有命中圈层为 0、按轨与日期排', () => {
  const f = ringFixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '苹果', selfWorkspaceId: 'w-me', scope: 'all' })
    assert.equal(res.total, 5)
    assert.ok(res.hits.every((h) => h.ring === 0), 'all 不做圈层归类')
    const dates = res.hits.map((h) => h.when)
    assert.deepEqual(dates, [...dates].sort().reverse(), '同为 key 轨时按日期倒序')
    // 无关项目日期最新 → 排在第一位（这正是 expand 要修掉的“平等对待”）
    assert.equal(res.hits[0].workspace, '无关项目')
    assert.ok(!/覆盖圈层/.test(res.message))
  } finally {
    f.cleanup()
  }
})

test('显式 workspace 时 scope 不生效（范围由用户指定）', () => {
  const f = ringFixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '苹果', workspace: '部门', selfWorkspaceId: 'w-me' })
    assert.equal(res.total, 3, '部门分支 = 部门 + 我 + 兄弟')
    assert.ok(res.hits.every((h) => h.ring === 0))
    assert.ok(!/覆盖圈层/.test(res.message))
  } finally {
    f.cleanup()
  }
})

test('没有 selfWorkspaceId 时不做圈层（退化为全量）', () => {
  const f = ringFixture()
  try {
    const res = searchMemory({ root: f.root, home: f.home, keyword: '苹果' })
    assert.equal(res.total, 5)
    assert.ok(res.hits.every((h) => h.ring === 0))
    assert.ok(!/覆盖圈层/.test(res.message))
  } finally {
    f.cleanup()
  }
})