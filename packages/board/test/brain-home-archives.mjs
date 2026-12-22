import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name,indent='      '){
  const start=source.indexOf(indent+'function '+name+'(')
  const end=source.indexOf('\n'+indent+'}\n',start)
  assert.ok(start>=0&&end>start,name)
  return source.slice(start,end+indent.length+3)
}
const h=(tag,props,...children)=>({tag,props:props||{},children:children.flat(Infinity).filter(x=>x!=null&&x!==false)})
function all(tree){return tree&&typeof tree==='object'?[tree,...tree.children.flatMap(all)]:[]}
function button(tree,label){return all(tree).find(n=>n.tag==='button'&&n.children.includes(label))}
const notices=[],writes=[],requests=[]
let rejectStorage=false,held
const c={Promise,Date,h,JSON,Object,Array,window:{},BRAIN_ARCHIVES_KEY:'archive',brainArchives:{},archivingRef:{current:{}},
  brainPickSession:'s1',brainArchiveBusy:'',brainArchivesOpen:true,archivedIds:['s2'],sessionList:{byId:{s2:{title:'Archived example'}}},
  workspacesSvc:{archiveSession:id=>{requests.push(['archive',id]);return held||{ok:true}},unarchiveSession:id=>{requests.push(['restore',id]);return {ok:true}}},
  localStorage:{getItem:()=>'{broken',setItem:(key,value)=>{if(rejectStorage)throw Error('blocked');writes.push([key,value])}},
  workspacePathOf:id=>id==='w'?{path:'D:\\example'}:null,wsLabel:()=> 'Example',
  setBrainArchives:next=>c.brainArchives=next,setBrainArchiveBusy:value=>c.brainArchiveBusy=value,
  setBrainPick:value=>c.pick=value,setBrainPickSession:value=>c.brainPickSession=value,setBrainReplyOpen:value=>c.replyOpen=value,
  setBrainArchivesOpen:value=>c.brainArchivesOpen=value,setNotice:text=>notices.push(text),stopEvent(){},
}
vm.createContext(c)
for(const name of ['readBrainArchives','brainArchiveMask','reconcileBrainWorkspaceArchives','brainVisibleParents'])vm.runInContext(method(name,'    '),c)
for(const name of ['saveBrainWorkspaceArchive','archiveBrainWorkspace','restoreBrainWorkspace','archiveBrainSession','renderBrainArchives'])vm.runInContext(method(name),c)
assert.equal(Object.keys(c.readBrainArchives()).length,0,'corrupt storage remains recoverable')
c.archiveBrainWorkspace('w','Example')
assert.equal(c.brainArchives.w.path,'D:\\example')
assert.equal(requests.length,0,'writing the workspace archive itself never mutates native sessions or deletes a folder')
const items=[{id:'w',path:'D:\\example'},{id:'child'},{id:'grandchild'},{id:'other'},{id:'cycle1'},{id:'cycle2'}]
const parents={child:'w',grandchild:'child',cycle1:'cycle2',cycle2:'cycle1'}
let mask=c.brainArchiveMask(items,parents,c.brainArchives)
assert.equal(mask.w,true);assert.equal(mask.grandchild,true);assert.equal(mask.other,undefined)
assert.equal(c.brainArchiveMask([{id:'new-id',path:'d:/EXAMPLE/'}],{},c.brainArchives)['new-id'],true,'path identity survives runtime id changes')
const archiveSnapshot={canonical:{path:'D:/clinical/analysis',at:2000},other:{path:'D:/other',at:2000}}
assert.equal(c.reconcileBrainWorkspaceArchives(archiveSnapshot,[{workspaceId:'native',path:'d:/CLINICAL/analysis/',createdAt:1000}]),archiveSnapshot,'ordinary refresh never restores an intentionally archived workspace')
const revived=c.reconcileBrainWorkspaceArchives(archiveSnapshot,[{workspaceId:'canonical',nativeIds:['native-new'],path:'D:/clinical/analysis',nativeCreatedAt:3000}])
assert.equal(revived.canonical,undefined,'new native creation revives the canonical workspace even when identity was reused')
assert.ok(revived.other,'unrelated archives stay hidden')
assert.ok(archiveSnapshot.canonical,'archive reconciliation does not mutate the input snapshot')
assert.equal(c.reconcileBrainWorkspaceArchives({canonical:{path:'D:/clinical/analysis',at:4000}},[{workspaceId:'canonical',nativeCreatedAt:3000}]).canonical.at,4000,'archiving again after re-creation remains effective')
c.brainArchives.child={title:'Child'}
c.restoreBrainWorkspace('w')
mask=c.brainArchiveMask(items,parents,c.brainArchives)
assert.equal(mask.w,undefined);assert.equal(mask.child,true);assert.equal(mask.grandchild,true,'independently archived descendants remain archived')
rejectStorage=true
c.archiveBrainWorkspace('w','Example')
assert.equal(c.brainArchives.w,undefined,'storage failure cannot report a successful persistent archive')
rejectStorage=false
assert.equal(await c.archiveBrainSession('s1',false),true)
assert.equal(c.brainPickSession,'');assert.equal(c.replyOpen,false)
assert.equal(await c.archiveBrainSession('s2',true),true)
assert.deepEqual(requests,[['archive','s1'],['restore','s2']])
let release
held=new Promise(resolve=>release=resolve)
const pending=c.archiveBrainSession('s3',false)
assert.equal(await c.archiveBrainSession('s3',false),false,'duplicate clicks cannot send duplicate archive requests')
await Promise.resolve();release({ok:false,error:{message:'simulated failure'}})
assert.equal(await pending,false);assert.equal(c.archivingRef.current.s3,undefined)
held=null
assert.ok(notices.some(n=>n.includes('simulated failure')))
c.workspacesSvc={archiveSession(){throw Error('sync failure')}}
assert.equal(await c.archiveBrainSession('s4',false),false)
assert.equal(await c.archiveBrainSession('s2',true),false,'missing restore API reports failure')
assert.ok(button(c.renderBrainArchives(),'恢复'),'recovery is available in the UI')

// Exercise the actual layout and context-menu wiring, not just the archive helper.
Object.assign(c,{workspaces:[{workspaceId:'w',title:'Root',path:'D:/example',managed:true},{workspaceId:'child',title:'Child',managed:true,parentWorkspaceId:'w'},{workspaceId:'other',title:'Other',managed:true}],
  wsTitle:{},brainAliases:{},brainAliasKey:x=>x,localParents:{},brainTooBroad:()=>false,brainInside:()=>false,brainKey:x=>x,
  brainArchives:{w:{title:'Root',path:'D:/example'}},brainHiddenSessions:{},brainMenu:{workspaceId:'other',title:'Other',x:20,y:20},
  brainSessionMenu:{sessionId:'s5',title:'Session',x:20,y:20},brainLinksFrom:()=>[],brainLinkPeersOf:()=>[],setBrainMenu(){},setBrainSessionMenu(){},
  openSkillEditor:(scope,target)=>requests.push(['skills',scope,target.workspaceId])})
for(const name of ['brainLayout','renderBrainWorkspaceMenu','renderBrainSessionMenu'])vm.runInContext(method(name),c)
assert.deepEqual(Array.from(c.brainLayout(false).items,n=>n.id),['other'],'actual layout excludes the full archived subtree')
button(c.renderBrainWorkspaceMenu(),'选择技能').props.onClick()
assert.deepEqual(requests.at(-1),['skills','workspace','other'])
assert.ok(button(c.renderBrainWorkspaceMenu(),'归档工作区'))
c.workspacesSvc={archiveSession:id=>{requests.push(['archive',id]);return {ok:true}}}
button(c.renderBrainSessionMenu(),'归档对话').props.onClick()
await Promise.resolve();await Promise.resolve();await Promise.resolve()
assert.deepEqual(requests.at(-1),['archive','s5'])

// Render the production home shell with only the native data dependencies mocked.
const noop=()=>{}
Object.assign(c,{pendingFor:()=>[],ingressText:'Example',ingressBusy:false,ingressResult:null,creatingWs:false,notice:'',noticeAction:null,
  brainLayoutDataReady:true,wsState:{phase:'ready'},brainLayoutCanRender:()=>true,
  /* 皮肤系统给外壳根节点拼主题类，桩里给个默认值。 */
  brainTheme:'midnight',
  boardNavigating:false,renderBrain:()=>h('div',{id:'brain'},c.renderBrainComposer()),renderFileDock:()=>null,renderBrainArchives:()=>null,renderWsSources:()=>null,
  brainSourcesPanel:false,setBrainSourcesPanel:noop,
  renderPendingFiles:()=>null,ingressModelSelect:()=>h('select',{'aria-label':'model'}),ingressEffortSelect:()=>h('select',{'aria-label':'effort'}),createWorkspaceFromDisk:noop,toggleNativeSidebar:noop,
  setIngressText:noop,clipboardPayload:()=>({files:[]}),addPendingFiles:noop,submitIngress:()=>requests.push(['submit']),
  insertLineBreak:()=>requests.push(['newline']),setIngressResult:noop,releaseOccupiedTask:noop})
vm.runInContext(method('renderBrainComposer'),c)
/* 外壳根节点带主题类（dtb-theme-*），锚点只认前缀，但要保留 `return h('div', {`。 */
let start=source.lastIndexOf("return h('div', {",source.indexOf("className: 'dtb-panel dtb-brain-page"))
let end=source.indexOf("        memMove && h('div'",start)
assert.ok(start>0&&end>start,'page shell anchor')
vm.runInContext('function home(){\n'+source.slice(start,end)+'null)\n}',c)
let tree=c.home()
assert.equal(all(tree).filter(n=>n.props.className==='dtb-head').length,0,'old header removed')
assert.equal(all(tree).filter(n=>n.props.className==='dtb-body').length,0,'retired board not mounted')
assert.ok(all(tree).some(n=>n.props.id==='brain'))
assert.ok(all(tree).some(n=>n.props['aria-label']==='中枢输入'))
button(tree,'归档').props.onClick();assert.equal(c.brainArchivesOpen,true)
const input=all(tree).find(n=>n.tag==='textarea')
input.props.onKeyDown({key:'Enter',preventDefault:noop})
input.props.onKeyDown({key:'Enter',ctrlKey:true})
assert.deepEqual(requests.slice(-2),[['submit'],['newline']],'composer keyboard behavior preserved')
c.boardNavigating=true
assert.ok(!all(c.home()).some(n=>n.props.id==='brain'),'navigation still unmounts the graph first')
vm.runInNewContext(source.slice(source.indexOf('      var _view = useState('),source.indexOf('      var view = _view[0]')),{...c,useState:fn=>[fn()],VIEW_KEY:'view'})
assert.ok(writes.some(([key,value])=>key==='view'&&value==='brain'),'old board preference migrates to brain')
console.log('PASS: brain-only home shell, composer actions, native archive/restore and errors, duplicate guard, persistent reversible workspace subtrees and path identity')
