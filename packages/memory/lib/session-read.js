/**
 * 跨会话对话读取：把一个会话的对话记录读成「轮次」列表。
 *
 * 数据源 = DSH 官方会话持久化服务（ctx.sessionPersistence）：
 *   open(id,'read') → 只读句柄 → read(0, MAX) 取全部事件 → close() 释放。
 * 不自己解析 zstd 容器、不直接碰会话文件：格式随 DSH 升级、跨实例（进程
 * 重启后）同样可读，且官方句柄自带并发/代际校验。
 *
 * **只读**：本模块不写任何会话文件，不改变被读会话的状态。
 */
import { translate, getLocale, SESSION_DICT } from './i18n.js'

/** 默认返回轮次上限。 */
export const READ_DEFAULT_LIMIT = 30
/** 轮次上限的硬顶（防止一次拉爆上下文）。 */
export const READ_MAX_LIMIT = 200
/** 单条消息正文上限（summary 模式更短，full 模式更长）。 */
const TEXT_CAP = { summary: 600, messages: 2000, full: 4000 }
/**
 * node 分组的正文上限：一个节点是「一条要求 + 它引出的十几条助手消息」，
 * 合并后本来就会长。若沿用 summary 的 600 字单条上限，实测合并 10~19 条
 * 只剩 616 字——比平铺看还少，node 模式「信息更全」的意义就没了。
 * 所以 node 模式按「节点」给预算（约 3 倍单条上限），并要求 limit 不要太大。
 */
const NODE_CAP = { summary: 2400, messages: 6000, full: 12000 }
/** 合法读取模式。 */
const MODES = ['summary', 'messages', 'full']

const t = (key, params) => translate(SESSION_DICT, key, params, getLocale())

function errText(error) {
  const text = error instanceof Error ? error.message : String(error)
  return text !== undefined && text.trim() !== '' ? text : '未知错误'
}

/**
 * 把消息 content 数组里的正文拼成纯文本。
 * 只取 type='text'：reasoning（思考）与 tool-call（工具调用）不算对话内容。
 */
function textOf(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const item of content) {
    if (item && item.type === 'text' && typeof item.text === 'string' && item.text.trim() !== '') {
      parts.push(item.text.trim())
    }
  }
  return parts.join('\n').trim()
}

/**
 * 剥掉部分供应商复述的系统提示。
 *
 * 实测（workbuddy / deepseek-v4.1-flash）：助手消息会带上
 * `You are a helpful assistant.` —— 有两种形态：
 *   ① 在正文**最开头**（后跟空行）；
 *   ② 夹在正文**中间、独立成行**（一条消息里先写半截，再复述一句，再继续）。
 * 形态② 只剥开头是不够的（重启后实测仍残留 3 处），所以这里两种都清：
 * 开头连续块整段删、独立整行删；**句中引用不动**（那可能是真内容）。
 *
 * @param {string} text - 助手正文。
 * @returns {string} 清理后的正文；整条都是复述时返回空串（调用方据此跳过该消息）。
 */
export function stripModelPreamble(text) {
  const raw = String(text ?? '')
  let out = raw.replace(/^(?:[ \t]*You are a helpful assistant\.?[ \t]*\r?\n+)+/i, '')
  out = out.replace(/^[ \t]*You are a helpful assistant\.?[ \t]*$/gim, '')
  out = out.replace(/\n{3,}/g, '\n\n').trim()
  return out
}

/** 把消息 content 里的工具调用名抽出来（full 模式用，让"它做了什么"可读）。 */
function toolNamesOf(content) {
  if (!Array.isArray(content)) return []
  const names = []
  for (const item of content) {
    if (item && item.type === 'tool-call' && typeof item.name === 'string' && item.name !== '') names.push(item.name)
  }
  return names
}

/** 截断正文（超长时留标记，避免模型误以为内容完整）。 */
function clip(text, cap) {
  if (text.length <= cap) return text
  return `${text.slice(0, cap)}…（已截断，原文 ${text.length} 字）`
}

/**
 * 用户消息里的「宿主注入噪声」：系统提醒块、压缩检查点、运行时上下文快照。
 * 这些不是用户说的话，导进记忆只会变成一堆无关的元信息，所以先剥掉。
 */
const NOISE_PATTERNS = [
  /<system-reminder>[\s\S]*?<\/system-reminder>/gi,
  /<available_skills>[\s\S]*?<\/available_skills>/gi,
  /<compacted-summary>[\s\S]*?<\/compacted-summary>/gi,
  /^This is an automatically generated checkpoint[\s\S]*$/im,
  /^Current runtime context\.[\s\S]*$/im,
  /^The following skills are available[\s\S]*$/im,
  // 宿主每轮附加的采样时间/时区/步进前缀，不是用户写的话。
  /^Time sampled while preparing turn [^\n]*\n?/gim,
  /^Browser time zone for this request: [^\n]*\n?/gim,
  /^Elapsed since the preceding (?:step context|model-visible message): [^\n]*\n?/gim,
  // 审批策略变更也是宿主注入的说明性消息，不是用户在提问。
  /^The user changed the approval policy from [^\n]*\n?/gim,
]

/**
 * 清洗一条用户正文：去掉注入块与检查点，留下真正的用户话语。
 * @param {string} text
 * @returns {string}
 */
export function cleanUserText(text) {
  let out = String(text ?? '')
  for (const pattern of NOISE_PATTERNS) out = out.replace(pattern, '')
  return out.replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * 读一个会话的对话记录（只读）。
 *
 * @param {object} persistence - ctx.sessionPersistence（官方会话持久化服务）。
 * @param {string} sessionId - 目标会话 ID（形如 session-xxx）。
 * @param {object} [options]
 * @param {'summary'|'messages'|'full'} [options.mode='summary'] - summary 只
 *   保留用户提问与 AI 最终回复（短）；messages 保留完整正文；full 额外附
 *   工具调用名。
 * @param {number} [options.limit=30] - 最多返回多少轮（取**最后** N 轮；
 *   上限 200）。
 * @param {string} [options.keyword] - 可选关键字过滤（子串，大小写不敏感，
 *   只保留命中轮次）。
 * @returns {Promise<object>} 结构化结果（ok=false 时带 message）。
 */
/**
 * 把会话事件解析成「结构化对话」——不含任何 limit/字符截断。
 *
 * 与 buildTranscriptResult 分开的两个理由：
 *   ① 缓存要存**未截断的全量**，这样同一份缓存能满足 summary/messages/full
 *      三种 mode 与任意 limit/group，不用为每个参数组合各存一份；
 *   ② tools 一律抽取（不管当前 mode），否则先用 summary 读一次缓存后，
 *      再用 full 读就拿不到工具名了。
 *
 * @param {Array<object>} events - 会话事件流。
 * @returns {{turns:Array, title:string, cwd:string|null, createdAt:number|null, lastActiveAt:number|null, eventCount:number}}
 */
export function parseSessionEvents(events) {
  const list = Array.isArray(events) ? events : []
  const header = list.find((event) => event?.type === 'session')
  const titles = list.filter((event) => event?.type === 'session/title')
  const title = titles.length > 0 ? String(titles[titles.length - 1]?.data?.title ?? '') : ''

  /** @type {Array<{time:number|null, role:'user'|'assistant', text:string, tools?:string[]}>} */
  const turns = []
  let lastActiveAt = null
  for (const event of list) {
    const time = typeof event?.time === 'number' ? event.time : null
    if (time !== null && (lastActiveAt === null || time > lastActiveAt)) lastActiveAt = time
    if (event?.type === 'user/message') {
      // ⚠️ 只有真人消息才算节点。session-read 原先只靠 cleanUserText 过滤噪声
      // 文本，而 model-selection / tool-jobs 这类注入消息的正文不为空、剥不掉，
      // 结果被当成「用户的一条要求」切成节点（实测 129 个节点里混进 3 个）。
      // FTS 索引那边（extractIndexRows）一直判的是 source.kind==='user'，
      // 这里对齐同一口径。
      const kind = event?.data?.source?.kind
      if (kind !== undefined && kind !== 'user') continue
      const text = cleanUserText(textOf(event?.data?.content))
      if (text !== '') turns.push({ time, role: 'user', text })
    } else if (event?.type === 'assistant/message') {
      const content = event?.data?.message?.content
      // 个别供应商会在助手正文开头复述一句系统提示（实测 workbuddy 下
      // 「You are a helpful assistant.」出现 15 次）。它不是模型自己的输出，
      // 留着既是噪声，又会在按节点合并时挤占正文预算，所以在解析阶段就剥掉。
      const text = stripModelPreamble(textOf(content))
      const tools = toolNamesOf(content)
      if (text !== '' || tools.length > 0) turns.push({ time, role: 'assistant', text, tools })
    }
  }

  return {
    turns,
    title,
    cwd: typeof header?.cwd === 'string' && header.cwd !== '' ? header.cwd : null,
    createdAt: typeof header?.createdAt === 'number' ? header.createdAt : null,
    lastActiveAt,
    eventCount: list.length,
  }
}

/**
 * 把「已解析的对话」按 mode/limit/group/keyword 做成最终返回结构。
 *
 * pure function：不碰 IO，所以既给实时解析用，也给缓存命中用——两条路径
 * 的输出必须完全一致，否则缓存会让同一个查询时快时慢、答案还会不一样。
 *
 * @param {object} parsed - parseSessionEvents 的返回值。
 * @param {object} options - { mode, limit, keyword, group, sessionId }
 * @returns {object} 工具返回值（含 ok/sessionId/turns/…）。
 */
export function buildTranscriptResult(parsed, options = {}) {
  const mode = MODES.includes(options.mode) ? options.mode : 'summary'
  const rawLimit = Number(options.limit)
  const limit = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(READ_MAX_LIMIT, Math.floor(rawLimit))
    : READ_DEFAULT_LIMIT
  const keyword = String(options.keyword ?? '').trim().toLowerCase()
  const cap = TEXT_CAP[mode]

  const turns = Array.isArray(parsed?.turns) ? parsed.turns : []

  // ── 分组：把「平铺消息」拼成「需求节点」────────────────────────────
  // flat（默认）：一条消息一条，适合按关键字定位到具体某句。
  // node：以每条 user 消息切一个节点，其后的 assistant 文本按顺序合并进
  //   reply，assistant 的工具名并集进 tools，replies 记录合并了几条。
  //   与看板大脑页「修改节点」同一口径——一轮里模型可能连发十几条中间消息
  //   （思考/步骤/工具说明），平铺看会碎成几十条，按节点看才是「一个要求
  //   + 它引出的一整串动作与结论」，信息更全也更好引用。
  // 为什么不做成默认：平铺是既有行为，search 与关键字过滤都依赖单条粒度；
  // 分组会改变 limit 的语义（条数 → 节点数），默认切换会让老调用方错判。
  const grouped = options.group === 'node'
  /** @type {Array<{time:number|null, role:'user', text:string, reply:string, tools?:string[], replies:number}>} */
  let nodes = []
  if (grouped) {
    for (const turn of turns) {
      if (turn.role === 'user') {
        nodes.push({ time: turn.time, role: 'user', text: turn.text, reply: '', replies: 0 })
        continue
      }
      // assistant：并进最近的节点；节点前若有孤儿 assistant（会话中途开始），忽略。
      const last = nodes[nodes.length - 1]
      if (!last) continue
      // ⚠️ 空正文的 assistant 消息不能参与合并：实测一个会话 906 条助手消息里
      // 850 条正文为空（只有思考/工具），逐条拼 `\n\n` 会在 reply 里塞进几十个
      // 空行，把真正的内容挤到下面去。它的工具名仍然要收（那是"做了什么"）。
      const body = String(turn.text ?? '')
      if (body.trim() !== '') {
        last.reply = last.reply === '' ? body : `${last.reply}\n\n${body}`
        last.replies += 1
      }
      if (turn.tools && turn.tools.length > 0) {
        last.tools = [...new Set([...(last.tools ?? []), ...turn.tools])]
      }
      // 节点时间取该节点内最后一条消息，便于判断「这轮什么时候结束」。
      if (turn.time !== null) last.time = turn.time
    }
  }

  // 关键字过滤：node 模式同时匹配要求正文与合并后的回复，避免「关键字在回复里、
  // 却因为只查 text 而漏掉整个节点」。
  const source = grouped ? nodes : turns
  const matched = keyword === ''
    ? source
    : source.filter((item) => {
      if (grouped) {
        return item.text.toLowerCase().includes(keyword) || item.reply.toLowerCase().includes(keyword)
      }
      return item.text.toLowerCase().includes(keyword)
    })
  const kept = matched.slice(-limit)
  const truncated = kept.length < source.length

  return {
    ok: true,
    sessionId: String(options.sessionId ?? ''),
    mode,
    group: grouped ? 'node' : 'flat',
    title: parsed?.title ? String(parsed.title) : null,
    cwd: parsed?.cwd ?? null,
    createdAt: typeof parsed?.createdAt === 'number' ? parsed.createdAt : null,
    lastActiveAt: typeof parsed?.lastActiveAt === 'number' ? parsed.lastActiveAt : null,
    eventCount: Number(parsed?.eventCount ?? 0),
    // turnCount 语义随 group 变：flat=消息条数，node=需求节点数。
    // 另给 messageCount 让调用方能同时知道原始规模（对比 933 条 vs 60 节点）。
    turnCount: source.length,
    messageCount: turns.length,
    keyword: keyword === '' ? null : keyword,
    truncated,
    turns: kept.map((item) => {
      if (grouped) {
        // 节点模式：要求用单条上限，回复用节点上限（合并了十几条，需要更大预算）。
        // tools 只在 full 模式输出——缓存里一律存着，避免先 summary 后 full 时丢名。
        return {
          time: item.time,
          role: 'user',
          text: clip(item.text, cap),
          reply: clip(item.reply, NODE_CAP[mode]),
          replies: item.replies,
          ...(mode === 'full' && item.tools && item.tools.length > 0 ? { tools: item.tools } : {}),
        }
      }
      return {
        time: item.time,
        role: item.role,
        text: clip(item.text, cap),
        ...(mode === 'full' && item.tools && item.tools.length > 0 ? { tools: item.tools } : {}),
      }
    }),
  }
}

/**
 * 读一个会话的对话明细。
 *
 * @param {object} persistence
 * @param {string} sessionId
 * @param {object} [options] - { mode, limit, keyword, group }
 * @returns {Promise<object>}
 */
export async function readSessionTranscript(persistence, sessionId, options = {}) {
  const sid = String(sessionId ?? '').trim()
  if (sid === '') return { ok: false, message: t('ses.msg.readNeedsSid') }
  if (!persistence || typeof persistence.open !== 'function') {
    return { ok: false, sessionId: sid, message: t('ses.msg.readNoPersistence') }
  }

  let events
  let handle
  try {
    handle = await persistence.open(sid, 'read')
    const slice = await handle.read(0, Number.MAX_SAFE_INTEGER)
    events = Array.isArray(slice?.events) ? slice.events : []
  } catch (error) {
    return { ok: false, sessionId: sid, message: t('ses.msg.readFailed', { sid, detail: errText(error) }) }
  } finally {
    // 只读句柄必须释放（不释放会占着 storage 的 openHandles 记账）；
    // 释放失败不影响已读到的数据。
    if (handle && typeof handle.close === 'function') {
      try { await handle.close() } catch { /* 只读句柄释放失败不影响结果 */ }
    }
  }

  return buildTranscriptResult(parseSessionEvents(events), { ...options, sessionId: sid })
}

/** 记忆条目的程序前缀标记（与 store.js 的 splitEntryHead 同源规则）。 */
const HEAD_PREFIX_RE = [
  /^\[id:[0-9a-f]{8}\]\s*/,
  /^\[\d{4}-\d{2}-\d{2}(?: \d{1,2}:\d{2}(?::\d{2})?)?\]\s*/,
  // 来源会话指纹（2026-11-19）：必须剥掉，否则「事件流正文 vs 文件条目」
  // 比对时文件侧多一段 [src:…]，正文永远匹配不上。
  /^\[src:[0-9a-f]{8}\]\s*/,
  /^\[git [^\]]*\]\s*/,
  /^\[branch:[^\]]*\]\s*/,
  /^\[dsh-only\]\s*/,
  /^\[summary:[^\]]*\]\s*/,
]

/**
 * 归一化一条记忆正文，用于「会话里写过什么」与「文件里有什么」的比对。
 * 剥掉全部程序前缀（身份证/时间戳/git 分支/范围标记/摘要），压缩空白。
 * @param {string} entry
 * @returns {string}
 */
export function normalizeEntryText(entry) {
  let out = String(entry ?? '')
  for (let i = 0; i < 8; i++) {
    let hit = false
    for (const pattern of HEAD_PREFIX_RE) {
      const next = out.replace(pattern, '')
      if (next !== out) {
        out = next
        hit = true
      }
    }
    if (!hit) break
  }
  return out.replace(/\s+/g, ' ').trim()
}

/**
 * 从会话事件里抽出该会话**写过**的记忆正文（归一化后），带目标轨。
 *
 * 只认 `tool/call` 事件里 name='memory' 的 `action=add`：
 * 单轨写入（target+content）与批量写入（entries 数组）都覆盖。
 * `replace` 不算新增归属——替换是改写既有条目，原文归属应留在原会话。
 *
 * @param {object[]} events - 会话事件数组（persistence 读出的原始事件）。
 * @returns {{targets: Set<string>, texts: Set<string>}}
 */
export function memoryWritesOf(events) {
  const targets = new Set()
  const texts = new Set()
  const byTarget = new Map()
  if (!Array.isArray(events)) return { targets, texts, byTarget }
  for (const event of events) {
    if (event?.type !== 'tool/call') continue
    const data = event.data
    if (!data || data.name !== 'memory') continue
    let args
    try {
      args = typeof data.arguments === 'string' ? JSON.parse(data.arguments) : data.arguments
    } catch {
      continue
    }
    if (!args || typeof args !== 'object') continue
    if (args.action !== 'add') continue
    const pushes = []
    if (typeof args.content === 'string' && args.content.trim() !== '') {
      pushes.push({ target: args.target, content: args.content })
    }
    if (Array.isArray(args.entries)) {
      for (const item of args.entries) {
        if (item && typeof item.content === 'string' && item.content.trim() !== '') {
          pushes.push({ target: item.target ?? args.target, content: item.content })
        }
      }
    }
    for (const push of pushes) {
      const text = normalizeEntryText(push.content)
      if (text === '') continue
      texts.add(text)
      if (typeof push.target === 'string' && push.target !== '') {
        targets.add(push.target)
        if (!byTarget.has(push.target)) byTarget.set(push.target, new Set())
        byTarget.get(push.target).add(text)
      }
    }
  }
  return { targets, texts, byTarget }
}

/**
 * 读一个会话的**原始事件数组**（搬迁归属识别用；只读）。
 * 与 readSessionTranscript 共用同一只读句柄通道，但返回未经裁剪的原始事件
 * ——tool/call 的完整 arguments 必须保留，否则无法知道它写过哪些记忆。
 *
 * @param {object} persistence - ctx.sessionPersistence。
 * @param {string} sessionId
 * @returns {Promise<object[]>} 事件数组；读取失败时返回空数组。
 */
export async function readSessionEvents(persistence, sessionId) {
  const sid = String(sessionId ?? '').trim()
  if (sid === '' || !persistence || typeof persistence.open !== 'function') return []
  let handle
  try {
    handle = await persistence.open(sid, 'read')
    const slice = await handle.read(0, Number.MAX_SAFE_INTEGER)
    return Array.isArray(slice?.events) ? slice.events : []
  } catch {
    return []
  } finally {
    if (handle && typeof handle.close === 'function') {
      try { await handle.close() } catch { /* 只读句柄释放失败不影响结果 */ }
    }
  }
}

/**
 * 把一次读取结果压成一句「对话摘要」（连线导入记忆用）。
 *
 * 一条 assistant/message 只对应一个 step，真实会话里 AI 消息远多于用户消息，
 * 直接按顺序拼会被 AI 的中间叙述淹没。所以先取**用户提问**作为骨架（那才是
 * 这个会话在做什么），每条问题后面挂它之后最近的一条 AI 回复要点。
 *
 * @param {object} transcript - readSessionTranscript 的返回值。
 * @param {number} [maxChars=1500]
 * @returns {string}
 */
export function digestTranscript(transcript, maxChars = 1500) {
  if (!transcript || transcript.ok !== true || !Array.isArray(transcript.turns)) return ''
  const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
  const lines = []
  for (let i = 0; i < transcript.turns.length; i++) {
    const turn = transcript.turns[i]
    if (turn.role !== 'user') continue
    const ask = clean(turn.text)
    if (ask === '') continue
    lines.push(`用户：${ask.slice(0, 200)}`)
    // 找到这条提问之后的第一条非空 AI 回复，摘一句要点。
    for (let j = i + 1; j < transcript.turns.length; j++) {
      const reply = transcript.turns[j]
      if (reply.role === 'user') break
      const text = clean(reply.text)
      if (text === '') continue
      lines.push(`AI：${text.slice(0, 160)}`)
      break
    }
  }
  // 没有用户提问（例如纯工具会话）时，退回按顺序拼 AI 要点。
  if (lines.length === 0) {
    for (const turn of transcript.turns) {
      const text = clean(turn.text)
      if (text !== '') lines.push(`${turn.role === 'user' ? '用户' : 'AI'}：${text}`)
    }
  }
  let digest = lines.join(' / ')
  if (digest.length > maxChars) digest = `${digest.slice(0, maxChars)}…`
  return digest
}
