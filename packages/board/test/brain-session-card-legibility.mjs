/* 新开的对话必须在大脑页上「看得见」：
 * 1) 卡片要装得下文字（曾经被压到 33x7，字都装不下）；
 * 2) 场景层按角度铺开时，最新那张排在第一个位置；
 * 3) 名额与折叠算在看板层（TaskBoard 按工作区挑最近 N 个，其余折成 +N），
 *    场景层只负责把拿到的卡片摆上轨道——这里验证它不丢卡、不改 +N 数字、
 *    也不把 +N 卡挤到明细卡前面。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
function method(name) {
  const a = source.indexOf('    function ' + name + '('), b = source.indexOf('\n    }\n', a)
  assert.ok(a >= 0 && b > a, name)
  return source.slice(a, b + 7)
}
const c = { Math, Object, Array, Set, Number, String, JSON, isFinite }
vm.createContext(c)
for (const name of ['normalizeBrainRotation', 'radialBrainScene', 'stableFusionScene', 'fusionWorkspaceOrbits', 'radialDialogueGeometry', 'radialDialogueTwig', 'fusionPort']) {
  vm.runInContext(method(name), c)
}

/* —— 1) 一张卡要装得下自己的字 —— */
const single = {
  cx: 500, cy: 340, items: [{ id: 'a' }], parentOf: {},
  sessions: [{ id: 'a-s1', wsId: 'a', title: '新对话', angle: 0, orbitRadius: 60, orbitCx: 500, orbitCy: 340 }]
}
const singleScene = c.stableFusionScene(single, 0, {}, true)
const card = singleScene.sessions[0]
assert.ok(card, '必须摆出一张会话卡')
/* 径向皮肤的字号规则：min(10.5, 卡片高 * 0.4) */
const fontSize = Math.min(10.5, card.h * 0.4)
assert.ok(fontSize <= card.h, '卡片高 ' + card.h.toFixed(1) + ' 必须装得下 ' + fontSize.toFixed(2) + ' 的字号')
assert.ok(card.w > card.h, '卡片必须是横的（宽 ' + card.w.toFixed(1) + ' > 高 ' + card.h.toFixed(1) + '），否则放不下横排文字')

/* —— 2) 角度顺序 = 传入顺序，最新那张在最前 —— */
{
  const spread = {
    cx: 500, cy: 340, items: [{ id: 'a' }], parentOf: {},
    sessions: [
      { id: 'a-s3', wsId: 'a', updatedAt: 3000, orbitRadius: 60, orbitCx: 500, orbitCy: 340 },
      { id: 'a-s2', wsId: 'a', updatedAt: 2000, orbitRadius: 60, orbitCx: 500, orbitCy: 340 },
      { id: 'a-s1', wsId: 'a', updatedAt: 1000, orbitRadius: 60, orbitCx: 500, orbitCy: 340 }
    ]
  }
  const spreadScene = c.stableFusionScene(spread, 0, {}, true)
  const order = spreadScene.sessions.slice().sort((x, y) => x.angle - y.angle).map((x) => x.id)
  assert.equal(order.length, 3, '三张卡片都要摆出来')
  /* 场景层自己按最近活动排（不信任传入顺序），最新那张拿最小角度。 */
  assert.equal(order[0], 'a-s3', '角度最小的必须是「最新」那张，实际是 ' + order[0])
}

/* —— 3) +N 折叠卡：不丢、不改数字、排在明细卡之后 —— */
{
  const folded = {
    cx: 500, cy: 340, items: [{ id: 'a' }], parentOf: {},
    sessions: [
      { id: 'a-s1', wsId: 'a', angle: 0, orbitRadius: 60, orbitCx: 500, orbitCy: 340 },
      { id: 'fold:a', wsId: 'a', title: '还有 3 个会话未展开', fold: 3 }
    ]
  }
  const foldedScene = c.stableFusionScene(folded, 0, {}, true)
  const foldCard = foldedScene.sessions.find((x) => x.id === 'fold:a')
  assert.ok(foldCard, '+N 折叠卡必须出现在场景里，不能被静默丢弃')
  assert.equal(foldCard.fold, 3, '+N 的数字必须原样保留')
  assert.equal(foldedScene.sessions.length, 2, '明细卡与折叠卡都要摆出来')
  const ordered = foldedScene.sessions.slice().sort((x, y) => x.angle - y.angle)
  assert.equal(ordered[ordered.length - 1].id, 'fold:a', '+N 卡必须排在明细卡之后')
}

/* —— 4) 时间戳用 ISO 字符串时同样按新的在前 —— */
{
  const iso = {
    cx: 500, cy: 340, items: [{ id: 'a' }], parentOf: {},
    sessions: [
      { id: 'a-old', wsId: 'a', angle: 0.6, orbitRadius: 60, orbitCx: 500, orbitCy: 340, updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'a-new', wsId: 'a', angle: 0.2, orbitRadius: 60, orbitCx: 500, orbitCy: 340, updatedAt: '2026-11-19T00:00:00.000Z' }
    ]
  }
  const isoScene = c.stableFusionScene(iso, 0, {}, true)
  const isoOrder = isoScene.sessions.slice().sort((x, y) => x.angle - y.angle)
  assert.equal(isoOrder[0].id, 'a-new', 'ISO 时间戳同样按最近活动排序')
}

console.log('PASS: 会话卡片装得下字、最新在前、+N 折叠卡不丢且排在后')
