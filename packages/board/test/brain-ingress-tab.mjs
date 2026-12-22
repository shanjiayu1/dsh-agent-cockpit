/* 工作台底部「落卡确认」页签：在脑图里就能处理外部来源的落卡确认，
 * 不用再切到来源页。
 *
 * 来源页与这里共用同一份队列（/ingress/pending）与同一套动作
 * （落卡 confirm / 已解决 dismiss / 驳回 reject），所以两边状态必须一致。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 页签存在，且带条数 —— */
const tabBar = source.slice(source.indexOf("className: 'dtb-brain-tabs'"), source.indexOf('var brainPermissionPanel'))
assert.match(tabBar, /'落卡确认 · ' \+ pendingCount/, '底部有「落卡确认」页签并显示待确认条数')
assert.match(tabBar, /setBrainIngressOpen\(next\)/, '点页签展开/收起落卡确认面板')
assert.match(tabBar, /if \(next\) loadPendingRows\(\)/, '展开时拉一次最新队列')

/* 页签顺序：待执行 → 已执行 → 落卡确认 → 待处理 */
const atExec = tabBar.indexOf("'待执行 · '")
const atDone = tabBar.indexOf("'已执行 · '")
const atIngress = tabBar.indexOf("'落卡确认 · '")
const atPerm = tabBar.indexOf("'待处理 · '")
assert.ok(atExec >= 0 && atDone > atExec && atIngress > atDone && atPerm > atIngress,
  '页签顺序：待执行 → 已执行 → 落卡确认 → 待处理')

/* —— ② 互斥：打开任一页签都关掉其它面板 —— */
assert.match(tabBar, /setBrainCardsOpen\(false\); setBrainDoneOpen\(false\); setBrainPermissionOpen\(false\)\s*\n\s*var next = !brainIngressOpen/, '打开落卡确认时关掉其它面板')
assert.match(tabBar, /setBrainIngressOpen\(false\)[\s\S]{0,80}setBrainPermissionOpen\(!brainPermissionOpen\)/, '打开待处理时关掉落卡确认')

/* —— ③ 面板存在、复用 .dtb-brain-cards 玻璃，并用 region 语义 —— */
const panelAt = source.indexOf('var brainIngressPanel')
assert.ok(panelAt > 0, '有 brainIngressPanel')
const panel = source.slice(panelAt, source.indexOf('var brainToolsBar', panelAt))
assert.match(panel, /className: 'dtb-brain-cards dtb-brain-ingress'/, '面板走统一的玻璃类')
assert.match(panel, /role: 'region'/, '非模态面板用 region（第三方插件会给 dialog 子 div 刷实底）')
assert.doesNotMatch(panel, /role: 'dialog'/, '不能写 role="dialog"')
assert.match(panel, /'落卡确认 · ' \+ pendingCount/, '面板标题带条数')

/* —— ④ 三个动作与来源页一致 —— */
assert.match(panel, /resolvePendingRow\(row, 'confirm', item\.projectId, item\)/, '候选工作区按钮：按该工作区落卡')
assert.match(panel, /resolvePendingRow\(row, 'confirm', ''\)/, '落卡按钮：交给中枢判定')
assert.match(panel, /resolvePendingRow\(row, 'dismiss', ''\)/, '已解决按钮：中性收尾')
assert.match(panel, /resolvePendingRow\(row, 'reject', ''\)/, '驳回按钮')
assert.ok(panel.indexOf("'落卡'") < panel.indexOf("'已解决'") && panel.indexOf("'已解决'") < panel.indexOf("'驳回'"),
  '按钮顺序：落卡 → 已解决 → 驳回')

/* —— ⑤ 数据源：轻量接口 + 动作后双刷新 —— */
assert.match(source, /function loadPendingRows\(\)[\s\S]{0,220}hubFetch\('\/ingress\/pending\?limit=40'\)/, '只拉待确认队列的轻量接口')
assert.match(source, /setPendingRows\(payload && Array\.isArray\(payload\.pending\) \? payload\.pending : \[\]\)/, '写回列表')
assert.match(source, /return Promise\.all\(\[loadSources\(\), loadPendingRows\(\)\]\)/, '处理完同时刷新来源页与页签')

/* —— ⑥ 进工作台先核对条数，页签数字不会停在旧值 —— */
assert.match(source, /if \(view !== 'brain'\) return\s*\n\s*refreshPendingCount\(\)/, '进工作台刷新待确认条数')

/* —— ⑦ 面板已挂到画布根节点 —— */
assert.match(source, /brainTabBar,\s*\n\s*brainIngressPanel,\s*\n\s*brainPermissionPanel,/, '面板挂载在页签下方')

/* —— ⑧ app 主题（纸面白卡）里的落卡确认必须是墨色 ——
 * 玻璃主题给时间/来源/正文/按钮刷的是浅蓝字，那是给深色玻璃用的；
 * 到白纸上就几乎看不见（用户实测截图）。这些覆盖只能挂在 .dtb-theme-app 下，
 * 玻璃主题的浅蓝规则保持原样。 */
assert.match(source,
  /\.dtb-theme-app \.dtb-brain \.dtb-brain-cards \.dtb-pending \.dtb-pending-text\{color:var\(--dtb-ink\)!important/,
  'app 主题：待确认正文用墨色')
assert.match(source,
  /\.dtb-theme-app \.dtb-brain \.dtb-brain-cards \.dtb-pending \.dtb-src-time,\.dtb-theme-app \.dtb-brain \.dtb-brain-cards \.dtb-pending \.dtb-src-key\{color:var\(--dtb-ink-3\)!important/,
  'app 主题：时间/原因/发送人用次级墨色')
assert.match(source,
  /\.dtb-theme-app \.dtb-brain \.dtb-brain-cards \.dtb-pending \.dtb-src-name\{color:var\(--dtb-link\)!important/,
  'app 主题：来源名用深青')
assert.match(source,
  /\.dtb-theme-app \.dtb-brain \.dtb-brain-cards \.dtb-src-switch\{border:1\.5px solid var\(--dtb-ink\)!important/,
  'app 主题：落卡/已解决/驳回按钮墨色描边')
assert.match(source,
  /\.dtb-theme-app \.dtb-brain \.dtb-brain-cards \.dtb-ingress-pick\{border:1\.5px solid var\(--dtb-ink\)!important/,
  'app 主题：候选工作区按钮墨色描边')
assert.match(source,
  /\.dtb-brain \.dtb-brain-cards \.dtb-src-switch\{[^}]*color:#d9eef8!important/,
  '玻璃主题的浅蓝按钮样式保持不变')

console.log('PASS: 工作台「落卡确认」页签可在脑图内完成 落卡/已解决/驳回，与来源页同源')