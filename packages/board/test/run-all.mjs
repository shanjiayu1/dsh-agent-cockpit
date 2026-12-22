/* 统一的测试入口：node test/run-all.mjs
 *
 * 为什么要有这个文件：95 个测试以前只能靠「在会话里记住一条 PowerShell 单行命令」
 * 来跑，仓库里没有任何可执行入口。新来的 agent 看不到那条命令，就会只跑自己改到
 * 的那一个测试文件，或者干脆不跑 —— 于是同一类错误反复回到仓库里。
 *
 * 约定：
 *   node test/run-all.mjs            跑全部（含 lint）
 *   node test/run-all.mjs chain      只跑文件名含 chain 的
 *   node test/run-all.mjs --no-lint  跳过 lint（只想快速验某个改动时）
 *   node test/run-all.mjs --list     列出全部测试
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const testDir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(testDir, '..')
const args = process.argv.slice(2)

/* lint.mjs 也在 test/ 里，但它要起 npx（首次可能联网下载 eslint），
 * 所以默认跑，但可以用 --no-lint 跳过；按名字过滤时不强制带上它。 */
const LINT = 'lint.mjs'
const wantLint = !args.includes('--no-lint')

const files = fs
  .readdirSync(testDir)
  .filter((f) => f.endsWith('.mjs') && f !== 'run-all.mjs' && !f.startsWith('_'))
  .sort()

if (args.includes('--list')) {
  files.forEach((f) => console.log(f))
  console.log('\n共 ' + files.length + ' 个测试' + (wantLint ? '（含 lint）' : ''))
  process.exit(0)
}

const filters = args.filter((a) => !a.startsWith('--'))
let selected = filters.length ? files.filter((f) => filters.some((k) => f.includes(k))) : files
/* 按名字过滤时不要把 lint 硬塞进来（跑单个测试要快）；全量跑时才带上。 */
if (!wantLint && !filters.length) selected = selected.filter((f) => f !== LINT)
if (!filters.length && wantLint && !selected.includes(LINT)) selected = [LINT, ...selected]

if (!selected.length) {
  console.error('没有匹配的测试：' + filters.join(' '))
  process.exit(1)
}

let pass = 0
const failures = []
const started = Date.now()

for (const f of selected) {
  const r = spawnSync(process.execPath, [path.join(testDir, f)], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120000
  })
  if (r.status === 0) {
    pass++
  } else {
    const out = String(r.stdout || '') + String(r.stderr || '')
    const firstError =
      out.split(/\r?\n/).find((l) => /AssertionError|Error:|missing rule|不配平|缺失/.test(l)) || out.slice(0, 200)
    failures.push({ f, detail: firstError.trim().slice(0, 200) })
    console.log('FAIL  ' + f)
  }
}

const elapsed = ((Date.now() - started) / 1000).toFixed(1)
console.log('')
console.log('通过 ' + pass + ' / 共 ' + selected.length + '（' + elapsed + 's）')

if (failures.length) {
  console.log('')
  console.log('失败清单：')
  failures.forEach((x) => console.log('  ' + x.f + '\n      ' + x.detail))
  process.exit(1)
}
