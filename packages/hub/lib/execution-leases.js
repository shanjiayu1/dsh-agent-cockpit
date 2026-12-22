import { activeAssignment } from './assignments.js'
import { heartbeatTask, launchReport, getTask, settleObservedExecution, storeExecutionObservation } from './ledger.js'

/** Observe host Agents, never browser visibility. ctx.agents.get(sessionId) is
 * the installed dsh-agent public API. Unknown state is reconciled conservatively
 * by the ledger expiry guard, not mistaken for successful completion. */
export function refreshExecutionLeases(db, agents, now = Date.now()) {
  if (!agents || typeof agents.get !== 'function') return
  const rows = db.prepare("SELECT * FROM tasks WHERE state = 'running' AND (lease_owner = 'board' OR lease_owner LIKE 'board:%' OR lease_owner = 'hub-auto' OR lease_owner = 'hub-ingress')").all()
  for (const row of rows) {
    const assignment = activeAssignment(db, row.task_id)
    if (!assignment?.sessionId) continue
    const agent = agents.get(assignment.sessionId)
    if (!agent) continue
    if (agent.status === 'running' || now - assignment.startedAt < 30_000) {
      heartbeatTask(db, { taskId: row.task_id, actor: row.lease_owner, fence: row.fence, now })
      if (assignment.delivery?.error.startsWith('执行状态待核实')) {
        launchReport(db, { taskId: row.task_id, assignmentId: assignment.id, actor: row.lease_owner,
          sessionId: assignment.sessionId, status: 'started', now })
      }
    }
    // Idle alone cannot establish that background commands stopped. Leave the
    // Assignment and lock for explicit worker reporting / human verification.
  }
}

function service(ctx, key) {
  try { return (typeof ctx?.get === 'function' ? ctx.get(key) : null) || ctx?.[key] } catch { return undefined }
}

/** Own passive monitoring independently of page lifetimes. No cancellation of
 * an Agent, no prompt delivery, and no automatic success/verification. */
export class ExecutionMonitor {
  constructor({ db, ctx, now = () => Date.now(), graceMs = 30000, launchTimeoutMs = 120000, timeoutMs = 3000 }) {
    Object.assign(this, { db, ctx, now, graceMs, launchTimeoutMs, timeoutMs })
    this.closed = false
    this.inFlight = null
    this.abort = new AbortController()
  }
  run() {
    if (this.closed) return Promise.resolve({ observations: [] })
    if (this.inFlight) return this.inFlight
    this.inFlight = this.runNow().finally(() => { this.inFlight = null })
    return this.inFlight
  }
  async close() { this.closed = true; this.abort.abort(); await this.inFlight }
  async runNow() {
    const rows = this.db.prepare(`SELECT t.* FROM tasks t LEFT JOIN assignments a ON a.task_id=t.task_id AND a.state<>'ended'
      LEFT JOIN execution_observations o ON o.assignment_id=a.assignment_id
      WHERE t.state='running' AND (t.lease_owner='board' OR t.lease_owner LIKE 'board:%' OR t.lease_owner='hub-ingress' OR t.lease_owner='hub-auto')
      ORDER BY COALESCE(t.lease_expires_at,0) ASC, COALESCE(o.observed_at,0) ASC LIMIT 32`).all()
    const observations = await Promise.all(rows.map(row => this.inspect(row).catch(error => ({ taskId: row.task_id, status: 'unknown', reason: String(error.message || error) }))))
    return { observations }
  }
  async inspect(row) {
    const assignment = activeAssignment(this.db, row.task_id)
    if (!assignment?.sessionId || assignment.fence !== row.fence) return { taskId: row.task_id, status: 'unknown', reason: '派工未绑定会话' }
    const now = this.now()
    const context = { taskId: row.task_id, assignmentId: assignment.id, fence: row.fence,
      actor: row.lease_owner, sessionId: assignment.sessionId, requirementVersion: row.requirement_version, now }
    const old = this.db.prepare('SELECT * FROM execution_observations WHERE assignment_id=?').get(assignment.id)
    const agents = service(this.ctx, 'agents')
    const controller = service(this.ctx, 'sessionController')
    const timer = new AbortController()
    const timeout = setTimeout(() => timer.abort(new Error('执行状态读取超时')), this.timeoutMs)
    const signal = AbortSignal.any([this.abort.signal, timer.signal])
    const bounded = work => new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason || new Error('读取取消'))
      if (signal.aborted) return abort()
      signal.addEventListener('abort', abort, { once: true })
      Promise.resolve().then(work).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    })
    const record = (status, reason, cursor = null, idleSince = null) => {
      if (this.closed) return { taskId: row.task_id, status: 'closed' }
      const saved = storeExecutionObservation(this.db, { ...context, status, reason, cursor, idleSince })
      return { taskId: row.task_id, status: saved ? status : 'changed', reason, cursor }
    }
    const renew = () => {
      const fresh = getTask(this.db, row.task_id)
      if (fresh.state === 'running' && fresh.fence === row.fence && fresh.lease?.owner === row.lease_owner &&
          activeAssignment(this.db, row.task_id)?.id === assignment.id) {
        heartbeatTask(this.db, { taskId: row.task_id, fence: row.fence, actor: row.lease_owner, now })
        if (assignment.delivery?.error.startsWith('执行状态待核实')) {
          launchReport(this.db, { taskId: row.task_id, assignmentId: assignment.id, sessionId: assignment.sessionId,
            actor: row.lease_owner, status: 'started', now })
        }
      }
    }
    try {
      if (typeof controller?.state !== 'function') {
        if (agents?.get(assignment.sessionId)?.status === 'running') renew()
        return record('unknown', '宿主状态接口不可用，需核实执行；未自动重派')
      }
      const first = await bounded(() => controller.state({ sessionId: assignment.sessionId }, signal))
      if (!first || typeof first.running !== 'boolean' || !Array.isArray(first.pendingInput) ||
          !(first.queue === null || Array.isArray(first.queue)) || !Number.isSafeInteger(first.cursor)) throw new Error('宿主执行状态格式不可核实')
      if (first.pendingInput.length) {
        renew()
        return record('input-required', first.pendingInput.includes('approval') ? '等待审批，执行仍受保护' : '等待用户回答，执行仍受保护', first.cursor)
      }
      if (first.running || (first.queue || []).length) {
        renew()
        return record('running', (first.queue || []).length ? '会话仍有排队输入' : '宿主确认正在运行', first.cursor)
      }
      if (typeof this.ctx?.waterfall !== 'function') return record('unknown', '无法核实终端及 ACP 后台活动，保留执行保护', first.cursor)
      const activity = await bounded(() => this.ctx.waterfall('workspace/session-activity', { sessionId: assignment.sessionId }, () => Promise.resolve([])))
      if (!Array.isArray(activity)) throw new Error('后台活动状态不可核实')
      if (activity.length) {
        renew()
        return record('background', '终端、ACP 或其他后台活动仍在运行', first.cursor)
      }
      const agent = agents?.get(assignment.sessionId)
      if (agent?.status === 'running') { renew(); return record('running', '会话刚恢复执行', first.cursor) }
      if (agent && typeof agent.whenIdle === 'function') await bounded(() => agent.whenIdle())
      const latest = await bounded(() => controller.state({ sessionId: assignment.sessionId }, signal))
      if (!latest || typeof latest.running !== 'boolean' || !Array.isArray(latest.pendingInput) ||
          !(latest.queue === null || Array.isArray(latest.queue))) throw new Error('复查执行状态格式不可核实')
      if (latest.cursor !== first.cursor || latest.running || latest.pendingInput.length || latest.queue?.length ||
          agents?.get(assignment.sessionId)?.status === 'running') return record('changing', '会话状态正在变化，稍后再核实', latest.cursor ?? null)

      let events = []
      const live = agents?.get(assignment.sessionId)?.session
      if (typeof live?.ownEvents === 'function') events = [...live.ownEvents()].slice(-500)
      else if (typeof controller.events === 'function') {
        const page = await bounded(() => controller.events({ address: { kind: 'session', sessionId: assignment.sessionId }, maxMessages: 4 }, signal))
        events = (page.records || []).map(item => item.event || item).filter(item => item?.type)
        if (Number.isSafeInteger(page.cursor) && page.cursor !== latest.cursor) return record('changing', '会话事件刚更新，稍后再核实', page.cursor)
      }
      const users = events.filter(event => event.type === 'user/message' && event.time >= (assignment.startedAt || assignment.createdAt))
      let deliveredVersion = assignment.inputAcceptedAt ? assignment.acknowledgedRequirementVersion : 0
      const expected = this.db.prepare('SELECT version,text FROM requirements WHERE task_id=?').all(row.task_id)
      const normalized = value => String(value || '').replace(/\s+/g, ' ').trim()
      for (const event of users) {
        const text = (event.data?.content || []).filter(part => part.type === 'text').map(part => part.text).join('\n')
        const match = /中枢需求版本[：:]\s*(\d+)/u.exec(text)
        if (match) deliveredVersion = Math.max(deliveredVersion, Number(match[1]))
        // Current UI keeps bookkeeping out of the user's prompt. Persisted
        // exact user text is also positive receipt evidence for that version.
        for (const requirement of expected) {
          if (normalized(text) && normalized(text) === normalized(requirement.text)) deliveredVersion = Math.max(deliveredVersion, requirement.version)
        }
      }
      const end = events.filter(event => event.type === 'turn/end' && event.time >= (assignment.startedAt || assignment.createdAt)).at(-1)
      const lastUser = users.at(-1)
      const ended = (end && lastUser && end.seq > lastUser.seq) || !!assignment.inputAcceptedAt
      const status = ended ? 'idle' : 'launch-idle'
      const stableSince = old?.status === status && old.cursor === latest.cursor && old.idle_since != null ? old.idle_since : now
      const idleSince = Math.max(stableSince, assignment.inputAcceptedAt || 0, row.updated_at)
      const age = now - (assignment.startedAt || assignment.createdAt)
      const reason = ended ? '已检测到回合结束，正核实空闲及后台活动' : '会话空闲，正核实是否尚未成功投递'
      const result = record(status, reason, latest.cursor, idleSince)
      if (result.status === 'changed' || now - idleSince < this.graceMs || age < this.graceMs || (!ended && age < this.launchTimeoutMs)) return result
      // Last proof after every asynchronous read: both state and activity must
      // still be empty. The ledger then checks the exact round and input version.
      const finalActivity = await bounded(() => this.ctx.waterfall('workspace/session-activity', { sessionId: assignment.sessionId }, () => Promise.resolve([])))
      const final = await bounded(() => controller.state({ sessionId: assignment.sessionId }, signal))
      if (!Array.isArray(finalActivity) || finalActivity.length || final.running || final.cursor !== latest.cursor ||
          typeof final.running !== 'boolean' || !Array.isArray(final.pendingInput) || final.pendingInput.length ||
          !(final.queue === null || Array.isArray(final.queue)) || final.queue?.length || agents?.get(assignment.sessionId)?.status === 'running') {
        return record('changing', '释放前检测到新的执行或输入，已保留执行保护', final.cursor ?? null)
      }
      if (this.closed) return { taskId: row.task_id, status: 'closed' }
      settleObservedExecution(this.db, { ...context, cursor: final.cursor, deliveredVersion: ended ? deliveredVersion : 0,
        reason: ended ? '回合已结束且持续空闲，无待处理输入或后台活动' : '启动后未收到有效投递，持续空闲且无后台活动' })
      return { taskId: row.task_id, status: 'released', reason: '已释放执行锁，任务未验收' }
    } catch (error) {
      if (this.closed) return { taskId: row.task_id, status: 'closed' }
      if (error.code === 'session/not-found' && !agents?.get(assignment.sessionId) && typeof this.ctx?.waterfall === 'function') {
        try {
          const activity = await bounded(() => this.ctx.waterfall('workspace/session-activity', { sessionId: assignment.sessionId }, () => Promise.resolve([])))
          if (Array.isArray(activity) && !activity.length) {
            const idleSince = old?.status === 'missing' && old.idle_since != null ? old.idle_since : now
            const result = record('missing', '宿主确认会话不存在，正在核实后台活动后回收', null, idleSince)
            if (result.status !== 'changed' && now - idleSince >= this.graceMs && now - assignment.createdAt >= this.launchTimeoutMs) {
              let missing = false
              try { await bounded(() => controller.state({ sessionId: assignment.sessionId }, signal)) } catch (again) { missing = again.code === 'session/not-found' }
              const rest = await bounded(() => this.ctx.waterfall('workspace/session-activity', { sessionId: assignment.sessionId }, () => Promise.resolve([])))
              if (missing && Array.isArray(rest) && !rest.length && !agents?.get(assignment.sessionId) && !this.closed) {
                settleObservedExecution(this.db, { ...context, deliveredVersion: 0, cursor: null, reason: '会话确认不存在且无后台活动' })
                return { taskId: row.task_id, status: 'released', reason: '会话不存在，已释放执行锁' }
              }
            }
            return result
          }
        } catch { /* A failed missing-session verification is unknown, not stopped. */ }
      }
      return record('unknown', `执行状态待核实：${String(error.message || error).slice(0, 200)}`)
    } finally { clearTimeout(timeout) }
  }
}
