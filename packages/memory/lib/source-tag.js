/**
 * lib/source-tag.js — 条目来源标记（`[src:<会话ID前8位>]`）
 *
 * 解决的问题：项目日志（project）与关键记忆（key）落盘时只盖了
 * `[id:…]`、时间戳、`[git …]`、`[branch:…]`，**没有任何「哪条对话写的」
 * 信息**。后果：
 *   ① 别的项目调用 `memory list from=<工作区> target=project` 拿到条目后，
 *      无法继续 `de_transcript` 下钻看原始对话——不知道去看哪个会话；
 *   ② 会话搬迁（memory-migrate.js）只能靠「反查该会话事件流里的 memory
 *      调用正文」来匹配条目，会话文件丢失/损坏/跨机同步时全部失配。
 *
 * 设计取舍：
 *   - **8 位十六进制**（会话 UUID 第一段的前 8 位）：UUID 首段本就随机，
 *     8 位 hex 在同一工作区的会话集合里碰撞概率极低（实测 100+ 会话无碰撞），
 *     且足以用 `de_transcript` 的 list 结果做前缀匹配定位。
 *   - **位置在时间戳之后、正文之前**（与 [git]/[branch]/[dsh-only]/[summary]
 *     同层）：时间戳仍是第一个可读字段，不影响按日期过滤的既有逻辑。
 *   - **只在 project / key 两轨盖**：daily 是全局日期日志、不按工作区走，
 *     memory/user 是全局慢变轨，都不需要「哪条对话」这一维度。
 *   - **不盖时静默降级**：拿不到会话 ID（外部执行器、测试桩）就不加标记，
 *     绝不因为缺 ID 而拒绝写入。
 *
 * 已知缺口（2026-11-25 用户拍板**不修**，不要当 bug 重报）：
 *   key 轨走确认队列，`approveSuggestions` 用 `memorySuggestionAgent` 造的合成
 *   agent 只有 `{memoryWorkspaceId, session:{header:{cwd}}}`，**没有 id**，
 *   于是 `sourceOfAgent` 返回 null，采纳后的 KEY.md 条目一条标记都没有
 *   （实测 23 个 KEY.md 共 0 条；project 直写不受影响，31 个 MEMORY.md 共 431 条）。
 *   信息其实在 `SUGGESTIONS.jsonl` 的 `sessionId` 里，只是 approve 时没往下传；
 *   补 `id: entry.sessionId` 即可修，但用户选择保持现状。追 KEY 出处的替代
 *   路线：到同日的 project 日志里找对应条目，用那条的 `[src:]` 下钻。
 *   另：即便有标记，每轮注入也会被 `stripSourceTag` 剥掉（index.js:733），
 *   只有显式 `memory list` 才看得见——这不影响下钻，是刻意的降噪。
 *
 * 兼容性：历史条目没有该标记，解析函数返回 null；搬迁匹配时把「无标记」
 * 视为「可能属于任何会话」，仍走原来的正文反查路径。
 */

/** 条目头部来源标记：`[src:xxxxxxxx]`（8 位 hex）+ 一个空格。 */
export const SOURCE_TAG_RE = /^\[src:([0-9a-f]{8})\]\s*/

/** 会话 ID 形如 `session-8669f917-1d40-...`；取第一段 8 位 hex。 */
const SESSION_ID_RE = /^session-([0-9a-f]{8})/i

/**
 * 从会话 ID 推出 8 位来源指纹。
 * @param {string | undefined | null} sessionId - 形如 `session-8669f917-1d40-…`。
 * @returns {string | null} 8 位小写 hex；无法解析时 null。
 */
export function sourceOfSession(sessionId) {
  const raw = String(sessionId ?? '').trim()
  if (raw === '') return null
  const match = SESSION_ID_RE.exec(raw)
  if (match !== null) return match[1].toLowerCase()
  // 兜底：有些宿主给的是裸 UUID（无 session- 前缀）。
  const bare = /^([0-9a-f]{8})-[0-9a-f]{4}-/i.exec(raw)
  if (bare !== null) return bare[1].toLowerCase()
  return null
}

/**
 * 从 agent 对象推出 8 位来源指纹。
 * @param {object | undefined} agent - DSH agent（session.id / session.header.id）。
 * @returns {string | null} 8 位小写 hex；取不到时 null。
 */
export function sourceOfAgent(agent) {
  try {
    // 与 workspace-binding.js:29 同序：header.id 优先，回退 session.id / agent.id
    const id = agent?.session?.header?.id || agent?.session?.id || agent?.id
    return sourceOfSession(id)
  } catch {
    return null
  }
}

/**
 * 提取条目头部的来源标记。
 * @param {string} entry - 完整条目原文。
 * @returns {string | null} 8 位 hex；无标记时 null。
 */
export function extractSourceTag(entry) {
  // 标记可能排在 [id:…] 之后（id 永远最前），所以先剥 id 再看行首。
  let rest = String(entry ?? '').trim()
  rest = rest.replace(/^\[id:[0-9a-f]{8}\]\s*/, '')
  // 时间戳在 src 之前，跳过它。
  rest = rest.replace(/^\[\d{4}-\d{2}-\d{2}(?: \d{1,2}:\d{2}(?::\d{2})?)?\]\s*/, '')
  rest = rest.replace(/^\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/, '')
  const match = SOURCE_TAG_RE.exec(rest)
  return match === null ? null : match[1]
}

/**
 * 剥离条目头部的来源标记（展示层用：来源是内部元数据，不打扰阅读）。
 * 只剥「时间戳之后、正文之前」这一个位置，正文里出现的同名文本不动。
 * @param {string} entry - 完整条目原文。
 * @returns {string} 无来源标记的条目文本。
 */
export function stripSourceTag(entry) {
  const text = String(entry ?? '')
  const head = /^(\[id:[0-9a-f]{8}\]\s*)?(\[\d{4}-\d{2}-\d{2}(?: \d{1,2}:\d{2}(?::\d{2})?)?\]\s*|\d{1,2}:\d{2}(?::\d{2})?\]\s*)?/.exec(text)
  const prefix = head === null ? '' : head[0]
  const rest = text.slice(prefix.length)
  return prefix + rest.replace(SOURCE_TAG_RE, '')
}

/**
 * 给一条已盖戳的条目插入来源标记（时间戳之后、其余标记之前）。
 * 已带标记则原样返回（幂等）。
 * @param {string} stamped - 已盖时间戳的条目。
 * @param {string | null} src - 8 位 hex 来源指纹。
 * @returns {string} 插入标记后的条目。
 */
export function insertSourceTag(stamped, src) {
  const text = String(stamped ?? '')
  if (src === null || src === undefined || src === '') return text
  if (extractSourceTag(text) !== null) return text
  // [id:…] 永远最前，先保留它。
  const idMatch = /^(\[id:[0-9a-f]{8}\]\s*)/.exec(text)
  const idPrefix = idMatch === null ? '' : idMatch[1]
  let rest = text.slice(idPrefix.length)
  const tag = `[src:${src}] `
  // 时间戳（项目轨是「日期 时分」，daily 是「时分」）
  const timeMatch = /^(\[\d{4}-\d{2}-\d{2}(?: \d{1,2}:\d{2}(?::\d{2})?)?\]\s*|\[\d{1,2}:\d{2}(?::\d{2})?\]\s*)/.exec(rest)
  if (timeMatch !== null) {
    return `${idPrefix}${timeMatch[1]}${tag}${rest.slice(timeMatch[1].length)}`
  }
  // 无时间戳（entryDatePrefix 关闭时）：标记放最前，但在 id 之后。
  return `${idPrefix}${tag}${rest}`
}
