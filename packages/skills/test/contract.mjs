/**
 * 宿主校验契约：list() 返回的 candidate 必须能原样通过 dsh-skill 的 validateCandidate。
 *
 * 这个文件是为 2026-12-08 那个 bug 补的回归护栏：
 *   skill provider "skill-scoped" returned skill "motion-showreel" with a non-string provider
 *
 * 根因是 candidate 漏了 provider 字段。宿主对 list() 的校验和 get() 一样严格，
 * 而且多一条「provider 必须等于注册名」的断言，光有字符串还不够。
 *
 * 用法：node test/contract.mjs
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

/**
 * 逐字复刻宿主 dsh-skill/lib/index.js 的 validateCandidate。
 * 断言顺序与报错文案都对齐，方便对照宿主日志。
 */
function validateCandidate(candidate, providerName) {
  if (typeof candidate.name !== 'string') {
    throw new TypeError(`skill provider "${providerName}" returned a non-string skill name`)
  }
  if (!SKILL_NAME.test(candidate.name)) {
    throw new Error(`skill provider "${providerName}" returned invalid skill name "${candidate.name}"`)
  }
  if (typeof candidate.description !== 'string') {
    throw new TypeError(
      `skill provider "${providerName}" returned skill "${candidate.name}" with a non-string description`,
    )
  }
  if (candidate.description.length === 0) {
    throw new Error(
      `skill provider "${providerName}" returned skill "${candidate.name}" without a description`,
    )
  }
  const invocation = candidate.invocation
  if (invocation !== undefined) {
    if (typeof invocation !== 'object' || invocation === null || Array.isArray(invocation)) {
      throw new TypeError(
        `skill provider "${providerName}" returned skill "${candidate.name}" with a non-object invocation policy`,
      )
    }
    if (typeof invocation.modelInvocable !== 'boolean') {
      throw new TypeError(
        `skill provider "${providerName}" returned skill "${candidate.name}" with a non-boolean invocation.modelInvocable`,
      )
    }
    if (typeof invocation.userInvocable !== 'boolean') {
      throw new TypeError(
        `skill provider "${providerName}" returned skill "${candidate.name}" with a non-boolean invocation.userInvocable`,
      )
    }
  }
  if (candidate.whenToUse !== undefined && typeof candidate.whenToUse !== 'string') {
    throw new TypeError(
      `skill provider "${providerName}" returned skill "${candidate.name}" with a non-string whenToUse`,
    )
  }
  if (typeof candidate.source !== 'string') {
    throw new TypeError(
      `skill provider "${providerName}" returned skill "${candidate.name}" with a non-string source`,
    )
  }
  if (typeof candidate.rank !== 'number' || !Number.isFinite(candidate.rank)) {
    throw new Error(
      `skill provider "${providerName}" returned skill "${candidate.name}" with an invalid rank`,
    )
  }
  if (typeof candidate.provider !== 'string') {
    throw new TypeError(
      `skill provider "${providerName}" returned skill "${candidate.name}" with a non-string provider`,
    )
  }
  if (candidate.provider !== providerName) {
    throw new Error(
      `skill provider "${providerName}" returned skill "${candidate.name}" for provider "${candidate.provider}"`,
    )
  }
  if (candidate.path !== undefined && typeof candidate.path !== 'string') {
    throw new TypeError(
      `skill provider "${providerName}" returned skill "${candidate.name}" with a non-string path`,
    )
  }
}

/** 逐字复刻宿主 validateDefinition（get 的返回值）。 */
function validateDefinition(skill) {
  if (typeof skill.name !== 'string') throw new TypeError('loaded skill name must be a string')
  if (!SKILL_NAME.test(skill.name)) throw new Error(`loaded skill has invalid name "${skill.name}"`)
  if (typeof skill.description !== 'string') {
    throw new TypeError(`loaded skill "${skill.name}" description must be a string`)
  }
  if (skill.description.length === 0) throw new Error(`loaded skill "${skill.name}" requires a description`)
  if (skill.invocation !== undefined) {
    const iv = skill.invocation
    if (typeof iv !== 'object' || iv === null || Array.isArray(iv)) {
      throw new TypeError(`loaded skill "${skill.name}" with a non-object invocation policy`)
    }
    if (typeof iv.modelInvocable !== 'boolean') {
      throw new TypeError(`loaded skill "${skill.name}" with a non-boolean invocation.modelInvocable`)
    }
    if (typeof iv.userInvocable !== 'boolean') {
      throw new TypeError(`loaded skill "${skill.name}" with a non-boolean invocation.userInvocable`)
    }
  }
  if (skill.whenToUse !== undefined && typeof skill.whenToUse !== 'string') {
    throw new TypeError(`loaded skill "${skill.name}" whenToUse must be a string`)
  }
  if (typeof skill.source !== 'string') throw new TypeError(`loaded skill "${skill.name}" source must be a string`)
  if (typeof skill.provider !== 'string') {
    throw new TypeError(`loaded skill "${skill.name}" provider must be a string`)
  }
  if (typeof skill.content !== 'string') {
    throw new TypeError(`loaded skill "${skill.name}" content must be a string`)
  }
  if (skill.path !== undefined && typeof skill.path !== 'string') {
    throw new TypeError(`loaded skill "${skill.name}" path must be a string`)
  }
}

const root = mkdtempSync(join(tmpdir(), 'skill-scoped-contract-'))

try {
  const scoped = join(root, '.scoped-skills')
  mkdirSync(scoped, { recursive: true })

  function writeSkill(name, description, extra = '') {
    const dir = join(scoped, name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\n# ${name}\n\n正文。\n`,
      'utf8',
    )
  }

  writeSkill('plain-skill', '普通技能')
  writeSkill('with-when', '带 whenToUse', 'whenToUse: 当用户问 Y 时\n')
  writeSkill('no-model', '禁止模型调用', 'disable-model-invocation: true\n')
  writeSkill('no-user', '禁止用户调用', 'user-invocable: false\n')

  const provider = createScopedProvider({ logger: { warn() {} } })

  console.log('\n[1] candidate 必须带 provider，且等于注册名')

  const listed = await provider.list({ cwd: root })
  check('list 返回了候选', listed.length === 4, `实际=${listed.length}`)

  for (const candidate of listed) {
    check(
      `${candidate.name}: provider 是字符串`,
      typeof candidate.provider === 'string',
      `实际类型=${typeof candidate.provider}`,
    )
    check(
      `${candidate.name}: provider 等于注册名`,
      candidate.provider === provider.name,
      `实际="${candidate.provider}" 期望="${provider.name}"`,
    )
  }

  console.log('\n[2] 每个 candidate 通过宿主 validateCandidate（不抛错）')

  for (const candidate of listed) {
    let error
    try {
      validateCandidate(candidate, provider.name)
    } catch (e) {
      error = e
    }
    check(`${candidate.name} 通过校验`, error === undefined, error?.message)
  }

  console.log('\n[3] 每个 get() 结果通过宿主 validateDefinition')

  for (const candidate of listed) {
    const loaded = await provider.get(candidate)
    let error
    try {
      validateDefinition(loaded)
    } catch (e) {
      error = e
    }
    check(`${candidate.name} 正文通过校验`, error === undefined, error?.message)
  }

  console.log('\n[4] provider 名不一致时必须被宿主拒绝（证明这条断言真的在起作用）')

  const tampered = { ...listed[0], provider: 'someone-else' }
  let caught
  try {
    validateCandidate(tampered, provider.name)
  } catch (e) {
    caught = e
  }
  check('provider 不匹配会抛错', caught !== undefined, '篡改后居然通过了')
  check(
    '报错文案含 provider 不匹配',
    typeof caught?.message === 'string' && caught.message.includes('for provider'),
    caught?.message,
  )

  const missing = { ...listed[0] }
  delete missing.provider
  let caughtMissing
  try {
    validateCandidate(missing, provider.name)
  } catch (e) {
    caughtMissing = e
  }
  check('provider 缺失会抛 non-string provider', caughtMissing !== undefined)
  check(
    '报错文案与线上那条一致',
    typeof caughtMissing?.message === 'string' && caughtMissing.message.includes('non-string provider'),
    caughtMissing?.message,
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}

console.log(`\n通过 ${passed}，失败 ${failed}`)
process.exit(failed === 0 ? 0 : 1)
