/**
 * 回归：外部渠道的 create_mode=confirm 必须挡住「追问直投」。
 * 2026-11-23 实测事故：微信收到「修改完了吗」，模型判成 ask，
 * 消息被静默投进 MG 数据分析会话并执行，中枢不留任何 ingress 记录。
 * 修复：index.js 的 ask 捷径只在 auto 渠道生效。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { getSource, listSources, patchSource } from '../lib/sources.js'

function setup() {
  const db = openHubDb()
  registerProject(db, {
    workspaceId: 'w1',
    rootPath: 'C:\\fake\\ask-guard',
    title: 'ask guard',
    now: 100
  })
  return db
}

/* 与 index.js 的 ask 捷径完全一致的判定。 */
function askAllowed(db, sourceKey) {
  const src = getSource(db, sourceKey)
  return Boolean(src) && src.createMode === 'auto'
}

test('外部渠道默认 confirm，追问不得直投', t => {
  const db = setup()
  t.after(() => db.close())
  assert.equal(getSource(db, 'wechat').createMode, 'confirm')
  assert.equal(askAllowed(db, 'wechat'), false, '微信必须挡住')
  assert.equal(askAllowed(db, 'wecom'), false, '企微必须挡住')
  /* mobile 已从 sources 删除：手机页面走桥接 /tasks/create，从不经过中枢 ingest。 */
  assert.equal(getSource(db, 'mobile'), null, '手机来源已下线')
  assert.equal(askAllowed(db, 'mobile'), false, '未登记渠道一律挡住')
})

test('本机看板是 auto，允许直投', t => {
  const db = setup()
  t.after(() => db.close())
  assert.equal(getSource(db, 'direct').createMode, 'auto')
  assert.equal(askAllowed(db, 'direct'), true)
})

test('切成 auto 才放行，切回 confirm 立即恢复拦截', t => {
  const db = setup()
  t.after(() => db.close())
  assert.equal(askAllowed(db, 'wechat'), false)
  patchSource(db, { key: 'wechat', createMode: 'auto', now: 200 })
  assert.equal(askAllowed(db, 'wechat'), true)
  patchSource(db, { key: 'wechat', createMode: 'confirm', now: 300 })
  assert.equal(askAllowed(db, 'wechat'), false)
})

test('未知渠道保守兜底为不直投', t => {
  const db = setup()
  t.after(() => db.close())
  assert.equal(getSource(db, 'never-registered'), null)
  assert.equal(askAllowed(db, 'never-registered'), false)
})

test('内置渠道里只有 direct 是 auto', t => {
  const db = setup()
  t.after(() => db.close())
  const auto = listSources(db)
    .filter((s) => s.createMode === 'auto')
    .map((s) => s.key)
    .sort()
  assert.deepEqual(auto, ['direct'])
})
