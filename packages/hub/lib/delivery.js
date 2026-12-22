import { randomUUID } from 'node:crypto'
import { latestAssignment, activeAssignment } from './assignments.js'
import { acknowledgeTaskInput, getTask, recordTaskInputDelivery } from './ledger.js'
import { markOutgoing } from './echo-guard.js'

// Existing-session input is a user message, not a scheduler claim. The native
// Session inbox owns ordering; delivery never acquires or releases project locks.
function serviceOf(ctx, name) {
  try { return (typeof ctx?.get === 'function' ? ctx.get(name) : null) || ctx?.[name] } catch { return undefined }
}

export function sessionIdForTask(db, taskId) {
  return latestAssignment(db, taskId)?.sessionId || getTask(db, taskId)?.assignmentSessionId || ''
}

export function promptTextFor(db, taskId, text) {
  const saved = db.prepare('SELECT text FROM requirements WHERE task_id=? ORDER BY version DESC LIMIT 1').get(taskId)
  return String(text ?? saved?.text ?? getTask(db, taskId)?.title ?? '').trim()
}

export async function deliverRequirement(db, ctx, input = {}) {
  const task = getTask(db, input.taskId)
  if (!task) return { delivered: false, reason: '卡片不存在' }
  const sessionId = sessionIdForTask(db, task.id)
  if (!sessionId) return { delivered: false, reason: '这张卡还没有会话；需求已保存，请先创建会话' }
  const claim = db.prepare('SELECT workspace_id FROM session_workspace_claims WHERE session_id=?').get(sessionId)
  if (claim && claim.workspace_id !== task.workspaceId) {
    return { delivered: false, sessionId, reason: '会话已归属其他工作区，与卡片归属不一致；需求已保存，请先统一归属再运行' }
  }
  const node = db.prepare('SELECT status,stale_session_ids FROM workspace_nodes WHERE workspace_id=?').get(task.workspaceId)
  if (node && node.status !== 'available') return { delivered: false, sessionId, reason: '工作区目录待定位，需求已保存' }
  if (node) {
    let stale
    try { stale = JSON.parse(node.stale_session_ids || '[]') } catch { return { delivered: false, sessionId, reason: '会话位置暂不可核实，需求已保存' } }
    if (stale.includes(sessionId)) return { delivered: false, sessionId, reason: '此会话仍使用旧目录，请在新目录接续会话' }
  }
  const controller = serviceOf(ctx, 'sessionController')
  if (typeof controller?.prompt !== 'function') return { delivered: false, sessionId, reason: '宿主没有可用的会话投递服务' }
  const assignment = activeAssignment(db, task.id)
  const text = promptTextFor(db, task.id, input.text)
  const normalize = value => String(value || '').replace(/\s+/g, ' ').trim()
  const requirements = db.prepare('SELECT version,text FROM requirements WHERE task_id=? ORDER BY version DESC').all(task.id)
  const matched = requirements.find(row => (!input.requirementVersion || row.version === input.requirementVersion) && normalize(row.text) === normalize(text))
  const requirementVersion = matched?.version ?? null
  const requestId = input.requestId || randomUUID()
  let warning = ''
  try {
    const signal = input.signal ?? new AbortController().signal
    signal.throwIfAborted()
    /* 先登记「这条是我们自己发出去的」，会话回放 user/message 时会被认领掉，
     * 不会在中枢再记一版需求（否则版本号每投递一次就膨胀一次）。 */
    markOutgoing(sessionId, text)
    const result = await controller.prompt({ requestId, sessionId, mode: 'queue',
      content: [{ type: 'text', text }] }, signal)
    if (result?.accepted !== true) throw new Error('宿主未确认接收需求')
  } catch (error) {
    return { delivered: false, sessionId, reason: `投递失败：${String(error.message || error)}` }
  }
  try {
    if (requirementVersion) recordTaskInputDelivery(db, { taskId: task.id, sessionId, requirementVersion, requestId, now: input.now })
    // Acknowledge only an existing matching round. Never create a round for a
    // chat message, and never move/renew somebody else's execution lease.
    if (requirementVersion && assignment?.sessionId === sessionId && assignment.fence === task.fence && assignment.owner) {
      acknowledgeTaskInput(db, { taskId: task.id, assignmentId: assignment.id, fence: assignment.fence,
        actor: assignment.owner, requirementVersion, now: input.now })
    }
  } catch (error) { warning = `已进入会话队列，回执记录暂未完成，请勿重复发送：${String(error.message || error)}` }
  return { delivered: true, queued: true, sessionId, requirementVersion, requestId, warning }
}
