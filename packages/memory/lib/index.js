// dsh-memory-hierarchy: unified-memory bridge v1
import { memoryBinding, memoryCwd, memoryDirectoryOfWorkspace, memoryHome, readWorkspaceProjection } from './workspace-binding.js'
/**
 * dsh-memory-evolve — persistent long-term memory and background memory
 * review for DeepSeek Harness. Pure plugin: only public seams
 * (`systemPrompt`, `tools`, `commands`, `subagents`, `approval`), zero DSH
 * core changes, zero runtime dependencies.
 *
 * Two memory tracks:
 *   - user track (MEMORY.md / USER.md): written only by explicit user action
 *     (the `memory` tool call) or by user-confirmed suggestions;
 *   - learned track (SUGGESTIONS.jsonl): background reviews propose, the
 *     user confirms through `/memory_review`.
 *
 * The snapshot is injected as a `systemPrompt` context: DSH materializes it
 * as a user-role tail message and only re-appends when the rendered text
 * changes, so the stable system/history prefix (and its cache) is preserved.
 * @module dsh-memory-evolve
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { ArchiveStore, ENTRY_DELIMITER, MemoryStore, SuggestionQueue, extractEntryDate, gitBranch, gitBranchList, parseEntryBranches, parseEntryDshOnly, parseEntrySummary, autoSummary, stripEntrySummary, todayStamp } from './store.js'
import { stripSourceTag } from './source-tag.js'
import { stripEntryId, extractEntryId, legacyIdFor } from './sync/entryid.js'
import { reviewCommand, reviewStatusTool, reviewTurnCounter, writeGapCounter, enqueueSuggestion, suggestToolDefinition } from './review.js'
import { installApi } from './api.js'
import { installMemorySync, makeProjectDirResolver } from './sync/index.js'
import { syncBuiltinSkillsIfEnabled } from './builtin-skills.js'
import { transcriptToolDefinition, listAllSessionDirs } from './transcript.js'
import { TranscriptIndex, refreshTranscriptIndex } from './transcript-index.js'
import { readSessionEvents } from './session-read.js'
import { searchMemory } from './memory-search.js'
import { getUpdateChecker } from './personal-update.js'
import { resolveLocale, setLocale, getLocale, translate, MEMORY_DICT, REVIEW_DICT, SNAPSHOT_DICT, MISC_DICT } from './i18n.js'
// DSH 0.2.0 settings 服务兼容层（get→describe、事件改名）：详见 settings-compat.js 头注释
import { hasSettingsRead, SETTINGS_CHANGE_EVENTS } from './settings-compat.js'

/** 降级快照正文中的 `{{...}}` 模板语法，避免宿主 systemPrompt 渲染器误解析未注册变量。 */
function sanitizeSnapshotBody(content) {
  return String(content)
    .replace(/\{\{\s*([\w.-]+)\s*\}\}/g, '{$1}')
    .replace(/\{\{/g, '{')
}

/** Translate through the MEMORY dictionary in the active locale. */
const mt = (key, params) => translate(MEMORY_DICT, key, params)
/** Translate through the SNAPSHOT dictionary in the active locale. */
const st = (key, params) => translate(SNAPSHOT_DICT, key, params)

// Re-exported for the web API layer (api.js imports them from here).
export { gitBranch, gitBranchList } from './store.js'

export const name = 'dsh-memory-evolve'
// 插件级服务声明：声明过的服务 ctx.xxx 直接可用（cordis 限制：未声明的
// 服务直接读会抛 "cannot get property 'xxx' without inject"）。
// tools/systemPrompt 是历史声明；agents 于 2026-08-09 加入——会话编排
// 模块（de_session）需要它创建/唤醒会话（曾用 ctx.inject(['agents'])
// 动态注入导致工具未注册，改为声明式注入后与 tools 同款可靠）；
// workspaceRegistry 刻意不做插件级硬依赖：headless bundle 不提供该
// web-only 服务，而默认的记忆工具与提示词注入并不需要它。需要工作区的
// 可选能力通过 ctx.get() / 局部 ctx.inject() 读取并明确降级。
// sessionTitle 同日加入——de_session rename 改会话名称（左侧列表标题）。
// sessionPersistence 于 2026-08-11 加入——de_session wake 恢复离线会话时
// 需读该会话 log 里自己最后使用的模型（request/header），否则恢复的
// agent.options 为空、{{model}} 变量无值导致被唤醒会话回合失败。
// settings / llm 于 2026-08-11 加入——模型配置模块（de_models 工具 +
// 「模型设置」Tab）需要读取模型目录（settings.get）与供应商/思考等级
// 元数据（llm.listConfigurableProviders / resolveModelInfo）。
export const inject = ['tools', 'systemPrompt', 'sessionPersistence']

/** Plugin config defaults (conservative: review off, memory on). */
export const DEFAULTS = {
  // storage
  memoryDir: null, // null → <dshHome>/memories
  entryDatePrefix: true,
  // daily / project memory (per-turn proactive writes — never injected, see renderSnapshot)
  perTurnProjectWrites: true, // snapshot hint requires a per-turn project write check
  perTurnDailyWrites: true,   // snapshot hint requires a per-turn daily write check
  perTurnKeyWrites: true,     // snapshot hint: importance-gated project KEY writes (injected)
  // 写入看门狗（2026-08-31 设计；用户拍板 2026-09-04：**默认关闭**）：
  // 长会话指令稀释——固定提示词逐渐失效，模型连续多轮不写 daily/project
  // 且程序侧毫无反馈，遗漏被静默吞掉（根源是模型指令遵循能力，强模型
  // 不需要这个功能，故默认关、用户按需打开）。开启后程序按会话统计
  // "连续完成多少个用户回合未写 daily/project"，缺口达到 writeGuardThreshold
  // 时快照注入置顶提醒（粘性，写入即消）；threshold=2 意为容忍 1 轮遗漏、
  // 第 2 轮起提醒。可在「Memory Evolve 设置 → 配置」打开。
  perTurnWriteGuard: false,  // false（默认）= 不计数、不提醒；true = 启用看门狗
  writeGuardThreshold: 2,    // 连续 N 轮未写入触发提醒（正整数，>=1）
  keyBranchFilter: true,      // static (config.yaml only): inject only KEY entries whose branch scope matches the session's git branch
  // key 轨渐进式披露（2026-08-15）：摘要注入减少 token，按需展开加载全文
  keyProgressiveDisclosure: 'off', // 'auto' | 'off' | 'on' — auto=小数据量全量注入、大数据量摘要注入；off=始终全量（默认）；on=始终摘要
  keyFullInjectThreshold: 3,  // auto 模式：条目数 ≤ 此值 → 全量注入
  keyFullInjectCharLimit: 1500, // auto 模式：总字符数 ≤ 此值 → 全量注入
  // snapshot injection
  injectMemory: true,
  snapshotOrder: 500,
  injectionScan: true,
  // tools / command names
  toolName: 'memory',
  suggestToolName: 'memory_suggest',
  commandName: 'memory_review',
  // 内置记忆技能同步目录
  skillDir: null, // null → ~/.agents/skills (the DSH skill library)
  coiSyncSkills: true, // 启动时把内置记忆技能（memory-consolidate）同步到技能库
  // background review (in-turn, prompt-driven: the main LLM reviews itself
  // when the turn counter reaches the interval)
  reviewEnabled: false,
  reviewInterval: 5,
  reviewMode: 'suggest', // 'suggest' | 'auto' — suggest = global facts go through memory_suggest (user confirms); auto = direct memory writes
  memoryTabEnabled: true, // session memory tab in the web GUI
  suggestionsFile: null, // null → <memoryDir>/SUGGESTIONS.jsonl
  stateFile: null, // null → <memoryDir>/plugin-state.json (runtime config overrides)
  // 跨工作区「对话明细」只读入口（de_transcript）
  transcriptReadEnabled: false,
  // 项目/全局记忆跨设备同步
  syncEnabled: false,
}

/** Keys the Web UI may change at runtime (persisted to stateFile). */
export const RUNTIME_KEYS = [
  'reviewEnabled', 'reviewInterval', 'reviewMode',
  'perTurnProjectWrites', 'perTurnDailyWrites', 'perTurnKeyWrites',
  'perTurnWriteGuard', 'writeGuardThreshold',
  'keyProgressiveDisclosure', 'keyFullInjectThreshold', 'keyFullInjectCharLimit',
  'syncEnabled',
  'transcriptReadEnabled',
]

/** Validate one runtime-config patch value against its key. */
export function validateRuntimePatch(key, value) {
  switch (key) {
    case 'reviewEnabled':
    case 'perTurnProjectWrites':
    case 'perTurnDailyWrites':
    case 'perTurnKeyWrites':
    case 'perTurnWriteGuard':
    case 'syncEnabled':
    case 'transcriptReadEnabled':
      if (typeof value !== 'boolean') throw new Error(`dsh-memory-evolve: ${key} 必须是布尔值`)
      return
    case 'reviewInterval':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) {
        throw new Error('dsh-memory-evolve: reviewInterval 必须 >= 1')
      }
      return
    case 'writeGuardThreshold':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
        throw new Error('dsh-memory-evolve: writeGuardThreshold 必须是 >= 1 的整数')
      }
      return
    case 'reviewMode':
      if (value !== 'suggest' && value !== 'auto') throw new Error('dsh-memory-evolve: reviewMode 必须是 "suggest" 或 "auto"')
      return
    case 'keyProgressiveDisclosure':
      if (value !== 'auto' && value !== 'off' && value !== 'on') {
        throw new Error('dsh-memory-evolve: keyProgressiveDisclosure 必须是 "auto" / "off" / "on"')
      }
      return
    case 'keyFullInjectThreshold':
    case 'keyFullInjectCharLimit':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
        throw new Error(`dsh-memory-evolve: ${key} 必须是正整数`)
      }
      return
    default:
      throw new Error(`dsh-memory-evolve: 不可运行的配置项 "${key}"`)
  }
}

/** Load persisted runtime overrides (stateFile); a missing file is empty. */
function loadState(stateFile) {
  try {
    const text = readFileSync(stateFile, 'utf8')
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

/** Atomically persist runtime overrides. */
function saveState(stateFile, state) {
  writeFileSync(`${stateFile}.tmp.${process.pid}`, JSON.stringify(state, null, 2) + '\n')
  renameSync(`${stateFile}.tmp.${process.pid}`, stateFile)
}

const POSITIVE_NUMBER_KEYS = [
  'snapshotOrder', 'reviewInterval', 'writeGuardThreshold',
]
const BOOLEAN_KEYS = [
  'injectMemory', 'injectionScan', 'reviewEnabled',
  'entryDatePrefix', 'memoryTabEnabled', 'keyBranchFilter',
  'perTurnProjectWrites', 'perTurnDailyWrites', 'perTurnKeyWrites',
  'perTurnWriteGuard', 'coiSyncSkills', 'syncEnabled',
  'transcriptReadEnabled',
]
const STRING_KEYS = [
  'toolName', 'suggestToolName', 'commandName', 'reviewMode',
]

/**
 * Validate raw config and fill defaults. Throws loud on invalid values so
 * misconfiguration fails at load.
 * @param {object} [raw] - the raw cordis config.
 * @returns {object} the resolved config.
 */
export function resolveConfig(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('dsh-memory-evolve: 配置必须是对象')
  }
  const config = { ...DEFAULTS }
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue
    if (!(key in DEFAULTS)) throw new Error(`dsh-memory-evolve: 未知配置项 "${key}"`)
    config[key] = value
  }
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  config.memoryDir = resolve(config.memoryDir ?? join(home, 'memories'))
  config.suggestionsFile = resolve(config.suggestionsFile ?? join(config.memoryDir, 'SUGGESTIONS.jsonl'))
  config.skillDir = resolve(config.skillDir ?? join(homedir(), '.agents', 'skills'))
  for (const key of POSITIVE_NUMBER_KEYS) {
    const value = config[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new Error(`dsh-memory-evolve: ${key} 必须是正数`)
    }
  }
  if (!Number.isInteger(config.writeGuardThreshold)) {
    throw new Error('dsh-memory-evolve: writeGuardThreshold 必须是 >= 1 的整数')
  }
  for (const key of BOOLEAN_KEYS) {
    if (typeof config[key] !== 'boolean') {
      throw new Error(`dsh-memory-evolve: ${key} 必须是布尔值`)
    }
  }
  for (const key of STRING_KEYS) {
    if (typeof config[key] !== 'string' || config[key].length === 0) {
      throw new Error(`dsh-memory-evolve: ${key} 必须是非空字符串`)
    }
  }
  if (config.reviewMode !== 'suggest' && config.reviewMode !== 'auto') {
    throw new Error('dsh-memory-evolve: reviewMode 必须是 "suggest" 或 "auto"')
  }
  if (config.reviewInterval < 1) {
    throw new Error('dsh-memory-evolve: reviewInterval 必须 >= 1')
  }
  return config
}

/**
 * 渲染跨工作区学习入口清单（快照段）。
 *
 * 为什么需要这段：用户说「学习某某工作区」时，模型上下文里只有**自己**的
 * KEY，不知道别的项目存在、叫什么。没有清单就只能猜或反问——实测模型连
 * 「该读记忆」都很少想到（add 429 次 vs list 24 次），指望它凭空想起跨
 * 工作区读取不现实。
 *
 * 输出是**固定文本**：只随中枢登记表增删变化，不随回合变化，因此对前缀
 * 缓存友好。登记表读不到时返回空串（整段不出现，零变化）。
 *
 * 只列清单不注入内容：对方的 KEY/日志是别人的项目记忆，直接注入会污染本
 * 会话的项目语境；内容按需用 memory list from= 拉。
 *
 * 2026-11-24 删连线系统后只剩「全量清单」一种形态——原先按连线边表过滤的
 * 'linked' 分支已随 WorkspaceLinkStore 一并移除。
 *
 * @param {object|undefined} agent - 当前会话 agent（取它的工作区 ID）。
 * @param {object} [config] - resolved config（`memoryDir` 用于定位 KEY/日志，
 *   缺省回退 `<DSH_HOME>/memories`，与 store 的默认根一致）。
 * @returns {string} 快照段文本；无连线时 ''。
 */
/** 每轮快照降 IO 的短 TTL 缓存（工作区内容存在探测 & git 分支查询）。 */
const WORKSPACE_CONTENT_TTL_MS = 8_000
const GIT_BRANCH_TTL_MS = 5_000
const workspaceContentCache = new Map()
const gitBranchCache = new Map()

function hasWorkspaceContentCached(root, dir) {
  const cacheKey = `${root}\0${dir}`
  const now = Date.now()
  const cached = workspaceContentCache.get(cacheKey)
  if (cached && now - cached.at < WORKSPACE_CONTENT_TTL_MS) return cached.value
  let found = false
  for (const name of ['KEY.md', 'MEMORY.md']) {
    try {
      if (statSync(join(root, 'projects', dir, name)).size > 2) {
        found = true
        break
      }
    } catch { /* 文件不存在：该轨为空 */ }
  }
  workspaceContentCache.set(cacheKey, { value: found, at: now })
  return found
}

function cachedGitBranch(cwd) {
  if (!cwd) return undefined
  const key = String(cwd)
  const now = Date.now()
  const cached = gitBranchCache.get(key)
  if (cached && now - cached.at < GIT_BRANCH_TTL_MS) return cached.value
  const value = gitBranch(cwd)
  gitBranchCache.set(key, { value, at: now })
  return value
}

export function renderLinkedWorkspaces(agent, config) {
  let selfId = ''
  try {
    selfId = memoryBinding(agent)?.workspaceId ?? ''
  } catch {
    return '' // 绑定失败（cwd 不可解析等）：静默降级，不阻断快照
  }
  if (selfId === '') return ''

  // 2026-11-24 删除连线系统后这里只剩全量清单一种形态：列出已登记工作区，
  // 模型不必猜名字也不必反问。原先的 'linked' 分支（只列已连线对端）随
  // workspace-links.json 与 WorkspaceLinkStore 一起移除。
  let nodes = []
  try {
    const raw = readWorkspaceProjection(memoryHome())
    nodes = Array.isArray(raw?.nodes) ? raw.nodes : []
  } catch {
    return '' // 登记表不可读：退回不注入，不阻断快照
  }
  const peers = nodes.filter((node) => {
    const id = String(node?.workspaceId ?? '')
    return id !== ''
  })

  // 2026-12-08 改版（体积与可读性）：原先每行 `- 标题（UUID）`，本机实测
  // 54 行 2702 字符 ≈ 970 token，其中 54 个 UUID 占 1944 字符（72%），而
  // 标题只有 489 字符。UUID 只在**标题歧义**时才有用，平时是纯冗余。
  //
  // 三条改动：
  //   ① 只列「有内容」的工作区（有身份卡 / KEY.md 非空 / MEMORY.md 非空），
  //      其余折叠成一行计数。实测 54 个里 21 个三者皆空——模型照清单
  //      list from= 过去只会拿到「还是空的」，白跑一轮往返。
  //   ② 有身份卡的行带上身份卡（`- 标题：职责`）：这张卡正是「这个工作区
  //      管什么」的稳定描述，列在这里比让模型逐个 list 探路便宜得多。
  //      卡片长度由中枢限制 ≤200 字（workspaces.js IDENTITY_MAX_LENGTH）。
  //   ③ UUID 只在**完全同名**的行上附（判定见下方 titleCount），随冲突数
  //      增长而不是随工作区数增长。
  //   ④ **按层级缩进**（2026-12-08 第二次改版）：清单此前是纯扁平的，而
  //      且「只列有内容」会把中间层折掉——本机 34 个已列节点里有 16 个的
  //      父级被折进计数行，成了孤儿（dsh-my-taskboard 明明在
  //      核心→DSH插件→核心插件 下面，清单里却像个顶层）。改法：**有内容
  //      的节点 + 它在登记表里的全部祖先**都进清单，祖先标 `（空）` 说明
  //      「只为层级存在、自己没记忆」，再按深度缩进。实测 34 行 715 字符
  //      → 44 行 926 字符（+211），折叠数 21→11，换一个自洽的层级视图。
  //
  // 为什么仍要保留 UUID 通道：findWorkspaceNode / readPeerWorkspace 是
  // 「精确 ID → 精确标题 → 标题包含 → 路径末段包含」的 nodes.find，命中
  // 即返回、不报歧义（2026-12-08 沙盒实测：两个同名「数据分析」永远只
  // 返回数组靠前那条，另一条用名字够不到）。所以歧义行必须给出唯一 ID。
  const titled = peers
    .map((node) => ({
      id: String(node?.workspaceId ?? ''),
      title: String(node?.title ?? node?.workspaceId ?? ''),
      identity: String(node?.identity ?? '').replace(/\s+/g, ' ').trim(),
      dir: String(node?.memoryDirName ?? ''),
      parentId: String(node?.parentWorkspaceId ?? ''),
    }))
    .filter((row) => row.title !== '')

  const norm = (text) => text.trim().toLowerCase().replace(/\s+/g, '')
  // 只对**完全同名**的行附 UUID。刻意不做「子串包含」判定：查找链是
  // 精确 ID → 精确标题 → 标题包含 → 路径末段包含，模型从清单里抄的是
  // 完整标题，精确标题分支先命中，所以「核心 / 核心插件」这类包含关系
  // 在抄全名时不会撞车（2026-12-08 实测：传「核心」拿到核心、传
  // 「核心插件」拿到核心插件）。真正会静默取错的是标题完全相同的两行。
  const titleCount = new Map()
  for (const row of titled) {
    const key = norm(row.title)
    titleCount.set(key, (titleCount.get(key) ?? 0) + 1)
  }
  const ambiguous = new Set(
    titled.filter((row) => (titleCount.get(norm(row.title)) ?? 0) > 1).map((row) => row.id),
  )

  const hasContent = (row) => {
    if (row.identity !== '') return true
    if (row.dir === '') return false
    const root = config?.memoryDir ?? join(memoryHome(), 'memories')
    return hasWorkspaceContentCached(root, row.dir)
  }

  // 层级缩进：内容节点 + 它登记表里的全部祖先都进清单。祖先标 `（空）`，
  // 让模型知道「这层只为层级存在、自己没记忆，别去 list 它」。
  // 祖先链向上走到 byId 里没有为止——父级是「自己」或已失联时该节点即
  // 成为森林里的根，缩进不会错乱（自己不出现在清单里，见 peers 过滤）。
  const byId = new Map(titled.map((row) => [row.id, row]))
  const contentIds = new Set(titled.filter(hasContent).map((row) => row.id))
  const keepIds = new Set()
  for (const id of contentIds) {
    let cur = byId.get(id)
    const seen = new Set()
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id)
      keepIds.add(cur.id)
      cur = cur.parentId === '' ? undefined : byId.get(cur.parentId)
    }
  }

  // 深度：沿 parentId 往上数，只数清单里也保留的层（被折掉的祖先不占缩进）。
  const depthOf = (row) => {
    let depth = 0
    let cur = row
    const seen = new Set()
    while (cur && cur.parentId !== '' && !seen.has(cur.id)) {
      seen.add(cur.id)
      const parent = byId.get(cur.parentId)
      if (!parent || !keepIds.has(parent.id)) break
      depth += 1
      cur = parent
    }
    return depth
  }

  const childrenOf = new Map()
  const roots = []
  for (const row of titled) {
    if (!keepIds.has(row.id)) continue
    const parent = row.parentId === '' ? undefined : byId.get(row.parentId)
    if (!parent || !keepIds.has(parent.id)) { roots.push(row); continue }
    const list = childrenOf.get(parent.id) ?? []
    list.push(row)
    childrenOf.set(parent.id, list)
  }

  const lines = []
  const emit = (row) => {
    const idSuffix = ambiguous.has(row.id) ? `（${row.id}）` : ''
    const body = row.identity !== '' ? `${row.title}${idSuffix}：${row.identity}` : `${row.title}${idSuffix}`
    // 自己也在清单里：缩进树需要它做锚点，否则自己的子工作区会浮到顶层
    // （改版前就是这样——记忆整理/技能管理 跑到了列表最上面）。标「（本项目）」
    // 提醒模型不要 list 自己（canReadPeerWorkspace 会拒绝）。
    const tag = row.id === selfId
      ? st('snap.linkedWorkspacesSelf')
      : (contentIds.has(row.id) ? '' : st('snap.linkedWorkspacesEmpty'))
    lines.push(`${'  '.repeat(depthOf(row))}- ${body}${tag}`)
    for (const child of childrenOf.get(row.id) ?? []) emit(child)
  }
  for (const root of roots) emit(root)

  // 折叠计数不算自己：自己是「本项目」，不是「另一个没记忆的工作区」。
  const skipped = titled.filter((row) => !keepIds.has(row.id) && row.id !== selfId).length
  if (lines.length === 0 && skipped === 0) return ''
  if (skipped > 0) lines.push(st('snap.linkedWorkspacesMore', { count: skipped }))
  return `${st('snap.linkedWorkspacesHead')}
${lines.join('\n')}
${st('snap.linkedWorkspacesHint')}`
}

/**
 * Render the memory snapshot injected into the model context. Live reads are
 * intentional: DSH's runtime-context materialization only appends when the
 * rendered text changes, so mid-session memory writes surface at the next
 * step as a tail message while the stable prefix stays cached. The slow-
 * moving tracks are rendered here — global memory/user AND the per-project
 * KEY track (projects/<hash>/KEY.md, scoped to this agent's cwd): KEY facts
 * change rarely (only when something important happens, never per-turn), so
 * injecting them with live reads gives real-time change monitoring at a
 * cache-friendly cost, exactly like the global tracks. The project log and
 * the daily log change on every write, and injecting them would append a
 * new tail snapshot per turn and defeat prefix caching — they stay on-demand
 * via the memory tool, with a fixed per-turn write duty in the hint below.
 * @param {object} config - resolved config.
 * @param {MemoryStore} store - the memory store.
 * @param {object|null} [sessionTitleService] - DSH sessionTitle 服务（可选，
 *   会话名称显示用；不可用/未传时名称不显示——兼容降级）。
 * @returns {string} the snapshot text (empty when nothing is stored).
 */
export function renderSnapshot(config, store, agent, counter, sessionTitleService = null, writeGap = null) {
  const parts = []
  // 会话 ID 段（快照最前面的独立输出端，常驻注入，不随任何模块开关）：
  // AI 始终知道"我是谁"——广播消息判断 sender/recipients 谁是谁、回复时
  // 把此 ID 告知对方，以及未来其他模块的消费者都要用它。固定文本（会话
  // 生命周期内不变，缓存友好）；无会话视角（subagent 等）不注入。
  // 会话名称/别名（2026-08-12 用户要求）：同款"有就显示、没有就不显示"
  // 的兼容逻辑——名称来自 DSH sessionTitle 服务（自动生成/用户 rename，
  // 更新粒度为"用户消息后"，不是每步渲染——符合快照段状态驱动稳定铁律；
  // live 会话可读，服务不可用/无标题时置 null 不显示）；别名来自本插件
  // aliases.json（用户手动设置，≤10 字）。两者都无时输出与旧版完全一致
  // （只有 ID），零变化兼容。
  if (agent?.session?.id) {
    let title = null
    try {
      title = sessionTitleService?.get?.(agent.session)?.title ?? null
    } catch { /* 标题读取失败置 null（兼容降级） */ }
    let workspaceLine = null
    let identityLine = null
    try {
      const binding = memoryBinding(agent)
      if (binding?.workspaceId) {
        workspaceLine = st('snap.yourWorkspace', {
          title: binding.title || binding.cwd || binding.workspaceId,
          id: binding.workspaceId,
        })
        const identity = String(binding.identity || '').trim()
        if (identity !== '') identityLine = st('snap.yourIdentity', { identity })
      }
    } catch { /* 归属表不可读：不注入，不阻断快照 */ }
    if (title || workspaceLine) {
      const bits = []
      if (title) bits.push(st('snap.yourName', { title }))
      bits.push(st('snap.yourId', { id: agent.session.id }))
      if (workspaceLine) bits.push(workspaceLine)
      if (identityLine) bits.push(identityLine)
      parts.push(`${st('snap.sessionNamed')}\n${bits.join('\n')}`)
    } else {
      parts.push(`${st('snap.sessionPlain')}\n${st('snap.yourId', { id: agent.session.id })}`)
    }
  }
  // ⚠️ 2026-08-13 设计反转：不再注入「评审员机制说明」快照段——注入消息
  // 伪装成用户指令（Agent 不知道评审员存在），快照段介绍 Advisor 会暴露
  // 身份、让 Agent 质疑注入来源（实测执行力下降）。
  const memoryEntries = store.entriesOf('memory')
  const userEntries = store.entriesOf('user')
  if (memoryEntries.length > 0) {
    // 展示剥离身份证（Codex 二轮 P1-4）：全局轨启用后补发的 [id:xxxx]
    // 不得进入模型上下文（与 KEY 段同规则）
    parts.push(`${st('snap.memoryHead')}\n${memoryEntries.map((entry) => `- ${stripEntrySummary(stripEntryId(entry))}`).join('\n')}`)
  }
  if (userEntries.length > 0) {
    parts.push(`${st('snap.userHead')}\n${userEntries.map((entry) => `- ${stripEntrySummary(stripEntryId(entry))}`).join('\n')}`)
  }
  // Project KEY facts are injected for the agent's own project only (its
  // session cwd). Same live-read/change-detected mechanism as the global
  // tracks: a KEY write (tool or web tab) surfaces in the next step's tail.
  // When the project is a git worktree and keyBranchFilter is on, the
  // current branch is resolved live and ONLY entries whose scope covers it
  // are injected (untagged entries = "全部" always qualify). Outside git,
  // or when the branch cannot be resolved, every entry is injected — the
  // conservative choice that never hides memory. The branch name itself is
  // injected alongside, so the model knows which branch it is on.
  const keyAgent = agent?.session?.header?.cwd ? agent : undefined
  let branch
  let keyEntries = []
  try {
    branch = keyAgent && config.keyBranchFilter !== false ? cachedGitBranch(memoryCwd(keyAgent)) : undefined
    keyEntries = keyAgent ? store.entriesOf('key', keyAgent) : []
  } catch (error) {
    parts.push('## 项目记忆暂不可用\n' + error.message + '\n请先修复工作区记忆归属；本轮未读取其他项目作为替代。')
  }
  if (branch !== undefined) {
    keyEntries = keyEntries.filter((entry) => {
      const scope = parseEntryBranches(entry)
      return scope === null || scope.includes(branch)
    })
  }
  if (keyEntries.length > 0) {
    // 渐进式披露：根据配置决定全量注入还是摘要注入
    const totalChars = keyEntries.reduce((sum, e) => sum + e.length, 0)
    const mode = config.keyProgressiveDisclosure ?? 'off'
    const useFullInject = mode === 'off' || 
      (mode === 'auto' && keyEntries.length <= (config.keyFullInjectThreshold ?? 3) && totalChars <= (config.keyFullInjectCharLimit ?? 1500))
    
    if (useFullInject) {
      // 全量注入（现状逻辑）
      const head = branch !== undefined
        ? st('snap.keyBranchHead', { branch })
        : st('snap.keyHead')
      // 全量注入展示剥离：身份证 [id:…] + 摘要标记 [summary:…]（2026-08-15：
      // 正文已完整，summary 是仅供摘要模式注入用的元数据，不应再显示）
      // 来源标记 [src:…] 也剥：它只在「按需读取别的项目」时有用，每轮注入
      // 自己的 KEY 时是纯噪声（2026-11-19）。
      parts.push(`${head}\n${keyEntries.map((entry) => `- ${stripSourceTag(stripEntrySummary(stripEntryId(entry)))}`).join('\n')}`)
    } else {
      // 摘要注入（渐进式披露）
      const head = branch !== undefined
        ? st('snap.keySummaryBranchHead', { branch })
        : st('snap.keySummaryHead')
      parts.push(`${head}\n${keyEntries.map((entry) => {
        const shortId = extractEntryId(entry) ?? legacyIdFor(entry)
        const summary = parseEntrySummary(entry) || autoSummary(entry)
        return `- [${shortId}] ${summary}`
      }).join('\n')}`)
    }
  }
  // The project log (MEMORY.md under projects/<hash>/) and the daily log are
  // deliberately NOT rendered into the snapshot: they change on every write,
  // and each change would append a new runtime-context tail message,
  // defeating LLM prefix caching. Instead the stable hint below (fixed text
  // for a given config, never varies with content) requires the model to
  // CHECK every turn for record-worthy facts and write them via the memory
  // tool right away — the program stamps timestamps, so daily/project stay
  // current without waiting for a review round. Both tracks are
  // user-toggleable at runtime (perTurnProjectWrites / perTurnDailyWrites):
  // a disabled track drops its write duty and the hint falls back to
  // on-demand reads. KEY writes are importance-gated (perTurnKeyWrites):
  // only durable project facts (long-lived conventions/decisions/architecture
  // pitfalls) qualify — never per-turn progress. Subagent sessions get a
  // restrained variant: record one entry per independent achievement instead
  // of a per-turn duty, so bulk delegation does not flood the tracks.
  const isSubagent = agent?.session?.header?.origin === 'subagent'
  const reviewOn = !isSubagent && config.reviewEnabled
  // Due warning: when the review is due, the snapshot itself tells the model
  // (the sticky counter is the authority). Low-frequency text change — one
  // extra tail snapshot per review cycle is a fair cache price for closing
  // the 'never checks' hole of weak-following models.
  const due = reviewOn && counter !== undefined && counter.turnsOf(agent) >= config.reviewInterval
  const keyDuty = config.perTurnKeyWrites !== false
  const writeTargets = [
    config.perTurnDailyWrites !== false ? 'target=daily' : null,
    config.perTurnProjectWrites !== false ? 'target=project' : null,
  ].filter(Boolean)
  // With git the model is told which branch it is on — even when no KEY
  // entry matches, the branch line keeps the model branch-aware. Outside
  // git nothing branch-related is injected at all.
  const branchHint = branch !== undefined
    ? st('snap.branchHint', { branch })
    : ''
  // 待办能力关闭时（todoEnabled=false）快照不注入 dtodo 指导行、头部也
  // 不提及 dtodo——模型看到工具清单里没有 dtodo，也不会被要求调用它。
  //
  // 修复（2026-09-08，issue #43）：dtodo 收尾提示同样要对子代理豁免。
  // `snap.todoHint` 的语义是「收尾时调用 dtodo list 检查到期……有到期未
  // 完成项就在回复末尾提醒用户」——这是**面向真人会话**的职责：子代理不
  // 向用户直接交付（结果回父会话），也不该替父会话提醒待办，注入只会诱导
  // 它多调一次 dtodo 白烧 token。同一函数内其它收尾职责早已按
  // `isSubagent` 降级（review 计数与 due 提醒 index.js:646、写入看门狗
  // index.js:718、收尾标题 subagentTurnEndHead、写入文案 subagentWrite），
  // 唯独此处漏了豁免——补齐后子代理快照不再出现任何 dtodo 收尾指导。
  // 头部 `snap.section` 保留 dtodo 字样：那是「本插件提供哪些工具」的事实
  // 陈述（dtodo 工具对子代理确实注册可用），不是收尾指令，与本次修复无关。
  parts.push(`${st('snap.sectionNoTodo')}
${st('snap.readHint')}${branchHint}`)

  // Turn-final duties, as one minimal checklist (write → review when the
  // snapshot says so). No per-turn status check: the program injects a
  // due warning into the snapshot the moment a review is due (sticky until
  // completed), so the model never has to poll — and weak followers cannot
  // skip a review silently. No mechanism explanation: the interval and mode
  // ride on the due warning; `memory_review_status` is only for completing
  // a review (or manual progress checks).
  if (writeTargets.length > 0 || keyDuty || reviewOn) {
    const steps = []
    if (writeTargets.length > 0 || keyDuty) {
      if (isSubagent) {
        const base = st('snap.subagentWrite', { targets: writeTargets.join(st('snap.and')) })
        steps.push(keyDuty
          ? `${base}${st('snap.subagentKeyTail')}`
          : `${base}${st('snap.subagentSkipTail')}`)
      } else {
        const duties = []
        if (writeTargets.length > 0) {
          // 一次调用批量写（entries 数组含各轨一项），省一次工具往返。
          // writeTargets 元素形如 'target=daily'，直接 join(' 与 ') 拼进提示。
          duties.push(st('snap.batchWriteDuty', { targets: writeTargets.join(st('snap.and')) }))
        }
        // 用户情绪反馈记录（2026-08-10）：真人用户本回合输入有明显情绪时，
        // 给 daily/project 条目都带 feedback 参数（程序拼接【反馈】行，格式
        // 固定可检索）；分类按轨区分：daily 通用分层、project 项目内分层。
        if (writeTargets.length > 0) {
          duties.push(st('snap.feedbackDuty'))
        }
        // 空壳保护：两轨都关闭时不再 push 一个只剩「1. 写入：」的废步骤。
        if (duties.length > 0) steps.push(st('snap.writeStep', { duties: duties.join('；') }))
        // KEY 独立成步（2026-11-24，用户决定「改 B」）：原先 KEY 是塞在
        // 「1. 写入」分号从句里的补充项——句首主语全是写日志，末尾还带
        // 「没有则跳过」的免责出口，feedbackDuty 那段又把它夹在中间。
        // 实测任务看板会话（session-926cb8f0）：快照里该提示注入 84 次，
        // 当天 24 轮里 23 轮出现铁律/定案级事实，结果 0 条 KEY 提交——
        // 模型写完 project 日志就认定这一步已完成，长期约定全烂在日志里
        //（project 轨不注入，新会话看不到）。现在给它独立编号、去掉免责
        // 出口、并明说「写了日志不等于记下约定」，使它无法被日志的完成感
        // 吸收。序号随前面实际步骤数走；子代理分支不进这里，它们的 KEY
        // 职责由 subagentKeyTail 承担。
        if (keyDuty) {
          const n = steps.length + 1
          steps.push(st('snap.keyStep', { n }))
        }
      }
    }
    if (reviewOn) {
      const n = steps.length + 1
      steps.push(st('snap.reviewStep', { n }))
    }
    const tail = st('snap.noTimestampTail')
    const dueWarning = due
      ? st('snap.dueWarning', { interval: config.reviewInterval, mode: config.reviewMode })
      : ''
    // 写入看门狗提醒：本会话连续 writeGuardThreshold 个用户回合未写
    // daily/project（writeGapCounter 计数、写入即归零）→ 快照注入置顶
    // 提醒，粘性直到下一次成功写入。文案刻意静态（不嵌实时计数）——
    // 一次欠账最多产生两条尾部快照（出现 + 消失），与 dueWarning 同款
    // 缓存代价；阈值从配置读取（随配置变化，不随回合变化）。
    // ⚠️ P1-4 修复：文案按实际启用的写入轨参数化（writeTargets）——只开着
    // 一轨时不允许命令模型补写已关闭的轨（否则违背 perTurn*Writes 配置）。
    const writeGuardThreshold = config.writeGuardThreshold ?? 2
    const writeGapDue = writeGap !== null
      && !isSubagent
      && writeTargets.length > 0
      && config.perTurnWriteGuard !== false
      && writeGap.gapOf(agent) >= writeGuardThreshold
    const writeWarning = writeGapDue
      ? st('snap.writeGuardWarning', { threshold: writeGuardThreshold, tracks: writeTargets.join(st('snap.and')) })
      : ''
    const head = isSubagent
      ? st('snap.subagentTurnEndHead')
      : st('snap.turnEndHead')
    parts.push(`${head}
${steps.map((step) => `  ${step}`).join('\n')}
${tail}${dueWarning}${writeWarning}`)
  }

  // ── 已连线工作区（跨工作区学习入口）──
  // 用户说「学习某某工作区」时，模型必须知道有哪些工作区可学、叫什么名字，
  // 否则只能猜或反问。这段是**固定文本**（只随连线增删变化，不随回合变化），
  // 对前缀缓存友好：没连线时整段不出现（零变化），连线后多一段静态文本。
  //
  // 为什么不把对方的 KEY/日志直接注入：那是别人的项目记忆，注入进来会
  // 污染本会话的项目语境，且每轮刷新都是新的尾部快照。这里只给「清单 +
  // 读取方式」，内容按需用 memory list from= 拉。
  const linkedPeers = renderLinkedWorkspaces(agent, config)
  if (linkedPeers !== '') parts.push(linkedPeers)

  // COI 状态通知（2026-08-13 用户拍板重构）：**不再注入快照列表**——
  // 状态变化改为向发起会话投递独立消息（启动=【COI 任务已发起】，终态=
  // 【COI 任务完成】，由 coi/scheduler.js 在状态跳变时经 agents 服务
  // inject/followup 投递）。快照段移除的原因：①与其他模块注入段混在
  // 一起噪音大；②终态摘要截取无价值（日志长时落在中段）；③与完成唤醒
  // 消息双通道重复提醒同一任务。需要看后台任务用 de_coi_status / GUI 任务页。
  // 会话广播（2026-08-13 用户拍板）：**移出整体快照**——新消息/房间动态
  // 改为独立消息投递（installBroadcast 内 send 后投递 + 首次会话补投未读
  // 汇总），收件箱语义不变（de_broadcast read 处理）。DSH 快照按整体文本
  // diff 注入，广播段高频变化会连带其他段重注入（噪声）。
  // 记忆同步（2026-08-13 用户拍板）：**无 AI 侧入口**——命令组与快照状态
  // 行均已删除。记忆同步完全由用户在 Web GUI（记忆同步 Tab）主动操作，
  // AI 不参与执行，快照不再显示同步状态。
  //
  // 修复（issue #53，2026-09-14）：整段快照在离开插件前必须净化 `{{...}}`。
  // 宿主（@deepseek-ai/dsh-system-prompt）的段渲染器把段正文里的 `{{name}}`
  // 当模板变量解析，**未注册变量直接 throw**（宿主只注册 provider/model/cwd，
  // memory:snapshot 段不注册任何变量）→ 整段渲染失败 = preStep 失败 = 该会话
  // 每一步、每一轮都起不来，且**无法用 memory 工具自救**（工具调用需要回合，
  // 而回合已经起不来），只能手改记忆文件。
  //
  // 记忆正文由模型/用户写入，天然可能包含 `{{xxx}}`（真实案例：记录
  // 「x-opencode-session: {{session}}」这条事实）。此前净化只做在
  // `prompt:injections` 轨（lib/prompts.js 的 renderInjectionSnapshot），
  // 而本函数把会话标题/别名、memory/user 轨、项目 KEY 轨（全量与摘要两种
  // 模式）的**原文**直接拼进同一段——这条注入路径没有任何净化，构成单点：
  // 记忆里出现一个 `{{` 就等价于给所有注入该轨的会话埋雷。
  //
  // 用 expand:false 只降级不展开：记忆里的 `{{date}}` 是字面事实（不是待
  // 展开的模板），展开会篡改内容；降级为 `{date}` 既保留语义又让宿主不再
  // 解析。插件自身静态文案用的是单花括号（`{branch}`/`{title}`），不含
  // `{{` 字面量，故整段净化零语义损失。
  return sanitizeSnapshotBody(parts.join('\n\n'))
}

/**
 * Resolve one reveal target to an openable path. Every target is a fixed
 * path derived from the memory dir, the skill dir, or the dsh home — never
 * an arbitrary path. Directories open as-is; a missing file falls back to
 * its containing directory (e.g. AGENTS.md before DSH created it, or
 * today's daily log before the first write) instead of failing with an
 * unknown target.
 * @param {object} config - resolved plugin config.
 * @param {string} target - the reveal target name.
 * @returns {string | undefined} the path to open, or undefined for an
 *   unknown target.
 */
export function resolveRevealTarget(config, target) {
  const today = todayStamp()
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
  const table = {
    memoryDir: config.memoryDir,
    memoryFile: join(config.memoryDir, 'MEMORY.md'),
    userFile: join(config.memoryDir, 'USER.md'),
    archiveMemoryFile: join(config.memoryDir, 'MEMORY-archive.md'),
    archiveUserFile: join(config.memoryDir, 'USER-archive.md'),
    dailyDir: join(config.memoryDir, 'daily'),
    dailyFile: join(config.memoryDir, 'daily', `${today}.md`),
    projectsDir: join(config.memoryDir, 'projects'),
    skillDir: config.skillDir,
    agentsFile: join(dshHome, 'AGENTS.md'),
  }
  if (typeof target !== 'string' || !(target in table)) return undefined
  const path = table[target]
  // Directories open as-is; the plugin's own storage directories are
  // created on demand so the reveal buttons work on a fresh install before
  // any memory was ever written (MEMORY.md/USER.md/daily/projects do not
  // exist yet, and neither does the memory dir itself).
  if (target === 'memoryDir' || target === 'dailyDir' || target === 'projectsDir') {
    return existsSync(path) ? path : ensureDir(path)
  }
  if (target === 'agentsFile') {
    return existsSync(path) ? path : dshHome
  }
  if (target === 'skillDir') {
    return existsSync(path) ? path : dirname(config.skillDir)
  }
  // Files: open the containing directory when the file does not exist yet
  // (creating it on demand — the memory dir is plugin-owned).
  const dir = table[target === 'dailyFile' ? 'dailyDir' : 'memoryDir']
  return existsSync(path) ? path : ensureDir(dir)
}

/**
 * Convert a Linux/WSL path to a Windows path for `explorer.exe`, using
 * `wslpath` (bundled with WSL itself). Falls back to the original path when
 * wslpath is missing or fails — e.g. on pure Linux, where the explorer.exe
 * attempt will fail anyway and the command chain moves on.
 * @param {string} path - the Linux path to convert.
 * @returns {string} the Windows path, or the input when not convertible.
 */
export function toWindowsPath(path) {
  const result = spawnSync('wslpath', ['-w', path], { encoding: 'utf8' })
  const converted = result.error ? '' : String(result.stdout ?? '').trim()
  return converted || path
}

/** Create a directory (recursively) and return its path. */
function ensureDir(path) {
  mkdirSync(path, { recursive: true })
  return path
}

/** Render the memory tool result as model/UI text. */
function renderMemoryResult(value) {
  const lines = [value.message ?? '']
  if (Array.isArray(value.entries) && value.entries.length > 0) {
    lines.push(mt('render.currentEntries', { count: value.entries.length }))
    value.entries.forEach((entry, index) => lines.push(`${index + 1}. ${entry}`))
  }
  if (Array.isArray(value.matches) && value.matches.length > 0) {
    lines.push(mt('render.matches'))
    value.matches.forEach((entry, index) => lines.push(`${index + 1}. ${entry}`))
  }
  // entries 多轨批量写：逐轨渲染结果，模型一眼看清哪轨成功/失败
  if (Array.isArray(value.multi) && value.multi.length > 0) {
    lines.push(mt('render.batchResults'))
    value.multi.forEach((m) => lines.push(`- ${m.target}: ${m.message}`))
  }
  return lines.join('\n')
}

/**
 * Strip the full entry list and store-internal fields from a write result:
 * add/replace/remove return the whole track (and `removed` 原文) for internal
 * bookkeeping, but the model only needs the outcome (list is the read path
 * that returns entries). `removed` 不在 output schema 内（additionalProperties
 * :false 下多字段会被模型 API 拒），必须一并剥除。
 * @param {object} result - the store result.
 * @returns {object} the same result without `entries` / `removed`.
 */
function outcomeOnly(result) {
  if (result && typeof result === 'object') {
    const { entries, removed, matches, ...rest } = result
    // matches（replace/remove 匹配不唯一的展示）也剥身份证（审查 P1-5）
    if (Array.isArray(matches)) rest.matches = matches.map((entry) => stripEntrySummary(stripEntryId(entry)))
    return rest
  }
  return result
}

/**
 * 跨工作区读取授权判定（`memory list from=` 与清单注入共用同一套规则）。
 *
 * 2026-11-24 删除连线系统后这里只剩一条规则：**所有在中枢登记过的目标工作区
 * 一律可读**。旧的 'linked' 检查（要求两点间在大脑页画过线）已移除——连线是
 * O(n²) 手工授权（25 个工作区≈300 条边），2026-11-19 起就已改为全互通，连线
 * 此后只在大脑页留了条装饰性虚线，删掉不损失任何实际能力。
 *
 * 剩余硬约束：目标必须登记过（能解析出记忆目录），且只读。
 *
 * @param {object} input
 * @param {string} input.selfId - 当前会话所属工作区 ID（可为空）。
 * @param {string} input.peerId - 目标工作区 ID。
 * @returns {{allowed:boolean, reason?:string}}
 */
export function canReadPeerWorkspace(input) {
  const selfId = String(input?.selfId ?? '')
  const peerId = String(input?.peerId ?? '')
  if (peerId === '') return { allowed: false, reason: '目标工作区 ID 为空' }
  // 读自己：本地 list 已覆盖，这里直接拒绝避免重复路径。
  if (selfId !== '' && selfId === peerId) {
    return { allowed: false, reason: '这是当前工作区，直接用不带 from 的 list' }
  }
  return { allowed: true }
}

/**
 * 跨工作区记忆读取（`memory list from=<工作区>`）：读另一个工作区的 KEY 与
 * 项目日志。
 *
 * 三条硬约束（缺一不可）：
 *   ① 通过授权判定——见 canReadPeerWorkspace（默认全互通，可收紧为仅连线）；
 *   ② 目标工作区必须在中枢登记过（memoryDirectoryOfWorkspace 能解析出目录）；
 *   ③ 只读——绝不写目标工作区的任何文件。
 *
 * 返回形状与本地 list 对齐（ok/message/target/entries/chars），额外带
 * workspace 字段标注来源，让模型知道这些条目**不是自己项目的**。
 *
 * @param {object} input
 * @param {string} input.workspace - 用户给的工作区名或 ID。
 * @param {string} input.target - 'key' 或 'project'。
 * @param {string} input.selfWorkspaceId - 当前会话所属工作区 ID。
 * @param {WorkspaceLinkStore} input.links - 连线边表。
 * @param {object} input.queryOpts - filter/since/until/limit/recent。
 * @returns {{ok:boolean, message:string, entries?:string[], chars?:number,
 *   workspace?:string, workspaceId?:string, target?:string}}
 */
export function readPeerWorkspace(input) {
  const wanted = String(input?.workspace ?? '').trim()
  if (wanted === '') return { ok: false, message: '需要指定工作区名或 ID' }
  const target = input?.target === 'key' ? 'key' : 'project'
  const selfId = String(input?.selfWorkspaceId ?? '')

  // 候选工作区：中枢登记表里所有节点，按 ID / 标题 / 路径名匹配用户输入。
  // 匹配顺序：精确 ID → 精确标题 → 标题包含 → 路径末段包含。全部大小写不敏感。
  let nodes = []
  try {
    const raw = readWorkspaceProjection(memoryHome())
    nodes = Array.isArray(raw?.nodes) ? raw.nodes : []
  } catch {
    return { ok: false, message: '工作区登记表不可读，无法跨工作区读取' }
  }
  const needle = wanted.toLowerCase()
  const byId = nodes.find((n) => String(n?.workspaceId ?? '').toLowerCase() === needle)
  const byTitle = nodes.find((n) => String(n?.title ?? '').toLowerCase() === needle)
  const byTitleLoose = nodes.find((n) => String(n?.title ?? '').toLowerCase().includes(needle))
  const byPathLoose = nodes.find((n) => {
    const base = String(n?.path ?? '').replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? ''
    return base.toLowerCase().includes(needle)
  })
  const node = byId || byTitle || byTitleLoose || byPathLoose
  if (!node) {
    const names = nodes.slice(0, 12).map((n) => String(n?.title ?? n?.workspaceId ?? '')).filter(Boolean)
    return {
      ok: false,
      message: `没有找到工作区「${wanted}」。可用的是：${names.join(' / ') || '（无登记工作区）'}`,
    }
  }
  const peerId = String(node.workspaceId ?? '')
  const peerTitle = String(node.title ?? peerId)

  // ① 授权校验：默认全互通；收紧为 'linked' 时必须有连线边（哪怕知道 ID 也不行）。
  const verdict = canReadPeerWorkspace({
    selfId,
    peerId,
  })
  if (!verdict.allowed) {
    return {
      ok: false,
      message: verdict.reason === '这是当前工作区，直接用不带 from 的 list'
        ? `「${peerTitle}」就是当前工作区，直接用不带 from 的 list 即可`
        : `「${peerTitle}」无法读取：${verdict.reason || '未在中枢登记'}。`,
      workspace: peerTitle,
      workspaceId: peerId,
    }
  }

  // ② 目录解析：按工作区 ID 直接取（不靠 cwd——跨工作区时 cwd 是自己的）。
  const dir = memoryDirectoryOfWorkspace(peerId, input?.root)
  if (!dir) {
    return { ok: false, message: `「${peerTitle}」的记忆目录无法解析`, workspace: peerTitle, workspaceId: peerId }
  }

  // ③ 只读：直接读文件，不经过 MemoryStore 的 agent 绑定（那会解析回自己）。
  const file = join(dir, target === 'key' ? 'KEY.md' : 'MEMORY.md')
  let text = ''
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return {
      ok: true,
      message: `「${peerTitle}」的${target === 'key' ? '关键记忆' : '项目日志'}还是空的`,
      target, entries: [], chars: 0, workspace: peerTitle, workspaceId: peerId,
    }
  }
  let entries = text.split(ENTRY_DELIMITER).map((entry) => entry.trim()).filter(Boolean)
  const total = entries.length

  // 过滤/排序/截断：与本地 list 语义一致（模型换工作区时行为不变）。
  const opts = input?.queryOpts ?? {}
  const q = String(opts.filter ?? '').trim().toLowerCase()
  if (q) entries = entries.filter((entry) => entry.toLowerCase().includes(q))
  if (opts.since !== undefined) {
    const s = String(opts.since)
    entries = entries.filter((entry) => { const d = extractEntryDate(entry); return d !== null && d >= s })
  }
  if (opts.until !== undefined) {
    const u = String(opts.until)
    entries = entries.filter((entry) => { const d = extractEntryDate(entry); return d !== null && d <= u })
  }
  if (opts.recent === true) entries = [...entries].reverse()
  const limit = Number.isInteger(opts.limit) && opts.limit > 0 ? opts.limit : 50
  const shown = entries.slice(0, limit)

  return {
    ok: true,
    message: `「${peerTitle}」${target === 'key' ? '关键记忆' : '项目日志'}：${shown.length} 条（共 ${total} 条，只读）`,
    target,
    workspace: peerTitle,
    workspaceId: peerId,
    // 展示剥离：身份证是内部机制，一律剥掉。
    // **但 [src:…] 来源会话标记必须保留**——这正是跨工作区读取的意义：
    // 拿到条目的来源指纹，才能接着 de_transcript read 下钻看原始对话。
    entries: shown.map((entry) => stripEntrySummary(stripEntryId(entry))),
    chars: shown.map((entry) => stripEntrySummary(stripEntryId(entry))).join('\n').length,
    total,
  }
}

/**
 * Build the `memory` tool definition.
 * @param {object} ctx - the plugin context (for optional approval).
 * @param {object} config - resolved config.
 * @param {MemoryStore} store - the memory store.
 * @param {import('./store.js').SuggestionQueue} queue - the suggestion queue
 *   (key-track writes go through it for user confirmation).
 * @param {() => object} getRuntime - runtime config getter.
 * @param {ArchiveStore} archive - the archive store (archive action 用：
 *   主轨条目移动到对应归档文件）。
 * @param {{gapOf?: (agent?: object) => number, noteWrite?: (agent?: object) => void}|null} [writeGap]
 *   写入看门狗计数器（可选，兼容降级）：daily/project 写入成功后调
 *   noteWrite 重置该会话的连续未写计数（见 review.js writeGapCounter）。
 * @returns {object} a ToolDefinition-shaped object.
 */
export function memoryTool(ctx, config, store, queue, getRuntime, archive, writeGap = null) {
  /**
   * 程序拼接【反馈】行（用户情绪反馈记录，2026-08-10 上线）。
   * sentiment 必填（positive/negative）；category/quote/note 可缺省
   * （缺省段不输出，category 缺省标"未分类"）。所有字段清洗
   * |、换行、§、引号（防破坏 § 分隔的 MD 条目格式）；quote 强制截断
   * ≤20 字（用户原话摘录，可溯源证据）。返回 '' 表示不生成行。
   * @param {object|null} feedback - 工具的 feedback 参数（或 entries 项内的）。
   * @returns {string} 【反馈】行文本，或 ''。
   */
  function buildFeedbackLine(feedback) {
    if (!feedback || typeof feedback !== 'object') return ''
    const sent = feedback.sentiment === 'positive' ? mt('feedback.positive') : feedback.sentiment === 'negative' ? mt('feedback.negative') : null
    if (sent === null) return ''
    const clean = (s) => String(s ?? '').replace(/[|\n\r§"]/g, '').trim()
    const cat = clean(feedback.category) || mt('feedback.uncategorized')
    const quote = clean(feedback.quote).slice(0, 20)
    const note = clean(feedback.note)
    const tag = feedback.manual === true ? mt('feedback.tagManual') : mt('feedback.tag')
    const parts = [`${mt('feedback.sentiment')}:${sent}`, `${mt('feedback.category')}:${cat}`]
    if (quote) parts.push(`${mt('feedback.quote')}:"${quote}"`)
    if (note) parts.push(`${mt('feedback.note')}:${note}`)
    return `${tag}${parts.join(' | ')}`
  }

  /**
   * 单轨 add 的公共实现（entries 批量与单轨 add 共用）：
   * - feedback 行由程序拼接后附加到条目末尾（仅 daily/project 轨生效；
   *   key 轨忽略 feedback，走建议队列；memory/user 也不生成行）；
   * - key 轨 add 进待确认队列（用户确认后写入并注入），不直接落盘；
   * - 结果统一 outcomeOnly（剥 entries/removed，严格对齐 output schema）。
   * @param {string} target - 记忆轨。
   * @param {string} content - 条目内容。
   * @param {object|null} feedback - feedback 参数（可为空）。
   * @param {object} exec - 工具执行上下文（agent 等）。
   * @returns {Promise<object>} 工具友好结果 {ok, message, target, ...}。
   */
  async function addOne(target, content, feedback, exec, summary) {
    const fbLine = target === 'daily' || target === 'project' ? buildFeedbackLine(feedback) : ''
    let finalContent = String(content ?? '').trim()
    if (fbLine !== '') finalContent = finalContent === '' ? fbLine : `${finalContent}\n${fbLine}`
    if (finalContent === '') return { ok: false, message: mt('msg.emptyContent'), target }
    // 渐进式披露：key 轨支持 summary 参数，拼入 [summary:...] 标签。
    // 清洗（审查修复）：换行会让标签跨行、']' 会让解析正则 [^\]]* 提前
    // 截断（剩余文字漏进正文、stripEntrySummary 失配）——都是 LLM 自由
    // 文本参数常见的字符，必须先去掉再截断。
    //
    // ⚠️ 2026-11-24 起仅在 keyProgressiveDisclosure 为 'on'/'auto' 时才写标签：
    // 配置为 'off'（默认）或 'auto' 但数据量小的时候，注入走的都是全量分支，
    // 而全量分支会用 stripEntrySummary 把标签剥掉——写了也永远用不到，每条
    // 白占 60~80 字，还会在看板的待确认面板里原样显示，看着啰嗦。
    // 实测模型每轮都会主动传 summary，光改工具描述劝不住，所以在这里拦。
    //
    // ⚠️ 2026-11-26 修：必须读 **runtime**（Web 设置面板改的就是它），不能读
    // `config`——`runtime` 只是 apply 时从 config 拷出来的副本，面板改设置只
    // 更新 runtime；读 config 会让标签永远写不进去（症状：快照已切摘要模式，
    // 但采纳后的条目仍然只有正文首行可当摘要）。
    const runtimeMode = (() => { try { return getRuntime().keyProgressiveDisclosure } catch { return undefined } })()
    const mode = runtimeMode ?? config.keyProgressiveDisclosure
    const summaryUseful = target === 'key'
      && summary
      && (mode === 'on' || mode === 'auto')
    if (summaryUseful) {
      const sanitized = String(summary).replace(/[\n\r\t\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
      if (sanitized !== '') {
        const summaryTag = `[summary:${sanitized}]`
        finalContent = `${summaryTag}\n${finalContent}`
      }
    }
    if (target === 'key') {
      const outcome = enqueueSuggestion(queue, 'key', finalContent, mt('msg.keySuggestReason'), exec?.agent)
      if (outcome.ok) {
        outcome.message = mt('msg.keySuggestionQueued', { queued: outcome.queued })
      }
      // queued 不在输出 schema 内（additionalProperties:false），剥离
      const { queued: _queued, ...rest } = outcome
      return outcomeOnly(rest)
    }
    const addResult = store.add(target, finalContent, exec.agent)
    // 写入看门狗：daily/project 写入成功即重置该会话的连续未写计数
    // （memory/user/key 不算——看门狗盯的是每轮进展日志的欠账；key 走
    // 确认队列、memory/user 是慢变轨，都不承载"本轮做了什么"）。
    if (addResult.ok && (target === 'daily' || target === 'project')) {
      writeGap?.noteWrite?.(exec?.agent)
    }
    return outcomeOnly(addResult)
  }

  return {
    name: config.toolName,
    get description() { return mt('memory.desc') },
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'replace', 'remove', 'archive', 'list', 'expand', 'search'],
          get description() { return mt('param.action') },
        },
        target: {
          type: 'string',
          enum: ['memory', 'user', 'project', 'key', 'daily', 'all'],
          get description() { return mt('param.target') },
        },
        keyword: {
          type: 'string',
          get description() { return mt('param.keyword') },
        },
        scope: {
          type: 'string',
          enum: ['expand', 'all'],
          get description() { return mt('param.scope') },
        },
        from: {
          type: 'string',
          get description() { return mt('param.from') },
        },
        content: {
          type: 'string',
          get description() { return mt('param.content') },
        },
        entries: {
          type: 'array',
          get description() { return mt('param.entries') },
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              target: {
                type: 'string',
                enum: ['daily', 'project'],
                get description() { return mt('param.entriesTarget') },
              },
              content: {
                type: 'string',
                get description() { return mt('param.entriesContent') },
              },
              feedback: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  sentiment: {
                    type: 'string',
                    enum: ['positive', 'negative'],
                    get description() { return mt('param.sentiment') },
                  },
                  category: {
                    type: 'string',
                    get description() { return mt('param.category') },
                  },
                  quote: {
                    type: 'string',
                    get description() { return mt('param.quote') },
                  },
                  note: {
                    type: 'string',
                    get description() { return mt('param.note') },
                  },
                  manual: {
                    type: 'boolean',
                    get description() { return mt('param.manual') },
                  },
                },
                required: ['sentiment'],
                get description() { return mt('feedback.tag') },
              },
            },
            required: ['target', 'content'],
          },
        },
        feedback: {
          type: 'object',
          additionalProperties: false,
          properties: {
            sentiment: {
              type: 'string',
              enum: ['positive', 'negative'],
              get description() { return mt('param.sentiment') },
            },
            category: {
              type: 'string',
              get description() { return mt('param.category') },
            },
            quote: {
              type: 'string',
              get description() { return mt('param.quote') },
            },
            note: {
              type: 'string',
              get description() { return mt('param.note') },
            },
            manual: {
              type: 'boolean',
              get description() { return mt('param.manual') },
            },
          },
          required: ['sentiment'],
          get description() { return mt('param.feedback') },
        },
        match: {
          type: 'string',
          get description() { return mt('param.match') },
        },
        archived: {
          type: 'boolean',
          get description() { return mt('param.archived') },
        },
        branches: {
          type: 'string',
          get description() { return mt('param.branches') },
        },
        branch: {
          type: 'string',
          get description() { return mt('param.branch') },
        },
        filter: {
          type: 'string',
          get description() { return mt('param.filter') },
        },
        since: {
          type: 'string',
          get description() { return mt('param.since') },
        },
        until: {
          type: 'string',
          get description() { return mt('param.until') },
        },
        limit: {
          type: 'integer',
          get description() { return mt('param.limit') },
        },
        recent: {
          type: 'boolean',
          get description() { return mt('param.recent') },
        },
        id: {
          type: 'string',
          get description() { return mt('param.id') },
        },
        summary: {
          type: 'string',
          get description() { return mt('param.summary') },
        },
      },
      required: ['action', 'target'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          message: { type: 'string' },
          target: { type: 'string' },
          entries: { type: 'array', items: { type: 'string' } },
          matches: { type: 'array', items: { type: 'string' } },
          chars: { type: 'integer' },
          backup: { type: 'string' },
          // list 元数据：该轨总条目数与最早/最新日期（指导模型合理设置查询范围）
          total: { type: 'integer' },
          earliest: { type: 'string' },
          latest: { type: 'string' },
          // 跨工作区读取（list + from）时回传来源工作区，让模型能复述「读的是谁」。
          // 必须声明：output schema 是 additionalProperties:false，漏一个字段整次调用
          // 就会被判为非法输出（曾因缺这两项导致所有 from= 查询直接报错）。
          workspace: { type: 'string' },
          workspaceId: { type: 'string' },
          // entries 多轨批量写的结果数组（每轨 {target, ok, message}）
          multi: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                target: { type: 'string' },
                ok: { type: 'boolean' },
                message: { type: 'string' },
              },
              required: ['target', 'ok', 'message'],
            },
          },
        },
        required: ['ok', 'message'],
      },
      render: (_args, value) => [{ type: 'text', text: renderMemoryResult(value) }],
    },
    async execute(args, exec) {
      const target = args.target
      const action = args.action
      const origin = exec?.agent?.session?.header?.origin
      // Layered gate for subagent-origin writes: global tracks (memory/user,
      // injected every session) are the high-risk surface — refused in
      // suggest mode, approval-gated in auto mode. The project-scoped tracks
      // (project/key, keyed to one cwd) and daily (never injected) are safe
      // for automatic writes. The main session is never gated here (the review
      // prompt disciplines its global writes instead).
      if (origin === 'subagent' && (target === 'memory' || target === 'user')) {
        if (getRuntime().reviewMode !== 'auto') {
          return {
            ok: false,
            message: mt('msg.subagentGlobalDenied', { suggestTool: getRuntime().suggestToolName }),
            target,
          }
        }
        const approval = ctx.get('approval')
        if (!approval) {
          return { ok: false, message: mt('msg.approvalUnavailable'), target }
        }
        const outcome = await approval.request({
          agent: exec.agent,
          toolName: config.toolName,
          callId: exec.callId,
          reason: '记忆审查建议写入长期记忆',
          signal: exec.signal,
        })
        if (outcome !== 'allowed-once') {
          return { ok: false, message: mt('msg.notApproved', { outcome }), target }
        }
      }
      // target 兜底校验：required 已放宽为仅 ['action']（entries 批量模式
      // 不需要顶层 target），其他操作缺 target 时给出明确错误而非底层报错。
      const isEntriesAdd = action === 'add' && Array.isArray(args.entries) && args.entries.length > 0
      // search 例外：它是「全工作区按内容找」，target 只是可选的范围限定，
      // 缺省由 searchMemory 视为 all（五轨，按 key→project→daily 优先级排序）。
      if (!target && !isEntriesAdd && action !== 'search') {
        return { ok: false, message: mt('msg.missingTarget') }
      }
      let result
      try {
        switch (action) {
          case 'search': {
            // ── 全局内容检索（2026-11-25）──
            // 解决「不知道在哪个工作区」：用户按主题说话时，先搜内容再定位，
            // 而不是拿着 34 个名字逐个猜。只读、不写任何文件。
            // 结果里给「工作区 / 轨 / 日期 / 摘录」，外加母链与身份卡（路由用），
            // 属于本会话祖先链的 KEY 命中标注「已在继承上下文」，避免重复读。
            const selfBinding = memoryBinding(exec?.agent)
            const found = searchMemory({
              root: config.memoryDir,
              home: memoryHome(),
              keyword: args.keyword,
              target: target === undefined || target === '' ? 'all' : target,
              workspace: args.workspace,
              // scope=expand（默认）走圈层：本项目 → 母分支 → 祖父分支 → 其余全部；
              // scope=all 退回旧的全量平扫（结果按轨+日期排，不按亲疏）。
              scope: args.scope,
              limit: args.limit,
              selfWorkspaceId: selfBinding?.workspaceId ?? '',
            })
            // 只回 output schema 内的字段（additionalProperties:false）：
            // hits/scanned 是内部结构，模型看 matches 就够了。
            result = {
              ok: found.ok,
              message: found.message,
              target: target === undefined || target === '' ? 'all' : target,
              ...(Array.isArray(found.matches) && found.matches.length > 0 ? { matches: found.matches } : {}),
              ...(Number.isInteger(found.total) ? { total: found.total } : {}),
            }
            break
          }
          case 'list': {
            // ── 跨工作区读取（from=<工作区>）──
            // 「学习某某工作区」类请求落到这里：读已连线工作区的 KEY 或项目
            // 日志。只读，且必须已有连线授权（见 readPeerWorkspace）。
            if (args.from !== undefined && String(args.from).trim() !== '') {
              const selfBinding = memoryBinding(exec?.agent)
              const peer = readPeerWorkspace({
                workspace: args.from,
                target: target === 'key' ? 'key' : 'project',
                selfWorkspaceId: selfBinding?.workspaceId ?? '',
                root: config.memoryDir,
                queryOpts: {
                  filter: args.filter,
                  since: args.since,
                  until: args.until,
                  limit: args.limit,
                  recent: args.recent,
                },
              })
              result = peer
              break
            }
            // archived=true：查归档文件（MEMORY-archive.md / USER-archive.md /
            // 项目 KEY-archive.md）——归档内容不注入、主轨 list 看不到，
            // 需要时可在这里检索（移回主记忆走记忆 Tab 或人工转正）。
            if (args.archived === true) {
              if (target !== 'memory' && target !== 'user' && target !== 'key') {
                result = { ok: false, message: mt('msg.archivedQueryOnly'), target }
                break
              }
              const cwd = memoryCwd(exec?.agent)
              if (target === 'key' && !cwd) {
                result = { ok: false, message: mt('msg.keyArchiveNeedsCwd'), target }
                break
              }
              let entries = archive.entriesOf(target, cwd)
              // 轻量过滤：filter 子串（大小写不敏感）、since/until 按时间戳
              // 前缀比较、recent 倒序、limit 截断——与主轨 list 语义对齐
              const q = String(args.filter ?? '').trim().toLowerCase()
              if (q) entries = entries.filter((e) => e.toLowerCase().includes(q))
              if (args.since !== undefined) {
                const s = String(args.since)
                entries = entries.filter((e) => { const d = extractEntryDate(e); return d !== null && d >= s })
              }
              if (args.until !== undefined) {
                const u = String(args.until)
                entries = entries.filter((e) => { const d = extractEntryDate(e); return d !== null && d <= u })
              }
              if (args.recent === true) entries = [...entries].reverse()
              if (args.limit !== undefined && Number.isInteger(args.limit) && args.limit > 0) {
                entries = entries.slice(0, args.limit)
              }
              result = {
                ok: true,
                message: mt('msg.archiveList', { target, count: entries.length }),
                target,
                entries: entries.map((entry) => stripEntrySummary(stripEntryId(entry))), // 展示剥离身份证+摘要标记（§4.7）
                chars: entries.map((entry) => stripEntrySummary(stripEntryId(entry))).join('\n').length,
              }
              break
            }
            const stats = {}
            // ── 大文件轨查询保护（2026-08-10）──
            // project/daily 是追加增长型日志（一年可达几千条），模型无参数
            // list 会拉回全量 → 上下文 token 爆炸。未显式传 limit/recent 时
            // 默认"最近 50 条倒序"，并返回元数据（total/earliest/latest）让
            // 模型判断查询范围（日志就是给 AI 查的，信息越清楚查得越准）。
            // 显式传 limit/recent 时尊重显式值；memory/user/key 轨不设保护。
            const isLog = target === 'project' || target === 'daily'
            const protectedView = isLog
              && args.limit === undefined
              && args.recent === undefined
              && args.since === undefined
              && args.until === undefined
            const queryOpts = {
              filter: args.filter,
              since: args.since,
              until: args.until,
              limit: protectedView ? 50 : args.limit,
              recent: protectedView ? true : args.recent,
            }
            let entries = store.query(target, exec.agent, queryOpts, stats)
            // 元数据：该轨文件的总条目数与最早/最新日期（用于指导查询范围）
            const allEntries = store.entriesOf(target, exec.agent)
            const dates = []
            for (const entry of allEntries) {
              const d = extractEntryDate(entry)
              if (d !== null) dates.push(d)
            }
            const total = allEntries.length
            const earliest = dates.length > 0 ? dates.reduce((a, b) => (a < b ? a : b)) : ''
            const latest = dates.length > 0 ? dates.reduce((a, b) => (a > b ? a : b)) : ''
            // key 轨的 branch 过滤：只看该分支可见的条目（无标记=全部 + 标记含该分支）
            if (target === 'key' && args.branch !== undefined && String(args.branch).trim() !== '') {
              const b = String(args.branch).trim()
              entries = entries.filter((entry) => {
                const scope = parseEntryBranches(entry)
                return scope === null || scope.includes(b)
              })
            }
            let message = `${target}：${entries.length} 条匹配`
            if (protectedView) {
              // 默认保护视图：告知库规模与时间跨度，引导模型合理加条件查询
              message += `（该轨共 ${total} 条，时间跨度 ${earliest || '?'} ~ ${latest || '?'}，默认只返回最近 50 条——查询更早记录请加 since/until（如 since=${earliest || 'YYYY-MM-DD'}）或增大 limit）`
            } else if (entries.length === 0 && (args.filter !== undefined || args.since !== undefined || args.until !== undefined)) {
              // 查不到：提醒模型读全文，不要凭猜测下结论
              message += '（未找到匹配条目——可去掉过滤条件重新 list 读取全文核对）'
            } else if (stats.undated > 0 && (args.since !== undefined || args.until !== undefined)) {
              // 日期格式不兼容：提醒模型这些条目未参与日期过滤
              message += `（另有 ${stats.undated} 条日期无法解析的条目未参与日期过滤——可去掉 since/until 重新 list 读取全文核对）`
            }
            result = {
              ok: true,
              message,
              target,
              // 展示剥离：身份证 [id:…] 是内部合并机制，模型可见输出一律剥掉
              // （施工图 §4.7；内部匹配用原文，不受影响）。
              entries: entries.map((entry) => stripEntrySummary(stripEntryId(entry))),
              chars: entries.map((entry) => stripEntrySummary(stripEntryId(entry))).join('\n').length,
              total,
              earliest,
              latest,
            }
            break
          }
          case 'add': {
            // ── entries 多轨批量（每轮收尾合并写 daily+project）──
            // 仅支持 daily/project 两轨（schema enum 已限；此处程序再兜底，
            // 防绕过 memory/user 的 subagent 门禁与 key 的确认队列）。
            // 逐项独立执行、独立成败，汇总到 multi 返回。
            if (Array.isArray(args.entries) && args.entries.length > 0) {
              const multi = []
              for (const item of args.entries) {
                const t = item?.target
                const c = String(item?.content ?? '').trim()
                if (t !== 'daily' && t !== 'project') {
                  multi.push({ target: String(t ?? '?'), ok: false, message: mt('msg.batchUnsupportedTrack') })
                  continue
                }
                if (c === '') {
                  multi.push({ target: t, ok: false, message: mt('msg.emptyContent') })
                  continue
                }
                // 单轨容错（issue #18 建议第 3 条）：任何一轨写入抛异常
                // （如 Windows 上锁文件删除被占用、记忆目录无法创建等）
                // 只记为该轨失败，不中断循环、不丢弃其余轨道。
                let r
                try {
                  r = await addOne(t, c, item?.feedback, exec)
                } catch (error) {
                  r = { ok: false, message: mt('msg.writeError', { detail: error?.message ?? String(error) }) }
                }
                multi.push({ target: t, ok: r.ok, message: r.message })
              }
              const allOk = multi.every((m) => m.ok)
              result = {
                ok: allOk,
                message: mt('msg.batchSummary', { count: multi.length }) + multi.map((m) => `${m.target}=${m.ok ? mt('msg.ok') : mt('msg.failed')}`).join(' '),
                multi,
              }
              break
            }
            // ── 单轨 add（原逻辑 + feedback 参数）──
            let content = String(args.content ?? '').trim()
            let branchWarning = ''
            // key 轨的分支范围：branches=main,dev → 条目带 [branch:main,dev] 标记；
            // 缺省/空 = 全部（无标记）。对不存在的分支只警告、照常写入（分支以后可能创建）。
            if (target === 'key' && args.branches !== undefined && String(args.branches).trim() !== '') {
              const list = String(args.branches).split(',').map((b) => b.trim()).filter((b) => b.length > 0)
              if (list.length > 0) {
                content = `[branch:${list.join(',')}] ${content}`
                const known = gitBranchList(memoryCwd(exec?.agent))
                if (known.length > 0) {
                  const unknown = list.filter((b) => !known.includes(b))
                  if (unknown.length > 0) {
                    branchWarning = mt('msg.branchWarningUnknown', { branches: unknown.join(', ') })
                  }
                }
              }
            }
            const addOneResult = await addOne(target, content, args.feedback, exec, args.summary)
            if (addOneResult.ok && branchWarning !== '') addOneResult.message += branchWarning
            result = addOneResult
            break
          }
          case 'replace':
            result = outcomeOnly(store.replace(target, args.match, args.content, exec.agent))
            break
          case 'remove':
            result = outcomeOnly(store.remove(target, args.match, exec.agent))
            break
          case 'archive': {
            // 归档：主轨条目 → 对应归档文件（仅 memory/user/key 三轨）。
            // 与记忆 Tab「归档」按钮同一语义——按唯一子串片段从主轨移除
            // 整条，原文追加进 MEMORY-archive.md / USER-archive.md /
            // projects/<项目>/KEY-archive.md（key 需会话工作目录）。
            // 可逆：记忆 Tab 归档页「移回主记忆」可转正。
            // 顺序：先归档、后删除——先用 peek 预览命中原文并写入归档
            // 文件，归档写入成功后再从主轨删除；归档失败时主轨条目原样
            // 保留（绝不丢数据）。删除失败（并发下 match 已变化）时归档
            // 里会多出一条可手动清理的条目，但主轨数据仍在、可恢复——
            // 权衡取「宁可重复、不可丢失」。
            if (target !== 'memory' && target !== 'user' && target !== 'key') {
              result = { ok: false, message: mt('msg.archiveTracksOnly'), target }
              break
            }
            const match = String(args.match ?? '').trim()
            if (!match) {
              result = { ok: false, message: mt('msg.archiveEmptyMatch'), target }
              break
            }
            const cwd = memoryCwd(exec?.agent)
            if (target === 'key' && !cwd) {
              result = { ok: false, message: mt('msg.archiveKeyNeedsCwd'), target }
              break
            }
            // 第一步：预览命中原文（只读，不写盘）
            const preview = store.peek(target, match, exec.agent)
            if (!preview.ok) {
              result = outcomeOnly(preview)
              break
            }
            // 第二步：先把原文写进归档文件（原子写 + 目录锁）
            const appended = archive.append(target, preview.entry, cwd)
            if (!appended.ok) {
              result = {
                ok: false,
                message: mt('msg.archiveAppendFailed', { detail: appended.message ?? '?' }),
                target,
              }
              break
            }
            // 第三步：归档成功后再从主轨删除
            const removed = store.remove(target, match, exec.agent)
            if (!removed.ok) {
              result = {
                ok: false,
                message: mt('msg.archivePartial', { total: appended.total, detail: removed.message }),
                target,
              }
              break
            }
            result = {
              ok: true,
              message: mt('msg.archivedDone', { target, total: appended.total }),
              target,
            }
            break
          }
          case 'expand': {
            // 渐进式披露：按 ID 加载 key 轨条目全文
            if (target !== 'key') {
              result = { ok: false, message: mt('msg.expandKeyOnly'), target }
              break
            }
            if (!args.id) {
              result = { ok: false, message: mt('msg.expandNeedsId'), target }
              break
            }
            const cwd = memoryCwd(exec?.agent)
            if (!cwd) {
              result = { ok: false, message: mt('msg.expandNeedsCwd'), target }
              break
            }
            const keyAgent = { session: { header: { cwd } } }
            // 分支作用域过滤（审查修复）：与快照注入/key 轨 list 同一规则——
            // 只有当前分支可见的条目（无标记=全部 + [branch:…] 含当前分支）
            // 才能 expand，防止分支 A 的会话 expand 出仅限分支 B 的条目。
            const branch = config.keyBranchFilter !== false ? gitBranch(cwd) : undefined
            let keyEntries = store.entriesOf('key', keyAgent)
            if (branch !== undefined) {
              keyEntries = keyEntries.filter((entry) => {
                const scope = parseEntryBranches(entry)
                return scope === null || scope.includes(branch)
              })
            }
            const found = keyEntries.find(e => e.includes(`[id:${args.id}]`) || legacyIdFor(e) === args.id)
            if (!found) {
              result = { ok: false, message: mt('msg.expandNotFound', { id: args.id }), target }
              break
            }
            result = {
              ok: true,
              message: mt('msg.expandFullText'),
              target,
              entries: [stripEntrySummary(stripEntryId(found))],
            }
            break
          }
          default:
            result = { ok: false, message: mt('msg.unknownAction', { action }), target }
        }
      } catch (error) {
        // e.g. project memory without a session cwd
        result = { ok: false, message: error?.message ?? String(error), target }
      }
      return result
    },
  }
}


/**
 * 构建 COI 任务注入的记忆上下文文本（与 DSH 会话注入同源同规则）：
 *   长期记忆 + 用户档案（所有任务注入）；项目关键记忆仅在有 cwd 时注入，
 *   且按 git 分支过滤（与 keyBranchFilter 一致：只注入无标记或覆盖当前
 *   分支的条目）。**不注入 AGENTS.md**（用户决策：DSH 的每轮纪律/开发规则
 *   只约束 DSH 主模型，不应强加给外部 COI）。项目日志/每日日志不注入
 *   （流水太长，与 DSH 快照策略一致）。
 *   tracks 可只取部分轨（'memory'/'user'/'key' 子集，COI 调度由 AI 经
 *   injectTracks 自主选择）；缺省=全部三轨。
 *   excludeDshOnly：true = 跳过带「仅 DSH」标记（[dsh-only]）的条目——
 *   这些条目只适用于 DSH 自身（DSH 纪律/规则/架构类事实），外部执行器
 *   不必遵循 DSH 规则，注入只会让它们困惑。COI 调度注入时传 true；DSH
 *   自身快照注入不传（标记条目照常注入 DSH）。
 * @param {MemoryStore} store - 记忆 store。
 * @param {object} [opts] - { cwd, branch, tracks, excludeDshOnly }。
 * @returns {string} 拼接好的上下文文本（无内容返回空串）。
 */
export function buildMemoryContext(store, { cwd, branch: declaredBranch, tracks, excludeDshOnly } = {}) {
  // tracks 缺省=全部三轨（兼容快照等既有调用方）；COI 调度时由 AI 经
  // injectTracks 参数自主选择（scope 与注入无关，任何层级都能选轨注入）
  const want = (track) => tracks === undefined || tracks.includes(track)
  // 「仅 DSH」标记过滤：excludeDshOnly=true（外部执行器注入）时整条跳过
  // 带 [dsh-only] 的条目；DSH 自身注入（false/缺省）原样保留
  const dshOnlySafe = (entries) => (excludeDshOnly ? entries.filter((entry) => !parseEntryDshOnly(entry)) : entries)
  const parts = []
  if (want('memory')) {
    const memoryEntries = dshOnlySafe(store.entriesOf('memory'))
    if (memoryEntries.length > 0) parts.push(`${st('ctx.memoryGlobal')}\n${memoryEntries.join('\n')}`)
  }
  if (want('user')) {
    const userEntries = dshOnlySafe(store.entriesOf('user'))
    if (userEntries.length > 0) parts.push(`${st('ctx.userProfile')}\n${userEntries.join('\n')}`)
  }
  if (want('key') && cwd) {
    const keyAgent = { session: { header: { cwd } } }
    let keyEntries = dshOnlySafe(store.entriesOf('key', keyAgent))
    // 分支过滤：优先用任务声明的分支（scope=project 可挂 branch，如
    // feat/tag-question-paper）；任务未声明时回退到 cwd 目录当前 checkout
    // 的分支（git branch --show-current，与 DSH 会话注入同规则）。非 git
    // 仓库/获取失败 → 全部注入。
    const branch = declaredBranch ?? gitBranch(cwd)
    if (branch !== undefined) {
      keyEntries = keyEntries.filter((entry) => {
        const scope = parseEntryBranches(entry)
        return scope === null || scope.includes(branch)
      })
    }
    if (keyEntries.length > 0) {
      const head = branch !== undefined ? st('ctx.keyWithBranch', { branch }) : st('ctx.keyPlain')
      // 展示剥离：身份证 [id:…] 不注入（审查 P1-5：COI/外部执行器出口）
      // 展示剥离：身份证 + 摘要标记（与 DSH 快照全量注入同规则；正文完整时
      // [summary:…] 是仅供摘要模式用的元数据，不注入外部执行器）
      parts.push(`${head}\n${keyEntries.map((entry) => stripEntrySummary(stripEntryId(entry))).join('\n')}`)
    }
  }
  return parts.join('\n\n')
}

/**
 * The plugin entrypoint.
 * @param {object} ctx - the plugin context (`tools`, `systemPrompt` injected).
 * @param {object} [rawConfig] - raw cordis config.
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig)
  // Host-side locale (English support): resolve once at boot from the DSH
  // Language preference (default 'en' when unset), then follow live changes
  // through the settings commit event. Getter-based tool descriptions and
  // snapshot builders read the active locale per call, so a flip takes
  // effect on the next model request / injected turn without re-registering
  // anything. The 'locale' namespace belongs to DSH's own locale plugin —
  // we only read it here and never write to it.
  //
  // 2026-09-28（DSH 0.2.0 适配）：宿主把 settings 服务的 get() 移除、改为
  // describe()，并把提交事件从 'settings/updated' 改名为
  // 'settings/document-updated'。两个事件名都订阅（未知事件名在 cordis 里
  // 只是永不触发，不会报错），读值统一走 settings-compat 的版本兼容层，
  // 于是新老宿主都能就地跟随语言切换。
  setLocale(resolveLocale(ctx))
  ctx.effect(() => {
    const settings = ctx.get('settings')
    if (!hasSettingsRead(settings)) return () => {}
    const disposers = SETTINGS_CHANGE_EVENTS.map((event) => ctx.on(event, (ns) => {
      if (ns === 'locale') setLocale(resolveLocale(ctx))
    }))
    return () => { for (const dispose of disposers) dispose() }
  }, 'dsh-memory-evolve: locale watcher')
  const store = new MemoryStore(config.memoryDir, {
    ...config,
    // 记忆同步接线（施工图 §4.2/§6）：entryIdMode 随 syncEnabled 动态开关
    // （syncCtrl.sync() 里同步）；projectDirResolver 让 sync 项目（迁移到
    // projectId 目录后）的 store 读写定位到新目录，未启用项目回退原逻辑。
    entryIdMode: config.syncEnabled ? 'on' : 'off',
    projectDirResolver: makeProjectDirResolver(config),
  })
  const archive = new ArchiveStore(config.memoryDir, { projectDirResolver: makeProjectDirResolver(config) })
  const queue = new SuggestionQueue(config.suggestionsFile)
  const stateFile = resolve(config.stateFile ?? join(config.memoryDir, 'plugin-state.json'))

  // Runtime configuration: cordis config (static defaults) overlaid with the
  // persisted state file, which the Web settings panel updates live.
  const state = loadState(stateFile)
  const runtime = { ...config }
  let syncDispose = null
  let syncStatusRef = null
  let syncOpsRef = null
  for (const key of RUNTIME_KEYS) {
    if (state[key] !== undefined) runtime[key] = state[key]
  }
  const getRuntime = () => runtime
  const counter = reviewTurnCounter(ctx, getRuntime)
  const writeGap = writeGapCounter(ctx, () => getRuntime().perTurnWriteGuard !== false)
  const updateRuntime = (patch) => {
    const entries = Object.entries(patch)
    for (const [key, value] of entries) validateRuntimePatch(key, value)
    const nextState = { ...state, ...patch }
    const nextRuntime = { ...runtime, ...patch }
    saveState(stateFile, nextState)
    Object.assign(state, nextState)
    Object.assign(runtime, nextRuntime)
    return { ...runtime }
  }

  let reviewToolsDispose = null
  const reviewCtrl = {
    sync(desired = runtime.reviewEnabled === true) {
      const enabled = desired === true
      if (enabled && reviewToolsDispose === null) {
        reviewToolsDispose = ctx.effect(() => {
          let suggestDispose = null
          try {
            suggestDispose = ctx.tools.register(suggestToolDefinition(config, queue, () => false))
            const statusDispose = ctx.tools.register(reviewStatusTool(getRuntime, counter))
            return () => { try { statusDispose() } finally { suggestDispose() } }
          } catch (error) {
            suggestDispose?.()
            throw error
          }
        }, 'dsh-memory-evolve: review tools')
      } else if (!enabled && reviewToolsDispose !== null) {
        const dispose = reviewToolsDispose
        reviewToolsDispose = null
        dispose()
      }
    },
  }

  const applyRuntimePatch = (patch) => {
    const previousReviewEnabled = runtime.reviewEnabled === true
    const desiredReviewEnabled = Object.hasOwn(patch, 'reviewEnabled')
      ? patch.reviewEnabled
      : previousReviewEnabled
    if (Object.hasOwn(patch, 'reviewEnabled')) validateRuntimePatch('reviewEnabled', patch.reviewEnabled)
    let next
    try {
      reviewCtrl.sync(desiredReviewEnabled)
      next = updateRuntime(patch)
    } catch (error) {
      try {
        reviewCtrl.sync(previousReviewEnabled)
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], 'dsh-memory-evolve: 运行时设置失败且审查工具回滚不完整')
      }
      throw error
    }
    transcriptCtrl.sync()
    syncCtrl.sync()
    return next
  }

  // 1. Memory snapshot injection
  if (config.injectMemory) {
    ctx.effect(() => {
      try {
        return ctx.systemPrompt.context({
          name: 'memory:snapshot',
          order: config.snapshotOrder,
          text: (context) => {
            const rt = getRuntime()
            const titleSvc = typeof ctx.get === 'function' ? ctx.get('sessionTitle') : ctx.sessionTitle
            return renderSnapshot(rt, store, context.agent, counter, titleSvc, writeGap)
          },
        })
      } catch (error) {
        if (error instanceof Error && error.message.includes('already registered')) {
          console.warn('[memory-evolve] memory:snapshot 已注册，跳过重复注册（issue #23 幂等保护）')
          return () => {}
        }
        throw error
      }
    }, 'dsh-memory-evolve: memory snapshot')
  }

  // 2. The memory tool
  ctx.effect(() => ctx.tools.register(memoryTool(ctx, config, store, queue, getRuntime, archive, writeGap)), 'dsh-memory-evolve: memory tool')

  // 3. In-turn review tools
  reviewCtrl.sync()

  // 4. Builtin memory skill sync (memory-consolidate)
  syncBuiltinSkillsIfEnabled(config)

  // 5. Cross-workspace transcript read tool (de_transcript) + FTS5 index
  let transcriptDispose = null
  let transcriptIndex = null
  const transcriptCtrl = {
    sync() {
      const enabled = runtime.transcriptReadEnabled === true
      if (enabled && transcriptDispose === null) {
        try {
          transcriptIndex = new TranscriptIndex(join(config.memoryDir, 'transcript-index.sqlite'))
        } catch {
          transcriptIndex = null
        }
        transcriptDispose = ctx.effect(() => {
          const d = ctx.tools.register(transcriptToolDefinition({
            getPersistence: () => {
              try {
                return ctx.sessionPersistence ?? null
              } catch {
                return null
              }
            },
            getIndex: () => (transcriptIndex && transcriptIndex.available === true ? transcriptIndex : null),
          }))
          return () => {
            try { d?.() } finally {
              try { transcriptIndex?.close() } catch { /* 已关闭 */ }
              transcriptIndex = null
            }
          }
        }, 'dsh-memory-evolve: transcript tool')
      } else if (!enabled && transcriptDispose !== null) {
        transcriptDispose()
        transcriptDispose = null
      }
    },
  }
  transcriptCtrl.sync()

  const INDEX_WARM_DELAY_MS = 15000
  let indexWarmTimer = null
  ctx.effect(() => {
    const timer = setTimeout(() => {
      indexWarmTimer = null
      try {
        if (!transcriptIndex || transcriptIndex.available !== true) return
        const persistence = ctx.sessionPersistence
        if (!persistence) return
        const dirs = listAllSessionDirs()
        if (dirs.length === 0) return
        void refreshTranscriptIndex(transcriptIndex, persistence, dirs, { concurrency: 2 })
          .then(() => {
            try { transcriptIndex?.cacheTrim({ maxEntries: 300 }) } catch { /* 修剪失败无影响 */ }
          })
          .catch(() => {})
      } catch {}
    }, INDEX_WARM_DELAY_MS)
    if (typeof timer?.unref === 'function') timer.unref()
    indexWarmTimer = timer
    return () => {
      if (indexWarmTimer !== null) { clearTimeout(indexWarmTimer); indexWarmTimer = null }
    }
  }, 'dsh-memory-evolve: transcript index warmup')

  // 6. Memory cross-device git sync (initialized before webServer so syncOpsRef is ready)
  const syncCtrl = {
    sync() {
      const enabled = runtime.syncEnabled === true
      store.entryIdMode = enabled ? 'on' : 'off'
      if (syncDispose === null) {
        const installed = installMemorySync(ctx, { config, getRuntime, applyRuntimePatch, store })
        syncDispose = installed.dispose
        syncStatusRef = installed.syncStatus
        syncOpsRef = installed.ops
      }
    },
  }
  syncCtrl.sync()

  // 7. Web API (memory / suggestions / archive / migrate / sync / config / version)
  ctx.inject(['webServer'], (webCtx) => {
    const updateOps = getUpdateChecker({ fallbackDir: config.memoryDir })
    void updateOps.status().catch(() => {})
    const resolveReveal = (target) => resolveRevealTarget(config, target)
    const revealPath = (path) => new Promise((resolve, reject) => {
      const commands = process.platform === 'darwin' ? ['open']
        : process.platform === 'win32' ? ['explorer']
          : ['xdg-open', 'wslview', 'explorer.exe']
      const tryNext = (index) => {
        if (index >= commands.length) {
          reject(new Error('没有可用的打开命令（Linux/WSL 请安装 xdg-utils，或使用 Windows 自带的 explorer.exe）'))
          return
        }
        const command = commands[index]
        const args = command === 'explorer.exe' ? [toWindowsPath(path)] : [path]
        const child = spawn(command, args, { stdio: 'ignore' })
        child.on('error', () => tryNext(index + 1))
        child.on('spawn', () => resolve())
      }
      tryNext(0)
    })
    const fallbackSyncOps = {
      setup: async () => ({ kind: 'error', text: translate(MISC_DICT, 'misc.syncNotReady', undefined, getLocale()) }),
      sync: async () => ({ kind: 'error', text: translate(MISC_DICT, 'misc.syncNotReady', undefined, getLocale()) }),
      off: () => ({ kind: 'error', text: translate(MISC_DICT, 'misc.syncNotReady', undefined, getLocale()) }),
      resolve: async () => ({ kind: 'error', text: translate(MISC_DICT, 'misc.syncNotReady', undefined, getLocale()) }),
      conflicts: () => [],
      migrate: () => null,
    }
    webCtx.effect(() => installApi(webCtx, {
      store, archive, queue, getRuntime, updateRuntime: applyRuntimePatch, resolveRevealTarget: resolveReveal, revealPath,
      config,
      resolveConnection: () => {
        try {
          return ctx.get('connection') ?? null
        } catch {
          return null
        }
      },
      readEvents: (sessionId) => readSessionEvents(ctx.sessionPersistence, sessionId),
      resolveCwd: (sessionId) => memoryCwd(ctx.get('agents')?.get?.(sessionId)),
      syncStatus: (cwd) => (syncStatusRef ? syncStatusRef(cwd) : { enabled: false, initialized: false }),
      syncOps: () => syncOpsRef ?? fallbackSyncOps,
      updateOps,
    }), 'dsh-memory-evolve: web api')
  })

  // 8. Review command (/memory_review)
  ctx.inject(['commands'], (cmdCtx) => {
    const registerCmd = () => {
      const dispose = cmdCtx.commands.register(reviewCommand(config, store, null, archive, queue, () => false))
      return typeof dispose === 'function' ? dispose : undefined
    }
    if (typeof cmdCtx.effect === 'function') {
      cmdCtx.effect(registerCmd, 'dsh-memory-evolve: review command')
    } else {
      registerCmd()
    }
  })
}
