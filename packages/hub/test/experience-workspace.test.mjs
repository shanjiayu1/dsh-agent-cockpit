import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { openHubDb } from '../lib/db.js'
import { WorkspaceManager } from '../lib/workspaces.js'
import { ExperienceManager, digestEvents, isAcpSession } from '../lib/experience.js'

/**
 * 工作区维度提炼的测试：母工作区 parent 下挂 child 与 sibling。
 *
 * 原料规则（2026-11-17 最终形态）：
 *   ① 只用本工作区自己的日志 + 会话，不含子工作区；
 *   ② 日志读全文；
 *   ③ 会话只读 ACP 模式的（原生会话自己会写日志）。
 */

const childContent = '子工作区结论：看板卡片拖拽要按 column 分桶，不能只改 state。'
const parentContent = '跨子项目通用：改插件源码后必须重启 DSH 宿主才生效。'

/** ACP 会话的标志：第一条 system/message 写着 Agent Client Protocol。 */
const ACP_SYSTEM = {
  type: 'system/message',
  data: { message: { content: [{ type: 'text', text: "This session's conversation is served by an external ACP agent over the Agent Client Protocol. The harness provides no tools and no context of its own." }] } }
}
/** 原生会话的标志：普通 system 提示，没有 ACP 字样。 */
const NATIVE_SYSTEM = {
  type: 'system/message',
  data: { message: { content: [{ type: 'text', text: 'You are an AI agent powered by DeepSeek Harness.' }] } }
}

function eventStream(events) {
  return {
    async open(sessionId) {
      const found = events[sessionId]
      if (!found) throw new Error('ENOENT')
      return {
        async read() { return { events: found, updatedAt: found.updatedAt || 0 } },
        async close() {}
      }
    }
  }
}

async function fixture(t, { events = {}, extract, logs = {}, keys = {} } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-exp-ws-test-'))
  const db = openHubDb()
  const native = ['parent', 'child', 'sibling'].map((id) => {
    const dir = path.join(home, id)
    fs.mkdirSync(dir)
    return { id, title: id, path: dir, sessionIds: [] }
  })
  const workspaces = new WorkspaceManager({
    db, home, logger: { warn() {} },
    registry: { list: () => native, get: (id) => native.find((w) => w.id === id) }
  })
  await workspaces.sync()
  await workspaces.setParent('child', 'parent', 1)
  await workspaces.setParent('sibling', 'parent', 1)

  // 项目日志：工作区提炼的原料之一。memory_dir_name 由 sync 生成，
  // 所以先建好节点再按目录写 MEMORY.md / KEY.md。
  for (const [wsId, text] of Object.entries(logs)) {
    const row = workspaces.row(wsId)
    const dir = path.join(home, 'memories', 'projects', row.memory_dir_name)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'MEMORY.md'), text, 'utf8')
  }
  // 子工作区已有的 KEY：母级提炼要把它当原料读进来
  for (const [wsId, text] of Object.entries(keys)) {
    const row = workspaces.row(wsId)
    const dir = path.join(home, 'memories', 'projects', row.memory_dir_name)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'KEY.md'), text, 'utf8')
  }

  const ctx = { get: (key) => (key === 'sessionPersistence' ? eventStream(events) : undefined) }
  const manager = new ExperienceManager({
    db, home, ctx, logger: { warn() {} },
    extract: extract || (async (_ctx, input) => ({ proposals: [
      {
        targetWorkspaceId: 'parent',
        content: parentContent,
        applicability: '任何 DSH 插件开发都适用。',
        reason: '跨子项目复用',
        evidence: [{ sourceId: input.sources[0].id, quote: input.sources[0].text.slice(0, 60) }]
      }
    ] }))
  })

  t.after(async () => {
    await manager.close()
    await workspaces.close()
    db.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  return { home, db, workspaces, manager }
}

const sampleEvents = [
  { type: 'user/message', data: { content: [{ type: 'text', text: '拖拽卡片后状态不对，帮我看下' }] } },
  { type: 'tool/call', data: { name: 'dsh_ntr__acp_tool_call', arguments: 'rg --files' } },
  { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '已定位：按 column 分桶而非只改 state。' }] } } }
]

test('digestEvents 只取对话，跳过 tool 调用', () => {
  const digest = digestEvents(sampleEvents, 1000)
  assert.ok(digest.includes('拖拽卡片后状态不对'))
  assert.ok(digest.includes('按 column 分桶'))
  assert.ok(!digest.includes('rg --files'), 'ACP 的 shell 命令不该进入摘要')
})

test('digestEvents 尊重字符上限，首尾各半', () => {
  const long = Array.from({ length: 40 }, (_, i) => ({
    type: 'assistant/message',
    data: { message: { content: [{ type: 'text', text: `第${i}段结论`.padEnd(60, 'x') }] } }
  }))
  const digest = digestEvents(long, 200)
  assert.ok(digest.length <= 220, '上限之外只多一个省略标记')
  assert.ok(digest.includes('第0段'), '开头是原始诉求，不能丢')
  assert.ok(digest.includes('第39段'), '结尾是最终结论，不能丢')
  assert.ok(!digest.includes('第20段'), '中间过程可以丢')
})

test('母工作区提炼读整棵子树的日志，用来归纳子级共同点', async (t) => {
  const f = await fixture(t, {
    logs: {
      parent: '母工作区的日志：跨项目通用结论。',
      child: childContent,
      sibling: '兄弟工作区的日志：跨工作区结论。'
    }
  })

  let captured = null
  f.manager.extract = async (_ctx, input) => {
    captured = input
    return { proposals: [{
      targetWorkspaceId: 'parent', content: parentContent, applicability: '通用',
      reason: '跨子项目',
      evidence: [{ sourceId: input.sources[0].id, quote: input.sources[0].text.slice(0, 40) }]
    }] }
  }

  const job = f.manager.enqueueWorkspace('parent', 'manual')
  assert.equal(job.scope, 'workspace')
  assert.equal(job.workspace_id, 'parent')

  await f.manager.tick()

  // 核心断言：母级能读到所有子工作区的日志（归纳共同点的原料）
  const logSources = captured.sources.filter((s) => s.id.startsWith('project-log:'))
  assert.equal(logSources.length, 3, '母级 + 两个子工作区的日志都要读到')
  assert.ok(logSources.some((s) => s.text.includes('母工作区的日志')))
  assert.ok(logSources.some((s) => s.text.includes(childContent)), '子工作区日志要进来')
  assert.ok(logSources.some((s) => s.text.includes('兄弟工作区的日志')), '兄弟工作区日志也要进来')

  // subtree 必须带 memoryDirName，否则模型无法把日志 id 对应到工作区
  const childNode = captured.subtree.find((n) => n.workspaceId === 'child')
  assert.ok(childNode, 'subtree 要列出子工作区')
  assert.ok(childNode.memoryDirName, 'subtree 要带目录名，模型才能对上 project-log 的 id')

  const self = captured.targets.find((n) => n.workspaceId === 'parent')
  assert.equal(self.level, 'self', '母工作区自己也要是可选目标')
})

test('日志超过旧上限时按全文入料，不做尾部截断', async (t) => {
  // 造一份 20000 字的日志：旧实现只取尾部 8000 字，会丢掉开头
  const head = '[2026-11-04 17:01] 最早的记忆：profile 名是 desktop。'
  const filler = '中间条目。'.repeat(4000)
  const tail = '最后一条：收尾结论。'
  const f = await fixture(t, { logs: { child: head + filler + tail } })

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }
  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const log = captured.sources.find((s) => s.id.startsWith('project-log:'))
  assert.ok(log, '应当有日志来源')
  assert.ok(log.text.includes(head), '最早的记忆不能被截掉')
  assert.ok(log.text.includes(tail), '最后一条也要在')
})

test('子工作区提炼时，母级出现在 targets 里且标记为 parent', async (t) => {
  const f = await fixture(t, { logs: { child: childContent } })

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }
  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const selfNode = captured.targets.find((n) => n.workspaceId === 'child')
  const parentNode = captured.targets.find((n) => n.workspaceId === 'parent')
  assert.equal(selfNode.level, 'self')
  assert.equal(parentNode.level, 'parent', '母工作区必须作为建议目标出现')
  // 兄弟工作区不该混进来：提炼的是「这一支」，不是整个项目
  assert.equal(captured.targets.some((n) => n.workspaceId === 'sibling'), false)
})

test('同一份原料重复点提炼不重复排队', async (t) => {
  const f = await fixture(t, { logs: { child: childContent } })
  f.manager.extract = async () => ({ proposals: [] })

  const first = f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()
  const second = f.manager.enqueueWorkspace('child', 'manual')
  assert.equal(second.job_id, first.job_id, '原料没变应复用同一个 job')
})

test('日志内容变化后签名变化，会重新提炼', async (t) => {
  const f = await fixture(t, { logs: { child: childContent } })
  f.manager.extract = async () => ({ proposals: [] })

  const first = f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  // 改写日志：原料变了，签名必须跟着变（否则会错误复用旧结果）
  const row = f.workspaces.row('child')
  const file = path.join(f.home, 'memories', 'projects', row.memory_dir_name, 'MEMORY.md')
  fs.writeFileSync(file, childContent + '\n§\n新增一条结论。', 'utf8')

  const second = f.manager.enqueueWorkspace('child', 'manual')
  assert.notEqual(second.job_id, first.job_id, '日志变了就该重新提炼')
})

test('没有日志也没有 ACP 会话时，提炼明确报错', async (t) => {
  const f = await fixture(t, {})  // 三个工作区都没有 MEMORY.md，也没有 ACP 会话

  f.manager.extract = async () => { throw new Error('不该走到模型调用') }
  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const job = f.db.prepare('SELECT * FROM experience_jobs WHERE scope=?').get('workspace')
  assert.equal(job.state, 'failed', '空原料应当失败，而不是静默产出空结果')
  assert.match(job.error, /没有项目日志/)
})

test('isAcpSession 只认 Agent Client Protocol 标记', () => {
  assert.equal(isAcpSession([ACP_SYSTEM, ...sampleEvents]), true)
  assert.equal(isAcpSession([NATIVE_SYSTEM, ...sampleEvents]), false)
  assert.equal(isAcpSession([]), false)
})

test('本工作区的 ACP 会话进原料，原生会话不进', async (t) => {
  const f = await fixture(t, {
    events: {
      'session-acp': [ACP_SYSTEM, ...sampleEvents],
      'session-native': [NATIVE_SYSTEM, ...sampleEvents]
    }
  })
  // 两个会话都挂到 child 上
  f.db.prepare('UPDATE workspace_nodes SET session_ids=? WHERE workspace_id=?')
    .run(JSON.stringify(['session-acp', 'session-native']), 'child')

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }
  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const acpSources = captured.sources.filter((s) => s.id.startsWith('acp-session:'))
  assert.equal(acpSources.length, 1, '只读 ACP 会话')
  assert.equal(acpSources[0].id, 'acp-session:session-acp')
  assert.ok(acpSources[0].text.includes('拖拽卡片后状态不对'), 'ACP 会话的对话要进来')
  assert.equal(captured.sources.some((s) => s.id.includes('session-native')), false, '原生会话不进原料')
  assert.deepEqual(captured.sessions, ['session-acp'], '来源行只记 ACP 会话')
})

test('母级提炼把各子工作区已有的 KEY 也读进原料', async (t) => {
  const childKey = '子工作区 dsh-my-taskboard 的长期规则：改插件源码后必须重启 DSH。'
  const siblingKey = '兄弟工作区的长期规则：插件 UI 一律用 h() 函数手写，不用 JSX。'
  const f = await fixture(t, {
    logs: { parent: '母级日志。', child: childContent },
    keys: { child: childKey, sibling: siblingKey }
  })

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }
  f.manager.enqueueWorkspace('parent', 'manual')
  await f.manager.tick()

  // 核心断言：两个子工作区的 KEY 都作为独立原料进来
  const keySources = captured.sources.filter((s) => s.id.startsWith('project-key:'))
  assert.equal(keySources.length, 2, '两个子工作区的 KEY 都要读到')
  assert.ok(keySources.some((s) => s.text.includes('必须重启 DSH')), '子级 KEY 内容要进来')
  assert.ok(keySources.some((s) => s.text.includes('不用 JSX')), '兄弟工作区 KEY 内容要进来')

  // 本工作区自己的 KEY 不进 sources（它已经在 targets 的 self 项里，重复入料无意义）
  const parentDir = f.manager.node('parent').memory_dir_name
  assert.equal(keySources.some((s) => s.id === 'project-key:' + parentDir), false,
    '本工作区 KEY 不作为 project-key 原料，避免与 targets.self.key 重复')
})

test('子工作区 KEY 变化后签名变化，母级会重新提炼', async (t) => {
  const f = await fixture(t, { logs: { parent: '母级日志。' }, keys: { child: '旧规则。' } })
  f.manager.extract = async () => ({ proposals: [] })

  const job1 = f.manager.enqueueWorkspace('parent', 'manual')
  await f.manager.tick()

  // 改子工作区 KEY
  const childDir = f.manager.node('child').memory_dir_name
  const keyFile = path.join(f.home, 'memories', 'projects', childDir, 'KEY.md')
  fs.writeFileSync(keyFile, '新的规则，和旧的不一样。', 'utf8')

  const job2 = f.manager.enqueueWorkspace('parent', 'manual')
  assert.notEqual(job2.job_id, job1.job_id, '子级 KEY 变了要重新排队，不能复用旧结果')
})

test('摘录只差 Markdown 标记时仍能核实，不再整批失败', async (t) => {
  // 真实事故：原料里是「refreshExecutionLeases` 只做续租」，模型抄成
  // 「refreshExecutionLeases 只做续租」——少一个反引号。旧逻辑用 includes()
  // 精确匹配，一条不过就抛异常，3 条候选全丢。
  const log = '`refreshExecutionLeases` 只做续租，**不会**因为会话空闲就自动结束任务。'
  const f = await fixture(t, { logs: { child: log } })
  f.manager.extract = async () => ({ proposals: [{
    targetWorkspaceId: 'child',
    content: 'refreshExecutionLeases 只做续租，不因会话空闲自动结束任务。',
    applicability: '适用于本项目执行租约。',
    reason: '本工作区的租约语义。',
    evidence: [{ sourceId: 'project-log:' + f.manager.node('child').memory_dir_name,
      quote: 'refreshExecutionLeases 只做续租，不会因为会话空闲就自动结束任务。' }]
  }] })

  const job = f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()
  const row = f.manager.list().jobs.find((j) => j.job_id === job.job_id)
  assert.equal(row.state, 'done', '只差 Markdown 标记不该判失败')
  assert.equal(f.manager.list().proposals.length, 1)
})

test('编造的摘录仍然被拦下（容错不等于放水）', async (t) => {
  const f = await fixture(t, { logs: { child: '日志里只有这一段话，别的内容没有。' } })
  f.manager.extract = async () => ({ proposals: [{
    targetWorkspaceId: 'child',
    content: '一条编造的内容。',
    applicability: '适用范围。',
    reason: '理由。',
    evidence: [{ sourceId: 'project-log:' + f.manager.node('child').memory_dir_name,
      quote: '这段话在日志里根本不存在，纯属编造出来的摘录内容。' }]
  }] })

  const job = f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()
  const row = f.manager.list().jobs.find((j) => j.job_id === job.job_id)
  assert.equal(row.state, 'failed')
  assert.match(row.error, /无法在资料中核实/)
})

test('一条候选不合格时只丢这条，其余照常入库', async (t) => {
  const log = '好的摘录：改插件源码后必须重启 DSH 才生效。'
  const f = await fixture(t, { logs: { child: log } })
  f.manager.extract = async () => ({ proposals: [
    { targetWorkspaceId: 'child', content: '改插件源码后必须重启 DSH 才生效。',
      applicability: '适用于所有 DSH 插件开发。', reason: '本工作区实测结论。',
      evidence: [{ sourceId: 'project-log:' + f.manager.node('child').memory_dir_name,
        quote: '改插件源码后必须重启 DSH 才生效' }] },
    { targetWorkspaceId: 'child', content: '一条编造的候选。',
      applicability: '适用范围。', reason: '理由。',
      evidence: [{ sourceId: 'project-log:' + f.manager.node('child').memory_dir_name,
        quote: '这条摘录完全是编造的，日志里没有这样的句子。' }] }
  ] })

  const job = f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()
  const row = f.manager.list().jobs.find((j) => j.job_id === job.job_id)
  assert.equal(row.state, 'done', '有一条合格就该算成功')
  assert.equal(f.manager.list().proposals.length, 1, '合格的那条要入库')
  // 丢弃记录留在 output 里（error 会被成功收尾清空；list() 不返回 output，直接查库）
  const archived = JSON.parse(f.db.prepare('SELECT output FROM experience_jobs WHERE job_id=?').get(job.job_id).output || '{}')
  assert.equal(archived.dropped?.length, 1, 'job 的 output 要留下被丢弃的候选')
  assert.match(archived.dropped[0].error, /无法在资料中核实/)
})

test('模型主动返回空数组算正常结果，不是失败', async (t) => {
  const f = await fixture(t, { logs: { child: '一些普通日志。' } })
  f.manager.extract = async () => ({ proposals: [] })
  const job = f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()
  const row = f.manager.list().jobs.find((j) => j.job_id === job.job_id)
  assert.equal(row.state, 'done', '「没有值得提炼的」是正常结论，不该标失败')
})

test('本工作区没有日志时，从它自己的会话回收当年写进 memory 的条目', async (t) => {
  // 真实场景：dsh-r 的 3 个会话是从母级拖过来的，claim 改了但 cwd 没变，
  // memory 当年按 cwd 写进了母级日志，dsh-r 自己的日志是空的。点提炼会
  // 报「没有原料」，而那些内容其实还在会话历史里。
  const sid = 'session-recover-1'
  const events = {
    [sid]: [
      { type: 'user/message', data: { content: [{ type: 'text', text: '优化折叠' }] } },
      { type: 'tool/call', data: { name: 'memory', arguments: JSON.stringify({
        action: 'add', target: 'project', content: '折叠必须走显示层视图加双向偏移映射。'
      }) } },
      { type: 'tool/call', data: { name: 'memory', arguments: JSON.stringify({
        action: 'add', target: 'key', content: '改插件源码后必须重启 DSH 才生效。'
      }) } }
    ]
  }
  // 不写 logs：本工作区日志为空
  const f = await fixture(t, { events })
  f.workspaces.setSessions?.('child', [sid])

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }
  // 直接把会话挂到 child 上（fixture 的 workspaces 用 sessionIds 建节点）
  f.db.prepare('UPDATE workspace_nodes SET session_ids=? WHERE workspace_id=?').run(JSON.stringify([sid]), 'child')
  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const recovered = captured.sources.filter((s) => s.id.startsWith('session-memory:'))
  assert.equal(recovered.length, 1, '要能从会话里回收 memory 条目')
  assert.ok(recovered[0].text.includes('双向偏移映射'), 'project 轨道的内容要捞回来')
  assert.ok(recovered[0].text.includes('必须重启 DSH'), 'key 轨道的内容也要捞回来')
  assert.match(recovered[0].text, /\[key\]/, '要标出原轨道，模型才知道哪条是长期规则')
})

test('批量 entries 写法的 memory 调用也要能回收', async (t) => {
  // 实测 74f6ecb5 的 3 次调用全是 {action:'add', entries:[{target,content}]}，
  // 只认单条 {target,content} 会一条都捞不到。
  const sid = 'session-recover-2'
  const events = {
    [sid]: [
      { type: 'tool/call', data: { name: 'memory', arguments: JSON.stringify({
        action: 'add',
        entries: [
          { target: 'daily', content: '第一条：当天做完了什么。' },
          { target: 'project', content: '第二条：项目约定写这里。' }
        ]
      }) } }
    ]
  }
  const f = await fixture(t, { events })
  f.db.prepare('UPDATE workspace_nodes SET session_ids=? WHERE workspace_id=?').run(JSON.stringify([sid]), 'child')

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }
  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const recovered = captured.sources.filter((s) => s.id.startsWith('session-memory:'))
  assert.equal(recovered.length, 1)
  assert.ok(recovered[0].text.includes('当天做完了什么'), 'entries 里的 daily 要捞回来')
  assert.ok(recovered[0].text.includes('项目约定写这里'), 'entries 里的 project 要捞回来')
})

test('本工作区有日志时不重复回收会话记忆（避免重复入料）', async (t) => {
  const sid = 'session-recover-3'
  const events = {
    [sid]: [
      { type: 'tool/call', data: { name: 'memory', arguments: JSON.stringify({
        action: 'add', target: 'project', content: '这条已经在日志里了。'
      }) } }
    ]
  }
  // 有日志 → 不该再读会话
  const f = await fixture(t, { events, logs: { child: '本工作区自己的日志内容。' } })
  f.db.prepare('UPDATE workspace_nodes SET session_ids=? WHERE workspace_id=?').run(JSON.stringify([sid]), 'child')

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }
  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  assert.equal(captured.sources.filter((s) => s.id.startsWith('session-memory:')).length, 0,
    '有日志时不该再读会话，否则与日志重复入料')
})

test('keyOf 返回工作区已确认的 KEY 条目，按 § 拆开', async (t) => {
  // 面板里替代掉三个摆设控件后，用户看到的就是这些条目。
  const f = await fixture(t, { keys: { child: '第一条规则。\n§\n第二条规则。\n§\n第三条规则。' } })
  const r = f.manager.keyOf('child')
  assert.equal(r.entries.length, 3, '要按 § 拆成 3 条')
  assert.equal(r.entries[0], '第一条规则。')
  assert.equal(r.entries[2], '第三条规则。')
  assert.ok(r.chars > 0, '要统计字数')
  assert.equal(r.title, 'child', '要带上工作区标题，面板直接显示')
})

test('keyOf 对没有 KEY 的工作区返回空数组而不是抛错', async (t) => {
  // 新工作区还没提炼过，面板要能正常显示「还没有」，不能把整个面板打挂。
  const f = await fixture(t, {})
  const r = f.manager.keyOf('child')
  assert.deepEqual(r.entries, [])
  assert.equal(r.chars, 0)
  assert.equal(r.updatedAt, 0, '文件不存在时 mtime 记 0')
})

test('keyOf 对未登记的工作区仍然报错（不是静默空结果）', async (t) => {
  // 与上面区分：工作区根本不存在是调用方写错了，要报出来。
  const f = await fixture(t, {})
  assert.throws(() => f.manager.keyOf('不存在的id'), /工作区|WORKSPACE/)
})

test('子工作区的 ACP 会话不会混进母级提炼（日志会，会话不会）', async (t) => {
  const f = await fixture(t, {
    events: { 'session-child': [ACP_SYSTEM, ...sampleEvents] },
    logs: { parent: '母工作区自己的日志。', child: childContent }
  })
  f.db.prepare('UPDATE workspace_nodes SET session_ids=? WHERE workspace_id=?')
    .run(JSON.stringify(['session-child']), 'child')

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }
  f.manager.enqueueWorkspace('parent', 'manual')
  await f.manager.tick()

  assert.equal(captured.sources.some((s) => s.id.startsWith('acp-session:')), false, '母级不读子级的 ACP 会话')
  // 但子级日志要读：母级归纳共同点靠它
  assert.equal(captured.sources.filter((s) => s.id.startsWith('project-log:')).length, 2, '母级 + 子级日志')
  assert.ok(captured.sources.some((s) => s.text.includes(childContent)))
})

test('母级提炼能把子项目专属的结论推给子工作区（targets 含 level=sub）', async (t) => {
  const f = await fixture(t, { logs: { parent: '母级日志。', child: childContent } })

  let captured = null
  f.manager.extract = async (_ctx, input) => {
    captured = input
    return { proposals: [{
      targetWorkspaceId: 'child',           // 模型判定这条属于子项目
      content: parentContent, applicability: '仅本插件',
      reason: '子项目专属',
      evidence: [{ sourceId: 'project-log:' + f.manager.node('child').memory_dir_name,
        quote: childContent.slice(0, 40) }]
    }] }
  }

  f.manager.enqueueWorkspace('parent', 'manual')
  await f.manager.tick()

  // 子工作区必须出现在 targets 里，否则模型只能勉强推母级或丢掉
  const childTarget = captured.targets.find((n) => n.workspaceId === 'child')
  assert.ok(childTarget, '子工作区要能作为目标')
  assert.equal(childTarget.level, 'sub', '子工作区标记为 sub')
  assert.equal(captured.targets.find((n) => n.workspaceId === 'parent').level, 'self')

  // 关键：不能因为投了子工作区就整批失败
  const job = f.manager.list().jobs[0]
  assert.equal(job.state, 'done', '投给子工作区不应导致 job 失败')
  const proposal = f.manager.list().proposals[0]
  assert.equal(proposal.target_workspace_id, 'child', '候选目标落在子工作区')
})

test('母级提炼的候选推给子工作区后，审核能写进子工作区的 KEY', async (t) => {
  const f = await fixture(t, { logs: { parent: '母级日志。', child: childContent } })

  f.manager.extract = async (_ctx, input) => ({
    proposals: [{
      targetWorkspaceId: 'child', content: parentContent, applicability: '仅本插件',
      reason: '子项目专属',
      evidence: [{ sourceId: 'project-log:' + f.manager.node('child').memory_dir_name,
        quote: childContent.slice(0, 40) }]
    }]
  })
  f.manager.enqueueWorkspace('parent', 'manual')
  await f.manager.tick()

  const proposal = f.manager.list().proposals[0]
  const childKeyFile = f.manager.keyFile(f.manager.node('child'))
  const childTarget = proposal.targets.find((n) => n.workspaceId === 'child')
  assert.ok(childTarget, '候选的可选目标里要有子工作区，否则审核时选不到')
  const r = f.manager.review(proposal.proposal_id, {
    action: 'accept', expectedRevision: proposal.revision,
    targetWorkspaceId: 'child', content: proposal.content,
    applicability: proposal.applicability,
    seenDigest: childTarget.digest, confirmRelated: true
  })
  assert.equal(r.state, 'accepted')
  const after = fs.readFileSync(childKeyFile, 'utf8')
  assert.ok(after.includes(parentContent), '内容要写进子工作区的 KEY')
  // 母级 KEY 不能被污染
  const parentKeyFile = f.manager.keyFile(f.manager.node('parent'))
  const parentAfter = fs.existsSync(parentKeyFile) ? fs.readFileSync(parentKeyFile, 'utf8') : ''
  assert.equal(parentAfter.includes(parentContent), false, '母级 KEY 不应写入子项目专属结论')
})

test('工作区提案能通过 review 写入 KEY，且来源行写工作区名', async (t) => {
  const f = await fixture(t, { logs: { child: childContent } })
  f.manager.extract = async (_ctx, input) => ({ proposals: [{
    targetWorkspaceId: 'parent', content: parentContent, applicability: '通用', reason: '跨子项目',
    evidence: [{ sourceId: input.sources[0].id, quote: input.sources[0].text.slice(0, 40) }]
  }] })

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const p = f.manager.list().proposals[0]
  assert.equal(p.state, 'pending')
  assert.equal(p.scope, 'workspace')

  const target = p.targets.find((n) => n.workspaceId === 'parent')
  const result = f.manager.review(p.proposal_id, {
    action: 'accept', expectedRevision: p.revision, targetWorkspaceId: 'parent',
    content: p.content, applicability: p.applicability, seenDigest: target.digest
  })
  assert.equal(result.state, 'accepted')

  const text = fs.readFileSync(f.manager.keyFile(f.workspaces.row('parent')), 'utf8')
  assert.ok(text.includes(parentContent))
  // 来源行写的是「提炼的起点工作区」（child），不是落盘的目标（parent）——
  // 这样回头看 KEY 才知道这条经验是哪次子工作区提炼推上来的。
  assert.ok(text.includes('来源：工作区 child'), `实际写入：${text}`)
  assert.ok(!text.includes('任务 null'), '工作区维度没有任务，不能写出「任务 null」')
})

test('不存在的目标工作区被拒绝', async (t) => {
  const f = await fixture(t, { events: {} })
  assert.throws(() => f.manager.enqueueWorkspace('no-such-workspace'), { code: 'WORKSPACE_NOT_FOUND' })
})

/* ───────────────────── 第二档：日志条目按新旧标注 ───────────────────── */

/** 造一份「日志条目」文本（§ 分隔），与记忆插件的 MEMORY.md 格式一致。 */
const logOf = (...entries) => entries.join('\n§\n')

test('首次提炼没有历史快照时，不给任何条目加【新】', async (t) => {
  const f = await fixture(t, { logs: { child: logOf('第一条结论。', '第二条结论。') } })
  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const log = captured.sources.find((s) => s.id.startsWith('project-log:'))
  assert.ok(log.text.includes('第一条结论。'))
  assert.equal(log.text.includes('【新】'), false, '没有历史基准时不该凭空标注')
})

test('第二次提炼时，只有新增条目带【新】，旧条目保留', async (t) => {
  const f = await fixture(t, { logs: { child: logOf('旧结论一。', '旧结论二。') } })
  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }

  // 第一次提炼：记下快照（此时全部是旧料）
  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  // 日志追加一条，再提炼一次
  const row = f.workspaces.row('child')
  const file = path.join(f.home, 'memories', 'projects', row.memory_dir_name, 'MEMORY.md')
  fs.writeFileSync(file, logOf('旧结论一。', '旧结论二。', '新结论三。'), 'utf8')

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const log = captured.sources.find((s) => s.id.startsWith('project-log:'))
  assert.ok(log.text.includes('【新】新结论三。'), `新增条目要带标记，实际：${log.text}`)
  assert.ok(log.text.includes('旧结论一。') && !log.text.includes('【新】旧结论一。'), '旧条目要保留且不标新')
  assert.ok(log.text.includes('旧结论二。') && !log.text.includes('【新】旧结论二。'), '旧条目要保留且不标新')
  // 全量保留：旧料不能因为「不是新的」被裁掉
  assert.ok(log.text.includes('旧结论一。') && log.text.includes('旧结论二。'), '旧料必须全量保留')
})

test('日志条目重排顺序不会被误判成全部新增', async (t) => {
  const f = await fixture(t, { logs: { child: logOf('甲结论。', '乙结论。') } })
  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const row = f.workspaces.row('child')
  const file = path.join(f.home, 'memories', 'projects', row.memory_dir_name, 'MEMORY.md')
  fs.writeFileSync(file, logOf('乙结论。', '甲结论。'), 'utf8')  // 只换顺序

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const log = captured.sources.find((s) => s.id.startsWith('project-log:'))
  assert.equal(log.text.includes('【新】'), false, '重排不是新增，不能标注')
})

test('被修改过的旧条目会被当成新增（内容变了就该重看）', async (t) => {
  const f = await fixture(t, { logs: { child: logOf('原始结论。') } })
  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const row = f.workspaces.row('child')
  const file = path.join(f.home, 'memories', 'projects', row.memory_dir_name, 'MEMORY.md')
  fs.writeFileSync(file, logOf('原始结论（已修订）。'), 'utf8')

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const log = captured.sources.find((s) => s.id.startsWith('project-log:'))
  assert.ok(log.text.includes('【新】'), '改过的条目应当标新')
})

/* ───────────────────── 第一档：去重按相似度、拒绝永久生效 ───────────────────── */

test('措辞略有差异的重复候选会被拦下（旧的全包含判断会放行）', async (t) => {
  const f = await fixture(t, {
    logs: { child: logOf('读 DSH 会话记录：会话文件位于 ~/.dsh/sessions 目录下，按编码 cwd 分目录存放。') }
  })
  // KEY 里已有同一件事，但措辞不同：读「取」vs 读「」，记「录」vs 归「档」
  fs.mkdirSync(path.dirname(f.manager.keyFile(f.workspaces.row('child'))), { recursive: true })
  fs.writeFileSync(
    f.manager.keyFile(f.workspaces.row('child')),
    '[2026-11-17] 读取 DSH 会话归档（~/.dsh/sessions 目录下，按编码 cwd 分目录存放）的完整方法。\n',
    'utf8'
  )

  f.manager.extract = async (_ctx, input) => ({ proposals: [{
    targetWorkspaceId: 'child',
    content: '读 DSH 会话记录：会话文件位于 ~/.dsh/sessions 目录下，按编码 cwd 分目录存放。',
    applicability: '通用', reason: '读会话',
    evidence: [{ sourceId: input.sources[0].id, quote: input.sources[0].text.slice(0, 40) }]
  }] })

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  assert.equal(f.manager.list().proposals.length, 0, '只差几个字的重复不该再提一遍')
})

test('被拒绝的候选永久不再重提（旧实现只查 pending/accepted）', async (t) => {
  const f = await fixture(t, { logs: { child: logOf('一条会被拒绝的结论。') } })
  const content = '这条结论用户不认可，应当永久不再提。'

  f.manager.extract = async (_ctx, input) => ({ proposals: [{
    targetWorkspaceId: 'child', content, applicability: '通用', reason: '测试',
    evidence: [{ sourceId: input.sources[0].id, quote: input.sources[0].text.slice(0, 40) }]
  }] })

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()
  const first = f.manager.list().proposals
  assert.equal(first.length, 1)
  assert.equal(first[0].state, 'pending')

  // 用户拒绝
  f.manager.review(first[0].proposal_id, {
    action: 'reject', expectedRevision: first[0].revision, reason: '不需要'
  })

  // 再提炼一次，模型又提了同一条
  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const after = f.manager.list().proposals
  assert.equal(after.length, 1, '拒绝后不该再产生新候选')
  assert.equal(after[0].state, 'rejected', '原有的拒绝记录还在')
})

test('真正无关的候选不会被相似度误杀', async (t) => {
  const f = await fixture(t, { logs: { child: logOf('完全无关的一条结论。') } })
  fs.mkdirSync(path.dirname(f.manager.keyFile(f.workspaces.row('child'))), { recursive: true })
  fs.writeFileSync(
    f.manager.keyFile(f.workspaces.row('child')),
    '[2026-11-17] DSH 插件往 shell.overlay 挂悬浮 UI 时的硬约束：容器不保证有尺寸。\n',
    'utf8'
  )

  f.manager.extract = async (_ctx, input) => ({ proposals: [{
    targetWorkspaceId: 'child',
    content: '经验提炼的摘录校验要用归一化比对，避免排版字符差异导致整批失败。',
    applicability: '通用', reason: '无关结论',
    evidence: [{ sourceId: input.sources[0].id, quote: input.sources[0].text.slice(0, 40) }]
  }] })

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  assert.equal(f.manager.list().proposals.length, 1, '无关的候选要能正常入库')
})

/* ───────────────────── 已归档会话不参与提炼 ───────────────────── */

test('已归档的会话不参与提炼，也不进入 sessions 列表', async (t) => {
  const events = {
    'sess-archived': [...[ACP_SYSTEM], ...sampleEvents],
    'sess-live': [...[ACP_SYSTEM], ...sampleEvents]
  }
  const f = await fixture(t, { events, logs: { child: logOf('本工作区有日志。') } })
  // 让两个会话都归到 child
  const claim = f.db.prepare('INSERT INTO session_workspace_claims(session_id, workspace_id, created_at, updated_at) VALUES(?,?,?,?)')
  claim.run('sess-archived', 'child', Date.now(), Date.now())
  claim.run('sess-live', 'child', Date.now(), Date.now())

  // 宿主注册表把其中一个标记为已归档
  f.manager.ctx = {
    get: (key) => key === 'sessionPersistence' ? eventStream(events)
      : key === 'workspaceRegistry' ? { archivedSessionIds: ['sess-archived'] }
      : undefined
  }

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const ids = captured.sources.filter((s) => s.id.startsWith('acp-session:')).map((s) => s.id)
  assert.ok(ids.includes('acp-session:sess-live'), '未归档的会话要正常入料')
  assert.equal(ids.includes('acp-session:sess-archived'), false, '已归档的会话不该入料')
  assert.equal(captured.sessions.includes('sess-archived'), false, 'sessions 列表也不该有它')
})

test('宿主没有提供归档集合时，按「没有归档」处理而不是报错', async (t) => {
  const events = { 'sess-live': [...[ACP_SYSTEM], ...sampleEvents] }
  const f = await fixture(t, { events, logs: { child: logOf('本工作区有日志。') } })
  f.db.prepare('INSERT INTO session_workspace_claims(session_id, workspace_id, created_at, updated_at) VALUES(?,?,?,?)')
    .run('sess-live', 'child', Date.now(), Date.now())
  // fixture 默认的 ctx 就没有 workspaceRegistry

  let captured = null
  f.manager.extract = async (_ctx, input) => { captured = input; return { proposals: [] } }

  f.manager.enqueueWorkspace('child', 'manual')
  await f.manager.tick()

  const ids = captured.sources.filter((s) => s.id.startsWith('acp-session:')).map((s) => s.id)
  assert.ok(ids.includes('acp-session:sess-live'), '拿不到归档集合时不能把会话全丢掉')
})
