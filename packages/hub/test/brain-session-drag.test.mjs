import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
const source=fs.readFileSync(new URL('../../dsh-my-taskboard/client.js',import.meta.url),'utf8')

function fixture() {
  const listeners=new Map(),moves=[],notices=[]
  let hit=null,stack=[]
  const c={sessionDragRef:{current:null},sessionSkipClick:{current:false},sessionMoveBusy:false,brainRef:{current:null},
    setSessionDragView(){},setNotice:v=>notices.push(v),
    document:{elementFromPoint:()=>hit,elementsFromPoint:()=>stack},
    window:{addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)}}
  vm.createContext(c)
  /* 切片引用组件作用域的 hook/状态符号，给未定义标识符兜底成 no-op。
   * 注意：必须在上下文内部赋值——createContext 之后再往宿主对象加属性，
   * 上下文里的全局看不到。 */
  var slice=source.slice(source.indexOf('function sessionPointerDown('),source.indexOf('function moveSession('))
  for (var attempt=0; attempt<40; attempt++) {
    try { vm.runInContext(slice,c); break }
    catch (error) {
      var missing=(error.message.match(/^([A-Za-z_$][\w$]*) is not defined/) || [])[1]
      if (!missing) throw error
      // 必须在上下文内部用 var 声明，才能成为该上下文的全局变量
      vm.runInContext('var '+missing+'=null;',c)
    }
  }
  /* 切片里的函数体引用了组件作用域的状态（brainLinkFrom 等），它们是自由变量，
   * 只在函数被调用时才解析——加载时不会报错，调用时才炸。这里一次性补齐。 */
  ;['brainLinkFrom','brainLinkTarget','brainLinkPreview'].forEach(function(name){
    try { vm.runInContext('var '+name+'=null;',c) } catch(e) {}
  })
  c.moveSession=(...args)=>moves.push(args)
  const event={button:0,pointerId:1,clientX:0,clientY:0,stopPropagation(){},preventDefault(){},currentTarget:{setPointerCapture(){},hasPointerCapture(){return false}}}
  return {c,event,listeners,moves,notices,target(id){const g={getAttribute:()=>id};hit={closest:s=>s==='[data-workspace-drop]'?g:null};stack=[hit]},overlay(){const target=stack[0];hit={closest:()=>null};stack=[hit,target]}}
}
test('brain session drag resolves target at release even without a final move event',()=>{
  const f=fixture();f.c.sessionPointerDown(f.event,{id:'s',wsId:'a'})
  f.target('b');f.c.sessionPointerUp({...f.event,clientX:90},false)
  assert.deepEqual(f.moves,[['s','a','b']]);assert.equal(f.listeners.size,0)
  assert.equal(f.c.sessionSkipClick.current,true)
})
test('window capture listeners survive replaced SVG card and unsupported pointer capture',()=>{
  const f=fixture();f.event.currentTarget.setPointerCapture=()=>{throw new Error('not supported')}
  f.c.sessionPointerDown(f.event,{id:'s',wsId:'a'})
  f.target('b');f.overlay()
  f.listeners.get('pointermove')({...f.event,clientX:90})
  f.listeners.get('pointerup')({...f.event,clientX:90})
  assert.deepEqual(f.moves,[['s','a','b']]);assert.equal(f.listeners.size,0)
})
test('click, cancellation, background pointer, blur and running sessions cannot migrate',()=>{
  const f=fixture();f.target('b')
  f.c.sessionPointerDown(f.event,{id:'s',wsId:'a'});f.c.sessionPointerUp(f.event,false)
  f.c.sessionPointerDown(f.event,{id:'s',wsId:'a'});f.c.sessionPointerUp({...f.event,clientX:90},true)
  f.c.sessionPointerDown(f.event,{id:'s',wsId:'a'});f.listeners.get('pointerup')({...f.event,pointerId:2,clientX:90})
  assert.equal(f.moves.length,0);assert.ok(f.c.sessionDragRef.current)
  f.listeners.get('blur')();assert.equal(f.listeners.size,0);assert.equal(f.c.sessionDragRef.current,null)
  f.c.sessionPointerDown(f.event,{id:'s',wsId:'a',running:true});assert.equal(f.listeners.size,0)
})
test('brain panels are not transparent drop targets; missed drops show feedback',()=>{
  const f=fixture();f.target('b')
  const g={getAttribute:()=> 'b'}
  f.c.document.elementFromPoint=()=>({closest:selector=>selector.includes('.dtb-brain-side')?{}:g})
  f.c.sessionPointerDown(f.event,{id:'s',wsId:'a'});f.c.sessionPointerUp({...f.event,clientX:90},false)
  assert.equal(f.moves.length,0);assert.match(f.notices.at(-1),/未命中/)
})
