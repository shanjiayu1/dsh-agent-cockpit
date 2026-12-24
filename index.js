/**
 * dsh-agent-cockpit 统一宿主入口。
 *
 * 组装顺序：
 * 1. cockpit config HTTP（/dsh-agent-cockpit/api/v1/config）
 * 2. hub（packages/hub）      —— 保留 <DSH_HOME>/dsh-super-hub/hub.sqlite、/dsh-super-hub/api/v1/、superHubIngest
 * 3. board（packages/board）  —— 保留 /dsh-my-taskboard/* 路由
 * 4. memory（packages/memory）—— 保留 <DSH_HOME>/memories、/memory-evolve 兼容路由与记忆工具
 * 5. skills（packages/skills）—— 保留 .scoped-skills/ 作用域技能发现
 * 6. obsidian（packages/obsidian）—— 内置 Obsidian 笔记面板与 /obsidian/api 图谱接口（可单独停用）
 */
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'

import { createCockpitHttpHandler, COCKPIT_API_PREFIX, collectHostTools, MESSAGE_HUB_PLUGIN } from './lib/cockpit-http.js'
import { readCockpitConfig, readObsidianPanelVault } from './lib/config.js'
import { apply as applyHub, inject as hubInject } from './packages/hub/index.js'
import { apply as applyBoard } from './packages/board/index.js'
import { apply as applyMemory, inject as memoryInject } from './packages/memory/index.js'
import { apply as applySkills, inject as skillsInject } from './packages/skills/index.js'
import { apply as applyObsidian, inject as obsidianInject } from './packages/obsidian/lib/index.js'

export const name = 'dsh-agent-cockpit'
export const inject = [...new Set([...(hubInject || []), ...(memoryInject || []), ...(skillsInject || []), ...(obsidianInject || [])])]

export function apply(ctx, rawConfig = {}) {
  const logger = (ctx && ctx.logger) || console
  const webServer = (typeof ctx.get === 'function' ? ctx.get('webServer') : undefined) || ctx.webServer
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const cfg = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
  const cockpitCfg = readCockpitConfig(dshHome)

  /* ── 内置记忆子模块独立托管：支持启动时跳过挂载、运行中即时卸载/重挂 ──
   * 让已在 DSH 里装了其他记忆插件的新用户可在「设置 → 中枢工作台」一键停用，
   * 释放 systemPrompt / memory 工具 / /memory-evolve/* 路由与命令。 */
  let memoryDisposer = null
  function mountScopedMemory() {
    if (typeof ctx.plugin === 'function') {
      const fork = ctx.plugin(
        {
          name: 'dsh-agent-cockpit:memory',
          inject: memoryInject || [],
          apply(subCtx, subCfg) {
            applyMemory(subCtx, subCfg)
          },
        },
        cfg.memory || {},
      )
      return () => {
        if (fork && typeof fork.dispose === 'function') fork.dispose()
      }
    }
    const disposers = []
    let disposed = false
    const scopedCtx = Object.create(ctx)
    scopedCtx.effect = function (fn, label) {
      if (disposed) return () => {}
      const d = typeof ctx.effect === 'function' ? ctx.effect(fn, label) : fn()
      if (typeof d === 'function') disposers.push(d)
      return () => {
        const idx = disposers.indexOf(d)
        if (idx >= 0) disposers.splice(idx, 1)
        if (typeof d === 'function') d()
      }
    }
    applyMemory(scopedCtx, cfg.memory || {})
    return () => {
      if (disposed) return
      disposed = true
      while (disposers.length > 0) {
        const d = disposers.pop()
        try { d() } catch { /* 忽略单项清理异常 */ }
      }
    }
  }

  function syncMemoryModule(desiredEnabled) {
    const enabled = desiredEnabled !== false
    if (!enabled) {
      if (memoryDisposer) {
        const d = memoryDisposer
        memoryDisposer = null
        try {
          d()
          logger.info?.('[dsh-agent-cockpit] 已停用内置记忆子模块')
        } catch (error) {
          logger.warn?.(`[dsh-agent-cockpit] 卸载内置记忆子模块失败：${String((error && error.message) || error)}`)
          throw error
        }
      }
      return true
    }
    if (memoryDisposer) return true
    try {
      memoryDisposer = mountScopedMemory()
      logger.info?.('[dsh-agent-cockpit] 已启用内置记忆子模块')
      return true
    } catch (error) {
      memoryDisposer = null
      logger.warn?.(`[dsh-agent-cockpit] 子模块 memory 挂载失败：${String((error && error.message) || error)}`)
      throw error
    }
  }

  /* ── 内置 Obsidian 笔记面板子模块独立托管：支持启动跳过、运行中卸载/重挂 ── */
  let obsidianDisposer = null
  function mountScopedObsidian() {
    if (typeof ctx.plugin === 'function') {
      const fork = ctx.plugin(
        {
          name: 'dsh-agent-cockpit:obsidian',
          inject: obsidianInject || [],
          apply(subCtx, subCfg) {
            applyObsidian(subCtx, subCfg)
          },
        },
        cfg.obsidian || {},
      )
      return () => {
        if (fork && typeof fork.dispose === 'function') fork.dispose()
      }
    }
    const disposers = []
    let disposed = false
    const scopedCtx = Object.create(ctx)
    scopedCtx.effect = function (fn, label) {
      if (disposed) return () => {}
      const d = typeof ctx.effect === 'function' ? ctx.effect(fn, label) : fn()
      if (typeof d === 'function') disposers.push(d)
      return () => {
        const idx = disposers.indexOf(d)
        if (idx >= 0) disposers.splice(idx, 1)
        if (typeof d === 'function') d()
      }
    }
    applyObsidian(scopedCtx, cfg.obsidian || {})
    return () => {
      if (disposed) return
      disposed = true
      while (disposers.length > 0) {
        const d = disposers.pop()
        try { d() } catch { /* 忽略单项清理异常 */ }
      }
    }
  }

  function syncObsidianModule(desiredEnabled) {
    const enabled = desiredEnabled !== false
    if (!enabled) {
      if (obsidianDisposer) {
        const d = obsidianDisposer
        obsidianDisposer = null
        try {
          d()
          logger.info?.('[dsh-agent-cockpit] 已停用内置 Obsidian 子模块')
        } catch (error) {
          logger.warn?.(`[dsh-agent-cockpit] 卸载内置 Obsidian 子模块失败：${String((error && error.message) || error)}`)
          throw error
        }
      }
      return true
    }
    if (obsidianDisposer) return true
    try {
      obsidianDisposer = mountScopedObsidian()
      logger.info?.('[dsh-agent-cockpit] 已启用内置 Obsidian 子模块')
      return true
    } catch (error) {
      obsidianDisposer = null
      logger.warn?.(`[dsh-agent-cockpit] 子模块 obsidian 挂载失败（若已单独安装 dsh-obsidian-panel，可设 obsidianEnabled=false 避免路由冲突）：${String((error && error.message) || error)}`)
      throw error
    }
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      if (memoryDisposer) {
        const d = memoryDisposer
        memoryDisposer = null
        try { d() } catch { /* ignore */ }
      }
      if (obsidianDisposer) {
        const d = obsidianDisposer
        obsidianDisposer = null
        try { d() } catch { /* ignore */ }
      }
    }, 'dsh-agent-cockpit: optional submodules lifecycle')
  }

  /* ── 可选插件一键安装（严格白名单，仅允许安装 MESSAGE_HUB_PLUGIN） ── */
  const optionalInstallState = {
    running: false,
    step: '',
    ok: null,
    error: '',
    needsRestart: false,
    startedAt: 0,
    finishedAt: 0,
  }

  function getHostPluginManager() {
    try {
      const mgr = (typeof ctx.get === 'function' ? ctx.get('pluginManager') : undefined) || ctx.pluginManager
      if (mgr && typeof mgr.installBundle === 'function') return mgr
    } catch {
      /* ignore */
    }
    return null
  }

  function formatPluginInstallStep(raw) {
    const step = String(raw || '').trim()
    const map = {
      checking: '正在检查插件包与兼容性…',
      downloading: '正在从 GitHub 下载 dsh-message-hub…',
      installing: '正在安装插件依赖…',
      activating: '正在激活插件…',
      reconciling: '正在同步 DSH 插件配置…',
    }
    return map[step] || (step ? `正在处理：${step}` : '桌面端插件管理器正在安装…')
  }

  function startOptionalPluginInstall(pluginMeta) {
    if (!pluginMeta || pluginMeta.spec !== MESSAGE_HUB_PLUGIN.spec) {
      return { ok: false, canOneClickInstall: false, error: '不支持安装未在白名单内的插件' }
    }
    const manager = getHostPluginManager()
    if (!manager) {
      return {
        ok: false,
        canOneClickInstall: false,
        error: '当前运行环境不支持页面内自动安装插件，请复制安装地址在 DSH「设置 → 插件」或命令行安装。',
        install: { ...optionalInstallState },
      }
    }
    if (optionalInstallState.running) {
      return { ok: true, started: false, canOneClickInstall: true, install: { ...optionalInstallState } }
    }
    const requestId = randomUUID()
    optionalInstallState.running = true
    optionalInstallState.ok = null
    optionalInstallState.error = ''
    optionalInstallState.needsRestart = false
    optionalInstallState.step = '正在连接 DSH 插件管理器…'
    optionalInstallState.startedAt = Date.now()
    optionalInstallState.finishedAt = 0

    let unsubscribe = null
    try {
      if (typeof ctx.on === 'function') {
        const dispose = ctx.on('plugin-manager/update-state', (progress) => {
          if (progress && progress.requestId === requestId && typeof progress.step === 'string') {
            optionalInstallState.step = formatPluginInstallStep(progress.step)
          }
        })
        if (typeof dispose === 'function') unsubscribe = dispose
      }
    } catch {
      /* ignore */
    }

    Promise.resolve()
      .then(() => manager.installBundle(MESSAGE_HUB_PLUGIN.spec, { requestId }))
      .then((res) => {
        if (res && res.application === 'failed') {
          const code = res.error && (res.error.code || res.error.kind)
          if (code === 'already-installed') {
            optionalInstallState.ok = true
            optionalInstallState.step = '插件已安装，请刷新页面或重启 DSH 使路由生效'
            optionalInstallState.needsRestart = true
            return
          }
          const msg = (res.error && (res.error.diagnostic || res.error.message)) || '安装失败'
          optionalInstallState.ok = false
          optionalInstallState.error = String(msg)
          optionalInstallState.step = '安装失败'
          return
        }
        optionalInstallState.ok = true
        optionalInstallState.needsRestart = true
        optionalInstallState.step = '安装完成！若未立即生效，请刷新页面或重启 DSH'
        logger.info?.(`[dsh-agent-cockpit] 已通过 pluginManager 安装可选插件 ${MESSAGE_HUB_PLUGIN.spec}`)
      })
      .catch((error) => {
        const msg = String((error && (error.diagnostic || error.message)) || error || '安装失败')
        if (/already[-_ ]installed/i.test(msg)) {
          optionalInstallState.ok = true
          optionalInstallState.step = '插件已安装，请刷新页面或重启 DSH 使路由生效'
          optionalInstallState.needsRestart = true
          return
        }
        optionalInstallState.ok = false
        optionalInstallState.error = msg
        optionalInstallState.step = '安装失败'
        logger.warn?.(`[dsh-agent-cockpit] 安装可选插件 ${MESSAGE_HUB_PLUGIN.spec} 失败：${msg}`)
      })
      .finally(() => {
        optionalInstallState.running = false
        optionalInstallState.finishedAt = Date.now()
        if (typeof unsubscribe === 'function') {
          try { unsubscribe() } catch { /* ignore */ }
        }
      })

    return { ok: true, started: true, canOneClickInstall: true, install: { ...optionalInstallState } }
  }

  // 1. cockpit 私有配置与工具目录接口（config.json + /tools 宿主实时工具清单）
  if (webServer && typeof webServer.register === 'function') {
    const handler = createCockpitHttpHandler({
      dshHome,
      speech: {
        getService: () => {
          try {
            return (typeof ctx.get === 'function' ? ctx.get('speechToText') : undefined) || ctx.speechToText || null
          } catch {
            return null
          }
        },
      },
      optionalPlugins: {
        getStatus: () => ({
          canOneClickInstall: Boolean(getHostPluginManager()),
          install: { ...optionalInstallState },
        }),
        install: (pluginMeta) => startOptionalPluginInstall(pluginMeta),
      },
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
      onConfigChange: (saved, patch) => {
        let ok = true
        if (patch && Object.prototype.hasOwnProperty.call(patch, 'memoryEnabled')) {
          ok = syncMemoryModule(saved.memoryEnabled !== false) && ok
        }
        if (patch && Object.prototype.hasOwnProperty.call(patch, 'obsidianEnabled')) {
          ok = syncObsidianModule(saved.obsidianEnabled !== false) && ok
        }
        return ok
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

  // 2. 五子模块按原契约挂载（单模块失败只记录警告，不拖垮其它模块；memory/obsidian 支持独立启停）
  const hubCfg = Object.assign({}, cfg.hub || cfg)
  if (!hubCfg.memoryLinkVault) {
    hubCfg.memoryLinkVault = cockpitCfg.memoryLinkVault || readObsidianPanelVault(dshHome) || null
  }
  const modules = [
    ['hub', () => applyHub(ctx, hubCfg)],
    ['board', () => applyBoard(ctx, cfg.board || {})],
    ['skills', () => applySkills(ctx, cfg.skills || {})],
  ]

  for (const [label, fn] of modules) {
    try {
      fn()
    } catch (error) {
      logger.warn?.(`[dsh-agent-cockpit] 子模块 ${label} 挂载失败：${String((error && error.message) || error)}`)
    }
  }

  if (cockpitCfg.memoryEnabled !== false) {
    try {
      syncMemoryModule(true)
    } catch {
      /* 错误已在 syncMemoryModule 中记录警告，不拖垮其它子模块 */
    }
  } else {
    logger.info?.('[dsh-agent-cockpit] 已按配置跳过内置记忆子模块（memoryEnabled=false）')
  }

  if (cockpitCfg.obsidianEnabled !== false) {
    try {
      syncObsidianModule(true)
    } catch {
      /* 错误已在 syncObsidianModule 中记录警告（如外部独立版已挂载 /obsidian/api），不拖垮其它子模块 */
    }
  } else {
    logger.info?.('[dsh-agent-cockpit] 已按配置跳过内置 Obsidian 子模块（obsidianEnabled=false）')
  }
}
