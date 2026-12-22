/**
 * 工作区建卡：把「在这张工作区里新建一张任务卡」收成一处实现，
 * 供 Agent 工具（hub_create_task）与以后的中枢入口共用。
 *
 * 只做三件事：校验标题 → 把工作区对应到 projects 行 → 交给 ledger.createTask。
 * 建卡不会启动会话：卡片照常走中枢队列/看板（默认 state=todo）。
 */
import { createTask } from './ledger.js'

/** 工作区 id → 中枢项目行（没有登记时返回 null）。 */
export function findProjectForWorkspace(db, workspaceId) {
  const id = String(workspaceId || '').trim()
  if (!id) return null
  try {
    return db
      .prepare('SELECT project_id, workspace_id, root_path, title, state FROM projects WHERE workspace_id = ?')
      .get(id) || null
  } catch {
    return null
  }
}

/**
 * @param {object} db
 * @param {{
 *   workspaceId: string,
 *   title: string,
 *   requirement?: string,
 *   note?: string,
 *   priority?: number,
 *   enqueue?: boolean,
 *   source?: string,
 *   sourceRef?: string,
 *   actor?: string,
 *   sync?: () => Promise<unknown>,
 * }} input  sync：项目行缺失时的补同步（通常是 workspaceManager.sync）
 * @returns {Promise<{ok: boolean, error?: string, taskId?: string, title?: string,
 *   state?: string, requirementVersion?: number, workspace?: string}>}
 */
export async function createCardInWorkspace(db, input = {}) {
  const workspaceId = String(input.workspaceId || '').trim()
  if (!workspaceId) return { ok: false, error: '缺少工作区' }
  const title = String(input.title || '').trim()
  if (!title) return { ok: false, error: '卡片标题不能为空' }

  let project = findProjectForWorkspace(db, workspaceId)
  if (!project && typeof input.sync === 'function') {
    try {
      await input.sync()
    } catch {
      /* 同步失败就按「没登记」报错，不把 sync 的异常原样抛给模型 */
    }
    project = findProjectForWorkspace(db, workspaceId)
  }
  if (!project) return { ok: false, error: '这个工作区还没有在中枢登记项目，请稍后重试或先打开一次看板让它同步' }

  const requirement = String(input.requirement || '').trim() || title
  const priority = Number.isFinite(Number(input.priority)) ? Math.trunc(Number(input.priority)) : undefined
  let result
  try {
    result = createTask(db, {
      projectId: project.project_id,
      title,
      requirement,
      note: input.note ? String(input.note) : undefined,
      priority,
      enqueue: input.enqueue === true,
      /* 渠道列有 CHECK 约束：direct / wechat / import / followup。
       * Agent 建的卡走 direct —— 需求来自用户直接交代，不是外部渠道导入。 */
      source: input.source || 'direct',
      sourceRef: input.sourceRef || undefined,
      actor: input.actor || 'agent',
      now: Date.now(),
    })
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }

  const task = (result && result.task) || {}
  return {
    ok: true,
    taskId: task.id || '',
    title: task.title || title,
    state: task.state || '',
    requirementVersion: task.requirementVersion || 0,
    workspace: project.root_path || '',
  }
}