/* 工作台模型选择器的数据源回归。
 *
 * DSH 0.3 把模型目录放在 remote.models.catalog()；remote.session 只负责
 * selectModel 等会话操作。旧代码把模型目录挂在 remote.session.modelCatalog()
 * 上，新宿主里该函数不存在，下拉只剩「宿主默认」，无法选择模型。
 *
 * 本文件真跑 loadCatalogs / renderIngressModelOptions，不只做字符串断言：
 *   ① 注入声明和 apply 取值必须是 remote.models；
 *   ② 宿主按真实契约返回 groups 时，模型被写入 state，默认模型也能读出；
 *   ③ 目录请求失败/缺少接口时置失败标记，不清空状态、不抛异常；
 *   ④ 加载后的 groups 能渲染成按 provider 分组、可选中的 option。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 装配：插件必须声明并能取得 remote.models —— */
const injectBlock = source.match(/    return \{\n      inject: \[([^\]]+)\]/)
assert.ok(injectBlock, '应能找到插件 inject 声明')
assert.ok(injectBlock[1].includes("'remote.models'"), 'inject 必须声明 remote.models，否则拿不到宿主模型目录')
assert.match(source, /var modelCatalogSvc = null/, '应有单独保存 remote.models 的服务引用')
assert.match(source, /modelCatalogSvc = ctx\.remote && ctx\.remote\.models \? ctx\.remote\.models : null/,
  'apply 时应从 ctx.remote.models 取目录服务，而不是只取 remote.session')

function callback(name) {
  const start = source.indexOf('      var ' + name + ' = useCallback(function (retry) {')
  assert.ok(start >= 0, 'missing callback ' + name)
  const endMark = '\n      }, [])'
  const end = source.indexOf(endMark, start)
  assert.ok(end > start, 'unterminated callback ' + name)
  return source.slice(start, end + endMark.length)
}

const loadSource = callback('loadCatalogs')
assert.match(loadSource, /catalogApi\.catalog\(\)/, 'loadCatalogs 应通过 remote.models.catalog() 取目录')
assert.match(loadSource, /modelRequest && typeof modelRequest\.then === 'function'/, '目录请求应做 Promise 防护')
assert.match(loadSource, /setModelGroups\(groups\)/, '成功后应写入模型目录')

/* loadCatalogs 不返回 Promise（渲染层触发式调用），等它内部的 then/catch 落地。 */
const waitFor = async (predicate, label) => {
  for (let i = 0; i < 40; i++) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.fail('等待超时：' + label)
}

const hostCatalog = {
  default: { provider: 'workbuddy', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' },
  groups: [{
    id: 'workbuddy', name: 'WorkBuddy',
    models: [{
      id: 'deepseek-v4.1-flash', name: 'DeepSeek-V4.1-Flash',
      reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' }
    }]
  }]
}

function fixture(catalogResult, options = {}) {
  const log = { setGroups: [], setDefaults: [], loadFailed: [], catalogCalls: 0 }
  const c = {
    presetApiSvc: null,
    modelCatalogSvc: options.withoutModels ? undefined : {
      catalog: function () {
        log.catalogCalls++
        return typeof catalogResult === 'function' ? catalogResult() : Promise.resolve(catalogResult)
      }
    },
    // 新宿主的 remote.session 只有 selectModel 等会话方法，没有模型目录方法。
    modelApiSvc: { selectModel: function () { return Promise.resolve({ ok: true }) } },
    useCallback: function (fn) { return fn },
    setPresets: function () {},
    setDefaultModeId: function () {},
    setModeLoadFailed: function () {},
    setModelLoadFailed: function (value) { log.loadFailed.push(value) },
    setModelGroups: function (value) { log.setGroups.push(value) },
    setDefaultModel: function (value) { log.setDefaults.push(value) }
  }
  vm.createContext(c)
  vm.runInContext(loadSource, c)
  return { c, log }
}

/* —— ② 新宿主真实响应形态：groups + default 应被写入 —— */
{
  const f = fixture({ ok: true, value: hostCatalog })
  f.c.loadCatalogs(false)
  await waitFor(() => f.log.setGroups.length === 1, '成功写入目录')
  assert.equal(f.log.catalogCalls, 1, '应从 remote.models 请求一次模型目录')
  assert.equal(f.log.setGroups.length, 1, '目录应写入一次')
  assert.deepEqual(JSON.parse(JSON.stringify(f.log.setGroups[0])), hostCatalog.groups, 'provider 分组与模型列表应原样写入')
  assert.deepEqual(JSON.parse(JSON.stringify(f.log.setDefaults[0])), hostCatalog.default, '宿主默认模型应写入')
  assert.ok(!f.log.loadFailed.includes(true), '成功加载不应标成失败')
}

/* —— ③ 目录接口返回失败 / reject：不能清空已有目录，不能抛异常 —— */
{
  const f = fixture({ ok: false, error: { code: 'models/unavailable', message: 'offline' } })
  f.c.loadCatalogs(false)
  await waitFor(() => f.log.loadFailed.includes(true), 'result.ok=false 标失败')
  assert.ok(f.log.loadFailed.includes(true), 'result.ok=false 时应标失败')
  assert.equal(f.log.setGroups.length, 0, '失败时不应写入空目录覆盖已有选项')
  assert.equal(f.log.setDefaults.length, 0, '失败时不应清掉默认模型')
}
{
  const f = fixture(function () { return Promise.reject(new Error('network down')) })
  f.c.loadCatalogs(false)
  await waitFor(() => f.log.loadFailed.includes(true), 'reject 标失败')
  assert.ok(f.log.loadFailed.includes(true), 'reject 时应标失败')
  assert.equal(f.log.setGroups.length, 0, 'reject 时不应清空已有选项')
}
{
  const f = fixture(null, { withoutModels: true })
  f.c.loadCatalogs(true)
  assert.ok(f.log.loadFailed.includes(true), 'remote.models 不可用时重试应如实标失败')
  assert.equal(f.log.setGroups.length, 0, '不可用时不应假报已加载目录')
}

/* —— ④ 从加载结果到界面选项：按 provider 分组，值必须是 provider|model —— */
{
  const start = source.indexOf('      function renderIngressModelOptions() {')
  assert.ok(start > 0, 'missing renderIngressModelOptions')
  const end = source.indexOf('\n      function ingressModelSelect() {', start)
  assert.ok(end > start, 'renderIngressModelOptions boundary not found')
  const h = function (tag, props) {
    return { tag: tag, props: props || {}, children: Array.prototype.slice.call(arguments, 2).flat(Infinity).filter(Boolean) }
  }
  const c = {
    h: h,
    ingressModel: null,
    modelGroups: hostCatalog.groups,
    defaultModel: hostCatalog.default,
    modelLabel: function (provider, id) { return id },
    defaultModelLabel: function () { return 'DeepSeek-V4.1-Flash' }
  }
  vm.createContext(c)
  vm.runInContext(source.slice(start, end), c)
  const nodes = c.renderIngressModelOptions()
  assert.equal(nodes[0].tag, 'option', '第一项应是宿主默认')
  assert.equal(nodes[0].props.value, '', '宿主默认的值应为空串')
  assert.ok(String(nodes[0].children[0]).includes('DeepSeek-V4.1-Flash'), '宿主默认项应带当前默认模型名')
  const group = nodes.find(n => n.tag === 'optgroup')
  assert.ok(group, '模型应按 provider 渲染成 optgroup')
  assert.equal(group.props.label, 'WorkBuddy')
  assert.equal(group.children.length, 1, '分组内应有真实模型选项')
  const option = group.children[0]
  assert.equal(option.props.value, 'workbuddy|deepseek-v4.1-flash', '选项值应为 provider|model')
  assert.equal(option.children[0], 'DeepSeek-V4.1-Flash', '选项文字应为宿主返回的模型名')

  // 用户选了模型后，下拉显示态与选项值对得上。
  c.ingressModel = { provider: 'workbuddy', model: 'deepseek-v4.1-flash', effort: 'high' }
  const picked = c.renderIngressModelOptions()
  const pickedGroup = picked.find(n => n.tag === 'optgroup')
  assert.equal(pickedGroup.children[0].props.value, 'workbuddy|deepseek-v4.1-flash', '已选模型应能在目录里命中')
}

console.log('PASS: 工作台模型目录改读 remote.models.catalog()，注入/取值/成功/失败/渲染选项链路回归通过')
