import { createHash } from 'node:crypto'

export const routingSignature = value => createHash('sha256').update(String(value || '').replace(/\s+/g, '').toLowerCase()).digest('hex')

const VAGUE_TERMS = new Set([
  '优化', '继续', '要求', '任务', '工作', '修改', '一下', '这个', '那个', '帮我', '进行', '实现', '需要',
  '嗯嗯', '可以', '一个', '就是', '还是', '不用', '就行', '类似', '这样', '已经', '没有', '不是', '暂时',
  '确认', '什么', '怎么', '好的', '好嘞', '没事', '咱们', '我们', '你们', '他们', '自己', '现在', '然后',
  '如果', '因为', '所以', '但是', '不过', '而且', '或者', '以及', '应该', '可能', '觉得', '知道', '看看',
  '试试', '麻烦', '谢谢', '你好', '收到', '问题', '里面', '后面', '前面', '上面', '下面', '这边', '那边',
  '这里', '那里', '这些', '那些', '一样', '一些', '一下吧', '文件', '引用', '项目', '数据', '分析'
])

// Used only to retrieve evidence, never to authorize a route by keyword alone.
export function routingTerms(value) {
  const raw = String(value || '').slice(0, 4000).toLowerCase()
  const lines = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const asciiTerms = []
  const hanRuns = []
  /* 从末尾行向前扫描：外部渠道攒批时，前面的行常是旧话题或寒暄，后面的行才是真正需求与附件。 */
  for (let li = lines.length - 1; li >= 0; li--) {
    const words = lines[li].match(/[a-z0-9_.-]{2,}|[\p{Script=Han}]{2,}/gu) || []
    for (const word of words) {
      if (/^[\p{Script=Han}]+$/u.test(word)) hanRuns.push(word)
      else asciiTerms.push(word)
    }
  }
  const terms = new Set()
  const add = (term) => {
    if (!term || VAGUE_TERMS.has(term)) return
    terms.add(term)
  }
  for (const w of asciiTerms) {
    add(w)
    /* 拆分带连字符/点号/下划线的词（如 tracker-第1次期中分析.xlsx、dsh-r），提高局部召回。 */
    for (const part of w.split(/[._-]+/)) {
      if (part.length >= 2) add(part)
    }
  }
  /* 分层提取中文 n-gram：先全覆盖所有行的 2-gram，再补 3-gram、4-gram，
   * 杜绝前两行把 120 个名额吃光导致正文/末尾关键实体完全丢失。 */
  for (const n of [2, 3, 4]) {
    for (const word of hanRuns) {
      if (word.length < n) continue
      for (let i = 0; i <= word.length - n; i++) {
        add(word.slice(i, i + n))
        if (terms.size >= 360) return [...terms]
      }
    }
  }
  return [...terms]
}

export function routingScore(query, value) {
  const terms = Array.isArray(query) ? query : routingTerms(query)
  const text = String(value || '').toLowerCase()
  if (!text || !terms.length) return 0
  return terms.reduce((score, term) => score + (text.includes(term) ? Math.min(term.length, 8) : 0), 0)
}

/** 逆文档频率加权匹配：专有实体词（如药名/项目名/人名/文件名）权重远高于泛化词。 */
export function routingIdfScore(terms, value, docFreq, totalDocs) {
  const list = Array.isArray(terms) ? terms : routingTerms(terms)
  const text = String(value || '').toLowerCase()
  if (!text || !list.length) return 0
  const nDocs = Math.max(1, Number(totalDocs) || 1)
  let score = 0
  for (const term of list) {
    if (!text.includes(term)) continue
    const df = (docFreq && docFreq.get(term)) || 1
    const idf = Math.log(1 + nDocs / (1 + df))
    score += Math.min(term.length, 8) * idf
  }
  return score
}
