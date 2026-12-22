import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name,indent='    '){const a=source.indexOf(indent+'function '+name+'('),b=source.indexOf('\n'+indent+'}\n',a);assert.ok(a>=0&&b>a);return source.slice(a,b+indent.length+3)}
const c={Math,Object,Array,Set,Number,String,JSON,isFinite}
vm.createContext(c)
for(const name of ['normalizeBrainRotation','radialBrainScene','fusionWorkspaceOrbits','stableFusionScene'])vm.runInContext(method(name),c)
const layout={cx:500,cy:350,items:[{id:'b',title:'B'},{id:'a',title:'A'},{id:'child',title:'Child'}],parentOf:{child:'a'},sessions:[{id:'s2',wsId:'a',title:'second',running:false},{id:'s1',wsId:'a',title:'first',running:true}]}
const cache={};let calls=0
const original=c.radialBrainScene;c.radialBrainScene=(...args)=>{calls++;return original(...args)}
const first=c.stableFusionScene(layout,0,cache,true)
const signature=scene=>JSON.stringify([scene.pos,scene.sessions.map(s=>[s.id,s.x,s.y,s.w,s.h])])
const baseline=signature(first)
for(let i=0;i<100;i++){
  const updated={...layout,items:layout.items.slice().reverse(),sessions:layout.sessions.slice().reverse().map(s=>({...s,title:'updated '+i,running:!s.running,updatedAt:Date.now()+i}))}
  const next=c.stableFusionScene(updated,0,cache,true)
  assert.equal(signature(next),baseline,'activity, timestamp, title and catalog order never move nodes')
  assert.equal(next.pos,first.pos,'geometry reused')
  assert.ok(next.sessions.every(s=>s.title==='updated '+i),'live titles still update')
}
assert.equal(calls,1)
const rotated=c.stableFusionScene(layout,90,cache,true)
assert.notEqual(signature(rotated),baseline,'rotation adjusts node placement')
assert.equal(calls,2)
const reset=c.stableFusionScene(layout,360,cache,true)
assert.equal(signature(reset),baseline,'full rotation and reset restore default layout exactly')
assert.equal(c.normalizeBrainRotation(-15),345);assert.equal(c.normalizeBrainRotation('bad'),0)
const moved=c.stableFusionScene({...layout,parentOf:{child:'b'}},0,cache,true)
assert.notEqual(signature(moved),baseline,'actual ownership change recomputes layout')
const extended=c.stableFusionScene({...layout,sessions:[...layout.sessions,{id:'s3',wsId:'b',title:'new'}]},0,cache,true)
assert.ok(extended.sessions.some(s=>s.id==='s3'),'new sessions appear immediately')
const writes=[]
Object.assign(c,{brainRotation:0,setBrainRotation:fn=>c.brainRotation=fn(c.brainRotation),localStorage:{setItem:(...args)=>writes.push(args)},BRAIN_ROTATION_KEY:'rotation'})
vm.runInContext(method('rotateBrainLayout','      '),c)
c.rotateBrainLayout(15);c.rotateBrainLayout(15);assert.equal(c.brainRotation,30);assert.equal(writes.at(-1)[1],'30')
c.rotateBrainLayout(-30);assert.equal(c.brainRotation,0)
console.log('PASS: 100 live catalog updates reuse identical geometry, metadata remains live, topology changes recalculate, rotation/reset are deterministic and persisted')
