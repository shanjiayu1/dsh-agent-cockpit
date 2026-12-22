/* 「工作区详情」必须显示已绑信息来源。
 *
 * 曾经的问题：右键菜单能绑信息来源，但详情面板只有任务数 / 对话 / 绑定技能，
 * 绑完看不见结果，等于不知道有没有生效。这里既检查接线，也真的把详情面板
 * 那一段渲染出来，确认清单里是具体的联系人名字，而不是只有一句「已绑定」。
 *
 * 0.97.0：改成与「绑定技能」完全同款——同一行里左边是已绑定来源的文本
 * （名字 + 渠道·类型），右边是「修改 / 绑定」按钮；不再用多行清单。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function slice(from, to) {
  const a = source.indexOf(from)
  assert.ok(a >= 0, 'missing anchor ' + from)
  const b = source.indexOf(to, a)
  assert.ok(b > a, 'missing end anchor ' + to)
  return source.slice(a, b)
}

// —— 详情面板确实读了这个工作区的来源表 ——
const detail = slice('var entry = skillEntryForWorkspace(pickItem.id)', 'var hoverSession = brainHoverSession')
assert.match(detail, /wsSourcesOf\(pickItem\.id\)/, 'the detail panel reads the sources bound to this workspace')
assert.match(detail, /boundSources\.length/, 'the panel branches on whether anything is bound')

// —— 有来源时在同一行列出：名字 + 渠道 · 类型 ——
assert.match(detail, /'已绑信息来源'/, 'the row is labelled 已绑信息来源')
assert.match(detail, /boundSources\.map\(function \(item\)/, 'every bound source gets listed')
assert.match(detail, /item\.name \|\| item\.username/, 'each entry shows the contact or group name')
assert.match(detail, /wsSourceLabel\(item\.source, sourceLabels\)/, 'each entry says which channel the source comes from')
assert.match(detail, /wsSourceKindText\(item\.kind\)/, 'each entry says whether it is a contact, group or official account')
/* 值必须和「修改」按钮同处一行（dtb-brain-alias-row），不再用多行清单。 */
assert.match(detail, /h\('div', \{ className: 'dtb-brain-alias-row' \},\s*\n\s*h\('span', \{\s*\n\s*className: 'dtb-brain-side-value'/,
  'the bound-sources value and the button share one row, like the skill block')
assert.match(detail, /' · ' \+ boundSources\.length \+ ' 个'/, 'the heading counts how many are bound')

// —— 没来源时说清含义，并给一个入口去绑 ——
assert.match(detail, /未绑定：这个工作区目前不接收外部会话的消息。/, 'an empty list explains what it means')
assert.match(detail, /openWsSources\(pickItem\.id, pickItem\.title\)/, 'the detail panel can open the picker for this workspace')
assert.match(detail, /boundSources\.length \? '修改' : '绑定'/, 'the button says what it will do')
assert.doesNotMatch(detail, /fetch\(|setTimeout\(/, 'showing the list never triggers a request')

// —— 样式：长名字省略，不把面板撑宽 ——
assert.match(source, /\.dtb-brain-side-src-name\{[^}]*text-overflow:ellipsis\}/, 'long source names are ellipsised')
assert.match(source, /\.dtb-brain-side-src\{[^}]*display:flex/, 'each source row lays out name and channel')

/* ── 行为：把详情面板那一段真的渲染出来 ──
 * 只做结构断言的话，把 h(...) 写成死字符串也能过；这里用一个最小的 h()
 * 把节点树建出来，直接看清单里到底有没有那个联系人。 */
const ctx = {
  wsSourceKey: (entry) => entry ? String(entry.source || 'wechat') + '\u0000' + String(entry.username || '') : '',
  wsSourceKindText: (kind) => kind === 'group' ? '群聊' : kind === 'official' ? '公众号' : '联系人',
  wsSourceLabel: (s, labels) => s === 'wechat' ? '微信' : s === 'wecom' ? '企业微信' : ((labels && labels[s]) || s)
}
vm.createContext(ctx)
// 把详情里「已绑信息来源」那个 h(...) 表达式抠出来单独求值。
const rowStart = detail.indexOf("h('div', { className: 'dtb-brain-side-block' },\n              h('div', { className: 'dtb-brain-side-label' }, '已绑信息来源'")
assert.ok(rowStart > 0, 'could not locate the sources block')
const rowEnd = detail.indexOf("}, boundSources.length ? '修改' : '绑定')))", rowStart)
assert.ok(rowEnd > rowStart, 'could not locate the end of the sources block')
const block = detail.slice(rowStart, rowEnd + "}, boundSources.length ? '修改' : '绑定')))".length)

function render(blockSource, pickItem, boundSources, sourceLabels) {
  const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false) })
  const openWsSources = () => {}
  const ctx2 = { h, pickItem, boundSources, sourceLabels: sourceLabels || {}, openWsSources, wsSourceKey: ctx.wsSourceKey, wsSourceKindText: ctx.wsSourceKindText, wsSourceLabel: ctx.wsSourceLabel }
  vm.createContext(ctx2)
  vm.runInContext('result = ' + blockSource, ctx2)
  return ctx2.result
}

function texts(node, out) {
  out = out || []
  if (node === null || node === undefined || node === false) return out
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out }
  if (Array.isArray(node)) { node.forEach((n) => texts(n, out)); return out }
  if (node.children) node.children.forEach((c) => texts(c, out))
  return out
}
/* 0.97.0：所有来源被 join 进同一个文本节点，不能再用 flat.includes(确切串)，
 * 要按子串找。 */
function hasText(flat, piece) {
  return flat.some(function (s) { return s.indexOf(piece) >= 0 })
}

// 已绑两个：一个微信群、一个企业微信联系人
{
  const bound = [
    { source: 'wechat', username: 'wxid_a', name: '视频制作群', kind: 'group' },
    { source: 'wecom', username: 'zhangsan', name: '张三', kind: 'contact' }
  ]
  const tree = render(block, { id: 'ws-1', title: '助手' }, bound, {})
  const flat = texts(tree)
  assert.ok(flat.includes('已绑信息来源 · 2 个'), 'the heading counts the bound sources: ' + JSON.stringify(flat))
  assert.ok(hasText(flat, '视频制作群'), 'the group name is listed')
  assert.ok(hasText(flat, '张三'), 'the contact name is listed')
  assert.ok(hasText(flat, '微信 · 群聊'), 'the group row says 微信 · 群聊')
  assert.ok(hasText(flat, '企业微信 · 联系人'), 'the contact row says 企业微信 · 联系人')
  assert.ok(flat.includes('修改'), 'the button offers to adjust an existing binding')
  assert.ok(!hasText(flat, '未绑定：这个工作区目前不接收外部会话的消息。'), 'a bound workspace does not show the empty state')
}

// 未绑：给出空状态和绑定入口
{
  const tree = render(block, { id: 'ws-2', title: '科研' }, [], {})
  const flat = texts(tree)
  assert.ok(hasText(flat, '未绑定：这个工作区目前不接收外部会话的消息。'), 'an unbound workspace explains the empty state')
  assert.ok(flat.includes('绑定'), 'an unbound workspace offers to bind')
  assert.ok(!flat.includes('已绑信息来源 · 0 个'), 'the count is not shown when nothing is bound')
}

// 名字缺失时用 username 兜底，不出现空白行
{
  const tree = render(block, { id: 'ws-3', title: 'x' }, [{ source: 'wechat', username: 'wxid_only', name: '', kind: 'contact' }], {})
  const flat = texts(tree)
  assert.ok(hasText(flat, 'wxid_only'), 'a source without a name falls back to its username')
}

console.log('PASS: 工作区详情显示已绑信息来源——逐条列出名字与渠道类型，未绑时给出说明与入口')
