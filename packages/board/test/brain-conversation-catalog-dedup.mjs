/* 回归：brainConversationCatalog 对同一会话只产出一条。
   同一会话同时出现在 catalog.ids、catalog.byId，且被多个中枢工作区的
   nativeSessionIds 引用（原生工作区身份合并场景）时，ids 不能重复，
   byId[id].id 必须等于 id。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function grab(name) {
  const start = source.indexOf('function ' + name + '(')
  assert.ok(start >= 0, 'missing ' + name)
  const end = source.indexOf('\n    }\n', start)
  return source.slice(start, end + 6)
}

const ctx = { Object, Array, Set }
vm.createContext(ctx)
vm.runInContext(grab('brainConversationCatalog'), ctx)

const catalog = { ids: ['a', 'b'], byId: { a: { id: 'a', title: 'A' }, b: { id: 'b', title: 'B' } } }
const workspaces = [
  { workspaceId: 'w1', nativeSessionIds: ['a', 'c'] },
  { workspaceId: 'w2', nativeSessionIds: ['a', 'b'] },
]
const out = ctx.brainConversationCatalog(catalog, workspaces, {})
const ids = Array.from(out.ids)
assert.equal(ids.length, new Set(ids).size, 'ids 不应有重复: ' + ids.join(','))
assert.deepEqual(ids.slice().sort(), ['a', 'b', 'c'])
ids.forEach((id) => assert.equal(out.byId[id].id, id))
assert.ok(out.byId.c.metadataPending, '仅由原生成员关系确认的会话应标记 metadataPending')
console.log('brain-conversation-catalog-dedup: ok')
