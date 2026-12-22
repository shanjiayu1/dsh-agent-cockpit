import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Readable} from 'node:stream'
import test from 'node:test'
import {apply,name,inject,resolvePersonalConfig,DEFAULTS} from '../index.js'
import {MemoryStore} from '../lib/store.js'
import {getUpdateChecker} from '../lib/personal-update.js'
import {installPersonal,restorePersonal,ROOT} from '../scripts/install-personal.mjs'

function fixture(t) {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'dsh-personal-memory-test-'))
  const previous=process.env.DSH_HOME;process.env.DSH_HOME=home
  t.after(()=>{
    if(previous===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=previous
    const link=path.join(home,'profiles','desktop','node_modules','dsh-personal-memory')
    if(fs.existsSync(link) && fs.lstatSync(link).isSymbolicLink()){assert.equal(fs.realpathSync(link),fs.realpathSync(ROOT));fs.rmdirSync(link)}
    assert.ok(path.resolve(home).startsWith(path.resolve(os.tmpdir())+path.sep)&&path.basename(home).startsWith('dsh-personal-memory-test-'))
    fs.rmSync(home,{recursive:true,force:true})
  })
  return home
}
function fakeContext(agent) {
  const state={tools:[],contexts:[],routes:[],effects:[]}
  const register=(list,entry)=>{list.push(entry);return ()=>{const i=list.indexOf(entry);if(i>=0)list.splice(i,1)}}
  const services={tools:{register:d=>register(state.tools,d)},systemPrompt:{context:d=>register(state.contexts,d)},webServer:{register:d=>register(state.routes,d)}}
  const ctx={...services,logger:{warn(){},info(){},error(){}},get:key=>key==='agents'?{get:()=>agent}:services[key],on:()=>()=>{},
    effect(fn){const dispose=fn();state.effects.push(dispose);return dispose},inject(deps,cb){if(deps.every(d=>services[d]))return cb(ctx);return {dispose(){}}}}
  return {ctx,state,dispose(){for(const fn of state.effects.reverse())if(typeof fn==='function')fn()}}
}
function coreConfig(memoryDir) {
  const config={memoryDir,skillDir:path.join(memoryDir,'test-skills'),injectMemory:true,reviewEnabled:true}
  for(const [key,value] of Object.entries(DEFAULTS))if(typeof value==='boolean' && !['injectMemory','reviewEnabled'].includes(key))config[key]=false
  return config
}
async function request(handler,url,method='GET',body) {
  const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);Object.assign(req,{url,method,headers:{}})
  let status,json;await handler(req,{writeHead:n=>status=n,end:v=>json=JSON.parse(v)})
  return {status,json}
}

test('one personal plugin registers core, ancestor context and handoff exactly once and preserves data',async t=>{
  const home=fixture(t),memory=path.join(home,'memories')
  const nodes=['a','b','parent'].map((id,i)=>({workspaceId:id,path:path.join(home,id),title:id,memoryDirName:String(i+1).repeat(12),parentWorkspaceId:id==='b'?'parent':null}))
  for(const n of nodes)fs.mkdirSync(n.path)
  const projection=path.join(home,'dsh-super-hub','workspaces.json');fs.mkdirSync(path.dirname(projection),{recursive:true});fs.writeFileSync(projection,JSON.stringify({version:1,nodes,sessionClaims:{s:'b'}}))
  const agent={id:'s',session:{id:'s',header:{id:'s',cwd:nodes[0].path}}}
  const store=new MemoryStore(memory,{entryDatePrefix:false})
  for(const n of nodes)store.add('key',n.workspaceId+' durable fact',{session:{header:{cwd:n.path}}})
  store.add('memory','existing global preference');store.add('user','existing user profile')
  const {ctx,state,dispose}=fakeContext(agent)
  try {
    apply(ctx,{...coreConfig(memory),hierarchy:{maxDepth:5,handoffEnabled:true}})
    assert.equal(name,'dsh-personal-memory');assert.ok(inject.includes('tools'))
    for(const tool of ['memory','memory_handoff','memory_suggest'])assert.equal(state.tools.filter(d=>d.name===tool).length,1)
    assert.equal(state.contexts.filter(d=>d.name==='memory:snapshot').length,1)
    assert.equal(state.contexts.filter(d=>d.name==='memory:hierarchy').length,1)
    const snapshot=state.contexts.find(d=>d.name==='memory:snapshot').text({agent})
    assert.ok(snapshot.includes('b durable fact'));assert.ok(!snapshot.includes('a durable fact'))
    assert.ok(snapshot.includes('existing global preference'));assert.ok(snapshot.includes('existing user profile'))
    const inherited=state.contexts.find(d=>d.name==='memory:hierarchy').text({agent})
    assert.ok(inherited.includes('parent durable fact'));assert.ok(!inherited.includes('b durable fact'))
    const result=await state.tools.find(d=>d.name==='memory').execute({action:'add',target:'project',content:'B progress'},{agent})
    assert.equal(result.ok,true)
    assert.equal(fs.existsSync(path.join(memory,'projects',nodes[0].memoryDirName,'MEMORY.md')),false)
    assert.ok(fs.readFileSync(path.join(memory,'projects',nodes[1].memoryDirName,'MEMORY.md'),'utf8').includes('B progress'))
    const handoff=await state.tools.find(d=>d.name==='memory_handoff').execute({action:'write',content:'continue B'},{agent})
    assert.equal(handoff.ok,true);assert.ok(handoff.file.includes(nodes[1].memoryDirName))
    const route=state.routes.find(d=>d.path==='/memory-evolve')
    assert.ok(route,'legacy API remains available for existing UI')
    const files=await request(route.handler,'/memory-evolve/api/memory-files?sessionId=s')
    assert.equal(files.status,200);assert.equal(files.json.cwd,nodes[1].path)
    const version=await request(route.handler,'/memory-evolve/api/update/status')
    assert.equal(version.json.localTag,'v1.0.0');assert.equal(version.json.status,'unsupported')
  } finally {dispose()}
})

test('memory injection off disables both contexts while explicit tools remain available; handoff is off by default',t=>{
  const home=fixture(t),{ctx,state,dispose}=fakeContext()
  try {apply(ctx,{...coreConfig(path.join(home,'memories')),injectMemory:false});assert.equal(state.contexts.length,0);assert.ok(state.tools.some(d=>d.name==='memory'));assert.equal(state.tools.some(d=>d.name==='memory_handoff'),false)}finally{dispose()}
  const cfg=resolvePersonalConfig({memoryDir:path.join(home,'custom'),hierarchy:{memoryDir:path.join(home,'wrong')}})
  assert.equal(cfg.hierarchy.memoryDir,cfg.config.memoryDir)
  assert.throws(()=>resolvePersonalConfig({hierarchy:{bad:1}}),/未知/)
})

test('default builtin skill synchronization copies safely on Windows',t=>{
  const home=fixture(t),memory=path.join(home,'memories'),skills=path.join(home,'skills'),{ctx,state,dispose}=fakeContext()
  try {
    apply(ctx,{...coreConfig(memory),coiSyncSkills:true,skillDir:skills})
    assert.ok(fs.existsSync(path.join(skills,'memory-consolidate','SKILL.md')))
    assert.equal(state.tools.some(t=>t.name==='memory_handoff'),false)
  } finally {dispose()}
})

test('installation replaces only memory bundles, keeps old code and data, is idempotent and can restore',t=>{
  const home=fixture(t),dir=path.join(home,'profiles','desktop');fs.mkdirSync(dir,{recursive:true})
  const original={dependencies:{'dsh-memory-evolve':'upstream','dsh-memory-hierarchy':'link:old','dsh-my-taskboard':'link:board'},dsh:{profile:{bundles:['base','dsh-memory-evolve','dsh-memory-hierarchy','dsh-my-taskboard','hub']}}}
  const file=path.join(dir,'package.json');fs.writeFileSync(file,JSON.stringify(original));fs.writeFileSync(path.join(dir,'cordis.patch.yml'),'# other settings\n[]\n')
  for(const legacy of ['dsh-memory-evolve','dsh-memory-hierarchy'])fs.mkdirSync(path.join(dir,'node_modules',legacy),{recursive:true})
  const data=path.join(home,'memories','USER.md');fs.mkdirSync(path.dirname(data),{recursive:true});fs.writeFileSync(data,'keep this data')
  const dry=installPersonal({home,dryRun:true});assert.equal(dry.enabledBundle,name)
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),original)
  const installed=installPersonal({home}),pkg=JSON.parse(fs.readFileSync(file,'utf8'))
  assert.deepEqual(pkg.dsh.profile.bundles,['base','dsh-personal-memory','dsh-my-taskboard','hub'])
  assert.equal(pkg.dependencies['dsh-my-taskboard'],'link:board');assert.equal(pkg.dependencies['dsh-memory-evolve'],undefined)
  assert.equal(fs.realpathSync(path.join(dir,'node_modules',name)),fs.realpathSync(ROOT))
  assert.equal(fs.readFileSync(data,'utf8'),'keep this data')
  assert.equal(installPersonal({home}).changed,false)
  restorePersonal(installed.backup);assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),original)
})

test('personal updater cannot fetch or overwrite upstream; client and bundle use the personal module ID',async()=>{
  const updater=getUpdateChecker();assert.equal(await updater.badgeUpdate(),0);assert.equal((await updater.update('v999')).ok,false)
  assert.match((await updater.status()).lastError.message,/个人整合版/)
  assert.ok(fs.readFileSync(path.join(ROOT,'lib','client.js'),'utf8').startsWith('window.__ModuleLoader__.load({ id: "dsh-personal-memory",'))
  assert.match(fs.readFileSync(path.join(ROOT,'cordis.patch.yml'),'utf8'),/name: dsh-personal-memory/)
  assert.ok(fs.readFileSync(path.join(ROOT,'LICENSE'),'utf8').includes('dsh-external'))
})
