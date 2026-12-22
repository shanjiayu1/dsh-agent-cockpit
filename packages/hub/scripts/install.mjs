#!/usr/bin/env node
/**
 * 把 dsh-super-hub 注册进 DSH profile（本脚本只改 profile，不重启 DSH）。
 *
 * 用法：
 *   node scripts/install.mjs [--profile desktop] [--dsh-home <path>] [--plugin <path>]
 *
 * 做的事：
 *   1. 备份 profile 的 package.json / cordis.patch.yml；
 *   2. 建 node_modules/dsh-super-hub → 插件目录 的链接（Windows 用 junction）；
 *   3. dependencies 写入 "dsh-super-hub": "link:<插件路径>"；
 *   4. dsh.profile.bundles 追加 "dsh-super-hub"（已存在则跳过）。
 *
 * 明确不做：不执行 npm/pnpm install，不重启 DSH，不碰旧看板与 board.json。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PKG_NAME = 'dsh-super-hub'

function parseArgs(argv) {
  const args = { profile: 'desktop' }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') args.help = true
    else if (arg === '--profile') args.profile = argv[++i]
    else if (arg === '--dsh-home') args.dshHome = argv[++i]
    else if (arg === '--plugin') args.plugin = argv[++i]
    else if (arg.startsWith('--profile=')) args.profile = arg.slice(10)
    else if (arg.startsWith('--dsh-home=')) args.dshHome = arg.slice(11)
    else if (arg.startsWith('--plugin=')) args.plugin = arg.slice(9)
    else throw new Error(`未知参数：${arg}`)
  }
  return args
}

function usage() {
  console.log(`用法：
  node scripts/install.mjs [--profile desktop] [--dsh-home <path>] [--plugin <path>]

默认：profile=desktop，DSH_HOME=~/.dsh，plugin=本仓库根目录。
脚本只改 profile 文件并建链接，不执行安装命令、不重启 DSH。`)
}

function stamp() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  usage()
  process.exit(0)
}

const dshHome = args.dshHome || process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const profileDir = path.join(dshHome, 'profiles', args.profile)
const pluginRoot = path.resolve(args.plugin || PLUGIN_ROOT)
const pkgFile = path.join(profileDir, 'package.json')
const patchFile = path.join(profileDir, 'cordis.patch.yml')

if (!fs.existsSync(pkgFile)) {
  console.error(`[install] profile 不存在：${pkgFile}`)
  process.exit(1)
}
if (!fs.existsSync(path.join(pluginRoot, 'index.js'))) {
  console.error(`[install] 插件目录缺少 index.js：${pluginRoot}`)
  process.exit(1)
}

// 1. 备份
const backupDir = path.join(dshHome, 'backups', PKG_NAME, `profile-${stamp()}`)
fs.mkdirSync(backupDir, { recursive: true })
fs.copyFileSync(pkgFile, path.join(backupDir, 'package.json'))
if (fs.existsSync(patchFile)) fs.copyFileSync(patchFile, path.join(backupDir, 'cordis.patch.yml'))
console.log(`[install] backup=${backupDir}`)

// 2. 链接
const modulesDir = path.join(profileDir, 'node_modules')
const linkPath = path.join(modulesDir, PKG_NAME)
fs.mkdirSync(modulesDir, { recursive: true })
let linkCreated = false
if (fs.existsSync(linkPath)) {
  const stat = fs.lstatSync(linkPath)
  if (!stat.isSymbolicLink()) {
    console.error(`[install] ${linkPath} 已存在且不是链接，请手动处理后重试`)
    process.exit(1)
  }
  const resolved = fs.realpathSync(linkPath)
  if (path.resolve(resolved) !== path.resolve(pluginRoot)) {
    console.error(`[install] ${linkPath} 已指向 ${resolved}，与 ${pluginRoot} 不一致`)
    process.exit(1)
  }
} else {
  fs.symlinkSync(pluginRoot, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
  linkCreated = true
}
console.log(`[install] link=${linkPath} -> ${pluginRoot} created=${linkCreated}`)

// 3/4. 改写 profile package.json
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
pkg.dependencies = pkg.dependencies || {}
const linkSpec = `link:${pluginRoot.replace(/\\/g, '/')}`
const dependencyChanged = pkg.dependencies[PKG_NAME] !== linkSpec
pkg.dependencies[PKG_NAME] = linkSpec

pkg.dsh = pkg.dsh || {}
pkg.dsh.profile = pkg.dsh.profile || {}
const bundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : []
const bundleChanged = !bundles.includes(PKG_NAME)
if (bundleChanged) bundles.push(PKG_NAME)
pkg.dsh.profile.bundles = bundles

fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`)
console.log(`[install] dependency_changed=${dependencyChanged} bundle_changed=${bundleChanged}`)
console.log('[install] OK。请自行重启 DSH 加载插件；本脚本没有执行安装、也没有重启。')
