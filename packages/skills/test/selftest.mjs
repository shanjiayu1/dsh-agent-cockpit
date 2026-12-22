/**
 * 自测：不启动 DSH，直接验证 provider 的三件事。
 *
 *   1. 作用域隔离：技能只在放它的目录及其后代可见，同级/祖先看不到；
 *   2. 就近覆盖：子目录同名技能盖住父目录的；
 *   3. 候选与正文形状符合 dsh-skill 的校验要求。
 *
 * 用法：node test/selftest.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { collectScopedSkills, createScopedProvider } from '../lib/provider.js'
import { parseSkillMarkdown } from '../lib/frontmatter.js'

let passed = 0
let failed = 0

function check(label, condition, detail) {
  if (condition) {
    passed += 1
    console.log(`  ok   ${label}`)
  } else {
    failed += 1
    console.log(`  FAIL ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  }
}

function writeSkill(dir, name, description, body = `# ${name}`) {
  const target = join(dir, name)
  mkdirSync(target, { recursive: true })
  writeFileSync(
    join(target, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`,
    'utf8',
  )
}

const root = mkdtempSync(join(tmpdir(), 'skill-scoped-'))

try {
  // 目录树：
  //   root/
  //     .scoped-skills/parent-skill
  //     child/
  //       .scoped-skills/child-skill
  //     child/grand/
  //     sibling/
  const parentScoped = join(root, '.scoped-skills')
  const child = join(root, 'child')
  const childScoped = join(child, '.scoped-skills')
  const grand = join(child, 'grand')
  const sibling = join(root, 'sibling')

  mkdirSync(parentScoped, { recursive: true })
  mkdirSync(childScoped, { recursive: true })
  mkdirSync(grand, { recursive: true })
  mkdirSync(sibling, { recursive: true })

  writeSkill(parentScoped, 'parent-skill', '父层技能')
  writeSkill(childScoped, 'child-skill', '子层技能')
  writeSkill(childScoped, 'parent-skill', '子层覆盖版')

  console.log('\n[1] 作用域隔离')

  const atChild = collectScopedSkills(child)
  const childNames = atChild.map((s) => s.name)
  check('子工作区能看到自己的技能', childNames.includes('child-skill'))
  check('子工作区能看到父层技能', childNames.includes('parent-skill'))
  check('同名只出现一次', childNames.filter((n) => n === 'parent-skill').length === 1)

  const atGrand = collectScopedSkills(grand)
  const grandNames = atGrand.map((s) => s.name)
  check('孙目录继承子层技能', grandNames.includes('child-skill'))
  check('孙目录继承父层技能', grandNames.includes('parent-skill'))

  const atSibling = collectScopedSkills(sibling)
  const siblingNames = atSibling.map((s) => s.name)
  check('同级看不到子层的技能', !siblingNames.includes('child-skill'))
  check('同级能看到父层技能', siblingNames.includes('parent-skill'))

  const atRoot = collectScopedSkills(root)
  check('父层看不到子层的技能', !atRoot.map((s) => s.name).includes('child-skill'))

  console.log('\n[2] 就近覆盖')

  const overridden = atChild.find((s) => s.name === 'parent-skill')
  check('子层版本胜出', overridden?.description === '子层覆盖版', `实际=${overridden?.description}`)
  check('子层 order 更小', overridden?.order === 0, `实际=${overridden?.order}`)

  console.log('\n[3] 候选与正文形状')

  const sample = atChild[0]
  check('有 name', typeof sample.name === 'string' && sample.name.length > 0)
  check('有 description', typeof sample.description === 'string' && sample.description.length > 0)
  check('rank 是数字', typeof sample.rank === 'number' && Number.isFinite(sample.rank))
  check(
    'invocation 两个布尔都在',
    typeof sample.invocation?.modelInvocable === 'boolean' &&
      typeof sample.invocation?.userInvocable === 'boolean',
  )
  check('source 是字符串', typeof sample.source === 'string')
  check('locator.path 指向 SKILL.md', String(sample.locator?.path).endsWith('SKILL.md'))

  const provider = createScopedProvider({ logger: { warn() {} } })
  const listed = await provider.list({ cwd: child })
  check('provider.list 返回候选数组', Array.isArray(listed) && listed.length > 0)

  const loaded = await provider.get(listed[0])
  check('provider.get 返回正文', typeof loaded?.content === 'string' && loaded.content.length > 0)
  check('正文不含 frontmatter', !loaded.content.includes('name:'), '正文里混进了 frontmatter')
  check('provider 名字正确', loaded?.provider === 'skill-scoped')
  check('resourceBase 是目录', loaded?.resourceBase?.kind === 'directory')

  console.log('\n[4] frontmatter 边界')

  check('缺 description 返回 undefined', parseSkillMarkdown('---\nname: x\n---\nbody') === undefined)
  check('没有围栏返回 undefined', parseSkillMarkdown('# 普通 markdown') === undefined)
  check(
    '折叠块 description 能解析',
    parseSkillMarkdown('---\nname: x\ndescription: >\n  第一行\n  第二行\n---\nbody')?.description ===
      '第一行 第二行',
  )
  check(
    'disable-model-invocation 生效',
    parseSkillMarkdown(
      '---\nname: x\ndescription: d\ndisable-model-invocation: true\n---\nbody',
    )?.invocation.modelInvocable === false,
  )
  check(
    '带引号的值能去引号',
    parseSkillMarkdown('---\nname: x\ndescription: "带 空格"\n---\nbody')?.description === '带 空格',
  )

  console.log('\n[5] 空目录与越界')

  check('同级目录只拿到父层技能', collectScopedSkills(join(root, 'sibling')).length === 1)
  check(
    '不存在的子路径仍继承祖先技能',
    collectScopedSkills(join(root, 'nope', 'deeper')).length === 1,
  )
  check(
    '完全无关的路径拿不到任何作用域技能',
    collectScopedSkills(join(tmpdir(), 'skill-scoped-unrelated-xyz')).length === 0,
  )
  check('空字符串返回空数组', collectScopedSkills('').length === 0)
} finally {
  rmSync(root, { recursive: true, force: true })
}

console.log(`\n通过 ${passed}，失败 ${failed}`)
process.exit(failed === 0 ? 0 : 1)
