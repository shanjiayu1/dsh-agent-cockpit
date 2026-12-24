import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Readable } from 'node:stream'
import { openHubDb } from '../lib/db.js'
import { WorkspaceManager, MARKER } from '../lib/workspaces.js'
import { pathHash } from '../lib/identity.js'
import { createTask, enqueueTask, claimTask, bindSessionTask, launchReport } from '../lib/ledger.js'
import { createHttpHandler, API_PREFIX } from '../lib/http.js'
import { ancestorChain, projectDirFor, readWorkspaces as readMemoryWorkspaces } from '../../memory/lib/hierarchy/hierarchy.js'
import { readWorkspaces as readSkillWorkspaces } from '../lib/skills.js'
import { managedWorkspaceFor } from '../../memory/lib/hierarchy/workspace-registry.js'

async function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'dsh-workspaces-test-'))
  const home = path.join(root,'home'), projects = path.join(root,'projects')
  fs.mkdirSync(projects,{recursive:true})
  const native = ['agent','cases','dataset'].map(id => {
    const dir = path.join(projects,id); fs.mkdirSync(dir)
    return {id,path:dir,title:id,sessionIds:[id+'-session']}
  })
  let creates = 0, busy = false, activity = []
  const registry = { list:()=>native, get:id=>native.find(w=>w.id===id),
    create:async (dir,title)=> {
      const existing = native.find(w=>w.path===dir)
      if (existing) return existing
      const w = {id:'moved-'+(++creates),path:dir,title,sessionIds:[]}; native.push(w); return w
    } }
  const db = openHubDb()
  const manager = new WorkspaceManager({db,home,registry,agents:{get:()=>({status:busy?'running':'idle'})},activity:async()=>activity,logger:{warn(){}},...options})
  t.after(async()=> {
    await manager.close(); db.close()
    const resolved = path.resolve(root)
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep) && path.basename(root).startsWith('dsh-workspaces-test-'))
    fs.rmSync(resolved,{recursive:true,force:true})
  })
  await manager.sync()
  return {root,home,projects,db,manager,native,registry,setBusy:v=>busy=v,setActivity:v=>activity=v}
}

test('logical reparent moves the folder on disk, cycle prevention, revision, undo and detach survive sync; memory follows logical ancestors',async t=>{
  const f = await fixture(t), m = f.manager
  await m.setParent('cases','agent',m.row('cases').revision)
  /* 拖拽 = 真的移动文件夹：cases 已经搬进 agent 里面。 */
  assert.equal(m.row('cases').path,path.join(f.projects,'agent','cases'))
  const originalPath = m.row('dataset').path
  const change = await m.setParent('dataset','cases',m.row('dataset').revision)
  assert.equal(change.previous.parentWorkspaceId,null)
  /* 磁盘上跟着搬家，而不是只改数据库里的父子关系。 */
  const movedPath = m.row('dataset').path
  assert.equal(movedPath,path.join(f.projects,'agent','cases','dataset'))
  assert.ok(fs.existsSync(movedPath))
  assert.equal(fs.existsSync(originalPath),false)
  assert.equal(change.movedTo,movedPath)
  await assert.rejects(m.setParent('agent','dataset',m.row('agent').revision),{code:'WORKSPACE_CYCLE'})
  await assert.rejects(m.setParent('dataset',null,1),{code:'REVISION_CONFLICT'})
  const old = process.env.DSH_HOME; process.env.DSH_HOME = f.home
  try {
    assert.deepEqual(ancestorChain(movedPath).map(n=>n.title),['cases','agent'])
    assert.equal(projectDirFor(movedPath),path.join(f.home,'memories','projects',m.row('dataset').memory_dir_name))
    /* 层级以磁盘为准：文件夹还物理躺在 cases 里面时，「脱钩」会被下一次同步
     * 按包含关系重新挂回去 —— 这正是「画布必须等于真实目录」的代价与保证。 */
    await m.setParent('dataset',null,change.workspace.revision,{ moveOnDisk:false })
    await m.sync()
    assert.equal(m.row('dataset').parent_id,'cases')
    /* 真正脱离父级的方式是把文件夹移出去，之后同步自然就变回顶层。 */
    const outside = path.join(f.projects,'dataset-out')
    fs.renameSync(m.row('dataset').path,outside)
    await m.sync()
    assert.equal(m.row('dataset').parent_id,null)
    assert.deepEqual(ancestorChain(outside),[])
  } finally { if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME=old }
})

test('rename preserves project, tasks, memory and historical sessions; new native runtime and alias survive restart',async t=>{
  const f = await fixture(t), m=f.manager, before=m.publicRow(m.row('dataset'))
  const task=createTask(f.db,{projectId:before.projectId,title:'count'})
  const canonical=path.join(f.home,'memories','projects',before.memoryDirName)
  fs.mkdirSync(canonical,{recursive:true}); fs.writeFileSync(path.join(canonical,'KEY.md'),'original memory')
  const moved=path.join(f.projects,'renamed'); fs.renameSync(before.path,moved)
  await m.sync()
  const after=m.publicRow(m.row('dataset'))
  assert.equal(after.workspaceId,before.workspaceId); assert.equal(after.projectId,before.projectId)
  assert.equal(after.memoryDirName,before.memoryDirName); assert.equal(after.path,moved)
  assert.notEqual(after.runtimeWorkspaceId,before.runtimeWorkspaceId)
  assert.deepEqual(after.relocatedSessionIds,['dataset-session'])
  assert.equal(fs.readFileSync(path.join(f.home,'memories','projects',pathHash(moved),'KEY.md'),'utf8'),'original memory')
  assert.equal(f.db.prepare('SELECT workspace_id FROM tasks WHERE task_id=?').get(task.task.id).workspace_id,'dataset')
  await m.sync(); assert.equal(m.rows().length,3)
  assert.throws(()=>m.assertSession('dataset','dataset-session'),{code:'SESSION_PATH_STALE'})
  f.registry.get(after.runtimeWorkspaceId).sessionIds.push('fresh-session')
  await m.sync(); m.assertSession('dataset','fresh-session')
  assert.ok(m.publicRow(m.row('dataset')).sessionIds.includes('fresh-session'))
  // Historical exact child identity must outrank a currently existing parent prefix.
  const projection=m.snapshot()
  projection.nodes.find(n=>n.workspaceId==='agent').path=f.projects
  fs.writeFileSync(m.snapshotFile,JSON.stringify(projection))
  assert.equal(managedWorkspaceFor(before.path,f.home).workspaceId,'dataset')
  m.publish()
  enqueueTask(f.db,{taskId:task.task.id})
  assert.throws(()=>claimTask(f.db,{taskId:task.task.id,sessionId:'dataset-session',actor:'worker'}),{code:'SESSION_PATH_STALE'})
  claimTask(f.db,{taskId:task.task.id,actor:'worker'})
  assert.throws(()=>bindSessionTask(f.db,{taskId:task.task.id,sessionId:'dataset-session',actor:'worker'}),{code:'SESSION_PATH_STALE'})
  assert.throws(()=>launchReport(f.db,{taskId:task.task.id,sessionId:'dataset-session',actor:'worker',status:'started'}),{code:'SESSION_PATH_STALE'})
})

test('manually located external move stays pending while busy and resumes after manager restart',async t=>{
  const f=await fixture(t),m=f.manager,r=m.row('dataset')
  const outside=path.join(f.root,'external');fs.mkdirSync(outside)
  const moved=path.join(outside,'moved');fs.renameSync(r.path,moved)
  f.setBusy(true)
  await assert.rejects(m.relocate('dataset',moved,r.revision),{code:'WORKSPACE_BUSY'})
  assert.equal(m.row('dataset').candidate_path,moved)
  assert.equal(JSON.parse(fs.readFileSync(m.snapshotFile,'utf8')).nodes.find(n=>n.workspaceId==='dataset').status,'pending')
  await m.close()
  const resumed=new WorkspaceManager({db:f.db,home:f.home,registry:f.registry,logger:{warn(){}}})
  try {
    await resumed.sync()
    assert.equal(resumed.row('dataset').path,moved)
    assert.equal(resumed.row('dataset').project_id,r.project_id)
    assert.equal(resumed.row('dataset').memory_dir_name,r.memory_dir_name)
  } finally { await resumed.close() }
})

test('conflicting marker on the original inode cannot masquerade as the tracked workspace',async t=>{
  const f=await fixture(t),m=f.manager,r=m.row('dataset')
  fs.writeFileSync(path.join(r.path,MARKER),JSON.stringify({version:1,workspaceId:'someone-else'}))
  await m.sync()
  assert.equal(m.row('dataset').status,'missing')
  await assert.rejects(m.relocate('dataset',r.path,r.revision),{code:'WORKSPACE_ID_MISMATCH'})
  assert.equal(JSON.parse(fs.readFileSync(path.join(r.path,MARKER),'utf8')).workspaceId,'someone-else')
})

test('active agent and background activity defer rebinding and block claims; safe idle rebind resumes',async t=>{
  const f=await fixture(t),m=f.manager,before=m.row('dataset')
  const task=createTask(f.db,{projectId:before.project_id,title:'safe relocation'})
  enqueueTask(f.db,{taskId:task.task.id})
  fs.renameSync(before.path,path.join(f.projects,'moved'))
  f.setBusy(true); await m.sync(); assert.equal(m.row('dataset').status,'pending')
  assert.throws(()=>claimTask(f.db,{taskId:task.task.id,actor:'worker'}),{code:'WORKSPACE_UNAVAILABLE'})
  f.setBusy(false); f.setActivity(['background job']); await m.sync(); assert.equal(m.row('dataset').status,'pending')
  f.setActivity([]); await m.sync(); assert.equal(m.row('dataset').status,'available')
})

test('copied markers, conflicting memory and wrong manually selected directory never overwrite data',async t=>{
  const f=await fixture(t),m=f.manager,r=m.row('dataset')
  const copy=path.join(f.projects,'copy'); fs.mkdirSync(copy)
  fs.copyFileSync(path.join(r.path,MARKER),path.join(copy,MARKER))
  await assert.rejects(m.relocate('dataset',copy,r.revision),{code:'WORKSPACE_COPY_CONFLICT'})
  await assert.rejects(m.relocate('dataset',f.projects,r.revision),{code:'WORKSPACE_ID_MISMATCH'})
  const moved=path.join(f.projects,'moved'); fs.renameSync(r.path,moved)
  await m.sync(); assert.equal(m.row('dataset').status,'conflict')
  // Removing only a test copy's identity marker makes the original uniquely locatable.
  fs.unlinkSync(path.join(copy,MARKER))
  const alias=path.join(f.home,'memories','projects',pathHash(moved)); fs.mkdirSync(alias,{recursive:true});fs.writeFileSync(path.join(alias,'KEY.md'),'independent memory')
  await m.sync(); assert.equal(m.row('dataset').status,'pending')
  assert.equal(fs.readFileSync(path.join(alias,'KEY.md'),'utf8'),'independent memory')
  assert.equal(m.row('dataset').path,r.path)
})

test('manual locate outside bounded roots; HTTP hierarchy and session checks enforce identity',async t=>{
  const f=await fixture(t),m=f.manager,r=m.row('dataset')
  const elsewhere=path.join(f.root,'elsewhere');fs.mkdirSync(elsewhere)
  const moved=path.join(elsewhere,'moved');fs.renameSync(r.path,moved)
  await m.sync();assert.equal(m.row('dataset').status,'missing')
  const handler=createHttpHandler({db:f.db,workspaceManager:m})
  async function call(route,body) {
    const req=Readable.from([Buffer.from(JSON.stringify(body))]);req.method='POST';req.url=API_PREFIX+route;req.headers={}
    let status,value; await handler(req,{writeHead:s=>status=s,end:chunk=>value=JSON.parse(chunk)})
    return {status,value}
  }
  const located=await call('/workspaces/dataset/locate',{path:moved,expectedRevision:r.revision})
  assert.equal(located.status,200); assert.equal(m.row('dataset').path,moved)
  const parent=await call('/workspaces/dataset/parent',{parentWorkspaceId:'cases',expectedRevision:m.row('dataset').revision})
  assert.equal(parent.status,200)
  assert.equal((await call('/workspaces/dataset/check-session',{sessionId:'dataset-session'})).status,409)
  assert.equal((await call('/projects/'+r.project_id+'/rebind',{newRootPath:moved,expectedRevision:1})).status,409)
})

test('子目录复制了父级 marker：按自己的 workspaceId 登记，而不是并到父级', async t => {
  const f = await fixture(t)
  const childPath = path.join(f.projects, 'agent', 'sub')
  fs.mkdirSync(childPath)
  fs.writeFileSync(path.join(childPath, MARKER), JSON.stringify({ version: 1, workspaceId: 'agent' }))
  f.native.push({ id: 'sub-ws', path: childPath, title: '数据分析', sessionIds: [] })

  await f.manager.sync()
  const node = f.manager.rows().find(row => row.workspace_id === 'sub-ws')
  assert.ok(node)
  assert.equal(node.status, 'available')
  /* 名称必须等于真实文件夹名（sub），不再沿用登记时传进来的显示标题。 */
  assert.equal(node.title, 'sub')
  assert.equal(JSON.parse(fs.readFileSync(path.join(childPath, MARKER), 'utf8')).workspaceId, 'sub-ws')
})

/* 用户要求：脑图名字必须等于真实文件夹名，改名要真的改文件夹。 */
test('renameByPath really renames the folder and keeps name == folder name', async t => {
  const f = await fixture(t), m = f.manager
  const before = m.row('dataset')
  const result = await m.renameByPath(before.path, '问卷开发')
  assert.equal(result.changed, true)
  assert.equal(result.title, '问卷开发')
  const after = m.row('dataset')
  assert.equal(after.path, path.join(f.projects, '问卷开发'))
  assert.equal(after.title, '问卷开发')
  assert.equal(after.title, path.basename(after.path))
  assert.ok(fs.existsSync(after.path))
  assert.equal(fs.existsSync(before.path), false)
  /* 改名不动身份：会话与记忆目录仍挂在同一条记录上。 */
  assert.equal(after.workspace_id, before.workspace_id)
  assert.equal(after.memory_dir_name, before.memory_dir_name)
  /* 非法名与重名都被挡下，磁盘保持原样。 */
  await assert.rejects(m.renameByPath(after.path, 'a/b'), { code: 'VALIDATION' })
  fs.mkdirSync(path.join(f.projects, '占用名'))
  await assert.rejects(m.renameByPath(after.path, '占用名'), { code: 'PATH_BOUND' })
  assert.ok(fs.existsSync(after.path))
})

/* 用户要求：在资源管理器里移动文件夹后，脑图层级要自动跟上。 */
test('hierarchy follows physical containment after folders move on disk', async t => {
  const f = await fixture(t), m = f.manager
  assert.equal(m.row('dataset').parent_id, null)
  /* 把 dataset 移进已登记的 cases 目录，同步后父级应当变成 cases。 */
  fs.renameSync(m.row('dataset').path, path.join(f.projects, 'cases', 'dataset'))
  await m.sync()
  assert.equal(m.row('dataset').parent_id, 'cases')
  assert.equal(m.row('dataset').status, 'available')
  /* 反向：把它移到没有登记父级的顶层位置，父级应当变回 null。 */
  fs.renameSync(m.row('dataset').path, path.join(f.projects, 'dataset-2'))
  await m.sync()
  assert.equal(m.row('dataset').parent_id, null)
})

/* 回归：POST /projects 曾无条件用 node.parent_id 覆盖调用方传入的
 * parentWorkspaceId。新建子工作区时 node.parent_id 还是 null，父级被顶掉，
 * 客户端误判「已挂好」，中枢里其实一直是顶层（画布靠本地 localStorage 假装）。 */
test('POST /projects 保留显式父级，并同步落到 workspace_nodes.parent_id', async t => {
  const f = await fixture(t)
  const handler = createHttpHandler({ db: f.db, workspaceManager: f.manager })
  async function call(route, body) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.method = 'POST'; req.url = API_PREFIX + route; req.headers = {}
    let status, value
    await handler(req, { writeHead: s => status = s, end: chunk => value = JSON.parse(chunk) })
    return { status, value }
  }

  /* dataset 在 fixture 里是顶层；显式指定父级 agent。 */
  assert.equal(f.manager.row('dataset').parent_id, null)
  const registered = await call('/projects', {
    workspaceId: 'dataset',
    rootPath: f.manager.row('dataset').path,
    parentWorkspaceId: 'agent'
  })
  assert.equal(registered.status, 201)
  assert.equal(registered.value.project.parentWorkspaceId, 'agent')
  /* 关键断言：中枢读的快照（workspace_nodes）也必须是 agent，不是 null。 */
  assert.equal(f.manager.row('dataset').parent_id, 'agent')
  assert.equal(f.manager.row('dataset').parent_mode, 'explicit')
  assert.equal(registered.value.parentApplied, true)

  /* 不传父级时保持原值，不能被 null 抹掉。 */
  const again = await call('/projects', {
    workspaceId: 'dataset',
    rootPath: f.manager.row('dataset').path
  })
  assert.equal(again.status, 201)
  assert.equal(f.manager.row('dataset').parent_id, 'agent')
})

/* 回归（2026-12-24 DSH 0.4.0-alpha.1）：
 * 宿主 WorkspaceEntity 移除了顶层 .path，改为 defaultEnvironmentId +
 * registry.environments.mainDirectory(envId)；workspace.json 也改为
 * tables.environments[envId].resources[0].path。新建子工作区（如 dsh-music）
 * 必须能被 syncNow / POST /projects / POST /tasks / 技能与记忆工作区读取正常识别。 */
test('DSH 0.4.0+ defaultEnvironmentId 工作区可正常同步、登记项目、建任务并识别孤儿', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-workspaces-v3-'))
  const home = path.join(root, 'home')
  const parentDir = path.join(root, 'plugins')
  const childDir = path.join(parentDir, 'dsh-music')
  const goneDir = path.join(root, 'gone-music')
  fs.mkdirSync(childDir, { recursive: true })
  fs.mkdirSync(path.join(home, 'storages'), { recursive: true })

  const envMap = new Map([
    ['env-parent', { id: 'env-parent', resources: [{ kind: 'dir', path: parentDir }] }],
    ['env-child', { id: 'env-child', resources: [{ kind: 'dir', path: childDir }] }],
    ['env-gone', { id: 'env-gone', resources: [{ kind: 'dir', path: goneDir }] }],
  ])
  const native = [
    { id: 'ws-parent', title: 'plugins', defaultEnvironmentId: 'env-parent', sessionIds: [] },
  ]
  const registry = {
    environments: {
      get: (id) => envMap.get(id),
      mainDirectory: (id) => {
        const env = envMap.get(id)
        if (!env) throw new Error('missing env ' + id)
        return env.resources[0].path
      }
    },
    list: () => native,
    get: (id) => native.find(w => w.id === id),
    create: async (dir, title) => {
      const envId = 'env-' + (envMap.size + 1)
      envMap.set(envId, { id: envId, resources: [{ kind: 'dir', path: dir }] })
      const entity = { id: 'ws-' + (native.length + 1), title, defaultEnvironmentId: envId, sessionIds: [] }
      native.push(entity)
      return entity
    },
    delete: (id) => {
      const idx = native.findIndex(w => w.id === id)
      if (idx < 0) return false
      native.splice(idx, 1)
      return true
    }
  }
  const db = openHubDb()
  const warnings = []
  const manager = new WorkspaceManager({
    db, home, registry,
    logger: { warn: (msg) => warnings.push(String(msg)) }
  })
  t.after(async () => {
    await manager.close()
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })

  await manager.sync()
  assert.equal(manager.row('ws-parent').path, parentDir)

  // 新建 DSH 0.4.0 形态子工作区（无 .path 字段）+ 一条缺环境的脏数据，sync 不能被拖垮
  native.push({ id: 'ws-broken', title: 'broken', defaultEnvironmentId: 'env-missing', sessionIds: [] })
  native.push({ id: 'ws-child', title: 'dsh-music', defaultEnvironmentId: 'env-child', sessionIds: [] })

  const handler = createHttpHandler({ db, workspaceManager: manager })
  async function call(route, body) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.method = 'POST'; req.url = API_PREFIX + route; req.headers = {}
    let status, value
    await handler(req, { writeHead: s => status = s, end: chunk => value = JSON.parse(chunk) })
    return { status, value }
  }

  // POST /projects 先走 workspaceManager.sync()，不能再抛「workspaceId 与 rootPath 必填」
  const proj = await call('/projects', {
    workspaceId: 'ws-child',
    rootPath: childDir,
    title: 'dsh-music',
    parentWorkspaceId: 'ws-parent'
  })
  assert.equal(proj.status, 201)
  assert.equal(proj.value.project.workspaceId, 'ws-child')
  assert.equal(proj.value.project.rootPath, childDir)
  assert.equal(manager.row('ws-child').path, childDir)
  assert.equal(manager.row('ws-child').parent_id, 'ws-parent')
  assert.ok(warnings.some(msg => msg.includes('ws-broken')), 'missing-path native workspace logs warning instead of crashing sync')

  // 紧接着在新子工作区里创建任务必须成功
  const createdTask = await call('/tasks', {
    legacyCardId: 'card-music-1',
    projectId: proj.value.project.projectId,
    title: '开发 dsh-music',
    requirement: '开发 dsh-music',
    boardColumn: 'todo',
    enqueue: false,
    actor: 'board'
  })
  assert.equal(createdTask.status, 201)
  assert.equal(createdTask.value.task.workspaceId, 'ws-child')

  // listOrphanRegistrations 同样兼容无 .path 的 v3 实体
  native.push({ id: 'ws-gone', title: 'dsh-music', defaultEnvironmentId: 'env-gone', sessionIds: [] })
  const orphans = manager.listOrphanRegistrations()
  assert.equal(orphans.length, 1)
  assert.equal(orphans[0].id, 'ws-gone')
  assert.equal(orphans[0].path, goneDir)
  assert.equal(orphans[0].survivorId, 'ws-child')

  // 直接读 v3 workspace.json（无 workspaces.json 托管快照）时，skills 与 memory 模块都能解析路径
  const rawHome = path.join(root, 'raw-home')
  fs.mkdirSync(path.join(rawHome, 'storages'), { recursive: true })
  fs.writeFileSync(path.join(rawHome, 'storages', 'workspace.json'), JSON.stringify({
    tables: {
      workspaces: {
        'ws-child': { title: 'dsh-music', defaultEnvironmentId: 'env-child', sessionIds: [] }
      },
      environments: {
        'env-child': { resources: [{ kind: 'dir', path: childDir }] }
      }
    }
  }), 'utf8')
  const skillWs = readSkillWorkspaces(rawHome)
  assert.deepEqual(skillWs, [{ id: 'ws-child', path: childDir, title: 'dsh-music' }])
  const memWs = readMemoryWorkspaces(rawHome)
  assert.deepEqual(memWs, [{ id: 'ws-child', path: childDir, title: 'dsh-music' }])
})
