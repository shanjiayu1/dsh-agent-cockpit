import { readWorkspaceProjection } from '../workspace-binding.js'

const key = value => String(value || '').replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase()

/** Read-only projection owned by the hub; never write a second hierarchy. */
export function readManagedWorkspaces(home) {
  try {
    const data = readWorkspaceProjection(home)
    if (!data || data.version !== 1 || !Array.isArray(data.nodes)) return []
    return data.nodes.filter(n => typeof n.workspaceId === 'string' && typeof n.path === 'string' && /^[a-f0-9]{12}$/.test(n.memoryDirName))
  } catch { return [] }
}

export function managedWorkspaceFor(cwd, home) {
  const nodes = readManagedWorkspaces(home)
  const current = key(cwd)
  const matches = []
  for (const node of nodes) {
    for (const candidate of [node.path,...(node.previousPaths || [])]) {
      const k = key(candidate)
      if (k && (current === k || current.startsWith(k+'/'))) matches.push({node,length:k.length,current:candidate === node.path})
    }
  }
  matches.sort((a,b) => b.length-a.length || Number(b.current)-Number(a.current))
  return matches[0]?.node || null
}

export function managedAncestors(cwd, home, maxDepth) {
  const current = managedWorkspaceFor(cwd,home)
  if (!current) return null
  const byId = new Map(readManagedWorkspaces(home).map(n => [n.workspaceId,n]))
  const result = [], seen = new Set([current.workspaceId])
  let parent = current.parentWorkspaceId
  while (parent && !seen.has(parent) && result.length < maxDepth) {
    seen.add(parent)
    const node = byId.get(parent)
    if (!node) break
    result.push(node); parent = node.parentWorkspaceId
  }
  return result
}

/**
 * 会话归属声明：中枢把「会话 → 工作区」写进快照的 sessionClaims。
 * 命中时记忆继承按迁入工作区算；未命中/文件不可读时返回 null，行为不变。
 */
export function claimedWorkspaceFor(sessionId, home) {
  if (typeof sessionId !== 'string' || sessionId === '') return null
  try {
    const data = readWorkspaceProjection(home)
    if (!data) return null
    const claims = data.sessionClaims
    const workspaceId = claims && typeof claims === 'object' ? claims[sessionId] : ''
    if (typeof workspaceId !== 'string' || workspaceId === '') return null
    const node = (data.nodes || []).find(n => n && n.workspaceId === workspaceId)
    if (!node || typeof node.path !== 'string' || !/^[a-f0-9]{12}$/.test(node.memoryDirName || '')) return null
    return node
  } catch { return null }
}
