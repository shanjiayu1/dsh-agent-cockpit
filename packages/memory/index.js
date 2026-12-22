/** Personal distribution: one host plugin owns core memory, hierarchy and handoff. */
import {apply as applyCore,resolveConfig as resolveCoreConfig,inject as coreInject} from './lib/index.js'
import {apply as applyHierarchy,DEFAULTS as hierarchyDefaults} from './lib/hierarchy/index.js'
export * from './lib/index.js'
export const name='dsh-personal-memory'
export const inject=coreInject

export function resolvePersonalConfig(raw={}) {
  if(!raw || typeof raw!=='object' || Array.isArray(raw))throw new Error('个人记忆配置必须为对象')
  const {hierarchy={},...core}=raw
  if(!hierarchy || typeof hierarchy!=='object' || Array.isArray(hierarchy))throw new Error('hierarchy 配置必须为对象')
  const allowed=new Set(Object.keys(hierarchyDefaults))
  for(const key of Object.keys(hierarchy))if(!allowed.has(key))throw new Error('未知层级记忆配置项：'+key)
  const config=resolveCoreConfig(core)
  return {core,config,hierarchy:{...hierarchy,memoryDir:config.memoryDir,injectMemory:config.injectMemory}}
}
export function apply(ctx,raw={}) {
  const resolved=resolvePersonalConfig(raw)
  applyCore(ctx,resolved.core)
  applyHierarchy(ctx,resolved.hierarchy)
}
