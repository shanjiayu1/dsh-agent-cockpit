/* 隐藏工作区与会话名称（showAllWsAndChats 关闭）时，运行中会话的名称仍要展示。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const draw = source.slice(source.indexOf("hitZones.push({ kind: 'chat'"), source.indexOf('drawOuterOrbits(false)'))
assert.ok(draw.length > 40, '应能定位到会话标签绘制段')

assert.match(draw, /else if \(!prefAllWsChats && ch\.active\)/, '隐藏全部名称时仍为运行中会话保留名称标签')
assert.match(draw, /allWsChatTags\.push\(\{ x: cp\.x, y: cp\.y, z: cp\.z, text: '✦ ' \+ ch\.label, rgb: cRgb, active: true, isChat: true \}\)/, '运行中会话进入标签排布队列')
assert.match(source, /if \(allWsChatTags\.length\) \{/, '标签渲染不再被 showAllWsAndChats 整块拦掉')
assert.doesNotMatch(source, /if \(prefAllWsChats && allWsChatTags\.length\)/, '旧的整块开关已移除')

console.log('PASS: 隐藏工作区与会话名称时仍展示运行中会话名称')
