/**
 * 装载测试：模拟 DSH 的 apply(ctx, config) 调用，验证插件能正确注册 provider。
 *
 * 复现宿主 registerProvider 的契约：
 *   - 同步调用工厂，拿到 provider
 *   - provider 必须有 name / list / get
 *   - control.invalidate 可被调用
 *
 * 用法：node test/apply.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply, name, inject } from '../index.js'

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

console.log('\n[1] 导出形状')

check('导出了 name', typeof name === 'string' && name.length > 0)
check('name 是 skill-scoped', name === 'skill-scoped', `实际=${name}`)
check('inject 声明了 skills', Array.isArray(inject) && inject.includes('skills'))

console.log('\n[2] apply() 注册 provider')

let registered
let invalidated = 0
const warnings = []

const ctx = {
  logger: {
    warn(message) {
      warnings.push(String(message))
    },
  },
  skills: {
    registerProvider(create) {
      const control = {
        invalidate() {
          invalidated += 1
        },
      }
      registered = create(control)
      return () => {}
    },
  },
}

apply(ctx, {})

check('registerProvider 被调用', registered !== undefined)
check('provider 有 name', typeof registered?.name === 'string', `实际=${registered?.name}`)
check('provider 有 list', typeof registered?.list === 'function')
check('provider 有 get', typeof registered?.get === 'function')
check('provider 有 dispose', typeof registered?.dispose === 'function')

console.log('\n[3] 注册后能正常 list / get')

const root = mkdtempSync(join(tmpdir(), 'skill-scoped-apply-'))
try {
  const scoped = join(root, '.scoped-skills')
  const skillDir = join(scoped, 'demo-skill')
  mkdirSync(skillDir, { recursive: true })
  writeFileSync(
    join(skillDir, 'SKILL.md'),
    '---\nname: demo-skill\ndescription: 演示技能\n---\n\n正文。\n',
    'utf8',
  )

  const listed = await registered.list({ cwd: root })
  check('list 返回 1 个技能', listed.length === 1, `实际=${listed.length}`)

  const loaded = await registered.get(listed[0])
  check('get 返回正文', typeof loaded?.content === 'string' && loaded.content.length > 0)
  check('provider 字段正确', loaded?.provider === 'skill-scoped')

  console.log('\n[4] dispose 会触发 invalidate')

  registered.dispose()
  check('invalidate 被调用一次', invalidated === 1, `实际=${invalidated}`)

  console.log('\n[5] 无告警')

  check('没有 warn 输出', warnings.length === 0, warnings.join('; '))
} finally {
  rmSync(root, { recursive: true, force: true })
}

console.log(`\n通过 ${passed}，失败 ${failed}`)
process.exit(failed === 0 ? 0 : 1)
