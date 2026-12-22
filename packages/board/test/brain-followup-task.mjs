/* 会话球右键「建立追问」：排一条定时追问，到点发回原会话；沿用原对话模型，
 * 不新建工作区任务、不另起会话。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— 入口：会话球右键菜单 —— */
const sessionMenu = source.slice(source.indexOf('function renderBrainSessionMenu()'), source.indexOf('function saveBrainSessionRename'))
assert.match(sessionMenu, /'建立追问'/, '会话球右键菜单里有建立追问')
assert.match(sessionMenu, /openBrainFollowUpTask\(sessionId, title\)/, '点击后打开追问弹窗')
assert.match(sessionMenu, /沿用原对话模型/, 'tooltip 说明模型沿用原对话')
assert.ok(sessionMenu.indexOf("'建立追问'") < sessionMenu.indexOf("'归档对话'"), '建立追问排在归档/改名之前')

/* —— 追问弹窗：绑会话、不选模型、不换工作区 —— */
const openFollow = source.slice(source.indexOf('function openBrainFollowUpTask'), source.indexOf('function renderBrainSessionMenu'))
assert.match(openFollow, /followUpSessionId: sessionId/, '弹窗记住要发回哪个会话')
assert.match(openFollow, /followUpTitle:/, '标题用会话名')
assert.match(openFollow, /workspaceId: workspaceId/, '工作区沿用会话归属，不给用户另选')
assert.match(openFollow, /model: '',[\s\S]{0,60}agent: ''/, '默认不覆盖模型')

/* —— 弹窗文案：说明是追问、目标对话、模式与模型 —— */
assert.match(source, /task\.editingId \? '编辑追问 · ' : '建立追问 · '/, '弹窗标题标明追问（编辑时是编辑追问）')
assert.match(source, /到点后作为追问发回这个会话，模型沿用原对话/, '占位文案说明行为')
/* 追问卡不选模式/模型，但要把目标对话、模式、模型显示出来。 */
assert.match(source, /'目标对话'/, '显示发到哪个对话框')
assert.match(source, /sessionModeLabel\(followSummary\)/, '显示该对话当前的模式')
assert.match(source, /sessionModelLabel\(followSummary\)/, '显示该对话当前的模型')
assert.match(source, /沿用该对话当前的模式与模型，不新建会话/, '说明沿用原对话设置')
assert.match(source, /function sessionModeLabel\(summary\)/, '有取会话模式的实现')
assert.match(source, /function sessionModelLabel\(summary\)/, '有取会话模型的实现')
assert.match(source, /task\.followUpSessionId\s*\?\s*\(task\.busy \? '处理中…' : \(task\.scheduleAt \? '排定追问' : '立即追问'\)\)/, '主按钮是排定/立即追问')

/* —— 待执行列表要有类型标识：新建 / 追问 —— */
const pendingPanel = source.slice(source.indexOf('var brainCardsPanel'), source.indexOf('var permissionCount'))
assert.match(pendingPanel, /dtb-brain-cards-kind/, '每行带类型标记')
assert.match(pendingPanel, /isFollow \? '追问' : '新建'/, '追问卡标「追问」，其余标「新建」')
assert.match(pendingPanel, /followTitle/, '追问卡还显示目标对话名')
assert.match(source, /\.dtb-brain-cards-kind\.follow/, '追问标记有独立配色')

/* —— 编辑追问卡时也要认出追问身份 —— */
const openEdit = source.slice(source.indexOf('function openBrainEditTask(card)'), source.indexOf('function newTaskScheduleValue'))
assert.match(openEdit, /isBrainFollowUpCard\(card\)/, '编辑时用合成判定识别追问卡')
assert.match(openEdit, /followUpSessionId: editFollow/, '把追问身份带进弹窗')
assert.match(openEdit, /followUpTitle: editFollowTitle/, '带上目标对话名')

/* —— 中枢投影不返回 followUp：必须靠本地索引补回，否则下次同步变回「新建」 —— */
assert.match(source, /var BRAIN_FOLLOWUP_KEY = 'dsh\.my-taskboard\.brain\.followUps\.v1'/, '有本地追问索引键')
assert.match(source, /function readBrainFollowUps\(\)/, '能读索引')
assert.match(source, /function applyBrainFollowUps\(cards\)/, '读板时把标记补回卡片')
assert.match(source, /markBrainFollowUp\(followCard\.id, task\.followUpSessionId, scheduleAt\)/, '建追问卡时写索引（带计划时间）')
assert.match(source, /function isBrainFollowUpCard\(card\)/, '统一的追问身份判定')
const snapshotSync = source.slice(source.indexOf('if (payload.board) {'), source.indexOf('if (Array.isArray(payload.changed)'))
assert.match(snapshotSync, /applyBrainFollowUps/, '全量快照要补追问标记')
assert.match(source, /hubState\.snapshot = mergeHubChanged[\s\S]{0,240}applyBrainFollowUps/, '增量合并也要补追问标记')

/* —— 提交：卡片绑到原会话、打 followUp 标记、不写模型、不新建工作区任务 —— */
const submit = source.slice(source.indexOf('function submitBrainNewTask(event)'), source.indexOf('function renderBrainNewTask()'))
const followBranch = submit.slice(submit.indexOf('if (task.followUpSessionId)'), submit.indexOf("setNotice('已发追问"))
assert.ok(followBranch.length > 0, '提交里有追问分支')
assert.match(followBranch, /sessionId: task\.followUpSessionId/, '卡片绑定原会话')
assert.match(followBranch, /followUp: true/, '打上追问标记，走追问提示词')
assert.match(followBranch, /modelProvider: '',\s*\n\s*modelId: '',/, '不写模型，沿用原对话')
assert.match(followBranch, /scheduleAt: scheduleAt/, '保留执行时间')
assert.match(followBranch, /sendSessionFollowDirect\(followSession, followText, followAttached\)/, '立即追问直接投进原会话，不建卡')
assert.doesNotMatch(followBranch, /openSession\(/, '不跳去项目页')

/* —— 定时追问点「运行」时：直投原会话并归档，不再领中枢许可 —— */
const launch = source.slice(source.indexOf('function launchCard('), source.indexOf('if (hubState.mode === \'hub\' && !permit)'))
assert.match(launch, /if \(card\.followUp && card\.sessionId && !permit\)/, '追问卡有独立投递分支')
assert.match(launch, /sendSessionFollowDirect\(followSession, followText, followFiles\)/, '运行追问 = 往原会话发一条')
assert.match(launch, /moveCard\(next, card\.id, 'done', null\)/, '发完归档，避免重复出现在待执行')

/* —— 运行：追问内容原样发出，不加「任务：」前缀 —— */
const prompt = source.slice(source.indexOf('function buildPrompt(card, resumeFromSession)'), source.indexOf('var lines = ['))
assert.match(prompt, /if \(card && card\.followUp\) return String\(card\.title \|\| ''\)\.trim\(\)/, '追问直接发原文')

/* 追问卡虽然带 sessionId 也要显示；中枢投影里没有 followUp 字段，所以还按
 * 「定了时间」兜底放行。没发出去前不进已执行。 */
const dormant = source.slice(source.indexOf('var dormantCards = []'), source.indexOf('/* 定了时间的按时间先后排在前面'))
assert.match(dormant, /!isFollowCard && !waitingSchedule\) continue/, '追问卡（带 sessionId）仍属于待执行')
const executed = source.slice(source.indexOf('function brainExecutedToday('), source.indexOf('return Object.keys(best)'))
assert.match(executed, /card\.followUp && !card\.launchedAt\) continue/, '排定但未发出的追问不混进已执行')

console.log('PASS: 会话球右键可排「追问」，发回原会话并沿用原对话模型')