import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { appendRequirement, createTask } from '../lib/ledger.js'
import { ingestRequirement, listPending } from '../lib/ingress.js'

/* 待确认候选只留 5 个名额。曾经完全按「全局关键词相似度」填充，导致归属工作区
 * 自己的卡被别的工作区噪音卡挤掉——2026-11-23 实测：#78 一条 MG 数据分析追问，
 * MG 的「数据分析报告」检索排第 9，候选里只剩视频/Super Agent/手机app/看板四张
 * 无关卡，用户压根没法选「追加到 MG 现有对话」。
 *
 * 期望：归属工作区自己的活跃卡优先占名额（最多 3 张），其余再按关键词补。 */

function setup() {
  const db = openHubDb()
  /* 归属工作区：卡标题与查询词毫无重叠，纯靠「同工作区」才该被选中。 */
  const mg = registerProject(db, {
    workspaceId: 'ws-mg',
    rootPath: path.join(os.tmpdir(), 'cand-priority-mg'),
    title: 'MG研究数据',
    now: 100
  })
  const mgTask = createTask(db, { projectId: mg.projectId, title: '数据分析报告', now: 110 }).task
  appendRequirement(db, { taskId: mgTask.id, text: '整理统计报告', now: 120 })

  /* 噪音工作区：6 张卡标题全是查询词，按纯关键词排序会全部排在 MG 前面。 */
  const noise = registerProject(db, {
    workspaceId: 'ws-noise',
    rootPath: path.join(os.tmpdir(), 'cand-priority-noise'),
    title: '视频',
    now: 100
  })
  for (let i = 0; i < 6; i += 1) {
    const created = createTask(db, {
      projectId: noise.projectId,
      title: `第四周 ADL 比较 治疗前 置信区间 针次 ${i}`,
      now: 130 + i
    }).task
    appendRequirement(db, { taskId: created.id, text: '第四周的比较 治疗前ADL 置信区间 针次对应周', now: 200 + i })
  }
  return { db, mg, mgTask, noise }
}

const TEXT = '这里为什么要与第四周的比较 不是有治疗前的ADL吗 这个对吗 第4针 8针 12针 16针 分别对应4 12 30 28 这些周 下面的各个图 最后一个点 没有置信区间吗'

function ingestWithLowConfidence(db, mg) {
  try {
    ingestRequirement(db, {
      channel: 'wechat',
      text: TEXT,
      sender: '鸿创 华西公卫',
      attribution: { action: 'new', projectId: mg.projectId, confidence: 0.3, reason: 'MG 数据图表追问' },
      now: 3000
    })
  } catch (error) {
    /* 低置信会抛 WORKSPACE_AMBIGUOUS，但 pending 已经写进去了。 */
    assert.equal(error.code, 'WORKSPACE_AMBIGUOUS')
  }
  const listed = listPending(db, { status: 'pending' })
  assert.ok(listed.pending.length >= 1, '应写入一条待确认')
  return listed.pending[0]
}

test('归属工作区自己的卡必须出现在追加候选里', (t) => {
  const { db, mg, mgTask } = setup()
  t.after(() => db.close())
  const pending = ingestWithLowConfidence(db, mg)
  const own = pending.candidates.find((item) => item.taskId === mgTask.id)
  assert.ok(own, 'MG 的「数据分析报告」应作为追加候选出现')
  assert.equal(own.intent, 'append')
  assert.equal(own.workspaceId, mg.workspaceId)
  assert.equal(own.kind, 'task')
})

test('自己的卡排在噪音卡前面', (t) => {
  const { db, mg, mgTask } = setup()
  t.after(() => db.close())
  const pending = ingestWithLowConfidence(db, mg)
  const ownIndex = pending.candidates.findIndex((item) => item.taskId === mgTask.id)
  const noiseIndex = pending.candidates.findIndex(
    (item) => item.kind === 'task' && item.taskId !== mgTask.id
  )
  assert.ok(ownIndex >= 0, '自己的卡要在候选里')
  if (noiseIndex >= 0) assert.ok(ownIndex < noiseIndex, '自己的卡应排在同工作区优先的位置')
})

test('候选总数仍然不超过 5 个', (t) => {
  const { db, mg } = setup()
  t.after(() => db.close())
  const pending = ingestWithLowConfidence(db, mg)
  assert.ok(pending.candidates.length <= 5, `候选不应超过 5 个，实际 ${pending.candidates.length}`)
})

test('同工作区最多占 3 个名额，剩余留给关键词相近卡', (t) => {
  const db = openHubDb()
  t.after(() => db.close())
  const mg = registerProject(db, {
    workspaceId: 'ws-many',
    rootPath: path.join(os.tmpdir(), 'cand-priority-many'),
    title: 'MG研究数据',
    now: 100
  })
  /* 同工作区放 5 张卡，全部不该被顶掉，但最多只占 3 个名额。 */
  for (let i = 0; i < 5; i += 1) {
    createTask(db, { projectId: mg.projectId, title: `报告分段 ${i}`, now: 110 + i })
  }
  const pending = ingestWithLowConfidence(db, mg)
  const ownCount = pending.candidates.filter((item) => item.workspaceId === mg.workspaceId && item.kind === 'task').length
  assert.ok(ownCount <= 3, `同工作区卡最多 3 张，实际 ${ownCount}`)
  assert.ok(ownCount >= 1, '至少列一张同工作区的卡')
})