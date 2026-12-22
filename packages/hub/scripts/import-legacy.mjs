#!/usr/bin/env node
/**
 * 旧看板 → 中枢 · 真实导入（写库）
 *
 * 顺序固定：备份 → 注册项目身份 → 导入卡片 → 回读对账。
 * 任一步失败即停，不会跳过继续往下写。
 *
 * 用法：
 *   node scripts/import-legacy.mjs [--board <path>] [--workspaces <path>] [--db <path>] [--backup-root <dir>]
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openHubDb } from '../lib/db.js'
import { importLegacyBoard, projectBoard } from '../lib/board.js'
import { registerProject } from '../lib/identity.js'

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

function backup(files, root) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const dir = path.join(root, `hub-import-${stamp}`)
  fs.mkdirSync(dir, { recursive: true })
  const copied = []
  for (const file of files) {
    if (!fs.existsSync(file)) continue
    const target = path.join(dir, path.basename(file))
    fs.copyFileSync(file, target)
    copied.push({ from: file, to: target, bytes: fs.statSync(target).size })
  }
  return { dir, copied }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const boardFile = args.board || path.join(DSH_HOME, 'dsh-my-taskboard', 'board.json')
  const workspaceFile = args.workspaces || path.join(DSH_HOME, 'storages', 'workspace.json')
  const dbFile = args.db || path.join(DSH_HOME, 'dsh-super-hub', 'hub.sqlite')
  const backupRoot = args['backup-root'] || path.join(DSH_HOME, 'backups')

  const board = readJson(boardFile, '旧看板 board.json')
  const registry = readJson(workspaceFile, '宿主 workspace.json')
  const workspaceRows = registry?.tables?.workspaces || {}

  // 1) 备份：备份不成功就不写库。
  const saved = args['verify-only'] ? null : backup([boardFile, dbFile, `${dbFile}-wal`, `${dbFile}-shm`], backupRoot)
  if (saved) {
    console.log(`[1/4] 备份完成：${saved.dir}`)
    for (const item of saved.copied) console.log(`      ${path.basename(item.from)}  ${item.bytes} bytes`)
  }

  const db = openHubDb(dbFile)
  try {
    let projects = []
    if (args['verify-only']) {
      projects = db
        .prepare("SELECT project_id, workspace_id, root_path, title FROM projects WHERE state <> 'retired'")
        .all()
        .map((row) => ({ workspaceId: row.workspace_id, projectId: row.project_id, rootPath: row.root_path, title: row.title, cardCount: 0 }))
      console.log(`[1-3/4] --verify-only：跳过备份/注册/导入，直接回读核对（已有项目 ${projects.length} 个）`)
    } else {
    // 2) 注册项目身份：只为「真的有卡片」的工作区注册。
    const used = new Map()
    for (const column of board.columns) {
      for (const card of column?.cards || []) {
        const workspaceId = typeof card?.workspaceId === 'string' ? card.workspaceId : ''
        if (!workspaceId) continue
        used.set(workspaceId, (used.get(workspaceId) || 0) + 1)
      }
    }

    console.log(`[2/4] 注册项目身份：${used.size} 个`)
    for (const [workspaceId, cardCount] of used) {
      const row = workspaceRows[workspaceId]
      if (!row || typeof row.path !== 'string' || !row.path) {
        throw new Error(`工作区 ${workspaceId} 在 workspace.json 中找不到目录，停止导入`)
      }
      const project = registerProject(db, {
        workspaceId,
        rootPath: row.path,
        title: typeof row.title === 'string' ? row.title : ''
      })
      projects.push({ workspaceId, projectId: project.projectId, rootPath: project.rootPath, cardCount })
      console.log(`      ${project.title || row.title || '(无标题)'}  projectId=${project.projectId}  卡片=${cardCount}`)
    }

    // 3) 导入卡片。
    const workspaceToProject = Object.fromEntries(projects.map((item) => [item.workspaceId, item.projectId]))
    const result = importLegacyBoard(db, board, { actor: 'manual-import', workspaceToProject })
    console.log(`[3/4] 导入完成：${result.imported} 张卡，epoch=${result.epoch}`)
    }

    // 4) 回读对账：走真实读路径 legacy3 投影。
    const projected = projectBoard(db, { mode: 'legacy3' })
    const hubTasks = projected.board.hub?.tasks || {}
    const flat = projected.board.columns.flatMap((column) =>
      column.cards.map((card, index) => ({ column: column.id, index: index + 1, hub: hubTasks[card.id] || {}, ...card }))
    )
    console.log(`[4/4] 回读核对：epoch=${projected.epoch} cursor=${projected.cursor} 卡片=${flat.length}`)

    const byColumn = flat.reduce((acc, card) => {
      acc[card.column] = (acc[card.column] || 0) + 1
      return acc
    }, {})
    console.log(`      列分布：${Object.entries(byColumn).map(([k, v]) => `${k}=${v}`).join(' ')}`)

    const projectTitle = new Map(projects.map((item) => [item.projectId, item]))
    for (const card of flat) {
      const owner = projectTitle.get(card.hub.projectId)
      console.log(
        `      ${String(card.column).padEnd(5)} #${String(card.index).padEnd(2)} order=${String(card.boardOrder).padEnd(2)}` +
          ` ${card.title}` +
          `  [state=${card.hub.state} stage=${card.hub.stage}` +
          ` project=${owner ? owner.rootPath.split(/[\\/]/).pop() : card.hub.projectId}` +
          ` session=${card.sessionId ? card.sessionId.slice(0, 8) : '-'}]`
      )
    }

    // 顺序核对：按 project + column 打印 boardOrder 单调性。
    const rows = db
      .prepare('SELECT project_id, legacy_card_id, board_order, title FROM tasks ORDER BY project_id, board_order')
      .all()
    console.log(`      board_order 写入：${rows.length} 行，首位=${rows[0]?.board_order} 末位=${rows[rows.length - 1]?.board_order}`)

    console.log('')
    console.log('数据源开关未改动，仍为 legacy。')
    if (saved) console.log(`回滚用备份：${saved.dir}`)
  } finally {
    db.close()
  }
}

main()
