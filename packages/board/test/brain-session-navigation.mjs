import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name,indent='    '){const a=source.indexOf(indent+'function '+name+'('),b=source.indexOf('\n'+indent+'}\n',a);assert.ok(a>=0&&b>a);return source.slice(a,b+indent.length+3)}
function fixture(){
  const calls=[],frames=[],notices=[],events=[]
  const c={Promise,managedNodes:[],sessionNavigation:{current:null},sessionListRef:{current:{byId:{a:{id:'a'},b:{id:'b'}}}},sessionList:{},boardNativeSession:'a',
    brainHistoryLoader:{current:{stop:()=>events.push('stop-history')}},sessionDragRef:{current:{cleanup:()=>events.push('release-pointer')}},
    brainBrowseMemory:{suspend:false},
    uiConversationSvc:{binding:()=>assert.fail('a cold session must not be rejected by borrowing an unretained conversation binding')},
    notifyBoardSurface:()=>events.push('surface'),closeFileDock:()=>events.push('close-files'),
    setBrainPickSession:()=>events.push('clear-selection'),setBrainHoverSession(){},setSessionDragView(){},
    setBrainReply:()=>events.push('clear-reply'),setBrainSessionMenu(){},setBrainNodeForkMenu(){},setBrainMenu(){},
    setBoardNavigating:value=>{c.navigating=value;events.push(value?'hide-svg':'restore-svg')},
    setNotice:value=>notices.push(value),afterBoardPaint:()=>new Promise(resolve=>frames.push(resolve)),navigating:false,
    workspaceNav:{openSession:id=>{events.push('native-open');calls.push(id);if(c.failure)throw c.failure;if(c.reject)return Promise.reject(c.reject)}},
  }
  vm.createContext(c)
  vm.runInContext(method('createBoardSessionNavigation')+'\n'+method('openSession','      '),c)
  return {c,calls,frames,notices,events}
}
let f=fixture(),pending=f.c.openSession('a'),duplicate=f.c.openSession('a')
assert.equal(pending,duplicate,'repeated double clicks share one navigation')
assert.equal(f.calls.length,0,'native page waits for graph teardown frame')
assert.equal(f.c.boardNativeSession,'','normal navigation clears native-sidebar board overlay')
assert.ok(f.events.indexOf('stop-history')<f.events.indexOf('hide-svg'))
assert.ok(f.events.includes('release-pointer')&&f.c.navigating)
f.frames[0]();assert.equal(await pending,true)
assert.deepEqual(f.calls,['a']);assert.ok(f.events.indexOf('hide-svg')<f.events.indexOf('native-open'))
f=fixture();const files=f.c.openSession('a',{keepBoard:true});assert.equal(await files,true)
assert.equal(f.c.boardNativeSession,'a');assert.ok(!f.c.navigating)
assert.ok(!f.events.includes('stop-history')&&f.frames.length===0,'explicit file-sidebar action preserves board mode')
f=fixture();assert.equal(await f.c.openSession('deleted'),false)
assert.equal(f.calls.length,0);assert.ok(f.notices[0].includes('已不存在'))
assert.ok(!f.events.includes('stop-history'))
f=fixture();f.c.failure=new Error('native navigation failed')
pending=f.c.openSession('a');f.frames[0]();assert.equal(await pending,false)
assert.equal(f.c.boardNativeSession,'a');assert.ok(!f.c.navigating)
assert.ok(f.notices[0].includes('native navigation failed'),'sync failure restores board and reports the error')
f=fixture();f.c.reject=new Error('async navigation failed')
pending=f.c.openSession('a');f.frames[0]();assert.equal(await pending,false)
assert.ok(!f.c.navigating&&f.notices[0].includes('async navigation failed'),'async failure is caught, not leaked to the renderer')
f=fixture();const first=f.c.openSession('a'),last=f.c.openSession('b')
f.frames[0]();assert.equal(await first,false);assert.equal(f.calls.length,0)
f.frames[1]();assert.equal(await last,true);assert.deepEqual(f.calls,['b'],'newer navigation cancels an uncommitted target')
console.log('PASS: actual native-open handler; prepare-before-navigation, repeated-double-click deduplication, cold sessions, sidebar mode, stale ids, sync/async failure rollback and newest target wins')
