import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { buildWorkspaceProfiles, validateModelAttribution } from '../lib/attribution.js'

/* 模型判 ignore 时 validateModelAttribution 曾直接崩在 chosen.project.projectId 上
 * （readOne 对 ignore 返回 project:null）。外层 catch 吞掉异常后降级成 rules，
 * 于是模型那条「闲聊/问候不建卡」的规则永远没机会生效——2026-11-23 用「你好」实测踩到。 */

function setup() {
  const db = openHubDb()
  registerProject(db, { workspaceId: 'w1', rootPath: path.join(os.tmpdir(), 'attr-ignore-w1'), title: 'w1', now: 100 })
  return db
}

function profilesFor(db) {
  return buildWorkspaceProfiles(db, { text: '你好' })
}

test('模型判 ignore 不崩，且 project 为空', (t) => {
  const db = setup()
  t.after(() => db.close())
  const profiles = profilesFor(db)
  const parsed = validateModelAttribution(
    db,
    { action: 'ignore', confidence: 0.92, reason: '问候语，无交付物' },
    profiles.workspaces,
    profiles
  )
  assert.ok(parsed, '不能返回 null')
  assert.equal(parsed.action, 'ignore')
  assert.equal(parsed.project, null, 'ignore 没有 project')
  assert.equal(parsed.task, null)
  assert.equal(parsed.confidence, 0.92)
})

test('ignore 带 alternatives 也不崩', (t) => {
  const db = setup()
  t.after(() => db.close())
  const profiles = profilesFor(db)
  const projectId = profiles.workspaces[0].projectId
  const parsed = validateModelAttribution(
    db,
    {
      action: 'ignore',
      confidence: 0.9,
      reason: '闲聊',
      alternatives: [{ action: 'new', projectId, confidence: 0.3, reason: '也许' }]
    },
    profiles.workspaces,
    profiles
  )
  assert.ok(parsed)
  assert.equal(parsed.action, 'ignore')
})

test('ignore 之后跟着正常 new 不受影响', (t) => {
  const db = setup()
  t.after(() => db.close())
  const profiles = profilesFor(db)
  const projectId = profiles.workspaces[0].projectId
  const parsed = validateModelAttribution(
    db,
    { action: 'new', projectId, confidence: 0.8, reason: '独立交付' },
    profiles.workspaces,
    profiles
  )
  assert.ok(parsed)
  assert.equal(parsed.action, 'new')
  assert.ok(parsed.project, 'new 必须有 project')
  assert.equal(parsed.project.projectId, projectId)
})

test('连续两条 ignore 不会互相干扰', (t) => {
  const db = setup()
  t.after(() => db.close())
  const profiles = profilesFor(db)
  const a = validateModelAttribution(db, { action: 'ignore', confidence: 0.9, reason: '你好' }, profiles.workspaces, profiles)
  const b = validateModelAttribution(db, { action: 'ignore', confidence: 0.9, reason: '在吗' }, profiles.workspaces, profiles)
  assert.equal(a.action, 'ignore')
  assert.equal(b.action, 'ignore')
  assert.equal(a.reason, '你好')
  assert.equal(b.reason, '在吗')
})
