/**
 * 模型注入点的最小实验：不创建会话，直接经宿主 `ctx.llm` 发起一次结构化判定。
 *
 * 只用宿主已注入的服务与 Node 内置模块：
 *   - `ctx.llm.prepareCall(config, signal)` / `call.stream(options)`
 *   - `ctx.agentDefaultModel.currentSelection()`（读当前默认线路，不写配置）
 *
 * 宿主没有 response_format 之类的结构化输出开关（见 dsh-llm/types/call-config.js），
 * 所以这里用 system 提示约束 JSON，再自行抽取与校验，并把失败模式原样回报。
 */

const DEFAULT_TIMEOUT_MS = 45_000
const DEFAULT_MAX_TOKENS = 700
const DECISIONS = new Set(['accept', 'ignore', 'unsure'])

export const PROBE_SYSTEM = [
  '你是任务归属判定器。只输出一个 JSON 对象，不要 Markdown 代码块，不要任何解释文字。',
  'JSON 结构：',
  '{"decision":"accept"|"ignore"|"unsure","project_hint":string,"task_hint":string,"confidence":number,"reason":string}',
  '判定规则：',
  'accept = 这是一件需要动手完成的可执行工作（写代码、改文档、排查问题、整理数据等）；',
  'ignore = 纯闲聊、通知、情绪表达，没有可交付动作；',
  'unsure = 信息不足以判断归属或是否可执行。',
  'confidence 取 0 到 1 之间的小数；reason 不超过 80 个汉字。'
].join('\n')

export const DEFAULT_PROBE_TEXT = '把中枢的归属判定接上模型，先做一次真实调用验证链路，然后再建表。'

/** 从 cordis 上下文取服务：优先 ctx.get(name)，回落到属性访问。 */
function serviceOf(ctx, name) {
  if (!ctx) return undefined
  if (typeof ctx.get === 'function') {
    try {
      const value = ctx.get(name)
      if (value !== undefined && value !== null) return value
    } catch {
      /* 服务未注册或作用域不可见 */
    }
  }
  const value = ctx[name]
  return value === undefined || value === null ? undefined : value
}

/** 解析本次调用所用的 provider/model：显式入参 > 宿主默认线路 > 环境变量。 */
function resolveRoute(ctx, input) {
  const defaults = serviceOf(ctx, 'agentDefaultModel')
  let selection
  try {
    selection = typeof defaults?.currentSelection === 'function' ? defaults.currentSelection() : undefined
  } catch {
    selection = undefined
  }
  const provider = input.provider || selection?.provider || process.env.DSH_HUB_LLM_PROVIDER || ''
  const model = input.model || selection?.model || process.env.DSH_HUB_LLM_MODEL || ''
  return {
    provider,
    model,
    reasoningEffort: input.reasoningEffort || selection?.reasoningEffort,
    source: input.provider || input.model ? 'explicit' : selection ? 'agentDefaultModel' : 'env'
  }
}

/** 从模型输出里抽 JSON：容忍 ```json 围栏与前后自然语言。 */
export function extractJsonObject(raw) {
  const text = String(raw ?? '').trim()
  if (!text) throw new Error('EMPTY_OUTPUT')
  const unfenced = text.replace(/^```[a-zA-Z]*\s*/u, '').replace(/```\s*$/u, '').trim()
  const start = unfenced.indexOf('{')
  const end = unfenced.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('NO_JSON_OBJECT')
  const slice = unfenced.slice(start, end + 1)
  try {
    return JSON.parse(slice)
  } catch (error) {
    throw new Error(`JSON_PARSE_FAILED: ${String((error && error.message) || error)}`)
  }
}

/** 确定性校验：字段齐全、枚举合法、置信度在区间内。 */
export function validateAttribution(value) {
  const issues = []
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { valid: false, issues: ['NOT_AN_OBJECT'] }
  }
  if (!DECISIONS.has(value.decision)) issues.push('BAD_DECISION')
  for (const key of ['project_hint', 'task_hint', 'reason']) {
    if (typeof value[key] !== 'string') issues.push(`BAD_${key.toUpperCase()}`)
  }
  if (typeof value.confidence !== 'number' || !Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1) {
    issues.push('BAD_CONFIDENCE')
  }
  return { valid: issues.length === 0, issues }
}

/**
 * 真实发起一次结构化判定调用。任何失败都以结构化结果返回，不向 HTTP 层抛错。
 * @param {object} ctx 插件上下文（cordis），用于取 llm / agentDefaultModel。
 * @param {{text?:string, provider?:string, model?:string, timeoutMs?:number, maxTokens?:number, temperature?:number}} [input]
 */
export async function probeAttribution(ctx, input = {}) {
  const startedAt = Date.now()
  const text = typeof input.text === 'string' && input.text.trim() ? input.text.trim() : DEFAULT_PROBE_TEXT
  const timeoutMs = Number.isFinite(input.timeoutMs) && input.timeoutMs > 0 ? input.timeoutMs : DEFAULT_TIMEOUT_MS
  const maxTokens = Number.isFinite(input.maxTokens) && input.maxTokens > 0 ? input.maxTokens : DEFAULT_MAX_TOKENS

  const report = {
    ok: false,
    stage: 'resolve-service',
    route: null,
    timeoutMs,
    maxTokens,
    sessionId: null,
    elapsedMs: 0,
    firstTokenMs: null,
    chunks: 0,
    chars: 0,
    finish: null,
    text: '',
    parsed: null,
    parseError: null,
    validation: null
  }

  const llm = serviceOf(ctx, 'llm')
  if (!llm || typeof llm.prepareCall !== 'function' || typeof llm.stream !== 'function') {
    report.error = 'ctx.llm 不可用：宿主没有把 dsh-llm 服务注入到本插件上下文'
    report.elapsedMs = Date.now() - startedAt
    return report
  }

  const route = resolveRoute(ctx, input)
  report.route = route
  if (!route.provider || !route.model) {
    report.stage = 'resolve-route'
    report.error = '无法确定 provider/model：ctx.agentDefaultModel 无当前选择，且未显式传入'
    report.elapsedMs = Date.now() - startedAt
    return report
  }

  const controller = new AbortController()
  const timer = setTimeout(() => {
    try {
      controller.abort(new Error('LLM_PROBE_TIMEOUT'))
    } catch {
      controller.abort()
    }
  }, timeoutMs)
  if (typeof timer.unref === 'function') timer.unref()

  try {
    report.stage = 'prepare-call'
    const config = { provider: route.provider, model: route.model, maxTokens }
    if (Number.isFinite(input.temperature)) config.temperature = input.temperature

    const call = await llm.prepareCall(config, controller.signal)
    report.route = { ...route, provider: call.config.provider, model: call.config.model, resolved: { ...call.config } }

    report.stage = 'stream'
    const messages = [
      {
        id: globalThis.crypto?.randomUUID?.() || `probe-${Date.now()}`,
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: 'dsh-super-hub-probe' }
      }
    ]
    const options = {
      ...call.config,
      messages,
      system: PROBE_SYSTEM,
      purpose: 'hub-attribution-probe',
      signal: controller.signal
    }

    let output = ''
    for await (const chunk of call.stream(options)) {
      report.chunks += 1
      if (chunk && chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        if (report.firstTokenMs === null) report.firstTokenMs = Date.now() - startedAt
        output += chunk.text
      } else if (chunk && chunk.type === 'finish') {
        report.finish = chunk.reason || null
      }
    }

    report.text = output
    report.chars = output.length
    report.stage = 'parse'

    const failure = report.finish && report.finish.kind === 'error' ? report.finish.failure : null
    if (failure) {
      report.error = `模型调用失败：${failure.code || 'UNKNOWN'}${failure.message ? ` ${failure.message}` : ''}`
      report.elapsedMs = Date.now() - startedAt
      return report
    }

    try {
      report.parsed = extractJsonObject(output)
    } catch (error) {
      report.parseError = String((error && error.message) || error)
      report.elapsedMs = Date.now() - startedAt
      return report
    }

    report.validation = validateAttribution(report.parsed)
    report.ok = report.validation.valid
    report.stage = report.ok ? 'done' : 'validate'
    report.elapsedMs = Date.now() - startedAt
    return report
  } catch (error) {
    report.error = String((error && error.message) || error)
    report.elapsedMs = Date.now() - startedAt
    return report
  } finally {
    clearTimeout(timer)
  }
}

/** 只读体检：报告注入点是否可见，不调用模型、不产生 token。 */
export function inspectLlmInjection(ctx) {
  const llm = serviceOf(ctx, 'llm')
  const defaults = serviceOf(ctx, 'agentDefaultModel')
  let selection
  try {
    selection = typeof defaults?.currentSelection === 'function' ? defaults.currentSelection() : undefined
  } catch (error) {
    selection = { error: String((error && error.message) || error) }
  }
  let providers
  try {
    providers = typeof llm?.listProviders === 'function' ? llm.listProviders() : undefined
  } catch (error) {
    providers = { error: String((error && error.message) || error) }
  }
  return {
    llm: {
      visible: Boolean(llm),
      prepareCall: typeof llm?.prepareCall === 'function',
      stream: typeof llm?.stream === 'function',
      listProviders: typeof llm?.listProviders === 'function',
      listModels: typeof llm?.listModels === 'function',
      providers
    },
    agentDefaultModel: { visible: Boolean(defaults), currentSelection: selection ?? null },
    services: {
      sessionController: Boolean(serviceOf(ctx, 'sessionController')),
      agents: Boolean(serviceOf(ctx, 'agents')),
      agentPresets: Boolean(serviceOf(ctx, 'agentPresets'))
    }
  }
}
