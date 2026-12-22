/* 切走页面再回来，工作台要停在原来的位置。
 *
 * 看板是挂在宿主主栏上的常驻层：用户切到「控制台」之类别的页面时宿主会把
 * 整块看板卸载，组件里所有 useState 都回到初始值。以前「选中的会话、回复
 * 详情开没开、看到第几轮、展开的页签」全丢，回来只剩一张空脑图。
 *
 * 这些是**浏览位置**，必须活过卸载。测试守住四件事：
 *   ① 模块级有 brainBrowseMemory，字段齐全
 *   ② 相关的 useState 初值都从它取（不是写死的 false / ''）
 *   ③ 每次变动都会同步写回它（有对应的 effect）
 *   ④ 「换会话才回到最新一轮」：靠 loadedSession 区分换会话与重新挂载
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 模块级记忆存在且字段齐全 —— */
const block = source.match(/var brainBrowseMemory = \{[\s\S]*?\n    \}/)
assert.ok(block, '应当有模块级 brainBrowseMemory（浏览位置要活过卸载）')
for (const field of ['pick', 'pickSession', 'replyOpen', 'turn', 'tab', 'loadedSession']) {
  assert.ok(new RegExp(field + ':').test(block[0]), 'brainBrowseMemory 必须记 ' + field)
}

/* —— ② 初值都从记忆取 —— */
const inits = [
  ["var _bw = useState(function () { return brainBrowseMemory.pick })", '选中的工作区'],
  ["var _bps = useState(function () { return brainBrowseMemory.pickSession })", '选中的会话'],
  ["var _bro = useState(function () { return brainBrowseMemory.replyOpen })", '回复详情开合'],
  ["var _brsid = useState(function () { return brainBrowseMemory.pickSession })", '回复详情的会话'],
  ["var _bti = useState(function () { return brainBrowseMemory.turn })", '看到第几轮'],
  ["var _bcs = useState(function () { return brainBrowseMemory.tab === 'cards' })", '待执行页签'],
  ["var _bdn = useState(function () { return brainBrowseMemory.tab === 'done' })", '已执行页签'],
  ["var _bpo = useState(function () { return brainBrowseMemory.tab === 'permission' })", '待授权页签'],
  ["var _bio = useState(function () { return brainBrowseMemory.tab === 'ingress' })", '落卡确认页签'],
  ["var _expOpen = useState(function () { return brainBrowseMemory.tab === 'experience' })", '待确认记忆页签']
]
for (const [pattern, label] of inits) {
  assert.ok(source.includes(pattern), label + ' 的初值必须从 brainBrowseMemory 恢复')
}

/* —— ③ 变动时同步写回 —— */
const writeBack = source.match(/useEffect\(function \(\) \{\n\s*if \(brainBrowseMemory\.suspend\) return\n\s*brainBrowseMemory\.pick = [\s\S]*?\}, \[brainPick, brainPickSession, brainReplyOpen, brainTurn\]\)/)
assert.ok(writeBack, '选中态变动必须同步写回 brainBrowseMemory（并且让位期间跳过）')
const tabWrite = source.match(/brainBrowseMemory\.tab = experienceOpen \? 'experience'[\s\S]*?\}, \[experienceOpen, brainCardsOpen, brainDoneOpen, brainPermissionOpen, brainIngressOpen\]\)/)
assert.ok(tabWrite, '页签变动必须同步写回 brainBrowseMemory.tab')

/* —— ④ 换会话才归零，重新挂载不冲掉 —— */
assert.ok(
  source.includes('if (brainBrowseMemory.loadedSession !== replySessionId) {'),
  '要用 loadedSession 区分「换会话」和「组件重新挂上来」'
)
const resetAt = source.indexOf('if (brainBrowseMemory.loadedSession !== replySessionId) {')
const afterReset = source.slice(resetAt, resetAt + 260)
assert.ok(afterReset.includes('setBrainTurn(-1)'), '只有真的换了会话才回到最新一轮')
/* 无条件归零的老写法必须已经消失：setBrainTurn(-1) 只能出现在那个 if 里。 */
const effectStart = source.indexOf('      /* 只在选中会话卡片时保留该会话的引用')
const effectEnd = source.indexOf('var brainRef = useRef(', effectStart)
const effectBody = source.slice(effectStart, effectEnd)
const resets = effectBody.split('\n').filter((line) => /^\s*setBrainTurn\(-1\)\s*$/.test(line))
assert.equal(resets.length, 1, 'setBrainTurn(-1) 只应出现一次（在换会话的 if 里）')
const resetIndex = effectBody.split('\n').findIndex((line) => /^\s*setBrainTurn\(-1\)\s*$/.test(line))
const guardLine = effectBody.split('\n').findIndex((line) => line.includes('brainBrowseMemory.loadedSession !== replySessionId'))
assert.ok(guardLine >= 0 && guardLine < resetIndex, 'setBrainTurn(-1) 必须在「换会话」的判断之后')

/* —— ⑤ 这些状态不许再写死初值（回归保护） —— */
for (const dead of ["var _bps = useState('')", 'var _bro = useState(true)', 'var _bti = useState(-1)']) {
  assert.equal(source.includes(dead), false, '不许再写死初值：' + dead)
}

console.log('PASS: 切走页面再回来，工作台停在原来的会话 / 轮次 / 页签上（浏览位置活过卸载）')
