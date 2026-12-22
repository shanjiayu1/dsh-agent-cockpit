/**
 * 脑图两圈分组纯函数（2026-12-21 定稿）。
 *
 * 规则：
 * - 按物理 path 是否位于 rootDir 下，将工作区 roots 分为：
 *   - mainRoots：path 在 rootDir 下（内圈主树，保留母子层级）
 *   - otherRoots：path 在 rootDir 外（最外圈独立项目，平级、不设母子）
 * - rootDir 为空/未设置时，所有无母子工作区归入 otherRoots。
 * - showOthers === false 时，从可见节点中过滤 otherRoots，主树不受影响。
 */
import { isInsideDir } from './config.js'

export const SHOW_OTHERS_LS_KEY = 'dtb-cockpit-show-others'

export function partitionRootsByRootDir(nodes, rootDir, { showOthers = true } = {}) {
  const list = Array.isArray(nodes) ? nodes : []
  const byId = new Map()
  for (const node of list) {
    if (node && node.id) byId.set(node.id, node)
  }

  const mainRoots = []
  const otherRoots = []
  const otherIds = new Set()

  for (const node of list) {
    if (!node || !node.id) continue
    const hasValidParent = Boolean(node.parent && byId.has(node.parent) && node.parent !== node.id)
    if (hasValidParent) continue

    const inside = Boolean(rootDir && node.path && isInsideDir(rootDir, node.path))
    if (inside) {
      mainRoots.push(node.id)
    } else {
      otherRoots.push(node.id)
      otherIds.add(node.id)
    }
  }

  const visibleNodes = showOthers
    ? list
    : list.filter((node) => node && !otherIds.has(node.id))

  return {
    mainRoots,
    otherRoots,
    otherIds: [...otherIds],
    visibleNodes,
  }
}

export function classifyWorkspaceRing(nodePath, rootDir) {
  if (!rootDir || !nodePath) return 'outer'
  return isInsideDir(rootDir, nodePath) ? 'inner' : 'outer'
}
