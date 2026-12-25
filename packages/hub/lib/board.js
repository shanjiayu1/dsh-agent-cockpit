import { createHash, randomUUID } from 'node:crypto'
import { latestAssignment } from './assignments.js'
import { readMetaNumber, tx, writeMeta } from './db.js'
import { HubError } from './errors.js'
import { currentEpoch, getOpenQuestion, isDeletedCard, projectTask } from './ledger.js'
import { classifyStage, legacyColumnOf } from './stage.js'

/**
 * 看板迁移适配层。
 *
 * 只做两件事：
 *   1. 把任务库投影成看板当前认识的 board 形状（GET，只读）；
 *   2. 一次性把旧 board.json 导入任务库（显式调用，不在路由里暴露）。
 * 绝不写 board.json —— 迁移完成前，board.json 仍由 dsh-my-taskboard 唯一写入。
 */

const HUB_COLUMNS = [
  { id: 'todo', title: '待办' },
  { id: 'doing', title: '进行中' },
  { id: 'done', title: '已完成' }
]

const LEGACY_COLUMNS = [
  { id: 'todo', title: '待办' },
  { id: 'doing', title: '进行中' },
  { id: 'done', title: '已完成' }
]

/**
 * 状态 → 列。四态模型下只有三列：
 *   待办   todo
 *   进行中 queued / running
 *   已完成 done（人工归档）
 * 旧库里可能还残留 review / idle / waiting / failed / blocked 等历史状态，
 * 这里统一兜底到「进行中」，避免历史数据从界面上消失。
 */
function columnOf(state, mode) {
  if (mode === 'legacy3') return legacyColumnOf(state)
  switch (state) {
    case 'todo':
      return 'todo'
    case 'done':
      return 'done'
    default:
      return 'doing'
  }
}

function historyOf(db, task) {
  const rows = db
    .prepare('SELECT version, kind, text, error, created_at FROM requirements WHERE task_id = ? ORDER BY version')
    .all(task.id)
  return rows.map((row) => ({
    id: `req-${task.id}-${row.version}`.slice(0, 64),
    kind: row.kind === 'followup' ? 'followup' : 'task',
    text: row.text,
    at: row.created_at,
    error: row.error || ''
  }))
}

/** tasks.card_meta 是迁移期 JSON；坏数据只丢字段，不让整板投影失败。 */
function metaOf(task) {
  try {
    const value = JSON.parse(task.cardMeta || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

function cursorOf(db) {
  return db.prepare('SELECT COALESCE(MAX(seq), 0) AS cursor FROM task_events').get().cursor
}

/** 单张任务卡 → { column, card, hub }，全量与增量共用，避免两套投影漂移。 */
function cardOf(db, row, mode) {
  const task = projectTask(row)
  const assignment = latestAssignment(db, task.id)
  const cardId = (task.legacyCardId || task.id).slice(0, 64)
  const question = task.state === 'waiting' && task.waitingKind === 'answer' ? getOpenQuestion(db, task.id) : null
  const delivery = assignment?.state !== 'ended' ? assignment?.delivery : null
  const execution = task.state === 'running' && assignment ? db.prepare('SELECT status,reason FROM execution_observations WHERE assignment_id=? AND fence=?').get(assignment.id, task.fence) : null
  const stage = classifyStage({ state: task.state, waitingKind: task.waitingKind, delivery })
  const meta = metaOf(task)
  const card = {
    id: cardId,
    title: task.title,
    note: task.note,
    workspaceId: task.workspaceId,
    // 来源：source 是入库类别（受 tasks.source CHECK 约束），channel 是具体渠道 key。
    source: task.source || 'direct',
    channel: task.channel || '',
    sourceRef: task.sourceRef || '',
    // 会话归属以「最新一轮派工」为准；tasks.assignment_session_id 只是迁移期回填。
    sessionId: assignment?.sessionId || task.assignmentSessionId || '',
    executionNotice: execution && execution.status !== 'running' ? execution.reason : delivery?.error || '',
    executionStatus: execution?.status || '',
    createdAt: task.createdAt,
    /* 计划执行时间：0 = 未定时。脑图的「待启动」只列真正定了时的卡。 */
    scheduleAt: Number.isFinite(task.scheduleAt) ? task.scheduleAt : 0,
    /* 被「停止」过的卡会被定时扫描跳过，界面上必须能看出来，
     * 否则「显示着定时 9:30、实际永不触发」会让人误以为定时生效了
     * （2026-12-01 实测：5 张卡全中，用户只好手动再发一遍追问）。 */
    endReason: typeof task.endReason === 'string' ? task.endReason : '',
    /* 软删除（2026-12-03）：删除时刻落在任务上，各端读这一个字段就够，
     * 不必再各自维护「已删除的卡」表。0 = 没删。
     * 是否真该隐藏由 deleted 决定（还要求删除时刻不早于最近一次启动）。 */
    deletedAt: Number(task.deletedAt) || 0,
    deleted: isDeletedCard(task),
    boardOrder: Number.isFinite(task.boardOrder) ? task.boardOrder : 0,
    // 旧板卡片字段原样回放：UI 组件不认识 hub.*，只认识这些。
    mode: typeof meta.mode === 'string' ? meta.mode : '',
    acpAgent: typeof meta.acpAgent === 'string' ? meta.acpAgent : '',
    acpModel: typeof meta.acpModel === 'string' ? meta.acpModel : '',
    acpEffort: typeof meta.acpEffort === 'string' ? meta.acpEffort : '',
    modelProvider: typeof meta.modelProvider === 'string' ? meta.modelProvider : '',
    modelId: typeof meta.modelId === 'string' ? meta.modelId : '',
    modelEffort: typeof meta.modelEffort === 'string' ? meta.modelEffort : '',
    launchedAt: Number.isFinite(meta.launchedAt) ? meta.launchedAt : 0,
    launchError: typeof meta.launchError === 'string' ? meta.launchError : '',
    forkSourceSessionId: typeof meta.forkSourceSessionId === 'string' ? meta.forkSourceSessionId : '',
    forkSourceStepId: typeof meta.forkSourceStepId === 'string' ? meta.forkSourceStepId : '',
    forkSourceNode: typeof meta.forkSourceNode === 'string' ? meta.forkSourceNode : '',
    forkSourceIndex: Number.isSafeInteger(meta.forkSourceIndex) ? meta.forkSourceIndex : 0,
    forkSourceAfterSeq: Number.isSafeInteger(meta.forkSourceAfterSeq) ? meta.forkSourceAfterSeq : 0,
    forkAtSeq: Number.isSafeInteger(meta.forkAtSeq) ? meta.forkAtSeq : 0,
    history: historyOf(db, task)
  }
  // 与 STEP1 H1 对齐：配置字段另存一份，新客户端不必从卡片顶层嗅探。
  card.config = {
    mode: card.mode,
    acpAgent: card.acpAgent,
    modelProvider: card.modelProvider,
    modelId: card.modelId,
    modelEffort: card.modelEffort
  }
  const hub = {
    taskId: task.id,
    projectId: task.projectId,
    threadKey: task.threadKey,
    state: task.state,
    stage,
    revision: task.revision,
    fence: task.fence,
    lease: task.lease,
    parentTaskId: task.parentTaskId,
    relation: task.relation,
    // 固化 4 列看板的兼容字段：待人回答时等于问题摘要；新客户端读 waiting.*。
    needsInputReason: task.waitingReason,
    waiting: task.waitingKind
      ? {
          kind: task.waitingKind,
          reason: task.waitingReason,
          since: task.waitingSince,
          question: question
            ? {
                id: question.id,
                question: question.question,
                options: question.options,
                allowCustom: question.allowCustom
              }
            : null
        }
      : null,
    retryCount: task.retryCount,
    maxRetries: task.maxRetries,
    failureKind: task.failureKind,
    endReason: task.endReason
  }
  return { column: columnOf(task.state, mode), card, hub }
}

/**
 * 任务库 → 看板 board 投影。
 *
 * 全量：since 缺省或 0，返回完整 board。
 * 增量：since = 客户端上次拿到的 cursor（task_events.seq 全局单调）。
 *   - since === cursor：没有任何新事件，board 返回 null；
 *   - since < cursor：只返回受影响任务的 { column, card, hub }；
 *   - since > cursor：客户端超前（库被还原/重建），退回全量并标记 resync。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ mode?: 'hub4' | 'legacy3', projectId?: string, limit?: number, since?: number, includeDeleted?: boolean }} [options]
 */
export function projectBoard(db, options = {}) {
  const mode = options.mode === 'legacy3' ? 'legacy3' : 'hub4'
  const epoch = currentEpoch(db)
  const cursor = cursorOf(db)
  const since = Number.isSafeInteger(options.since) && options.since > 0 ? options.since : 0

  if (since > 0 && since === cursor) {
    return {
      board: null,
      epoch,
      cursor,
      incremental: true,
      unchanged: true,
      changed: [],
      removed: []
    }
  }

  if (since > 0 && since < cursor) {
    const changedIds = db
      .prepare('SELECT DISTINCT task_id FROM task_events WHERE seq > ? ORDER BY task_id LIMIT 501')
      .all(since)
      .map((row) => row.task_id)
    // 超过单次上限就回退全量，宁可多传一次，也不让客户端拼出不完整看板。
    if (changedIds.length <= 500) {
      const clauses = []
      const params = []
      if (options.projectId) {
        clauses.push('project_id = ?')
        params.push(String(options.projectId))
      }
      const placeholders = changedIds.map(() => '?').join(',')
      clauses.push(`task_id IN (${placeholders})`)
      params.push(...changedIds)
      const rows = db
        .prepare(`SELECT * FROM tasks WHERE ${clauses.join(' AND ')} ORDER BY board_order ASC, created_at ASC, task_id ASC`)
        .all(...params)
      /* 删掉的卡要从客户端列表里「消失」，而不是留一张旧卡在那里不动。
       * 增量协议里唯一能表达删除的就是 removed：这里把本轮被删的卡 id 报上去。
       * 同时 changed 里不再带它们，免得客户端先删又加回来。 */
      const changed = []
      const removed = []
      for (const row of rows) {
        const projected = cardOf(db, row, mode)
        if (projected.card.deleted) removed.push(projected.card.id)
        else changed.push(projected)
      }
      /* 硬删除的卡在 tasks 里已经没有行了，上面那个循环根本看不到它。
       * 客户端却必须收到 removed，否则它会一直显示一张早就被删掉的卡
       * （直到下次全量刷新）。所以再从这一批事件里捞出「已硬删」的卡 id：
       * payload.cardId 是删除时写下的客户端认识的那个 id。 */
      const presentIds = new Set(rows.map((row) => row.task_id))
      const hardDeleted = db.prepare(
        `SELECT task_id, payload FROM task_events
          WHERE seq > ? AND kind = 'delete' ORDER BY seq`
      ).all(since)
      for (const event of hardDeleted) {
        if (presentIds.has(event.task_id)) continue
        let cardId = ''
        try { cardId = String(JSON.parse(event.payload || '{}').cardId || '') } catch { cardId = '' }
        if (!cardId) cardId = String(event.task_id).slice(0, 64)
        if (!removed.includes(cardId)) removed.push(cardId)
      }
      return {
        board: null,
        epoch,
        cursor,
        incremental: true,
        unchanged: false,
        changed,
        removed
      }
    }
  }

  const columns = (mode === 'legacy3' ? LEGACY_COLUMNS : HUB_COLUMNS).map((col) => ({ ...col, cards: [] }))
  const byId = new Map(columns.map((col) => [col.id, col]))

  const clauses = []
  const params = []
  if (options.projectId) {
    clauses.push('project_id = ?')
    params.push(String(options.projectId))
  }
  if (!options.includeDeleted) {
    clauses.push('COALESCE(deleted_at, 0) = 0')
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const limit = Number.isSafeInteger(options.limit) ? Math.min(Math.max(options.limit, 1), 500) : 500
  const rows = db
    .prepare(`SELECT * FROM tasks ${where} ORDER BY board_order ASC, created_at ASC, task_id ASC LIMIT ?`)
    .all(...params, limit)

  const hubTasks = {}
  for (const row of rows) {
    const { column, card, hub } = cardOf(db, row, mode)
    /* 软删除的卡不进看板（除非调用方明确要 includeDeleted，用于「回收站」类界面）。
     * 过滤放在投影层：各端只读一份数据，不必再各自实现「已删除的卡」。 */
    if (card.deleted && !options.includeDeleted) continue
    byId.get(column).cards.push(card)
    hubTasks[card.id] = hub
  }

  return {
    board: { version: 1, columns, hub: { epoch, tasks: hubTasks } },
    epoch,
    cursor,
    incremental: false,
    unchanged: false,
    resync: since > cursor,
    changed: [],
    removed: []
  }
}

function truncate(value, max) {
  const str = typeof value === 'string' ? value : ''
  return str.length > max ? str.slice(0, max) : str
}

function cardState(columnId, card) {
  if (columnId === 'done') return 'done'
  if (columnId === 'todo') return 'todo'
  // doing 列一律落 queued。旧版为了「已有 session 的卡不能直接重新 claim」
  // 把它们送进 review 由人确认；四态模型取消验收，改为落 queued 但不带租约，
  // 需要人再点一次执行才会 claim（不会再自动跑一遍）。
  return 'queued'
}

/**
 * 一次性导入旧 board.json。
 *
 * 导入策略（与 PLAN.md 一致）：
 *   - 只读输入对象，不修改来源文件；
 *   - todo → todo；doing → queued（不论有无 sessionId，四态下不再进 review）；
 *   - done → done；未知列 → todo；
 *   - 旧卡 history 变成需求版本，旧 sessionId 保留为 assignment_session_id；
 *   - 同一 legacy_card_id 不会重复导入；整次导入在一个事务内，失败全部回滚。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {any} board 已解析的 board.json 内容
 * @param {{ actor?: string, workspaceToProject?: Record<string, string>, now?: number, incremental?: boolean }} [options]
 */
export function importLegacyBoard(db, board, options = {}) {
  if (!board || typeof board !== 'object' || !Array.isArray(board.columns)) {
    throw new HubError('VALIDATION', 400, 'board 必须是含 columns 数组的对象')
  }
  if (!options.incremental && readMetaNumber(db, 'legacy_import_done', 0) === 1) {
    throw new HubError('IMPORT_ALREADY_DONE', 409, '旧看板已导入，拒绝重复导入')
  }

  const cards = []
  const seen = new Set()
  for (const column of board.columns) {
    const columnId = typeof column?.id === 'string' ? column.id : ''
    const list = Array.isArray(column?.cards) ? column.cards : []
    for (const card of list) {
      if (!card || typeof card !== 'object') continue
      const legacyCardId = typeof card.id === 'string' ? card.id.slice(0, 64) : ''
      const title = truncate(card.title, 500)
      if (!legacyCardId || !title) continue
      if (seen.has(legacyCardId)) {
        throw new HubError('VALIDATION', 400, '看板存在重复卡片 id，需先去重', { legacyCardId })
      }
      seen.add(legacyCardId)
      if (options.incremental && db.prepare('SELECT 1 FROM tasks WHERE legacy_card_id = ?').get(legacyCardId)) continue
      cards.push({ columnId, card, legacyCardId, title })
    }
  }

  const workspaceToProject = options.workspaceToProject || {}
  const unresolved = new Set()
  for (const item of cards) {
    const workspaceId = typeof item.card.workspaceId === 'string' ? item.card.workspaceId : ''
    const projectId = workspaceToProject[workspaceId]
      || (workspaceId
        ? db.prepare("SELECT project_id FROM projects WHERE workspace_id = ? AND state <> 'retired'").get(workspaceId)?.project_id
        : undefined)
    if (!projectId) unresolved.add(workspaceId || '(空 workspaceId)')
  }
  if (unresolved.size > 0) {
    throw new HubError('UNKNOWN_WORKSPACE', 409, '有卡片的工作区尚未注册项目身份', {
      workspaces: [...unresolved]
    })
  }

  const now = options.now ?? Date.now()
  const actor = options.actor ? String(options.actor) : 'import'

  return tx(db, () => {
    let imported = 0
    for (const item of cards) {
      const { card, columnId, legacyCardId, title } = item
      const workspaceId = String(card.workspaceId)
      const projectId = workspaceToProject[workspaceId]
        || db.prepare("SELECT project_id FROM projects WHERE workspace_id = ? AND state <> 'retired'").get(workspaceId).project_id

      const history = Array.isArray(card.history)
        ? card.history.filter((entry) => entry && typeof entry.text === 'string' && entry.text.trim())
        : []
      const initial = history.find((entry) => entry.kind === 'task') || history[0]
      const followups = history.filter((entry) => entry !== initial)
      const createdAt = Number.isFinite(card.createdAt) && card.createdAt > 0 ? card.createdAt : now
      const updatedAt = history.reduce(
        (max, entry) => (Number.isFinite(entry.at) && entry.at > max ? entry.at : max),
        createdAt
      )
      const state = cardState(columnId, card)
      const taskId = randomUUID()
      const legacySessionId =
        typeof card.sessionId === 'string' && card.sessionId ? card.sessionId.slice(0, 128) : null
      // 旧板顺序按列内下标落成 board_order；列之间不必连续，同列内保证可比即可。
      const columnIndex = cards.filter((other) => other.columnId === columnId).findIndex((other) => other.legacyCardId === legacyCardId)
      const boardOrder = columnIndex >= 0 ? columnIndex + 1 : 0
      const cardMeta = JSON.stringify({
        mode: truncate(card.mode, 64),
        acpAgent: truncate(card.acpAgent, 128),
        acpModel: truncate(card.acpModel, 128),
        acpEffort: truncate(card.acpEffort, 64),
        modelProvider: truncate(card.modelProvider, 128),
        modelId: truncate(card.modelId, 128),
        modelEffort: truncate(card.modelEffort, 64),
        launchedAt: Number.isFinite(card.launchedAt) ? card.launchedAt : 0,
        launchError: truncate(card.launchError, 500),
        forkSourceSessionId: truncate(card.forkSourceSessionId, 128),
        forkSourceStepId: truncate(card.forkSourceStepId, 128),
        forkSourceNode: truncate(card.forkSourceNode, 256),
        forkSourceIndex: Number.isSafeInteger(card.forkSourceIndex) ? card.forkSourceIndex : 0,
        forkSourceAfterSeq: Number.isSafeInteger(card.forkSourceAfterSeq) ? card.forkSourceAfterSeq : 0,
        forkAtSeq: Number.isSafeInteger(card.forkAtSeq) ? card.forkAtSeq : 0
      })

      db.prepare(
        `INSERT INTO tasks(task_id, legacy_card_id, project_id, workspace_id, source, source_ref, title, note, state,
                           priority, schedule_at, requirement_version, revision, fence, assignment_session_id,
                           board_order, card_meta, created_at, updated_at)
         VALUES(?, ?, ?, ?, 'import', ?, ?, ?, ?, 0, 0, ?, 1, 0, ?, ?, ?, ?, ?)`
      ).run(
        taskId,
        legacyCardId,
        projectId,
        workspaceId,
        legacyCardId,
        title,
        truncate(card.note, 4000),
        state,
        1 + followups.length,
        legacySessionId,
        boardOrder,
        cardMeta,
        createdAt,
        updatedAt
      )

      // 迁移映射：每张旧卡补一轮已结束的派工（seq=1），把旧 sessionId 迁到 assignments 上。
      // 都是 ended —— 导入的卡没有真正在跑的执行者；doing+session 卡进 review 是为了防重复执行，
      // 若标成 running 会被重启恢复误判成僵尸轮次。
      db.prepare(
        `INSERT INTO assignments(assignment_id, task_id, seq, state, session_id, owner, fence,
                                 started_at, ended_at, ended_reason, created_at, updated_at)
         VALUES(?, ?, 1, 'ended', ?, 'import', 0, ?, ?, 'import', ?, ?)`
      ).run(
        randomUUID(),
        taskId,
        legacySessionId,
        legacySessionId ? createdAt : null,
        now,
        createdAt,
        updatedAt
      )

      db.prepare(
        'INSERT INTO requirements(task_id, version, kind, text, source_ref, event_id, created_at) VALUES(?, 1, ?, ?, ?, NULL, ?)'
      ).run(taskId, 'initial', truncate(initial?.text || title, 8000), legacyCardId, Number(initial?.at) || createdAt)

      followups.forEach((entry, index) => {
        db.prepare(
          'INSERT INTO requirements(task_id, version, kind, text, source_ref, event_id, created_at) VALUES(?, ?, ?, ?, ?, NULL, ?)'
        ).run(
          taskId,
          index + 2,
          'followup',
          truncate(entry.text, 8000),
          legacyCardId,
          Number(entry.at) || updatedAt
        )
      })

      db.prepare(
        `INSERT INTO task_events(event_id, task_id, kind, actor, requirement_version, revision_before, revision_after, payload, at)
         VALUES(?, ?, 'import', ?, ?, 0, 1, ?, ?)`
      ).run(
        randomUUID(),
        taskId,
        actor,
        1 + followups.length,
        JSON.stringify({
          legacyCardId,
          legacyColumn: columnId,
          sessionId: card.sessionId || null,
          historyCount: history.length
        }),
        now
      )
      imported += 1
    }

    writeMeta(db, 'legacy_import_done', '1')
    writeMeta(db, 'legacy_import_hash', createHash('sha1').update(JSON.stringify(board)).digest('hex'))
    db.prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'epoch'").run()
    return { imported, epoch: currentEpoch(db) }
  })
}

/** 回滚用：把任务库导回旧三列 board（由调用方决定写到哪里，本函数不落盘）。 */
export function exportLegacyBoard(db) {
  return projectBoard(db, { mode: 'legacy3' }).board
}
