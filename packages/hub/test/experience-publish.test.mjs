import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { ExperienceManager } from '../lib/experience.js'
import { registerProject } from '../lib/identity.js'

/**
 * 中枢 → 记忆队列的转发契约。
 *
 * A 方案下中枢仍然自己存 proposals（大脑页历史、来源证据都在那边），但
 * 提炼完成后会把 pending 候选再转发一份到记忆插件的建议队列，用户只需在
 * 一处确认。这组测试守住转发行为本身，不依赖真实的记忆插件进程。
 *
 * 关键约束：转发失败绝不能让提炼失败——proposals 已经落库，队列只是第二份
 * 展示渠道。
 *
 * 注意：这里直接写 workspace_nodes 而不走 WorkspaceManager。后者会注册
 * fs.watch 监听工作区目录，在 node:test 下会让进程无法退出（测试挂死）。
 */

/** 起一个假记忆插件端点，记录收到的请求。 */
async function fakeMemoryPlugin(t, respond) {
  const received = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      let parsed = null
      try { parsed = JSON.parse(body) } catch { /* 允许非 JSON */ }
      received.push({ url: req.url, method: req.method, body: parsed })
      const result = respond ? respond(req, parsed) : { ok: true, queued: 1, added: 1, deduped: 0, rejected: [] }
      res.writeHead(result.status ?? 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(result.body ?? result))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return { received, url: `http://127.0.0.1:${server.address().port}` }
}

/** 造一个带两个工作区节点（母子）的中枢。 */
function makeHub(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-publish-'))
  const db = openHubDb(path.join(home, 'hub.sqlite'))
  // 先关库再删目录：Windows 上文件句柄没放就删会 EBUSY。
  t.after(() => { try { db.close() } catch { /* 已关闭 */ } fs.rmSync(home, { recursive: true, force: true }) })

  const childPath = path.join(home, 'child')
  fs.mkdirSync(childPath, { recursive: true })

  function seedNode(workspaceId, rootPath, title, parentId) {
    const project = registerProject(db, {
      workspaceId, rootPath, title, memoriesRoot: path.join(home, 'memories'),
    })
    db.prepare(`INSERT INTO workspace_nodes(workspace_id,project_id,native_id,native_ids,title,path,memory_dir_name,parent_id,parent_mode,session_ids)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
      workspaceId, project.projectId, workspaceId, JSON.stringify([workspaceId]), title, rootPath,
      project.memoryDirName, parentId, 'seeded', JSON.stringify([]),
    )
    return { workspace_id: workspaceId, title, path: rootPath, memory_dir_name: project.memoryDirName }
  }

  const root = seedNode('root-ws', home, '母工作区', null)
  const child = seedNode('child-ws', childPath, '子工作区', 'root-ws')
  const manager = new ExperienceManager({ db, home, logger: { info() {}, warn() {} } })
  return { db, home, manager, root, child }
}

/** 直接插一条 pending 提案（跳过 LLM 提炼）。 */
function seedProposal(db, { jobId, source, target, content }) {
  const now = Date.now()
  db.prepare(`INSERT INTO experience_jobs(job_id,scope,workspace_id,task_id,requirement_version,trigger,state,input,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(jobId, 'workspace', source, null, 0, 'manual', 'done', JSON.stringify({ sessions: [] }), now, now)
  // state/revision/review 都是 NOT NULL 且无默认值，必须显式给。
  db.prepare(`INSERT INTO experience_proposals(proposal_id,job_id,source_workspace_id,target_workspace_id,content,applicability,reason,assessment,evidence,state,revision,review,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    `p-${jobId}`, jobId, source, target, content, '适用条件', '复用',
    JSON.stringify({ kind: 'new', relatedQuote: '' }), JSON.stringify([]), 'pending', 1, '{}', now, now,
  )
  return `p-${jobId}`
}

test('提炼完成后把 pending 候选转发到记忆队列，带上来源与工作区', async (t) => {
  const { db, manager, child } = makeHub(t)
  const plugin = await fakeMemoryPlugin(t)
  manager._origin = plugin.url // 等价于 noteOrigin 捕获到本机 origin
  seedProposal(db, { jobId: 'j1', source: child.workspace_id, target: child.workspace_id, content: '核对计数单位' })

  await manager.publishToMemoryQueue({ job_id: 'j1', scope: 'workspace', workspace_id: child.workspace_id }, {})

  assert.equal(plugin.received.length, 1, '只发一次请求')
  const sent = plugin.received[0]
  assert.equal(sent.method, 'POST')
  assert.equal(sent.url, '/memory-evolve/api/suggestions/enqueue')
  assert.equal(sent.body.source, 'hub-extract', '来源标记让 UI 能区分「工作区提炼」')
  assert.equal(sent.body.entries.length, 1)
  const entry = sent.body.entries[0]
  assert.equal(entry.target, 'key')
  assert.equal(entry.content, '核对计数单位')
  assert.equal(entry.workspaceId, child.workspace_id, '带工作区，批准时才能定位 KEY.md')
  assert.equal(entry.cwd, child.path, '带 cwd，approveSuggestions 只认这个字段')
  assert.match(entry.reason, /工作区/, '理由里写明来源')
})

test('没有 pending 候选时不发请求', async (t) => {
  const { manager } = makeHub(t)
  const plugin = await fakeMemoryPlugin(t)
  manager._origin = plugin.url

  await manager.publishToMemoryQueue({ job_id: 'nope', scope: 'workspace', workspace_id: 'x' }, {})
  assert.equal(plugin.received.length, 0)
})

test('没有 origin 时静默跳过，不猜端口', async (t) => {
  const { db, manager, child } = makeHub(t)
  seedProposal(db, { jobId: 'j2', source: child.workspace_id, target: child.workspace_id, content: '规则' })
  const prev = process.env.DSH_WEB_PORT
  delete process.env.DSH_WEB_PORT
  t.after(() => { if (prev !== undefined) process.env.DSH_WEB_PORT = prev })

  await assert.doesNotReject(
    () => manager.publishToMemoryQueue({ job_id: 'j2', scope: 'workspace', workspace_id: child.workspace_id }, {}),
    '定位不到端点不是错误，只是不同步',
  )
})

test('记忆插件报错时不影响提炼结果', async (t) => {
  const { db, manager, child } = makeHub(t)
  const plugin = await fakeMemoryPlugin(t, () => ({ status: 500, body: { error: 'boom' } }))
  manager._origin = plugin.url
  seedProposal(db, { jobId: 'j3', source: child.workspace_id, target: child.workspace_id, content: '规则' })

  await assert.doesNotReject(
    () => manager.publishToMemoryQueue({ job_id: 'j3', scope: 'workspace', workspace_id: child.workspace_id }, {}),
    '队列同步失败必须被吞掉：proposals 已经进库了',
  )
  const still = db.prepare("SELECT * FROM experience_proposals WHERE state='pending'").all()
  assert.equal(still.length, 1, '提案仍在库里，大脑页照常可见')
})

test('noteOrigin 只接受本机地址', async (t) => {
  const { manager } = makeHub(t)

  manager.noteOrigin({ headers: { host: '127.0.0.1:13382' }, socket: {} })
  assert.equal(manager._origin, 'http://127.0.0.1:13382')

  manager._origin = null
  manager.noteOrigin({ headers: { host: 'localhost:9000' }, socket: {} })
  assert.equal(manager._origin, 'http://localhost:9000')

  // 外部主机不记：转发目标是同进程的另一个插件，不该发到外网
  manager._origin = null
  manager.noteOrigin({ headers: { host: 'evil.example.com:80' }, socket: {} })
  assert.equal(manager._origin, null)

  manager.noteOrigin({ headers: {}, socket: {} })
  assert.equal(manager._origin, null)
})
