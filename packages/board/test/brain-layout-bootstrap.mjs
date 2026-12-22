import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const source=fs.readFileSync(new URL('../client.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
function method(name,indent='    '){const a=source.indexOf(indent+'function '+name+'('),b=source.indexOf('\n'+indent+'}\n',a);assert.ok(a>=0&&b>a,name);return source.slice(a,b+indent.length+3)}
const c={Promise,Object,Array,String}
vm.createContext(c)
for(const name of ['loadBrainLayoutBootstrap','brainLayoutCanRender','stableBrainCatalog'])vm.runInContext(method(name),c)
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
async function flush(){for(let i=0;i<20;i++)await Promise.resolve()}
const endpoints={'/workspaces':deferred(),'/session-claims':deferred(),'/workspace-aliases':deferred()}
let committed=false
const ready=c.loadBrainLayoutBootstrap(path=>endpoints[path].promise,p=>p).then(snapshot=>{committed=true;return snapshot})
await flush();assert.equal(committed,false)
endpoints['/workspaces'].resolve({nodes:[{workspaceId:'canonical-a',parentWorkspaceId:'canonical-b'}]})
await flush();assert.equal(committed,false,'registry alone cannot expose an intermediate tree')
endpoints['/workspace-aliases'].resolve({byPath:{'/example':'Example'}})
await flush();assert.equal(committed,false,'aliases alone cannot release the initial layout')
endpoints['/session-claims'].resolve({claims:[{sessionId:'s',workspaceId:'canonical-a'}]})
const snapshot=await ready
assert.equal(snapshot.claims.s,'canonical-a');assert.equal(snapshot.registry.nodes[0].parentWorkspaceId,'canonical-b')
assert.equal(c.brainLayoutCanRender(true,{phase:'pending'},{phase:'ready'}),false,'native workspace readiness also gates the first graph')
assert.equal(c.brainLayoutCanRender(true,{phase:'ready'},{phase:'pending'}),false)
assert.equal(c.brainLayoutCanRender(true,{phase:'ready'},{phase:'ready'}),true)
assert.equal(c.brainLayoutCanRender(false,{phase:'ready'},{phase:'ready'}),false)
const good={phase:'ready',items:[{id:'a'}]}
assert.equal(c.stableBrainCatalog({phase:'pending',items:[]},good),good,'later refresh never clears an already rendered catalog')
assert.equal(c.stableBrainCatalog({phase:'loading',items:[]},good),good)
const next={phase:'ready',items:[]};assert.equal(c.stableBrainCatalog(next,good),next,'real deletion is applied on a settled catalog')
assert.equal(c.stableBrainCatalog({phase:'error',items:[]},good),good,'refresh errors retain the last usable catalog')
const retained=await c.loadBrainLayoutBootstrap(()=>Promise.reject(Error('offline')),p=>p,snapshot)
assert.equal(retained.registry,snapshot.registry)
assert.equal(retained.claims,snapshot.claims)
assert.equal(retained.aliases,snapshot.aliases,'failed background refresh retains the complete previous graph')
const deleted=await c.loadBrainLayoutBootstrap(path=>Promise.resolve(path==='/workspaces'?{nodes:[]}:path==='/session-claims'?{claims:[]}:{byPath:{}}),p=>p,snapshot)
assert.equal(Object.keys(deleted.claims).length,0,'successful refresh applies removed claims without mutating the cache')
assert.equal(snapshot.claims.s,'canonical-a')
const failed=await c.loadBrainLayoutBootstrap(path=>path==='/workspaces'?Promise.reject(Error('offline')):Promise.resolve({claims:[],byPath:{}}),p=>p)
assert.equal(failed.errors[0],'offline');assert.equal(failed.registry.nodes.length,0,'failed endpoints settle coherently with explicit errors')
const timed=await c.loadBrainLayoutBootstrap(()=>new Promise(()=>{}),(p,ms)=>{assert.equal(ms,8000);return Promise.reject(Error('timeout'))})
assert.equal(timed.errors.length,3,'a slow service cannot block entry forever')

// Run the real initialization effect and ensure one coherent publication and late-response cleanup.
const needle=source.indexOf('loadBrainLayoutBootstrap(hubFetch, withTimeout, brainEntryMemory.layout)')
const a=source.lastIndexOf('      useEffect(function () {',needle),b=source.indexOf('\n      }, [])',needle)+15
const effect=source.slice(a,b)
function effectFixture(){
  const requests={'/workspaces':deferred(),'/session-claims':deferred(),'/workspace-aliases':deferred()},events=[]
  const x={...c,brainEntryMemory:{layout:null},loadBrainLayoutBootstrap:c.loadBrainLayoutBootstrap,hubFetch:path=>requests[path].promise,withTimeout:p=>p,SKILL_INDEX:{},
    setWorkspaceRegistryState:value=>events.push(['registry',value]),setBrainClaims:value=>events.push(['claims',value]),setBrainAliases:value=>events.push(['aliases',value]),
    setWorkspaceRegistryError(){},setNotice(){},setBrainLayoutDataReady:value=>events.push(['ready',value]),
    setInterval:()=>1,clearInterval(){},useEffect:fn=>x.cleanup=fn()}
  vm.runInNewContext(effect,x)
  return {x,requests,events,resolve(){requests['/workspaces'].resolve({nodes:[]});requests['/session-claims'].resolve({claims:[]});requests['/workspace-aliases'].resolve({byPath:{}})}}
}
const first=effectFixture();first.requests['/workspaces'].resolve({nodes:[]});await flush();assert.equal(first.events.length,0)
first.resolve();await flush();assert.deepEqual(first.events.map(e=>e[0]),['registry','claims','aliases','ready'])
const left=effectFixture();left.x.cleanup();left.resolve();await flush();assert.equal(left.events.length,0,'late responses after leaving the page cannot publish a stale layout')

// Execute production hook initializers: re-entry must be ready before any network response.
const warm={brainEntryMemory:{layout:snapshot,workspaces:good,sessions:good},useState:init=>[typeof init==='function'?init():init,()=>{}],useRef:value=>({current:value})}
vm.createContext(warm)
for(const name of ['_wr','_blready','_bwa','_bcl']){
  const line=source.split('\n').find(line=>line.includes('var '+name+' = useState('))
  assert.ok(line,name);vm.runInContext(line,warm)
}
assert.equal(warm._wr[0],snapshot.registry);assert.equal(warm._blready[0],true)
assert.equal(warm._bwa[0],snapshot.aliases);assert.equal(warm._bcl[0],snapshot.claims)
assert.equal(c.brainLayoutCanRender(warm._blready[0],c.stableBrainCatalog({phase:'pending'},warm.brainEntryMemory.workspaces),c.stableBrainCatalog({phase:'pending'},warm.brainEntryMemory.sessions)),true,'warm entry renders immediately while all services are pending')

// Production page shell renders only a loading placeholder until the entire startup is ready.
const h=(tag,props,...children)=>({tag,props:props||{},children:children.flat(Infinity)})
Object.assign(c,{h,brainLayoutDataReady:false,wsState:{phase:'ready'},sessionList:{phase:'ready'},notice:'',boardNavigating:false,
  /* 皮肤系统给外壳根节点拼主题类，桩里给个默认值。 */
  brainTheme:'midnight',
  renderBrain:()=>h('svg',{id:'graph'}),renderBrainArchives:()=>null,renderWsSources:()=>null,renderFileDock:()=>null,
  brainSourcesPanel:false,setBrainSourcesPanel:()=>{}})
/* 外壳根节点带主题类（dtb-theme-*），锚点只认前缀，但要保留 `return h('div', {`。 */
const start=source.lastIndexOf("return h('div', {",source.indexOf("className: 'dtb-panel dtb-brain-page"))
const end=source.indexOf("        memMove && h('div'",start)
assert.ok(start>0&&end>start,'page shell anchor')
vm.runInContext('function page(){\n'+source.slice(start,end)+'null)\n}',c)
const all=n=>n&&typeof n==='object'?[n,...n.children.flatMap(all)]:[]
assert.ok(!all(c.page()).some(n=>n.props.id==='graph'))
assert.ok(all(c.page()).some(n=>n.props.role==='status'&&n.children.includes('正在恢复脑图布局…')))
c.brainLayoutDataReady=true;assert.ok(all(c.page()).some(n=>n.props.id==='graph'))
console.log('PASS: coherent startup across reordered responses, native readiness, refresh stability, timeout/failure fallback, unmount cancellation and no intermediate graph on first paint')
