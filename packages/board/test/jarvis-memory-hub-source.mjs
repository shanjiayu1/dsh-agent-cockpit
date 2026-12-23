/* 贾维斯「记忆点」的数据源改为中枢已确认 KEY 记忆（/experience/key/<id>），
 * 不再依赖 dsh-obsidian-panel；Obsidian 图谱只在中枢也没数据时兜底。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '    ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, 'missing method ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}

const c = { Math, JSON, Object, Array, String, Number, isFinite }
vm.createContext(c)
vm.runInContext(method('jarvisKeyMemoryItems'), c)

const rows = [
  { workspace: { workspaceId: 'ws-a', title: '核心插件', alias: '' }, data: { title: '核心插件', entries: [
    '[id:e452cb2a] [2026-12-07] [summary:安装 Antigravity 需管理员权限运行安装包，否则报无法关闭/写入失败]\n本机安装 Google Antigravity …',
    '[id:91acd935] [2026-12-01] [summary:Word 交付稿严禁写内部过程注记]\n交付稿一律不写内部过程注记…',
  ] } },
  { workspace: { workspaceId: 'ws-b', title: '一个非常非常非常长的工作区标题超过十四字', alias: '' }, data: { title: 'x', entries: [
    '[id:abc12345] [2026-11-01] 没有 summary 的条目正文第一行',
  ] } },
  { workspace: { workspaceId: 'ws-c', title: '空的' }, data: { entries: [] } },
  null,
]

const items = c.jarvisKeyMemoryItems(rows)
assert.equal(items.length, 3, '3 条 KEY 条目 → 3 个记忆点（空条目不算）')
assert.ok(items[0].label.indexOf('安装 Antigravity') >= 0, 'label 取 summary：' + items[0].label)
assert.ok(items[0].label.length <= 18, 'label 最多 18 字')
assert.deepEqual(Array.from(items[0].owners).sort(), ['核心插件'], 'owners = 工作区标题（小写）')
assert.ok(Array.from(items[2].owners).includes('一个非常非常非常长的工作区标题超过十四字'), 'owners 含完整标题小写')
assert.ok(Array.from(items[2].owners).includes('一个非常非常非常长的工作区标题超过十四字'.slice(0, 14)), 'owners 含 slice(0,14) 以匹配活跃工作区 label')
assert.ok(items[2].label.indexOf('没有 summary') >= 0, '没有 summary 时去掉 [id:…] [date] 取正文首行：' + items[2].label)
assert.equal(items[0].path, '', '无 Obsidian 路径')

/* 重复条目去重 */
const dup = c.jarvisKeyMemoryItems([rows[0], { workspace: { workspaceId: 'ws-a', title: '核心插件' }, data: rows[0].data }])
assert.equal(dup.length, 2, '同一工作区同一文本不重复出点')

/* 源码契约：主源是 hub /experience/key（逐工作区），obsidian 只是兜底 */
assert.match(source, /hubFetch\('\/experience\/key\/' \+ encodeURIComponent\(w\.workspaceId\)\)/, '逐工作区取已确认 KEY')
assert.match(source, /var items = jarvisKeyMemoryItems\(rows\)/, '用 jarvisKeyMemoryItems 转换')
assert.match(source, /if \(items\.length\) setJarvisMemItems\(items\)/, 'hub KEY 有数据就设为记忆点')
assert.match(source, /if \(!items \|\| !items\.length\) setJarvisMemItems\(out\)/, 'hub 没数据才用 Obsidian 图兜底')

console.log('PASS: 贾维斯记忆点改由中枢 KEY 记忆驱动（不依赖 obsidian 插件），obsidian 图只做兜底')
