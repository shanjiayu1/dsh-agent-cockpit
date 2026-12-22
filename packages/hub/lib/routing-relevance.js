import { createHash } from 'node:crypto'

export const routingSignature = value => createHash('sha256').update(String(value || '').replace(/\s+/g, '').toLowerCase()).digest('hex')

// Used only to retrieve evidence, never to authorize a route by keyword alone.
export function routingTerms(value) {
  const words = String(value || '').slice(0, 4000).toLowerCase().match(/[a-z0-9_.-]{2,}|[\p{Script=Han}]{2,}/gu) || []
  const terms = new Set()
  const vague = new Set(['优化', '继续', '要求', '任务', '工作', '修改', '一下', '这个', '那个', '帮我', '进行', '实现', '需要'])
  for (const word of words) {
    if (/^[\p{Script=Han}]+$/u.test(word)) {
      for (let n = 2; n <= Math.min(4, word.length); n++) {
        for (let i = 0; i <= word.length - n; i++) {
          const term = word.slice(i, i + n)
          if (!vague.has(term)) terms.add(term)
        }
      }
    } else terms.add(word)
  }
  return [...terms].slice(0, 120)
}

export function routingScore(query, value) {
  const terms = Array.isArray(query) ? query : routingTerms(query)
  const text = String(value || '').toLowerCase()
  return terms.reduce((score, term) => score + (text.includes(term) ? Math.min(term.length, 8) : 0), 0)
}
