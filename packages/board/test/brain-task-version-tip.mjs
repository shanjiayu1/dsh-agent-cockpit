/* 待执行行的 tooltip 不显示版本数。
 *
 * 起因：tooltip 里原本写「将执行（最新需求，共 N 版）」，N 是卡片 history
 * 里的需求条数——纯内部计数，用户问「这有什么用」。改成「改过 N 版」后
 * 用户仍明确表示不需要，所以版本数彻底去掉，只留执行时间与真正会执行的那条需求。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 版本数彻底不出现 —— */
assert.doesNotMatch(source, /共 ' \+ reqList\.length \+ ' 版/, '不再写「共 N 版」')
assert.doesNotMatch(source, /改过 ' \+ reqList\.length \+ ' 版/, '也不写「改过 N 版」')
assert.doesNotMatch(source, /reqList\.length > 1/, '不再有「多版才显示」的分支')
assert.doesNotMatch(source, /版）：/, 'tooltip 里不再出现「版」字样')

/* —— ② tooltip 只剩「计划时间 + 将执行 + 正文」 —— */
const tipAt = source.indexOf('var tipText =')
const tip = source.slice(tipAt, source.indexOf('var isFollow =', tipAt))
assert.match(tip, /'计划 ' \+ when \+ String\.fromCharCode\(10\)/, '有执行时间就写计划时间')
assert.match(tip, /\+ '将执行：' \+ String\.fromCharCode\(10\) \+ shownText/, '只写「将执行：」加正文')

/* —— ③ 显示口径仍是「最新一版需求」 —— */
assert.match(source, /var latestReq = reqList\.length \? String\(reqList\[reqList\.length - 1\]\.text \|\| ''\)\.trim\(\) : ''/,
  '取 history 最后一条')
assert.match(source, /var shownText = latestReq \|\| String\(entry\.title \|\| ''\)\.trim\(\) \|\| '未命名卡片'/,
  '列表显示最新需求，没有才退回标题')

console.log('PASS: 待执行 tooltip 不再显示任何版本数，只留计划时间与将执行的需求')