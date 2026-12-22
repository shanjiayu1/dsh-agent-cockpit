/* 「工作区详情」的版式口径（0.94.0 定稿）。
 *
 * 用户原话：「工作区详情布局重新优化一下」，随后确认要留的是
 * 名称、目录路径、已确认记忆、星球名称、工作区职责、默认对话权限、
 * 绑定技能、已绑信息来源（「需要选择按钮」= 技能与信息来源各给一颗按钮）。
 *
 * 这里守住两件事：
 *   ① 八块都在，且按这个顺序排（先读后改：身份 → 记忆 → 可改的设置）；
 *   ② 撤掉的那几块不能偷偷回来——记忆父工作区、任务数、对话显隐、
 *      解析来源、生效技能。它们要么改到右键菜单，要么本来就没用。
 *
 * 「目录状态」是唯一有条件保留的例外：文件夹丢了 / 身份冲突 / 中枢拒绝
 * 改层级时，没有「重新定位文件夹」就再也救不回来，所以它只在真出问题时出现。
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const a = source.indexOf('var entry = skillEntryForWorkspace(pickItem.id)')
assert.ok(a >= 0, 'missing the workspace detail block')
const b = source.indexOf('var hoverSession = brainHoverSession', a)
assert.ok(b > a, 'missing the end of the workspace detail block')
const detail = source.slice(a, b)

/* —— ① 八块都在 —— */
const required = [
  ["pickItem.title", '工作区名称（标题行）'],
  ["pickItem.path", '目录路径'],
  ["'已确认记忆 · '", '已确认记忆按钮'],
  ["'工作区名称'", '工作区名称'],
  ["'工作区职责（每轮注入对话）'", '工作区职责'],
  ["'默认对话权限'", '默认对话权限'],
  ["'绑定技能'", '绑定技能'],
  ["'已绑信息来源'", '已绑信息来源']
]
required.forEach(function (pair) {
  assert.ok(detail.indexOf(pair[0]) >= 0, 'missing ' + pair[1] + ' (' + pair[0] + ')')
})

/* —— ② 顺序固定：先身份，再记忆，再可改设置 —— */
const order = ["pickItem.path", "'已确认记忆 · '", "'工作区名称'", "'工作区职责（每轮注入对话）'", "'默认对话权限'", "'绑定技能'", "'已绑信息来源'"]
for (let i = 1; i < order.length; i++) {
  assert.ok(detail.indexOf(order[i - 1]) < detail.indexOf(order[i]),
    order[i - 1] + ' must come before ' + order[i])
}

/* —— ②a 已确认记忆按钮旁有「记忆图谱」按钮，打开工作台内当前工作区的记忆图谱 —— */
assert.match(detail, /dtb-brain-side-open-row/, '记忆与记忆图谱按钮并排同一个 row')
assert.match(detail, /dtb-brain-graph-btn/, 'the memory-graph button exists')
assert.match(detail, /'记忆图谱'/, 'the memory-graph button label')
assert.match(detail, /onClick:function\(\)\{openWorkspaceMemoryGraph\(pickItem\.id\)\}/,
  'the memory-graph button opens the graph for THIS workspace')
/* 打开的是本插件自己的 MemoryStarGraph（工作台内），不是跳到 obsidian 面板。 */
assert.match(source, /function openWorkspaceMemoryGraph\(workspaceId\)/,
  'the open helper exists')
assert.match(source, /focusBrainRoot\(workspaceId\)/,
  'it focuses the graph on the selected workspace')
assert.match(source, /setBrainMemoryGraph\(true\)/,
  'it opens the in-workbench memory graph')
assert.doesNotMatch(source, /function openObsidianGraph/, 'no old cross-plugin Obsidian helper')
assert.doesNotMatch(source, /OBSIDIAN_PANEL_KEY|OBSIDIAN_DSH_GRAPH_VIEW/, 'no old Obsidian panel constants')

/* —— ②b 名称与职责默认只读：显示当前值 + 「修改」按钮，点开才出输入框 —— */
assert.match(detail, /brainAliasEditing\s*\n\s*\? h\('div', \{ className: 'dtb-brain-alias-row' \}/,
  '名称默认只读，点「修改」才切到输入框')
assert.match(detail, /brainIdentityEditing\s*\n\s*\? h\('div', \{ className: 'dtb-brain-alias-row' \}/,
  '职责默认只读，点「修改」才切到输入框')
/* 只读态两边都要有一颗「修改」按钮（各自分支里）。 */
const modifyBtns = detail.match(/'修改'\)\)/g) || []
assert.ok(modifyBtns.length >= 2, '名称与职责各有一颗「修改」按钮')
/* 两个编辑态独立，切工作区时一起归零。 */
assert.match(source, /setBrainAliasEditing\(false\)\s*\n\s*setBrainIdentityEditing\(false\)/,
  '切工作区时收起两处输入框')

/* —— ③ 撤掉的块不能再回来 —— */
;["'记忆父工作区'", "'任务数'", "'解析来源'", "'生效技能'"].forEach(function (label) {
  assert.equal(detail.indexOf(label), -1, label + ' 已经从工作区详情里撤掉')
})
/* 「对话」这一行撤了；但 brainHiddenSessions 的右键开关还在（别删错东西）。 */
assert.doesNotMatch(detail, /'已隐藏（右键可显示）'/, 'the 对话 row is gone')
assert.match(source, /brainHiddenSessions/, 'the hide/show toggle itself is untouched')

/* —— ④ 「已确认记忆」就地展开，不打开待确认记忆面板 —— */
assert.match(detail, /experienceScope === pickItem\.id && experienceKeyOpen \? renderExperienceKeyBlock\(\) : null/,
  'KEY entries render inside the detail panel')
assert.doesNotMatch(detail, /setExperienceOpen\(true\)/, 'the detail panel never opens the pending-memory panel')
assert.doesNotMatch(detail, /'待确认记忆 · '/, '待确认记忆入口不在工作区详情里')

/* —— ⑤ 权限 / 技能 / 信息来源：只读显示在左、按钮统一放行尾 —— */
assert.match(detail, /brainPermissionEditing\s*\n\s*\? h\('div', \{ className: 'dtb-brain-alias-row' \}/,
  '权限默认只读，点「修改」才出下拉框')
assert.match(detail, /setBrainPermissionEditing\(true\)/, '权限有修改按钮')
assert.match(detail, /openSkillEditor\('workspace', \{ workspaceId: pickItem\.id, title: pickItem\.title \}\)/,
  'the skill block can open the skill picker')
assert.match(detail, /ownSkills\.length \? ownSkills\.join\('、'\) : '未绑定：没有额外引导这个工作区的对话'/,
  'the skill value is shown read-only on the left')
assert.match(detail, /openWsSources\(pickItem\.id, pickItem\.title\)/, 'the sources block can open the picker')
assert.match(detail, /boundSources\.length \? '修改' : '绑定'/, 'the sources button sits at the row end')

/* —— ⑥ 目录状态只在出问题时出现，且带救援入口 —— */
assert.match(detail, /var dirProblem = pickItem\.status !== 'available' \|\| !!pickItem\.notice \|\| !!workspaceRegistryError/,
  'the 目录状态 block is conditional on something actually being wrong')
assert.match(detail, /var undoHere = !!\(workspaceUndo && workspaceUndo\.id === pickItem\.id\)/,
  '撤销层级调整 only shows when the undo target is this very workspace')
assert.match(detail, /if \(!dirProblem && !undoHere\) return null/,
  'a healthy workspace shows no 目录状态 block at all')
assert.match(detail, /locateWorkspace\(pickItem\.id\)/, 'the rescue path re-locates the folder')
assert.match(detail, /changeWorkspaceParent\(workspaceUndo\.id, workspaceUndo\.parentId, true\)/, 'the rescue path can undo a parent change')

console.log('PASS: 工作区详情只留八块（名称/路径/已确认记忆/星球名称/职责/权限/技能/信息来源），撤掉的块没有回来，目录异常仍可救援')
