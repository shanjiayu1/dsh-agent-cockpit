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
function text(tree){
  if(tree==null||tree===false)return ''
  if(typeof tree==='string'||typeof tree==='number')return String(tree)
  return (tree.children||[]).map(text).join(' | ')
}
function button(tree,label){return all(tree).find(n=>n.tag==='button'&&n.children.includes(label))}

/* 归档工作区时连带归档其下的对话：
 * 范围必须是整棵子树（含子工作区的子工作区），但只碰属于这棵树的对话。 */
const notices=[],writes=[],requests=[]
let failFor=new Set()
const c={Promise,Date,h,JSON,Object,Array,window:{},BRAIN_ARCHIVES_KEY:'archive',brainArchives:{},archivingRef:{current:{}},
  brainPickSession:'',brainArchiveBusy:'',brainArchivesOpen:false,
  archivedIds:['already'],archivedSet:{already:true},
  sessionList:{byId:{
    sRoot:{id:'sRoot'},sChild:{id:'sChild'},sGrand:{id:'sGrand'},sOther:{id:'sOther'},already:{id:'already'},
    movedOut:{id:'movedOut'},
  }},
  workspaces:[
    {workspaceId:'w',title:'Root',path:'D:/root',sessionIds:['sRoot','already','movedOut']},
    {workspaceId:'child',title:'Child',path:'D:/root/child',sessionIds:['sChild']},
    {workspaceId:'grand',title:'Grand',path:'D:/root/child/grand',sessionIds:['sGrand']},
    {workspaceId:'other',title:'Other',path:'D:/other',sessionIds:['sOther']},
  ],
  ownerOf:{sRoot:'w',sChild:'child',sGrand:'grand',sOther:'other',movedOut:'other',already:'w'},
  brainClaims:{},
  workspacesSvc:{archiveSession:id=>{
    requests.push(['archive',id])
    return failFor.has(id)?{ok:false,error:{message:'正在运行'}}:{ok:true}
  },unarchiveSession:id=>{requests.push(['restore',id]);return {ok:true}}},
  localStorage:{getItem:()=>'{}',setItem:(key,value)=>writes.push([key,value])},
  workspacePathOf:id=>({w:{path:'D:/root'},child:{path:'D:/root/child'},grand:{path:'D:/root/child/grand'},other:{path:'D:/other'}})[id]||null,
  wsLabel:id=>id,
  sessionWorkspaceId:summary=>c.ownerOf[summary&&summary.id]||'',
  setBrainArchives:next=>c.brainArchives=next,setBrainArchiveBusy:value=>c.brainArchiveBusy=value,
  setBrainPick:value=>c.pick=value,setBrainPickSession:value=>c.brainPickSession=value,setBrainReplyOpen:value=>c.replyOpen=value,
  setBrainArchivesOpen:value=>c.brainArchivesOpen=value,setNotice:text=>notices.push(text),stopEvent(){},
  setBrainWsArchiveConfirm:value=>{c.brainWsArchiveConfirm=typeof value==='function'?value(c.brainWsArchiveConfirm):value},
}
vm.createContext(c)
vm.runInContext(method('brainSubtreeIds','    '),c)
for(const name of ['saveBrainWorkspaceArchive','archiveBrainWorkspace','restoreBrainWorkspace','archiveBrainSession',
  'brainWorkspaceArchiveScope','openBrainWorkspaceArchiveConfirm','confirmBrainWorkspaceArchive','renderBrainWorkspaceArchiveConfirm'])vm.runInContext(method(name),c)

/* 子树范围：自己 + 全部后代，前序，且循环父子不会死循环。 */
const tree={child:'w',grand:'child',other:'',loop1:'loop2',loop2:'loop1'}
assert.deepEqual(Array.from(c.brainSubtreeIds(tree,'w')),['w','child','grand'])
assert.deepEqual(Array.from(c.brainSubtreeIds({},'w')),['w'],'没有树信息时只算它自己，绝不猜')
assert.deepEqual(Array.from(c.brainSubtreeIds(tree,'loop1')).sort(),['loop1','loop2'])

/* 范围计算：整棵子树的对话，已归档的不重复请求，已搬到别处的不带走。 */
let scope=c.brainWorkspaceArchiveScope('w',tree)
assert.deepEqual(Array.from(scope.ids),['w','child','grand'])
assert.deepEqual(Array.from(scope.sessions).sort(),['sChild','sGrand','sRoot'],
  '连带范围=整棵子树里尚未归档、且归属仍在这棵树内的对话')

/* 打开确认框：默认连带归档，先不落盘、不发请求。 */
c.openBrainWorkspaceArchiveConfirm('w','Root',tree)
assert.equal(c.brainWsArchiveConfirm.workspaceId,'w')
assert.equal(c.brainWsArchiveConfirm.workspaceCount,3)
assert.equal(c.brainWsArchiveConfirm.withSessions,true,'默认连带归档对话')
assert.equal(c.brainWsArchiveConfirm.sessions.length,3)
assert.equal(writes.length,0,'弹框阶段什么都不改')
assert.equal(requests.length,0,'弹框阶段不发会话归档请求')

/* 确认框文案与按钮：数出子工作区与对话数，按钮写明会带走对话。 */
let dialog=c.renderBrainWorkspaceArchiveConfirm()
const texts=text(dialog)
assert.ok(texts.includes('2 个子工作区'),'提示里写明会一起收起的子工作区数')
assert.ok(texts.includes('3 个对话'),'提示里写明会连带归档的对话数')
assert.ok(button(dialog,'归档工作区与对话'),'按钮文案与实际动作一致')
assert.ok(all(dialog).some(n=>n.tag==='input'&&n.props.type==='checkbox'),'提供连带归档开关')

/* 取消勾选后按钮改回「归档工作区」，且不再带走对话。 */
const checkbox=all(dialog).find(n=>n.tag==='input'&&n.props.type==='checkbox')
checkbox.props.onChange({target:{checked:false}})
assert.equal(c.brainWsArchiveConfirm.withSessions,false)
assert.ok(button(c.renderBrainWorkspaceArchiveConfirm(),'归档工作区'))
c.openBrainWorkspaceArchiveConfirm('w','Root',tree)

/* 确认：先写工作区归档，再逐个归档对话。 */
c.confirmBrainWorkspaceArchive()
assert.equal(c.brainArchives.w.path,'D:/root','工作区归档已落盘')
assert.equal(writes.length,1)
await new Promise(resolve=>setTimeout(resolve,0))
await new Promise(resolve=>setTimeout(resolve,0))
assert.deepEqual(requests,[['archive','sRoot'],['archive','sChild'],['archive','sGrand']],
  '只归档这棵子树里的对话，别的工作区与已归档的都不动')
assert.equal(c.brainWsArchiveConfirm,null,'完成后关闭弹框')
assert.equal(notices.filter(n=>n==='已归档对话，可在「归档」中恢复').length,0,
  '批量归档不逐条刷「已归档对话」，只留最后一条汇总')
assert.equal(notices.length,1,'整批只出一条提示')
assert.ok(notices[0].includes('连带归档 3 个对话'),'提示报出实际归档数')

/* 不连带：只归档工作区，一个会话请求都不发。 */
requests.length=0;notices.length=0
c.brainArchives={}
c.openBrainWorkspaceArchiveConfirm('w','Root',tree)
c.brainWsArchiveConfirm.withSessions=false
c.confirmBrainWorkspaceArchive()
await new Promise(resolve=>setTimeout(resolve,0))
assert.equal(requests.length,0,'关掉连带开关后不再动任何对话')
assert.ok(c.brainArchives.w,'工作区照常归档')
assert.ok(notices.some(n=>n.includes('对话保留')))

/* 部分失败：不能谎报全部成功，要报出失败数与原因提示。 */
requests.length=0;notices.length=0
c.brainArchives={};failFor=new Set(['sChild'])
c.openBrainWorkspaceArchiveConfirm('w','Root',tree)
c.confirmBrainWorkspaceArchive()
for(let i=0;i<4;i++)await new Promise(resolve=>setTimeout(resolve,0))
assert.equal(requests.length,3,'失败的对话不会重试，其余照常归档')
assert.ok(notices.some(n=>n.includes('1 个对话没归档成功')),'失败数要如实报出来')
assert.ok(notices.some(n=>n.includes('正在运行')),'说明失败多半是正在运行')

/* 没有对话可归档时，不出现连带开关。 */
failFor=new Set();c.brainArchives={}
c.openBrainWorkspaceArchiveConfirm('other2','Empty',{})
c.brainWsArchiveConfirm.sessions=[]
dialog=c.renderBrainWorkspaceArchiveConfirm()
assert.equal(all(dialog).some(n=>n.tag==='input'&&n.props.type==='checkbox'),false,'无对话时不显示连带开关')
assert.ok(text(dialog).includes('没有未归档的对话'))

console.log('PASS: workspace archive cascades to its subtree sessions behind a confirmation dialog')
