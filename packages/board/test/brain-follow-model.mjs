/* 追问框上的模型选择框：
 *   ① 默认显示当前会话正在用的模型（投影 next → lastUsed → 宿主默认）；
 *   ② 换模型 = 立刻切到该会话（和原生输入框的模型位同语义），不是只记在插件里；
 *   ③ 按会话记，切会话不会把 A 的选择带进 B；
 *   ④ 切换失败要回退显示并说明，别让下拉和实际跑的模型对不上。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 会话当前模型的读取口径 —— */
function pickFunction(name) {
  const start = source.indexOf('    function ' + name + '(')
  assert.ok(start >= 0, 'missing function ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}

const c = {}
vm.createContext(c)
vm.runInContext(pickFunction('sessionModelValue') + '\n' + pickFunction('splitModelValue'), c)

const summaryWith = (modelSelection) => ({ projectionValues: { modelSelection } })

assert.equal(c.sessionModelValue(summaryWith({ next: { provider: 'deepseek', model: 'v4' }, lastUsed: { provider: 'x', model: 'y' } })),
  'deepseek|v4', '已记录但还没跑的选择（next）优先，和宿主下拉一致')
assert.equal(c.sessionModelValue(summaryWith({ lastUsed: { provider: 'anthropic', model: 'opus' } })),
  'anthropic|opus', '没有 next 时用上一次请求真正用的模型')
assert.equal(c.sessionModelValue(summaryWith({})), '', '都没记录时返回空串，交给宿主默认')
assert.equal(c.sessionModelValue(summaryWith({ next: { provider: '', model: 'v4' } })), '', '坏值不能拼成 "|v4"')
assert.equal(c.sessionModelValue(summaryWith({ next: { provider: 'deepseek' } })), '', '缺 model 也不认')
assert.equal(c.sessionModelValue(null), '', '空会话不能炸')
assert.equal(c.sessionModelValue({}), '', '没有投影值也不能炸')

/* 跨 realm 的对象原型不同，逐字段比。 */
const split = c.splitModelValue('deepseek|v4')
assert.equal(split.provider, 'deepseek')
assert.equal(split.model, 'v4')
assert.equal(c.splitModelValue(''), null, '空串没有模型')
assert.equal(c.splitModelValue('deepseek'), null, '没有分隔符不认')
assert.equal(c.splitModelValue('|v4'), null, '缺 provider 不认')
assert.equal(c.splitModelValue('deepseek|'), null, '缺 model 不认')

/* —— ② 追问框里的模型位：默认值来自会话，改了就切过去 —— */
const dockStart = source.indexOf("var followDock = pickSession")
assert.ok(dockStart > 0, '追问框渲染块不见了')
const dock = source.slice(dockStart, source.indexOf('var runningTotal'))

assert.match(dock, /className: 'dtb-brain-follow-model'/, '追问框里有模型下拉')
assert.match(dock, /'aria-label': '追问使用的模型'/, '下拉有可读名')
assert.match(dock, /value: followModelValue/, '下拉显示当前生效的模型')
assert.match(dock, /onChange: function \(event\) \{ applyFollowModel\(event\.target\.value\) \}/, '改动立刻应用到会话')
assert.match(dock, /onMouseDown: function \(\) \{ if \(!followGroupList\.length\) loadCatalogs\(true\) \}/,
  '第一次展开时补拉模型目录，和新建任务弹窗一致')
assert.match(dock, /disabled: brainFollowSending \|\| brainFollowModelBusy/, '发送中 / 切换中不给改')

/* 默认值：没有本地覆盖就用会话当前模型 */
const valueStart = source.indexOf('var followPicked = pickSession &&')
const valueBlock = source.slice(valueStart, source.indexOf('var followModelOptions', valueStart))
assert.match(valueBlock, /Object\.prototype\.hasOwnProperty\.call\(brainFollowModels, pickSession\.id\)/,
  '本地覆盖按会话 id 取，切会话不会串台')
assert.match(valueBlock, /var followSessionModel = sessionModelValue\(pickSession\)/, '会话当前模型来自投影')
assert.match(valueBlock, /var followDefaultValue = defaultModel && defaultModel\.provider && defaultModel\.model/, '空会话回退到宿主默认模型')
assert.match(valueBlock, /var followModelValue = followPicked \|\| followSessionModel \|\| followDefaultValue/, '默认就是这个会话正在用的模型')
assert.match(valueBlock, /if \(followPicked && followPicked === followSessionModel\) followPicked = ''/,
  '会话已经切回同一个模型时丢掉本地覆盖，继续跟随会话')

/* 目录里下架的模型也要能显示，否则下拉会跳成空白 */
assert.match(source, /if \(followModelValue && !followModelKnown\)/, '目录外的当前模型要补一条，避免显示空白')
assert.match(source, /h\('option', \{ key: '__default__', value: '' \}, '跟随宿主默认模型'\)/,
  '空会话没有记录过模型时，下拉要有一条明确的「跟随宿主默认」，不能显示空白')
assert.match(source, /'宿主默认模型'/, '目录为空时给一句可读的兜底')
assert.match(source, /<optgroup|h\('optgroup'/, '模型按 provider 分组')

/* —— ③ 切换实现：走宿主 selectModel，按会话记，失败回滚 —— */
const applyStart = source.indexOf('var applyFollowModel = function (value)')
assert.ok(applyStart > 0, 'applyFollowModel 不见了')
const applyFn = source.slice(applyStart, source.indexOf('var submitBrainFollow', applyStart))
assert.match(applyFn, /var parts = splitModelValue\(value\)/, '先解析 provider|model')
assert.match(applyFn, /selectSessionModel\(sessionId, parts\.provider, parts\.model\)/, '真的切到该会话上')
assert.match(applyFn, /next\[sessionId\] = value/, '按会话记住这次选择')
assert.match(applyFn, /delete next\[sessionId\]/, '失败或回退时清掉覆盖')
assert.match(applyFn, /模型切换失败，仍是原模型/, '失败要说清还停在原模型')
assert.match(applyFn, /模型已切到 /, '成功要有回执，否则用户不知道生效没有')
assert.match(applyFn, /if \(!parts\) \{[\s\S]{0,260}delete next\[sessionId\]/, '空值 = 回到跟随会话当前模型，不动会话')

/* —— ④ 切换走的是官方 RPC，和原生模型位同一条通道 —— */
const rpcStart = source.indexOf('function selectSessionModel(')
assert.ok(rpcStart > 0, 'selectSessionModel 不见了')
const rpcFn = source.slice(rpcStart, source.indexOf('function applyCardModel', rpcStart))
assert.match(rpcFn, /service\.selectModel\(\{ sessionId: sessionId, provider: provider, model: model \}\)/,
  '走 session.selectModel，和宿主下拉同一条通道')
assert.match(rpcFn, /withTimeout\(/, '给超时，别让下拉一直卡着')
assert.match(rpcFn, /ok: false/, '拒绝要能回传，方便调用方回滚')

/* —— ⑤ 状态与样式 —— */
assert.match(source, /var brainFollowModels = _bfm\[0\]/, '模型选择存在状态里')
assert.match(source, /var brainFollowModelBusy = _bfmb\[0\]/, '切换中有忙碌标记')
assert.match(source, /className: 'dtb-brain-follow-foot'/, '模型位单独一行，和正文分开')
assert.match(source, /\.dtb-brain-follow-model\{[^}]*height:24px/, '模型位是小尺寸控件，不抢正文高度')
assert.match(source, /\.dtb-brain-follow-model:disabled\{opacity:\.55/, '禁用态要有可读的弱化')

/* —— ⑥ 回归：追问照旧直投会话，不会因为选了模型就改成建卡 —— */
assert.match(source, /sent = sendBrainDirect\(requestSession, text, files\)/, '追问仍然直投会话')
assert.doesNotMatch(applyFn, /addCard\(|patchCard\(/, '换模型不动卡片')

console.log('PASS: 追问框模型选择框默认跟会话当前模型，改动立刻切到该会话并按会话记忆，失败回退')