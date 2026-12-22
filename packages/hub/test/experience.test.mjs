import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Readable } from 'node:stream'
import { openHubDb } from '../lib/db.js'
import { WorkspaceManager } from '../lib/workspaces.js'
import { ExperienceManager, extractWithLlm } from '../lib/experience.js'
import { createTask,enqueueTask,claimTask,completeTask,verifyTask,appendRequirement } from '../lib/ledger.js'
import { createHttpHandler,API_PREFIX } from '../lib/http.js'

const content='计算病例数前先明确计数单位，并检查重复记录。'
const applicability='按受试者计数时适用；按事件计数时需另行确定去重规则。'
async function fixture(t,extract) {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'dsh-experience-test-')),db=openHubDb()
  const native=['parent','child'].map(id=>{const dir=path.join(home,id);fs.mkdirSync(dir);return {id,title:id,path:dir,sessionIds:[]}})
  const workspaces=new WorkspaceManager({db,home,registry:{list:()=>native,get:id=>native.find(w=>w.id===id)},logger:{warn(){}}})
  await workspaces.sync();await workspaces.setParent('child','parent',1)
  const manager=new ExperienceManager({db,home,logger:{warn(){}},extract:extract || (async(_ctx,input)=>({proposals:[{
    targetWorkspaceId:'parent',content,applicability,reason:'同类病例计数任务均需先确定计数单位。',
    evidence:[{sourceId:input.sources[0].id,quote:input.sources[0].text.slice(0,100)}]
  }]}))})
  const makeTask=()=>createTask(db,{projectId:workspaces.row('child').project_id,title:'病例计数前先明确计数单位，并核查重复记录。'}).task
  t.after(async()=>{await manager.close();await workspaces.close();db.close();assert.ok(path.resolve(home).startsWith(path.resolve(os.tmpdir())+path.sep) && path.basename(home).startsWith('dsh-experience-test-'));fs.rmSync(home,{recursive:true,force:true})})
  return {home,db,workspaces,manager,makeTask}
}
function pass(db,task) {
  enqueueTask(db,{taskId:task.id});const running=claimTask(db,{taskId:task.id,actor:'tester',sessionId:'source-session'})
  completeTask(db,{taskId:task.id,actor:'tester',fence:running.task.fence,summary:'已检查并完成计数单位核对及重复记录核查。'})
  verifyTask(db,{taskId:task.id,decision:'pass',verifier:'user'})
}
function accept(manager,p,patch={}) {
  const target=p.targets.find(n=>n.workspaceId===p.target_workspace_id)
  return manager.review(p.proposal_id,{action:'accept',expectedRevision:p.revision,targetWorkspaceId:p.target_workspace_id,content:p.content,applicability:p.applicability,seenDigest:target.digest,...patch})
}

/**
 * 2026-11-17：任务验收不再自动触发提炼（collect() 里的自动 enqueue 已移除）。
 * 本用例原本靠 pass() 自动排队，现改为显式 enqueue()，保留它真正的价值——
 * 「提炼只产候选、不写 KEY；必须人工 accept 才落盘并带来源」。
 */
test('extraction does not write KEY; explicit approval writes parent with provenance',async t=>{
  let calls=0
  const f=await fixture(t,async(_ctx,input)=>{calls++;return {proposals:[{targetWorkspaceId:'parent',content,applicability,reason:'跨子项目通用规则',evidence:[{sourceId:input.sources[0].id,quote:input.sources[0].text}]}]}})
  const task=f.makeTask(),file=f.manager.keyFile(f.workspaces.row('parent'))
  // pass() 让任务进入 done 并留下 assignments.session_id；提炼本身要显式 enqueue
  pass(f.db,task);f.manager.enqueue(task.id);await f.manager.tick()
  assert.equal(calls,1);assert.equal(fs.existsSync(file),false)
  const pending=f.manager.list().proposals[0]
  assert.equal(pending.state,'pending');assert.ok(pending.sessions.includes('source-session'))
  const result=accept(f.manager,pending)
  assert.equal(result.state,'accepted')
  const text=fs.readFileSync(file,'utf8');assert.ok(text.includes(content));assert.ok(text.includes(task.id));assert.ok(text.includes('source-session'))
  assert.equal(f.manager.list().proposals[0].review.evidence.length,1)
  assert.throws(()=>accept(f.manager,pending),{code:'REVISION_CONFLICT'})
  assert.equal(fs.readFileSync(file,'utf8'),text)
})

test('任务验收通过不再自动排队（自动提炼已移除）',async t=>{
  let calls=0
  const f=await fixture(t,async()=>{calls++;return {proposals:[]}})
  const task=f.makeTask()
  pass(f.db,task)
  await f.manager.tick();await f.manager.tick()
  assert.equal(calls,0,'验收通过不该再触发提炼')
  assert.equal(f.manager.list().jobs.length,0,'不该有自动建的 job')
})

test('auto off suppresses extraction; manual works; exact proposals and existing KEY are deduplicated',async t=>{
  const f=await fixture(t);f.manager.setEnabled(false)
  const task=f.makeTask();pass(f.db,task);await f.manager.tick()
  assert.equal(f.manager.list().jobs.length,0)
  f.manager.enqueue(task.id);await f.manager.tick()
  accept(f.manager,f.manager.list().proposals[0])
  const second=f.makeTask();f.manager.enqueue(second.id);await f.manager.tick()
  assert.equal(f.manager.list().proposals.length,1)
})

test('approval checks concurrent KEY changes, similar/conflicting entries, edited content and current ancestry',async t=>{
  const f=await fixture(t),task=f.makeTask();f.manager.enqueue(task.id);await f.manager.tick()
  const first=f.manager.list().proposals[0],file=f.manager.keyFile(f.workspaces.row('parent'))
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'计算病例数前无需明确计数单位，不必检查重复记录。\n')
  assert.throws(()=>accept(f.manager,first),{code:'MEMORY_CHANGED'})
  const refreshed=f.manager.list().proposals[0]
  assert.ok(refreshed.targets.find(n=>n.workspaceId==='parent').related.length)
  assert.throws(()=>accept(f.manager,refreshed),{code:'POSSIBLE_CONFLICT'})
  assert.throws(()=>accept(f.manager,refreshed,{content:'unsafe\n§\nnew'}),{code:'VALIDATION'})
  await f.workspaces.setParent('child',null,f.workspaces.row('child').revision)
  assert.throws(()=>accept(f.manager,refreshed,{confirmRelated:true}),{code:'TARGET_CHANGED'})
})

test('reject and empty extraction never write formal memory; fabricated evidence and foreign targets fail visibly',async t=>{
  const f=await fixture(t),task=f.makeTask();f.manager.enqueue(task.id);await f.manager.tick()
  const p=f.manager.list().proposals[0]
  f.manager.review(p.proposal_id,{action:'reject',expectedRevision:p.revision})
  assert.equal(fs.existsSync(f.manager.keyFile(f.workspaces.row('parent'))),false)
  f.manager.extract=async()=>({proposals:[]});f.manager.enqueue(f.makeTask().id);await f.manager.tick()
  assert.equal(f.manager.list().proposals.length,1)
  f.manager.extract=async()=>({proposals:[{targetWorkspaceId:'other',content,applicability,reason:'reason',evidence:[]}]})
  f.manager.enqueue(f.makeTask().id);await f.manager.tick();assert.match(f.manager.list().jobs.find(j=>j.state==='failed').error,/目标工作区未授权/)
  f.manager.extract=async()=>({proposals:[{targetWorkspaceId:'parent',content,applicability,reason:'reason',evidence:[{sourceId:'requirement:1',quote:'这是一段没有出现在任何资料中的伪造原文。'}]}]})
  const fabricated=f.manager.enqueue(f.makeTask().id);await f.manager.tick()
  assert.match(f.manager.list().jobs.find(j=>j.job_id===fabricated.job_id).error,/无法在资料中核实/)
})

test('AI conflict assessment is grounded in existing KEY and requires explicit conflict acknowledgment',async t=>{
  const existing='所有汇总采用逐行直接累加方式。'
  const f=await fixture(t,async(_ctx,input)=>({proposals:[{targetWorkspaceId:'parent',content,applicability,reason:'与旧规则适用范围不同，需要审核',assessment:{kind:'conflict',relatedQuote:existing},evidence:[{sourceId:input.sources[0].id,quote:input.sources[0].text}]}]}))
  const file=f.manager.keyFile(f.workspaces.row('parent'));fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,existing)
  f.manager.enqueue(f.makeTask().id);await f.manager.tick()
  const p=f.manager.list().proposals[0]
  assert.equal(p.assessment.kind,'conflict')
  assert.throws(()=>accept(f.manager,p),{code:'POSSIBLE_CONFLICT'})
  accept(f.manager,p,{confirmRelated:true})
  assert.ok(fs.readFileSync(file,'utf8').includes(existing))
})

test('host model adapter uses configured default route and structured JSON; shutdown preserves in-flight work',async t=>{
  let options
  const ctx={get:key=>key==='agentDefaultModel'?{currentSelection:()=>({provider:'test-provider',model:'test-model'})}:key==='llm'?{prepareCall:async config=>({config,async *stream(input){options=input;yield {type:'text-delta',text:'{"proposals":[]}'}}})}:undefined}
  assert.deepEqual(await extractWithLlm(ctx,{sources:[],targets:[]},new AbortController().signal),{proposals:[]})
  assert.equal(options.provider,'test-provider');assert.equal(options.purpose,'hub-experience-extraction')
  const f=await fixture(t,async()=>new Promise(()=>{}));f.manager.enqueue(f.makeTask().id)
  const running=f.manager.tick();await new Promise(resolve=>setImmediate(resolve));await f.manager.close();await running
  assert.equal(f.manager.list().jobs[0].state,'queued')
})

test('task updates invalidate old candidate; failed job retries explicitly, no automatic model-call loop',async t=>{
  const f=await fixture(t),task=f.makeTask();f.manager.enqueue(task.id);await f.manager.tick()
  const p=f.manager.list().proposals[0]
  appendRequirement(f.db,{taskId:task.id,text:'新要求：本轮改为按事件计数。'})
  assert.throws(()=>accept(f.manager,p),{code:'SOURCE_CHANGED'})
  let calls=0;f.manager.extract=async()=>{calls++;throw new Error('model unavailable')}
  f.manager.enqueue(task.id);await f.manager.tick();await f.manager.tick();assert.equal(calls,1)
  f.manager.enqueue(task.id);await f.manager.tick();assert.equal(calls,2)
})

test('HTTP exposes queue, manual extraction, settings and explicit review; unapproved candidates stay pending',async t=>{
  const f=await fixture(t),task=f.makeTask()
  const handler=createHttpHandler({db:f.db,experienceManager:f.manager})
  async function call(method,route,body={}) {
    const req=Readable.from([Buffer.from(JSON.stringify(body))]);Object.assign(req,{method,url:API_PREFIX+route,headers:{}})
    let status,value;await handler(req,{writeHead:s=>status=s,end:v=>value=JSON.parse(v)})
    return {status,value}
  }
  assert.equal((await call('POST','/experience/tasks/'+task.id)).status,202)
  await f.manager.tick()
  assert.equal((await call('GET','/experience')).value.proposals[0].state,'pending')
  assert.equal((await call('POST','/experience/settings',{autoEnabled:false})).value.autoEnabled,false)
  const p=f.manager.list().proposals[0]
  assert.equal((await call('POST','/experience/proposals/'+p.proposal_id,{action:'reject',expectedRevision:p.revision})).status,200)
})
