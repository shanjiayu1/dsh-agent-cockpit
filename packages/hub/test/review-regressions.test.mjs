import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import * as ledger from '../lib/ledger.js'
import { ingestRequirement, resolvePending } from '../lib/ingress.js'
import { projectBoard } from '../lib/board.js'
import { refreshExecutionLeases } from '../lib/execution-leases.js'
import { ancestorChain } from '../../dsh-personal-memory/lib/hierarchy/hierarchy.js'

function fixture(t) {
  const db = openHubDb()
  t.after(() => db.close())
  const p = registerProject(db, { workspaceId: 'w', rootPath: 'C:\\fake\\review', now: 100 })
  const task = ledger.createTask(db, { projectId: p.projectId, title: 'analysis', enqueue: true, now: 200 }).task
  return { db, p, id: task.id }
}

for (const intent of ['append', 'serial', 'parallel']) {
  test(`confirmation preserves ${intent} target and original message replay`, t => {
    const { db, p, id } = fixture(t)
    const input = { source: 'wechat', projectId: p.projectId, targetTaskId: id, intent,
      text: 'adjust the original task', sourceRef: 'message-1', now: 300 }
    const received = ingestRequirement(db, input)
    /* 显式「追加到某张卡」是人直接下的指令，不进待确认队列，直接落卡。 */
    const confirmed = intent === 'append' && !received.pending
      ? received
      : resolvePending(db, { id: received.pending.id, action: 'confirm', now: 400 })
    if (intent === 'append') {
      assert.equal(confirmed.task.id, id)
      assert.equal(confirmed.task.requirementVersion, 2)
    } else {
      assert.equal(confirmed.task.parentTaskId, id)
      assert.equal(confirmed.task.relation, intent)
    }
    const replay = ingestRequirement(db, input)
    assert.equal(replay.replayed, true)
    assert.equal(replay.task.id, confirmed.task.id)
  })
}

test('old result cannot satisfy an unacknowledged or unprocessed requirement', t => {
  const { db, id } = fixture(t)
  const claim = ledger.claimTask(db, { taskId: id, actor: 'worker', now: 1000 })
  ledger.appendRequirement(db, { taskId: id, text: 'new scope', now: 1100 })
  const report = { taskId: id, actor: 'worker', fence: claim.task.fence, report: 'ready', now: 1200 }
  assert.throws(() => ledger.completeTask(db, report), { code: 'REQUIREMENTS_UNPROCESSED' })
  assert.throws(() => ledger.completeTask(db, { ...report, processedRequirementVersion: 2 }), { code: 'REQUIREMENTS_UNPROCESSED' })
  assert.throws(() => ledger.acknowledgeTaskInput(db, { ...report, actor: 'other', requirementVersion: 2 }), { code: 'LEASE_LOST' })
  ledger.acknowledgeTaskInput(db, { ...report, requirementVersion: 2 })
  assert.throws(() => ledger.completeTask(db, report), { code: 'REQUIREMENTS_UNPROCESSED' })
  /* 四态模型：处理完新需求后提交报告，卡回 queued（不再进 review）。 */
  assert.equal(ledger.completeTask(db, { ...report, processedRequirementVersion: 2 }).task.state, 'queued')
})

test('host renews a live session without a browser heartbeat', t => {
  const { db, id } = fixture(t)
  const claim = ledger.claimTask(db, { taskId: id, actor: 'board:page-1', sessionId: 's1', now: 1000 })
  refreshExecutionLeases(db, { get: () => ({ status: 'running' }) }, claim.lease.expiresAt - 100)
  ledger.sweepExpiredLeases(db, claim.lease.expiresAt + 1)
  assert.equal(ledger.getTask(db, id).state, 'running')
  assert.ok(ledger.getTask(db, id).lease.expiresAt > claim.lease.expiresAt)
})

test('requirements arriving after ready invalidate the old result', t => {
  const { db, id } = fixture(t)
  const claim = ledger.claimTask(db, { taskId: id, actor: 'worker', now: 1000 })
  ledger.completeTask(db, { taskId: id, actor: 'worker', fence: claim.task.fence, report: 'ready', now: 1100 })
  ledger.appendRequirement(db, { taskId: id, text: 'changed scope after delivery', now: 1200 })
  /* 四态模型：跑完的卡停在 queued，新要求进来仍是 queued，但版本已递增。 */
  const task = ledger.getTask(db, id)
  assert.equal(task.state, 'queued')
  assert.equal(task.requirementVersion, 2)
  assert.equal(task.endReason, null)
  // 归档后不能再追问。
  ledger.verifyTask(db, { taskId: id, decision: 'pass', verifier: 'user', now: 1300 })
  assert.throws(
    () => ledger.appendRequirement(db, { taskId: id, text: 'late change', now: 1400 }),
    { code: 'TASK_CLOSED' }
  )
})

test('unknown bound execution retains project lock instead of blind requeue', t => {
  const { db, p, id } = fixture(t)
  const claim = ledger.claimTask(db, { taskId: id, actor: 'board:page-1', sessionId: 's1', now: 1000 })
  const other = ledger.createTask(db, { projectId: p.projectId, title: 'other', enqueue: true, now: 1100 }).task
  // Also exercise the claim path before a GET-board sweep.
  assert.throws(() => ledger.claimTask(db, { taskId: other.id, actor: 'other', now: claim.lease.expiresAt + 1 }), { code: 'PROJECT_BUSY' })
  ledger.sweepExpiredLeases(db, claim.lease.expiresAt + 1)
  assert.equal(ledger.getTask(db, id).state, 'running')
  assert.ok(db.prepare('SELECT * FROM project_locks WHERE task_id = ?').get(id))
  const warning = projectBoard(db, { mode: 'legacy3' })
  const card = warning.board.columns.flatMap(column => column.cards).find(item => item.id === id)
  assert.match(card.executionNotice, /执行状态待核实/)
  refreshExecutionLeases(db, { get: () => ({ status: 'running' }) }, claim.lease.expiresAt + 1000)
  const recovered = projectBoard(db, { mode: 'legacy3', since: warning.cursor })
  assert.ok(recovered.changed.some(item => item.card.id === id && item.card.executionNotice === ''))
})

test('host-observed idle alone cannot release a lock or attest completion', t => {
  const { db, id } = fixture(t)
  ledger.claimTask(db, { taskId: id, actor: 'board:page-1', sessionId: 's1', now: 1000 })
  refreshExecutionLeases(db, { get: () => ({ status: 'idle' }) }, 40_000)
  ledger.sweepExpiredLeases(db, 400_000)
  assert.equal(ledger.getTask(db, id).state, 'running')
  assert.ok(db.prepare('SELECT * FROM project_locks WHERE task_id = ?').get(id))
})

test('reordering advances incremental projection cursor', t => {
  const { db, p, id } = fixture(t)
  const second = ledger.createTask(db, { projectId: p.projectId, title: 'second', enqueue: true, now: 400 }).task
  const before = projectBoard(db, { mode: 'legacy3' })
  ledger.setBoardOrder(db, { taskId: second.id, column: 'doing', beforeTaskId: id })
  const delta = projectBoard(db, { mode: 'legacy3', since: before.cursor })
  assert.equal(delta.unchanged, false)
  assert.ok(delta.changed.some(item => item.card.id === second.id))
})

test('memory override applies to the exact child workspace, including case differences', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hierarchy-review-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = root
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep))
    fs.rmSync(root, { recursive: true, force: true })
  })
  const child = path.join(root, 'child'), parent = path.join(root, 'separate-parent')
  fs.mkdirSync(child); fs.mkdirSync(parent)
  const chain = ancestorChain(child, { overrides: { [child.toUpperCase()]: parent }, memoryDir: path.join(root, 'memories') })
  assert.equal(chain.length, 1)
  assert.equal(chain[0].path, parent)
})

test('existing v2 databases gain safety fields without losing tasks or pending input', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-v2-upgrade-'))
  const file = path.join(root, 'hub.sqlite')
  const old = new DatabaseSync(file)
  const sql = fs.readFileSync(new URL('../lib/schema.sql', import.meta.url), 'utf8')
    .replace(/^  requirement_version INTEGER NOT NULL DEFAULT 1,\r?\n/m, '')
    .replace(/^  acknowledged_requirement_version INTEGER NOT NULL DEFAULT 1,\r?\n/m, '')
    .replace(/^  command_json TEXT NOT NULL DEFAULT '\{\}',\r?\n/m, '')
  old.exec(sql)
  const project = registerProject(old, { workspaceId: 'old', rootPath: 'C:\\fake\\old', now: 100 })
  const task = ledger.createTask(old, { projectId: project.projectId, title: 'preserved task', now: 200 }).task
  old.close()
  const db = openHubDb(file)
  t.after(() => {
    db.close()
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep))
    fs.rmSync(root, { recursive: true, force: true })
  })
  assert.equal(ledger.getTask(db, task.id).title, 'preserved task')
  assert.ok(db.prepare('PRAGMA table_info(ingress_pending)').all().some(row => row.name === 'command_json'))
  assert.ok(db.prepare('PRAGMA table_info(assignments)').all().some(row => row.name === 'acknowledged_requirement_version'))
  ledger.enqueueTask(db, { taskId: task.id })
  assert.equal(ledger.claimTask(db, { taskId: task.id, actor: 'worker' }).assignment.requirementVersion, 1)
})
