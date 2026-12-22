/* 编辑「定时追问」时也要显示目标工作区（脑图上的名字）。
 *
 * 2026-12-07 用户要求：待执行里的定时追问任务，点「编辑」后要和新建定时任务
 * 一样，能看出这条会落到哪个工作区。
 *
 * 原来两处都不显示：
 *   ① 弹窗标题对追问卡只写「编辑追问 · 会话名」，没有工作区；
 *   ② 工作区那一行对追问卡整行返回 null（因为它不选工作区）。
 * 结果编辑一条定时追问时，完全看不到它属于哪个工作区。
 *
 * 约定：追问卡的工作区由原会话决定、不可改，所以走「只读展示」那条分支，
 * 而不是像新建那样给选择器。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/* —— ① 工作区行：追问卡不能再整行返回 null —— */
assert.doesNotMatch(source, /var taskWorkspaceRow = task\.followUpSessionId\s*\?\s*null/,
  '追问卡不能再把工作区行整行省掉')
assert.match(source, /var taskWorkspaceRow = h\('div', \{ className: 'dtb-brain-task-ws' \}/,
  '工作区行对所有弹窗都要渲染')

/* 追问卡与编辑卡共用「只读展示」分支：都不可改。 */
assert.match(source, /\(task\.editingId \|\| task\.followUpSessionId\)/,
  '编辑任务和追问卡都走只读展示')
assert.match(source, /'（创建后不可改）'/, '只读态要说明不可改')
assert.match(source, /追问发回原会话所在工作区/, '追问卡要说明工作区由原会话决定')

/* 新建任务仍然给选择器（不能被顺手改成只读）。 */
assert.match(source, /className: 'dtb-brain-task-ws-btn'/, '新建任务仍有工作区选择器')
assert.match(source, /toggleTaskWorkspacePanel\(\)/, '选择器仍可展开')

/* —— ② 标题带上工作区名 —— */
assert.match(source, /'编辑追问 · ' : '建立追问 · '\) \+ task\.followUpTitle \+/,
  '追问标题后面要接工作区')
assert.match(source, /task\.workspaceTitle \? '（' \+ task\.workspaceTitle \+ '）' : ''/,
  '有工作区名才加括号，没有就不加空括号')

/* —— ③ 追问卡的 workspaceId 要能从原会话推断 —— */
assert.match(source, /var editWorkspaceId = card\.workspaceId \|\|/,
  '优先用卡片自带的工作区')
assert.match(source, /brainOwner\(editFollowSummary \|\| \{ id: editFollow \}\)/,
  '卡片没带时从原会话推断（中枢投影里追问卡的 workspaceId 常为空）')
assert.match(source, /workspaceId: editWorkspaceId,/, '写入弹窗状态')
assert.match(source, /workspaceTitle: wsLabel\(editWorkspaceId\)/, '标题按工作区取名')

/* —— ④ 建立追问的入口本来就有工作区，别被改坏 —— */
assert.match(source, /followUpSessionId: sessionId,\s*\n\s*followUpTitle:[^\n]*\n\s*workspaceId: workspaceId,\s*\n\s*workspaceTitle: wsLabel\(workspaceId\)/,
  '建立追问时也要带上工作区与名字')

console.log('PASS: 编辑定时追问时显示目标工作区（标题与工作区行都有，且标明不可改）')