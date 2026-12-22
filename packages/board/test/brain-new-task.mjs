/* 大脑页「新建任务」对话框：粘贴附件、Enter 创建并运行、Ctrl+Enter 换行，
 * 以及附件从对话框暂存键迁到卡片键、失败时不丢附件。 */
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
function find(node, test) {
  if (!node || typeof node !== 'object') return null
  if (test(node)) return node
  for (const child of node.children || []) {
    const hit = find(child, test)
    if (hit) return hit
  }
  return null
}
function findAll(node, test, out = []) {
  if (!node || typeof node !== 'object') return out
  if (test(node)) out.push(node)
  for (const child of node.children || []) findAll(child, test, out)
  return out
}

function fixture() {
  const log = []
  const files = {}
  const c = {
    h, Promise, requestAnimationFrame: fn => fn(),
    presets: [{ id: 'p1', name: '默认' }], ACP_PRESET_ID: 'acp', modelGroups: [{ id: 'g', name: 'G', models: [{ id: 'm', name: 'M' }] }], acpAgents: [],
    brainNewTask: { workspaceId: 'ws', workspaceTitle: '工作区', text: '', mode: '', model: '', agent: '', busy: false, error: '' },
    setBrainNewTask: value => { c.brainNewTask = typeof value === 'function' ? value(c.brainNewTask) : value; log.push('state') },
    setNotice: value => log.push('notice:' + value),
    stopEvent: () => {},
    pendingFilesRef: { current: files },
    pendingFor: key => (Array.isArray(files[key]) ? files[key] : []),
    addPendingFiles: (key, incoming) => { files[key] = (files[key] || []).concat(incoming); log.push('add:' + key) },
    removePendingFile: () => {}, clearPendingFiles: key => { delete files[key]; log.push('clear:' + key) },
    movePendingFiles: (from, to) => { if (files[from]) { files[to] = (files[to] || []).concat(files[from]); delete files[from]; log.push('move:' + from + '>' + to) } },
    clipboardPayload: event => ({ files: event.files || [], blocked: !!event.blocked }),
    insertLineBreak: (event, value, apply) => { apply(String(value) + '\n') ; log.push('newline') },
    renderPendingFiles: (key, disabled) => h('div', { className: 'pending:' + key, 'data-disabled': String(!!disabled) }),
    renderAttachButton: key => h('label', { className: 'attach:' + key }),
    commit: fn => { c.committed = fn; log.push('commit') },
    /* 别的会话往共享的 client.js 里加了这两个辅助函数，渲染时要能拿到桩。 */
    splitModelValue: value => {
      const raw = String(value || '')
      const at = raw.indexOf('|')
      return at < 0 ? { provider: '', id: raw } : { provider: raw.slice(0, at), id: raw.slice(at + 1) }
    },
    modelLabel: value => String(value || '') || '默认模型',
    EFFORT_FALLBACK: [],
    effortChoicesFor: () => [],
    effortLabel: () => '模型默认',
    defaultEffortFor: () => '',
    addCard: () => ({}), patchCard: () => ({}), removeCard: () => ({}),
    lastCardInColumn: () => ({ id: 'card-1' }), findCardById: id => ({ id }),
    launchCard: card => log.push('launch:' + card.id),
    hubState: { mode: 'local', tasks: {} }, hubFlushWrites: () => Promise.resolve(),
    useRef: v => ({ current: v })
  }
  vm.createContext(c)
  vm.runInContext(method('renderBrainNewTask') + '\n' + method('submitBrainNewTask'), c)
  return { c, files, log }
}

// —— 渲染：粘贴 / 键位 / 附件按钮都挂在输入框和操作行上 ——
let f = fixture()
let tree = f.c.renderBrainNewTask()
let area = find(tree, n => n.tag === 'textarea')
assert.ok(area, 'dialog renders a textarea')
assert.equal(typeof area.props.onPaste, 'function', 'textarea accepts pasted files')
assert.equal(typeof area.props.onKeyDown, 'function', 'textarea handles Enter / Ctrl+Enter')
assert.ok(String(area.props.placeholder).includes('Ctrl+Enter'), 'placeholder documents the keymap')
assert.ok(find(tree, n => n.tag === 'label' && n.props.className === 'attach:newtask'), 'dialog has an attach button')

// 拖文件进来也算附件
let dropped = 0
tree.props.onDragOver({ dataTransfer: { types: ['Files'] }, preventDefault: () => { dropped++ }, stopPropagation: () => {} })
assert.equal(dropped, 1, 'file drag is accepted over the dialog')
tree.props.onDragOver({ dataTransfer: { types: ['text/plain'] }, preventDefault: () => assert.fail('text drag must keep native behaviour'), stopPropagation: () => {} })
tree.props.onDrop({ dataTransfer: { files: [{ name: 'b.txt', size: 5 }] }, preventDefault: () => {}, stopPropagation: () => {} })
assert.equal(f.files.newtask.length, 1, 'dropped file lands on the dialog key')
assert.equal(f.files.newtask[0].name, 'b.txt')
f.files.newtask = []

// 粘贴图片：落到对话框自己的暂存键上，而不是看板的 'new'
let pasted = 0
area.props.onPaste({ preventDefault: () => { pasted++ }, files: [{ name: 'a.png', size: 10 }] })
assert.equal(pasted, 1, 'paste of real files is consumed')
assert.equal(f.files.newtask.length, 1, 'pasted file lands on the dialog key')
assert.equal(f.files.new, undefined, 'dialog paste does not leak into the board add box')
area.props.onPaste({ preventDefault: () => assert.fail('blocked clipboard must not be consumed'), files: [], blocked: true })
assert.ok(f.log.some(entry => entry.startsWith('notice:')), 'blocked clipboard explains itself')

// Ctrl+Enter 换行，Enter 创建并运行
let prevented = 0
f.c.brainNewTask.text = '第一行'
area.props.onKeyDown({ key: 'Enter', ctrlKey: true, preventDefault: () => { prevented++ } })
assert.ok(f.log.includes('newline'), 'Ctrl+Enter inserts a line break instead of submitting')
assert.equal(f.c.brainNewTask.text, '第一行\n')
area.props.onKeyDown({ key: 'Enter', shiftKey: true, preventDefault: () => assert.fail('Shift+Enter keeps native newline') })
assert.ok(!f.log.includes('launch:card-1'), 'Shift+Enter does not submit')
area.props.onKeyDown({ key: 'Enter', preventDefault: () => { prevented++ } })
assert.ok(f.log.includes('launch:card-1'), 'Enter creates and runs the task')
assert.ok(f.log.includes('move:newtask>card-1'), 'attachments follow the new card')
assert.equal(f.files.newtask, undefined, 'dialog key is drained after a successful launch')
assert.equal(f.c.brainNewTask, null, 'dialog closes on success')

// —— 只贴附件不写字：标题取附件名，不产生空白卡 ——
f = fixture()
f.files.newtask = [{ name: '需求.pdf', size: 10 }]
f.c.submitBrainNewTask()
assert.equal(f.c.brainNewTask, null, 'attachment-only submission succeeds')
assert.ok(f.log.includes('launch:card-1'))

// —— 空对话框不发请求 ——
f = fixture()
f.c.submitBrainNewTask()
assert.ok(!f.log.includes('launch:card-1'), 'empty dialog does not create a card')
assert.equal(f.c.brainNewTask.error, '请先填写任务内容')

// —— 中枢拒收时卡片回滚，附件留在对话框里 ——
f = fixture()
f.c.hubState = { mode: 'hub', tasks: {} }
f.files.newtask = [{ name: 'a.png', size: 10 }]
f.c.brainNewTask.text = '有附件的任务'
f.c.submitBrainNewTask()
await new Promise(resolve => setTimeout(resolve, 780))
assert.ok(!f.log.includes('launch:card-1'), 'rejected card never launches')
assert.equal(f.files.newtask.length, 1, 'attachments stay in the dialog after a rollback')
assert.ok(f.c.brainNewTask.error.includes('创建失败'), 'rollback reports the failure')

console.log('PASS: 新建任务对话框可粘贴图片/文件（含仅附件提交、阻塞剪贴板提示）、Enter 创建并运行、Ctrl+Enter 换行、附件随卡迁移与失败回滚')
