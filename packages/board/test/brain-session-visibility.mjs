import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name,indent='      '){const a=source.indexOf(indent+'function '+name+'('),b=source.indexOf('\n'+indent+'}\n',a);assert.ok(a>=0&&b>a,name);return source.slice(a,b+indent.length+3)}
const video={workspaceId:'video',managed:true,title:'Video',path:'D:/new/video',previousPaths:['D:/old/video'],nativeIds:['video-old','video-new']}
const c={workspaces:[video],brainClaims:{claimed:'video-old',stale:'missing'},ownerOf:{owned:'video'},brainArchives:{},brainAcpRuns:{},brainAliases:{},localParents:{},brainHiddenSessions:{},archivedSet:{},wsTitle:{},brainSkin:'radial3d',brainAliasKey:x=>x,brainTooBroad:()=>false,brainInside:()=>false,brainKey:x=>x,toTime:x=>Number(x)||0}
vm.createContext(c)
vm.runInContext(method('reconcileBrainWorkspaceArchives','    '),c)
vm.runInContext(method('brainArchiveMask','    '),c)
vm.runInContext(method('brainSessionHasExecution','    '),c)
vm.runInContext(method('brainConversationCatalog','    '),c)
vm.runInContext(method('brainVisibleParents','    '),c)
for(const name of ['sessionWorkspaceId','brainOwner','brainLayout'])vm.runInContext(method(name),c)
assert.equal(c.sessionWorkspaceId({id:'claimed'}),'video','old native claims resolve to canonical workspace identity')
assert.equal(c.sessionWorkspaceId({id:'stale',cwd:'D:/OLD/video/sub'}),'video','stale claim does not block old-path recovery')
assert.equal(c.sessionWorkspaceId({id:'owned'}),'video')
const interrupted={id:'new',cwd:'D:/old/video',blank:true,running:false,updatedAt:100,projectionValues:{modelSelection:{lastUsed:{provider:'deepseek',model:'example'}}}}
c.sessionList={ids:[],byId:{new:interrupted}}
let scene=c.brainLayout(true)
assert.equal(scene.sessions.length,1,'new retained summary is rendered even before ids catches up')
assert.equal(scene.sessions[0].wsId,'video')
assert.equal(scene.sessions[0].title,'新对话','interruption before title generation does not hide the conversation')
c.sessionList.byId.new={...interrupted,projectionValues:{},blank:false}
assert.equal(c.brainLayout(true).sessions.length,1,'nonblank interrupted conversation stays visible without model projections')
c.sessionList.byId.new={...interrupted,projectionValues:{},blank:true}
assert.equal(c.brainLayout(true).sessions.length,0,'unused blank conversation is still omitted')
c.sessionList.byId.new={...interrupted,origin:'subagent'}
assert.equal(c.brainLayout(true).sessions.length,0,'subagent fallbacks do not become top-level conversations')
c.sessionList.byId.new=interrupted;c.archivedSet.new=true
assert.equal(c.brainLayout(true).sessions.length,0,'explicit archive still applies')
delete c.archivedSet.new
c.workspaces[0].sessionIds=['failed-native']
c.brainAcpRuns['failed-native']={title:'Video task failed before first output',cwd:'D:/old/video',at:120,running:true}
c.sessionList={ids:[],byId:{}}
scene=c.brainLayout(true)
assert.equal(scene.sessions.length,1,'confirmed workspace conversation with an execution record survives a missing Host summary')
assert.equal(scene.sessions[0].id,'failed-native')
assert.equal(scene.sessions[0].wsId,'video')
assert.equal(scene.sessions[0].running,false,'stale execution history is not treated as current running state')
c.archivedSet['failed-native']=true
assert.equal(c.brainLayout(true).sessions.length,0,'metadata fallback never revives an archived conversation')
c.workspaces[0].sessionIds.push('unused-blank')
assert.deepEqual(Array.from(c.brainLayout(true).sessions,s=>s.id),['unused-blank'],'a real workspace-registered conversation is visible before its first execution or summary')
c.workspaces[0].nativeSessionIds=[]
assert.equal(c.brainLayout(true).sessions.length,0,'stale Hub-only membership does not create phantom cards when native membership is known')
delete c.workspaces[0].nativeSessionIds
c.archivedSet={};c.brainAcpRuns={}
c.workspaces[0].sessionIds=['registered-new','registered-old']
c.sessionList={ids:['registered-new','registered-old','internal-child'],byId:{
  'registered-new':{id:'registered-new',blank:true,running:false,cwd:'D:/new/video',updatedAt:200},
  'registered-old':{id:'registered-old',blank:false,origin:'subagent',running:false,cwd:'D:/new/video',updatedAt:100},
  'internal-child':{id:'internal-child',blank:false,origin:'subagent',running:false,cwd:'D:/new/video',updatedAt:110}
}}
scene=c.brainLayout(true)
assert.deepEqual(Array.from(scene.sessions,s=>s.id).sort(),['registered-new','registered-old'],'explicit workspace membership retains both a new blank card and a historical card despite coarse origin flags')
assert.equal(c.sessionList.byId['registered-old'].registeredWorkspaceId,undefined,'membership enrichment does not mutate Host summaries')
c.workspaces[0].parentWorkspaceId='deleted-parent'
scene=c.brainLayout(true)
assert.ok(scene.pos.video,'a visible workspace gets coordinates even when its stored parent is no longer registered')
assert.equal(scene.sessions.length,2,'an unavailable ancestor cannot discard real registered conversations before skin layout')
assert.equal(c.workspaces[0].parentWorkspaceId,'deleted-parent','drawing repair does not modify the persisted memory hierarchy')
const cycle=c.brainVisibleParents([{id:'a'},{id:'b'}],{a:'b',b:'a'})
assert.ok(!cycle.a||!cycle.b,'cycle repair always yields an allocatable visible forest')
c.workspaces=[{...video,parentWorkspaceId:'deleted-root'},
  {workspaceId:'animation',managed:true,parentWorkspaceId:'video',path:'D:/new/video/animation'},
  {workspaceId:'taskboard',managed:true,parentWorkspaceId:'animation',path:'D:/new/video/animation/taskboard',nativeSessionIds:['one','two','three']}]
c.ownerOf={one:'taskboard',two:'taskboard',three:'taskboard'};c.brainClaims={};c.archivedSet={};c.brainAcpRuns={}
c.sessionList={ids:['one','two','three'],byId:Object.fromEntries(['one','two','three'].map((id,i)=>[id,{id,title:id,blank:false,running:false,updatedAt:300+i,cwd:'D:/new/video/animation/taskboard'}]))}
scene=c.brainLayout(true)
assert.equal(scene.sessions.filter(s=>s.wsId==='taskboard').length,3,'complete summaries on a deeply nested workspace survive a removed top-level ancestor')
assert.ok(scene.pos.video&&scene.pos.animation&&scene.pos.taskboard,'all levels share the same normalized visible tree before card creation')
console.log('PASS: interrupted and untitled conversations, partial catalogs, old workspace IDs/paths and explicit archives')
export { c }
