/**
 * dsh-memory-hierarchy — 工作区祖先链记忆继承 + 跨会话交接。
 *
 * 与 dsh-memory-evolve 的关系：
 *   - 复用它的 projects/<12hex>，通过统一归属桥接解析项目读写位置；
 *   - 用独立名字 `memory:hierarchy` 注册注入段，不重复注入「本项目 KEY」和
 *     「全局 MEMORY/USER」——那两段仍由 memory-evolve 的 memory:snapshot 负责；
 *   - 交接写在 <memoryRoot>/handoff/ 下，不进 MEMORY.md。
 */

import { handoffTool } from './handoff.js'
import { renderAncestorBlock } from './hierarchy.js'

export const name = 'dsh-memory-hierarchy'
export const inject = ['systemPrompt', 'tools']

export const DEFAULTS = {
  enabled: true,
  // 跨会话交接工具（memory_handoff）：默认关闭，按需开启以节省常驻工具上下文
  handoffEnabled: false,
  // 排在 memory-evolve 的 snapshotOrder(500) 之后：本项目记忆在前，继承记忆在后
  order: 501,
  // 祖先深度上限
  maxDepth: 5,
  // 祖先层总预算 / 单层预算（字符）：宽松熔断上限，日常精简 KEY 零截断
  totalBudget: 10000,
  layerBudget: 5000,
  // 记忆根目录；null → <dshHome>/memories（与 memory-evolve 默认一致）
  memoryDir: null,
  // 交接目录；null → <memoryRoot>/handoff
  handoffDir: null,
  // 前缀表达不了的挂靠例外：{ '<子路径>': '<父路径>' }
  overrides: {},
}

export function apply(ctx, rawConfig = {}) {
  const config = { ...DEFAULTS, ...rawConfig }
  if (config.enabled === false) return

  // 祖先链注入：一段独立 context，空内容时 DSH 不会追加尾巴消息
  if (config.injectMemory !== false) ctx.effect(() => {
    try {
      return ctx.systemPrompt.context({
        name: 'memory:hierarchy',
        order: config.order,
        text: (context) => renderAncestorBlock(context.agent, config),
      })
    } catch (error) {
      // 与 memory-evolve 同款幂等保护：loader 双装配时同名注册会抛 already registered
      if (error instanceof Error && error.message.includes('already registered')) {
        console.warn('[memory-hierarchy] memory:hierarchy 已注册，跳过重复注册')
        return () => {}
      }
      throw error
    }
  }, 'dsh-memory-hierarchy: ancestor memory')

  // 交接工具（write / read / list）：默认关闭，handoffEnabled=true 时注册
  if (config.handoffEnabled === true) {
    ctx.effect(() => ctx.tools.register(handoffTool(config)), 'dsh-memory-hierarchy: handoff tool')
  }
}
