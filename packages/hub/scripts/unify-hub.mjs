#!/usr/bin/env node
// Default is read-only planning. --apply backs up both stores, then imports
// only missing legacy IDs, without overwriting tasks already managed by hub.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { openHubDb } from '../lib/db.js'
import { importLegacyBoard } from '../lib/board.js'

const args = process.argv.slice(2)
if (args.some(arg => arg !== '--apply')) throw new Error('只支持 --apply；不传参数为只读预检')
const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const boardFile = path.join(home, 'dsh-my-taskboard', 'board.json')
const dbFile = path.join(home, 'dsh-super-hub', 'hub.sqlite')
const board = JSON.parse(fs.readFileSync(boardFile, 'utf8'))
const source = new DatabaseSync(dbFile, { readOnly: true })
try {
  const existing = new Set(source.prepare('SELECT legacy_card_id FROM tasks').all().map(row => row.legacy_card_id))
  const cards = board.columns.flatMap(column => column.cards || [])
  const missing = cards.filter(card => !existing.has(card.id))
  const unknown = missing.filter(card => !source.prepare("SELECT 1 FROM projects WHERE workspace_id = ? AND state <> 'retired'").get(card.workspaceId))
  if (unknown.length) throw new Error(`有 ${unknown.length} 张卡的工作区尚未登记，停止迁移`)
  console.log(JSON.stringify({ legacyCards: cards.length, alreadyImported: cards.length - missing.length, missing: missing.length, apply: args.includes('--apply') }))
  if (args.includes('--apply')) {
    const dir = path.join(home, 'backups', 'dsh-hub-unify', new Date().toISOString().replace(/[:.]/g, '-'))
    fs.mkdirSync(dir, { recursive: true })
    fs.copyFileSync(boardFile, path.join(dir, 'board.json'))
    // SQLite online backup captures WAL consistently while the host is running.
    await backup(source, path.join(dir, 'hub.sqlite'))
    const db = openHubDb(dbFile)
    try {
      const result = importLegacyBoard(db, board, { incremental: true, actor: 'unify-hub' })
      const missingAfter = cards.filter(card => !db.prepare('SELECT 1 FROM tasks WHERE legacy_card_id = ?').get(card.id))
      if (missingAfter.length) throw new Error(`迁移后仍缺少 ${missingAfter.length} 张卡；备份：${dir}`)
      console.log(JSON.stringify({ ...result, preservedLegacyCards: cards.length, hubTasks: db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, backup: dir }))
    } finally { db.close() }
  }
} finally { source.close() }
