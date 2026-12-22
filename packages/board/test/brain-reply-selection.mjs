import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name,indent='    '){const start=source.indexOf(indent+'function '+name+'(');assert.ok(start>=0);const end=source.indexOf('\n'+indent+'}\n',start);assert.ok(end>start);return source.slice(start,end+indent.length+3)}
const h=(tag,props,...children)=>({tag,props:props||{},children:children.flat(Infinity).filter(c=>c!==null&&c!==false&&c!==undefined)})
const text=node=>typeof node==='string'||typeof node==='number'?String(node):node?.children?.map(text).join(' ')||''
const c={h,view:'brain',brainPickSession:'a',brainReplySessionId:'',brainTurn:-1,brainReplyOpen:true,brainReply:{sessionId:'',turns:[]},brainHistoryLoader:{current:null},
  brainBrowseMemory:{loadedSession:''},
  /* 修改节点链缓存（切会话 / 切页面不重读）在 client.js 里是模块级变量，
   * 这里按同样的语义补上最小实现。 */
  brainTurnCache:{},brainChainTurns:{},
  brainTurnCachePut:function(sessionId,value){if(!sessionId)return;c.brainTurnCache[sessionId]=value},
  brainReplyBox:{x:20,y:132,w:340,h:0,font:13},BRAIN_REPLY_BOX_DEFAULT:{x:20,y:132,w:340,h:0,font:13},
  renderMarkdown:value=>h('pre',{},value),sessionRootOf:()=>'',stopEvent(){},setBrainReplyFont(){},commitBrainReplyBox(){},startBrainReplyDrag(){},
  setBrainReply:value=>{c.brainReply=value},setBrainTurn:value=>{c.brainTurn=value},setBrainReplyOpen:value=>{c.brainReplyOpen=value},
  collectTranscript:entries=>entries,useEffect:fn=>{c.effect=fn},Promise,AbortController,modelApiSvc:null,
}
const timers=new Map();let timerId=0
c.setTimeout=fn=>{timers.set(++timerId,fn);return timerId};c.clearTimeout=id=>timers.delete(id)
const references={}
function reference(id,entries){
  let resolve;const ready=new Promise(done=>{resolve=done})
  const r={ready,resolve,entries,released:0,unsubscribed:0,listeners:[]}
  r.binding={eventSource:{getSnapshot:()=>({entries:r.entries}),subscribe:fn=>{r.listeners.push(fn);return()=>r.unsubscribed++}}}
  r.release=()=>r.released++
  references[id]=r;return r
}
const a=reference('a',[{role:'user',text:'A initial'},{role:'assistant',text:'A initial reply'},{role:'user',text:'A revision'},{role:'assistant',text:'A revision reply'}])
const b=reference('b',[{role:'user',text:'B prompt'},{role:'assistant',text:'B reply'}])
const late=reference('late',[{role:'user',text:'Late prompt'},{role:'assistant',text:'Late reply'}])
c.sessionsSvc={retain:id=>references[id]}
vm.createContext(c)
vm.runInContext(method('mergeBrainMessages')+'\n'+method('brainReplyForTurn')+'\n'+method('latestAssistantText')+'\n'+method('renderBrainReplyDock','      '),c)
const begin=source.indexOf('      /* 只在选中会话卡片时保留该会话的引用')
const effectStart=source.indexOf('      useEffect(',begin),effectEnd=source.indexOf('      var brainRef = useRef(',effectStart)
assert.ok(begin>=0&&effectEnd>effectStart)
vm.runInContext(source.slice(effectStart,effectEnd),c)
const click=source.match(/onClick: function \(\) \{ (setBrainTurn\(index === turns\.length - 1[^\n]+) \}/)
assert.ok(click,'exercise actual right-side node click handler')
vm.runInContext('function clickTurn(index, turns) { '+click[1]+' }',c)
let cleanup
function select(id){if(cleanup)cleanup();c.brainPickSession=id;cleanup=c.effect()}
const flush=async()=>{await Promise.resolve();await Promise.resolve()}
const dock=id=>c.renderBrainReplyDock({id,title:'Session '+id},'Workspace')
select('a');assert.equal(c.brainReply.sessionId,'a');assert.ok(c.brainReply.loading)
a.resolve();await flush()
assert.ok(text(dock('a')).includes('A revision reply'))
c.brainReplyOpen=false;c.clickTurn(0,c.brainReply.turns)
assert.equal(c.brainTurn,0);assert.ok(c.brainReplyOpen)
let rendered=dock('a')
assert.equal(rendered.props['data-reply-turn'],0)
assert.ok(text(rendered).includes('A initial reply')&&!text(rendered).includes('A revision reply'),'left reply follows initial node selected on right')
c.clickTurn(1,c.brainReply.turns)
assert.equal(c.brainTurn,-1);assert.ok(text(dock('a')).includes('A revision reply'),'latest node restores latest reply')
// 窗口标题与滚动位置也要跟着节点走，否则切了节点画面看着没动。
function bodyOf(rendered){
  const body=rendered.children.find(child=>child.props&&child.props.className==='dtb-brain-replybox-body')
  assert.ok(body,'reply body present')
  return body
}
function scrollAfter(rendered){
  const body=bodyOf(rendered)
  const node={scrollTop:999,mark:null,getAttribute(k){return k==='data-reply-body-turn'?this.mark:null},setAttribute(k,v){if(k==='data-reply-body-turn')this.mark=v}}
  body.props.ref(node)
  return node.scrollTop
}
assert.ok(text(dock('a')).includes('回复详情 · 最新'),'latest node is labelled as the latest round')
c.clickTurn(0,c.brainReply.turns)
assert.ok(text(dock('a')).includes('回复详情 · 初始'),'initial node is labelled by its own step')
assert.equal(scrollAfter(dock('a')),0,'switching rounds rewinds the reply body to the top')
assert.ok(bodyOf(dock('a')).props['data-reply-body-turn'].endsWith(':0'),'the body remembers which round it is scrolled for')
c.clickTurn(1,c.brainReply.turns)
assert.ok(text(dock('a')).includes('回复详情 · 最新'),'going back to the latest round relabels the window')
a.entries.push({role:'user',text:'A pending requirement'})
a.listeners[0]();for(const fn of timers.values())fn();timers.clear()
assert.ok(!text(dock('a')).includes('A revision reply'),'unanswered latest turn does not borrow the previous reply')
assert.ok(text(dock('a')).includes('该节点还没有回复'))
c.clickTurn(1,c.brainReply.turns);assert.ok(text(dock('a')).includes('A revision reply'))
// Render immediately after selection, before the effect runs: never label an
// old session reply with the newly selected session's title.
c.brainPickSession='b'
assert.ok(text(dock('b')).includes('读取中')&&!text(dock('b')).includes('A revision'))
select('b');assert.equal(c.brainTurn,-1);assert.equal(a.released,1);assert.equal(a.unsubscribed,1)
b.resolve();await flush();assert.ok(text(dock('b')).includes('B reply'))
const current=c.brainReply;a.listeners[0]();await flush();assert.equal(c.brainReply,current,'released source cannot overwrite new session')
select('late');select('b');await flush();late.resolve();await flush()
assert.equal(c.brainReply.sessionId,'b');assert.ok(text(dock('b')).includes('B reply')&&!text(dock('b')).includes('Late reply'),'late ready completion cannot overwrite current session')
assert.equal(late.released,1)
const pending=c.brainReplyForTurn({sessionId:'b',prompt:'old',reply:'old answer',turns:[{text:'new pending',reply:''}]},0,'b')
assert.equal(pending.reply,'');assert.equal(pending.prompt,'new pending')
c.sessionsSvc=null;select('unavailable');assert.equal(c.brainTurn,-1)
assert.ok(text(dock('unavailable')).includes('会话服务未连接'))
if(cleanup)cleanup()
console.log('PASS: actual node-click and reply renderer follow selected rounds, latest/empty replies, immediate session switch, subscription cleanup, delayed-source race and disconnected service')
