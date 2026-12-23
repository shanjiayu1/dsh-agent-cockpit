/**
 * dsh-agent-cockpit 统一宿主入口。
 *
 * 组装顺序：
 * 1. cockpit config HTTP（/dsh-agent-cockpit/api/v1/config）
 * 2. hub（packages/hub）      —— 保留 <DSH_HOME>/dsh-super-hub/hub.sqlite、/dsh-super-hub/api/v1/、superHubIngest
 * 3. board（packages/board）  —— 保留 /dsh-my-taskboard/* 路由
 * 4. memory（packages/memory）—— 保留 <DSH_HOME>/memories、/memory-evolve 兼容路由与记忆工具
 * 5. skills（packages/skills）—— 保留 .scoped-skills/ 作用域技能发现
 */
import os from 'node:os'
import path from 'node:path'

import { createCockpitHttpHandler, COCKPIT_API_PREFIX, collectHostTools } from './lib/cockpit-http.js'
import { readCockpitConfig } from './lib/config.js'
import { apply as applyHub, inject as hubInject } from './packages/hub/index.js'
import { apply as applyBoard } from './packages/board/index.js'
import { apply as applyMemory, inject as memoryInject } from './packages/memory/index.js'
import { apply as applySkills, inject as skillsInject } from './packages/skills/index.js'

export const name = 'dsh-agent-cockpit'
export const inject = [...new Set([...(hubInject || []), ...(memoryInject || []), ...(skillsInject || [])])]

export function apply(ctx, rawConfig = {}) {
  const logger = (ctx && ctx.logger) || console
  const webServer = (typeof ctx.get === 'function' ? ctx.get('webServer') : undefined) || ctx.webServer
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')

  // 1. cockpit 私有配置与工具目录接口（config.json + /tools 宿主实时工具清单）
  if (webServer && typeof webServer.register === 'function') {
    const handler = createCockpitHttpHandler({
      dshHome,
      /* 首次安装的示例工作区：用宿主工作区注册表登记一下，脑图/侧栏才看得到它。 */
      registerSampleWorkspace: async (workspacePath, title) => {
        const registry = (typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : undefined) || ctx.workspaceRegistry
        if (!registry || typeof registry.create !== 'function') return null
        const created = await registry.create(workspacePath, title)
        if (!created) return null
        return { workspaceId: created.id || created.workspaceId || '', id: created.id || created.workspaceId || '' }
      },
      getTools: () => {
        const toolsSvc = (typeof ctx.get === 'function' ? ctx.get('tools') : undefined) || ctx.tools
        const agentsSvc = (typeof ctx.get === 'function' ? ctx.get('agents') : undefined) || ctx.agents
        return collectHostTools({ toolsSvc, agentsSvc, dshHome })
      },
    })
    const route = {
      kind: 'prefix',
      path: COCKPIT_API_PREFIX,
      handler: async (req, res) => {
        const handled = await handler(req, res)
        if (!handled && !res.headersSent) {
          res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: false, error: 'not found' }))
        }
      },
    }
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => webServer.register(route), 'dsh-agent-cockpit: config http')
    } else {
      webServer.register(route)
    }
  } else {
    logger.warn?.('[dsh-agent-cockpit] webServer 不可用，配置接口未挂载')
  }

  // 2. 四子模块按原契约挂载（单模块失败只记录警告，不拖垮其它模块）
  const cfg = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
  const cockpitCfg = readCockpitConfig(dshHome)
  const hubCfg = Object.assign({}, cfg.hub || cfg)
  if (!hubCfg.memoryLinkVault && cockpitCfg.memoryLinkVault) {
    hubCfg.memoryLinkVault = cockpitCfg.memoryLinkVault
  }
  const modules = [
    ['hub', () => applyHub(ctx, hubCfg)],
    ['board', () => applyBoard(ctx, cfg.board || {})],
    ['memory', () => applyMemory(ctx, cfg.memory || {})],
    ['skills', () => applySkills(ctx, cfg.skills || {})],
  ]

  for (const [label, fn] of modules) {
    try {
      fn()
    } catch (error) {
      logger.warn?.(`[dsh-agent-cockpit] 子模块 ${label} 挂载失败：${String((error && error.message) || error)}`)
    }
  }
}
