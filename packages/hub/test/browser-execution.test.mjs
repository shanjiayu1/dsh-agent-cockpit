import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'

// Exercise the shipped browser functions, not copies of their implementation.
const source = fs.readFileSync(new URL('../../dsh-my-taskboard/client.js', import.meta.url), 'utf8')
function load(name, nextName, context) {
  const start = source.indexOf('function ' + name + '(')
  const end = source.indexOf('function ' + nextName + '(', start)
  assert.ok(start >= 0 && end > start)
  vm.createContext(context)
  const slice = source.slice(start, end)
  /* 切片引用了组件作用域里的符号。加载时不会报错（自由变量只在调用时解析），
   * 所以先把切片里出现、但上下文里没有的标识符补成 no-op，再执行。 */
  /* 只补「切片里作为自由变量出现、且上下文没提供」的名字。
   * 注意不能把属性访问（obj.prop 的 prop）当成自由变量——那会覆盖
   * 测试已经设好的状态（mode/hub/readOnly 等），让被测函数读到 no-op。 */
  /* 只补 UI 状态类符号。依赖注入点（hubFetch/buildPromptContent 等）由测试
   * 自己提供，补成 no-op 会把测试的桩覆盖掉。 */
  const injected = new Set(['hubFetch','buildPromptContent','sessionsSvc','sendToSession','memoryFetch','fetch'])
  for (const name of freeVariablesOf(slice)) {
    if (name in context || name in globalThis || injected.has(name)) continue
    vm.runInContext('var ' + name + '=function(){};', context)
  }
  vm.runInContext(slice, context)
}

/* 找出切片里的自由变量：排除关键字、属性访问（x.y 的 y）、以及
 * 对象字面量的键（{key: ...}）。只把这些补成 no-op，避免误伤测试设好的状态。 */
function freeVariablesOf(text) {
  const keywords = new Set(['var','let','const','function','return','if','else','for','while','try','catch','finally',
    'new','typeof','instanceof','in','of','this','true','false','null','undefined','async','await','throw','switch',
    'case','break','continue','default','delete','void','do','class','extends','super','yield'])
  // 去掉字符串与注释，避免把文案里的词当成标识符
  const clean = text.replace(/'(?:[^'\\]|\\.)*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
  const found = new Set()
  for (const m of clean.matchAll(/(\.)?\s*([A-Za-z_$][\w$]*)\s*(:)?/g)) {
    const [, dot, id, colon] = m
    if (dot || colon) continue          // 属性访问 或 对象键
    if (keywords.has(id)) continue
    found.add(id)
  }
  return found
}

test('readonly or rejected claim never sends an existing-session prompt', async () => {
  const events = []
  const context = {
    managedWorkspace() {},
    hubState: { mode: 'hub', readOnly: true }, inFlight: { current: {} },
    setLaunchFlag() {}, endLaunch() {}, markLaunchError() { events.push('error') },
    hubAcquireExecution() { return Promise.reject(new Error('PROJECT_BUSY')) },
    sendCardPrompt() { events.push('sent'); return Promise.resolve() }
  }
  // launchCard is followed by useEffect, rather than another named function.
  const start = source.indexOf('function launchCard(')
  const end = source.indexOf('\n      useEffect(', start)
  vm.createContext(context)
  vm.runInContext(source.slice(start, end), context)
  context.launchCard({ id: 'card', workspaceId: 'w', sessionId: 's' }, [])
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(events, ['error'])
})

test('acquire waits for claim and propagates PROJECT_BUSY, without binding or sending', async () => {
  const events = []
  const context = {
    hubState: { tasks: { card: { taskId: 't' } }, executions: {} },
    HUB_EXECUTOR: 'board:test', hubFlushWrites: () => Promise.resolve(), recordHubTask() {},
    hubFetch(url) {
      events.push(url)
      if (url.endsWith('/claim')) return Promise.reject(new Error('PROJECT_BUSY'))
      return Promise.resolve({ task: { id: 't', state: 'queued' }, requirements: [] })
    }
  }
  load('hubAcquireExecution', 'hubBindExecution', context)
  await assert.rejects(context.hubAcquireExecution({ id: 'card' }, false), /PROJECT_BUSY/)
  assert.equal(events.at(-1), '/tasks/t/claim')
  assert.equal(Object.keys(context.hubState.executions).length, 0)
})

test('session reporting cannot silently claim or swallow binding failure', async () => {
  const context = {
    hubFetch: () => Promise.resolve({ task: { assignmentSessionId: null } }),
    hubBindExecution: () => Promise.reject(new Error('NO_ACTIVE_ASSIGNMENT'))
  }
  load('hubReportSession', 'hubCreateCard', context)
  await assert.rejects(context.hubReportSession('card', { taskId: 't' }, 's'), /NO_ACTIVE_ASSIGNMENT/)
})

function sender(state) {
  let sent = 0
  const c = {
    managedNodes: [],
    hubState: state, HUB_EXECUTOR: 'board:test',
    sessionsSvc: { using: (_id, _opts, fn) => fn({ binding: { session: {
      prompt() { sent++; return Promise.resolve({ ok: true }) }
    } } }) },
    buildPromptContent: (_id, text) => Promise.resolve(text),
    hubFetch: async () => ({ task: { state: 'cancelled', fence: 1 } }),
    count: () => sent
  }
  load('sendCardPrompt', 'sendManagedFollow', c)
  return c
}

test('central prompt gate rejects readonly, unowned and revoked sessions', async () => {
  const ro = sender({ mode: 'hub', readOnly: true, executions: {} })
  await assert.rejects(ro.sendCardPrompt('s', 'work', []), /只读/)
  assert.equal(ro.count(), 0)
  const unowned = sender({ mode: 'hub', readOnly: false, executions: {} })
  await assert.rejects(unowned.sendCardPrompt('s', 'work', []), /执行许可/)
  assert.equal(unowned.count(), 0)
  const revoked = sender({ mode: 'hub', readOnly: false, executions: {
    card: { task: { id: 't', fence: 1 }, sessionId: 's' }
  } })
  await assert.rejects(revoked.sendCardPrompt('s', 'work', []), /许可已失效/)
  assert.equal(revoked.count(), 0)
})

test('managed send acknowledges the requirement version; requirements never enter the prompt body', async () => {
  const c = sender({ mode: 'hub', readOnly: false, executions: {
    card: { task: { id: 't', fence: 1 }, assignment: { id: 'a' }, sessionId: 's' }
  } })
  const requests = []
  c.hubFetch = async (url, options) => {
    requests.push({ url, options })
    return { task: { state: 'running', fence: 1, lease: { owner: 'board:test' }, requirementVersion: 2 },
      requirements: [{ version: 2, text: 'exclude withdrawn samples' }] }
  }
  await c.sendCardPrompt('s', 'work', [])
  assert.equal(c.count(), 1)
  /* sendCardPrompt 只负责执行许可与版本确认；需求正文由 buildPromptContent
   * 另行组装，不能混进用户的要求正文里（见实现里那句注释：
   * 「需求版本只用于执行确认，不写进用户的要求正文」）。 */
  assert.equal(requests.at(-1).url, '/tasks/t/acknowledge')
  assert.equal(requests.at(-1).options.body.requirementVersion, 2)
  assert.equal(requests.at(-1).options.body.fence, 1)
  assert.equal(requests.at(-1).options.body.actor, 'board:test')
})

test('legacy prompt path is unchanged; refused transport never acknowledges requirements', async () => {
  const legacy = sender({ mode: 'legacy' })
  await legacy.sendCardPrompt('s', 'work', [])
  assert.equal(legacy.count(), 1)
  const c = sender({ mode: 'hub', readOnly: false, executions: {
    card: { task: { id: 't', fence: 1 }, assignment: { id: 'a' }, sessionId: 's' }
  } })
  const requests = []
  c.hubFetch = async url => {
    requests.push(url)
    return { task: { state: 'running', fence: 1, lease: { owner: 'board:test' }, requirementVersion: 1 }, requirements: [] }
  }
  c.sessionsSvc = { using: () => Promise.resolve({ ok: false, error: { message: 'delivery refused' } }) }
  await assert.rejects(c.sendCardPrompt('s', 'work', []), /delivery refused/)
  assert.ok(!requests.some(url => url.endsWith('/acknowledge')))
})

test('existing-session launch executes claim before model preparation and prompt', async () => {
  const events = []
  const c = {
    managedWorkspace() {},
    hubState: { mode: 'hub', tasks: { card: { taskId: 't' } }, executions: {} },
    HUB_EXECUTOR: 'board:test', hubFlushWrites: () => Promise.resolve(), recordHubTask() {},
    inFlight: { current: {} }, setLaunchFlag() {}, buildPrompt: () => 'work',
    commit() {}, endLaunch() {}, markLaunchError(_id, error) { throw error },
    prepareLaunch() { events.push('prepare'); return Promise.resolve() },
    sendCardPrompt() { events.push('send'); return Promise.resolve() },
    hubFetch(url) {
      if (url.endsWith('/claim')) {
        events.push('claim')
        return Promise.resolve({ task: { id: 't', state: 'running', fence: 1 }, assignment: { id: 'a' } })
      }
      return Promise.resolve({ task: { id: 't', state: 'queued' }, requirements: [] })
    }
  }
  load('hubAcquireExecution', 'hubBindExecution', c)
  const start = source.indexOf('function launchCard(')
  const end = source.indexOf('\n      useEffect(', start)
  vm.runInContext(source.slice(start, end), c)
  c.launchCard({ id: 'card', workspaceId: 'w', sessionId: 's' }, [])
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(events, ['claim', 'prepare', 'send'])
})

test('followup uses direct session queue regardless of the execution owner after reload', async () => {
  for (const owner of ['board:test', 'board:other-window']) {
    const events = []
    const context = {
      Date, hubState: { tasks: { card: { taskId: 't' } }, executions: {} },
      HUB_EXECUTOR: 'board:test', hubFlushWrites: () => Promise.resolve(), recordHubTask() {},
      hubFetch: async url => {
        events.push(url)
        return { task: { id: 't', state: 'running', fence: 4, lease: { owner, expiresAt: Date.now() + 60000 } },
          assignment: { id: 'a', state: 'running', owner, fence: 4, sessionId: 's' }, requirements: [] }
      }
    }
    load('hubAcquireExecution', 'hubBindExecution', context)
    const execution = await context.hubAcquireExecution({ id: 'card', sessionId: 's' }, true)
    assert.equal(execution.sessionId, 's')
    assert.equal(execution.assignment, null)
    assert.equal(execution.direct, true)
    assert.equal(execution.reused, true)
    assert.deepEqual(events, ['/tasks/t'])
  }
})

test('idle or busy existing-session followup never calls enqueue, claim, release or verify', async () => {
  for (const state of ['queued', 'running', 'review', 'idle']) {
    const requests = []
    const c = { hubState: { tasks: { card: { taskId: 't' } }, executions: {} },
      HUB_EXECUTOR: 'board:test', hubFlushWrites: async () => {},
      hubFetch: async url => { requests.push(url); return { task: { id: 't', state, assignmentSessionId: 's', lease: null }, requirements: [] } }
    }
    load('hubAcquireExecution', 'hubBindExecution', c)
    const result = await c.hubAcquireExecution({ id: 'card', sessionId: 's' }, true)
    assert.equal(result.direct, true)
    assert.deepEqual(requests, ['/tasks/t'])
  }
})

test('direct followup sends original content with queue mode and only records a receipt, even with no execution lease', async () => {
  const c = sender({ mode: 'hub', readOnly: false, executions: {
    card: { task: { id: 't' }, sessionId: 's', direct: true }
  } })
  const requests = [], messages = []
  c.hubFetch = async (url, options) => {
    requests.push({ url, options })
    return { task: { id: 't', state: 'queued', assignmentSessionId: 's' },
      requirements: [{ version: 2, text: 'continue' }, { version: 3, text: 'other later request' }] }
  }
  c.sessionsSvc.using = (_sid, _options, fn) => fn({ binding: { session: {
    prompt(content, mode) { messages.push({ content, mode }); return Promise.resolve({ ok: true }) }
  } } })
  await c.sendCardPrompt('s', 'continue', [])
  assert.equal(messages[0].mode, 'queue')
  assert.equal(messages[0].content, 'continue')
  assert.equal(requests.at(-1).url, '/tasks/t/delivery-receipt')
  assert.equal(requests.at(-1).options.body.requirementVersion, 2)
  assert.ok(!requests.some(r => /claim|enqueue|release|heartbeat|verify|acknowledge/.test(r.url)))
})

test('preparing attachments cannot send a prompt after the execution was reclaimed', async () => {
  const c = sender({ mode: 'hub', readOnly: false, executions: {
    card: { task: { id: 't', fence: 1 }, assignment: { id: 'a' }, sessionId: 's' }
  } })
  let reclaimed = false
  c.hubFetch = async () => ({ task: reclaimed ? { state: 'idle', fence: 1 } :
    { state: 'running', fence: 1, lease: { owner: 'board:test' }, requirementVersion: 1 }, requirements: [] })
  c.buildPromptContent = async () => { reclaimed = true; return 'prepared image' }
  await assert.rejects(c.sendCardPrompt('s', 'continue', []), /准备附件期间执行轮次已结束/)
  assert.equal(c.count(), 0)
})

test('followup cannot reuse a running assignment belonging to a different session', async () => {
  const context = {
    Date, hubState: { tasks: { card: { taskId: 't' } }, executions: {} },
    HUB_EXECUTOR: 'board:test', hubFlushWrites: () => Promise.resolve(),
    hubFetch: async () => ({ task: { state: 'running', fence: 1, lease: { owner: 'other', expiresAt: Date.now() + 60000 } },
      assignment: { id: 'a', state: 'running', owner: 'other', fence: 1, sessionId: 'wrong-session' } })
  }
  load('hubAcquireExecution', 'hubBindExecution', context)
  await assert.rejects(context.hubAcquireExecution({ id: 'card', sessionId: 's' }, true), /关联会话已变更/)
  assert.equal(Object.keys(context.hubState.executions).length, 0)
})

test('followup reuses current assignment without rebinding it', async () => {
  const events = []
  const context = { managedWorkspace() {}, hubState: { mode: 'hub' },
    hubAcquireExecution: async () => ({ reused: true, foreign: true }),
    hubBindExecution: async () => { events.push('bind') },
    sendCardPrompt: async () => { events.push('prompt') } }
  load('sendManagedFollow', 'withTimeout', context)
  await context.sendManagedFollow({ sessionId: 's' }, 'continue', [])
  assert.deepEqual(events, ['prompt'])
})

test('foreign execution acknowledges the delivered version using its existing owner; ack failure does not request a duplicate send', async () => {
  const c = sender({ mode: 'hub', readOnly: false, executions: {
    card: { task: { id: 't', fence: 4 }, assignment: { id: 'a' }, sessionId: 's', foreign: true }
  } })
  let acknowledgement
  c.hubFetch = async (url, options) => {
    if (url.endsWith('/acknowledge')) { acknowledgement = options.body; throw new Error('network down') }
    return { task: { state: 'running', fence: 4, lease: { owner: 'board:existing' }, requirementVersion: 3 }, requirements: [] }
  }
  const result = await c.sendCardPrompt('s', 'continue', [])
  assert.equal(c.count(), 1)
  assert.equal(acknowledgement.actor, 'board:existing')
  assert.equal(acknowledgement.requirementVersion, 3)
  assert.match(result.warning, /请勿重复发送/)
})

test('brain retry keeps the saved requirement request ID and preserves the draft on PROJECT_BUSY', async () => {
  const keys = [], notices = [], drafts = []
  const c = { Date, Math, brainFollowDraft: 'continue analysis', brainPickSession: 's', brainFollowSending: false,
    pendingFor: () => [], setBrainFollowSending() {}, setBrainFollowNotice: value => notices.push(value),
    setBrainFollowDraft: value => drafts.push(value), clearPendingFiles() {},
    brainFollowAttempt: { current: null }, brainFollowSelection: { current: 's' },
    hubState: { mode: 'hub' }, findCardBySession: () => ({ id: 'card', sessionId: 's' }),
    hubSaveBrainFollow: async (_card, _text, key) => { keys.push(key) },
    sendManagedFollow: async () => { const error = new Error('PROJECT_BUSY'); error.code = 'PROJECT_BUSY'; throw error }
  }
  const start = source.indexOf('var submitBrainFollow = function ()')
  const end = source.indexOf('var brainFiles =', start)
  vm.createContext(c)
  vm.runInContext(source.slice(start, end), c)
  c.submitBrainFollow()
  await new Promise(resolve => setImmediate(resolve))
  c.submitBrainFollow()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  assert.equal(drafts.length, 0)
  assert.match(notices.at(-1), /要求已保存，尚未投递/)
})
