import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

import { openHubDb } from '../lib/db.js'
import { registerProject } from '../lib/identity.js'
import { createHttpHandler, API_PREFIX } from '../lib/http.js'
import { suggestNewWorkspace, placeFilesIntoWorkspace, hasTaskFiles } from '../lib/workspace-suggest.js'
import { ingestRequirement } from '../lib/ingress.js'

function mockReqRes(method, reqPath, body) {
  const req = new EventEmitter()
  req.method = method
  req.url = API_PREFIX + reqPath
  req.headers = { host: '127.0.0.1:18789' }
  const res = {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers || {}
    },
    end(chunk) {
      this.body += chunk ? String(chunk) : ''
    }
  }
  const done = () => {
    const raw = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : Buffer.alloc(0)
    if (raw.length) req.emit('data', raw)
    req.emit('end')
  }
  return { req, res, done }
}

async function callApi(handler, method, reqPath, body) {
  const { req, res, done } = mockReqRes(method, reqPath, body)
  const p = handler(req, res)
  done()
  await p
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null }
}

test('纯文本任务不建议新建工作区；带文件任务才生成 new-workspace 候选', (t) => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-ws-suggest-'))
  t.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }))
  const rootDir = path.join(tmpHome, 'work')
  fs.mkdirSync(path.join(tmpHome, 'agent-cockpit'), { recursive: true })
  fs.mkdirSync(path.join(rootDir, '医学分析'), { recursive: true })
  fs.writeFileSync(path.join(tmpHome, 'agent-cockpit', 'config.json'), JSON.stringify({ version: 1, rootDir }), 'utf8')

  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmpHome
  t.after(() => {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  })

  const db = openHubDb()
  t.after(() => db.close())
  const parent = registerProject(db, { workspaceId: 'ws-parent', rootPath: path.join(rootDir, '医学分析'), title: '数据分析', now: 100 })
  db.prepare(`INSERT INTO workspace_nodes(workspace_id,project_id,native_id,title,path,memory_dir_name) VALUES(?,?,?,?,?,?)`)
    .run('ws-parent', parent.projectId, 'ws-parent', '数据分析', parent.rootPath, '111111111111')

  const cands = [{ kind: 'project', projectId: parent.projectId, workspaceId: 'ws-parent', title: '数据分析', rootPath: parent.rootPath, score: 0.72 }]

  assert.equal(hasTaskFiles('帮我做个数据分析报告', []), false)
  assert.equal(suggestNewWorkspace(db, '帮我做个数据分析报告', cands), null)

  assert.equal(hasTaskFiles('[文件] 药流数据统计.xlsx\n帮我做预测模型', []), true)
  const sug = suggestNewWorkspace(db, '嗯嗯\n[文件] 药流数据统计.xlsx\n帮我做预测模型', cands, {
    attachments: [{ name: '药流数据统计.xlsx', path: '', size: 1024 }]
  })
  assert.ok(sug)
  assert.equal(sug.kind, 'new-workspace')
  assert.equal(sug.title, '药流数据统计')
  assert.equal(sug.parentWorkspaceId, 'ws-parent')
  assert.equal(sug.path, path.join(rootDir, '医学分析', '药流数据统计'))
  assert.equal(sug.files.length, 1)

  /* 低置信度候选（<0.5，如 dsh-r 34%）不得被当作新工作区父目录，应按领域母目录匹配到医学分析 */
  const pluginProj = registerProject(db, { workspaceId: 'ws-dshr', rootPath: path.join(rootDir, '核心', 'DSH插件', '其他插件', 'dsh-r'), title: 'dsh-r', now: 120 })
  const lowCands = [{ kind: 'project', projectId: pluginProj.projectId, workspaceId: 'ws-dshr', title: 'dsh-r', rootPath: pluginProj.rootPath, score: 0.34 }]
  const sugDomain = suggestNewWorkspace(db, '[文件] 医学数据分析.xlsx\n请帮我做医学数据分析报告', lowCands, {
    attachments: [{ name: '医学数据分析.xlsx', path: '', size: 512 }]
  })
  assert.ok(sugDomain)
  assert.equal(sugDomain.parentWorkspaceId, 'ws-parent')
  assert.ok(!sugDomain.path.includes('DSH插件'))
})

test('placeFilesIntoWorkspace 安全复制磁盘文件并写入前端上传文件，重名自动编号不覆盖', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-place-files-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const srcDir = path.join(tmp, 'src')
  const wsDir = path.join(tmp, 'ws')
  fs.mkdirSync(srcDir, { recursive: true })
  fs.mkdirSync(wsDir, { recursive: true })

  const srcFile = path.join(srcDir, 'tracker.xlsx')
  fs.writeFileSync(srcFile, 'excel-bytes', 'utf8')
  fs.writeFileSync(path.join(wsDir, 'report.txt'), 'existing-content', 'utf8')

  const res = placeFilesIntoWorkspace(wsDir, {
    attachments: [{ name: 'tracker.xlsx', path: srcFile, size: 11 }],
    uploadedFiles: [{ name: 'report.txt', contentBase64: Buffer.from('new-upload', 'utf8').toString('base64') }]
  })
  assert.equal(res.failed.length, 0)
  assert.equal(res.placed.length, 2)
  assert.equal(fs.readFileSync(path.join(wsDir, 'tracker.xlsx'), 'utf8'), 'excel-bytes')
  assert.equal(fs.readFileSync(path.join(wsDir, 'report.txt'), 'utf8'), 'existing-content')
  assert.equal(fs.readFileSync(path.join(wsDir, 'report-1.txt'), 'utf8'), 'new-upload')
})

test('HTTP /ingress 与 /ingress/pending/:id/confirm：无文件拒绝新建工作区；带文件则建目录、放文件并落卡', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-http-newws-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const rootDir = path.join(tmp, 'work')
  const mediaDir = path.join(tmp, 'media')
  fs.mkdirSync(path.join(tmp, 'agent-cockpit'), { recursive: true })
  fs.mkdirSync(rootDir, { recursive: true })
  fs.mkdirSync(mediaDir, { recursive: true })
  fs.writeFileSync(path.join(tmp, 'agent-cockpit', 'config.json'), JSON.stringify({ version: 1, rootDir }), 'utf8')

  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmp
  t.after(() => {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  })

  const db = openHubDb()
  t.after(() => db.close())
  const baseProj = registerProject(db, { workspaceId: 'ws-base', rootPath: path.join(rootDir, '临床试验'), title: '临床试验', now: 100 })
  fs.mkdirSync(baseProj.rootPath, { recursive: true })

  const handler = createHttpHandler({
    db,
    createWorkspace: async ({ path: wsPath, title, parentWorkspaceId }) => {
      fs.mkdirSync(wsPath, { recursive: true })
      const wsId = 'ws-created-' + Math.random().toString(36).slice(2, 8)
      const proj = registerProject(db, { workspaceId: wsId, rootPath: wsPath, title: title || path.basename(wsPath), parentWorkspaceId: parentWorkspaceId || null, now: Date.now() })
      return { ok: true, workspaceId: wsId, projectId: proj.projectId, title: proj.title, path: wsPath }
    }
  })

  /* 1. 无文件时拒绝通过 /ingress 新建工作区 */
  const noFileRes = await callApi(handler, 'POST', '/ingress', {
    text: '纯文本聊聊需求',
    createWorkspace: { path: path.join(rootDir, '临床试验', '纯文本项目'), title: '纯文本项目' }
  })
  assert.equal(noFileRes.status, 400)
  assert.equal(noFileRes.json.code, 'FILES_REQUIRED')

  /* 2. 外部渠道带文件进待确认队列 → 确认新建工作区并把文件复制进去 */
  const wxFile = path.join(mediaDir, '试验数据.xlsx')
  fs.writeFileSync(wxFile, 'clinical-data', 'utf8')
  const queued = ingestRequirement(db, {
    text: '[文件] 试验数据.xlsx\n帮我做这个新项目的期中分析',
    source: 'wecom',
    sender: '新客户',
    attachments: [{ name: '试验数据.xlsx', path: wxFile, size: 13 }],
    attribution: { action: 'new', projectId: baseProj.projectId, confidence: 0.82, reason: '临床试验' },
    now: 200
  })
  assert.ok(queued.pending)
  const newWsCand = queued.pending.candidates.find((c) => c.kind === 'new-workspace')
  assert.ok(newWsCand)

  const confirmed = await callApi(handler, 'POST', `/ingress/pending/${queued.pending.id}/confirm`, {
    createWorkspace: { path: newWsCand.path, title: newWsCand.title, parentWorkspaceId: newWsCand.parentWorkspaceId }
  })
  assert.equal(confirmed.status, 200)
  assert.equal(confirmed.json.ok, true)
  assert.equal(confirmed.json.createdWorkspace.title, '试验数据')
  assert.equal(confirmed.json.placedFiles.placed.length, 1)
  assert.equal(fs.readFileSync(path.join(newWsCand.path, '试验数据.xlsx'), 'utf8'), 'clinical-data')

  /* 3. 本机直投带 uploadedFiles 新建工作区并落盘 */
  const directWsPath = path.join(rootDir, '临床试验', '直投附件项目')
  const directRes = await callApi(handler, 'POST', '/ingress', {
    text: '分析这个上传表格',
    attachments: [{ name: 'baseline.csv', size: 12 }],
    uploadedFiles: [{ name: 'baseline.csv', contentBase64: Buffer.from('id,val\n1,2\n', 'utf8').toString('base64') }],
    createWorkspace: { path: directWsPath, title: '直投附件项目' }
  })
  assert.equal(directRes.status, 201)
  assert.equal(directRes.json.ok, true)
  assert.equal(directRes.json.placedFiles.placed.length, 1)
  assert.equal(fs.readFileSync(path.join(directWsPath, 'baseline.csv'), 'utf8'), 'id,val\n1,2\n')

  /* 4. 自定义选择器选择已有原生会话 targetSessionId：直接绑定并投递，不额外触发 launchTask */
  const deliveredCalls = []
  let launchCalled = 0
  const handlerWithSession = createHttpHandler({
    db,
    ctx: {
      sessionController: {
        async prompt(reqObj) {
          deliveredCalls.push(reqObj)
          return { accepted: true }
        }
      }
    },
    launchTask: async () => { launchCalled += 1; return { ok: true } }
  })
  const queued2 = ingestRequirement(db, {
    text: '把期中分析结果再核对一遍',
    source: 'wecom',
    sender: '曹小东',
    attribution: { action: 'new', projectId: baseProj.projectId, confidence: 0.85, reason: '临床试验' },
    now: 300
  })
  const resExistingSess = await callApi(handlerWithSession, 'POST', `/ingress/pending/${queued2.pending.id}/confirm`, {
    projectId: baseProj.projectId,
    targetSessionId: 'session-native-existing-1'
  })
  assert.equal(resExistingSess.status, 200)
  assert.equal(resExistingSess.json.ok, true)
  assert.equal(resExistingSess.json.task.assignmentSessionId, 'session-native-existing-1')
  assert.equal(resExistingSess.json.delivery.delivered, true)
  assert.equal(deliveredCalls.length, 1)
  assert.equal(deliveredCalls[0].sessionId, 'session-native-existing-1')
  assert.equal(launchCalled, 0)
})
