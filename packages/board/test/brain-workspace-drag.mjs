/* 工作区从属关系拖动：真正的处理器、SVG capture 失败兜底、父/根投放、
   松手命中测试、成环拦截、浮层拒绝、取消/失焦清理、普通点击保留。
   另外：**松手不直接生效**——只弹确认框，确认后才调 changeWorkspaceParent。 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name){const a=source.indexOf('      function '+name+'('),b=source.indexOf('\n      }\n',a);assert.ok(a>=0&&b>a,'missing '+name);return source.slice(a,b+9)}
const nodes={a:{workspaceId:'a',title:'A'},b:{workspaceId:'b',title:'B'},child:{workspaceId:'child',parentWorkspaceId:'a'}}
const listeners=new Map(),changes=[],notices=[],pendings=[]
const c={Math,workspaceSkipClick:{current:false},workspaceDragRef:{current:null},workspaceChangeBusy:false,
  managedWorkspace:id=>nodes[id],setNotice:msg=>notices.push(msg),setWorkspaceDragView:value=>c.view=value,
  changeWorkspaceParent:(id,parent)=>{changes.push([id,parent]);return Promise.resolve(true)},
  setWorkspaceParentPending:value=>{c.pending=typeof value==='function'?value(c.pending):value;pendings.push(c.pending)},
  hubFetch:()=>Promise.resolve(null),setWorkspaceRegistryState:()=>{},
  brainRef:{current:{contains:()=>true,getBoundingClientRect:()=>({left:10,top:20})}},
  window:{addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name)}},
  document:{elementFromPoint:()=>c.target,elementsFromPoint:()=>[c.target]},target:null}
vm.createContext(c)
for(const name of ['workspacePointerDown','workspaceDropTarget','workspacePointerMove','workspacePointerUp','askWorkspaceParent'])vm.runInContext(method(name),c)
function target(id,overlay=false){const t={getAttribute:name=>name==='data-workspace-drop'?id:null};t.closest=selector=>selector.startsWith('[data-workspace')?t:overlay?t:null;return t}
function event(x=20,y=30,id=1){return {button:0,pointerId:id,clientX:x,clientY:y,preventDefault(){},stopPropagation(){},currentTarget:{setPointerCapture(){throw Error('unsupported SVG capture')},hasPointerCapture:()=>false}}}

c.workspacePointerDown(event(),'a')
assert.equal(listeners.size,4,'window listeners survive unsupported SVG capture')
c.target=target('b');listeners.get('pointermove')(event(100,120))
assert.equal(c.view.target,'b');assert.equal(c.view.x,90)
listeners.get('pointerup')(event(100,120))
/* 松手只登记待确认，**不能**已经改层级。 */
assert.deepEqual(changes,[],'松手不直接改层级')
assert.ok(c.pending,'松手要弹确认框')
assert.equal(c.pending.id,'a');assert.equal(c.pending.parentId,'b')
assert.equal(c.pending.title,'A');assert.equal(c.pending.parentTitle,'B')
assert.equal(c.pending.busy,false);assert.equal(c.pending.error,'')
assert.equal(listeners.size,0);assert.equal(c.workspaceSkipClick.current,true)

/* 确认之后才真正提交。 */
/* 确认框的确认动作读的是组件状态 workspaceParentPending，用 getter 接到测试的 pending 上。 */
Object.defineProperty(c,'workspaceParentPending',{get:()=>c.pending,configurable:true})
vm.runInContext(method('confirmWorkspaceParent'),c)
/* 确认之后才真正提交（changeWorkspaceParent 返回 Promise，关框在 then 里）。 */
await c.confirmWorkspaceParent()
assert.deepEqual(changes,[['a','b']],'确认后才提交')
assert.equal(c.pending,null,'成功后关框')

c.workspacePointerDown(event(),'a');c.target=target('child');listeners.get('pointermove')(event(90,100));listeners.get('pointerup')(event(90,100))
assert.equal(changes.length,1,'descendant drop cannot create a cycle')
c.workspacePointerDown(event(),'a');c.target=target('a');listeners.get('pointerup')(event(90,100))
assert.equal(changes.length,1,'self drop ignored even when pointermove is coalesced')
c.workspacePointerDown(event(),'a');c.target=target('');listeners.get('pointerup')(event(90,100))
assert.equal(c.pending.parentId,'','dropping on the nucleus detaches to top level')
assert.deepEqual(changes,([['a','b']]),'仍然没有自动提交')
c.workspacePointerDown(event(),'a');c.target=target('b');listeners.get('pointermove')(event(90,100));c.target=target('')
listeners.get('pointerup')(event(100,120));assert.equal(c.pending.parentId,'','final drop position wins over stale hover')
const before=changes.length
c.workspacePointerDown(event(),'a');c.target=target('b',true);listeners.get('pointerup')(event(90,100));assert.equal(changes.length,before,'overlays never accept a drop through their content')
c.workspacePointerDown(event(),'a');c.target=target('b');listeners.get('pointermove')(event(90,100));listeners.get('pointercancel')(event(90,100));assert.equal(changes.length,before,'cancel never asks')
c.workspacePointerDown(event(),'a');listeners.get('pointerup')(event());assert.equal(changes.length,before);assert.equal(c.workspaceSkipClick.current,false,'ordinary clicks still open details')
c.workspacePointerDown(event(),'a');listeners.get('pointermove')(event(90,100));listeners.get('blur')();assert.equal(listeners.size,0);assert.equal(c.workspaceDragRef.current,null)
c.workspacePointerDown(event(),'missing');assert.equal(listeners.size,0);assert.ok(notices.at(-1).includes('登记'),'unmanaged workspaces no longer fail silently')
/* —— 确认框本身：文案要说清谁挂到谁，且不确认就什么都不改 —— */
const confirmAt = source.indexOf('function renderWorkspaceParentConfirm()')
assert.ok(confirmAt > 0, '确认框渲染函数应存在')
const confirmBlock = source.slice(confirmAt, source.indexOf("useEffect(function () {\n        function onDown(event)", confirmAt))
assert.match(confirmBlock, /role: 'dialog'/, '确认框是真正的模态框，用 dialog 语义')
assert.match(confirmBlock, /'aria-modal': true/, '模态标记')
assert.match(confirmBlock, /确认调整/, '主按钮文案')
assert.match(confirmBlock, /取消/, '要有取消')
assert.match(confirmBlock, /toLabel/, '要说清挂到谁下面')
/* 文案必须讲清楚「会/不会动本地文件夹」——这正是用户在确认框里最需要知道的。 */
assert.match(confirmBlock, /文件夹会真的搬进目标目录|文件夹位置不变/, '要说明文件夹是否移动')
assert.match(confirmBlock, /pending\.parentId \? '移动这个工作区？' : '设为顶层工作区？'/, '设为顶层时标题要不同')
assert.match(confirmBlock, /onSubmit: function \(event\) \{ event\.preventDefault\(\); event\.stopPropagation\(\); confirmWorkspaceParent\(\) \}/,
  '回车确认')
assert.match(confirmBlock, /event\.key === 'Escape'/, 'Esc 取消')
/* 渲染进画布根节点。 */
assert.match(source, /renderWorkspaceParentConfirm\(\),/, '确认框要挂进 renderBrain 的子节点列表')

console.log('PASS: 工作区拖动松手只弹确认框（确认后才提交），并用真实处理器验证命中测试、成环拦截、浮层拒绝、取消/失焦清理与普通点击')
