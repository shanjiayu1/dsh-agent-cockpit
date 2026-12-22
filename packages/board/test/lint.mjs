/* lint：用 ESLint 查 client.js 的真实错误（不是风格）。
 *
 * 为什么只开这四条规则：
 *   no-undef       引用未声明的变量 → 运行时 ReferenceError
 *   no-redeclare   同一作用域重复声明 → 后一个静默覆盖前一个（useState 重复调用会多占 hook 槽位）
 *   no-dupe-keys   对象字面量重复键 → 后一个静默覆盖前一个
 *   no-unreachable return 之后的死代码
 *
 * 不开风格类规则（缩进/引号/分号）：这个文件有 2 万行历史代码，风格规则会刷出
 * 上万条噪声，把真错误埋掉。lint 在这里的职责是「找会崩的写法」，不是排版。
 *
 * 为什么优先用本地 eslint，没有才用 npx：
 *   插件目录是 junction 共享的，不想让 node_modules 长在里面被宿主扫描；
 *   但如果本机已有 eslint（全局或 npx 缓存），就直接用，不联网。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(root, 'client.js')

const RULES = JSON.stringify({
  'no-undef': 'error',
  'no-redeclare': 'error',
  'no-dupe-keys': 'error',
  'no-unreachable': 'error'
})

const args = [
  '--no-eslintrc',
  '--env', 'browser,es2022',
  '--parser-options=ecmaVersion:2022',
  '--rule', RULES,
  target
]

/* 依次尝试：本地 node_modules → 全局 → npx 临时。 */
function run(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, encoding: 'utf8', shell: process.platform === 'win32', timeout: 180000 })
  return r
}

const localBin = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'eslint.cmd' : 'eslint')
let result
let how
if (fs.existsSync(localBin)) {
  result = run(localBin, args)
  how = '本地 node_modules'
} else {
  result = run('npx', ['--yes', 'eslint@8', ...args])
  how = 'npx eslint@8'
}

const out = String(result.stdout || '') + String(result.stderr || '')

/* npx 首次会打印下载/弃用警告，过滤掉，只看真正的 lint 结果。 */
const lines = out.split(/\r?\n/).filter((l) => {
  if (!l.trim()) return false
  if (/^npm (warn|notice|error code)/.test(l)) return false
  if (/deprecated|no longer supported|config-array|object-schema/i.test(l)) return false
  return true
})

const problemLine = lines.find((l) => /problems? \(\d+ errors?/.test(l))
const problemCount = problemLine ? Number((problemLine.match(/\((\d+) errors?/) || [])[1]) : 0

if (result.status === 0 && problemCount === 0) {
  console.log('PASS: ESLint 0 错误（no-undef / no-redeclare / no-dupe-keys / no-unreachable，' + how + '）')
  process.exit(0)
}

/* 把报错行原样打出来，方便定位。 */
console.log('FAIL: ESLint 报出 ' + (problemCount || '未知数量') + ' 个错误（' + how + '）')
lines.forEach((l) => console.log('  ' + l))
console.log('')
console.log('这些都是「会崩」的写法，不是风格问题：')
console.log('  no-undef     → 引用未声明变量，运行时 ReferenceError')
console.log('  no-redeclare → 重复声明，后者静默覆盖前者（useState 重复调用会多占 hook 槽位）')
console.log('  no-dupe-keys → 对象重复键，后者覆盖前者')
process.exit(1)
