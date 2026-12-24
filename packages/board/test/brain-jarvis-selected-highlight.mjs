/* 已执行任务与工作区定位选中的会话及所属工作区，在贾维斯 3D 核心高亮并优先旋转到正面。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const sel = source.slice(source.indexOf('var jSelectedSid = brainPickSession'), source.indexOf('var jOrbitWorkspaces = []'))
assert.ok(sel.length > 40, '应能定位到选中会话派生段')
assert.match(sel, /var jSelectedSid = brainPickSession \|\| ''/, '选中会话来自 brainPickSession')
assert.match(sel, /sessionWorkspaceId\(jSelObj\) \|\| brainOwner\(jSelObj\)/, '由选中会话反查所属工作区')

const attach = source.slice(source.indexOf('function attachOrbitChat('), source.indexOf('if (Array.isArray(jFullSessions))'))
assert.match(attach, /var lit = !!isRunS \|\| !!isLitS/, '选中态与运行态共用高亮路径')
assert.match(attach, /active: lit/, '对话星光点按高亮态点亮')
assert.match(attach, /if \(lit\) \{\s*targetW\.active = true/, '所属工作区弧段按高亮态点亮')

assert.match(source, /attachOrbitChat\(sidS, sat\.wsId \|\| '', sat\.title \|\| sat\.displayTitle \|\| '', isRunS, sidS === jSelectedSid\)/, '总网可见卫星传入选中标记')
assert.match(source, /if \(jSelectedSid && !jChatSeen\[jSelectedSid\]\)/, '选中的会话被单工作区折叠时也补挂')
assert.match(source, /if \(jSelectedWs && jWsMap\[jSelectedWs\]\) \{\s*jWsMap\[jSelectedWs\]\.active = true\s*jWsMap\[jSelectedWs\]\.selected = true/, '选中的工作区点亮并置 selected 优先转正')
assert.match(source, /if \(prefAutoFocus && firstActWsIdx >= 0 && wsManualHold <= 0\)/, '高亮工作区随自动聚焦转到正面')

// —— 选中态不触发运行态外部射线 ——
assert.match(source, /active: false, running: false, selected: false, sessions: \[\]/, '工作区条目区分 active、running 与 selected')
assert.match(source, /if \(isRunS\) targetW\.running = true/, '只有真正运行的会话才置 running')
assert.match(source, /if \(wsList\[awi\]\.running\) \{\s*activeWsSpans\.push/, '外射飞星弧段只收运行中工作区')
assert.match(source, /var fanRays = ws\.running \? .* : 0/, '外射全息光束扇仅运行中工作区绘制')

console.log('PASS: 已执行任务选中项在贾维斯高亮并优先旋转到正面，且不带运行态外部射线')
