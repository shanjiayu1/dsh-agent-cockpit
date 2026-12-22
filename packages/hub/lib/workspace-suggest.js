/**
 * 给待确认追加「新建工作区」候选。
 * 位置：沿最佳候选项目往上取一级目录；没有候选时用 work 根。
 * 名称：从需求里提取一个短标题（去掉动词和标点）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MAX_TITLE = 16

function cleanTitle(text) {
  let value = String(text || '')
    .replace(/^(请|帮我|麻烦|需要|我要|我想|读取|分析|生成|制作|整理|做|写)\s*/g, '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (value.length > MAX_TITLE) value = value.slice(0, MAX_TITLE).trim()
  return value || '新项目'
}

function getCockpitRootDir() {
  try {
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const cfgPath = path.join(dshHome, 'agent-cockpit', 'config.json')
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
      if (parsed && typeof parsed.rootDir === 'string' && parsed.rootDir.trim()) {
        return path.resolve(parsed.rootDir.trim())
      }
    }
  } catch { /* ignore */ }
  return ''
}

function isUnderAllowed(target) {
  const roots = [
    getCockpitRootDir(),
    path.join(os.homedir(), 'Documents', 'deepseek-harness')
  ].filter(Boolean)
  const normalize = (value) => path.resolve(value).split(String.fromCharCode(92)).join('/').toLowerCase()
  const key = normalize(target)
  return roots.some((root) => {
    const prefix = normalize(root)
    return key === prefix || key.indexOf(prefix + '/') === 0
  })
}

export function suggestNewWorkspace(db, text, candidates = []) {
  /* 信息性消息不提议建工作区：问位置、路径、说明文件夹这类内容没有交付物。 */
  if (/文件夹|位置|路径|在哪|地址|怎么|为什么|是不是|吗\s*$/.test(String(text || ''))) return null
  let base = null
  let parentWorkspaceId = ''
  for (const item of candidates) {
    if (!item || (item.kind && item.kind !== 'project' && item.kind !== 'task')) continue
    const root = String(item.rootPath || '')
    if (!root) continue
    base = path.dirname(root)
    parentWorkspaceId = String(item.workspaceId || '')
    break
  }
  if (!base) base = getCockpitRootDir() || path.join(os.homedir(), 'Documents', 'deepseek-harness')

  let title = cleanTitle(text)
  if (title.length > 18) return null
  let target = path.join(base, title)
  for (let n = 2; n <= 5; n += 1) {
    try {
      if (!requireExists(target)) break
    } catch { break }
    target = path.join(base, title + ' ' + n)
  }
  if (!isUnderAllowed(target)) return null
  return {
    kind: 'new-workspace',
    title,
    path: target,
    parentWorkspaceId,
    score: 0.1,
    reason: '没有合适的工作区时，可以新建一个'
  }
}

function requireExists(target) {
  // 只判断目录是否已存在；建议阶段不创建任何东西。
  return fs.existsSync(target)
}
