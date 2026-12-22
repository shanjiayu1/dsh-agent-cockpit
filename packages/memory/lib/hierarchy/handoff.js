/**
 * 跨会话交接（handoff）。
 *
 * 独立存储：<memoryRoot>/handoff/<projectId>/<sessionId>.md。
 * 刻意放在 dsh-memory-evolve 的 projects/ 之外——不碰它的 KEY.md / MEMORY.md，
 * 也不会被它的 drift guard 或 Git 同步当成记忆条目。
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { memoryRoot, projectDirFor } from './hierarchy.js'
import { memoryCwd } from '../workspace-binding.js'

/** 会话 ID 只允许安全字符，杜绝路径穿越。 */
const SAFE_ID = /^[A-Za-z0-9._-]+$/

export function handoffRoot(config = {}) {
  return config.handoffDir || join(memoryRoot(config), 'handoff')
}

/** 复用 memory-evolve 的项目目录名（同一个 12 位身份），不另建一套项目身份。 */
function projectFolder(cwd, config) {
  return basename(projectDirFor(cwd, config))
}

export function listHandoffs(cwd, config, limit = 10) {
  const dir = join(handoffRoot(config), projectFolder(cwd, config))
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .filter((n) => n.endsWith('.md'))
      .map((n) => {
        const st = statSync(join(dir, n))
        return { sessionId: n.slice(0, -3), updatedAt: st.mtime.toISOString(), bytes: st.size }
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, Math.max(1, limit))
  } catch {
    return []
  }
}

export function readHandoff(cwd, config, sessionId) {
  const dir = join(handoffRoot(config), projectFolder(cwd, config))
  let target = sessionId
  if (!target) {
    const latest = listHandoffs(cwd, config, 1)[0]
    if (!latest) return { ok: false, error: '本项目还没有任何交接文件' }
    target = latest.sessionId
  }
  if (!SAFE_ID.test(target)) return { ok: false, error: `非法会话 ID：${target}` }
  const file = join(dir, `${target}.md`)
  if (!existsSync(file)) return { ok: false, error: `交接文件不存在：${file}` }
  try {
    return { ok: true, sessionId: target, file, content: readFileSync(file, 'utf8') }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export function writeHandoff(cwd, config, sessionId, content) {
  if (typeof content !== 'string' || content.trim() === '') return { ok: false, error: '交接内容为空' }
  if (!SAFE_ID.test(sessionId)) return { ok: false, error: `非法会话 ID：${sessionId}` }
  const dir = join(handoffRoot(config), projectFolder(cwd, config))
  const file = join(dir, `${sessionId}.md`)
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ')
  try {
    mkdirSync(dir, { recursive: true })
    const prev = existsSync(file) ? readFileSync(file, 'utf8').trimEnd() : ''
    const head = prev === '' ? `# 交接 ${sessionId}\n` : prev
    const next = `${head}\n\n## ${stamp}\n\n${content.trim()}\n`
    // 原子落盘：同目录临时文件 + rename，避免读到半截
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
    writeFileSync(tmp, next, 'utf8')
    renameSync(tmp, file)
    return { ok: true, sessionId, file, bytes: Buffer.byteLength(next, 'utf8') }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * 交接工具。第一阶段只做 write / read / list，不做 UI、不做自动注入。
 * @param {object} config - 插件配置。
 */
export function handoffTool(config) {
  return {
    name: 'memory_handoff',
    description: '跨会话交接：把当前进展写入 handoff/<sessionId>.md（独立存储，不写入 MEMORY.md/KEY.md），或读取/列出本项目的历史交接。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['write', 'read', 'list'],
          description: 'write=追加一段交接；read=读取某会话交接（缺省最近一份）；list=列出本项目交接文件',
        },
        content: {
          type: 'string',
          description: 'write 时的内容：当前现状、已完成、下一步、已知的坑',
        },
        sessionId: {
          type: 'string',
          description: '目标会话 ID。write 缺省为当前会话；read 缺省为最近一份',
        },
        limit: {
          type: 'number',
          description: 'list 返回条数，默认 10',
        },
      },
      required: ['action'],
    },
    // DSH 内核要求工具必须声明 output = { schema, render }：
    // 只写 schema 或缺 render 会注册失败
    // "must declare output { schema, render, presentationMeta? }"。
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          error: { type: 'string', description: '失败原因（ok=false 时）' },
          sessionId: { type: 'string' },
          file: { type: 'string', description: '交接文件的绝对路径' },
          bytes: { type: 'number', description: '写入后的文件字节数' },
          content: { type: 'string', description: 'read 时的交接正文' },
          dir: { type: 'string', description: 'list 时的交接目录' },
          note: { type: 'string' },
          items: {
            type: 'array',
            description: 'list 结果：本项目的历史交接文件',
            items: {
              type: 'object',
              properties: {
                sessionId: { type: 'string' },
                updatedAt: { type: 'string' },
                bytes: { type: 'number' },
              },
            },
          },
        },
        required: ['ok'],
      },
      render: (_args, value) => {
        if (!value || typeof value !== 'object') return [{ type: 'text', text: String(value ?? '') }]
        if (value.ok === false) return [{ type: 'text', text: `❌ ${value.error ?? '未知错误'}` }]
        if (Array.isArray(value.items)) {
          const head = `交接目录：${value.dir ?? ''}`
          if (value.items.length === 0) return [{ type: 'text', text: `${head}\n本项目还没有任何交接文件` }]
          const lines = value.items.map((it, i) => `${i + 1}. ${it.sessionId} · ${it.updatedAt} · ${it.bytes}B`)
          return [{ type: 'text', text: `${head}\n共 ${value.items.length} 份：\n${lines.join('\n')}` }]
        }
        if (typeof value.content === 'string') {
          return [{ type: 'text', text: `会话 ${value.sessionId} 的交接（${value.file}）：\n\n${value.content}` }]
        }
        if (value.file) {
          const bits = [`✅ 已写入 ${value.file}`]
          if (typeof value.bytes === 'number') bits.push(`${value.bytes} 字节`)
          if (value.note) bits.push(value.note)
          return [{ type: 'text', text: bits.join(' · ') }]
        }
        return [{ type: 'text', text: JSON.stringify(value) }]
      },
    },
    async execute(args = {}, exec) {
      let cwd
      try { cwd = memoryCwd(exec?.agent) } catch(error) { return {ok:false,error:error.message} }
      const current = exec?.agent?.session?.header?.id || exec?.agent?.session?.id || exec?.agent?.id
      if (typeof cwd !== 'string' || cwd === '') return { ok: false, error: '拿不到当前会话的工作目录' }

      if (args.action === 'write') {
        const target = typeof args.sessionId === 'string' && args.sessionId ? args.sessionId : current
        if (typeof target !== 'string' || target === '') return { ok: false, error: '拿不到当前会话 ID' }
        const result = writeHandoff(cwd, config, target, args.content)
        return result.ok ? { ...result, note: '已写入独立交接文件，未改动 MEMORY.md/KEY.md' } : result
      }

      if (args.action === 'read') {
        return readHandoff(cwd, config, typeof args.sessionId === 'string' ? args.sessionId : undefined)
      }

      if (args.action === 'list') {
        const limit = Number.isFinite(args.limit) ? Math.floor(args.limit) : 10
        return { ok: true, dir: join(handoffRoot(config), projectFolder(cwd, config)), items: listHandoffs(cwd, config, limit) }
      }

      return { ok: false, error: `未知 action：${String(args.action)}` }
    },
  }
}
