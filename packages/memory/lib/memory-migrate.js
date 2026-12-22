/**
 * 会话迁移时的记忆搬迁：把「这个会话写过、且仍留在旧工作区目录」的记忆条目
 * 搬到会话现在归属的工作区目录。
 *
 * 为什么需要归属识别：MEMORY.md / KEY.md 的条目默认不带会话身份（2026-11-19
 * 之前只有时间戳）。因此不能按「旧目录里的全部条目」搬——那会把别的会话的
 * 成果一起搬走。归属来源有两条，**优先第一条**：
 *
 *   ① **来源标记**（2026-11-19 起）：条目头部带 `[src:xxxxxxxx]`，即写入该条
 *      的会话 ID 前 8 位。权威、不依赖事件流，会话文件丢了也能认；
 *   ② **事件流反查**（历史条目，无标记）：读该会话自己的 tool/call 事件
 *      （name='memory'、action='add'）里写过的正文，归一化后与文件条目逐条
 *      比对（实测母工作区 164 条可精确归属 160 条）。
 *
 * **两段式**：plan() 只读、给出预演（谁会被搬、几条、多少字）；apply() 才
 * 真正移动，且必须带 plan 的指纹（防止预演后文件被改而搬错）。
 *
 * 已知局限：以 ACP/外部执行器（如 codex）跑的会话没有 memory 工具，其
 * 写入不经 tool/call 记录；但若宿主给了 sessionId，来源标记仍然有效。
 * 两者都拿不到时 plan 会如实返回 0 条并说明原因，不会瞎搬。
 */
import fs from 'node:fs'
import path from 'node:path'

import { ENTRY_DELIMITER, parseEntries, serializeEntries, withLock } from './store.js'
import { memoryWritesOf, normalizeEntryText } from './session-read.js'
import { extractSourceTag, sourceOfSession } from './source-tag.js'

/** 可搬迁的记忆轨：project 日志与 key 关键记忆（两者都在 projects/<dir>/ 下）。 */
const TRACK_FILES = { project: 'MEMORY.md', key: 'KEY.md' }
const TRACK_LABEL = { project: '项目日志', key: '关键记忆' }

/** 归属识别的可信度下限：命中率低于此值时不提供「全选」，只让用户逐条确认。 */
const SAFE_RATIO = 0.5

function readEntries(file) {
  try {
    return parseEntries(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

/**
 * 目录是否是指向别处的 junction / 符号链接（含其自身或任一祖先）。
 *
 * 为什么必须拦：`~/.dsh/memories/projects/<hash>` 下有历史遗留的 junction
 * （实测 `6477c5721a8a → 9e272087e4af`，即某个子目录 cwd 指向别的工作区）。
 * 若搬迁的旧目录是个 junction，读写会**穿透到目标工作区的正式文件**——搬走
 * 等于从别的项目里抠掉内容，且目标侧看起来毫无异常。
 *
 * @param {string} dir - 待检查的目录。
 * @returns {string | null} 命中的 junction 路径；无则 null。
 */
function findJunction(dir) {
  let cur = path.resolve(dir)
  for (let depth = 0; depth < 12; depth++) {
    try {
      const st = fs.lstatSync(cur)
      if (st.isSymbolicLink()) return cur
    } catch {
      return null // 不存在/无权限：交给后续读写自然报错
    }
    const parent = path.dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  return null
}

/**
 * 生成搬迁预演（只读，不写任何文件）。
 *
 * @param {object} input
 * @param {string} input.sessionId - 被迁移的会话 ID。
 * @param {string} input.fromDir - 旧工作区的记忆目录（绝对路径）。
 * @param {string} input.toDir - 新工作区的记忆目录（绝对路径）。
 * @param {object[]} input.events - 该会话的原始事件（persistence 读出）。
 * @param {string} [input.fromTitle] - 旧工作区名（展示用）。
 * @param {string} [input.toTitle] - 新工作区名（展示用）。
 * @returns {object} 预演结果；`entries` 为可搬条目（含其在旧文件中的下标）。
 */
export function planMemoryMigration(input = {}) {
  const sessionId = String(input.sessionId ?? '').trim()
  const fromDir = String(input.fromDir ?? '').trim()
  const toDir = String(input.toDir ?? '').trim()
  const { targets, texts, byTarget } = memoryWritesOf(input.events)

  const base = {
    ok: true,
    sessionId,
    fromDir,
    toDir,
    fromTitle: String(input.fromTitle ?? ''),
    toTitle: String(input.toTitle ?? ''),
    tracks: [],
    total: 0,
    chars: 0,
    writes: texts.size,
  }

  if (sessionId === '') return { ...base, ok: false, reason: 'missing-session' }
  if (fromDir === '' || toDir === '') return { ...base, ok: false, reason: 'missing-dir' }
  if (path.resolve(fromDir) === path.resolve(toDir)) {
    return { ...base, ok: false, reason: 'same-dir', message: '新旧记忆目录相同，无需搬迁' }
  }
  // 注意：**不能**在这里因 texts.size===0 提前返回——2026-11-19 起条目带
  // [src:…] 来源标记，即使读不到事件流（会话文件已删/外部执行器/跨机同步）
  // 也能按标记精确归属。是否真的无可搬条目，由下面扫描完再判断。

  // junction 防护：旧目录若是指向别处的链接，搬走会穿透到别的项目。
  // 目标目录是 junction 同样危险（会把条目写进别人的文件）。
  const fromLink = findJunction(fromDir)
  if (fromLink !== null) {
    return {
      ...base,
      ok: false,
      reason: 'junction-source',
      message: `旧记忆目录是个链接（${fromLink}），搬迁会穿透到它指向的工作区，已拒绝。请先确认归属再手动处理。`,
    }
  }
  const toLink = findJunction(toDir)
  if (toLink !== null) {
    return {
      ...base,
      ok: false,
      reason: 'junction-target',
      message: `新记忆目录是个链接（${toLink}），写入会落到它指向的工作区，已拒绝。`,
    }
  }

  // 来源指纹（2026-11-19）：条目自带 [src:xxxxxxxx] 时，它就是权威归属，
  // 比「反查事件流正文」更可靠——会话文件丢失/损坏/跨机同步时正文反查会
  // 全部失配，而标记还在。两者是**或**关系：有标记按标记，无标记按正文。
  const src = sourceOfSession(sessionId)
  for (const [track, file] of Object.entries(TRACK_FILES)) {
    const fromFile = path.join(fromDir, file)
    const toFile = path.join(toDir, file)
    const fromEntries = readEntries(fromFile)
    const toEntries = readEntries(toFile)
    const existing = new Set(toEntries.map(normalizeEntryText))
    const entries = []
    let scanned = 0
    for (let index = 0; index < fromEntries.length; index++) {
      const raw = fromEntries[index]
      const key = normalizeEntryText(raw)
      if (key === '') continue
      scanned++
      // 命中条件：来源标记对上，或（历史条目无标记时）正文对上。
      const tagged = extractSourceTag(raw)
      const bySource = src !== null && tagged === src
      const byContent = tagged === null && texts.has(key)
      if (!bySource && !byContent) continue
      entries.push({
        index,
        chars: raw.length,
        text: key,
        // 目标已有同一条目：搬过去会造成重复，默认跳过但如实列出。
        duplicate: existing.has(key),
        matchedBy: bySource ? 'source' : 'content',
      })
    }
    const movable = entries.filter((entry) => !entry.duplicate)
    base.tracks.push({
      track,
      label: TRACK_LABEL[track],
      fromFile,
      toFile,
      scanned,
      matched: entries.length,
      entries,
      movable: movable.length,
      movableChars: movable.reduce((sum, entry) => sum + entry.chars, 0),
    })
    base.total += movable.length
    base.chars += movable.reduce((sum, entry) => sum + entry.chars, 0)
  }

  // 可信度 = 本次可搬条目 / 该会话**写过本轨**的正文数。分母按轨统计：
  // 会话通常还写了 daily/global，把它们算进来会把项目轨的 11/11 稀释成 0.37。
  // 全部靠来源标记命中时，归属是权威的，可信度直接给 1（分母不可知也不该罚）。
  let relevant = 0
  for (const track of Object.keys(TRACK_FILES)) {
    const written = byTarget.get(track)
    if (written) relevant += written.size
  }
  const bySourceTotal = base.tracks.reduce(
    (sum, t) => sum + t.entries.filter((e) => e.matchedBy === 'source').length, 0,
  )
  base.confidence = relevant > 0
    ? Math.round((base.total / relevant) * 100) / 100
    : (bySourceTotal > 0 ? 1 : 0)
  base.safe = base.confidence >= SAFE_RATIO
  if (base.total === 0) {
    // 区分两种「没得搬」：真的没有本会话的条目 vs 全是重复条目。
    const dupOnly = base.tracks.some((t) => t.entries.length > 0)
    return {
      ...base,
      ok: false,
      reason: 'nothing-to-move',
      message: dupOnly
        ? '找到该会话写入的记忆，但新工作区里已经有同样内容（搬迁会造成重复，已全部跳过）'
        : (texts.size === 0 && bySourceTotal === 0
          ? '该会话没有通过 memory 工具写过记忆（可能由外部执行器运行），旧条目也没有 [src:…] 来源标记，无法判断归属'
          : '旧工作区里找不到该会话写入的记忆（可能已被搬走或已被改写）'),
    }
  }
  return base
}

/**
 * 执行搬迁。按条目原文（归一化后）匹配，而不是按下标——预演与执行之间文件
 * 可能被其他会话追加过条目，下标会漂移，正文不会。
 *
 * @param {object} input - 与 planMemoryMigration 同参，另加 `only`（可选，
 *   归一化正文数组，只搬这些条目；缺省搬预演里的全部非重复条目）。
 * @returns {object} 搬迁结果。
 */
export function applyMemoryMigration(input = {}) {
  const plan = planMemoryMigration(input)
  if (plan.ok !== true) return plan

  const only = Array.isArray(input.only) && input.only.length > 0
    ? new Set(input.only.map((text) => normalizeEntryText(text)))
    : null

  const moved = []
  const skipped = []
  for (const track of plan.tracks) {
    const chosen = track.entries.filter((entry) => {
      if (entry.duplicate) return false
      return only === null ? true : only.has(entry.text)
    })
    if (chosen.length === 0) {
      for (const entry of track.entries) {
        if (entry.duplicate) skipped.push({ track: track.track, text: entry.text, why: '目标已有同一条目' })
      }
      continue
    }
    // 一次锁住新旧两个目录（按字典序固定顺序，避免与其他写入互锁）。
    const dirs = [plan.fromDir, plan.toDir].sort()
    withLock(dirs[0], () => withLock(dirs[1], () => {
      const fromEntries = readEntries(track.fromFile)
      const toEntries = readEntries(track.toFile)
      const wanted = new Set(chosen.map((entry) => entry.text))
      const keep = []
      const take = []
      for (const raw of fromEntries) {
        const key = normalizeEntryText(raw)
        if (wanted.has(key)) take.push(raw)
        else keep.push(raw)
      }
      if (take.length === 0) return
      const have = new Set(toEntries.map(normalizeEntryText))
      const append = take.filter((raw) => !have.has(normalizeEntryText(raw)))
      if (append.length === 0) return
      fs.mkdirSync(plan.toDir, { recursive: true })
      // 先写目标（追加），再删来源：中途失败最多产生重复，不会丢条目。
      const tmpTo = `${track.toFile}.tmp.${process.pid}`
      fs.writeFileSync(tmpTo, serializeEntries([...toEntries, ...append]))
      fs.renameSync(tmpTo, track.toFile)
      const tmpFrom = `${track.fromFile}.tmp.${process.pid}`
      fs.writeFileSync(tmpFrom, keep.length > 0 ? serializeEntries(keep) : '')
      fs.renameSync(tmpFrom, track.fromFile)
      for (const raw of append) {
        moved.push({ track: track.track, label: track.label, chars: raw.length, text: normalizeEntryText(raw) })
      }
    }))
  }

  return {
    ok: true,
    sessionId: plan.sessionId,
    fromTitle: plan.fromTitle,
    toTitle: plan.toTitle,
    moved,
    movedCount: moved.length,
    movedChars: moved.reduce((sum, item) => sum + item.chars, 0),
    skipped,
    tracks: plan.tracks.map((track) => ({
      track: track.track, label: track.label, scanned: track.scanned, matched: track.matched,
      movable: track.movable, movableChars: track.movableChars,
    })),
  }
}

/**
 * 搬迁审计日志：追加一行 JSON 到 <memoriesRoot>/migrate-log.jsonl。
 * 只记「谁搬了几条、从哪到哪」，不记正文——审计要能查，但不能把记忆内容
 * 复制到第二个文件里。
 *
 * @param {string} memoriesRoot - 记忆根目录（<home>/memories）。
 * @param {object} result - applyMemoryMigration 的返回值。
 * @returns {boolean} 是否写入成功（失败不影响搬迁结果）。
 */
export function logMigration(memoriesRoot, result) {
  if (!result || result.ok !== true || !Array.isArray(result.moved) || result.moved.length === 0) return false
  try {
    const line = JSON.stringify({
      at: Date.now(),
      sessionId: result.sessionId,
      fromTitle: result.fromTitle,
      toTitle: result.toTitle,
      count: result.movedCount,
      chars: result.movedChars,
      tracks: result.tracks.map((track) => ({ track: track.track, matched: track.matched })),
    })
    fs.mkdirSync(memoriesRoot, { recursive: true })
    fs.appendFileSync(path.join(memoriesRoot, 'migrate-log.jsonl'), `${line}\n`)
    return true
  } catch {
    return false
  }
}

export { TRACK_FILES, TRACK_LABEL }
