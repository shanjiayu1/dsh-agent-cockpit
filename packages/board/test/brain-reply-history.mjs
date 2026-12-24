import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name){const a=source.indexOf('    function '+name+'('),b=source.indexOf('\n    }\n',a);assert.ok(a>=0&&b>a);return source.slice(a,b+7)}
const references={};let effect,cleanup,timer=0
const c={view:'brain',brainPickSession:'',brainReplySessionId:'',brainTurn:-1,brainReply:{},brainHistoryLoader:{current:null},Promise,AbortController,TRANSCRIPT_LIMIT:60,withTimeout:promise=>promise,
  brainBrowseMemory:{loadedSession:''},
  /* 修改节点链缓存（切会话 / 切页面不重读）在 client.js 里是模块级变量，
   * 这里按同样的语义补上最小实现。 */
  brainTurnCache:{},brainChainTurns:{},
  brainTurnCachePut:function(sessionId,value){if(!sessionId)return;c.brainTurnCache[sessionId]=value},
  useEffect:fn=>{effect=fn},setBrainTurn:value=>{c.brainTurn=value},setBrainReply:value=>{c.brainReply=value},
  setTimeout:()=>++timer,clearTimeout(){},sessionsSvc:{retain:id=>references[id]}}
vm.createContext(c)
for(const name of ['blocksText','hasAttachmentBlocks','eventText','collectTranscript','latestAssistantText','mergeBrainMessages','brainReplyForTurn'])vm.runInContext(method(name),c)
const begin=source.indexOf('      /* 只在选中会话卡片时保留该会话的引用'),a=source.indexOf('      useEffect(',begin),b=source.indexOf('      var brainRef = useRef(',a)
vm.runInContext(source.slice(a,b),c)
function rows(count,offset=0){return Array.from({length:count},(_,i)=>{
  const round=i+offset,seq=round*2+1
  return [{type:'durable',event:{type:'user/message',seq,data:{source:{kind:'user'},content:'Request '+round}}},
    {type:'durable',event:{type:'assistant/message',seq:seq+1,data:{message:{content:'Reply '+round}}}}]
}).flat()}
function make(id,entries,hasMore){
  const r={entries,hasMore,calls:0,released:0,listeners:[]}
  r.ready=Promise.resolve();r.release=()=>r.released++
  r.binding={eventSource:{getSnapshot:()=>({entries:r.entries,hasMore:r.hasMore}),subscribe:fn=>{r.listeners.push(fn);return()=>{}}},
    session:{getSnapshot:()=>({hasMore:r.hasMore,openState:'open'}),loadOlder:()=>{assert.fail('brain paging must never expand the native conversation event window')}}}
  references[id]=r;return r
}
c.modelApiSvc={page:async(request,signal)=>{
  const r=references[request.address.sessionId];r.calls++;r.signal=signal
  assert.ok(request.maxMessages<=200)
  return r.page(request)
}}
function select(id){if(cleanup)cleanup();c.brainPickSession=id;cleanup=effect()}
async function until(predicate){for(let i=0;i<1000;i++){await Promise.resolve();if(predicate())return}assert.fail('history loading did not settle')}
const all=rows(124),long=make('long',all.slice(240),true)
let firstResolve,cursor=240
long.page=async request=>{
  assert.equal(request.beforeSeq,cursor+1)
  if(long.calls===1)await new Promise(resolve=>{firstResolve=resolve})
  const next=Math.max(0,cursor-4)
  const records=all.slice(next,cursor+2);cursor=next
  return {ok:true,value:{records,hasMore:cursor>0}}
}
select('long');await until(()=>!!firstResolve)
assert.equal(c.brainReply.turns.length,4)
c.brainTurn=c.brainReply.turns[0].id
assert.equal(c.brainTurn,'msg-241')
firstResolve();await until(()=>!c.brainReply.historyLoading&&!c.brainReply.hasMore)
assert.equal(long.calls,60,'all pages load, without a hidden 24-page cap')
assert.equal(c.brainReply.turns.length,124,'all 248 messages survive the old 60-message tail limit')
assert.equal(long.entries.length,8,'native event window stays at its initial tail size')
assert.equal(c.brainReply.turns[0].text,'Request 0')
assert.equal(c.brainReply.turns.at(-1).reply,'Reply 123')
const selected=c.brainReplyForTurn(c.brainReply,c.brainTurn,'long')
assert.equal(selected.index,120);assert.equal(selected.reply,'Reply 120','prepending history does not change the selected reply')
// A swallowed/no-progress page failure stops instead of looping, then retries.
const retry=make('retry',rows(1,1),true)
retry.page=async()=>({ok:true,value:{records:retry.calls===1?[]:rows(1),hasMore:retry.calls===1}})
select('retry');await until(()=>!c.brainReply.historyLoading&&!!c.brainReply.historyError)
assert.equal(retry.calls,1);assert.ok(c.brainReply.hasMore)
await c.brainHistoryLoader.current.load()
assert.equal(retry.calls,2);assert.equal(c.brainReply.turns.length,2);assert.ok(!c.brainReply.hasMore&&!c.brainReply.historyError)
// Switching sessions cancels publication and further paging of the old source.
let releaseSlow
const slow=make('slow',rows(1,5),true),other=make('other',rows(1,9),false)
slow.page=()=>new Promise(resolve=>{releaseSlow=()=>resolve({ok:true,value:{records:rows(5),hasMore:true}})})
select('slow');await until(()=>!!releaseSlow)
select('other');await until(()=>c.brainReply.sessionId==='other'&&!c.brainReply.loading)
releaseSlow();for(let i=0;i<10;i++)await Promise.resolve()
assert.equal(slow.calls,1);assert.equal(slow.released,1)
assert.ok(slow.signal.aborted,'navigation/session change aborts the private page request')
assert.equal(c.brainReply.sessionId,'other');assert.equal(c.brainReply.turns[0].reply,'Reply 9')
assert.equal(c.brainHistoryLoader.current.sessionId,'other')
if(cleanup)cleanup()
assert.equal(c.brainHistoryLoader.current,null)
// DSH 0.4+: remote.session.page renamed to remote.session.events; also survives cold/loading openState.
c.modelApiSvc={events:async(request,signal)=>{
  const r=references[request.address.sessionId];r.calls++;r.signal=signal
  return r.page(request)
}}
let readyResolve
const dsh04={entries:[],hasMore:false,calls:0,released:0,listeners:[],openState:'loading'}
dsh04.ready=new Promise(resolve=>{readyResolve=resolve})
dsh04.release=()=>dsh04.released++
dsh04.binding={
  eventSource:{getSnapshot:()=>({entries:dsh04.entries,hasMore:dsh04.hasMore}),subscribe:fn=>{dsh04.listeners.push(fn);return()=>{}}},
  session:{getSnapshot:()=>({hasMore:dsh04.hasMore,openState:dsh04.openState})}
}
dsh04.page=async()=>({ok:true,value:{records:rows(3,0),hasMore:false}})
references['dsh04']=dsh04
select('dsh04')
// Simulate events.open() installing tail while openState is still 'loading', then transitioning to 'open'.
dsh04.entries=rows(2,3);dsh04.hasMore=true
dsh04.openState='open';readyResolve()
await until(()=>!c.brainReply.historyLoading&&!c.brainReply.hasMore&&c.brainReply.turns.length===5)
assert.equal(dsh04.calls,1,'DSH 0.4 remote.session.events pages older turns')
assert.equal(c.brainReply.turns[0].text,'Request 0')
assert.equal(c.brainReply.turns[4].text,'Request 4')
assert.equal(c.brainReply.canLoadHistory,true)
if(cleanup)cleanup()
console.log('PASS: 124 complete rounds across 60 private pages, native window remains unchanged, overlap deduplication, stable selected reply, retry, abort on session change, and DSH 0.4 session.events pagination')
