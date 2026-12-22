/* 发布同步护栏：package.json 版本、变更日志顶部版本、client.js 内容三者必须同步。
 *
 * 为什么需要它：这条规则**早就写在 key 记忆里**（2026-11-29 junction 条目
 * 「每次改完在 BRAIN-UI-CHANGES.md 记版本并在 package.json 同步升版，便于
 * 判断谁覆盖了谁」），但一直没有护栏 —— 按 /correct 的口径，规则在、却没东西
 * 守，就是「会重复犯」的错。这个仓库是 junction 共享文件，版本号是判断
 * 「谁覆盖了谁」的唯一线索，丢了就没法追溯。
 *
 * 三件事：
 *   ① package.json 的 version 必须等于 BRAIN-UI-CHANGES.md 顶部最新一节；
 *   ② client.js 的内容指纹必须与 .release-stamp.json 记录的一致；
 *   ③ 只要 client.js 变了，version 就必须跟着变（这才是「改完必须升版」）。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')

const pkg = JSON.parse(read('package.json'))
const version = pkg.version
const changelog = read('BRAIN-UI-CHANGES.md')
const clientText = read('client.js')

/* —— ① 变更日志顶部版本 = package.json 版本 —— */
const headings = changelog.split(/\r?\n/).filter((l) => /^##\s+\d+\.\d+\.\d+/.test(l))
assert.ok(headings.length > 0, 'BRAIN-UI-CHANGES.md 里找不到形如 "## 1.2.3" 的版本节')
const topVersion = (headings[0].match(/^##\s+(\d+\.\d+\.\d+)/) || [])[1]

assert.equal(
  topVersion,
  version,
  '变更日志顶部版本与 package.json 不一致：\n' +
    '  BRAIN-UI-CHANGES.md 顶部：' + topVersion + '\n' +
    '  package.json          ：' + version + '\n' +
    '  改完代码必须两边一起改：在日志顶部加一节，并把 package.json 的 version 升到同一个号。'
)

/* —— ② client.js 指纹 —— */
const hash = crypto.createHash('sha256').update(clientText).digest('hex').slice(0, 16)
const stampPath = path.join(root, '.release-stamp.json')
const stamp = fs.existsSync(stampPath) ? JSON.parse(fs.readFileSync(stampPath, 'utf8')) : null

if (!stamp) {
  console.log('SKIP: 没有 .release-stamp.json（首次建立），本次跳过指纹比对')
  console.log('  当前 client.js 指纹：' + hash + '  版本：' + version)
  process.exit(0)
}

/* —— ③ 内容变了但版本没变 = 漏了升版 —— */
if (stamp.clientHash !== hash && stamp.version === version) {
  assert.fail(
    'client.js 内容变了，但 package.json 的 version 还是 ' + version + '（没有升版）。\n' +
      '  上次记录：' + stamp.version + '  指纹 ' + stamp.clientHash + '\n' +
      '  现在    ：' + version + '  指纹 ' + hash + '\n' +
      '  铁律：改完 client.js 必须 ① 升 package.json 版本 ② 在 BRAIN-UI-CHANGES.md 顶部加一节。\n' +
      '  这是 junction 共享文件，版本号是判断「谁覆盖了谁」的唯一线索。'
  )
}

/* —— 版本变了但内容没变，通常是只改了日志，允许 —— */
if (stamp.clientHash !== hash) {
  console.log('  提示：client.js 指纹已变化（' + stamp.clientHash + ' → ' + hash + '），版本 ' +
    stamp.version + ' → ' + version + '，符合预期')
}

console.log('PASS: 版本同步 —— package.json=' + version + '，日志顶部=' + topVersion + '，client.js 指纹=' + hash)
