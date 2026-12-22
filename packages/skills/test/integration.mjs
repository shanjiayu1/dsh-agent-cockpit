/**
 * 集成测试：用真实的 dsh-skill 校验函数验证本插件产出的候选是否合法。
 *
 * 不启动 DSH 宿主，而是把宿主 asar 里的校验逻辑等价复现一遍，
 * 确保 list() 返回的每个候选都能通过 validateCandidate 的全部断言。
 *
 * 用法：node test/integration.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createScopedProvider } from '../lib/provider.js'

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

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

/** 等价复现宿主 validateCandidate（dsh-skill/lib/index.js）。 */
function validateCandidate(candidate, providerName) {
  if (typeof candidate.name !== 'string') throw new TypeError('non-string name')
  if (!SKILL_NAME.test(candidate.name)) throw new Error(`invalid skill name "${candidate.name}"`)
  if (typeof candidate.description !== 'string') throw new TypeError('non-string description')
  if (candidate.description.length === 0) throw new Error('empty description')
  const invocation = candidate.invocation
  if (invocation !== undefined) {
    if (typeof invocation !== 'object' || invocation === null || Array.isArray(invocation)) {
      throw new TypeError('non-object invocation policy')
    }
    if (typeof invocation.modelInvocable !== 'boolean') throw new TypeError('modelInvocable not bool')
    if (typeof invocation.userInvocable !== 'boolean') throw new TypeError('userInvocable not bool')
  }
  if (candidate.whenToUse !== undefined && typeof candidate.whenToUse !== 'string') {
    throw new TypeError('whenToUse not string')
  }
  if (typeof candidate.source !== 'string') throw new TypeError('source not string')
  if (typeof candidate.rank !== 'number' || !Number.isFinite(candidate.rank)) {
    throw new TypeError('rank not finite number')
  }
  if (candidate.locator === undefined || typeof candidate.locator !== 'object') {
    throw new TypeError('locator missing')
  }
}

/** 等价复现宿主 validateDefinition（get 的返回值）。 */
function validateDefinition(skill) {
  if (typeof skill.name !== 'string') throw new TypeError('name')
  if (!SKILL_NAME.test(skill.name)) throw new Error(`invalid name "${skill.name}"`)
  if (typeof skill.description !== 'string') throw new TypeError('description')
  if (skill.description.length === 0) throw new Error('empty description')
  if (typeof skill.source !== 'string') throw new TypeError('source')
  if (typeof skill.provider !== 'string') throw new TypeError('provider')
  if (typeof skill.content !== 'string') throw new TypeError('content')
  if (skill.resourceBase !== undefined) {
    if (typeof skill.resourceBase !== 'object' || skill.resourceBase === null) {
      throw new TypeError('resourceBase')
    }
    if (skill.resourceBase.kind !== 'directory') throw new TypeError('resourceBase.kind')
    if (typeof skill.resourceBase.path !== 'string') throw new TypeError('resourceBase.path')
  }
}

const root = mkdtempSync(join(tmpdir(), 'skill-scoped-int-'))

try {
  const scoped = join(root, '.scoped-skills')
  const child = join(root, 'child')
  const childScoped = join(child, '.scoped-skills')
  mkdirSync(scoped, { recursive: true })
  mkdirSync(childScoped, { recursive: true })

  function writeSkill(dir, name, description, extra = '') {
    const target = join(dir, name)
    mkdirSync(target, { recursive: true })
    writeFileSync(
      join(target, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\n# ${name}\n\n正文内容。\n`,
      'utf8',
    )
  }

  writeSkill(scoped, 'parent-skill', '父层技能描述')
  writeSkill(childScoped, 'child-skill', '子层技能描述')
  writeSkill(childScoped, 'with-when-to-use', '带 whenToUse 的技能', 'whenToUse: 当用户问 X 时\n')
  writeSkill(childScoped, 'no-model', '禁止模型调用', 'disable-model-invocation: true\n')

  const provider = createScopedProvider({ logger: { warn() {} } })

  console.log('\n[1] list() 全部候选通过 validateCandidate')

  const listed = await provider.list({ cwd: child })
  check('返回非空数组', Array.isArray(listed) && listed.length > 0, `长度=${listed?.length}`)

  for (const candidate of listed) {
    let error
    try {
      validateCandidate(candidate, provider.name)
    } catch (e) {
      error = e
    }
    check(`候选 ${candidate.name} 合法`, error === undefined, error?.message)
  }

  console.log('\n[2] get() 返回值通过 validateDefinition')

  for (const candidate of listed) {
    const loaded = await provider.get(candidate)
    let error
    try {
      validateDefinition(loaded)
    } catch (e) {
      error = e
    }
    check(`正文 ${candidate.name} 合法`, error === undefined, error?.message)
  }

  console.log('\n[3] 边界字段')

  const noModel = listed.find((s) => s.name === 'no-model')
  check('disable-model-invocation 映射到 modelInvocable=false', noModel?.invocation?.modelInvocable === false)

  const withWhen = listed.find((s) => s.name === 'with-when-to-use')
  check('whenToUse 被带出来', typeof withWhen?.whenToUse === 'string' && withWhen.whenToUse.length > 0)

  const normal = listed.find((s) => s.name === 'child-skill')
  check('普通技能 modelInvocable=true', normal?.invocation?.modelInvocable === true)
  check('普通技能 userInvocable=true', normal?.invocation?.userInvocable === true)

  console.log('\n[4] 同名覆盖后仍只有一个合法候选')

  const names = listed.map((s) => s.name)
  check('无重名', new Set(names).size === names.length, `实际=${names.join(',')}`)

  console.log('\n[5] 加载后正文不含 frontmatter')

  const loaded = await provider.get(normal)
  check('正文不含 name:', !loaded.content.includes('name:'))
  check('正文不含 ---', !loaded.content.includes('---'))
  check('正文保留了内容', loaded.content.includes('正文内容'))
} finally {
  rmSync(root, { recursive: true, force: true })
}

console.log(`\n通过 ${passed}，失败 ${failed}`)
process.exit(failed === 0 ? 0 : 1)
