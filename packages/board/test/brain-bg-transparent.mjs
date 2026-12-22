/* 大脑背景的「全透明」预设：选项要能被读回、被记住，样式要真的把底色、
 * 底纹与星点都让开，同时不能把浮窗正文一起弄花。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

// —— 预设表与读写：全透明必须是一个正式选项，不是临时字符串 ——
const a = source.indexOf('    var BRAIN_BG_KEY')
const b = source.indexOf('    /* 回复详情的字号是纯展示配置')
assert.ok(a >= 0 && b > a, 'background preset block is missing')
const store = new Map()
const c = {
  localStorage: {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
  },
}
vm.createContext(c)
vm.runInContext(source.slice(a, b), c)

const ids = c.BRAIN_BG_PRESETS.map(p => p.id)
assert.equal(ids.at(-1), 'transparent', '全透明 sits at the end of the preset list')
assert.ok(ids.includes('orbit') && ids.includes('grid'), 'existing presets stay')
assert.equal(c.brainBgLabel('transparent'), '全透明')
assert.equal(new Set(ids).size, ids.length, 'preset ids are unique')
assert.ok(c.BRAIN_BG_PRESETS.every(p => p.label && !/^\s|\s$/.test(p.label)), 'every preset carries a clean label')

assert.equal(c.readBrainBg(), 'orbit', 'a fresh profile still starts on 星轨')
c.saveBrainBg('transparent')
assert.equal(c.readBrainBg(), 'transparent', '全透明 survives a reload')
c.saveBrainBg('nonsense')
assert.equal(c.readBrainBg(), 'orbit', 'an unknown stored value falls back instead of breaking the canvas')
c.saveBrainBg('transparent')

// —— 样式：底色、底纹、星点全让开；浮窗保持可读 ——
const css = source.slice(source.indexOf("'.dtb-brain{--brain-bg:"), source.indexOf("'.dtb-brain-bgwrap{"))
const rule = selector => {
  const at = css.indexOf(selector + '{')
  assert.ok(at >= 0, 'missing rule ' + selector)
  const end = css.indexOf('}', at)
  return css.slice(at + selector.length + 1, end)
}
const root = rule('.dtb-brain.skin-fusion.dtb-bg-transparent,.dtb-brain.skin-gothic.dtb-bg-transparent,.dtb-brain.skin-neural.dtb-bg-transparent')
assert.match(root, /background:transparent!important/, 'the skin gradient is cleared even after a plugin hot reload')
assert.match(root, /box-shadow:none/, 'the skin inset glow is dropped too')
const tint = rule('.dtb-brain.dtb-bg-transparent')
assert.match(tint, /background:transparent!important/, 'the canvas itself paints nothing, and wins over the base canvas rule')
assert.match(tint, /--brain-bg:rgba\(/, 'label stroke turns translucent instead of solid dark')
assert.match(tint, /--brain-panel:transparent/, 'floating panels drop the glass tint entirely instead of keeping a 94% fill')
assert.match(tint, /box-shadow:none/, 'the inset glow is dropped')
assert.match(rule('.dtb-brain.dtb-bg-transparent:before'), /opacity:0!important/, 'the dot pattern is switched off')
assert.match(rule('.dtb-brain.dtb-bg-transparent:after'), /background:none!important/, 'the skin overlay is switched off')
assert.match(rule('.dtb-brain.dtb-bg-transparent .dtb-fusion-stars'), /display:none/, 'the star field is switched off')
assert.match(rule('.dtb-brain.dtb-bg-transparent .dtb-brain-head,.dtb-brain.dtb-bg-transparent .dtb-brain-metrics,.dtb-brain.dtb-bg-transparent .dtb-neural-legend,.dtb-brain.dtb-bg-transparent .dtb-brain-hint,.dtb-brain.dtb-bg-transparent .dtb-brain-side,.dtb-brain.dtb-bg-transparent .dtb-brain-replybox'), /text-shadow/, 'floating labels stay readable on a bright wallpaper')

// 浮窗：全透明皮肤下工具条/指标/悬停卡彻底不画底，壁纸完整露出来。
const panels = rule('.dtb-brain.dtb-bg-transparent .dtb-brain-tools,.dtb-brain.dtb-bg-transparent .dtb-brain-metrics,.dtb-brain.dtb-bg-transparent .dtb-brain-hover')
assert.match(panels, /background:transparent!important/, 'every floating panel gives up its fill entirely')
assert.match(panels, /backdrop-filter:none!important/, 'the blur is dropped so the wallpaper stays sharp')
const solid = rule('.dtb-brain.dtb-bg-transparent .dtb-brain-rename')
assert.match(solid, /background:color-mix\(in srgb,var\(--dsw-alias-bg-layer-1[^)]*\) 62%,transparent\)!important/, 'cards that hold input keep a firmer tint')
/* 节点链的计数标题已经不再吸顶压住滚动内容，所以不该再给它加底色——
 * 加了会在透明皮肤下凭空多出一条色带。 */
assert.equal(css.indexOf('.dtb-brain.dtb-bg-transparent .dtb-brain-chain>.dtb-brain-side-label{'), -1,
  'the step counter no longer covers scrolling content, so it needs no tint')
assert.match(rule('.dtb-brain.dtb-bg-transparent .dtb-brain-alias-input,.dtb-brain.dtb-bg-transparent .dtb-brain-follow-input'), /background:color-mix\(in srgb,var\(--dsw-alias-bg-layer-1[^)]*\) 82%,transparent\)/, 'the composer input keeps enough tint to read typed text')

// 星球与节点卡片是画布上最大的暗色块，也必须跟着透，否则壁纸只在缝隙里露出来。
const planet = rule('.dtb-brain.dtb-bg-transparent .dtb-brain-planet')
assert.match(planet, /fill:color-mix\(/, 'planets stop being solid discs')
assert.match(planet, /!important/, 'the transparent fill wins over the skin rules that hard-code dark discs')
const scard = rule('.dtb-brain.dtb-bg-transparent .dtb-brain-scard,.dtb-brain.dtb-bg-transparent .dtb-neural-pill')
assert.match(scard, /fill:color-mix\(in srgb,var\(--planet-color/, 'node cards turn into thin plates tinted by the planet colour')
assert.match(rule('.dtb-brain.dtb-bg-transparent .dtb-brain-scard.run,.dtb-brain.dtb-bg-transparent .dtb-brain-scard.via,.dtb-brain.dtb-bg-transparent .dtb-brain-scard.on,.dtb-brain.dtb-bg-transparent .dtb-neural-pill.run'), /fill:color-mix\(/, 'active and running nodes keep a visible tint')
assert.match(rule('.dtb-brain.dtb-bg-transparent .dtb-brain-core'), /fill:transparent!important/, 'the core disc gives up its dark fill so the wallpaper shows through')
assert.match(rule('.dtb-brain.dtb-bg-transparent .dtb-brain-scard-text,.dtb-brain.dtb-bg-transparent .dtb-brain-core-text,.dtb-brain.dtb-bg-transparent .dtb-neural-label'), /paint-order:stroke fill/, 'node text keeps its stroke on top so it reads over a bright wallpaper')
assert.match(rule('.dtb-brain.dtb-bg-transparent .dtb-brain-scard-text,.dtb-brain.dtb-bg-transparent .dtb-brain-core-text,.dtb-brain.dtb-bg-transparent .dtb-neural-label'), /stroke:var\(--brain-bg\)/, 'that stroke reuses the translucent dark label colour')

// 菜单读 --brain-bg，透明后必须补回实底，否则选项看不清。
assert.match(rule('.dtb-brain.dtb-bg-transparent .dtb-brain-bgmenu'), /background:color-mix\(/, 'the preset menu keeps a solid backdrop')

// —— 菜单里要有一个能认出来的色块 ——
const swatch = source.indexOf("'.dtb-brain-bgmenu-swatch.transparent{")
assert.ok(swatch >= 0, 'the transparent preset needs a swatch')
assert.match(source.slice(swatch, source.indexOf('\n', swatch)), /background-size:6px 6px/, 'the swatch draws a checkerboard')
assert.match(source.slice(swatch, source.indexOf('\n', swatch)), /border-style:dashed/, 'the swatch reads as an outline, not a colour')

// —— 接线：预设变化要落到根节点的类名上 ——
assert.match(source, /\+ ' dtb-bg-' \+ brainBg/, 'the root class follows the stored preset')
assert.match(source, /BRAIN_BG_PRESETS\.map\(function \(preset\)/, 'the menu is generated from the preset list')

console.log('PASS: 全透明背景可选可记；画布底色/底纹/星点全让开且压过基础画布与皮肤规则，浮窗改成薄玻璃、菜单保持可读，未知取值回落星轨')
