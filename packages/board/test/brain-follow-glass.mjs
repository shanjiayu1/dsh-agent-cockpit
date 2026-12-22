/* 追问框（大脑页底部输入）两件事：
 *   ① 默认提示要说清「发到哪个工作区的哪个会话」，不再是一句通用说明；
 *   ② 玻璃边框要像一块真的清玻璃：明亮顶缘 + 渐变描边 + 聚焦亮圈。
 *
 * 两栏侧板是滚动容器，伪元素描边会跟着内容滚走，所以渐变环只给追问框；
 * 侧板用四条边不同颜色表达同一束光。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function rule(selector, last = false) {
  const at = last ? source.lastIndexOf(selector + '{') : source.indexOf(selector + '{')
  assert.ok(at >= 0, 'missing rule ' + selector)
  const end = source.indexOf('}', at)
  return source.slice(at + selector.length + 1, end)
}

/* —— ① 默认提示：在 <工作区>工作区 <会话>对话框追问 —— */
const fnStart = source.indexOf('    function brainFollowPlaceholderText(')
assert.ok(fnStart > 0, '追问框提示的拼接函数不见了')
let depth = 0
let fnEnd = -1
for (let i = source.indexOf('{', fnStart); i < source.length; i++) {
  if (source[i] === '{') depth++
  else if (source[i] === '}') { depth--; if (depth === 0) { fnEnd = i + 1; break } }
}
assert.ok(fnEnd > fnStart, '提示函数体不完整')
const snippet = source.slice(fnStart, fnEnd)

const c = {}
vm.createContext(c)
vm.runInContext(snippet, c)
const placeholderFor = (pickSessionWsTitle, pickSessionTitle) => c.brainFollowPlaceholderText(pickSessionWsTitle, pickSessionTitle)

assert.equal(
  placeholderFor('DSH插件', '工作台追问框与玻璃边框优化'),
  '在DSH插件工作区 工作台追问框与玻璃边…对话框追问',
  '提示里应带真实工作区与会话名；会话名超长时截断，保留结尾的「对话框追问」'
)
assert.equal(
  placeholderFor('', ''),
  '在未归属工作区 这个对话框追问',
  '没有工作区 / 会话名时也要给一句读得通的话'
)
assert.equal(
  placeholderFor('核心', '看板页'),
  '在核心工作区 看板页对话框追问',
  '短标题原样拼进去'
)
assert.equal(
  placeholderFor('核心工作区', '看板页'),
  '在核心工作区 看板页对话框追问',
  '工作区名本身以「工作区」结尾时不要叠字'
)
assert.match(source, /var followPlaceholder = brainFollowPlaceholderText\(pickSessionWsTitle, pickSessionTitle\)/,
  '追问框必须用当前选中的工作区与会话拼这句提示')
assert.match(source, /placeholder: followPlaceholder/, '输入框必须真的用这句动态提示')
assert.match(source, /title: 'Enter 发送，Ctrl\+Enter 换行；图片\/文件可直接粘贴'/, '按键与粘贴说明挪到悬停提示，默认提示只讲去处')
assert.doesNotMatch(source, /placeholder: '输入追加要求/, '旧的通用提示不应残留')

/* —— ② 追问框的玻璃边：外圈渐变描边 + 顶缘亮线 + 聚焦发光 —— */
const follow = rule('.dtb-brain>.dtb-brain-follow')
assert.match(follow, /padding:5px 7px!important/, '输入框从玻璃边内缩，边框才看得见')
assert.match(follow, /border-radius:15px!important/, '外圈圆角')
assert.match(follow, /border:1px solid transparent!important/, '边框让位给渐变描边')
assert.match(follow, /backdrop-filter:blur\(18px\) saturate\(1\.25\)/, '玻璃质感：轻微模糊 + 提饱和')
assert.match(follow, /0 0 26px rgba\(74,200,232,\.10\)/, '外圈带一层很淡的冷光')

const ring = rule('.dtb-brain>.dtb-brain-follow::before')
assert.match(ring, /padding:1px/, '描边靠 1px padding + 遮罩裁出')
assert.match(ring, /linear-gradient\(135deg,rgba\(240,254,255,\.62\)/, '左上冷白高光')
assert.match(ring, /rgba\(150,136,255,\.12\)/, '右下带一点淡紫，避免整圈死白')
assert.match(ring, /-webkit-mask-composite:xor/, 'WebKit 下要排除内容区')
assert.match(ring, /mask-composite:exclude/, '标准写法也要排除内容区')
assert.match(ring, /pointer-events:none/, '描边不挡点击')
assert.ok(ring.indexOf('-webkit-mask:') < ring.indexOf('-webkit-mask-composite:xor'), '简写先于 mask-composite（简写会重置它）')
assert.ok(ring.indexOf('mask:') < ring.indexOf('mask-composite:exclude'), '标准 mask 简写同样要先声明')

assert.match(rule('.dtb-brain>.dtb-brain-follow::after'), /left:16px;right:16px;top:1px/, '顶缘中间一段柔光')
assert.match(rule('.dtb-brain>.dtb-brain-follow:focus-within::before'), /opacity:1/, '聚焦时整圈亮起')
assert.match(rule('.dtb-brain>.dtb-brain-follow:focus-within'), /0 0 28px rgba\(64,210,238,\.22\)/, '聚焦时外圈发光')

/* —— 两栏侧板：同一束光用四条边表达 —— */
assert.match(source, /--dtb-glass-edge-top:rgba\(240,254,255,\.46\)/, '共享变量：顶缘高光')
assert.match(source, /--dtb-glass-edge-right:rgba\(166,152,255,\.24\)/, '共享变量：右侧带紫')
const side = rule('.dtb-brain .dtb-brain-side,.dtb-brain-side.dtb-brain-side-session')
const reply = rule('.dtb-brain .dtb-brain-replybox,.dtb-brain-replybox')
for (const [name, body] of [['会话详情', side], ['回复详情', reply]]) {
  assert.match(body, /border-top-color:var\(--dtb-glass-edge-top\)!important/, name + ' 顶边最亮')
  assert.match(body, /border-left-color:var\(--dtb-glass-edge-left\)!important/, name + ' 左边次亮')
  assert.match(body, /border-right-color:var\(--dtb-glass-edge-right\)!important/, name + ' 右边带冷紫')
  assert.match(body, /border-bottom-color:var\(--dtb-glass-edge-bottom\)!important/, name + ' 底边收暗')
}
assert.match(source, /inset 0 1px 0 rgba\(242,254,255,\.30\)/, '玻璃内圈还有一道顶光')

/* 侧板是滚动容器：绝对定位的伪元素会跟着内容滚走，不能给它挂渐变环。 */
for (const selector of ['.dtb-brain .dtb-brain-side::before', '.dtb-brain .dtb-brain-replybox::before', '.dtb-brain-side::before', '.dtb-brain-replybox::before']) {
  assert.equal(source.indexOf(selector + '{'), -1, selector + ' 不能出现（会随滚动跑掉）')
}
assert.doesNotMatch(side, /::before/, '会话详情玻璃不靠伪元素描边')
assert.doesNotMatch(reply, /::before/, '回复详情玻璃不靠伪元素描边')

console.log('PASS: 追问框默认提示带工作区与会话名、超长截断；玻璃边框有渐变描边/顶缘柔光/聚焦亮圈，两栏用四边同一束光')