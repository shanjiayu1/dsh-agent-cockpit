import { HubError } from './errors.js'
import { moveTask } from './ledger.js'

/* 会话归属声明：看板/大脑层的「这个会话算哪个工作区」。
 * 宿主把会话与 cwd 强绑定，没有 move/detach API；因此这里只做声明，
 * 不改 cwd、不搬历史、不写 ~/.dsh/storages/workspace.json。 */

const MAX_ID = 128

function text(value) {
  return String(value == null ? '' : value).trim()
}

function staleIds(row) {
  try {
    const list = JSON.parse(row.stale_session_ids || '[]')
    return Array.isArray(list) ? list : []
  } catch (error) {
    return []
  }
}

export function listSessionClaims(db) {
  const rows = db.prepare(
    'SELECT session_id, workspace_id, previous_workspace_id, updated_at FROM session_workspace_claims ORDER BY updated_at DESC'
  ).all()
  return {
    claims: rows.map(row => ({
      sessionId: row.session_id,
      workspaceId: row.workspace_id,
      previousWorkspaceId: row.previous_workspace_id || '',
      updatedAt: row.updated_at || 0
    }))
  }
}

/** 把运行时/原生 id 折算成中枢的正统 workspace_id。
 * 会话归属有时是按 DSH 的 native id 报上来的（workspace_nodes.native_id /
 * native_ids 里那个），而 memory 插件只认 workspace_id：直接存原生 id 会让
 * 它读 workspaces.json 时找不到节点，抛 MEMORY_BINDING_INVALID，整条记忆写入
 * 全挂（2026-11-25 实测）。 */
function canonicalWorkspaceId(db, raw) {
  const id = String(raw || '').trim()
  if (!id) return id
  try {
    const direct = db.prepare('SELECT workspace_id FROM workspace_nodes WHERE workspace_id = ?').get(id)
    if (direct) return direct.workspace_id
    const byNative = db.prepare('SELECT workspace_id FROM workspace_nodes WHERE native_id = ?').get(id)
    if (byNative) return byNative.workspace_id
    for (const row of db.prepare("SELECT workspace_id, native_ids FROM workspace_nodes WHERE native_ids LIKE ?").all('%' + id + '%')) {
      try {
        const list = JSON.parse(row.native_ids || '[]')
        if (Array.isArray(list) && list.includes(id)) return row.workspace_id
      } catch { /* 列里不是合法 JSON 就跳过 */ }
    }
  } catch { /* 表还没建好时按原值处理 */ }
  return id
}

export function setSessionClaim(db, { sessionId, workspaceId, previousWorkspaceId, now = Date.now() } = {}) {
  const sid = text(sessionId)
  const wid = canonicalWorkspaceId(db, text(workspaceId))
  if (!sid || sid.length > MAX_ID) throw new HubError('VALIDATION', 400, 'sessionId 不合法')
  if (!wid || wid.length > MAX_ID) throw new HubError('VALIDATION', 400, 'workspaceId 不合法')

  const target = db.prepare('SELECT workspace_id, status, stale_session_ids FROM workspace_nodes WHERE workspace_id = ?').get(wid)
  if (!target) throw new HubError('WORKSPACE_NOT_FOUND', 404, '目标工作区未在中枢登记')
  if (target.status !== 'available') throw new HubError('WORKSPACE_UNAVAILABLE', 423, '目标工作区目录待定位，暂不能迁入')
  if (staleIds(target).indexOf(sid) >= 0) {
    throw new HubError('SESSION_PATH_STALE', 409, '该会话属于旧目录，迁入也无法继续；请在新目录开新会话接续')
  }

  const current = db.prepare('SELECT workspace_id, previous_workspace_id, created_at, updated_at FROM session_workspace_claims WHERE session_id = ?').get(sid)
  if (current && current.workspace_id === wid) {
    return {
      claim: {
        sessionId: sid,
        workspaceId: wid,
        previousWorkspaceId: current.previous_workspace_id || '',
        updatedAt: current.updated_at || now
      },
      tasks: reconcileSessionClaims(db, { sessionId: sid, now })
    }
  }

  const previous = text(previousWorkspaceId).slice(0, MAX_ID) || (current ? current.workspace_id : '')
  db.prepare(
    `INSERT INTO session_workspace_claims(session_id, workspace_id, previous_workspace_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET
       workspace_id = excluded.workspace_id,
       previous_workspace_id = excluded.previous_workspace_id,
       updated_at = excluded.updated_at`
  ).run(sid, wid, previous, current ? (current.created_at || now) : now, now)

  try {
    db.prepare('INSERT INTO workspace_events(workspace_id, kind, payload, at) VALUES (?, ?, ?, ?)')
      .run(wid, 'session-claim', JSON.stringify({ sessionId: sid, previousWorkspaceId: previous }), now)
  } catch (error) {
    /* 事件只是审计，写不进去不影响归属 */
  }

  return { claim: { sessionId: sid, workspaceId: wid, previousWorkspaceId: previous, updatedAt: now },
    tasks: reconcileSessionClaims(db, { sessionId: sid, now }) }
}

/** Honor a user's existing drag choice; defer busy tasks and linked task trees.
 * Never move a native session/cwd or rewrite requirements/memories. */
export function reconcileSessionClaims(db, input = {}) {
  const rows = db.prepare(`SELECT t.task_id,t.title,t.state,t.parent_task_id,t.lease_owner,
      c.session_id,c.workspace_id,n.project_id,n.status,
      (SELECT COUNT(*) FROM tasks child WHERE child.parent_task_id=t.task_id) AS children,
      (SELECT COUNT(*) FROM assignments a WHERE a.task_id=t.task_id AND a.state<>'ended') AS active_assignments
    FROM tasks t JOIN session_workspace_claims c ON c.session_id=COALESCE(
      (SELECT session_id FROM assignments WHERE task_id=t.task_id ORDER BY seq DESC LIMIT 1),t.assignment_session_id)
    LEFT JOIN workspace_nodes n ON n.workspace_id=c.workspace_id
    WHERE t.workspace_id<>c.workspace_id AND t.state NOT IN ('done','cancelled','dropped')`).all()
  const moved = [], pending = []
  for (const row of rows) {
    if (input.sessionId && row.session_id !== input.sessionId) continue
    if (!row.project_id || row.status !== 'available' || row.state === 'running' || row.lease_owner ||
        row.active_assignments || row.parent_task_id || row.children) {
      pending.push({ taskId: row.task_id, reason: '任务正在执行、属于任务树或目标不可用，待安全时同步' })
      continue
    }
    try {
      moveTask(db, { taskId: row.task_id, targetProjectId: row.project_id,
        actor: 'user-session-drag', reason: '同步用户已确认的会话工作区归属', now: input.now ?? Date.now() })
      moved.push(row.task_id)
    } catch (error) { pending.push({ taskId: row.task_id, reason: String(error.message || error) }) }
  }
  return { moved, pending }
}
