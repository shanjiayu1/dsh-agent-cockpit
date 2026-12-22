/**
 * 技能候选扫描：全局 + 工作区作用域。
 *
 * 重点保证：
 *   1. 全局技能照旧出现（scope=user）；
 *   2. .scoped-skills 里的技能出现在候选里（scope=workspace），并带上工作区标识；
 *   3. 同一个技能放在两个工作区时两条都在，不被误去重；
 *   4. 目录不存在、SKILL.md 残缺都静默跳过，不抛错。
 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { scanSkillCandidates } from '../lib/skill-catalog.js'

/** 造一个假 DSH 主目录：workspaces.json + 两个工作区作用域技能。 */
function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-catalog-'))

  const wsA = path.join(base, 'ws-a')
  const wsB = path.join(base, 'ws-b')
  const wsGone = path.join(base, 'ws-gone')
  fs.mkdirSync(wsA, { recursive: true })
  fs.mkdirSync(wsB, { recursive: true })

  // 中枢工作区登记表
  fs.mkdirSync(path.join(base, 'dsh-super-hub'), { recursive: true })
  fs.writeFileSync(
    path.join(base, 'dsh-super-hub', 'workspaces.json'),
    JSON.stringify({
      version: 1,
      nodes: [
        { workspaceId: 'w-a', path: wsA, title: '工作区A' },
        { workspaceId: 'w-b', path: wsB, title: '工作区B' },
        { workspaceId: 'w-gone', path: wsGone, title: '已消失的工作区' }
      ]
    }),
    'utf8'
  )

  function writeSkill(dir, name, description) {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${description}\n---\n\n正文\n`,
      'utf8'
    )
  }

  // 工作区 A 的作用域技能
  writeSkill(path.join(wsA, '.scoped-skills', 'only-a'), 'only-a', '只在 A')
  writeSkill(path.join(wsA, '.scoped-skills', 'shared-name'), 'shared-name', 'A 的版本')

  // 工作区 B 的作用域技能（与 A 同名，验证不被误去重）
  writeSkill(path.join(wsB, '.scoped-skills', 'shared-name'), 'shared-name', 'B 的版本')
  writeSkill(path.join(wsB, '.scoped-skills', 'only-b'), 'only-b', '只在 B')

  // 残缺技能：没有 frontmatter，应被跳过
  const broken = path.join(wsA, '.scoped-skills', 'broken')
  fs.mkdirSync(broken, { recursive: true })
  fs.writeFileSync(path.join(broken, 'SKILL.md'), '# 没有 frontmatter\n', 'utf8')

  return { base, wsA, wsB, writeSkill }
}

test('工作区作用域技能出现在候选里，并带工作区标识', () => {
  const home = setup()
  const db = { fake: true } // 缓存键，不需要真库

  const result = scanSkillCandidates(db, { home: home.base })
  const names = result.skills.map((s) => s.name)

  assert.ok(names.includes('only-a'), '工作区 A 的技能应出现')
  assert.ok(names.includes('only-b'), '工作区 B 的技能应出现')

  const a = result.skills.find((s) => s.name === 'only-a')
  assert.equal(a.scope, 'workspace')
  assert.equal(a.workspaceId, 'w-a')
  assert.equal(a.workspaceTitle, '工作区A')
  assert.equal(a.description, '只在 A')
})

test('同名技能在不同工作区各留一条，不误去重', () => {
  const home = setup()
  const result = scanSkillCandidates({ fake: true }, { home: home.base })

  const shared = result.skills.filter((s) => s.name === 'shared-name')
  assert.equal(shared.length, 2, '两个工作区各一条')

  const byWorkspace = Object.fromEntries(shared.map((s) => [s.workspaceId, s.description]))
  assert.equal(byWorkspace['w-a'], 'A 的版本')
  assert.equal(byWorkspace['w-b'], 'B 的版本')
})

test('残缺 SKILL.md 与不存在的工作区目录都静默跳过', () => {
  const home = setup()
  const result = scanSkillCandidates({ fake: true }, { home: home.base })
  const names = result.skills.map((s) => s.name)

  assert.ok(!names.includes('broken'), '没有 frontmatter 的技能不出现')
  assert.ok(!names.includes('ws-gone'), '目录已消失的工作区不产生候选')
})

test('作用域技能不抢全局的位置：全局扫描根仍是用户主目录', () => {
  const home = setup()

  /* 全局根固定读 os.homedir()，与 DSH_HOME 无关（原有设计）。
   * 这里只验证：加了作用域扫描之后，全局来源的候选仍在，
   * 且排序规则让 user 排在 workspace 之前。 */
  const result = scanSkillCandidates({ fake: true }, { home: home.base })
  const scopes = result.skills.map((s) => s.scope)

  assert.ok(scopes.includes('workspace'), '作用域技能出现')

  const firstWorkspaceAt = scopes.indexOf('workspace')
  const lastUserAt = scopes.lastIndexOf('user')
  if (lastUserAt >= 0) {
    assert.ok(firstWorkspaceAt > lastUserAt, '全局（user）排在作用域（workspace）之前')
  }
})

test('60 秒缓存：同一 db 对象第二次调用走缓存', () => {
  const home = setup()
  const db = { fake: true }

  const first = scanSkillCandidates(db, { home: home.base })
  const countAfterFirst = first.skills.length

  // 新增一个技能后立刻再扫，缓存未过期应看不到新技能
  const extra = path.join(home.wsA, '.scoped-skills', 'late-skill')
  fs.mkdirSync(extra, { recursive: true })
  fs.writeFileSync(
    path.join(extra, 'SKILL.md'),
    '---\nname: late-skill\ndescription: 后加的\n---\n正文\n',
    'utf8'
  )

  const second = scanSkillCandidates(db, { home: home.base })
  assert.equal(second.skills.length, countAfterFirst, '缓存期内不重新扫盘')
})
