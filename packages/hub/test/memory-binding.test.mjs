import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import test,{before,after} from 'node:test'
import {memoryBinding,memoryCwd} from '../../dsh-personal-memory/lib/workspace-binding.js'
import {renderAncestorBlock} from '../../dsh-personal-memory/lib/hierarchy/hierarchy.js'
import {handoffTool} from '../../dsh-personal-memory/lib/hierarchy/handoff.js'
import * as storeModule from '../../dsh-personal-memory/lib/store.js'
import * as evolve from '../../dsh-personal-memory/lib/index.js'
import * as review from '../../dsh-personal-memory/lib/review.js'
import * as tab from '../../dsh-personal-memory/lib/memory-tab.js'

let root
before(async()=>{
  root=fs.mkdtempSync(path.join(os.tmpdir(),'dsh-memory-binding-test-'))
})
after(()=>{if(root){assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep)&&path.basename(root).startsWith('dsh-memory-binding-test-'));fs.rmSync(root,{recursive:true,force:true})}})
function fixture(t) {
  const home=fs.mkdtempSync(path.join(root,'home-')),memory=path.join(home,'memories')
  const nodes=['a','b','c','parent'].map((id,i)=>({workspaceId:id,path:path.join(home,id),title:id,memoryDirName:String(i+1).repeat(12),parentWorkspaceId:id==='b'?'parent':null}))
  for(const n of nodes){fs.mkdirSync(n.path);fs.mkdirSync(path.join(memory,'projects',n.memoryDirName),{recursive:true});fs.writeFileSync(path.join(memory,'projects',n.memoryDirName,'KEY.md'),storeModule.serializeEntries([`${n.workspaceId}-only-key`]))}
  const projection=path.join(home,'dsh-super-hub','workspaces.json');fs.mkdirSync(path.dirname(projection),{recursive:true})
  const data={version:1,nodes,sessionClaims:{s:'b'}}
  const publish=()=>fs.writeFileSync(projection,JSON.stringify(data))
  publish()
  const previous=process.env.DSH_HOME;process.env.DSH_HOME=home
  t.after(()=>{if(previous===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=previous})
  const agent={id:'s',session:{id:'s',header:{id:'s',cwd:nodes[0].path,origin:'user'}}}
  const store=new storeModule.MemoryStore(memory,{entryDatePrefix:false}),archive=new storeModule.ArchiveStore(memory)
  const queue=new storeModule.SuggestionQueue(path.join(memory,'SUGGESTIONS.jsonl'))
  const config={...evolve.DEFAULTS,memoryDir:memory,keyBranchFilter:false,perTurnProjectWrites:false,perTurnDailyWrites:false,perTurnKeyWrites:false}
  const tool=evolve.memoryTool({},config,store,queue,()=>config,archive)
  return {home,memory,data,publish,projection,agent,store,archive,queue,config,tool,dir:id=>path.join(memory,'projects',nodes.find(n=>n.workspaceId===id).memoryDirName)}
}

test('native cwd stays A while KEY snapshot, project log read/write and memory tab use claimed B',async t=>{
  const f=fixture(t)
  assert.equal(memoryBinding(f.agent,f.memory).workspaceId,'b')
  assert.equal(memoryCwd(f.agent),f.data.nodes[1].path)
  const snapshot=evolve.renderSnapshot(f.config,f.store,f.agent)
  assert.ok(snapshot.includes('b-only-key'));assert.ok(!snapshot.includes('a-only-key'))
  const result=await f.tool.execute({action:'add',target:'project',content:'B project progress'}, {agent:f.agent})
  assert.equal(result.ok,true)
  assert.ok(fs.readFileSync(path.join(f.dir('b'),'MEMORY.md'),'utf8').includes('B project progress'))
  assert.equal(fs.existsSync(path.join(f.dir('a'),'MEMORY.md')),false)
  const read=await f.tool.execute({action:'list',target:'project'},{agent:f.agent})
  assert.ok(JSON.stringify(read).includes('B project progress'))
  const files=tab.buildMemoryFiles(f.config,f.store,memoryCwd(f.agent))
  assert.equal(files.find(r=>r.key==='project').path,path.join(f.dir('b'),'MEMORY.md'))
  assert.equal(f.agent.session.header.cwd,f.data.nodes[0].path)
})

test('same project shares log across sessions; second move changes future writes without copying A or B',async t=>{
  const f=fixture(t)
  f.store.add('project','shared B progress',f.agent)
  const sibling={session:{header:{id:'another',cwd:f.data.nodes[1].path}}}
  assert.ok(f.store.entriesOf('project',sibling).some(e=>e.includes('shared B progress')))
  f.data.sessionClaims.s='c';f.publish()
  assert.ok(evolve.renderSnapshot(f.config,f.store,f.agent).includes('c-only-key'))
  assert.ok(!evolve.renderSnapshot(f.config,f.store,f.agent).includes('b-only-key'))
  f.store.add('project','C new progress',f.agent)
  assert.ok(fs.readFileSync(path.join(f.dir('c'),'MEMORY.md'),'utf8').includes('C new progress'))
  assert.ok(!fs.readFileSync(path.join(f.dir('b'),'MEMORY.md'),'utf8').includes('C new progress'))
  assert.equal(fs.readFileSync(path.join(f.dir('a'),'KEY.md'),'utf8').trim(),'a-only-key')
})

test('KEY writes still require confirmation; identical suggestions from separate projects never merge',async t=>{
  const f=fixture(t),aAgent={session:{header:{id:'other-a',cwd:f.data.nodes[0].path}}}
  await f.tool.execute({action:'add',target:'key',content:'durable verified rule'},{agent:f.agent})
  assert.equal(fs.readFileSync(path.join(f.dir('b'),'KEY.md'),'utf8').trim(),'b-only-key')
  review.enqueueSuggestion(f.queue,'key','durable verified rule','A source',aAgent)
  review.enqueueSuggestion(f.queue,'key','durable verified rule','B source',f.agent)
  assert.equal(f.queue.read().length,2)
  assert.equal(f.queue.read()[0].workspaceId,'b')
  assert.equal(f.queue.read()[0].hits,2)
  f.data.sessionClaims.s='c';f.publish()
  const report=review.approveSuggestions(f.store,null,f.queue,[1],f.agent)
  assert.equal(report.remaining,1)
  assert.ok(fs.readFileSync(path.join(f.dir('b'),'KEY.md'),'utf8').includes('durable verified rule'))
  assert.equal(fs.readFileSync(path.join(f.dir('c'),'KEY.md'),'utf8').trim(),'c-only-key')
})

test('archive/restore helpers and handoff use the same binding; ancestors do not duplicate own KEY',async t=>{
  const f=fixture(t)
  const inherited=renderAncestorBlock(f.agent,{memoryDir:f.memory})
  assert.ok(inherited.includes('parent-only-key'));assert.ok(!inherited.includes('b-only-key'));assert.ok(!inherited.includes('a-only-key'))
  const written=await handoffTool({memoryDir:f.memory}).execute({action:'write',content:'Continue B next step'},{agent:f.agent})
  assert.equal(written.ok,true);assert.ok(written.file.includes(f.data.nodes[1].memoryDirName))
  const keyResult=await f.tool.execute({action:'archive',target:'key',match:'b-only-key'},{agent:f.agent})
  assert.equal(keyResult.ok,true,keyResult.message)
  assert.ok(fs.readFileSync(path.join(f.dir('b'),'KEY-archive.md'),'utf8').includes('b-only-key'))
  assert.equal(fs.existsSync(path.join(f.dir('a'),'KEY-archive.md')),false)
})

test('invalid or unreadable ownership fails closed; unregistered sessions keep legacy behavior',t=>{
  const f=fixture(t)
  const legacy={session:{header:{id:'legacy',cwd:path.join(f.home,'outside')}}}
  assert.equal(memoryCwd(legacy),legacy.session.header.cwd)
  f.data.sessionClaims.s='not-a-workspace';f.publish()
  assert.throws(()=>f.store.add('project','must not write A',f.agent),/MEMORY_BINDING_INVALID/)
  const blockedSnapshot=evolve.renderSnapshot(f.config,f.store,f.agent)
  assert.ok(blockedSnapshot.includes('项目记忆暂不可用'));assert.ok(!blockedSnapshot.includes('a-only-key'))
  fs.writeFileSync(f.projection,'invalid-json')
  assert.throws(()=>f.store.entriesOf('key',f.agent),/MEMORY_BINDING_UNAVAILABLE/)
  fs.unlinkSync(f.projection)
  assert.throws(()=>f.store.add('project','must not write A',f.agent),/MEMORY_BINDING_UNAVAILABLE/)
  assert.equal(fs.existsSync(path.join(f.dir('a'),'MEMORY.md')),false)
})

