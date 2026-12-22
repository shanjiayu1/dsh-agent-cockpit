#!/usr/bin/env node
/**
 * dsh-agent-cockpit 安全切换脚本（支持 --dry-run / --restore）。
 *
 * 原则：
 * - 绝不删除 ~/.dsh/dsh-super-hub、~/.dsh/memories 等任何运行时数据目录；
 * - 绝不删除原有 4 个核心插件源码目录；
 * - 切换前自动备份目标 profile 的 package.json 与 pnpm-lock.yaml；
 * - 所有 JSON 写入使用 UTF-8 无 BOM；
 * - 新旧插件绝不同时启用（避免重复注册路由、工具与记忆注入）。
 *
 * 用法：
 *   node scripts/install-cockpit.mjs --dry-run
 *   node scripts/install-cockpit.mjs --profile desktop --root-dir "C:\Users\name\work\cockpit"
 *   node scripts/install-cockpit.mjs --restore "<backupDir>"
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeCockpitConfig } from '../lib/config.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const COCKPIT_DIR = path.resolve(__dirname, '..')
const LEGACY_IDS = ['dsh-super-hub', 'dsh-my-taskboard', 'dsh-personal-memory', 'dsh-skill-scoped']
const COCKPIT_ID = 'dsh-agent-cockpit'

function parseArgs(argv) {
  const opts = { dryRun: false, profile: 'desktop', rootDir: null, restore: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dry-run') opts.dryRun = true
    else if (a === '--profile' && argv[i + 1]) opts.profile = argv[++i]
    else if (a === '--root-dir' && argv[i + 1]) opts.rootDir = argv[++i]
    else if (a === '--restore' && argv[i + 1]) opts.restore = argv[++i]
    else throw new Error(`未知或缺少参数：${a}`)
  }
  return opts
}

function readJsonNoBom(file) {
  const text = fs.readFileSync(file, 'utf8')
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  return JSON.parse(cleaned)
}

function writeJsonNoBom(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8' })
}

function toLinkSpec(dir) {
  return 'link:' + path.resolve(dir).split(path.sep).join('/')
}

function removeLinkOrDir(targetPath) {
  if (!fs.existsSync(targetPath)) return
  const st = fs.lstatSync(targetPath)
  if (st.isSymbolicLink()) {
    fs.unlinkSync(targetPath)
  } else if (st.isDirectory()) {
    // Windows junction 会被 rmdirSync 安全卸载（不会删掉目标源码目录）
    fs.rmdirSync(targetPath)
  } else {
    throw new Error(`预期是 junction/symlink，实际不是：${targetPath}`)
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const profileDir = path.join(dshHome, 'profiles', opts.profile)

  if (opts.restore) {
    const backupDir = path.resolve(opts.restore)
    const metaFile = path.join(backupDir, 'backup-meta.json')
    if (!fs.existsSync(metaFile)) throw new Error(`备份目录无效（缺少 backup-meta.json）：${backupDir}`)
    const meta = readJsonNoBom(metaFile)
    const targetProfileDir = meta.profileDir
    const backupPkg = path.join(backupDir, 'package.json')
    if (!fs.existsSync(backupPkg)) throw new Error('备份缺少 package.json')
    console.log(`[restore] 恢复 profile=${meta.profile} <- ${backupDir}`)
    if (opts.dryRun) {
      console.log('[dry-run] 未实际写入任何文件')
      return
    }
    fs.copyFileSync(backupPkg, path.join(targetProfileDir, 'package.json'))
    const backupLock = path.join(backupDir, 'pnpm-lock.yaml')
    if (fs.existsSync(backupLock)) {
      fs.copyFileSync(backupLock, path.join(targetProfileDir, 'pnpm-lock.yaml'))
    }
    const nmDir = path.join(targetProfileDir, 'node_modules')
    removeLinkOrDir(path.join(nmDir, COCKPIT_ID))
    for (const entry of meta.legacyLinks || []) {
      const dst = path.join(nmDir, entry.name)
      if (!fs.existsSync(dst) && fs.existsSync(entry.target)) {
        fs.symlinkSync(entry.target, dst, 'junction')
      }
    }
    console.log('[restore] 完成。请完整重启 DSH 生效。')
    return
  }

  const pkgPath = path.join(profileDir, 'package.json')
  if (!fs.existsSync(pkgPath)) throw new Error(`找不到 profile package.json：${pkgPath}`)

  const pkg = readJsonNoBom(pkgPath)
  const deps = { ...(pkg.dependencies || {}) }
  const removedDeps = []
  const legacyLinks = []
  const nmDir = path.join(profileDir, 'node_modules')

  for (const id of LEGACY_IDS) {
    if (Object.prototype.hasOwnProperty.call(deps, id)) {
      removedDeps.push(id)
      const nmPath = path.join(nmDir, id)
      if (fs.existsSync(nmPath)) {
        try {
          const target = fs.realpathSync(nmPath)
          legacyLinks.push({ name: id, target })
        } catch { /* ignore */ }
      }
      delete deps[id]
    }
  }
  deps[COCKPIT_ID] = toLinkSpec(COCKPIT_DIR)

  const prevBundles = (pkg.dsh && pkg.dsh.profile && Array.isArray(pkg.dsh.profile.bundles))
    ? pkg.dsh.profile.bundles
    : []
  const nextBundles = prevBundles.filter((id) => !LEGACY_IDS.includes(id))
  if (!nextBundles.includes(COCKPIT_ID)) nextBundles.push(COCKPIT_ID)

  console.log(`[install] profile: ${opts.profile} (${profileDir})`)
  console.log(`[install] 移除旧依赖: ${removedDeps.join(', ') || '(无)'}`)
  console.log(`[install] 新增依赖: ${COCKPIT_ID} -> ${deps[COCKPIT_ID]}`)
  console.log(`[install] bundles: 保留 ${nextBundles.length} 项（已替换旧 4 项为 ${COCKPIT_ID}）`)
  if (opts.rootDir) console.log(`[install] config.json rootDir -> ${path.resolve(opts.rootDir)}`)

  if (opts.dryRun) {
    console.log('[dry-run] 预览结束，未修改任何文件或链接。')
    return
  }

  // 1. 备份
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupDir = path.join(dshHome, 'plugin-backups', `before-cockpit-${opts.profile}-${stamp}`)
  fs.mkdirSync(backupDir, { recursive: true })
  fs.copyFileSync(pkgPath, path.join(backupDir, 'package.json'))
  const lockPath = path.join(profileDir, 'pnpm-lock.yaml')
  if (fs.existsSync(lockPath)) fs.copyFileSync(lockPath, path.join(backupDir, 'pnpm-lock.yaml'))
  writeJsonNoBom(path.join(backupDir, 'backup-meta.json'), {
    createdAt: new Date().toISOString(),
    profile: opts.profile,
    profileDir,
    removedDeps,
    legacyLinks,
  })

  // 2. 初始化 config.json（若指定了 --root-dir 或尚未存在）
  if (opts.rootDir) {
    writeCockpitConfig({ rootDir: opts.rootDir }, dshHome)
  }

  // 3. 更新 package.json（UTF-8 无 BOM）
  pkg.dependencies = deps
  pkg.dsh = pkg.dsh || {}
  pkg.dsh.profile = pkg.dsh.profile || {}
  pkg.dsh.profile.bundles = nextBundles
  writeJsonNoBom(pkgPath, pkg)

  // 4. 更新 node_modules junction（仅卸载链接，绝不删源码）
  fs.mkdirSync(nmDir, { recursive: true })
  for (const id of removedDeps) {
    removeLinkOrDir(path.join(nmDir, id))
  }
  const cockpitLink = path.join(nmDir, COCKPIT_ID)
  if (fs.existsSync(cockpitLink)) removeLinkOrDir(cockpitLink)
  fs.symlinkSync(COCKPIT_DIR, cockpitLink, 'junction')

  console.log(`[install] 切换完成！备份位置：${backupDir}`)
  console.log(`[install] 回退命令：node scripts/install-cockpit.mjs --restore "${backupDir}"`)
  console.log('[install] 请完整重启 DSH 生效。')
}

main()
