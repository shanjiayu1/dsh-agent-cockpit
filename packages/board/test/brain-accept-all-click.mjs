/* 「全部接受」点下去必须真的开始提交。
 *
 * 2026-12-06 踩过：renderExperiencePanel 内部又 var 了一次 acceptAllBusy，
 * 遮蔽了组件级那份，setter 写进另一个 state，点了完全没反应。
 * 2026-12-08 又改成「不再二次确认」+ 按钮移到「记忆建议」标题行右侧。
 *
 * 这里用 vm 真跑一遍，锁住：点击 → 状态变 busy → 真的发出了两类请求，
 * 且**没有**任何确认层挡在中间。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* 按钮现在长在 renderMemorySuggestions 里，所以两个函数一起跑。 */
const at = source.indexOf('      function renderExperiencePanel() {')
assert.ok(at > 0, 'missing renderExperiencePanel')
const retAt = source.indexOf("return h('section',{className:'dtb-experience'", at)
const end = source.indexOf('\n      }\n', retAt)
const panelBody = source.slice(at, end + '      }\n'.length)

/* renderMemorySuggestions 是独立函数，按钮就在它里面；
 * acceptAll 也已提升到组件作用域（与它同级），两个都要装进沙箱。 */
const msAt = source.indexOf('      function renderMemorySuggestions(scope) {')
assert.ok(msAt > 0, 'missing renderMemorySuggestions')
const msEnd = source.indexOf('\n      function ', msAt + 10)
const msBody = source.slice(msAt, msEnd > 0 ? msEnd : msAt + 5000)

const accAt = source.indexOf('      function acceptAll() {')
assert.ok(accAt > 0, 'missing acceptAll')
const accEnd = source.indexOf('\n      }\n', accAt)
const accBody = source.slice(accAt, accEnd + '      }\n'.length)
assert.ok(accAt < msAt, 'acceptAll 必须在组件作用域（与 renderMemorySuggestions 同级），不能埋在面板里')

const fnBody = accBody + '\n' + msBody + '\n' + panelBody

/* 极简 state store：模拟「每次渲染重新取值」。 */
const store = { accBusy: false }
const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity) })

const requests = []
const sandbox = {
  h, console, Number, String, Object, Array, Math, JSON, Date, Promise, encodeURIComponent,
  brainBrowseMemory: {}, brainEntryMemory: {},
  experienceData: {
    proposals: [{
      proposal_id: 'P1', state: 'pending', content: '候选正文', applicability: '适用',
      target_workspace_id: 'W1', targets: [{ workspaceId: 'W1', digest: 'D1', related: [] }],
      evidence: [], sessions: []
    }],
    jobs: []
  },
  experienceOpen: true, setExperienceOpen() {},
  experienceScope: '', setExperienceScope() {},
  experienceError: '', setExperienceError() {},
  experienceBusy: false, setExperienceBusy() {},
  experienceDrafts: {}, setExperienceDrafts() {},
  experienceHistory: false, setExperienceHistory() {},
  experienceKey: null, experienceKeyBusy: false, experienceKeyOpen: false, setExperienceKeyOpen() {},
  experienceKeyView: false, setExperienceKeyView() {},
  editingKey: null, editingText: '', newKeyText: '', setEditingKey() {}, setEditingText() {}, setNewKeyText() {},
  memorySuggestions: [{ content: 'A', target: 'key' }, { content: 'B', target: 'key' }],
  memorySuggestionsError: '',
  managedNodes: [], managedWorkspace: () => null,
  stopEvent() {},
  notice: '', setNotice() {},
  refreshExperience: () => Promise.resolve(),
  loadExperienceKey: () => Promise.resolve(),
  hubFetch: (url, opts) => { requests.push(['hub', url, opts]); return Promise.resolve({}) },
  memoryFetch: (url, opts) => { requests.push(['memory', url, opts]); return Promise.resolve({}) },
  proposalInScope: () => true,
  pendingMemoryCount: () => 3,
  scopedMemorySuggestions: () => [{ entry: {}, index: 0 }, { entry: {}, index: 2 }],
  mutateKey() {}, openSession() {}, keyBodyOf: (s) => String(s || ''), keySummaryOf: () => '',
  suggestionWorkspaceId: () => '',
  sourceLabel: () => 'AI 建议', targetLabel: () => 'dsh-my-taskboard',
  renderExperienceKeyBlock: () => null
}
vm.createContext(sandbox)

/* 组件级 state 用 getter 暴露（模拟每次渲染重新读），setter 写 store。
 * 故意不提供 _accAll —— 代码若又 var 一次会立刻抛错。 */
Object.defineProperty(sandbox, 'acceptAllBusy', { get: () => store.accBusy, configurable: true })
sandbox.setAcceptAllBusy = (v) => { store.accBusy = v }

vm.runInContext(fnBody + '\nthis.__panel = renderExperiencePanel', sandbox)

const walk = (n, out = []) => { if (!n || typeof n !== 'object') return out; out.push(n); (n.children || []).forEach((c) => walk(c, out)); return out }

/* —— ① 首次渲染：按钮在「记忆建议」行里，文案带条数 —— */
const tree = sandbox.__panel()
const btn = walk(tree).find((n) => n.props && n.props['aria-label'] === '全部接受记忆建议')
assert.ok(btn, '「记忆建议」行里要有「全部接受」按钮')
assert.match(String(btn.children.join('')), /全部接受 · 2/, '按钮文案跟列表条数走')
assert.equal(typeof btn.props.onClick, 'function', '按钮必须挂了 onClick')

/* —— ② 面板里没有确认层 —— */
const dialogs = walk(tree).filter((n) => n.props && n.props.role === 'alertdialog')
assert.equal(dialogs.length, 0, '不能再有确认弹层')

/* —— ③ 点一下：直接开始提交 —— */
btn.props.onClick()
assert.equal(store.accBusy, true, '点击后立刻进入提交状态（不再等确认）')

/* 等异步链跑完 */
await new Promise((r) => setTimeout(r, 20))

/* —— ④ 两类请求都发出去了 —— */
const memReqs = requests.filter((r) => r[0] === 'memory')
const hubReqs = requests.filter((r) => r[0] === 'hub')
assert.equal(memReqs.length, 1, '记忆建议一次批量提交')
assert.deepEqual(JSON.parse(JSON.stringify(memReqs[0][2].body)), { indices: [1, 3] },
  '序号转成 1-based（index 0→1，index 2→3）')
assert.equal(hubReqs.length, 1, '中枢提案逐条提交')
assert.match(hubReqs[0][1], /\/experience\/proposals\/P1/, '打对提案端点')
assert.equal(hubReqs[0][2].body.action, 'accept', '走 accept 动作')
assert.equal(hubReqs[0][2].body.content, '候选正文', '带上草稿正文')

/* —— ⑤ 结束后 busy 复位 —— */
assert.equal(store.accBusy, false, '提交完要复位 busy')

console.log('PASS: 点「记忆建议」行的全部接受直接提交（无二次确认，两类请求都发出，busy 正常复位）')