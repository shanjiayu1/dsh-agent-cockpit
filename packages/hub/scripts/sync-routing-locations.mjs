#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { openHubDb } from '../lib/db.js'
import { reconcileSessionClaims } from '../lib/session-claims.js'

if (process.argv.slice(2).some(arg => arg !== '--apply')) throw new Error('仅支持 --apply')
const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const file = path.join(home, 'dsh-super-hub', 'hub.sqlite')
if (!process.argv.includes('--apply')) throw new Error('需显式 --apply；此脚本先备份，再同步已由用户拖动确认的任务位置')
const dir = path.join(home, 'backups', 'dsh-routing-locations', new Date().toISOString().replace(/[:.]/g, '-'))
fs.mkdirSync(dir, { recursive: true })
const source = new DatabaseSync(file, { readOnly: true })
try { await backup(source, path.join(dir, 'hub.sqlite')) } finally { source.close() }
const db = openHubDb(file)
try {
  const result = reconcileSessionClaims(db)
  console.log(JSON.stringify({ backup: dir, moved: result.moved.length, pending: result.pending.length }))
} finally { db.close() }
