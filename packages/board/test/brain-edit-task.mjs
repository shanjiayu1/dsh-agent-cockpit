/* 待执行任务的「编辑」：改内容 / 模式 / 模型，不新建卡、不启动。 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— 入口按钮：待执行列表每一行都要有「编辑」 —— */
const panelAt = source.indexOf('var brainCardsPanel')
const panel = source.slice(panelAt, source.indexOf('var permissionCount', panelAt))
assert.match(panel, /openBrainEditTask\(entry\)/, 'each dormant row opens the edit dialog')
assert.match(panel, /'编辑'/, 'the button is labelled 编辑')

/* —— 打开时把卡片现状回填进弹窗 —— */
const openAt = source.indexOf('      function openBrainEditTask(card) {')
assert.ok(openAt > 0, 'openBrainEditTask exists')
const openFn = source.slice(openAt, source.indexOf('\n      }\n', openAt))
assert.match(openFn, /editingId: card\.id/, 'it remembers which card is being edited')
/* 内容取「实际会执行的那条需求」，没有历史才退回标题。 */
assert.match(openFn, /text: editLatest \|\| card\.title \|\| ''/, 'the task content comes from the latest requirement')
assert.match(openFn, /mode: card\.mode/, 'the mode is prefilled')
assert.match(openFn, /card\.modelProvider \+ '\|' \+ card\.modelId/, 'the model is prefilled as provider|model')
assert.match(openFn, /agent: card\.acpAgent/, 'the ACP agent is prefilled')
assert.match(openFn, /scheduleAt: Number\(card\.scheduleAt\)/, 'the scheduled time is prefilled')
/* 行内「改时间」已并入弹窗，不应再留独立的 inline 编辑状态。 */
assert.doesNotMatch(source, /brainCardsEdit/, '行内改时间状态已经删掉')

/* —— 保存：只 patch 这张卡，绝不走创建/启动分支 —— */
const submitAt = source.indexOf('      function submitBrainNewTask(event) {')
const submit = source.slice(submitAt, source.indexOf('\n      }\n', submitAt))
const editBranch = submit.slice(submit.indexOf('if (task.editingId)'), submit.indexOf('if (scheduled && scheduleAt <= Date.now())'))
assert.ok(editBranch.length > 0, 'the submit handler has an edit branch before the create branch')
assert.match(editBranch, /patchCard\(prev, task\.editingId/, 'it patches the same card')
for (const field of ['title:', 'scheduleAt']) {
  assert.ok(editBranch.includes(field), 'the edit branch writes ' + field)
}
assert.doesNotMatch(editBranch, /addCard\(/, 'editing never creates another card')
assert.doesNotMatch(editBranch, /launchCard\(/, 'editing never launches the task')
assert.match(editBranch, /setBrainNewTask\(null\)/, 'the dialog closes after saving')
assert.match(editBranch, /已更新/, 'saving reports back to the user')

/* —— 追问卡编辑：不覆盖模式/模型，只改内容与时间 —— */
assert.match(editBranch, /if \(!task\.followUpSessionId\) \{/, '追问卡不走「写入模式/模型」那一支')
assert.match(editBranch, /已更新追问/, '编辑追问卡时给出对应提示')

/* —— 改了内容必须落到 history（面板与执行都读最后一条）——
 * 2026-12-03 实测：只 patch title 时列表仍显示原话，用户以为「确定后没有任何改变」。 */
assert.match(editBranch, /if \(textChanged\) \{/, '内容变了才追加需求')
assert.match(editBranch, /kept\.push\(newHistoryEntry\('task', nextText\)\)/, '把新内容作为一条需求写进 history')
assert.match(editBranch, /patchCard\(next, task\.editingId, \{ history: kept \}\)/, 'history 写回同一张卡')
assert.match(editBranch, /findCardByIdIn\(next, task\.editingId\)/, '在待提交的板（next）上取原 history，不能用 boardRef')
assert.ok(editBranch.indexOf('kept.push') < editBranch.indexOf('setBrainNewTask(null)'),
  '先写本地再关弹窗，界面立刻能看到新内容')

/* 中枢记账用中枢 taskId，不是本地卡 id；失败要如实说。 */
assert.match(editBranch, /var mappedEdit = hubState\.tasks\[task\.editingId\]/, '先查中枢映射')
assert.match(editBranch, /hubTaskId = mappedEdit && mappedEdit\.taskId/, '取中枢 taskId')
assert.match(editBranch, /'\/tasks\/' \+ encodeURIComponent\(hubTaskId\) \+ '\/append'/, 'append 打到中枢 taskId')
assert.doesNotMatch(editBranch, /encodeURIComponent\(task\.editingId\) \+ '\/append'/, '不能再拿本地卡 id 当 taskId')
assert.match(editBranch, /中枢没记下这一版/, '中枢拒收时如实提示，避免「改了但没变」的假象')

/* —— 弹窗文案与附件：编辑时不要附件入口 —— */
assert.match(source, /task\.editingId \? '编辑追问 · ' : '建立追问 · '/, '追问卡编辑时标题写「编辑追问」')
assert.match(source, /task\.editingId\s*\?\s*\(task\.busy \? '保存中…' : '保存修改'\)/, 'the primary button says 保存修改')
assert.match(source, /taskFiles\.length && !task\.editingId/, 'attachments are hidden while editing')

/* —— 新建流程不受影响 —— */
assert.match(submit, /var next = addCard\(prev, 'todo', title, task\.workspaceId\)/, 'creating still adds a card')
assert.match(source, /editingId: '',\s*\n\s*workspaceId: workspaceId/, 'new tasks start with no editing id')

console.log('PASS: 待执行任务可编辑内容与模型（只改卡、不新建、不启动）')
