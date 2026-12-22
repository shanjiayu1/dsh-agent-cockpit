import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { ingestRequirement, listPending, quickPendingCommand } from '../lib/ingress.js'
import { createTask } from '../lib/ledger.js'

/* 两条入站通道（iLink 网关 + dsh-im bridge）会同时看到同一条微信消息，
 * 各自调一次 quickPendingCommand；两边的外部 id 完全不同
 * （weixin:<msgId> vs im:<session>:<ts>），所以按消息 id 去重对不上。
 * 2026-11-29 实测 #83/#84：用户在微信回「4」，
 * 一次按第一条 pending 的候选 4 追加到 MG「数据分析报告」（对的），
 * 另一次按第二条 pending 的候选 4 追加到「手机app · UI美化」（跑偏）。
 * 修复：按「来源 + 发送者 + 原文」认领，120 秒窗口内只允许消耗一条待确认。 */

const SENDER = '鸿创 华西公卫'

function setup() {
  const db = openHubDb()
  const mg = registerProject(db, {
    workspaceId: 'ws-mg', rootPath: path.join(os.tmpdir(), 'dup2-mg'), title: '261023MG研究数据', now: 100
  })
  const app = registerProject(db, {
    workspaceId: 'ws-app', rootPath: path.join(os.tmpdir(), 'dup2-app'), title: '手机app', now: 100
  })
  createTask(db, { projectId: mg.projectId, title: '数据分析报告', now: 110 })
  createTask(db, { projectId: app.projectId, title: 'UI美化', now: 110 })
  return { db, mg, app }
}

function queuePending(db, project, text, now, sender) {
  try {
    ingestRequirement(db, {
      channel: 'wechat', text, sender: sender || SENDER,
      attribution: { action: 'new', projectId: project.projectId, confidence: 0.3, reason: '低置信' },
      now
    })
  } catch (error) {
    assert.equal(error.code, 'WORKSPACE_AMBIGUOUS')
  }
  return listPending(db, { status: 'pending' }).pending[0]
}

test('同一条微信回复只消耗一条待确认，第二次判 duplicate', (t) => {
  const { db, mg, app } = setup()
  t.after(() => db.close())
  const text = 'mg研究 这里44周，可以替换成48周吗？'
  queuePending(db, mg, text, 1000)
  queuePending(db, app, text, 2000)
  assert.equal(db.prepare("SELECT COUNT(*) c FROM ingress_pending WHERE status='pending'").get().c, 2)

  /* 网关侧：带自己那套 sourceRef */
  const first = quickPendingCommand(db, { source: 'wechat', sender: SENDER, text: '确认', sourceRef: 'weixin:7532769791002634000', now: 3000 })
  assert.ok(first, '第一次应被识别')
  assert.equal(first.command, 'confirm')
  assert.ok(first.task, '第一次应真的落卡')

  /* bridge 侧：完全不同的 sourceRef，但同一句话、同一个人 */
  const second = quickPendingCommand(db, { source: 'wechat', sender: SENDER, text: '确认', sourceRef: 'im:session-e3798ac2:1795952282129', now: 3002 })
  assert.ok(second, '第二次也应被识别为命令（不能当新需求）')
  assert.equal(second.command, 'duplicate', '第二次必须判 duplicate')
  assert.equal(second.task, null, '第二次不能再落卡')

  assert.equal(db.prepare("SELECT COUNT(*) c FROM ingress_pending WHERE status='pending'").get().c, 1, '只消耗一条')
})

test('窗口过期后同样的回复可以再用（不永久封死）', (t) => {
  const { db, mg, app } = setup()
  t.after(() => db.close())
  queuePending(db, mg, '第一条', 1000)
  queuePending(db, app, '第二条', 2000)

  const first = quickPendingCommand(db, { source: 'wechat', sender: SENDER, text: '确认', now: 3000 })
  assert.equal(first.command, 'confirm')

  /* 5 分钟后再回同样的「确认」，120 秒窗口已过，应正常生效 */
  const later = quickPendingCommand(db, { source: 'wechat', sender: SENDER, text: '确认', now: 3000 + 5 * 60 * 1000 })
  assert.ok(later, '过了窗口仍应被识别')
  assert.equal(later.command, 'confirm', '过了窗口应能再次确认')
})

test('不同发送者的同样文字互不影响', (t) => {
  const { db, mg, app } = setup()
  t.after(() => db.close())
  queuePending(db, mg, '给甲的', 1000, '甲')
  queuePending(db, app, '给乙的', 2000, '乙')

  const a = quickPendingCommand(db, { source: 'wechat', sender: '甲', text: '确认', now: 3000 })
  assert.equal(a.command, 'confirm')
  const b = quickPendingCommand(db, { source: 'wechat', sender: '乙', text: '确认', now: 3001 })
  assert.ok(b, '乙的确认也应被识别')
  assert.equal(b.command, 'confirm', '不同人各自生效')
})