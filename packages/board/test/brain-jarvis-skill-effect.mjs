/* 贾维斯技能轨：多路径命中检测 + 12 秒余韵 + 转正/脉冲/向心光点流运行特效。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function slice(from, to) {
  const at = source.indexOf(from)
  assert.ok(at >= 0, 'missing anchor ' + from)
  const end = source.indexOf(to, at)
  assert.ok(end > at, 'missing end anchor ' + to)
  return source.slice(at, end)
}

// —— 命中检测：覆盖 DSH 实际注入方式 ——
const detect = slice('function markSkillHit(rawText, tName, sid, sink)', 'var jActiveToolMap =')
for (const [label, needle] of [
  ['SKILL.md 路径', 'SKILL\\.md/gi'],
  ['<skill_content> 注入块', '<skill_content[^>]*\\bname='],
  ['Base directory 行', 'Base directory for this skill:'],
  ['/斜杠命令', '(?:^|\\s)\\/([A-Za-z0-9_.-]{2,40})'],
  ['skill 工具参数', '/^skill$/i']
]) {
  assert.ok(detect.includes(needle), label)
}
assert.match(source, /markSkillHit\(raw, tName, run\.sid\)/, '工具调用走新检测')
assert.match(source, /markSkillHit\(uTxt, '', run\.sid\)/, '用户消息走新检测')

// —— 余韵：避免 900ms 采样漏掉瞬时调用 ——
assert.match(source, /var jarvisSkillGlowRef = useRef\(\{\}\)/, '技能命中余韵状态')
assert.match(source, /jarvisSkillGlowRef\.current\[skLow\] = \{ at: jSkillNow, sid: jActiveSkills\[skLow\] \}/, '命中写入余韵表')
assert.match(source, /jSkillNow - glow\.at < 12000/, '余韵持续 12 秒')

// —— 转正与运行特效 ——
assert.match(source, /var firstActSkillIdx = -1/, '采集激活技能索引')
assert.match(source, /if \(prefAutoFocus && firstActSkillIdx >= 0 && toolManualHold <= 0\)/, '激活技能自动转到正面')
const draw = slice('var drawInnerSkillOrbit = function (frontOnly)', 'var drawOuterOrbits =')
assert.match(draw, /drawGlowDot\(sp3\.x, sp3\.y, Math\.max\(14, dm \* 4\.6\)/, '激活技能发光点')
assert.match(draw, /ctx\.arc\(sp3\.x, sp3\.y, dm \* \(1\.8 \+ breathVal \* 0\.75\)/, '呼吸脉冲环')
assert.match(draw, /ctx\.moveTo\(cx, cy\); ctx\.lineTo\(sp3\.x, sp3\.y\)/, '球心连线光束')
assert.match(draw, /var spPh = \(T \* 0\.95 \+ si3 \* 0\.27 \+ spk \* 0\.5\) % 1/, '球心向心流动光点')
assert.match(draw, /\} else if \(sk3\.active && frontOnly\) \{/, '激活技能名称胶囊不依赖 showLabels')

// —— 选中会话已加载技能（空闲也高亮） ——
assert.match(source, /var jarvisSessionSkillsRef = useRef\(\{\}\)/, '已加载技能缓存')
assert.match(source, /var selSid = brainBrowseMemory\.pickSession \|\| ''/, '轮询纳入选中会话')
assert.match(source, /var win = sid === selSid \? 400 : 70/, '选中会话扫更长事件窗口')
assert.match(source, /function markSkillHit\(rawText, tName, sid, sink\)/, '命中检测支持独立收集目标')
assert.match(source, /jarvisSessionSkillsRef\.current\[jSelectedSid\] = selSkills/, '缓存选中会话已加载技能')
assert.match(source, /Object\.keys\(selSkills\)\.forEach\(function \(skLow\)/, '已加载技能并入激活集合')

console.log('PASS: 贾维斯技能轨运行特效——多路径命中、选中会话已加载技能、余韵、转正与脉冲光点流')
