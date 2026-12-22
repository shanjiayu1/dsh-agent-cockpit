/**
 * 工作区清单渲染（renderLinkedWorkspaces）的测试。
 *
 * 2026-12-08 两次改版后的现行契约：
 *   ① 只列有内容的工作区（有身份卡 / KEY.md 非空 / MEMORY.md 非空），空白折叠成一行计数；
 *   ② 有身份卡的行写成 `- 标题：职责`；
 *   ③ 只给**完全同名**的行附 UUID（子串包含不附，因为抄全名时精确标题分支先命中）；
 *   ④ **按层级缩进**：有内容的节点 + 它在登记表里的全部祖先都进清单，祖先标 `（空）`；
 *      自己也在清单里，标 `（本项目）`（缩进树需要它做锚点）。
 *
 * 本文件守住这几条。特别守 ④：改版前清单是纯扁平的，而「只列有内容」会把
 * 中间层折掉——本机 34 个已列节点里 16 个的父级被折进计数行，成了孤儿
 * （dsh-my-taskboard 在 核心→DSH插件→核心插件 下面，清单里却像个顶层）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

/** 造一个假 DSH_HOME：登记表 + 记忆目录，返回 { home, cleanup }。 */
function makeHome(nodes, files = {}) {
  const home = mkdtempSync(join(tmpdir(), 'ws-list-'))
  mkdirSync(join(home, 'dsh-super-hub'), { recursive: true })
  writeFileSync(
    join(home, 'dsh-super-hub', 'workspaces.json'),
    JSON.stringify({ version: 1, nodes }, null, 2),
    'utf8',
  )
  for (const [dirName, content] of Object.entries(files)) {
    mkdirSync(join(home, 'memories', 'projects', dirName), { recursive: true })
    for (const [file, text] of Object.entries(content)) {
      writeFileSync(join(home, 'memories', 'projects', dirName, file), text, 'utf8')
    }
  }
  return { home, cleanup: () => rmSync(home, { recursive: true, force: true }) }
}

const node = (id, title, dirName, identity = '', path = `C:\\work\\${title}`, parentId = '') => ({
  workspaceId: id, title, path, memoryDirName: dirName, identity, parentWorkspaceId: parentId,
})

/** 会话自己的 cwd：必须与 SELF 节点的 path 一致，否则 memoryBinding 解析不出归属。 */
const SELF_CWD = 'C:\\work\\self'
const SELF = 'ffffffff-0000-0000-0000-000000000000'
const selfNode = (parentId = '') => node(SELF, '自己', '0f0f0f0f0f0f', '', SELF_CWD, parentId)

/** 用指定 DSH_HOME 渲染清单段；模块读 process.env.DSH_HOME，所以逐次动态导入。 */
async function render(home) {
  process.env.DSH_HOME = home
  const { renderLinkedWorkspaces } = await import('../lib/index.js')
  return renderLinkedWorkspaces({ session: { header: { cwd: SELF_CWD } } }, {})
}

/** 取清单行（去掉段头、提示段与折叠计数行）。 */
const listLines = (text) => text.split('\n').filter((line) => /^\s*- /.test(line)
  && !line.includes('另有')
  && !line.startsWith('- 用户说')
  && !line.startsWith('- **')
  && !line.startsWith('- 需要看')
  && !line.startsWith('- **捷径'))

test('空白工作区被折叠成一行计数，不再逐行铺开', async () => {
  const { home, cleanup } = makeHome([
    selfNode(),
    node('aaaaaaaa-0000-0000-0000-000000000000', '有KEY', 'aaaaaaaaaaaa'),
    node('bbbbbbbb-0000-0000-0000-000000000000', '纯空白', 'bbbbbbbbbbbb'),
  ], { aaaaaaaaaaaa: { 'KEY.md': '[2026-12-08] 有内容' } })
  try {
    const text = await render(home)
    assert.ok(text.includes('- 有KEY'), '有 KEY 的工作区必须列出')
    assert.ok(!text.includes('- 纯空白'), '空白工作区不该逐行出现')
    assert.match(text, /另有 1 个工作区/, '空白必须折叠成计数行')
  } finally { cleanup() }
})

test('身份卡写进清单行（`- 标题：职责`）', async () => {
  const { home, cleanup } = makeHome([
    selfNode(),
    node('cccccccc-0000-0000-0000-000000000000', '记忆系统', 'cccccccccccc', '负责管理所有对话的记忆系统'),
  ])
  try {
    const text = await render(home)
    assert.ok(
      text.includes('- 记忆系统：负责管理所有对话的记忆系统'),
      '身份卡必须跟在标题后面，让模型不必 list 探路',
    )
  } finally { cleanup() }
})

test('只有完全同名才附 UUID（子串包含不附）', async () => {
  const { home, cleanup } = makeHome([
    selfNode(),
    node('aaaaaaaa-0000-0000-0000-000000000000', '数据分析', 'aaaaaaaaaaaa'),
    node('bbbbbbbb-0000-0000-0000-000000000000', '数据分析', 'bbbbbbbbbbbb'),
    node('cccccccc-0000-0000-0000-000000000000', '核心', 'cccccccccccc'),
    node('dddddddd-0000-0000-0000-000000000000', '核心插件', 'dddddddddddd'),
  ], {
    aaaaaaaaaaaa: { 'KEY.md': '甲' }, bbbbbbbbbbbb: { 'KEY.md': '乙' },
    cccccccccccc: { 'KEY.md': '丙' }, dddddddddddd: { 'KEY.md': '丁' },
  })
  try {
    const text = await render(home)
    const dup = text.split('\n').filter((line) => /^\s*- 数据分析/.test(line))
    assert.equal(dup.length, 2)
    assert.ok(dup.every((line) => /[0-9a-f]{8}-/.test(line)), '同名行必须带 UUID，否则静默取错')
    assert.ok(/^- 核心$/m.test(text), '包含关系不附 UUID')
    assert.ok(/^- 核心插件$/m.test(text), '包含关系不附 UUID')
  } finally { cleanup() }
})

test('按层级缩进：中间层即使没内容也保留，并标（空）', async () => {
  const { home, cleanup } = makeHome([
    selfNode(),
    node('11111111-0000-0000-0000-000000000000', '根', '111111111111'),
    node('22222222-0000-0000-0000-000000000000', '中层', '222222222222', '', 'C:\\work\\中层', '11111111-0000-0000-0000-000000000000'),
    node('33333333-0000-0000-0000-000000000000', '叶子', '333333333333', '', 'C:\\work\\叶子', '22222222-0000-0000-0000-000000000000'),
  ], { '333333333333': { 'KEY.md': '叶子的关键记忆' } })
  try {
    const text = await render(home)
    const lines = listLines(text)
    assert.ok(lines.includes('- 根（空）'), '根没内容但必须作为层级锚点保留')
    assert.ok(lines.includes('  - 中层（空）'), '中层必须缩进一层并标（空）')
    assert.ok(lines.includes('    - 叶子'), '叶子必须缩进两层')
    assert.ok(!/另有 \d+ 个/.test(text), '没有折叠项时不该出现计数行')
  } finally { cleanup() }
})

test('自己在清单里并标（本项目），子工作区跟着缩进', async () => {
  const { home, cleanup } = makeHome([
    node(SELF, '自己', '0f0f0f0f0f0f', '我自己的职责', SELF_CWD),
    node('44444444-0000-0000-0000-000000000000', '子项', '444444444444', '', 'C:\\work\\子项', SELF),
  ], { '444444444444': { 'KEY.md': '子项记忆' } })
  try {
    const text = await render(home)
    const lines = listLines(text)
    assert.ok(
      lines.includes('- 自己：我自己的职责（本项目）'),
      '自己必须出现并标（本项目）——否则自己的子工作区会浮到顶层',
    )
    assert.ok(lines.includes('  - 子项'), '自己的子工作区必须缩进一层')
  } finally { cleanup() }
})

test('父级未登记时该节点降级为顶层，缩进不崩', async () => {
  const { home, cleanup } = makeHome([
    selfNode(),
    node('55555555-0000-0000-0000-000000000000', '孤儿', '555555555555', '', 'C:\\work\\孤儿', 'deadbeef-0000-0000-0000-000000000000'),
  ], { '555555555555': { 'KEY.md': '孤儿记忆' } })
  try {
    const text = await render(home)
    assert.ok(listLines(text).includes('- 孤儿'), '父级不存在时应作为顶层输出，不能缩进也不能丢')
  } finally { cleanup() }
})

test('登记表不可读时返回空串（不阻断快照）', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ws-list-empty-'))
  try {
    assert.equal(await render(home), '')
  } finally { rmSync(home, { recursive: true, force: true }) }
})
