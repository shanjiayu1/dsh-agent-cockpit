/* 编码护栏：源码与文档里不许新增乱码、不许有 BOM。
 *
 * 真机事故（各发生过一次以上）：
 *   ① BRAIN-UI-CHANGES.md 被 PowerShell 按 GBK 读、再按 UTF-8 写回，
 *      476 行中文变成「鎵惧埌銆屾敼浜嗗畬鍏ㄦ病鏁堟灉」这类乱码。这些行的
 *      原始字节已经丢失（行尾塌成 `?`），**不可逆**，只能冻结、不能修
 *      —— 试过整行 GBK→UTF-8 还原，会把 129KB 文档压到 50KB，信息丢一半。
 *   ② client.js / package.json 曾带 UTF-8 BOM，DSH 读 profile 时
 *      JSON.parse 抛 Unexpected token '\ufeff'，启动即崩。
 *
 * 本护栏管三件事：
 *   - 全仓库零 BOM、零 U+FFFD；
 *   - 乱码行数不得超过冻结基线（允许变少，不允许新增）。
 *
 * 判据说明：UTF-8 三字节被当成 GBK 双字节读，会产出大量「锛銆鈥涓鏄」这类
 * 正常中文里几乎不用的字。这里用「在干净源码中从不出现的字」建集合，
 * 并要求一行命中 ≥3 个才算乱码行 —— 实测对干净代码零误报。
 */
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/* 只在 GBK 误解码里出现的字（码点，避免本文件源码里出现这些字面量）。 */
const SUSPICIOUS_CODES = [
  0x951b, 0x6d93, 0x9286, 0x7d1d, 0x9359, 0x5c7d, 0x7487, 0x9428, 0x9352,
  0x5c7e, 0x934f, 0x93cd, 0x6d63, 0x6b91, 0x7039, 0x5c7c, 0x935a, 0x5d85,
  0x6d60, 0x5bb8, 0x7d30, 0x7b09, 0x6769, 0x6fb6, 0x4f78, 0x93c9, 0x7af4,
  0x93c0, 0x9366, 0x93c2, 0x93b5, 0x9225, 0x9544, 0x5f4a, 0x6fb3, 0x9589,
  0x958b, 0x6dda, 0x5f02, 0x9f0e, 0x9393, 0x93a4, 0x9426, 0x9670, 0x93c0,
  0x5f27, 0x7f02, 0x7ee0, 0x7f07, 0x7f0e, 0x94a9
]
const SUSPICIOUS = new Set(SUSPICIOUS_CODES)
/* 一行命中这么多个可疑字才算乱码（正常中文偶尔会撞上一两个）。 */
const MIN_HITS_PER_LINE = 3

function mojibakeLines(text) {
  let n = 0
  for (const line of text.split(/\r?\n/)) {
    /* 例外：文档里为了说明「什么是乱码」而故意引用一段样本。
     * 这类行带 mojibake-sample 标记，跳过不计数。 */
    if (line.includes('mojibake-sample')) continue
    let hits = 0
    for (const ch of line) {
      if (SUSPICIOUS.has(ch.codePointAt(0))) {
        if (++hits >= MIN_HITS_PER_LINE) { n++; break }
      }
    }
  }
  return n
}

/* 历史遗留乱码基线：只能变小，不能变大。
 * BRAIN-UI-CHANGES.md 的 0.37.x 段落是当年被 GBK 往返写坏的，原始字节已丢失，
 * 无法还原，只能冻结。改小之后请同步下调这个数字。 */
const MOJIBAKE_BASELINE = {
  'BRAIN-UI-CHANGES.md': 536
}

const TARGETS = /\.(js|mjs|json|md|css|yml|yaml)$/i
const SKIP_DIRS = /^(node_modules|\.git|_backup.*|shots)$/
const SKIP_FILES = /^(_probe|.*\.bak-)/i
/* 本文件自己维护可疑字码点表，会被自己的判据命中，必须跳过。 */
const SELF = path.relative(root, fileURLToPath(import.meta.url))

const files = []
function walk(dir, depth) {
  if (depth > 3) return
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (!SKIP_DIRS.test(e.name)) walk(p, depth + 1)
    } else if (e.isFile() && TARGETS.test(e.name) && !SKIP_FILES.test(e.name)) {
      const rel = path.relative(root, p)
      if (rel !== SELF) files.push(p)
    }
  }
}
walk(root, 0)

assert.ok(files.length > 20, '扫描到的文件太少（' + files.length + '），护栏可能没生效')

const bom = []
const replacement = []
const mojibake = []

for (const p of files) {
  const rel = path.relative(root, p)
  const buf = fs.readFileSync(p)

  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) bom.push(rel)

  const text = buf.toString('utf8')

  /* U+FFFD：文件已被写坏，原文永久丢失。
   * 例外：作为正则字面量 /<FFFD>/ 用来「检测」乱码是合法的。 */
  const bad = (text.match(/\uFFFD/g) || []).length
  if (bad) {
    const allowed = (text.match(/\/\uFFFD\/g|\\uFFFD/g) || []).length
    if (bad > allowed) replacement.push({ rel, bad: bad - allowed })
  }

  const count = mojibakeLines(text)
  if (count) mojibake.push({ rel, count })
}

assert.deepEqual(
  bom,
  [],
  '这些文件带 UTF-8 BOM，DSH 读 profile/存储时会 JSON.parse 失败：\n  ' +
    bom.join('\n  ') +
    '\n  修法：fs.writeFileSync(p, buf.slice(3)) 去 BOM，' +
    '或用 [System.IO.File]::WriteAllText + UTF8Encoding($false)。'
)

assert.deepEqual(
  replacement,
  [],
  '这些文件含 U+FFFD 替换符（原文已被写坏、不可恢复）：\n  ' +
    replacement.map((x) => x.rel + '（' + x.bad + ' 处）').join('\n  ') +
    '\n  铁律：改含中文的文件只用 edit / write 工具，禁止 PowerShell Get-Content/Set-Content 往返读写。'
)

const grown = []
for (const m of mojibake) {
  const base = MOJIBAKE_BASELINE[m.rel] || 0
  if (m.count > base) grown.push({ rel: m.rel, count: m.count, base, delta: m.count - base })
}
assert.deepEqual(
  grown,
  [],
  '这些文件新增了 GBK 误解码乱码（本次改动的文件被按 GBK 读写过）：\n  ' +
    grown.map((x) => x.rel + '：' + x.base + ' → ' + x.count + '（新增 ' + x.delta + ' 行）').join('\n  ') +
    '\n  铁律：改含中文的文件只用 edit / write 工具；' +
    '用 PowerShell 写文件必须 [System.IO.File]::WriteAllText + UTF8Encoding($false)。'
)

const shrank = mojibake.filter((m) => MOJIBAKE_BASELINE[m.rel] && m.count < MOJIBAKE_BASELINE[m.rel])
const totalBad = mojibake.reduce((n, m) => n + m.count, 0)
const totalBase = Object.values(MOJIBAKE_BASELINE).reduce((n, v) => n + v, 0)

console.log(
  'PASS: ' + files.length + ' 个文件无 BOM、无 U+FFFD；' +
    '历史乱码 ' + totalBad + ' 行（基线 ' + totalBase + '，未新增）'
)
if (shrank.length) {
  console.log('  提示：以下文件乱码变少了，请下调 MOJIBAKE_BASELINE：')
  shrank.forEach((m) => console.log('    ' + m.rel + '：' + MOJIBAKE_BASELINE[m.rel] + ' → ' + m.count))
}
