import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

/* 定时追问执行后仍留在待执行面板的根因：
 * 看板用 card.launchedAt > 0 判断「跑过没」（client.js 的 ranBefore）。
 * 前端点「运行」会 patch launchedAt，但定时走 Host 的 deliverRequirement
 * 不写这个字段 → 投递成功、模型跑完，卡片却仍在待执行面板。
 * 2026-12-07 实测 f42acbac / cc422814 两条都中招。 */

const file = new URL('../index.js', import.meta.url)

test('定时投递成功后会回写 launchedAt', (t) => {
  const src = fs.readFileSync(file, 'utf8')
  const lines = src.split('\n')
  /* 找到 deliverRequirement 的定时分支 */
  const di = lines.findIndex((l) => /deliverRequirement\(db, ctx, \{ taskId: row\.task_id/.test(l))
  assert.ok(di > 0, '找得到定时分支的 deliverRequirement')
  /* 在它后面一段里必须有 updateTaskMeta 写 launchedAt */
  const window = lines.slice(di, di + 30).join('\n')
  assert.ok(/updateTaskMeta\(db, \{[^}]*launchedAt/.test(window),
    '投递成功后必须写 launchedAt，否则卡片会一直留在待执行面板')
})

test('回写用投递时刻，不是启动时刻', (t) => {
  const src = fs.readFileSync(file, 'utf8')
  assert.ok(/const firedAt = Date\.now\(\)/.test(src), '应有统一的触发时刻')
  assert.ok(/launchedAt:\s*firedAt/.test(src), 'launchedAt 用 firedAt')
})

test('回写失败不能让整个定时任务失败（只是 warn）', (t) => {
  const src = fs.readFileSync(file, 'utf8')
  const lines = src.split('\n')
  const ui = lines.findIndex((l) => /updateTaskMeta\(db, \{[^}]*launchedAt/.test(l))
  assert.ok(ui > 0)
  const window = lines.slice(ui - 1, ui + 5).join('\n')
  assert.ok(/try\s*\{/.test(window) && /catch/.test(window), '回写要包 try/catch')
})

test('已执行的两条卡历史数据已补齐 launchedAt', (t) => {
  const db = new DatabaseSync(path.join(os.homedir(), '.dsh', 'dsh-super-hub', 'hub.sqlite'), { readOnly: true })
  t.after(() => db.close())
  for (const pref of ['f42acbac', 'cc422814']) {
    const row = db.prepare('SELECT card_meta, assignment_session_id FROM tasks WHERE task_id LIKE ?').get(pref + '%')
    assert.ok(row, pref + ' 卡存在')
    const meta = JSON.parse(row.card_meta || '{}')
    assert.ok(Number(meta.launchedAt) > 0, pref + ' 应有 launchedAt')
    assert.ok(row.assignment_session_id, pref + ' 应有会话')
  }
})