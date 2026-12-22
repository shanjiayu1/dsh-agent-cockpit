import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name){const a=source.indexOf('      function '+name+'('),b=source.indexOf('\n      }\n',a);assert.ok(a>=0&&b>a,name);return source.slice(a,b+9)}
const h=(tag,props,...children)=>({tag,props:props||{},children:children.flat(Infinity).filter(x=>x!==null&&x!==undefined&&x!==false)})
const all=n=>n&&typeof n==='object'?[n,...n.children.flatMap(all)]:[]
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()}
const entries=new Map(),calls=[],notices=[]
const c={h,Promise,Object,Array,String,JSON,uiSessionSvc:{sessionStatus:{getSnapshot:()=>entries}},
  sessionsSvc:{binding:()=>({eventSource:{getSnapshot:()=>({entries:[{event:{type:'tool/call',data:{callId:'cmd',argsRaw:'{"command":"write output.csv"}'}}}]})}})},
  permissionLocaleSvc:null,brainPermissionBusy:'',brainPermissionFlight:{current:null},
  setBrainPermissionBusy:v=>c.brainPermissionBusy=v,setNotice:v=>notices.push(v),setNativeQuestionTick(){},
  brainNativeDraft:{},brainNativeBusy:false,brainNativeQuestion:null,
  setBrainNativeDraft:v=>c.brainNativeDraft=typeof v==='function'?v(c.brainNativeDraft):v,
  setBrainNativeBusy:v=>c.brainNativeBusy=v}
vm.createContext(c)
for(const name of ['pendingPermissionSessions','nativePermissionOf','answerBrainPermission','brainPermissionBlock','nativeQuestionOf','brainNativeDraftOf','patchBrainNativeDraft','pickBrainNativeOption','brainNativeComplete','answerBrainNativeQuestion','brainApprovalQuestionBlock','brainNativeBlock'])vm.runInContext(method(name),c)
function pending(id,fail=false){const p={key:id,kind:'approval',toolName:'terminal',callId:'cmd',reason:'需要写入项目外目录',answerable:true,answer(outcome){calls.push([id,outcome]);if(fail)return Promise.reject(Error('offline'));p.answerable=false;entries.delete(id);return Promise.resolve()}};entries.set(id,{pendingInteraction:p});return p}
const p=pending('a');pending('b')
let request=c.nativePermissionOf('a')
assert.equal(request.pending,p);assert.ok(request.details.includes('write output.csv'))
assert.deepEqual(Array.from(c.pendingPermissionSessions()),['a','b'])
let tree=c.brainPermissionBlock(request)
assert.equal(all(tree).filter(n=>n.tag==='button').length,2,'direct approval offers only reject and allow once')
assert.ok(JSON.stringify(tree).includes('需要写入项目外目录'))
c.answerBrainPermission(request,'allowed-once');c.answerBrainPermission(request,'allowed-once');await flush()
assert.deepEqual(calls,[['a','allowed-once']],'rapid clicks settle once')
assert.equal(c.brainPermissionBusy,'');assert.equal(c.nativePermissionOf('a'),null)
assert.deepEqual(Array.from(c.pendingPermissionSessions()),['b'],'other sessions remain pending')
c.answerBrainPermission(request,'allowed-once');await flush();assert.equal(calls.length,1,'stale requests cannot be answered')
request=c.nativePermissionOf('b');c.answerBrainPermission(request,'allowed-always');await flush();assert.equal(calls.length,1,'unsupported persistent grant cannot be invented')
c.answerBrainPermission(request,'rejected');await flush();assert.deepEqual(calls.at(-1),['b','rejected'])
pending('failed',true);request=c.nativePermissionOf('failed');c.answerBrainPermission(request,'allowed-once');await flush()
assert.equal(c.brainPermissionBusy,'');assert.ok(c.nativePermissionOf('failed'));assert.ok(notices.at(-1).includes('offline'),'failed decisions remain retryable')
c.sessionsSvc.binding=()=>{throw Error('no retained history')};assert.ok(c.nativePermissionOf('failed'),'optional command detail failure cannot hide permission controls')

// ACP approval is a structured question: fixed caller-provided answer labels only.
const approval={id:'permission',question:'允许修改文件？',options:[{label:'本次允许'},{label:'拒绝'}],intent:{kind:'approval',approve:'本次允许',reject:'拒绝'}}
const answers=[]
const q={kind:'question',key:'acp',callId:'acp',questions:[approval],snapshot:()=>({state:'open',channel:'waterfall'}),answer:value=>{answers.push(value);return Promise.resolve()}}
entries.clear();entries.set('acp-session',{pendingInteraction:q})
assert.deepEqual(Array.from(c.pendingPermissionSessions()),['acp-session'])
const native=c.nativeQuestionOf('acp-session')
tree=c.brainNativeBlock(native)
assert.equal(all(tree).some(n=>n.tag==='input'),false,'no free text for permission decisions')
assert.equal(JSON.stringify(tree).includes('跳过'),false,'permission cannot be skipped')
assert.equal(JSON.stringify(tree).includes('始终允许'),false,'persistent grant is absent when not offered')
c.answerBrainNativeQuestion(native,{},true);await flush();assert.equal(answers.length,0)
c.answerBrainNativeQuestion(native,{permission:{selected:['invented'],custom:''}});await flush();assert.equal(answers.length,0)
c.pickBrainNativeOption(native,approval,'本次允许');await flush()
assert.equal(answers.length,1);assert.equal(answers[0].answers[0].selected[0],'本次允许','exact caller label is sent through native pending.answer')
q.snapshot=()=>({closed:true});assert.equal(c.pendingPermissionSessions().length,0)
// The real registry effect observes background requests even without a selected session.
let listener,cleanup,ticks=0
c.view='brain';c.brainPickSession='';c.setNativeQuestionTick=()=>ticks++
c.uiSessionSvc.sessionStatus.subscribe=fn=>{listener=fn;return()=>{listener=null}}
c.useEffect=fn=>cleanup=fn()
const effectStart=source.indexOf('      useEffect(function () {',source.indexOf('/* 订阅原生提问注册表'))
const effectEnd=source.indexOf('\n      }, [view, brainPickSession])',effectStart)
assert.ok(effectStart>0&&effectEnd>effectStart)
vm.runInContext(source.slice(effectStart,effectEnd)+'\n      }, [view, brainPickSession])',c)
const before=ticks;pending('background');listener();assert.ok(ticks>before,'background permission arrivals refresh the badge without selecting a session')
cleanup();assert.equal(listener,null,'leaving removes the registry listener')
console.log('PASS: direct/ACP approvals, scoped exact answers, duplicate/stale guards, failure retry, metadata fallback, pending sessions and fixed permission UI')
