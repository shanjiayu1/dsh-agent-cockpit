/**
 * 「自己发出去的」回声识别。
 *
 * 中枢把需求投进会话时（deliverRequirement → controller.prompt），会话那边也会
 * 回放一条 user/message 事件。那条需求已经在 appendRequirement 里记过版本了，
 * session 事件如果再记一次，每投递一次就多一版 —— 版本号会飞快膨胀。
 *
 * 所以投递前先 markOutgoing，收到 session 事件时 consumeOutgoing 认领掉；
 * 认领过的不再重复记账。纯内存 + 短 TTL，重启丢失只是可能多记一条，不影响正确性。
 */
const TTL_MS = 90 * 1000
const LIMIT = 40
const pending = new Map()

function normalize(value) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

export function markOutgoing(sessionId, text) {
  const sid = String(sessionId || '')
  const body = normalize(text)
  if (!sid || !body) return
  const list = pending.get(sid) || []
  list.push({ text: body, at: Date.now() })
  while (list.length > LIMIT) list.shift()
  pending.set(sid, list)
}

export function consumeOutgoing(sessionId, text) {
  const sid = String(sessionId || '')
  const body = normalize(text)
  if (!sid || !body) return false
  const list = pending.get(sid)
  if (!Array.isArray(list) || !list.length) return false
  const now = Date.now()
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const item = list[i]
    if (now - item.at > TTL_MS) { list.splice(i, 1); continue }
    if (item.text === body) {
      list.splice(i, 1)
      if (!list.length) pending.delete(sid)
      return true
    }
  }
  if (!list.length) pending.delete(sid)
  return false
}

/* 测试用：清空，避免用例之间互相影响。 */
export function _resetEchoGuard() {
  pending.clear()
}