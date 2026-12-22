#!/usr/bin/env node
/**
 * 旧看板 → 中枢 · 导入 dry-run（只读）
 *
 * 做什么：
 *   1. 读旧看板 board.json 与宿主 workspace.json；
 *   2. 只读打开 hub.sqlite，检查每个工作区是否已注册项目、每张卡是否已导入；
 *   3. 按 lib/board.js 的 importLegacyBoard 同一套规则预演落点（列 → 状态、history → 需求版本）；
 *   4. 输出清单、对账结果、冲突与不可归属项。
 *
 * 不做什么：
 *   - 不修改 board.json（只读）；
 *   - 不写 hub.sqlite（readOnly 打开）；
 *   - 不注册项目、不建卡、不动 init-db。
 *
 * 用法：
 *   node scripts/import-dry-run.mjs [--board <path>] [--workspaces <path>] [--db <path>]
 *                                   [--out <file.json>] [--print]
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) out[key] = true
    else {
      out[key] = next
      i += 1
    }
  }
  return out
}

function readJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`读取 ${label} 失败：${file}\n${(error && error.message) || error}`)
  }
}

function normalizePath(value) {
  const text = String(value || '').replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-zA-Z]:/.test(text) ? text.toLowerCase() : text
}

/** 与 lib/board.js 的 truncate 保持一致。 */
function truncate(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

/** 与 lib/board.js 的 cardState 一致。 */
function cardState(columnId, card) {
  if (columnId === 'done') return 'done'
  if (columnId === 'todo') return 'todo'
  return card.sessionId ? 'review' : 'queued'
}

/** 与 lib/stage.js 的 legacyColumnOf 一致（导入后回投影到哪一列）。 */
function legacyColumn(state) {
  if (state === 'todo' || state === 'blocked') return 'todo'
  if (state === 'done' || state === 'dropped' || state === 'cancelled') return 'done'
  return 'doing'
}

/**
 * 打开中枢库的**副本**用于只读检查。
 *
 * 为什么不直接以 readOnly 打开原库：中枢库是 WAL 模式，只读连接需要能建 -shm，
 * 拿不到就报 disk I/O error；直接以读写方式打开又会碰活库。
 * 因此复制 db/-wal/-shm 到临时目录再打开，原库一个字节都不动。
 *
 * @returns {{ db: DatabaseSync, dir: string } | null}
 */
function openSnapshot(file) {
  if (!fs.existsSync(file)) return null
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-dry-run-'))
  for (const suffix of ['', '-wal', '-shm']) {
    const from = `${file}${suffix}`
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(dir, `hub.sqlite${suffix}`))
  }
  try {
    return { db: new DatabaseSync(path.join(dir, 'hub.sqlite')), dir }
  } catch (error) {
    throw new Error(`打开 hub.sqlite 副本失败：${file}\n${(error && error.message) || error}`)
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const boardFile = args.board || path.join(DSH_HOME, 'dsh-my-taskboard', 'board.json')
  const workspaceFile = args.workspaces || path.join(DSH_HOME, 'storages', 'workspace.json')
  const dbFile = args.db || path.join(DSH_HOME, 'dsh-super-hub', 'hub.sqlite')
  const outFile = args.out || path.join(os.tmpdir(), 'hub-import-dry-run.json')

  const board = readJson(boardFile, '旧看板 board.json')
  const registry = readJson(workspaceFile, '宿主 workspace.json')

  if (!board || !Array.isArray(board.columns)) {
    throw new Error('board.json 结构不符：缺少 columns 数组')
  }

  // workspace.json 是「key = workspaceId，value = 行」的表结构。
  const workspaceRows = registry?.tables?.workspaces || {}
  const workspaces = new Map()
  for (const [workspaceId, row] of Object.entries(workspaceRows)) {
    workspaces.set(workspaceId, {
      workspaceId,
      path: typeof row?.path === 'string' ? row.path : '',
      title: typeof row?.title === 'string' ? row.title : '',
      sessionCount: Array.isArray(row?.sessionIds) ? row.sessionIds.length : 0
    })
  }

  // 中枢侧现状（只读副本）。
  const snapshot = openSnapshot(dbFile)
  const db = snapshot ? snapshot.db : null
  const registeredByWorkspace = new Map()
  const registeredByPath = new Map()
  const importedCardIds = new Set()
  let importAlreadyDone = false
  if (db) {
    try {
      for (const row of db.prepare("SELECT project_id, workspace_id, root_path, title, state FROM projects").all()) {
        if (row.state === 'retired') continue
        registeredByWorkspace.set(row.workspace_id, row)
        registeredByPath.set(normalizePath(row.root_path), row)
      }
      for (const row of db.prepare('SELECT legacy_card_id FROM tasks WHERE legacy_card_id IS NOT NULL').all()) {
        importedCardIds.add(row.legacy_card_id)
      }
      const flag = db.prepare("SELECT value FROM meta WHERE key = 'legacy_import_done'").get()
      importAlreadyDone = flag ? Number(flag.value) === 1 : false
    } finally {
      db.close()
      fs.rmSync(snapshot.dir, { recursive: true, force: true })
    }
  }

  // 逐卡预演。
  const cards = []
  const seen = new Map()
  const conflicts = []
  const workspaceStats = new Map()

  for (const column of board.columns) {
    const columnId = typeof column?.id === 'string' ? column.id : ''
    const list = Array.isArray(column?.cards) ? column.cards : []
    let order = 0
    for (const card of list) {
      if (!card || typeof card !== 'object') continue
      order += 1
      const legacyCardId = typeof card.id === 'string' ? card.id.slice(0, 64) : ''
      const title = typeof card.title === 'string' ? card.title : ''
      const workspaceId = typeof card.workspaceId === 'string' ? card.workspaceId : ''
      const issues = []

      if (!legacyCardId) issues.push('EMPTY_CARD_ID')
      else if (seen.has(legacyCardId)) issues.push('DUPLICATE_CARD_ID')
      else seen.set(legacyCardId, columnId)

      if (!truncate(title, 500)) issues.push('EMPTY_TITLE_WILL_BE_SKIPPED')
      if (!workspaceId) issues.push('EMPTY_WORKSPACE_ID')

      const ws = workspaces.get(workspaceId)
      if (workspaceId && !ws) issues.push('UNKNOWN_WORKSPACE')
      if (ws && ws.path && !fs.existsSync(ws.path)) issues.push('WORKSPACE_DIR_MISSING')

      if (legacyCardId && importedCardIds.has(legacyCardId)) issues.push('ALREADY_IMPORTED')

      const history = Array.isArray(card.history) ? card.history : []
      const usable = history.filter((entry) => entry && typeof entry.text === 'string' && entry.text.trim())
      if (history.length && !usable.length) issues.push('HISTORY_ALL_EMPTY')
      if (!history.length) issues.push('NO_HISTORY_FALLBACK_TO_TITLE')

      const state = cardState(columnId, card)

      const stat = workspaceStats.get(workspaceId || '(空)') || {
        workspaceId: workspaceId || '',
        cardCount: 0,
        columns: {},
        registeredProjectId: null,
        registeredPath: '',
        workspacePath: ws?.path || '',
        workspaceTitle: ws?.title || '',
        known: Boolean(ws)
      }
      stat.cardCount += 1
      stat.columns[columnId] = (stat.columns[columnId] || 0) + 1
      workspaceStats.set(workspaceId || '(空)', stat)

      cards.push({
        legacyCardId,
        column: columnId,
        boardOrder: order,
        targetState: state,
        targetColumn: legacyColumn(state),
        titleChars: title.length,
        workspaceId,
        workspacePath: ws?.path || '',
        historyEntries: history.length,
        usableHistory: usable.length,
        hasSession: Boolean(card.sessionId),
        issues
      })

      for (const code of issues) {
        if (code === 'NO_HISTORY_FALLBACK_TO_TITLE' || code === 'HISTORY_ALL_EMPTY') continue
        conflicts.push({ legacyCardId, workspaceId, code })
      }
    }
  }

  // 工作区对账：能否直接复用已注册项目，还是需要先注册。
  const workspacePlan = []
  const needRegister = []
  for (const stat of workspaceStats.values()) {
    if (!stat.workspaceId) {
      workspacePlan.push({ ...stat, action: 'blocked', reason: '卡片缺 workspaceId，无法归属' })
      continue
    }
    const byWorkspace = registeredByWorkspace.get(stat.workspaceId)
    const byPath = stat.workspacePath ? registeredByPath.get(normalizePath(stat.workspacePath)) : undefined
    let action = 'register'
    let reason = ''
    let projectId = null
    if (byWorkspace) {
      action = 'reuse'
      reason = 'workspaceId 已注册'
      projectId = byWorkspace.project_id
    } else if (byPath) {
      action = 'rebind'
      reason = `同路径已注册为其它 workspaceId（${byPath.workspace_id}），注册时会重绑`
      projectId = byPath.project_id
    } else if (!stat.workspacePath) {
      action = 'blocked'
      reason = '宿主 workspace.json 中查不到该工作区，拿不到目录'
    }
    if (action === 'register' || action === 'rebind') needRegister.push(stat.workspaceId)
    workspacePlan.push({ ...stat, action, reason, projectId })
  }

  const blocking = conflicts.filter((item) =>
    ['DUPLICATE_CARD_ID', 'UNKNOWN_WORKSPACE', 'EMPTY_WORKSPACE_ID', 'EMPTY_CARD_ID'].includes(item.code)
  )

  const manifest = {
    generatedAt: new Date().toISOString(),
    inputs: {
      board: boardFile,
      workspaces: workspaceFile,
      hubDb: dbFile,
      hubDbExists: Boolean(db),
      boardVersion: board.version ?? null
    },
    hubState: { legacyImportDone: importAlreadyDone, importedCards: importedCardIds.size, projects: registeredByWorkspace.size },
    summary: {
      cards: cards.length,
      byColumn: cards.reduce((acc, card) => {
        acc[card.column] = (acc[card.column] || 0) + 1
        return acc
      }, {}),
      byTargetState: cards.reduce((acc, card) => {
        acc[card.targetState] = (acc[card.targetState] || 0) + 1
        return acc
      }, {}),
      byTargetColumn: cards.reduce((acc, card) => {
        acc[card.targetColumn] = (acc[card.targetColumn] || 0) + 1
        return acc
      }, {}),
      workspaces: workspacePlan.length,
      toRegister: needRegister.length,
      warnings: conflicts.length - blocking.length,
      blocking: blocking.length
    },
    workspaces: workspacePlan,
    conflicts,
    blocking,
    cards
  }

  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, JSON.stringify(manifest, null, 2), 'utf8')

  printManifest(manifest, outFile)
  process.exitCode = blocking.length > 0 ? 2 : 0
}

function printManifest(manifest, outFile) {
  const { summary, hubState, inputs } = manifest
  console.log('旧看板 → 中枢 · 导入 dry-run（只读，未写库）')
  console.log(`  看板：${inputs.board}`)
  console.log(`  工作区表：${inputs.workspaces}`)
  console.log(`  中枢库：${inputs.hubDb}${inputs.hubDbExists ? '' : '（不存在）'}`)
  console.log(`  中枢现状：已导入=${hubState.legacyImportDone}，已存在旧卡=${hubState.importedCards}，已注册项目=${hubState.projects}`)
  console.log('')
  console.log(`卡总数：${summary.cards}`)
  console.log(`  原列：${formatCounts(summary.byColumn)}`)
  console.log(`  落状态：${formatCounts(summary.byTargetState)}`)
  console.log(`  投影回列：${formatCounts(summary.byTargetColumn)}`)
  console.log('')

  console.log('按工作区对账：')
  for (const ws of manifest.workspaces) {
    const tag = ws.action === 'reuse' ? '复用' : ws.action === 'register' ? '需注册' : ws.action === 'rebind' ? '需重绑' : '阻塞'
    console.log(`  [${tag}] ${ws.workspaceTitle || '(无标题)'}  ${ws.workspacePath || '(无路径)'}`)
    console.log(`          workspaceId=${ws.workspaceId || '(空)'}  卡片=${ws.cardCount}  列分布=${formatCounts(ws.columns)}`)
    if (ws.reason) console.log(`          ${ws.reason}`)
    if (ws.projectId) console.log(`          projectId=${ws.projectId}`)
  }
  console.log('')

  const counts = manifest.conflicts.reduce((acc, item) => {
    acc[item.code] = (acc[item.code] || 0) + 1
    return acc
  }, {})
  const codes = Object.keys(counts)
  console.log(`冲突/风险：${manifest.conflicts.length} 条${codes.length ? `（${codes.map((code) => `${code}×${counts[code]}`).join('，')}）` : ''}`)
  for (const item of manifest.conflicts.slice(0, 20)) {
    console.log(`  - ${item.code}  card=${item.legacyCardId || '(空)'}  workspace=${item.workspaceId || '(空)'}`)
  }
  if (manifest.conflicts.length > 20) console.log(`  …其余 ${manifest.conflicts.length - 20} 条见清单文件`)
  console.log('')

  if (manifest.blocking.length) {
    console.log(`阻断项：${manifest.blocking.length} 条，当前状态下 importLegacyBoard 会直接拒绝（UNKNOWN_WORKSPACE / VALIDATION）。`)
  } else {
    console.log('阻断项：0 条。注册缺失项目后即可真实导入。')
  }
  console.log('')
  console.log(`清单已写出：${outFile}`)
}

function formatCounts(map) {
  const entries = Object.entries(map || {})
  if (!entries.length) return '(无)'
  return entries.map(([key, value]) => `${key}=${value}`).join(' ')
}

main()
