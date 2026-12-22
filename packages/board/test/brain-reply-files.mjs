import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name,indent='    '){const a=source.indexOf(indent+'function '+name+'('),b=source.indexOf('\n'+indent+'}\n',a);assert.ok(a>=0&&b>a,name);return source.slice(a,b+indent.length+3)}
const h=(tag,props,...children)=>({tag,props:props||{},children:children.flat(Infinity)})
const c={h,Promise,encodeURIComponent,decodeURIComponent,clicked:[]}
vm.createContext(c)
for(const name of ['replyFileTarget','replyFileAddress','mdInline','mdIsBlockStart','mdTableCells','mdIsTableDivider','mdIsTableStart','mdHighlightState','mdHighlightFamily','mdHighlightComment','mdHighlightRules','mdHighlight','mdCodeBlock','renderMarkdown'])vm.runInContext(method(name),c)
assert.equal(c.replyFileTarget('https://example.org/report.pdf'),null)
assert.equal(c.replyFileTarget('mailto:example@example.org'),null)
assert.equal(c.replyFileTarget('javascript:alert(1)'),null)
assert.equal(c.replyFileTarget('file:///C:/报告%20终稿.docx').path,'C:/报告 终稿.docx')
assert.equal(c.replyFileTarget('file://server/share/report.pdf').path,'//server/share/report.pdf')
assert.equal(c.replyFileTarget('src/main.js:42:3').line,42)
assert.equal(c.replyFileTarget('./报告.pdf#L12').line,12)
assert.equal(c.replyFileTarget('dsh-resource://file/session/s/report.pdf').address,'dsh-resource://file/session/s/report.pdf')
assert.equal(c.replyFileAddress('session 1','C:\\Work','c:/work/报告 (终稿).pdf'),'dsh-resource://file/session/session%201/%E6%8A%A5%E5%91%8A%20(%E7%BB%88%E7%A8%BF).pdf')
assert.equal(c.replyFileAddress('s','C:/Work','C:/Work-other/a.pdf'),'dsh-resource://file/session/s/C:/Work-other/a.pdf','path sibling is never truncated as though inside cwd')
assert.equal(c.replyFileAddress('s','/work','/elsewhere/a.pdf'),'dsh-resource://file/session/s//elsewhere/a.pdf','outside absolute path retained')
function all(n){return Array.isArray(n)?n.flatMap(all):n&&typeof n==='object'?[n,...n.children.flatMap(all)]:[]}
const rendered=c.renderMarkdown('## 文件\n- [报告](<C:/Work/报告 (终稿).pdf>)\n- [网页](https://example.org/report.pdf)\n\n`output/table.xlsx`\n\n```\noutput/code.js\n```',{onFileLink:file=>c.clicked.push(file)})
const links=all(rendered).filter(n=>n.tag==='a')
assert.equal(links.length,3)
const event={preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true}}
links[0].props.onClick(event)
assert.equal(c.clicked[0].path,'C:/Work/报告 (终稿).pdf');assert.ok(event.prevented&&event.stopped)
assert.equal(links[1].props.target,'_blank');assert.equal(links[1].props.onClick,undefined)
links[2].props.onClick(event);assert.equal(c.clicked[1].path,'output/table.xlsx')
assert.ok(all(rendered).some(n=>n.tag==='pre'),'fenced source code remains non-interactive')

// Exercise the production native sidebar handoff with no real sessions.
const calls=[],timers=[],notices=[]
Object.assign(c,{sidebarRightSvc:{mounted:{getSnapshot:()=>c.mounted},openTab:()=>calls.push(['files']),openResourceIn:(id,address,options)=>calls.push(['resource',id,address,options])},
  boardHost:{},nativeFilesRequest:{current:0},nativeFilesTimer:{current:null},nativeFilesPending:{current:''},boardNativeSession:'',workspaces:[],
  defaultWorkspaceId:()=> 'w',notifyBoardSurface(){},closeFileDock(){},fileMessageOf:error=>error.message,
  setNotice:notice=>notices.push(notice),sessionRootOf:()=> 'C:/Work',
  openSession:(id,options)=>{calls.push(['session',id,options]);return Promise.resolve(c.opened!==false)},
  setTimeout:fn=>{timers.push(fn);return timers.length},clearTimeout(){},mounted:'s'})
for(const name of ['openNodeFiles','openBrainReplyFile'])vm.runInContext(method(name,'      '),c)
async function flush(){for(let i=0;i<8;i++)await Promise.resolve()}
c.openBrainReplyFile('s',c.replyFileTarget('C:/Work/out/report.pdf#L9'));await flush()
assert.equal(calls[0][0],'session');assert.equal(calls[0][2].keepBoard,true)
assert.equal(calls[1][0],'resource');assert.equal(calls[1][2],'dsh-resource://file/session/s/out/report.pdf')
assert.equal(calls[1][3].destination,'dock');assert.equal(calls[1][3].params.line,9)
c.mounted='not-ready';calls.length=0
c.openBrainReplyFile('s',{path:'old.pdf'});await flush()
assert.equal(calls.filter(x=>x[0]==='resource').length,0,'waits until the correct native session is mounted')
c.openBrainReplyFile('s',{path:'latest.pdf'});await flush();c.mounted='s'
while(timers.length)timers.shift()()
assert.equal(calls.filter(x=>x[0]==='resource').length,1,'superseded click cannot open an old file')
assert.ok(calls.at(-1)[2].endsWith('/latest.pdf'))
c.opened=false;calls.length=0
c.openBrainReplyFile('s',{path:'failed.pdf'});await flush()
assert.ok(!calls.some(x=>x[0]==='resource'),'native navigation failure cannot open a preview in the wrong session')
c.sidebarRightSvc=null
c.openBrainReplyFile('s',{path:'unavailable.pdf'});await flush()
assert.ok(notices.at(-1).includes('不可用'))
assert.ok(source.includes('onFileLink: function (file) { openBrainReplyFile(pickSession.id, file) }'),'reply renderer binds the selected conversation id')
console.log('PASS: production Markdown file clicks, Unicode/space/parenthesis paths, relative and absolute resource addressing, line navigation, native dock preview, keep-board navigation, adoption wait and latest-click cancellation')