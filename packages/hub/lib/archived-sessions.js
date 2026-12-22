/**
 * DSH 的会话归档状态只存在 workspace.json 的 archivedSessionIds 里。
 * 中枢用它排除已归档的卡片，避免把需求追加到归档会话。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const FILE = path.join(os.homedir(), '.dsh', 'storages', 'workspace.json')
let cache = { at: 0, ids: new Set() }

function collect(value, out) {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value.archivedSessionIds)) {
    for (const id of value.archivedSessionIds) {
      if (typeof id === 'string' && id) out.add(id)
    }
  }
  for (const child of Object.values(value)) collect(child, out)
}

export function archivedSessionIds() {
  if (Date.now() - cache.at < 5000) return cache.ids
  const ids = new Set()
  try {
    collect(JSON.parse(fs.readFileSync(FILE, 'utf8')), ids)
  } catch { /* 文件不存在或格式变化时按无归档处理 */ }
  cache = { at: Date.now(), ids }
  return ids
}

export function isSessionArchived(sessionId) {
  const id = String(sessionId || '')
  return Boolean(id) && archivedSessionIds().has(id)
}
