import { createHash } from 'node:crypto'
import path from 'node:path'

import { HubError } from './errors.js'
import { findProjectByWorkspace, listProjects } from './identity.js'
import { appendRequirement, createTask, getTask } from './ledger.js'
import { getSource, normalizeSourceKey, registerSource, taskSourceEnum } from './sources.js'
import { markAttributionDismissed, markAttributionRejected, markAttributionResolved, recordAttribution } from './attribution-history.js'
import { suggestNewWorkspace } from './workspace-suggest.js'
import { retrieveRoutingCards } from './routing-context.js'

/**
 * 需求入口适配器。
 *
 * 通用入口：ingestRequirement({ source, text, ... })。source 是渠道 key
 * （direct / wechat / wecom / 自定义），首次出现时自动登记到 sources。
 * 本轮只做通用接入点与来源登记，不实现具体微信/企业微信适配（见 ingestWeChat 契约）。
 */

const MAX_REQUIREMENT = 8000

// 中文规则只用来给“默认建议”，不替用户做不可逆决定；置信度不足时返回 409 让用户选。
const SERIAL_SIGNALS = /(基于|等.{0,12}(完|之后|后)|完成后|先.{1,20}再|接着|然后|串行|依赖上一|上一步)/i
const PARALLEL_SIGNALS = /(另外|顺便|同时|并行|分开做|另一个|独立|不相关)/i
const APPEND_SIGNALS = /(改成|改为|修正|改正|补充|调整|增加|新增|去掉|删除|换一个|更新要求|再加)/i

/** 文本 → 关系建议。只做建议，不写库。 */
export function classifyRelation(textValue) {
  const text = String(textValue || '')
  const hits = []
  if (SERIAL_SIGNALS.test(text)) hits.push('serial')
  if (PARALLEL_SIGNALS.test(text)) hits.push('parallel')
  if (APPEND_SIGNALS.test(text)) hits.push('append')
  if (hits.length === 0) {
    return { relation: null, confidence: 0, reasons: ['无明确串/并联/追加信号'] }
  }
  if (hits.length > 1) {
    return { relation: null, confidence: 0.2, reasons: hits.map((hit) => `signal:${hit}`) }
  }
  return {
    relation: hits[0],
    confidence: hits[0] === 'append' ? 0.6 : 0.7,
    reasons: [`signal:${hits[0]}`]
  }
}

function basenameOf(rootPath) {
  const base = path.basename(String(rootPath || ''))
  return base && base !== '.' && base !== path.sep ? base.toLowerCase() : ''
}

/**
 * 中枢不能创建目录、也不能改工作区登记（那是 dsh 的能力）。
 * 归属判不出来时只给「去加工作区 / 从候选里选」的建议，不替用户建。
 */
const WORKSPACE_HINT = '中枢不能创建目录或登记工作区；请先在 dsh 里把该目录添加为工作区，再重新提交'

function workspaceSuggestion(scored) {
  if (!scored.length) {
    return {
      kind: 'add-workspace',
      message: '没有匹配到已登记的工作区',
      hint: WORKSPACE_HINT,
      canCreateWorkspace: false
    }
  }
  return {
    kind: 'pick-workspace',
    message: '无法唯一确定需求归属，请从候选里选一个',
    hint: WORKSPACE_HINT,
    canCreateWorkspace: false
  }
}

/** 候选理由：模型给的 reason 直接展示，规则命中转成 alias/basename 文本。 */
function candidateReason(item) {
  const raw = item.reason || (Array.isArray(item.reasons) ? item.reasons.join('；') : '')
  return String(raw || '')
    .replace(/(^|；)model:/g, '$1')
    .slice(0, 160)
}

/** 候选归一：工作区候选与「追加到某张卡」候选共用一种形状，界面直接点。 */
function toCandidate(item) {
  const project = item.project || item
  const task = item.task || null
  return {
    kind: task ? 'task' : 'project',
    projectId: project.projectId,
    workspaceId: project.workspaceId,
    taskId: task ? task.taskId : '',
    intent: task ? item.intent || 'append' : '',
    title: task ? `${item.intent === 'serial' ? '串联后续：' : item.intent === 'parallel' ? '并联任务：' : '追加到：'}${task.title}` : project.title || '',
    rootPath: project.rootPath || '',
    score: Number(item.score) || 0,
    reason: candidateReason(item)
  }
}

/* 模型置信度达到这个值就直接落卡；低于它只给建议，仍由人确认。 */
export const MODEL_AUTO_CONFIDENCE = 0.75

function clampConfidence(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.min(1, Math.max(0, number))
}

/** 把模型结论映射回 active 项目/卡片；卡片优先，保留理由供候选列表。 */
function resolveModelAttribution(db, attribution) {
  const active = listProjects(db).filter((project) => project.state === 'active')
  const byProject = new Map(active.map((project) => [project.projectId, project]))
  const byWorkspace = new Map(active.map((project) => [project.workspaceId, project]))
  const projectOf = (id) => byProject.get(String(id || '')) || byWorkspace.get(String(id || '')) || null
  const taskOf = (id) => {
    const key = String(id || '')
    if (!key) return null
    const row = db.prepare('SELECT task_id, project_id, title, state FROM tasks WHERE task_id = ?').get(key)
    /* 四态模型里唯一的终态是 done（已归档）；cancelled / dropped 已取消。 */
    if (!row || row.state === 'done') return null
    const project = byProject.get(row.project_id)
    return project ? { taskId: row.task_id, title: row.title, project } : null
  }
  const ranked = []
  const seen = new Set()
  const read = (item) => {
    if (!item) return null
    const related = ['append', 'ask', 'serial', 'parallel'].includes(item.action)
    const task = related ? taskOf(item.targetTaskId) : null
    if (related && !task) return null
    if (task) {
      const key = `t:${task.taskId}`
      if (seen.has(key)) return null
      seen.add(key)
      const entry = {
        kind: 'task',
        task,
        intent: item.action === 'ask' ? 'append' : item.action,
        project: task.project,
        score: clampConfidence(item.confidence),
        reasons: [item.reason ? `model:${item.reason}` : 'model']
      }
      ranked.push(entry)
      return entry
    }
    const project = projectOf(item.projectId)
    if (!project) return null
    const key = `p:${project.projectId}`
    if (seen.has(key)) return null
    seen.add(key)
    const entry = {
      kind: 'project',
      project,
      score: clampConfidence(item.confidence ?? item.score),
      reasons: [item.reason ? `model:${item.reason}` : 'model']
    }
    ranked.push(entry)
    return entry
  }
  const chosen = read({
    action: attribution.action,
    targetTaskId: attribution.targetTaskId,
    projectId: attribution.projectId,
    confidence: attribution.confidence,
    reason: attribution.reason
  })
  for (const item of Array.isArray(attribution.alternatives) ? attribution.alternatives : []) read(item)
  return { chosen, ranked, active }
}

function pendingCandidates(row) {
  try {
    const list = JSON.parse(row.candidates || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function projectPending(row) {
  let candidates = []
  try {
    candidates = JSON.parse(row.candidates || '[]')
  } catch {
    candidates = []
  }
  let command = {}
  try {
    command = JSON.parse(row.command_json || '{}') || {}
  } catch {
    command = {}
  }
  return {
    id: row.pending_id,
    source: row.source,
    externalId: row.external_id,
    text: row.text,
    sender: row.sender,
    reason: row.reason,
    status: row.status,
    taskId: row.task_id,
    note: row.note,
    attachments: Array.isArray(command.attachments) ? command.attachments : [],
    candidates: Array.isArray(candidates) ? candidates : [],
    createdAt: row.created_at,
    resolvedAt: row.resolved_at
  }
}

/** 攒一条待确认；同一外部消息 id 只留一条，重放返回原记录。 */
export function recordPending(db, input) {
  const source = normalizeSourceKey(input.source)
  const externalId = input.externalId ? String(input.externalId).slice(0, 200) : ''
  if (externalId) {
    const prior = db
      .prepare('SELECT * FROM ingress_pending WHERE source = ? AND external_id = ?')
      .get(source, externalId)
    if (prior) {
      if (prior.request_hash && input.requestHash && prior.request_hash !== input.requestHash) {
        throw new HubError('INGRESS_CONFLICT', 409, '同一外部消息 id 对应了不同内容', { externalId })
      }
      return projectPending(prior)
    }
  }
  const info = db
    .prepare(
      `INSERT INTO ingress_pending(source, external_id, request_hash, text, sender, candidates, reason, command_json, status, created_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    )
    .run(
      source,
      externalId,
      input.requestHash || '',
      String(input.text || '').slice(0, MAX_REQUIREMENT),
      input.sender ? String(input.sender).slice(0, 120) : '',
      JSON.stringify((input.candidates || []).slice(0, 6)),
      input.reason,
      JSON.stringify(input.command || {}),
      input.now
    )
  return projectPending(
    db.prepare('SELECT * FROM ingress_pending WHERE pending_id = ?').get(Number(info.lastInsertRowid))
  )
}

/** 待确认列表；count 是全部待处理条数，供看板做角标。 */
export function listPending(db, input = {}) {
  const status = ['pending', 'resolved', 'rejected'].includes(input.status) ? input.status : 'pending'
  const limit = Math.min(Math.max(Number(input.limit) || 20, 1), 100)
  const rows = db
    .prepare('SELECT * FROM ingress_pending WHERE status = ? ORDER BY created_at DESC, pending_id DESC LIMIT ?')
    .all(status, limit)
  const count = db.prepare("SELECT COUNT(*) AS n FROM ingress_pending WHERE status = 'pending'").get().n
  return { pending: rows.map(projectPending), count }
}

/**
 * 处理一条待确认：confirm 按候选落卡（可显式指定 projectId），reject 驳回留痕。
 * 确认时绕过渠道建卡模式，否则会再次进队列。
 */
/**
 * 微信里回 yes / no：确认或驳回该来源最新的待确认项。
 * 没有待确认项时返回 null，让这句话按普通需求继续走。
 */
export function quickPendingCommand(db, input = {}) {
  const source = String(input.source || '')
  if (!source || source === 'direct') return null
  const raw = String(input.text || '').trim().toLowerCase().replace(/[。.!！?？]+$/g, '')
  const yes = ['yes', 'y', 'ok', '确认', '是', '好']
  const no = ['no', 'n', '驳回', '否', '不']
  /* 「已解决」= 自己动手做完了，不需要建卡，也不想留下驳回痕迹。 */
  const dismiss = ['已解决', '解决了', '已处理', '处理过了', '处理完了', '已办', '已结束', 'done']
  let action = ''
  let choice = 0
  if (yes.includes(raw)) action = 'confirm'
  else if (no.includes(raw)) action = 'reject'
  else if (dismiss.includes(raw)) action = 'dismiss'
  else {
    const compact = raw.replace(/^第/, '').replace(/^选/, '').replace(/[个号项]$/, '').trim()
    const chinese = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5 }
    const matched = /^(?:确认\s*)?(\d{1,2})(?:\s*确认)?$/.exec(compact)
    if (matched) { action = 'confirm'; choice = Number(matched[1]) }
    else if (chinese[compact]) { action = 'confirm'; choice = chinese[compact] }
  }
  if (!action) return null
  const sender = String(input.sender || '')
  /* 两条入站通道会同时看到同一条微信消息（iLink 网关 + dsh-im bridge），
   * 各自调一次本函数，两边的外部 id 还不一样（weixin:<msgId> vs im:<session>:<ts>），
   * 按 id 去重根本对不上。结果是同一个「4」被确认两次：
   * 一次按第一条 pending 的候选 4 追加到 MG「数据分析报告」（用户想要的），
   * 另一次按第二条 pending 的候选 4 追加到「手机app · UI美化」（跑偏了）。
   * 2026-11-29 实测 #83/#84，相隔 2 秒。
   *
   * 所以改用「来源 + 原文」做认领键，配 120 秒窗口：
   * 同一句话在这段时间内只允许消耗一条待确认，第二条通道直接判 duplicate。
   * 窗口而不是永久，避免用户隔很久再回同样的话被误判。 */
  const claimKey = sender ? source + '|' + sender + '|' + raw : source + '|' + raw
  const CLAIM_WINDOW_MS = 120000
  /* 基准时间跟记录时间用同一个来源，否则测试传入的 now 与 Date.now() 差几万倍，
   * 窗口判断恒为过期，去重等于没生效。 */
  const claimNow = Number.isFinite(input.now) ? input.now : Date.now()
  if (claimKey.length <= 300) {
    try {
      const claimed = db.prepare("SELECT value FROM meta WHERE key = 'pending_command_claims'").get()
      const map = claimed ? JSON.parse(claimed.value) : {}
      const hit = map[claimKey]
      if (hit && Number(hit.at || 0) > claimNow - CLAIM_WINDOW_MS) {
        return { command: 'duplicate', text: raw, duplicateOf: hit.pendingId || 0, pending: null, task: null }
      }
    } catch { /* 认领表读不出来就按未认领处理 */ }
  }
  const row = pickPendingForCommand(db, source, sender)
  if (!row) return null
  let candidates = []
  try { candidates = JSON.parse(row.candidates || '[]') } catch { candidates = [] }
  let picked = null
  if (choice > 0) {
    if (!Array.isArray(candidates) || choice > candidates.length) return null
    picked = candidates[choice - 1]
  }
  /* 新建工作区要先去建目录和登记，不能在这里直接 resolve。 */
  if (picked && picked.kind === 'new-workspace') {
    return { command: 'new-workspace', text: raw, choice, picked, pendingId: row.pending_id, pending: projectPending(row), task: null }
  }
  const resolved = resolvePending(db, {
    id: row.pending_id,
    action,
    projectId: picked ? picked.projectId : undefined,
    targetTaskId: picked && picked.kind === 'task' ? picked.taskId : undefined,
    note: '微信回复 ' + raw + (picked ? '（选择 ' + choice + '）' : ''),
    now: input.now
  })
  /* 成功后登记认领，同一条消息的第二个通道不会再动队列。 */
  if (claimKey.length <= 300) {
    try {
      const claimed = db.prepare("SELECT value FROM meta WHERE key = 'pending_command_claims'").get()
      const map = claimed ? JSON.parse(claimed.value) : {}
      map[claimKey] = { pendingId: row.pending_id, action, at: input.now || Date.now() }
      /* 只留最近 200 条，避免 meta 无限增长。 */
      const keys = Object.keys(map)
      if (keys.length > 200) {
        keys.sort((a, b) => Number(map[a].at || 0) - Number(map[b].at || 0))
        for (const old of keys.slice(0, keys.length - 200)) delete map[old]
      }
      db.prepare("INSERT INTO meta(key, value) VALUES('pending_command_claims', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(JSON.stringify(map))
    } catch { /* 认领失败不影响已经完成的确认 */ }
  }
  return { command: action, text: raw, choice: choice || undefined, picked: picked || undefined, pending: resolved.pending, task: resolved.task || null, decision: resolved.decision || null }
}

/* ── 自然语言安排待确认项的去处 ───────────────────────────────────────
 * 允许不背编号直接说「把这条放到 MG研究数据 下新建任务」「追加到数据分析报告」。
 *
 * 关键是不能误伤新需求：先把放置动词、目标名字、虚词都刨掉，看还剩下多少实质内容。
 * 剩 ≤3 个字才算「纯归属指令」；还有正文就说明是另一件事，交给正常归口。
 * 认不出目标时返回 ask，由上层把选项卡片再发一遍让用户挑。 */
const PLACE_VERBS = /(新建|新开|另起|单独建|单独开|追加|补到|加到|放到|放去|归到|归去|挂到|挂去|改成|换成|挪到|移到|转给|交给)/g
/* 追问：只把话送进那张卡的会话，不建卡、不新增需求版本。 */
const ASK_VERBS = /(追问|问一下|问问|问下|问一嘴)/g
const FUNCTION_WORDS = /[在把给将到的去了吧呢啊呀嘛请帮我麻烦下里下面上面左边右边这个条那重新工作区项目卡片任务待确认一下再就它]/g

export function interpretPendingInstruction(db, input = {}) {
  const source = String(input.source || '')
  if (!source || source === 'direct') return null
  const raw = String(input.text || '').trim()
  if (!raw || raw.length > 80) return null
  const wantsAsk = new RegExp(ASK_VERBS.source).test(raw)
  if (!wantsAsk && !(new RegExp(PLACE_VERBS.source)).test(raw)) return null

  const sender = String(input.sender || '')
  const row = pickPendingForCommand(db, source, sender)
  if (!row) return null

  let candidates = []
  try { candidates = JSON.parse(row.candidates || '[]') } catch { candidates = [] }

  /* 目标卡片：先看候选里的卡（用户就是在这几个里挑），再看全库活跃卡。 */
  const taskHits = []
  for (const item of candidates) {
    if (!item || item.kind !== 'task' || !item.taskId || !item.title) continue
    const label = String(item.title).replace(/^(追加到：|串联后续：|并联任务：)/, '')
    const probe = label.slice(0, Math.min(label.length, 12))
    if (probe && raw.includes(probe)) {
      taskHits.push({ taskId: item.taskId, projectId: item.projectId || '', workspaceId: item.workspaceId || '', label: probe })
    }
  }
  if (!taskHits.length) {
    for (const t of db.prepare("SELECT task_id, project_id, workspace_id, title FROM tasks WHERE state <> 'done'").all()) {
      const title = String(t.title || '')
      if (title.length >= 2 && raw.includes(title)) {
        taskHits.push({ taskId: t.task_id, projectId: t.project_id, workspaceId: t.workspace_id, label: title })
      }
    }
  }

  /* 纯「追问这条」：没点卡片名时，若候选里只有一张卡，就默认追它。 */
  if (wantsAsk && !taskHits.length) {
    const taskCands = candidates.filter((item) => item && item.kind === 'task' && item.taskId)
    if (taskCands.length === 1) {
      const only = taskCands[0]
      const label = String(only.title || '').replace(/^(追加到：|串联后续：|并联任务：)/, '')
      taskHits.push({ taskId: only.taskId, projectId: only.projectId || '', workspaceId: only.workspaceId || '', label })
    }
  }

  /* 目标工作区：复用需求归口那套别名/目录名/标题打分。 */
  let project = null
  let workspaceAmbiguous = false
  try {
    project = resolveProjectForText(db, raw).project
  } catch (error) {
    if (!(error instanceof HubError)) throw error
    workspaceAmbiguous = true
  }
  /* 兜底：很多工作区名带日期前缀（261023MG研究数据），用户只会说「MG研究数据」，
   * 正向匹配（text.includes(title)）永远落空。这里反过来按去掉前缀的短名再认一次，
   * 只有唯一命中才采用，避免「数据分析」这种同名片段造成误配。 */
  const matchedLabels = []
  if (!project) {
    const stripDigits = (value) => String(value || '').replace(/^\d{4,}/, '').trim()
    const hits = []
    for (const candidate of listProjects(db).filter((item) => item.state === 'active')) {
      const variants = [candidate.title, stripDigits(candidate.title), basenameOf(candidate.rootPath), stripDigits(basenameOf(candidate.rootPath))]
        .map((value) => String(value || '').trim())
        .filter((value) => value.length >= 2)
      const hit = variants.find((value) => raw.includes(value))
      if (hit) hits.push({ project: candidate, label: hit })
    }
    if (hits.length === 1) {
      project = hits[0].project
      workspaceAmbiguous = false
      matchedLabels.push(hits[0].label)
    } else if (hits.length > 1) {
      workspaceAmbiguous = true
    }
  }

  /* 残差：刨掉动词/目标名/虚词后还剩多少字。剩多了就是新需求，不抢。 */
  let residual = raw.replace(PLACE_VERBS, '').replace(ASK_VERBS, '')
  for (const hit of taskHits) residual = residual.split(hit.label).join('')
  if (project) {
    residual = residual.split(project.title).join('')
    const base = basenameOf(project.rootPath)
    if (base) residual = residual.split(base).join('')
  }
  for (const label of matchedLabels) residual = residual.split(label).join('')
  residual = residual.replace(FUNCTION_WORDS, '').replace(new RegExp('[\\s\\p{P}]', 'gu'), '')
  if (residual.length > 3) return null

  const pendingId = row.pending_id
  if (taskHits.length === 1) {
    const hit = taskHits[0]
    return { action: 'plan', pendingId, kind: 'task', intent: wantsAsk ? 'ask' : 'append', taskId: hit.taskId, projectId: hit.projectId, workspaceId: hit.workspaceId, label: hit.label }
  }
  if (taskHits.length > 1) return { action: 'ask', pendingId, reason: '说的是哪张卡？下面有 ' + taskHits.length + ' 张都对得上' }
  if (!workspaceAmbiguous && project) {
    return { action: 'plan', pendingId, kind: 'project', projectId: project.projectId, workspaceId: project.workspaceId, label: project.title }
  }
  return { action: 'ask', pendingId, reason: workspaceAmbiguous ? '没认出具体哪个工作区' : '没认出要放到哪里' }
}

export function resolvePending(db, input = {}) {
  const row = db.prepare('SELECT * FROM ingress_pending WHERE pending_id = ?').get(Number(input.id))
  if (!row) throw new HubError('PENDING_NOT_FOUND', 404, '待确认项不存在', { id: input.id })
  if (row.status !== 'pending') {
    throw new HubError('PENDING_CLOSED', 409, '这一项已经处理过了', { id: row.pending_id, status: row.status })
  }
  const now = input.now ?? Date.now()
  const note = String(input.note || '').slice(0, 200)
  /* 「已解决」：用户在别的地方自己处理完了。
   * 不能走 reject——驳回会写进 rejectedPlacements 变成负面证据，还会把同文本的
   * 下次置信度压到 0.5；也不能走 confirm——那会凭空建一张卡。
   * 这里只把队列项收成 resolved，并把归口历史标成中性的 dismissed。 */
  if (input.action === 'ask') {
    /* 追问已经投进目标卡片的会话了：这里只收尾，不建卡、不新增需求版本、不进驳回。 */
    const targetTaskId = String(input.targetTaskId || '')
    const taskRow = targetTaskId ? db.prepare('SELECT task_id, project_id, title FROM tasks WHERE task_id = ?').get(targetTaskId) : null
    db.prepare(
      "UPDATE ingress_pending SET status = 'resolved', task_id = ?, note = ?, resolved_at = ? WHERE pending_id = ?"
    ).run(targetTaskId, note || '已追问到卡片会话', now, row.pending_id)
    markAttributionResolved(db, {
      pendingId: row.pending_id,
      projectId: taskRow ? taskRow.project_id : '',
      taskId: targetTaskId
    })
    return {
      pending: projectPending(db.prepare('SELECT * FROM ingress_pending WHERE pending_id = ?').get(row.pending_id)),
      task: taskRow ? getTask(db, taskRow.task_id) : null,
      decision: { action: 'ask' }
    }
  }
  if (input.action === 'dismiss') {
    db.prepare(
      "UPDATE ingress_pending SET status = 'resolved', note = ?, resolved_at = ? WHERE pending_id = ?"
    ).run(note || '用户已自行处理', now, row.pending_id)
    const marked = markAttributionDismissed(db, { pendingId: row.pending_id, note: note || '用户已自行处理' })
    /* 老条目可能没有历史行，补一条中性的，方便来源页回看。 */
    if (!marked) {
      recordAttribution(db, {
        text: row.text,
        source: row.source,
        decidedBy: 'dismissed',
        reason: note || '用户已自行处理',
        candidates: pendingCandidates(row),
        pendingId: row.pending_id,
        now
      })
    }
    return {
      pending: projectPending(db.prepare('SELECT * FROM ingress_pending WHERE pending_id = ?').get(row.pending_id)),
      task: null
    }
  }
  if (input.action === 'reject') {
    db.prepare(
      "UPDATE ingress_pending SET status = 'rejected', note = ?, resolved_at = ? WHERE pending_id = ?"
    ).run(note, now, row.pending_id)
    const rejected = markAttributionRejected(db, { pendingId: row.pending_id, note, now })
    /* 升级前就在队列里的老条目没有历史行，驳回时补一条。 */
    if (!rejected) {
      recordAttribution(db, {
        text: row.text,
        source: row.source,
        decidedBy: 'rejected',
        reason: note,
        candidates: pendingCandidates(row),
        pendingId: row.pending_id,
        now
      })
    }
    return {
      pending: projectPending(db.prepare('SELECT * FROM ingress_pending WHERE pending_id = ?').get(row.pending_id)),
      task: null
    }
  }
  const pending = projectPending(row)
  const first = (input.targetTaskId
    ? pending.candidates.find(item => item.taskId === input.targetTaskId)
    : input.projectId ? pending.candidates.find(item => item.projectId === input.projectId) : pending.candidates[0]) || {}
  const projectId = input.projectId || first.projectId || ''
  const defaultTargetTaskId = first.kind === 'task' ? first.taskId : undefined
  const defaultIntent = first.kind === 'task' ? first.intent || 'append' : undefined
  /* 合并批次进来的项：确认落卡后回执仍要挂上批次，能追溯由哪几条消息组成。 */
  const batchId = row.external_id && row.external_id.indexOf('batch:') === 0 ? row.external_id.slice(6) : ''
  const command = JSON.parse(row.command_json || '{}')
  const result = ingestRequirement(db, {
    ...command,
    text: row.text,
    channel: row.source,
    sender: row.sender,
    /* 外部消息没有自己的 id 时，用队列项兜一个，保证确认后同样留回执。 */
    sourceRef: row.external_id || `pending-${row.pending_id}`,
    batchId,
    projectId: projectId || undefined,
    targetTaskId: input.targetTaskId || command.targetTaskId || defaultTargetTaskId,
    intent: input.intent || command.intent || defaultIntent,
    /* 已由人确认，不再受 createMode 影响。 */
    confirmed: true,
    receiptFingerprint: row.request_hash || undefined,
    /* 历史里的待确认那条直接回填，不再追加一条重复记录。 */
    skipAttributionHistory: true,
    now
  })
  db.prepare(
    "UPDATE ingress_pending SET status = 'resolved', task_id = ?, note = ?, resolved_at = ? WHERE pending_id = ?"
  ).run(result.task.id, note, now, row.pending_id)
  const resolved = markAttributionResolved(db, {
    pendingId: row.pending_id,
    taskId: result.task.id,
    projectId: result.project.projectId,
    now
  })
  /* 同上：老待确认没有历史行，确认落卡时补记一条。 */
  if (!resolved) {
    recordAttribution(db, {
      text: row.text,
      source: row.source,
      decidedBy: 'confirm',
      chosenProjectId: result.project.projectId,
      confidence: 1,
      reason: note,
      candidates: pendingCandidates(row),
      taskId: result.task.id,
      pendingId: row.pending_id,
      now
    })
  }
  return {
    pending: projectPending(db.prepare('SELECT * FROM ingress_pending WHERE pending_id = ?').get(row.pending_id)),
    task: result.task,
    decision: result.decision,
    source: result.source,
    project: result.project
  }
}

/**
 * 需求归口：显式 projectId/workspaceId 优先；否则按别名、目录名、工作区标题打分。
 *
 * 自动接受阈值 0.8；只有一个 active 项目时允许 0.6 自动；其余抛
 * WORKSPACE_AMBIGUOUS，携带候选让用户确认，绝不猜。
 */
export function resolveProjectForText(db, textValue, options = {}) {
  const text = String(textValue || '').toLowerCase()
  /* 去掉空格、连字符、下划线再比，避免 "dsh wechat" 认不出 "dsh-wechat"。 */
  const squash = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9一-龥]/g, '')
  const stripDatePrefix = (value) => String(value || '').replace(/^\d{4,}[_\-\s]*/, '').trim()
  const active = listProjects(db).filter((project) => project.state === 'active')
  if (active.length === 0) {
    throw new HubError('NO_PROJECTS', 409, '还没有注册任何项目身份', {
      candidates: [],
      suggestion: workspaceSuggestion([])
    })
  }

  let wsSources = {}
  const senderLower = String(options.sender || '').trim().toLowerCase()
  const sourceLower = String(options.source || '').trim().toLowerCase()
  if (senderLower) {
    try {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'workspace_sources'").get()
      const parsed = row && row.value ? JSON.parse(row.value) : null
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) wsSources = parsed
    } catch { /* 忽略格式异常 */ }
  }

  const aliases = db.prepare('SELECT alias, project_id FROM project_aliases').all()
  const squashedText = squash(text)
  const scored = active
    .map((project) => {
      const reasons = []
      let score = 0
      for (const row of aliases) {
        if (row.project_id === project.projectId && row.alias && text.includes(row.alias)) {
          score = Math.max(score, 0.95)
          reasons.push(`alias:${row.alias}`)
        }
      }
      const base = basenameOf(project.rootPath)
      if (base && text.includes(base)) {
        score = Math.max(score, 0.8)
        reasons.push(`basename:${base}`)
      }
      if (base && squashedText.includes(squash(base))) {
        score = Math.max(score, 0.8)
        reasons.push(`basename-normalized:${base}`)
      }
      const baseNoDate = stripDatePrefix(base)
      if (baseNoDate && baseNoDate !== base && baseNoDate.length >= 3 && squashedText.includes(squash(baseNoDate))) {
        score = Math.max(score, 0.78)
        reasons.push(`basename-short:${baseNoDate}`)
      }
      if (project.title && text.includes(project.title.toLowerCase())) {
        score = Math.max(score, 0.8)
        reasons.push(`title:${project.title}`)
      }
      if (project.title && squashedText.includes(squash(project.title))) {
        score = Math.max(score, 0.8)
        reasons.push(`title-normalized:${project.title}`)
      }
      const titleNoDate = stripDatePrefix(project.title)
      if (titleNoDate && titleNoDate !== project.title && titleNoDate.length >= 3 && squashedText.includes(squash(titleNoDate))) {
        score = Math.max(score, 0.78)
        reasons.push(`title-short:${titleNoDate}`)
      }
      if (senderLower && Array.isArray(wsSources[project.workspaceId])) {
        const hitSrc = wsSources[project.workspaceId].some((e) => e && (!sourceLower || !e.source || String(e.source).toLowerCase() === sourceLower) && String(e.name || '').toLowerCase() === senderLower)
        if (hitSrc) {
          score = Math.max(score, 0.72)
          reasons.push(`bound-source:${options.sender}`)
        }
      }
      return { project, score, reasons }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)

  const top = scored[0]
  const tied = top ? scored.filter((item) => item.score === top.score) : []
  if (top && top.score >= 0.8 && tied.length === 1) {
    return { project: top.project, confidence: top.score, reasons: top.reasons, candidates: scored }
  }
  if (active.length === 1 && !top) {
    return { project: active[0], confidence: 0.6, reasons: ['single-active-project'], candidates: [] }
  }

  throw new HubError('WORKSPACE_AMBIGUOUS', 409, '无法唯一确定需求归属，请指定 projectId/workspaceId', {
    candidates: (scored.length ? scored : active.map((project) => ({ project, score: 0, reasons: [] })))
      .slice(0, 5)
      .map((item) => ({
        projectId: item.project.projectId,
        workspaceId: item.project.workspaceId,
        title: item.project.title,
        rootPath: item.project.rootPath,
        score: item.score,
        reasons: item.reasons
      })),
    suggestion: workspaceSuggestion(scored)
  })
}

function authorizeExplicitProject(db, input) {
  if (input.projectId) {
    const row = db.prepare("SELECT * FROM projects WHERE project_id = ? AND state <> 'retired'").get(String(input.projectId))
    if (!row) throw new HubError('WORKSPACE_NOT_REGISTERED', 409, '指定的项目未注册', { projectId: input.projectId })
    return {
      projectId: row.project_id,
      workspaceId: row.workspace_id,
      title: row.title,
      rootPath: row.root_path,
      memoryDirName: row.memory_dir_name
    }
  }
  if (input.workspaceId) {
    const project = findProjectByWorkspace(db, String(input.workspaceId))
    if (!project || project.state === 'retired') {
      throw new HubError('WORKSPACE_NOT_REGISTERED', 409, '指定的工作区未注册项目身份', {
        workspaceId: input.workspaceId
      })
    }
    return {
      projectId: project.projectId,
      workspaceId: project.workspaceId,
      title: project.title,
      rootPath: project.rootPath,
      memoryDirName: project.memoryDirName
    }
  }
  return null
}

function deriveTitle(textValue) {
  const firstLine = String(textValue || '').split(/\r?\n/).find((line) => line.trim()) || ''
  const cleaned = firstLine.replace(/^[#>\-*\s]+/, '').trim()
  return cleaned.length > 80 ? `${cleaned.slice(0, 80)}…` : cleaned
}

function hashRequest(value) {
  return createHash('sha256')
    .update(JSON.stringify(value, Object.keys(value).sort()))
    .digest('hex')
}

/**
 * 统一需求入口。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{
 *   text: string,
 *   source?: string,
 *   channel?: string,
 *   sourceLabel?: string,
 *   sender?: string,
 *   actor?: string,
 *   projectId?: string,
 *   workspaceId?: string,
 *   targetTaskId?: string,
 *   intent?: 'append' | 'serial' | 'parallel',
 *   title?: string,
 *   enqueue?: boolean,
 *   sourceRef?: string,
 *   idempotencyKey?: string,
 *   attribution?: {
 *     projectId?: string,
 *     confidence?: number,
 *     reason?: string,
 *     alternatives?: Array<{ projectId?: string, workspaceId?: string, confidence?: number, reason?: string }>
 *   },
 *   now?: number
 * }} input
 */
export function ingestRequirement(db, input) {
  // source/channel 都接受：source 是渠道 key（历史命名），channel 是同一概念的新写法。
  const channelKey = normalizeSourceKey(input.channel || input.source || 'direct')
  const label = input.sourceLabel ? String(input.sourceLabel).trim().slice(0, 40) : ''
  let channel = getSource(db, channelKey)
  if (!channel || (label && label !== channel.label)) {
    channel = registerSource(db, { key: channelKey, label, now: input.now })
  }
  if (!channel.enabled) {
    throw new HubError('SOURCE_DISABLED', 403, '该来源已被停用', { source: channelKey })
  }
  const text = String(input.text || '').trim()
  if (!text) throw new HubError('VALIDATION', 400, '需求文本不能为空')
  if (text.length > MAX_REQUIREMENT) throw new HubError('VALIDATION', 400, '需求文本超长')

  const requestFingerprint = input.receiptFingerprint || hashRequest({
    text,
    projectId: input.projectId || null,
    workspaceId: input.workspaceId || null,
    targetTaskId: input.targetTaskId || null,
    intent: input.intent || null
  })
  const externalId = input.sourceRef ? String(input.sourceRef) : null
  if (externalId) {
    const prior = db
      .prepare('SELECT * FROM ingress_receipts WHERE source = ? AND external_id = ?')
      .get(channelKey, externalId)
    if (prior) {
      if (prior.request_hash !== requestFingerprint) {
        throw new HubError('INGRESS_CONFLICT', 409, '同一外部消息 id 对应了不同内容', { externalId })
      }
      return {
        task: getTask(db, prior.task_id),
        replayed: true,
        source: { key: channel.key, label: channel.label, kind: channel.kind },
        decision: { action: 'replay', confidence: 1, reasons: ['ingress-receipt'] }
      }
    }
  }

  const explicit = authorizeExplicitProject(db, input)
  const attribution = input.attribution && typeof input.attribution === 'object' ? input.attribution : null
  /* 模型判断是闲聊/确认/无需建卡：记一条归口历史后直接返回，不产生待确认或卡片。 */
  if (!explicit && attribution && attribution.action === 'ignore') {
    recordAttribution(db, {
      text,
      source: channelKey,
      decidedBy: 'ignored',
      reason: String(attribution.reason || '闲聊或无需建卡').slice(0, 200),
      candidates: [],
      now: input.now
    })
    return { ignored: true, reason: String(attribution.reason || '闲聊或无需建卡'), decision: { action: 'ignore' } }
  }
  let resolution = null
  const userExplicitAppend = Boolean(input.targetTaskId && input.intent === 'append')
  let ambiguity = null
  let modelAccepted = false
  if (explicit) {
    resolution = { project: explicit, confidence: 1, reasons: ['explicit'], candidates: [] }
  } else if (attribution) {
    /* 模型已经看过各工作区最近的需求：置信度够就直接落，不够只给带理由的候选。 */
    const ranked = resolveModelAttribution(db, attribution)
    const confidence = ranked.chosen ? ranked.chosen.score : 0
    if (ranked.chosen && confidence >= MODEL_AUTO_CONFIDENCE) {
      resolution = { project: ranked.chosen.project, confidence, reasons: ranked.chosen.reasons, candidates: [] }
      /* 模型认定是在补某张卡：直接走追加，不再建新卡。 */
      if (ranked.chosen.kind === 'task') {
        input.targetTaskId = ranked.chosen.task.taskId
        input.intent = ranked.chosen.intent || 'append'
      }
      modelAccepted = true
    } else {
      const list = ranked.ranked.length
        ? ranked.ranked
        : ranked.active.map((project) => ({ project, score: 0, reasons: [] }))
      ambiguity = new HubError('WORKSPACE_AMBIGUOUS', 409, '模型判断不准，请从建议里选一个', {
        candidates: list.slice(0, 5).map(toCandidate),
        suggestion: {
          kind: 'pick-workspace',
          message: '模型判断不准，请从建议里选一个',
          hint: '点候选即可落卡；属于还没登记的工作区，先在 dsh 里添加目录再提交',
          canCreateWorkspace: false
        },
        attribution: {
          confidence,
          reason: candidateReason({ reason: attribution.reason })
        }
      })
    }
  } else {
    try {
      resolution = resolveProjectForText(db, text, { source: channelKey, sender: input.sender })
    } catch (error) {
      if (!(error instanceof HubError)) throw error
      ambiguity = error
    }
  }

  const now = input.now ?? Date.now()
  /* 建卡模式：confirm 一律进待确认；auto 只在判得准时直接落卡。
   * confirmed=true 表示人已确认过，跳过模式判断，避免二次进队列。 */
  const confirmed = input.confirmed === true
  const createMode = channel.createMode === 'auto' ? 'auto' : 'confirm'
  /* 人已确认但连候选都没有：直接把归属问题抛回去，不要崩在下面的解引用上。 */
  if (confirmed && ambiguity) throw ambiguity
  /* 显式「追加到」是用户直接指令，不再进待确认（仅认用户原始输入，不认模型覆盖）。 */
  const explicitAppend = userExplicitAppend
  /* 2026-12-11：渠道「建卡前确认」优先于全局模型置信度阈值。
   * 以前 modelAccepted（置信度≥0.75）会一票否决 createMode==='confirm'，
   * 导致来源页设了 confirm 的渠道（微信等）在模型判得准时照样绕过落卡确认、
   * 直接建卡（群消息 99d34061 就是这么漏的）。现在只有 auto 渠道才允许
   * 模型高置信度自动落卡；confirm 渠道无论置信度多高都先进落卡确认队列，
   * 由人点「落卡」才建卡——来源页的设置必须说到做到。 */
  const autoAccept = modelAccepted && createMode === 'auto'
  if (!confirmed && !autoAccept && !explicitAppend && (createMode === 'confirm' || ambiguity)) {
    const candidates = ambiguity
      ? ambiguity.details.candidates || []
      : [toCandidate({ project: resolution.project, score: resolution.confidence })].concat(
          (resolution.candidates || [])
            .filter((item) => item.project.projectId !== resolution.project.projectId)
            .map(toCandidate)
        )
    /* 追加候选：先列「归属工作区自己的活跃卡」，再补全局关键词相近的卡。
     * 只按关键词全局排序会让噪音卡占满名额（2026-11-23 实测 #78：一条 MG 数据
     * 分析追问，本该追加到 MG 的「数据分析报告」，结果被视频/Super Agent/手机app/
     * 看板四张无关卡挤掉——MG 那张排第 9，而候选只留前 5）。 */
    try {
      const retrieved = retrieveRoutingCards(db, text, {})
      const ownWorkspaces = new Set(
        [resolution && resolution.project ? resolution.project.workspaceId : '']
          .concat(candidates.map((item) => item.workspaceId))
          .filter(Boolean)
      )
      const seenTask = new Set(candidates.filter((item) => item.kind === 'task').map((item) => item.taskId))
      const own = retrieved.cards.filter((item) => ownWorkspaces.has(item.card.workspaceId))
      const others = retrieved.cards.filter((item) => !ownWorkspaces.has(item.card.workspaceId))
      let ownAdded = 0
      for (const item of own.concat(others)) {
        if (candidates.length >= 5) break
        const card = item.card
        if (!card || !card.taskId || seenTask.has(card.taskId)) continue
        /* 同工作区最多占 3 个名额，剩下的留给全局相近卡，避免一边倒。 */
        if (ownWorkspaces.has(card.workspaceId) && ownAdded >= 3) continue
        seenTask.add(card.taskId)
        if (ownWorkspaces.has(card.workspaceId)) ownAdded += 1
        candidates.push({
          kind: 'task',
          projectId: item.projectId,
          workspaceId: card.workspaceId || '',
          taskId: card.taskId,
          intent: 'append',
          title: '追加到：' + card.title,
          rootPath: '',
          score: 0.2,
          reason: ownWorkspaces.has(card.workspaceId) ? '归属工作区里正在进行的卡片' : '与需求关键词相近的现有卡片'
        })
      }
    } catch { /* 检索失败保留原候选 */ }
    /* 仅在任务携带文件时才追加「新建工作区并放入文件」选项。 */
    try {
      const suggestion = suggestNewWorkspace(db, text, candidates, { attachments: input.attachments })
      if (suggestion) candidates.push(suggestion)
    } catch { /* 建议失败不影响原候选 */ }
    const storedAttachments = Array.isArray(input.attachments)
      ? input.attachments
          .filter((a) => a && typeof a === 'object' && (a.name || a.path))
          .slice(0, 12)
          .map((a) => ({
            name: String(a.name || '').slice(0, 120),
            path: String(a.path || '').slice(0, 400),
            size: Number(a.size) || 0,
            kind: String(a.kind || 'file').slice(0, 24)
          }))
      : []
    const pending = recordPending(db, {
      source: channelKey,
      externalId,
      requestHash: requestFingerprint,
      command: {
        projectId: input.projectId, workspaceId: input.workspaceId,
        targetTaskId: input.targetTaskId, intent: input.intent,
        title: input.title, enqueue: input.enqueue, actor: input.actor,
        idempotencyKey: input.idempotencyKey,
        attachments: storedAttachments
      },
      text,
      sender: input.sender,
      candidates,
      reason: ambiguity
        ? ambiguity.code === 'NO_PROJECTS'
          ? 'no-project'
          : 'low-confidence'
        : 'confirm',
      now
    })
    recordAttribution(db, {
      text,
      source: channelKey,
      decidedBy: attribution ? 'model' : explicit ? 'explicit' : 'rules',
      chosenProjectId: ambiguity ? '' : resolution.project.projectId,
      confidence: ambiguity ? 0 : resolution.confidence,
      reason: candidateReason({ reason: (attribution && attribution.reason) || (ambiguity ? ambiguity.message : '') }),
      candidates,
      pendingId: pending.id,
      modelProvider: input.attributionRoute && input.attributionRoute.provider,
      model: input.attributionRoute && input.attributionRoute.model,
      now
    })
    if (ambiguity) {
      /* 保留 409 契约，看板仍可在输入框下方就地给出候选；同时已经在队列里留了一份。 */
      throw new HubError(ambiguity.code, 409, ambiguity.message, {
        ...ambiguity.details,
        candidates: pending.candidates,
        pendingId: pending.id
      })
    }
    return {
      pending,
      created: false,
      task: null,
      source: { key: channel.key, label: channel.label, kind: channel.kind },
      decision: {
        action: 'pending',
        confidence: resolution.confidence,
        reasons: ['create-mode:confirm'],
        candidates: pending.candidates
      },
      project: {
        projectId: resolution.project.projectId,
        workspaceId: resolution.project.workspaceId,
        title: resolution.project.title,
        rootPath: resolution.project.rootPath,
        memoryDirName: resolution.project.memoryDirName
      }
    }
  }

  const project = resolution.project

  let target = null
  if (input.targetTaskId) {
    target = getTask(db, input.targetTaskId)
    if (target.projectId !== project.projectId) {
      throw new HubError('TASK_PROJECT_MISMATCH', 409, '目标卡片不属于解析出的项目', {
        taskId: target.id,
        taskProjectId: target.projectId,
        projectId: project.projectId
      })
    }
    if (target.state === 'done') {
      throw new HubError('TASK_CLOSED', 409, '目标卡片已归档，请新建后续卡', {
        taskId: target.id,
        state: target.state
      })
    }
  }

  const suggestion = classifyRelation(text)
  // 文本分类只作为建议：凡是改动已有卡片（追加/串联/并联），必须由调用方显式给出 intent。
  const intent = input.intent ? String(input.intent) : null
  if (intent && !['append', 'serial', 'parallel'].includes(intent)) {
    throw new HubError('VALIDATION', 400, 'intent 只能是 append/serial/parallel', { intent })
  }
  if (!target && intent) {
    throw new HubError('VALIDATION', 400, 'append/serial/parallel 必须同时提供 targetTaskId')
  }
  if (target && !intent) {
    throw new HubError('RELATION_AMBIGUOUS', 409, '无法判断是追加、串联还是并联，请显式指定 intent', {
      taskId: target.id,
      suggestion
    })
  }

  const actor = input.actor ? String(input.actor) : 'user'
  let result
  let action
  if (target && intent === 'append') {
    result = appendRequirement(db, {
      taskId: target.id,
      text,
      actor,
      sourceRef: externalId,
      idempotencyKey: input.idempotencyKey,
      now
    })
    action = 'append'
  } else if (target) {
    const relation = intent === 'serial' ? 'serial' : 'parallel'
    result = createTask(db, {
      projectId: project.projectId,
      parentTaskId: target.id,
      relation,
      title: input.title ? String(input.title) : deriveTitle(text),
      requirement: text,
      source: taskSourceEnum(channelKey),
      channel: channelKey,
      sourceRef: externalId,
      enqueue: true,
      actor,
      modelProvider: input.modelProvider,
      modelId: input.modelId,
      modelEffort: input.modelEffort,
      idempotencyKey: input.idempotencyKey,
      now
    })
    action = relation === 'serial' ? 'create_serial' : 'create_parallel'
  } else {
    result = createTask(db, {
      projectId: project.projectId,
      title: input.title ? String(input.title) : deriveTitle(text),
      requirement: text,
      source: taskSourceEnum(channelKey),
      channel: channelKey,
      sourceRef: externalId,
      enqueue: input.enqueue !== false,
      actor,
      /* 中枢输入框选的模型/推理强度：落到卡上，启动时用它。
       * 空串表示跟随宿主默认，不写进 card_meta。 */
      modelProvider: input.modelProvider,
      modelId: input.modelId,
      modelEffort: input.modelEffort,
      idempotencyKey: input.idempotencyKey,
      now
    })
    action = 'create_root'
  }

  if (externalId) {
    db.prepare(
      'INSERT INTO ingress_receipts(source, external_id, request_hash, task_id, sender, batch_id, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)'
    ).run(
      channelKey,
      externalId,
      requestFingerprint,
      result.task.id,
      input.sender ? String(input.sender).slice(0, 120) : '',
      input.batchId ? String(input.batchId).slice(0, 64) : '',
      now
    )
  }

  if (input.skipAttributionHistory !== true) recordAttribution(db, {
    text,
    source: channelKey,
    decidedBy: explicit ? 'explicit' : modelAccepted ? 'model' : 'rules',
    chosenProjectId: project.projectId,
    confidence: modelAccepted ? resolution.confidence : 1,
    reason: modelAccepted ? candidateReason({ reason: attribution.reason }) : '',
    taskId: result.task.id,
    modelProvider: input.attributionRoute && input.attributionRoute.provider,
    model: input.attributionRoute && input.attributionRoute.model,
    now
  })

  return {
    task: result.task,
    created: action !== 'append',
    source: { key: channel.key, label: channel.label, kind: channel.kind },
    decision: {
      action,
      relation: action === 'create_root' ? 'root' : action === 'append' ? 'append' : intent,
      confidence: modelAccepted ? resolution.confidence : 1,
      reasons: intent ? ['explicit-intent'] : modelAccepted ? ['model-attribution'] : ['explicit-root'],
      attribution: modelAccepted
        ? { by: 'model', confidence: resolution.confidence, reason: candidateReason({ reason: attribution.reason }) }
        : null,
      // 根卡场景下把文本信号一并返回，供 UI 提示“这句话像是在追加已有卡”。
      suggestion: action === 'create_root' ? suggestion : null
    },
    project: {
      projectId: project.projectId,
      workspaceId: project.workspaceId,
      title: project.title,
      rootPath: project.rootPath,
      memoryDirName: project.memoryDirName
    },
    epoch: result.epoch
  }
}

/**
 * 微信入口契约（待定项，本阶段不实现）。
 * 不改微信插件、不订阅会话、不读取聊天数据。
 */
export const WECHAT_INGRESS_CONTRACT = {
  status: 'not-implemented',
  requiredFields: {
    accountId: '接收消息的微信账号/机器人身份',
    chatId: '会话唯一 id（单聊或群）',
    chatType: 'dm | group',
    messageId: '消息唯一 id，用于 ingress_receipts 去重',
    senderId: '发送者 id',
    sentAt: '发送时间（毫秒）',
    text: '消息正文；附件需另行定义',
    quotedMessageId: '可选，回复引用',
    isAtBot: '群聊中是否 @ 了中枢'
  },
  openQuestions: [
    '允许接入哪些会话：仅白名单会话，还是全部？',
    '群聊触发条件：仅 @ 中枢，还是关键词/全部消息？',
    '如何判定“新需求”而非闲聊：规则（@ + 动词/项目名）还是模型分类？置信度阈值多少？',
    '一个微信群对应一个项目，还是按消息内容归口？',
    '同一会话连续多条消息是否合并为一条需求？合并窗口多长？',
    '附件（图片/文件/语音）是否入库，存哪里？',
    '自己账号发出的消息是否忽略？多人群聊如何区分需求提出人？',
    '消息编辑/撤回是否要同步修正需求？',
    '隐私边界：哪些内容允许离开本机？'
  ]
}

/** 微信入口占位：明确失败，避免误以为已支持。 */
export function ingestWeChat() {
  throw new HubError('NOT_IMPLEMENTED', 501, '微信入口仅保留契约位，当前未实现', {
    contract: WECHAT_INGRESS_CONTRACT
  })
}

/** 选取待确认项：优先匹配当前推送给用户的 meta.notify_active_pending，否则 FIFO（pending_id ASC）与通知推送对齐。 */
function pickPendingForCommand(db, source, sender) {
  try {
    const activeRow = db.prepare("SELECT value FROM meta WHERE key = 'notify_active_pending'").get()
    const activeId = activeRow ? Number(activeRow.value) : 0
    if (Number.isInteger(activeId) && activeId > 0) {
      const hit = sender
        ? db.prepare("SELECT * FROM ingress_pending WHERE pending_id = ? AND status = 'pending' AND source = ? AND sender = ?").get(activeId, source, sender)
        : db.prepare("SELECT * FROM ingress_pending WHERE pending_id = ? AND status = 'pending' AND source = ?").get(activeId, source)
      if (hit) return hit
    }
  } catch { /* 读取失败退回 FIFO */ }
  return sender
    ? db.prepare("SELECT * FROM ingress_pending WHERE status = 'pending' AND source = ? AND sender = ? ORDER BY pending_id ASC LIMIT 1").get(source, sender)
    : db.prepare("SELECT * FROM ingress_pending WHERE status = 'pending' AND source = ? ORDER BY pending_id ASC LIMIT 1").get(source)
}

/** 用户在待确认期间直接发了新内容：把该来源待确认标记为被替代，不写驳回历史。 */
export function supersedeLatestPending(db, input = {}) {
  const source = String(input.source || '')
  if (!source || source === 'direct') return null
  const sender = String(input.sender || '')
  const row = pickPendingForCommand(db, source, sender)
  if (!row) return null
  db.prepare("UPDATE ingress_pending SET status = 'rejected', note = ?, resolved_at = ? WHERE pending_id = ?")
    .run('被新消息替代', input.now ?? Date.now(), row.pending_id)
  return row.pending_id
}
