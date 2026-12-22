/** Shared memory-only routing contract. Never mutates a native session or its cwd. */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export function memoryHome() { return process.env.DSH_HOME || path.join(os.homedir(),'.dsh') }
const key = value => String(value || '').replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase()
const seenHomes=new Set()
const projectionCache=new Map()
export function readWorkspaceProjection(home=memoryHome()) {
  const file=path.join(home,'dsh-super-hub','workspaces.json')
  try {
    const stat=fs.statSync(file)
    const cached=projectionCache.get(file)
    if(cached && cached.mtimeMs===stat.mtimeMs && cached.size===stat.size) {
      seenHomes.add(home)
      return cached.data
    }
    const value=JSON.parse(fs.readFileSync(file,'utf8'))
    if(value.version!==1 || !Array.isArray(value.nodes))throw new Error('invalid workspace projection')
    projectionCache.set(file,{mtimeMs:stat.mtimeMs,size:stat.size,data:value})
    seenHomes.add(home)
    return value
  } catch(error) {
    projectionCache.delete(file)
    if(error.code==='ENOENT' && !seenHomes.has(home))return null
    throw new Error('MEMORY_BINDING_UNAVAILABLE: 工作区记忆归属表不可读，已停止操作，避免写入原项目', {cause:error})
  }
}
function projection(home) { return readWorkspaceProjection(home) }
function validate(node) {
  if(!node || typeof node.workspaceId!=='string' || typeof node.path!=='string' || !path.isAbsolute(node.path) || !/^[a-f0-9]{12}$/.test(node.memoryDirName || '')) {
    throw new Error('MEMORY_BINDING_INVALID: 记忆归属目标无效，未回退到其他项目')
  }
  return node
}
export function memoryBinding(agentOrCwd, root, home=memoryHome()) {
  const agent=typeof agentOrCwd==='string'?null:agentOrCwd
  const cwd=typeof agentOrCwd==='string'?agentOrCwd:agent?.session?.header?.cwd
  const sessionId=agent?.session?.header?.id || agent?.session?.id || agent?.id
  const data=projection(home)
  if(!data) {
    if(agent?.memoryWorkspaceId)throw new Error('MEMORY_BINDING_UNAVAILABLE: 建议绑定的工作区归属表缺失，未写入其他项目')
    return null
  }
  // A pending suggestion is pinned to the workspace where it was submitted.
  const pinned=agent?.memoryWorkspaceId
  const claim=pinned || (sessionId && data.sessionClaims?.[sessionId])
  let node
  if(claim)node=validate(data.nodes.find(n=>n.workspaceId===claim||(Array.isArray(n.nativeIds)&&n.nativeIds.includes(claim))))
  else {
    const current=key(cwd),matches=[]
    for(const n of data.nodes) {
      for(const candidate of [n.path,...(Array.isArray(n.previousPaths)?n.previousPaths:[])]) {
        const k=key(candidate)
        if(k && current && (current===k || current.startsWith(k+'/')))matches.push({node:n,length:k.length,current:candidate===n.path})
      }
    }
    matches.sort((a,b)=>b.length-a.length || Number(b.current)-Number(a.current))
    if(matches.length)node=validate(matches[0].node)
  }
  if(!node)return null
  return {workspaceId:node.workspaceId,cwd:node.path,title:node.title || node.path,memoryDirName:node.memoryDirName,
    identity:typeof node.identity==='string'?node.identity:'',
    directory:path.join(root || path.join(home,'memories'),'projects',node.memoryDirName),claimed:!!claim,originalCwd:cwd,sessionId}
}
export function memoryCwd(agentOrCwd, home=memoryHome()) {
  return memoryBinding(agentOrCwd,undefined,home)?.cwd || (typeof agentOrCwd==='string'?agentOrCwd:agentOrCwd?.session?.header?.cwd)
}
export function memoryDirectory(agentOrCwd, root, home=memoryHome()) { return memoryBinding(agentOrCwd,root,home)?.directory }
/**
 * 按工作区 ID 直接取它的记忆目录（会话迁移搬迁时用：旧目录按旧工作区 ID 算，
 * 不能靠 cwd 推断——迁移后 cwd 仍是旧路径）。
 * @param {string} workspaceId - 中枢工作区 ID。
 * @param {string} [root] - 记忆根目录（缺省 <home>/memories）。
 * @param {string} [home]
 * @returns {string|null} 绝对目录；工作区未登记时 null。
 */
export function memoryDirectoryOfWorkspace(workspaceId, root, home=memoryHome()) {
  const id = String(workspaceId || '')
  if (id === '') return null
  let data
  try { data = projection(home) } catch { return null }
  if (!data) return null
  const node = (data.nodes || []).find((n) => n && n.workspaceId === id)
  if (!node) return null
  try { validate(node) } catch { return null }
  return path.join(root || path.join(home,'memories'), 'projects', node.memoryDirName)
}
/** 工作区标题（搬迁提示里显示「从 X 搬到 Y」用）。 */
export function workspaceTitleOf(workspaceId, home=memoryHome()) {
  const id = String(workspaceId || '')
  if (id === '') return ''
  try {
    const data = projection(home)
    const node = (data?.nodes || []).find((n) => n && n.workspaceId === id)
    return node ? String(node.title || node.path || '') : ''
  } catch { return '' }
}
export function memorySuggestionAgent(entry,fallback) {
  if(!entry.cwd && !entry.workspaceId)return fallback
  return {memoryWorkspaceId:entry.workspaceId,session:{header:{cwd:entry.cwd}}}
}
