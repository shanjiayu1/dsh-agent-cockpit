/* 来源页待确认项的「已解决」按钮：走 dismiss 中性收尾，不能当 confirm/reject。
 *
 * 背景：中枢早就有 POST /ingress/pending/:id/dismiss（status=resolved、
 * attribution decided_by='dismissed'、不建卡、不写负面证据），但看板来源页
 * 之前只有「落卡 / 驳回」两个按钮，缺了「已解决」。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 来源页按钮顺序：候选… / 落卡 / 已解决 / 驳回 —— */
const panel = source.slice(source.indexOf("className: 'dtb-pending-actions'"), source.indexOf("className: 'dtb-src-empty'", source.indexOf("className: 'dtb-pending-actions'")))
const atLand = panel.indexOf("'落卡'")
const atResolved = panel.indexOf("'已解决'")
const atReject = panel.indexOf("'驳回'")
assert.ok(atLand >= 0, '有落卡按钮')
assert.ok(atResolved >= 0, '有已解决按钮（之前缺的）')
assert.ok(atReject >= 0, '有驳回按钮')
assert.ok(atLand < atResolved && atResolved < atReject, '按钮顺序：落卡 → 已解决 → 驳回')

/* —— ② 按钮接到 dismiss 动作 —— */
const resolvedBtn = panel.slice(Math.max(0, atResolved - 260), atResolved + 20)
assert.match(resolvedBtn, /resolvePendingRow\(row, 'dismiss', ''\)/, '已解决走 dismiss 动作')
assert.match(resolvedBtn, /不建卡、不算驳回/, '提示说明这是中性收尾')

/* —— ③ resolvePendingRow 把 dismiss 正确路由到中枢 —— */
const fnStart = source.indexOf('      function resolvePendingRow(row, action, projectId, candidate) {')
const fn = source.slice(fnStart, source.indexOf('\n      }\n', fnStart))
assert.match(fn, /action === 'dismiss' \? \{\}/, 'dismiss 用空 body（不写 note，避免被当驳回）')
assert.match(fn, /hubFetch\('\/ingress\/pending\/' \+ row\.id \+ '\/' \+ action/, 'action 直接进路由：dismiss → /dismiss')
assert.match(fn, /action === 'confirm' && result && result\.task/, '只有 confirm 才当建卡成功处理')
assert.match(fn, /action === 'dismiss'\s*\n\s*\? '已标记解决：'/, 'dismiss 的提示是「已标记解决」，不是「已驳回」')

/* —— ④ vm 跑真实函数，确认 dismiss 不会走建卡分支 —— */
function method(name, indent = '      ') {
  const a = source.indexOf(indent + 'function ' + name + '(')
  const b = source.indexOf('\n' + indent + '}\n', a)
  return source.slice(a, b + indent.length + 3)
}
const calls = []
const notices = []
const c = {
  hubFetch: (url, opts) => { calls.push([url, opts]); return Promise.resolve({ ok: true }) },
  loadSources: () => Promise.resolve(),
  hubState: { mode: 'local' },
  sourcesBusy: false,
  setSourcesBusy() {}, setSourcesError() {}, setNotice: (t) => notices.push(t),
  clearPendingFiles() {}, movePendingFiles() {},
  String, Object, Array, Promise
}
vm.createContext(c)
vm.runInContext(method('resolvePendingRow'), c)
const row = { id: 'p1', text: '帮我处理一下' }
c.resolvePendingRow(row, 'dismiss', '')
await new Promise((r) => setTimeout(r, 0))
assert.equal(calls.length, 1, 'dismiss 只发一个请求')
assert.equal(calls[0][0], '/ingress/pending/p1/dismiss', '打到 dismiss 路由')
assert.equal(JSON.stringify(calls[0][1].body), '{}', 'dismiss 的 body 是空的（不写 note）')
assert.ok(notices.some((t) => t.includes('已标记解决')), '提示是已标记解决')
assert.ok(!notices.some((t) => t.includes('已驳回')), ' dismiss 绝不报「已驳回」')

console.log('PASS: 来源页「已解决」按钮已补上，走 dismiss 中性收尾，不建卡也不算驳回')