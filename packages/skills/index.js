/**
 * dsh-skill-scoped 宿主入口。
 *
 * 只做一件事：向 ctx.skills 注册一个按工作目录作用域发现技能的 provider。
 * 不改动 dsh-skill-filesystem 的行为，两者并存。
 */

import { createScopedProvider } from './lib/provider.js'

export const name = 'skill-scoped'
export const inject = ['skills']

export function apply(ctx, config = {}) {
  ctx.skills.registerProvider((control) => {
    const provider = createScopedProvider(ctx, config)
    return {
      ...provider,
      // provider 被卸载时让 registry 重建目录缓存
      dispose() {
        control.invalidate()
      },
    }
  })
}
