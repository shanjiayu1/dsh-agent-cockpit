/* 拖脑图只有一套实现：中枢球与空白处共用，且都必须过「球不出框」的钳制。
 * 这里用 vm 跑真实的 beginBrainDrag / startBrainPanDrag / startBrainCoreDrag。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
function method(name, indent = '      ') {
  const a = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(a >= 0, 'missing function ' + name)
  const b = source.indexOf('\n' + indent + '}\n', a)
  assert.ok(b > a, 'missing end of ' + name)
  return source.slice(a, b + indent.length + 3)
}

const listeners = {}
const window_ = {
  addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn) },
  removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((x) => x !== fn) }
}
let clamped = 0
let toggled = 0
const ctx = {
  window: window_,
  clampBrainCoreInside(next) { clamped++; return { x: 11, y: 22, k: next.k } },
  toggleBrainCoreCollapsed() { toggled++ },
  brainView: { x: 0, y: 0, k: 1 },
  coreDrag: { current: null },
  commitBrainView(updater, extra, skipBaseClamp) {
    const next = updater(ctx.brainView)
    assert.equal(skipBaseClamp, true, '拖动必须跳过通用画布钳制，只按球钳制')
    ctx.brainView = extra(next)
    ctx.lastNext = next
  },
  brainRef: { current: { querySelector: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 700 }) }) } }
}
vm.createContext(ctx)
for (const name of ['beginBrainDrag', 'startBrainCoreDrag', 'startBrainPanDrag']) {
  vm.runInContext(method(name), ctx)
}

function pointer(type, x, y, id = 1) {
  const event = {
    button: 0,
    pointerId: id,
    clientX: x,
    clientY: y,
    defaultPrevented: false,
    stopped: false,
    preventDefault() { this.defaultPrevented = true },
    stopPropagation() { this.stopped = true },
    currentTarget: { setPointerCapture() {} }
  }
  for (const fn of listeners[type] || []) fn(event)
  return event
}

/* —— ① 空白处拖动：走同一提交入口，并过球钳制 —— */
ctx.startBrainPanDrag({ button: 0, pointerId: 2, clientX: 100, clientY: 100, preventDefault() {}, stopPropagation() {}, currentTarget: { setPointerCapture() {} } }, 500, 350, 31)
pointer('pointermove', 160, 140, 2)
assert.equal(clamped, 1, '空白处拖动也要按中枢球钳制')
assert.deepEqual(ctx.brainView, { x: 11, y: 22, k: 1 }, '钳制结果必须写回视野')
assert.equal(toggled, 0, '空白处拖动没有收起/展开的副作用')

/* 没拖动的空白处按下，什么也不做（不是点击中枢球）。 */
pointer('pointerup', 100, 100, 2)
assert.equal(toggled, 0, '空白处轻点不该收起中枢球')

/* —— ② 按住中枢球：同一实现 + 点击切换 —— */
ctx.brainView = { x: 0, y: 0, k: 1 }
ctx.startBrainCoreDrag({ button: 0, pointerId: 3, clientX: 10, clientY: 10, preventDefault() {}, stopPropagation() {}, currentTarget: { setPointerCapture() {} } }, 500, 350, 31)
pointer('pointermove', 90, 60, 3)
assert.equal(clamped, 2, '拖球同样走球钳制')
pointer('pointerup', 90, 60, 3)
assert.equal(toggled, 0, '拖动过就不算点击')

ctx.startBrainCoreDrag({ button: 0, pointerId: 4, clientX: 10, clientY: 10, preventDefault() {}, stopPropagation() {}, currentTarget: { setPointerCapture() {} } }, 500, 350, 31)
pointer('pointerup', 10, 10, 4)
assert.equal(toggled, 1, '按住中枢球没移动 = 收起/展开')

/* —— ③ 图形里只允许一条拖动实现：两个入口都调用 beginBrainDrag —— */
const pan = source.slice(source.indexOf('function startBrainPanDrag'), source.indexOf('\n      }\n', source.indexOf('function startBrainPanDrag')))
assert.match(pan, /beginBrainDrag\(event, coreX, coreY, coreRadius, null\)/, '空白处复用共享实现')
const core = source.slice(source.indexOf('function startBrainCoreDrag'), source.indexOf('\n      }\n', source.indexOf('function startBrainCoreDrag')))
assert.match(core, /beginBrainDrag\(event, coreX, coreY, coreRadius, toggleBrainCoreCollapsed\)/, '中枢球复用共享实现')
assert.equal(/coreDrag\.current = start/.test(source), true, '仍用同一个在途标记，不能同时拖两次')

console.log('PASS: 空白处与中枢球共用一套拖动，且都按球边界钳制；轻点行为互不串')