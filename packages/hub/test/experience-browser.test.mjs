import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'

const source=fs.readFileSync(new URL('../../dsh-my-taskboard/client.js',import.meta.url),'utf8')
const h=(tag,props,...children)=>({tag,props:props || {},children:children.flat(Infinity)})
const walk=(node,predicate)=>{if(!node || typeof node!=='object')return [];return (predicate(node)?[node]:[]).concat((node.children || []).flatMap(child=>walk(child,predicate)))}
function fixture() {
  const target={workspaceId:'parent',title:'数据分析',digest:'seen-original',key:'existing rule',related:[],duplicate:false}
  const proposal={proposal_id:'p',source_workspace_id:'child',target_workspace_id:'parent',content:'核对计数单位',applicability:'病例计数任务',reason:'复用',revision:1,state:'pending',task_title:'整理数据集',task_id:'t',targets:[target],review:{},sessions:['s'],evidence:[{sourceId:'report:1',quote:'先核对计数单位，再检查重复记录。'}]}
  const calls=[]
  const c={h,experienceOpen:true,experienceScope:'parent',experienceHistory:false,experienceBusy:false,experienceError:'',experienceData:{proposals:[],jobs:[],autoEnabled:true},experienceDrafts:{},
    /* 记忆建议队列的状态在组件作用域里，不在被切片的函数范围内。必须在
     * vm.createContext 之前放进上下文对象，否则面板渲染时求值会抛
     * ReferenceError（自动兜底只覆盖加载期）。 */
    memorySuggestions:[],memorySuggestionsError:'',
    /* 面板里新增的「已确认 KEY 记忆」区块：给一份真实结构，让渲染走
     * 「有 KEY」分支，顺带验证条目能显示出来。 */
    experienceKey:{workspaceId:'parent',title:'数据分析',entries:['先核对计数单位。'],chars:9,updatedAt:1},
    experienceKeyBusy:false,experienceKeyOpen:false,loadExperienceKey(){},
    /* 「已确认记忆」视图开关 + 侧栏条数缓存。默认 false：面板走「待确认」视图，
     * 下面两个用例断言的是候选卡片，不能被 KEY 视图挡掉。 */
    experienceKeyView:false,experienceKeyCounts:{},
    /* KEY 行内编辑 / 新增状态。必须给真实值：自动兜底会把这些标识符
     * 变成 no-op 函数，而渲染时要读 newKeyText.trim()，函数没有 trim。 */
    editingKey:null,editingText:'',newKeyText:'',mutateKey(){return Promise.resolve()},
    /* 删除前会调 window.confirm 二次确认（宿主是整条删除，没有回收站）。
     * vm 上下文里没有 window，必须给一个默认「确认」的替身。 */
    window:{confirm:()=>true},
    setEditingKey:v=>c.editingKey=typeof v==='function'?v(c.editingKey):v,
    setEditingText:v=>c.editingText=typeof v==='function'?v(c.editingText):v,
    setNewKeyText:v=>c.newKeyText=typeof v==='function'?v(c.newKeyText):v,
    setExperienceKey:v=>c.experienceKey=typeof v==='function'?v(c.experienceKey):v,
    setExperienceKeyBusy:v=>c.experienceKeyBusy=typeof v==='function'?v(c.experienceKeyBusy):v,
    setExperienceKeyOpen:v=>c.experienceKeyOpen=typeof v==='function'?v(c.experienceKeyOpen):v,
    setExperienceKeyView:v=>c.experienceKeyView=typeof v==='function'?v(c.experienceKeyView):v,
    setExperienceKeyCounts:fn=>c.experienceKeyCounts=typeof fn==='function'?fn(c.experienceKeyCounts):fn,
    managedNodes:[{workspaceId:'parent',title:'数据分析'}],managedWorkspace:()=>({title:'子项目'}),boardColumns:[],hubState:{tasks:{}},stopEvent(){},setExperienceBusy(){},setExperienceError(){},setExperienceOpen(){},setExperienceScope(){},setExperienceHistory(){},
    setExperienceData:v=>c.experienceData=v,setExperienceDrafts:fn=>c.experienceDrafts=typeof fn==='function'?fn(c.experienceDrafts):fn,
    hubFetch:async(url,options)=>{calls.push({url,options});return {proposals:[proposal],jobs:[],autoEnabled:true}},openSession(){}}
  /* 切片引用了组件作用域里的 hook 与 UI 状态符号（不在切片范围内），
   * 给未定义标识符兜底成 no-op，测试只关心被测函数本身的行为。 */
  vm.createContext(c)
  var slice=source.slice(source.indexOf('function receiveExperience('),source.indexOf('function renderBrain('))
  for (var attempt=0; attempt<40; attempt++) {
    try { vm.runInContext(slice,c); break }
    catch (error) {
      var missing=(error.message.match(/^([A-Za-z_$][\w$]*) is not defined/) || [])[1]
      if (!missing) throw error
      c[missing]=function(){}
    }
  }
  c.receiveExperience({proposals:[proposal],jobs:[],autoEnabled:true})
  return {c,calls,proposal}
}

test('brain panel shows incoming child proposals and source evidence; refresh alone never approves',()=>{
  const {c,calls}=fixture(),tree=c.renderExperiencePanel()
  assert.equal(tree.props['aria-label'],'待确认记忆')
  assert.ok(walk(tree,n=>n.tag==='textarea' && n.props.value==='核对计数单位').length)
  assert.ok(walk(tree,n=>n.tag==='summary' && n.children.includes('来源证据 · 1 条')).length)
  assert.equal(calls.length,0)
  c.experienceScope='unrelated'
  assert.equal(walk(c.renderExperiencePanel(),n=>n.tag==='article').length,0)
})

test('background refresh preserves reviewed memory digest and edits; approval submits explicit action',async()=>{
  const {c,calls,proposal}=fixture()
  const edited=c.renderExperiencePanel()
  /* 按 aria-label 精确定位候选的编辑框：面板里现在还有 KEY 的新增/编辑框，
   * 用「第一个 textarea」会抓到 KEY 那个，断言的就不是候选了。 */
  walk(edited,n=>n.tag==='textarea' && n.props['aria-label']==='建议保存内容')[0].props.onChange({target:{value:'编辑后的计数规则'}})
  c.receiveExperience({proposals:[{...proposal,targets:[{...proposal.targets[0],digest:'changed-after-review'}]}],jobs:[],autoEnabled:true})
  assert.equal(c.experienceDrafts.p.content,'编辑后的计数规则')
  assert.equal(c.experienceDrafts.p.targets[0].digest,'seen-original')
  const button=walk(c.renderExperiencePanel(),n=>n.tag==='button' && n.children.includes('确认保存'))[0]
  button.props.onClick();await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls[0].url,'/experience/proposals/p')
  assert.equal(calls[0].options.body.action,'accept')
  assert.equal(calls[0].options.body.content,'编辑后的计数规则')
  assert.equal(calls[0].options.body.seenDigest,'seen-original')
})

test('已确认记忆视图只显示 KEY，不混入待确认候选',()=>{
  // 侧栏「已确认记忆 · N」按钮打开面板后，标题与内容都要切到「已确认」，
  // 否则用户点了「已确认」却看到一屏待确认候选，等于没生效。
  const {c}=fixture()
  c.experienceKeyView=true
  const tree=c.renderExperiencePanel()

  const head=walk(tree,n=>n.tag==='h3')[0]
  assert.match(head.children.join(''),/已确认记忆/, '标题要变成「已确认记忆」')

  // KEY 条目在
  assert.ok(walk(tree,n=>n.props && n.props.className==='dtb-exp-keyitem').length, 'KEY 条目要显示')
  // 候选的编辑框不在（KEY 自己也有 textarea，所以按 aria-label 区分）
  assert.equal(walk(tree,n=>n.tag==='textarea' && n.props['aria-label']==='建议保存内容').length,0, '不该出现候选编辑框')
  // 「确认保存」按钮也不在
  assert.equal(walk(tree,n=>n.tag==='button' && n.children.includes('确认保存')).length,0)
})

test('切回待确认视图时候选重新出现',()=>{
  const {c}=fixture()
  c.experienceKeyView=true
  c.renderExperiencePanel()
  c.experienceKeyView=false
  const tree=c.renderExperiencePanel()
  assert.match(walk(tree,n=>n.tag==='h3')[0].children.join(''),/待确认记忆/)
  assert.ok(walk(tree,n=>n.tag==='textarea' && n.props['aria-label']==='建议保存内容').length, '候选编辑框要回来')
})

test('KEY 条目有编辑与删除按钮，且都带 workspaceId 走记忆插件端点',async()=>{
  const {c}=fixture()
  const calls=[]
  c.memoryFetch=(url,options)=>{calls.push({url,options});return Promise.resolve({})}
  c.loadExperienceKey=()=>Promise.resolve()
  c.experienceKeyView=true
  const tree=c.renderExperiencePanel()

  // 每条 KEY 都有「编辑」「删除」
  const editBtn=walk(tree,n=>n.tag==='button' && n.children.includes('编辑'))[0]
  const delBtn=walk(tree,n=>n.tag==='button' && n.children.includes('删除'))[0]
  assert.ok(editBtn,'要有编辑按钮')
  assert.ok(delBtn,'要有删除按钮')

  // 删除：打 /memory/delete，带 target=key + 条目原文 + workspaceId
  delBtn.props.onClick()
  await new Promise(r=>setImmediate(r))
  assert.equal(calls[0].url,'/memory/delete')
  assert.equal(calls[0].options.body.target,'key')
  assert.equal(calls[0].options.body.match,'先核对计数单位。')
  assert.equal(calls[0].options.body.workspaceId,'parent','必须带 workspaceId，否则插件定位不到工作区')

  // 编辑：点开进入编辑态，保存打 /memory/update
  editBtn.props.onClick()
  const editing=walk(c.renderExperiencePanel(),n=>n.tag==='textarea' && n.props['aria-label']==='编辑 KEY 记忆')[0]
  assert.ok(editing,'点编辑后要出现编辑框')
  /* 预填的必须是「正文」，不能是整条原文。
   *
   * 宿主 updateEntryContent 自己会加时间戳（splitEntryHead 剥 head 再拼回），
   * 若把带 [2026-11-17] 的整条塞进 content，保存后时间戳会叠成两层。 */
  assert.equal(editing.props.value,'先核对计数单位。','编辑框要预填正文而不是整条原文')
  editing.props.onChange({target:{value:'改过的规则'}})
  walk(c.renderExperiencePanel(),n=>n.tag==='button' && n.children.includes('保存'))[0].props.onClick()
  await new Promise(r=>setImmediate(r))
  assert.equal(calls[1].url,'/memory/update')
  assert.equal(calls[1].options.body.target,'key')
  assert.equal(calls[1].options.body.match,'先核对计数单位。','match 用原文，不用下标')
  assert.equal(calls[1].options.body.content,'改过的规则')
  assert.equal(calls[1].options.body.workspaceId,'parent')
})

test('可以手动新增一条 KEY，新增框在没有 KEY 时也要出现',async()=>{
  const {c}=fixture()
  const calls=[]
  c.memoryFetch=(url,options)=>{calls.push({url,options});return Promise.resolve({})}
  c.loadExperienceKey=()=>Promise.resolve()

  // 工作区一条 KEY 都没有：仍要能手动写第一条
  c.experienceKey={workspaceId:'parent',title:'数据分析',entries:[],chars:0,updatedAt:0}
  const emptyTree=c.renderExperiencePanel()
  const box=walk(emptyTree,n=>n.tag==='textarea' && n.props['aria-label']==='新增 KEY 记忆')[0]
  assert.ok(box,'没有 KEY 时也要有新增框')

  box.props.onChange({target:{value:'手动写的第一条规则'}})
  walk(c.renderExperiencePanel(),n=>n.tag==='button' && n.children.includes('新增'))[0].props.onClick()
  await new Promise(r=>setImmediate(r))
  assert.equal(calls[0].url,'/memory/key')
  assert.equal(calls[0].options.body.content,'手动写的第一条规则')
  assert.equal(calls[0].options.body.workspaceId,'parent')
})

test('取消二次确认时不发删除请求',async()=>{
  // 宿主删除是整条 removeExact，没有回收站；用户在 confirm 里点「取消」就该什么都不发生。
  const {c}=fixture()
  const calls=[]
  c.memoryFetch=(url,options)=>{calls.push({url,options});return Promise.resolve({})}
  c.window={confirm:()=>false}
  c.experienceKeyView=true
  walk(c.renderExperiencePanel(),n=>n.tag==='button' && n.children.includes('删除'))[0].props.onClick()
  await new Promise(r=>setImmediate(r))
  assert.equal(calls.length,0,'取消后不能发请求')
})

test('keyBodyOf 剥掉程序前缀，结果与宿主 splitEntryHead 的正文一致',()=>{
  /* 编辑框预填正文靠这个函数。宿主写入时会自己补时间戳，
   * 所以预填内容里绝不能残留 [YYYY-MM-DD]，否则保存后叠成两层。
   * 这里覆盖真实 KEY.md 里出现过的各种标记组合。 */
  const {c}=fixture()
  const body=c.keyBodyOf
  assert.equal(typeof body,'function','keyBodyOf 应可调用')

  const cases=[
    ['[2026-11-06] [summary:摘要] 正文内容','正文内容'],
    ['[2026-11-06] 无标记的正文','无标记的正文'],
    ['[id:1a2b3c4d] [2026-11-06] [branch:main,dev] [dsh-only] [summary:摘要] 全套标记','全套标记'],
    ['[2026-11-06] [git main] [summary:摘要] 带 git 标记','带 git 标记'],
    ['没有时间戳的条目','没有时间戳的条目'],
    ['[2026-11-06] 多行\n正文第二行','多行\n正文第二行'],
  ]
  for(const [input,expected] of cases){
    assert.equal(body(input),expected,'剥离结果不对：'+input)
    assert.ok(!/^\[20\d\d-\d\d-\d\d\]/.test(body(input)),'不能残留时间戳：'+input)
  }
})
