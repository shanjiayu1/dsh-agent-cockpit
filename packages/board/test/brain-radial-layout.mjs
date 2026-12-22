import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name){const a=source.indexOf('    function '+name+'('),b=source.indexOf('\n    }\n',a);assert.ok(a>=0&&b>a,name);return source.slice(a,b+7)}
const c={Math,Object,Array,Set,Number,String,JSON,isFinite};vm.createContext(c)
for(const name of ['normalizeBrainRotation','radialBrainScene','stableFusionScene','fusionWorkspaceOrbits','radialDialogueGeometry','radialDialogueTwig','fusionPort'])vm.runInContext(method(name),c)
const layout={cx:500,cy:350,items:[],parentOf:{},sessions:[]}
for(let i=0;i<6;i++){
  const id='root'+i;layout.items.push({id,title:id})
  for(let j=0;j<(i===0?5:2);j++){
    const kid=id+'-child'+j;layout.items.push({id:kid,title:kid});layout.parentOf[kid]=id
    for(let k=0;k<3;k++)layout.sessions.push({id:kid+'-s'+k,wsId:kid,title:'task',running:k===0})
  }
  for(let k=0;k<(i===0?18:1);k++)layout.sessions.push({id:id+'-s'+k,wsId:id,title:'root task',running:false})
}
const cache={},scene=c.stableFusionScene(layout,0,cache,true)
assert.equal(Object.keys(scene.pos).length,layout.items.length)
assert.equal(scene.sessions.length,layout.sessions.length)
assert.equal(new Set(Object.values(scene.pos).map(p=>p.w.toFixed(6))).size,2,'parent and child workspaces use two consistent sphere sizes')
assert.ok(Math.abs(scene.neuralScale / scene.fusionScale - 1.5)<1e-9,'hub uses the same global scale as workspaces instead of growing into empty space')
assert.ok(108*scene.neuralScale<scene.pos.root0.w,'hub does not dwarf parent workspace spheres')
for(const [id,parent] of Object.entries(scene.parentOf))if(parent){
  const p=scene.pos[id],owner=scene.pos[parent]
  assert.ok(p.w<=owner.w&&p.w<scene.pos.root0.w,'children are smaller than root workspaces')
  assert.ok(p.angle>owner.sectorStart&&p.angle<owner.sectorEnd,'children remain in their own parent angular sector')
}
const roots=Array.from({length:6},(_,i)=>scene.pos['root'+i])
const distance=p=>Math.hypot(p.x-layout.cx,p.y-layout.cy)
for(const p of roots)assert.ok(Math.abs(distance(p)-distance(roots[0]))<1e-6,'roots retain their shared main orbit')
assert.ok(roots.every(p=>distance(p)-p.clusterRadius>=54*scene.neuralScale),'the central star has clearance from every inner planet/moon system')
for(const ring of scene.fusionRings){
  const members=ring.workspaceIds.map(id=>scene.pos[id])
  assert.ok(!ring.ownerId,'workspace orbits are all centered on the hub')
  assert.ok(members.every(p=>p.level===ring.level&&Math.abs(distance(p)-ring.radius)<1e-6),'every workspace of one depth lies exactly on its shared hub-centered orbit')
}
assert.equal(new Set(scene.fusionRings.map(r=>r.level)).size,scene.fusionRings.length,'one shared orbit per depth')
for(const p of Object.values(scene.pos)){
  assert.ok(p.localOrbitRadius>p.w/2,'every workspace has its own outside orbit, including empty workspaces')
  assert.ok(Math.abs(p.x-layout.cx)+p.clusterRadius<=460+1e-6&&Math.abs(p.y-layout.cy)+p.clusterRadius<=305+1e-6,'complete local groups fit the initial view')
}
const points=Object.values(scene.pos)
for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)assert.ok(Math.hypot(points[i].x-points[j].x,points[i].y-points[j].y)>=points[i].clusterRadius+points[j].clusterRadius-1e-6,'workspace orbit groups never overlap')
const byOwner={}
for(const s of scene.sessions){
  const owner=scene.pos[s.wsId]
  assert.ok(Math.abs(s.orbitCx-owner.x)<1e-6&&Math.abs(s.orbitCy-owner.y)<1e-6,'orbit center is the owning workspace, not the hub')
  assert.ok(Math.abs(Math.hypot(s.x-owner.x,s.y-owner.y)-owner.localOrbitRadius)<1e-6,'dialogue centers lie on the local workspace orbit')
  assert.equal(s.dialogueTrack,s.wsId)
  assert.equal(s.level,owner.level+1)
  const arc=c.radialDialogueGeometry(s,layout.cx,layout.cy),twig=c.radialDialogueTwig(owner,s,scene.neuralScale)
  assert.ok(arc.path.endsWith(' Z')&&!/NaN|Infinity/.test(arc.path+arc.textPath+twig.path))
  assert.ok(Math.hypot(twig.end.x-arc.innerPort.x,twig.end.y-arc.innerPort.y)<1e-6,'short connector meets local curved border')
  assert.ok(!twig.path.includes(' A'),'local spokes do not detour around the hub')
  ;(byOwner[s.wsId]||=([])).push(s)
}
for(const group of Object.values(byOwner)){
  for(let i=2;i<group.length;i++)assert.ok(Math.abs((group[i].angle-group[i-1].angle)-(group[1].angle-group[0].angle))<1e-6,'local dialogues have compact, equal angular intervals')
  if(group.length>1){
    const delta=group[1].angle-group[0].angle
    const s=group[0],span=(s.w-s.h)/(2*s.orbitRadius)+Math.asin(s.h/(2*s.orbitRadius))
    assert.ok(delta>=2*span-1e-6,'adjacent curved capsules do not overlap')
  }
}
const signature=s=>JSON.stringify([s.pos,s.sessions.map(p=>[p.id,p.x,p.y,p.w,p.h,p.orbitCx,p.orbitCy])])
const baseline=signature(scene)
for(let i=0;i<20;i++){
  const live={...layout,items:layout.items.slice().reverse(),sessions:layout.sessions.slice().reverse().map(s=>({...s,running:!s.running,title:'updated'}))}
  assert.equal(signature(c.stableFusionScene(live,0,cache,true)),baseline,'live activity and catalog ordering do not move orbit groups')
}
assert.notEqual(signature(c.stableFusionScene(layout,45,cache,true)),baseline)
assert.equal(signature(c.stableFusionScene(layout,360,cache,true)),baseline)
assert.equal(signature(c.stableFusionScene(layout,0,cache,false)),baseline,'皮肤固定只有一套：radial 标志不再切换算法')
const cyclic=c.radialBrainScene({cx:500,cy:350,items:[{id:'a'},{id:'b'},{id:'orphan'}],parentOf:{a:'b',b:'a',orphan:'missing'},sessions:[]},0)
assert.equal(Object.keys(cyclic.pos).length,3)
assert.ok(!cyclic.parentOf.a||!cyclic.parentOf.b)
assert.equal(Object.keys(c.radialBrainScene({cx:500,cy:350,items:[],parentOf:{},sessions:[]},0).pos).length,0)
const simple=c.radialBrainScene({cx:500,cy:350,items:[{id:'a'}],parentOf:{},sessions:[{id:'s',wsId:'a'}]},0)
assert.ok(simple.pos.a.localOrbitRadius/simple.fusionScale>=simple.pos.a.w/2/simple.fusionScale+56-1e-6,'dialogue cards sit outside the sphere wall, not inside it')
// 轨道半径必须容下「卡片环 + 球半径」：卡片贴到球外壁后，卡片环本身
// 就是球半径 + 卡片半宽 + 缝，轨道半径的下限随之变大；这里只要求它
// 不超过该几何下限的 1.3 倍，防止稀疏布局额外预留空心。
const ringFloor=simple.pos.a.localOrbitRadius/simple.fusionScale+simple.pos.a.w/2/simple.fusionScale
assert.ok(simple.pos.a.orbitRadius/simple.fusionScale<=ringFloor*1.3,'sparse root layouts do not reserve a large empty hub gap')
const numerous=c.radialBrainScene({cx:500,cy:350,items:Array.from({length:24},(_,i)=>({id:'w'+i})),parentOf:{},sessions:Array.from({length:24},(_,i)=>({id:'s'+i,wsId:'w'+i}))},0)
// Adding empty parent workspaces must not magnify a crowded branch's fixed-sector constraint.
const incremental={cx:500,cy:350,items:[{id:'main'}],parentOf:{},sessions:[]}
for(let i=0;i<18;i++){incremental.items.push({id:'child'+i});incremental.parentOf['child'+i]='main'}
let last=c.radialBrainScene(incremental,0)
for(let i=0;i<12;i++){
  incremental.items.push({id:'extra-root'+i})
  const next=c.radialBrainScene(incremental,0)
  const previousOuter=Math.max(...last.fusionRings.map(r=>r.radius))/last.fusionScale
  const nextOuter=Math.max(...next.fusionRings.map(r=>r.radius))/next.fusionScale
  assert.ok(nextOuter<=previousOuter*1.35+1,'one new root does not trigger a large radius jump')
  const points=Object.values(next.pos)
  for(let a=0;a<points.length;a++)for(let b=0;b<a;b++)assert.ok(Math.hypot(points[a].x-points[b].x,points[a].y-points[b].y)>=points[a].clusterRadius+points[b].clusterRadius-1e-6,'incremental packing keeps complete orbit groups apart')
  last=next
}
assert.ok(Math.max(...last.fusionRings.map(r=>r.radius))/last.fusionScale<2200,'a crowded branch uses available circumference rather than forcing an oversized empty ring')
let seed=9157
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
for(let sample=0;sample<20;sample++){
  const varied={cx:500,cy:350,items:[],parentOf:{},sessions:[]}
  for(let i=0;i<24;i++){
    const id='v'+i;varied.items.push({id})
    if(i&&random()<.72)varied.parentOf[id]='v'+Math.floor(random()*i)
    for(let j=0,n=Math.floor(random()*8);j<n;j++)varied.sessions.push({id:id+'s'+j,wsId:id})
  }
  const packed=c.radialBrainScene(varied,0),points=Object.values(packed.pos)
  for(let a=0;a<points.length;a++)for(let b=0;b<a;b++)assert.ok(Math.hypot(points[a].x-points[b].x,points[a].y-points[b].y)>=points[a].clusterRadius+points[b].clusterRadius-1e-6,'uneven multilevel catalogs remain collision-free')
}
const chain=c.radialBrainScene({cx:500,cy:350,items:['a','b','c','d'].map(id=>({id})),parentOf:{b:'a',c:'b',d:'c'},sessions:[]},0)
for(const id of ['b','c','d']){
  const parent=chain.pos[chain.parentOf[id]],child=chain.pos[id]
  assert.ok(Math.hypot(child.x-parent.x,child.y-parent.y)<parent.clusterRadius+child.clusterRadius+18*chain.fusionScale,'deep branches reserve actual local orbit clearance rather than the entire descendant disk')
  const ring=chain.fusionRings.find(r=>r.level===child.level)
  assert.ok(ring&&Math.abs(Math.hypot(child.x-chain.cx,child.y-chain.cy)-ring.radius)<1e-6,'deep child workspace remains on its shared hub orbit')
}
for(const sat of numerous.sessions){
  const owner=numerous.pos[sat.wsId],twig=c.radialDialogueTwig(owner,sat,numerous.neuralScale)
  assert.ok(Math.hypot(twig.tip.x-owner.x,twig.tip.y-owner.y)>owner.w/2,'synapse stays outside its own workspace even when the overview is scaled down')
}
Object.assign(c,{BRAIN_VIEWBOX:{w:1000,h:700},BRAIN_VIEW_KEEP:0.25,BRAIN_VIEW_SLACK:0.3,BRAIN_ZOOM_MIN:0.45,BRAIN_ZOOM_MAX:8,brainViewportMemory:{x:-300,y:140,k:.4},brainRadialViewportReady:false,readBrainSkin:()=> 'radial3d',useState:fn=>[fn(),()=>{}]})
const hookStart=source.indexOf('      function clampBrainView(view) {'),hookEnd=source.indexOf('      var brainView =',hookStart)
assert.ok(hookStart>0&&hookEnd>hookStart,'viewport clamp and hook block are reachable')
vm.runInContext(source.slice(hookStart,hookEnd),c)
assert.deepEqual(JSON.parse(JSON.stringify(c._bv[0])),{x:0,y:0,k:1})
c.brainViewportMemory={x:12,y:9,k:1.2};vm.runInContext(source.slice(hookStart,hookEnd),c)
assert.equal(c._bv[0].x,12,'a small pan inside the slack is kept as-is')
assert.equal(c._bv[0].k,1.2)
console.log('PASS: parent/child sphere sizes and proximity, local dialogue orbits, nonoverlapping groups, stable activity, rotation, viewport and malformed hierarchy safety')
