import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'

const source = fs.readFileSync(new URL('../../dsh-my-taskboard/client.js',import.meta.url),'utf8')
/* 切片里现在含 useEffect/useRef 等 React hook 调用（它们在组件作用域内定义，
 * 不在切片范围内），补 no-op 实现即可让被测函数独立执行。 */
/* 切片是被测函数的区间，但它引用了大量组件作用域里的符号（hook、UI 状态、
 * setter）。测试只关心被测函数本身的行为，所以这里给未定义标识符兜底：
 * 任何缺失的名字都解析成 no-op，而不是让整段执行失败。
 * 已显式提供的符号优先，不会被兜底覆盖。 */
function load(start,end,context) {
  var hooks = {
    useEffect:function(){}, useLayoutEffect:function(){},
    useMemo:function(f){return typeof f==='function'?f():f},
    useCallback:function(f){return f}, useRef:function(v){return {current:v}},
    useState:function(v){return [typeof v==='function'?v():v,function(){}]}
  }
  for (var k in hooks) if (!(k in context)) context[k] = hooks[k]
  vm.createContext(context)
  var slice = source.slice(source.indexOf('function '+start+'('),source.indexOf('function '+end+'(',source.indexOf('function '+start+'(')))
  // 缺符号时补一个 no-op 再重试，最多 40 轮（组件里的符号数量有限）
  for (var attempt=0; attempt<40; attempt++) {
    try { return vm.runInContext(slice, context) }
    catch (error) {
      var missing = /^(?:\w+ is not defined|.*? is not defined)/.test(error.message)
        && (error.message.match(/^([A-Za-z_$][\w$]*) is not defined/) || [])[1]
      if (!missing) throw error
      context[missing] = function(){}
    }
  }
  throw new Error('补齐符号后仍无法执行切片：'+start+'..'+end)
}
test('pointer drag targets another workspace or the root; cancelled drags cannot mutate parents',()=>{
  const changes=[],c={workspaceDragRef:{current:null},workspaceSkipClick:{current:false},workspaceChangeBusy:false,
    managedWorkspace:id=>({workspaceId:id}),setWorkspaceDragView(){},changeWorkspaceParent:(...args)=>changes.push(args),
    document:{elementFromPoint:()=>({closest:()=>({getAttribute:()=> 'cases'})})}}
  load('workspacePointerDown','renderBrain',c)
  const event={button:0,pointerId:1,clientX:0,clientY:0,stopPropagation(){},currentTarget:{setPointerCapture(){}}}
  c.workspacePointerDown(event,'dataset');c.workspacePointerMove({...event,clientX:20});c.workspacePointerUp(event,false)
  assert.deepEqual(changes,[['dataset','cases']]);assert.equal(c.workspaceSkipClick.current,true)
  c.document.elementFromPoint=()=>({closest:()=>({getAttribute:()=>null})})
  c.workspacePointerDown(event,'dataset');c.workspacePointerMove({...event,clientX:20});c.workspacePointerUp(event,false)
  assert.deepEqual(changes[1],['dataset',''])
  c.workspacePointerDown(event,'dataset');c.workspacePointerMove({...event,clientX:20});c.workspacePointerUp(event,true)
  assert.equal(changes.length,2)
})

test('session creation maps permanent workspace identity to current native identity; stale forks fail',async()=>{
  const created=[],node={status:'available',runtimeWorkspaceId:'new-native',relocatedSessionIds:['old-session']}
  const c={managedWorkspace:()=>node,sessionsSvc:{create:async opts=>{created.push(opts);return 'fresh'} }}
  load('createCardSession','launchCard',c)
  assert.equal(await c.createCardSession({workspaceId:'permanent'},{workspaceId:'permanent'}),'fresh')
  assert.equal(created[0].workspaceId,'new-native')
  await assert.rejects(c.createCardSession({workspaceId:'permanent',forkSourceSessionId:'old-session'},{workspaceId:'permanent'}),/旧目录/)
  node.status='missing'
  await assert.rejects(c.createCardSession({workspaceId:'permanent'},{workspaceId:'permanent'}),/待定位/)
  assert.equal(created.length,1)
})

test('followup refuses moved historical session before acquiring an assignment',async()=>{
  let acquired=0
  const c={managedWorkspace:()=>({status:'available',relocatedSessionIds:['old']}),hubState:{mode:'hub'},hubAcquireExecution:()=>{acquired++;return Promise.resolve()}}
  load('sendManagedFollow','withTimeout',c)
  await assert.rejects(c.sendManagedFollow({workspaceId:'permanent',sessionId:'old'},'continue',[]),/旧目录/)
  assert.equal(acquired,0)
})

test('prompt checks current server workspace location immediately before transport',async()=>{
  let sent=0
  const c={managedNodes:[{workspaceId:'stable',sessionIds:['s']}],hubState:{mode:'legacy'},
    sessionsSvc:{using:()=>{sent++;return Promise.resolve()}},buildPromptContent:()=>Promise.resolve('work'),
    hubFetch:async url=>{assert.equal(url,'/workspaces/stable/check-session');throw new Error('SESSION_PATH_STALE')}}
  load('sendCardPrompt','sendManagedFollow',c)
  await assert.rejects(c.sendCardPrompt('s','work',[]),/SESSION_PATH_STALE/)
  assert.equal(sent,0)
})
