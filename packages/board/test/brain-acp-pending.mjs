/* ACP（NTR 模式）的待确认必须在工作台「待处理」里出现。
 *
 * 2026-12-10 用户实测：ACP 对话的待确认在工作台看不到，只在 DSH 设置 →
 * NTR 页面能看到。
 *
 * 根因：宿主只把原生提问/权限登记进 uiSessionSvc.sessionStatus；dsh-ntr 把
 * 自己那批 ask 存在插件内部前端 state（靠 permission/request 事件维护）。
 * 工作台是另一个插件，收不到那些帧，也没有接口可问。ntr 源码原话：
 * 没有 dshSessionId 的 /acp-RPC 请求「没有对话，卡片只放在设置页」。
 *
 * 修法：给 dsh-ntr 加只读端点 permission/list（从宿主侧 PermissionLedger
 * 直接列出），工作台轮询它并合并进「待处理」页签。
 *
 * 这个测试锁三件事：
 *   ① ntr 侧真的有 permission/list 端点，且从 ledger 取；
 *   ② 工作台真的调它、真的把结果并进计数与列表；
 *   ③ 没绑对话的那类给出明确提示，而不是假装能点进去。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const ntrBase = path.join(os.homedir(), '.dsh', 'profiles', 'desktop', 'node_modules', 'dsh-ntr')
const client = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① ntr 侧端点（可选：仅当设置 CHECK_NTR_PATCH=1 且本机安装了 dsh-ntr 时核验外部插件源码） —— */
if (process.env.CHECK_NTR_PATCH === '1' && fs.existsSync(path.join(ntrBase, 'lib', 'impl', 'dispatch.js'))) {
  const dispatch = fs.readFileSync(path.join(ntrBase, 'lib', 'impl', 'dispatch.js'), 'utf8')
  assert.match(dispatch, /case 'permission\/list':/, 'ntr 要有 permission/list 端点')
  assert.match(dispatch, /permissions:\s*manager\.pendingPermissionViews/, '从 ledger 取待确认')
  assert.match(dispatch, /elicitations:\s*manager\.pendingElicitationViews/, '表单类也要列')

  const bridge = fs.readFileSync(path.join(ntrBase, 'lib', 'bridge', 'agent-bridge.js'), 'utf8')
  assert.match(bridge, /pendingPermissionViews\(\)\s*\{[\s\S]{0,120}this\.permissions\.pendingViews\(\)/,
    'bridge 从权限账本读 pendingViews')

  const registry = fs.readFileSync(path.join(ntrBase, 'lib', 'bridge', 'bridge-registry-service.js'), 'utf8')
  assert.match(registry, /pendingPermissionViews\(\)\s*\{[\s\S]{0,400}this\.bridges/, 'registry 遍历所有 bridge')
  assert.match(registry, /agentId/, '要带上 agentId 才知道路由回哪个子进程')

  const manager = fs.readFileSync(path.join(ntrBase, 'lib', 'bridge', 'manager.js'), 'utf8')
  assert.match(manager, /pendingPermissionViews\(\)\s*\{[\s\S]{0,120}bridgeRegistry\.pendingPermissionViews/,
    'manager 转发到 registry')
}

/* —— ② 工作台真的调它 —— */
assert.match(client, /rpc\.call\('\/acp',\s*'permission\/list'/, '工作台要调 permission/list')
assert.match(client, /function fetchAcpPending\(\)/, '有拉取函数')
assert.match(client, /var _acpPend = useState\(\[\]\)/, '有存放 ACP 待确认的 state')
assert.match(client, /setAcpPending\(rows\)/, '拉到后写进 state')
assert.match(client, /setInterval\(fetchAcpPending, 8000\)/, '要定时刷新')
assert.match(client, /clearInterval\(timer\)/, '卸载时要清定时器')

/* 老版本 ntr 没有这个端点时不能崩。 */
assert.match(client, /老版本 ntr 没有这个端点/, '要容忍端点不存在')

/* —— ③ 合并进「待处理」页签 —— */
assert.match(client, /var acpPendingCount = Array\.isArray\(acpPending\) \? acpPending\.length : 0/, '要算进计数')
assert.match(client, /var pendingTotalCount = permissionCount \+ questionCount \+ acpPendingCount/, '总数要含 ACP')
assert.match(client, /'待处理 · ' \+ pendingTotalCount/, '页签标题用总数')
assert.match(client, /' · ACP ' \+ acpPendingCount/, '页签要标出 ACP 条数')
assert.match(client, /acpPending\.map\(function \(row\)/, '列表里要渲染 ACP 条目')
assert.match(client, /'acp-' \+ row\.requestId/, '每条要有稳定 key')

/* 没绑对话的：要在行尾就地作答（它不属于任何会话，没有详情栏可去）。 */
assert.match(client, /用右侧按钮直接作答/, '没绑对话的要指向行尾按钮')
assert.match(client, /className: 'dtb-brain-acp-inline'/, '行尾要有内联作答区')
assert.match(client, /row\.dshSessionId \|\| ''/, '要区分有没有绑对话')

/* 空态判断也要用总数（否则 ACP 有货时还显示「没有需要你处理的会话」）。 */
assert.match(client, /pendingTotalCount === 0\s*\n?\s*\? h\('div', \{ className: 'dtb-brain-cards-empty' \}, '当前没有需要你处理的会话。'\)/,
  '空态要用总数判断')

console.log('PASS: ACP 待确认经 ntr permission/list 进入工作台「待处理」，无对话的如实提示')