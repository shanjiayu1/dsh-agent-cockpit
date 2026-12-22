/**
 * 归口历史：每次「这句话落到哪个工作区」都留一条。
 *
 * 用途有两层：
 *   1. 看板「来源」页签里能回看最近需求原文、判定方式、最终落到哪；
 *   2. 下一次调模型前，把最近成功的「需求 → 工作区」作为参考放进画像，
 *      让同义说法不用每次从零判断。
 *
 * 只记文本与归属，不落模型原始输出；文本只在本地库里。
 */

const MAX_TEXT_CHARS = 4000
import { routingScore, routingSignature } from './routing-relevance.js'
import { currentSessionLocation } from './routing-context.js'
const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100

function clip(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** 记录一次判定。taskId 为空表示还在待确认；resolvePending 时会补上。 */
export function recordAttribution(db, input = {}) {
  const text = String(input.text || '').trim().slice(0, MAX_TEXT_CHARS)
  if (!text) return null
  const by = ['model', 'rules', 'explicit', 'confirm', 'rejected', 'dismissed'].includes(input.decidedBy) ? input.decidedBy : 'rules'
  const candidates = Array.isArray(input.candidates) ? input.candidates.slice(0, 5) : []
  const info = db
    .prepare(
      `INSERT INTO ingress_attributions(
         text, source, decided_by, chosen_project_id, confidence, reason,
         candidates, task_id, pending_id, model_provider, model, created_at
       ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      text,
      String(input.source || 'direct').slice(0, 40),
      by,
      String(input.chosenProjectId || '').slice(0, 64),
      Number.isFinite(input.confidence) ? Math.min(1, Math.max(0, input.confidence)) : 0,
      clip(input.reason, 200),
      JSON.stringify(candidates),
      String(input.taskId || '').slice(0, 64),
      Number(input.pendingId) || 0,
      String(input.modelProvider || '').slice(0, 120),
      String(input.model || '').slice(0, 200),
      Number(input.now) || Date.now()
    )
  /* 只保留最近 2000 条：历史是参考不是账本，避免库无限长。 */
  db.prepare(
    `DELETE FROM ingress_attributions
      WHERE attribution_id <= (
        SELECT attribution_id FROM ingress_attributions
         ORDER BY attribution_id DESC LIMIT 1 OFFSET 2000
      )`
  ).run()
  return Number(info.lastInsertRowid)
}

/** 待确认落地后回填归属与卡片；只改还没落卡的那条。 */
export function markAttributionResolved(db, input = {}) {
  const pendingId = Number(input.pendingId) || 0
  if (!pendingId) return 0
  const info = db
    .prepare(
      `UPDATE ingress_attributions
          SET chosen_project_id = ?, task_id = ?, decided_by = ?
        WHERE pending_id = ? AND task_id = ''`
    )
    .run(
      String(input.projectId || '').slice(0, 64),
      String(input.taskId || '').slice(0, 64),
      'confirm',
      pendingId
    )
  return info.changes || 0
}

/** 待确认被驳回：留痕，避免历史里一直显示「待确认」。 */
export function markAttributionRejected(db, input = {}) {
  const pendingId = Number(input.pendingId) || 0
  if (!pendingId) return 0
  const info = db
    .prepare(
      `UPDATE ingress_attributions
          SET decided_by = 'rejected', reason = ?
        WHERE pending_id = ? AND task_id = ''`
    )
    .run(clip(input.note || '已驳回', 200), pendingId)
  return info.changes || 0
}

/** 「已解决」是中性收尾：用户在别处处理完了，既不是驳回（负面证据），也没建卡。 
 * 记成 dismissed，不进 rejectedPlacements，不会压低下次同类消息的置信度。 */
export function markAttributionDismissed(db, input = {}) {
  const pendingId = Number(input.pendingId) || 0
  if (!pendingId) return 0
  const info = db
    .prepare(
      `UPDATE ingress_attributions
          SET decided_by = 'dismissed', reason = ?
        WHERE pending_id = ? AND task_id = ''`
    )
    .run(clip(input.note || '用户已自行处理', 200), pendingId)
  return info.changes || 0
}

function projectTitleOf(row) {
  return row.project_title || ''
}

/** 最近的判定记录（界面用）。 */
export function listAttributionHistory(db, input = {}) {
  const limit = Math.min(Math.max(Number(input.limit) || DEFAULT_LIMIT, 1), MAX_LIMIT)
  const rows = db
    .prepare(
      `SELECT a.*, p.title AS project_title
         FROM ingress_attributions a
         LEFT JOIN projects p ON p.project_id = a.chosen_project_id
        ORDER BY a.attribution_id DESC
        LIMIT ?`
    )
    .all(limit)
  return rows.map((row) => {
    let candidates = []
    try {
      candidates = JSON.parse(row.candidates || '[]')
    } catch {
      candidates = []
    }
    return {
      id: row.attribution_id,
      text: row.text,
      source: row.source,
      by: row.decided_by,
      projectId: row.chosen_project_id,
      projectTitle: projectTitleOf(row),
      confidence: Number(row.confidence) || 0,
      reason: row.reason,
      candidateCount: Array.isArray(candidates) ? candidates.length : 0,
      taskId: row.task_id,
      pendingId: row.pending_id,
      model: row.model ? { provider: row.model_provider, model: row.model } : null,
      createdAt: row.created_at
    }
  })
}

/** 供归口画像引用的「最近同类需求落在哪」；只取真正落过卡的记录。 */
export function recentPlacements(db, input = {}) {
  const limit = Math.min(Math.max(Number(input.limit) || 8, 1), 20)
  const rows = db
    .prepare(
      `SELECT a.*, p.title AS project_title, t.workspace_id, t.title AS task_title,
              COALESCE((SELECT resolved_at FROM ingress_pending WHERE pending_id = a.pending_id AND status = 'resolved'), a.created_at) AS feedback_at,
              t.state AS task_state, t.project_id AS current_project_id,
              COALESCE((SELECT session_id FROM assignments WHERE task_id = t.task_id ORDER BY seq DESC LIMIT 1), t.assignment_session_id) AS session_id
         FROM ingress_attributions a
         JOIN tasks t ON t.task_id = a.task_id
         LEFT JOIN projects p ON p.project_id = t.project_id
        WHERE a.chosen_project_id <> ''
          AND a.task_id <> ''
          AND a.decided_by IN ('model', 'rules', 'explicit', 'confirm')
        ORDER BY a.attribution_id DESC
        LIMIT ?`
    )
    .all(200)
    .sort((a, b) => routingScore(input.query, b.text) - routingScore(input.query, a.text) ||
      Number(['explicit', 'confirm'].includes(b.decided_by)) - Number(['explicit', 'confirm'].includes(a.decided_by)) || b.attribution_id - a.attribution_id)
  const out = []
  const seen = new Set()
  for (const row of rows) {
    const text = clip(row.text, 80)
    const workspace = projectTitleOf(row)
    if (!text || !workspace || seen.has(text)) continue
    seen.add(text)
    out.push({ text, workspace, projectId: row.current_project_id, workspaceId: row.workspace_id,
      previousProjectId: row.current_project_id === row.chosen_project_id ? '' : row.chosen_project_id,
      taskId: row.task_id, taskTitle: row.task_title, state: row.task_state,
      sessionId: row.session_id || '', sessionWorkspaceId: currentSessionLocation(db, row.session_id, row.workspace_id).workspaceId,
      evidence: ['explicit', 'confirm'].includes(row.decided_by) ? 'human-confirmed' : 'unconfirmed-prediction', createdAt: row.feedback_at,
      signature: routingSignature(row.text) })
    if (out.length >= limit) break
  }
  return out
}

/** A rejection is evidence of uncertainty, not proof that every candidate is wrong. */
export function rejectedPlacements(db, input = {}) {
  return db.prepare("SELECT text,reason,candidates,created_at FROM ingress_attributions WHERE decided_by = 'rejected' ORDER BY attribution_id DESC LIMIT 200").all()
    .map(row => ({ ...row, score: routingScore(input.query, row.text) }))
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score).slice(0, 6)
    .map(row => {
      let candidates = []
      try { candidates = JSON.parse(row.candidates || '[]').slice(0, 3).map(item => ({ projectId: item.projectId || '', taskId: item.taskId || '', intent: item.intent || '' })) } catch {}
      return { text: clip(row.text, 180), note: clip(row.reason, 160), candidates, createdAt: row.created_at,
        signature: routingSignature(row.text),
        meaning: '用户曾驳回此建议；未指定正确去处，不等于这些工作区永久不适用' }
    })
}
