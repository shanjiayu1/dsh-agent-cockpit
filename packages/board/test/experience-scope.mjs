/* 工作区「待确认记忆」按钮：只显示该工作区的待确认项，且确认/拒绝仍按
 * 队列原始序号走（筛选不能重新编号，否则会动到别人的建议）。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
function method(name, indent = '      ') {
  const a = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(a >= 0, 'missing ' + name)
  const b = source.indexOf('\n' + indent + '}\n', a)
  assert.ok(b > a, 'unterminated ' + name)
  return source.slice(a, b + indent.length + 3)
}
const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity).filter(c => c !== null && c !== false && c !== undefined) })
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : (node && node.children ? node.children.map(text).join(' ') : '')

const c = {
  h, Promise, experienceHistory: false, experienceBusy: false, experienceScope: '',
  experienceData: { proposals: [] }, memorySuggestions: [], memorySuggestionsError: '',
  managedNodes: [
    { workspaceId: 'wsA', title: '工作区 A', path: 'C:\\work\\a' },
    { workspaceId: 'wsB', title: '工作区 B', path: 'C:\\work\\b', previousPaths: ['C:\\work\\b-old'] },
  ],
  brainKey: value => String(value || '').replace(/[\\/]+$/, '').toLowerCase(),
  brainAliasKey: value => String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(),
  managedWorkspace: id => c.managedNodes.find(n => n.workspaceId === id) || null,
  setExperienceBusy() {}, setExperienceError() {}, refreshExperience: () => Promise.resolve(),
  /* 「全部接受」按钮现在长在「记忆建议」标题行里，渲染时会读这几个。 */
  acceptAllBusy: false, setAcceptAllBusy() {}, acceptAll() {},
  calls: [],
  memoryFetch: (path, options) => { c.calls.push({ path, body: options.body }); return Promise.resolve({}) }
}
vm.createContext(c)
vm.runInContext([
  method('keyBodyOf'), method('keySummaryOf'),
  method('proposalInScope'), method('suggestionWorkspaceId'),
  method('scopedMemorySuggestions'), method('pendingMemoryCount'), method('renderMemorySuggestions')
].join('\n'), c)

// —— 归属判定：workspaceId / targetWorkspaceId / 仅 cwd 三种都要认 ——
c.memorySuggestions = [
  { content: 'A 直接带 workspaceId', workspaceId: 'wsA' },
  { content: 'B 只有 targetWorkspaceId', targetWorkspaceId: 'wsB' },
  { content: 'A 只有 cwd', cwd: 'C:\\work\\a\\src' },
  { content: 'B 旧路径 cwd', cwd: 'C:\\work\\b-old' },
  { content: '无归属', cwd: 'C:\\elsewhere' },
  { content: '完全没信息' },
]
assert.equal(JSON.stringify(c.scopedMemorySuggestions('wsA').map(r => r.index)), JSON.stringify([0, 2]), '工作区 A 只拿到自己的两条')
assert.equal(JSON.stringify(c.scopedMemorySuggestions('wsB').map(r => r.index)), JSON.stringify([1, 3]), '旧路径 cwd 仍算 B 的')
assert.equal(c.scopedMemorySuggestions('').length, 6, '不传 scope 时是全部')
assert.equal(c.pendingMemoryCount('wsA'), 2)
assert.equal(c.pendingMemoryCount(''), 6)

// —— 中枢提案：来源、目标、核对时改过的目标都算本工作区 ——
c.experienceData = { proposals: [
  { proposal_id: 'p1', state: 'pending', source_workspace_id: 'wsA', target_workspace_id: 'wsA' },
  { proposal_id: 'p2', state: 'pending', source_workspace_id: 'wsA', target_workspace_id: 'wsB' },
  { proposal_id: 'p3', state: 'pending', source_workspace_id: 'wsB', target_workspace_id: 'wsB', review: { targetWorkspaceId: 'wsA' } },
  { proposal_id: 'p4', state: 'accepted', source_workspace_id: 'wsA', target_workspace_id: 'wsA' },
  { proposal_id: 'p5', state: 'pending', source_workspace_id: 'wsB', target_workspace_id: 'wsB' },
] }
assert.equal(c.pendingMemoryCount('wsA'), 2 + 3, 'A：2 条建议 + 3 条提案（来源 A、目标 A、以及核对时改到 A 的）')
/* p2 来源 A、目标 B，两边都该看到它：来源方要能追自己的候选，目标方要能核对写入。 */
assert.equal(c.pendingMemoryCount('wsB'), 2 + 3, 'B：2 条建议 + 3 条提案（含来源 A 但目标 B 的那条）')
assert.equal(c.pendingMemoryCount(''), 6 + 4, '全部 = 全部建议 + 全部待确认提案（不含已处理）')
assert.ok(!c.scopedMemorySuggestions('wsA').some(r => r.entry.content === '无归属'), '无归属的建议不会串进 A')

// —— 渲染：只画筛出来的，按钮仍按原始序号提交 ——
c.experienceScope = 'wsA'
let tree = c.renderMemorySuggestions('wsA')
let cards = tree.children.filter(n => n && n.tag === 'article')
assert.equal(cards.length, 2, '面板只渲染 A 的两条')
assert.ok(text(tree).includes('记忆建议 · 2'), '标题数字跟着筛选走')
assert.ok(!text(tree).includes('B 只有 targetWorkspaceId'), 'B 的建议不出现在 A 的面板里')
const approve = (card) => card.children.find(n => n && n.props && n.props.className === 'dtb-exp-actions')
  .children.find(b => text(b) === '确认写入').props.onClick
approve(cards[0])(); await new Promise(r => setTimeout(r, 0))
assert.equal(JSON.stringify(c.calls.at(-1)), JSON.stringify({ path: '/suggestions/approve', body: { indices: [1] } }), 'A 的第一条是队列第 1 条')
approve(cards[1])(); await new Promise(r => setTimeout(r, 0))
assert.equal(JSON.stringify(c.calls.at(-1)), JSON.stringify({ path: '/suggestions/approve', body: { indices: [3] } }), '筛掉 B 之后仍是队列第 3 条，不会错位')

// —— 该工作区没有待确认项时明确说出来，而不是显示别人的 ——
c.memorySuggestions = [{ content: '只在 B', workspaceId: 'wsB' }]
c.experienceData = { proposals: [] }
assert.equal(c.renderMemorySuggestions('wsA'), null, '没有本工作区的建议就不渲染区块')

// —— 折叠标题用 [summary:…]，正文剥掉标记（2026-11-26）——
// 自动推送的建议入库形态是 `[日期] [src:] [summary:…]\n正文`；面板若直接拿
// 第一行当标题，会把 [summary:…] 标签原样露出来。
c.memorySuggestions = [{
  content: '[2026-11-26] [src:53343f43] [summary:迁移三铁律：ISO/多帧 zstd/attach 顺序]\n正文：迁移一律走 dsh-migrate.mjs，dry-run 后加 --apply。',
  workspaceId: 'wsA',
}]
c.experienceData = { proposals: [] }
const withSummary = c.renderMemorySuggestions('wsA')
const details = withSummary.children.filter(n => n && n.tag === 'article')[0]
  .children.find(n => n && (n.tag === 'details' || n.tag === 'p'))
const summaryText = details.tag === 'details' ? text(details.children[0]) : text(details)
assert.ok(summaryText.includes('迁移三铁律'), '折叠标题用 [summary:…] 的内容')
assert.ok(!summaryText.includes('[summary:'), '标题里不能露出标签')
const fullText = text(withSummary)
assert.ok(!fullText.includes('[summary:'), '整块都不得出现 [summary: 标签')
assert.ok(!fullText.includes('[src:'), '整块都不得出现 [src: 标签')
assert.ok(fullText.includes('dry-run 后加 --apply'), '展开正文是剥过标记的原始正文')

console.log('PASS: 工作区待确认记忆按 workspaceId/targetWorkspaceId/cwd 归属筛选，提案含来源与改后目标，确认序号保持队列原始位置；折叠标题取 [summary:…]、正文剥标记')
