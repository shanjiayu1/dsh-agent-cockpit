/* 大屏脑图里的单击 / 双击分工：
 *   单击节点（工作区球、会话卡、折叠卡、会话末梢）→ 回到工作台并选中目标；
 *   双击工作区 → 只收展后续线路，**不**退回工作台。
 *
 * 为什么单击要延迟：双击前浏览器会先派发一次 click。若单击立刻把布局切回
 * 工作台，第二次点击就落在换过布局的画布上，双击永远收不到——表现就是
 * 「双击老是把我弹回工作台」。所以单击挂一个短延迟，双击先把它取消。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① helper：延迟单击 + 取消 —— */
const helperStart = source.indexOf('var BRAIN_NODE_CLICK_DELAY')
assert.ok(helperStart > 0, '缺少单击延迟常量')
const helper = source.slice(helperStart, source.indexOf('useEffect(function () { return function () { cancelBrainNodeClick() } }, [])', helperStart))
assert.match(helper, /var BRAIN_NODE_CLICK_DELAY = \d+/, '延迟必须是个具名常量')
assert.match(helper, /function cancelBrainNodeClick\(\)/, '要能取消挂起的单击')
assert.match(helper, /function brainNodeClick\(action\)/, '单击统一入口')
assert.match(helper, /if \(!brainFullView\) \{[\s\S]{0,200}action\(\)[\s\S]{0,40}return/, '工作台里不必等，立刻执行')
assert.match(helper, /ensureBrainWorkbench\(\)\s*\n\s*action\(\)/, '大屏里先退回工作台再选中')
assert.match(helper, /function brainNodeDoubleClick\(\)/, '双击要能取消单击的延迟动作')
/* 卸载时清掉定时器，避免组件换掉后还触发 setState。 */
assert.match(source, /useEffect\(function \(\) \{ return function \(\) \{ cancelBrainNodeClick\(\) \} \}, \[\]\)/,
  '卸载要清定时器')

/* —— ② 工作区球：单击走 helper，双击先取消单击 —— */
const wsAt = source.indexOf('onClick: function (event) {\n              event.stopPropagation()\n              if (workspaceSkipClick.current)')
assert.ok(wsAt > 0, '找不到工作区球的 onClick')
const wsBlock = source.slice(wsAt, wsAt + 1400)
assert.match(wsBlock, /brainNodeClick\(function \(\) \{/, '工作区单击要回工作台')
assert.match(wsBlock, /setBrainPickSession\(''\)/, '工作区单击要清掉会话选中（看工作区详情）')
assert.match(wsBlock, /brainNodeDoubleClick\(\)/, '双击工作区必须先取消单击延迟')
assert.match(wsBlock, /focusBrainRoot\(/, '双击工作区进入/切换子网图')

/* —— ③ 会话卡：单击回工作台，双击仍打开会话 —— */
const satAt = source.indexOf('onDoubleClick: function (event) {\n              event.stopPropagation()\n              brainNodeDoubleClick()\n              openSession(sat.id)')
assert.ok(satAt > 0, '找不到会话卡的双击处理')
const satBlock = source.slice(Math.max(0, satAt - 700), satAt + 120)
assert.match(satBlock, /brainNodeClick\(function \(\) \{/, '会话卡单击要回工作台')
assert.match(satBlock, /setBrainPickSession\(sat\.id\)/, '会话卡单击要选中那个会话')

/* —— ④ 折叠卡与会话末梢也要走同一入口 —— */
assert.equal((source.match(/brainNodeClick\(function \(\) \{/g) || []).length, 4,
  '工作区 / 会话卡 / 折叠卡 / 会话末梢四处单击都必须走统一入口')
/* 调用处形如「行首缩进 + brainNodeDoubleClick()」，排除定义与注释里的同名字面量。 */
const doubleCalls = source.match(/^\s{10,}brainNodeDoubleClick\(\)$/gm) || []
assert.equal(doubleCalls.length, 3, '工作区 / 会话卡 / 会话末梢三处双击都要取消单击延迟')

/* —— ⑤ 双击不退回：ensureBrainWorkbench 只在 brainNodeClick 的延迟里出现 —— */
const doubleBlocks = source.match(/onDoubleClick: function \(event\) \{[\s\S]{0,900}?\n\s{6,}\},/g) || []
for (const block of doubleBlocks) {
  assert.doesNotMatch(block, /ensureBrainWorkbench\(\)/, '双击路径不能自己退回工作台')
}

console.log('PASS: 大屏脑图单击节点回工作台并选中，双击只收展不退回，且单击延迟会被双击取消')