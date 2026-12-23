/* 记忆图谱：新用户没装 dsh-obsidian-panel 时 /obsidian/api 是 404 空响应。
 * 以前直接 r.json() 会抛「Unexpected end of JSON input」；现在要给一句人话，
 * 说清楚「要装 Obsidian 笔记面板插件」，且各种坏响应都不再抛原始 JSON 报错。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '      ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, 'missing method ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}

const fnText = method('fetchGraphData')

async function run(fetchImpl) {
  const state = { err: undefined, loading: undefined, raw: undefined, rawSet: 0 }
  const c = {
    Promise, JSON, Array, String, Number, Object, Error, Math,
    setLoading: (v) => { state.loading = v },
    setErrText: (v) => { state.err = v },
    setRawData: (v) => { state.raw = v; state.rawSet += 1 },
    fetch: fetchImpl,
  }
  vm.createContext(c)
  vm.runInContext(fnText + '\nfetchGraphData()', c)
  await new Promise((r) => setTimeout(r, 20))
  return state
}

/* 1) 404 空响应 —— 最常见的「新用户没装 obsidian 插件」 */
{
  const st = await run(() => Promise.resolve({ status: 404, ok: false, text: () => Promise.resolve('') }))
  assert.equal(st.loading, false)
  assert.match(st.err, /dsh-obsidian-panel/, '要提示安装 Obsidian 笔记面板插件')
  assert.doesNotMatch(st.err, /Unexpected end of JSON/i, '不能把 raw JSON 解析错误甩给用户')
  assert.equal(st.rawSet, 0)
}
/* 2) 500 也要说 HTTP 状态 */
{
  const st = await run(() => Promise.resolve({ status: 500, ok: false, text: () => Promise.resolve('boom') }))
  assert.match(st.err, /HTTP 500/)
}
/* 3) 200 但空 body */
{
  const st = await run(() => Promise.resolve({ status: 200, ok: true, text: () => Promise.resolve('') }))
  assert.match(st.err, /没有返回数据/)
  assert.doesNotMatch(st.err, /Unexpected end of JSON/i)
}
/* 4) 200 但不是 JSON */
{
  const st = await run(() => Promise.resolve({ status: 200, ok: true, text: () => Promise.resolve('<html>not json</html>') }))
  assert.match(st.err, /不是有效 JSON/)
  assert.doesNotMatch(st.err, /Unexpected end of JSON/i)
}
/* 5) 正常返回 ok:true（空图也不报错） */
{
  const st = await run(() => Promise.resolve({ status: 200, ok: true, text: () => Promise.resolve(JSON.stringify({ ok: true, nodes: [], links: [] })) }))
  assert.equal(st.err, '')
  assert.equal(JSON.stringify(st.raw), JSON.stringify({ nodes: [], links: [] }))
}

/* 源码契约：先看 r.ok / status 再读 body */
assert.match(fnText, /if \(r\.status === 404 \|\| r\.status === 501\)/, '404 要单独给人话')
assert.match(fnText, /if \(!r\.ok\) throw new Error\(/, '别的非 2xx 也要拦')
assert.doesNotMatch(fnText, /\.then\(function \(r\) \{ return r\.json\(\) \}\)/, '不能再直接 r.json()')

console.log('PASS: 记忆图谱接口缺失 / 空响应 / 非 JSON 都给可读提示（不再 Unexpected end of JSON input）')
