/**
 * Host half of dsh-my-taskboard.
 * Brain solar-system uses a matching hub sphere and nearby parent/child planet groups.
 * Hub, workspace spheres, labels and halo share proportional overview scaling.
 * Solar-system groups compact toward the hub using actual orbit collision bounds.
 * Workspace depth tracks share the hub center; each branch keeps its parent's angular sector.
 * Solar-system materials use frosted planet shells and an animated inner energy core.
 * Nested Agent workspaces inherit their outer scene color instead of starting a new palette.
 * 3D workspace links and running signals follow straight sphere-to-sphere paths.
 * Solar-system sphere appearance switches between saved frosted glass and transparent bubbles.
 * Dialogue synapses stay dim when idle and blink only during their own running session.
 * Workspace spheres omit decorative junction dots while retaining dialogue synapses.
 * Recreated child workspaces override older archive masks and bridge native catalog refresh lag.
 * New workspace rings pack angles by actual occupied width before expanding their radius.
 * Beam cores and tails travel at twice their former speed.
 * Brain conversation ownership covers old native IDs/paths and interrupted session summaries.
 * Executed history includes native runs beyond ACP and refreshes metadata on panel entry.
 * Confirmed workspace sessions keep graph cards while Host summaries of failed runs are unavailable.
 * Native workspace membership is authoritative for graph cards, including new blank conversations.
 * Missing workspace ancestors are normalized before conversation allocation, not only by the sphere skin.
 *
 * Hub is the default durable task store. board.json is retained for explicit
 * legacy recovery only; hub mode refuses writes to that old store.
 * Brain central and follow-up inputs share matching panel, textarea and button dimensions.
 * Brain re-entry restores the last coherent in-memory layout before refreshing services.
 * Session details prioritize prompts and choices over compact revision navigation.
 * Detail windows overlay the canvas without reserving a full empty column beneath them.
 * Deleted execution rows return only when that session has a newer execution.
 * Session migration shares workspace drop highlights and named destination feedback.
 * Execution history also includes native ACP runs without a Hub task card.
 * Brain details answer native and ACP permission prompts through their original pending requests.
 * Execution history places running tasks first and marks their status with a green dot.
 * The central brain sphere breathes and shows counter-rotating energy arcs while tasks run.
 * Brain skins include a selectable 3D glass planet material on the shared stable layout.
 * A separate radial 3D skin arranges root workspaces evenly and expands branches outward.
 * Radial dialogues sit at evenly spaced angles on visible concentric orbital tracks.
 * Dialogue hierarchy depth uniquely selects its orbital radius, even on crowded levels.
 * Radial conversation arcs occupy the tracks between consecutive workspace layers.
 * Compact radial spacing and a readable text floor keep curved dialogue cards legible.
 * Balanced full-circle dialogue slots and complete-track fitting prevent skewed branches from clipping the initial view.
 * Uniform workspace spheres and bright solid tracks stand out from smaller dialogue arcs and faint dashed tracks.
 * Each radial workspace now owns its own compact perimeter orbit and locally connected dialogue arcs.
 * The stellar skin presents a glowing hub star, planetary workspace orbits and local satellite orbits as dashed circles.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const NS = 'dsh-my-taskboard'
const ROUTE = '/dsh-my-taskboard/board'
const SOURCE_ROUTE = '/dsh-my-taskboard/source'
const HUB_API = '/dsh-super-hub/api/v1'
const MAX_BODY_BYTES = 512 * 1024
const MAX_CARDS = 500
const MAX_TEXT = 500
const MAX_HISTORY = 40
const MAX_HISTORY_TEXT = 2000
const PROBE_TTL_MS = 30_000
const PROBE_TIMEOUT_MS = 1000

export const inject = ['webServer']

const DEFAULT_COLUMNS = [
  { id: 'todo', title: '待办', cards: [] },
  { id: 'doing', title: '进行中', cards: [] },
  { id: 'done', title: '完成', cards: [] }
]

function defaultBoard() {
  return { version: 1, columns: DEFAULT_COLUMNS.map((c) => ({ ...c, cards: [] })) }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  })
  res.end(body)
}

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** Validate and normalize untrusted client input; throws on anything malformed. */
export function normalizeBoard(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('board must be an object')
  if (!Array.isArray(input.columns) || input.columns.length === 0 || input.columns.length > 12) {
    throw new Error('columns must be a non-empty array of at most 12 entries')
  }
  let total = 0
  const seen = new Set()
  const columns = input.columns.map((col) => {
    if (!col || typeof col.id !== 'string' || !col.id || col.id.length > 64) throw new Error('invalid column id')
    if (typeof col.title !== 'string' || col.title.length > MAX_TEXT) throw new Error('invalid column title')
    const cards = Array.isArray(col.cards) ? col.cards : []
    const normalized = cards.map((card) => {
      if (!card || typeof card.id !== 'string' || !card.id || card.id.length > 64) throw new Error('invalid card id')
      if (seen.has(card.id)) throw new Error('duplicate card id')
      seen.add(card.id)
      if (typeof card.title !== 'string' || card.title.length > MAX_TEXT) throw new Error('invalid card title')
      const note = typeof card.note === 'string' ? card.note.slice(0, MAX_TEXT) : ''
      const createdAt = typeof card.createdAt === 'number' && Number.isFinite(card.createdAt) ? card.createdAt : 0
      const workspaceId = typeof card.workspaceId === 'string' ? card.workspaceId.slice(0, 128) : ''
      const sessionId = typeof card.sessionId === 'string' ? card.sessionId.slice(0, 128) : ''
      const launchedAt = typeof card.launchedAt === 'number' && Number.isFinite(card.launchedAt) ? card.launchedAt : 0
      const launchError = typeof card.launchError === 'string' ? card.launchError.slice(0, MAX_TEXT) : ''
      const mode = typeof card.mode === 'string' ? card.mode.slice(0, 64) : ''
      const acpAgent = typeof card.acpAgent === 'string' ? card.acpAgent.slice(0, 128) : ''
      const modelProvider = typeof card.modelProvider === 'string' ? card.modelProvider.slice(0, 128) : ''
      const modelId = typeof card.modelId === 'string' ? card.modelId.slice(0, 128) : ''
      const modelEffort = typeof card.modelEffort === 'string' ? card.modelEffort.slice(0, 64) : ''
      const rawHistory = Array.isArray(card.history) ? card.history : []
      const history = rawHistory
        .filter((entry) => entry && typeof entry === 'object')
        .slice(-MAX_HISTORY)
        .map((entry) => ({
          id: typeof entry.id === 'string' ? entry.id.slice(0, 64) : '',
          kind: entry.kind === 'followup' ? 'followup' : 'task',
          text: typeof entry.text === 'string' ? entry.text.slice(0, MAX_HISTORY_TEXT) : '',
          at: typeof entry.at === 'number' && Number.isFinite(entry.at) ? entry.at : 0,
          error: typeof entry.error === 'string' ? entry.error.slice(0, MAX_TEXT) : ''
        }))
        .filter((entry) => entry.id && entry.text)
      return {
        id: card.id.slice(0, 64),
        title: card.title.slice(0, MAX_TEXT),
        note,
        workspaceId,
        sessionId,
        forkSourceSessionId: typeof card.forkSourceSessionId === 'string' ? card.forkSourceSessionId.slice(0, 128) : '',
        forkSourceStepId: typeof card.forkSourceStepId === 'string' ? card.forkSourceStepId.slice(0, 128) : '',
        forkSourceNode: typeof card.forkSourceNode === 'string' ? card.forkSourceNode.slice(0, 256) : '',
        forkSourceIndex: Number.isSafeInteger(card.forkSourceIndex) && card.forkSourceIndex >= 0 ? card.forkSourceIndex : 0,
        ...(Number.isSafeInteger(card.forkSourceAfterSeq) && card.forkSourceAfterSeq >= 0 ? { forkSourceAfterSeq: card.forkSourceAfterSeq } : {}),
        ...(Number.isSafeInteger(card.forkAtSeq) && card.forkAtSeq >= 0 ? { forkAtSeq: card.forkAtSeq } : {}),
        mode,
        acpAgent,
        modelProvider,
        modelId,
        modelEffort,
        launchedAt,
        launchError,
        createdAt,
        history
      }
    })
    total += normalized.length
    if (total > MAX_CARDS) throw new Error('too many cards')
    return { id: col.id.slice(0, 64), title: col.title.slice(0, MAX_TEXT), cards: normalized }
  })
  return { version: 1, columns }
}

export function apply(ctx) {
  const webServer = (typeof ctx.get === 'function' ? ctx.get('webServer') : undefined) || ctx.webServer
  const logger = (ctx && ctx.logger) || console
  if (!webServer || typeof webServer.register !== 'function') {
    logger.warn?.(`[${NS}] webServer 不可用，看板数据路由未挂载`)
    return
  }

  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const dir = path.join(dshHome, NS)
  const file = path.join(dir, 'board.json')

  // 默认统一到中枢；只有显式指定 legacy 才使用旧看板恢复模式。
  // 单浏览器可用 ?boardSource=legacy|hub 覆盖，用于不重启回滚。
  const configured = () => (process.env.DSH_TASKBOARD_SOURCE === 'legacy' ? 'legacy' : 'hub')
  function requestSource(req) {
    let override = null
    try {
      override = new URL(req.url || '/', 'http://localhost').searchParams.get('boardSource')
    } catch {
      override = null
    }
    if (override === 'legacy' || override === 'hub') return override
    return configured()
  }

  // 中枢探活：复用入站 Host 走同源请求（不猜端口）。只在 /source 里调用，
  // 默认 legacy 模式下不发起任何网络请求，旧看板路径零新增依赖。
  let probe = { at: 0, reachable: false }
  function hubReachable(req) {
    const now = Date.now()
    if (now - probe.at < PROBE_TTL_MS) return Promise.resolve(probe.reachable)
    /* 同进程优先走中枢直调通道，避免宿主 webServer 开启鉴权后裸 HTTP 探活误判 401。 */
    const localHub = globalThis[Symbol.for('dsh.superHubHttp')]
    if (localHub && typeof localHub.dispatch === 'function') {
      return localHub.dispatch({ path: `${HUB_API}/projects`, method: 'GET' })
        .then((result) => {
          const reachable = result && result.status === 200 && result.payload && result.payload.ok === true
          probe = { at: Date.now(), reachable: Boolean(reachable) }
          return probe.reachable
        })
        .catch(() => {
          probe = { at: Date.now(), reachable: false }
          return false
        })
    }
    const host = String(req.headers.host || '')
    if (!host) return Promise.resolve(false)
    return new Promise((resolve) => {
      let settled = false
      const finish = (reachable) => {
        if (settled) return
        settled = true
        probe = { at: Date.now(), reachable }
        resolve(reachable)
      }
      try {
        const request = http.get(
          new URL(`${HUB_API}/projects`, `http://${host}`),
          { timeout: PROBE_TIMEOUT_MS, headers: { accept: 'application/json' } },
          (response) => {
            let body = ''
            response.setEncoding('utf8')
            response.on('data', (chunk) => {
              if (body.length < 200) body += chunk
            })
            response.on('end', () => finish(response.statusCode === 200 && /"ok"\s*:\s*true/.test(body)))
            response.on('error', () => finish(false))
          }
        )
        request.on('timeout', () => {
          request.destroy()
          finish(false)
        })
        request.on('error', () => finish(false))
      } catch {
        finish(false)
      }
    })
  }

  function readBoard() {
    try {
      return normalizeBoard(JSON.parse(fs.readFileSync(file, 'utf8')))
    } catch {
      return defaultBoard()
    }
  }

  let writeChain = Promise.resolve()
  function writeBoard(board) {
    const task = writeChain.then(() => {
      fs.mkdirSync(dir, { recursive: true })
      const suffix = crypto.randomBytes(6).toString('hex')
      const tmp = path.join(dir, `.board-${process.pid}-${Date.now()}-${suffix}.tmp`)
      try {
        fs.writeFileSync(tmp, JSON.stringify(board, null, 2), 'utf8')
        let lastErr = null
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            fs.renameSync(tmp, file)
            lastErr = null
            break
          } catch (err) {
            lastErr = err
            if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES') && attempt < 4) {
              Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15 * (attempt + 1))
              continue
            }
            throw err
          }
        }
        if (lastErr) throw lastErr
      } catch (error) {
        try { fs.unlinkSync(tmp) } catch {}
        throw error
      }
    })
    writeChain = task.catch(() => {})
    return task
  }

  const disposers = []

  // 数据源探测：客户端先问这里再决定读 board.json 还是中枢接口。
  disposers.push(
    webServer.register({
      kind: 'exact',
      path: SOURCE_ROUTE,
      handler: async (req, res) => {
        try {
          const mode = requestSource(req)
          // legacy 模式不发探活请求：旧看板路径不受中枢状态影响。
          const reachable = mode === 'hub' ? await hubReachable(req) : null
          sendJson(res, 200, {
            ok: true,
            mode,
            configured: configured(),
            readOnly: mode === 'hub' && reachable === false,
            hubReachable: reachable,
            hubApi: HUB_API
          })
        } catch (error) {
          logger.warn?.(`[${NS}] 数据源探测失败: ${String((error && error.message) || error)}`)
          // 故障时保持原数据源，只读等待恢复，不能静默分叉到旧库。
          const mode = requestSource(req)
          sendJson(res, 200, { ok: true, mode, configured: configured(), readOnly: mode === 'hub', hubReachable: false, hubApi: HUB_API })
        }
      }
    })
  )

  const dispose = webServer.register({
    kind: 'exact',
    path: ROUTE,
    handler: async (req, res) => {
      const method = (req.method || 'GET').toUpperCase()
      try {
        if (method === 'GET') {
          sendJson(res, 200, { ok: true, board: readBoard() })
          return
        }
        if (method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        // hub 模式下 board.json 不再是权威：拒绝旧写入口，避免双写分叉。
        // 回滚方式：?boardSource=legacy，或把 DSH_TASKBOARD_SOURCE 设回 legacy。
        if (requestSource(req) === 'hub') {
          sendJson(res, 409, {
            ok: false,
            code: 'HUB_READ_ONLY',
            error: '看板数据源已切到中枢，legacy 写入口只读；如需回滚请加 ?boardSource=legacy'
          })
          return
        }
        const raw = await readBody(req)
        let payload
        try {
          payload = raw ? JSON.parse(raw) : {}
        } catch {
          sendJson(res, 400, { ok: false, error: 'invalid json' })
          return
        }
        const board = normalizeBoard(payload && payload.board)
        await writeBoard(board)
        sendJson(res, 200, { ok: true, board })
      } catch (error) {
        const message = String((error && error.message) || error)
        if (message === 'body too large' || message.startsWith('invalid') || message.startsWith('too many') || message.startsWith('duplicate') || message.startsWith('columns') || message.startsWith('board')) {
          sendJson(res, 400, { ok: false, error: message })
          return
        }
        logger.warn?.(`[${NS}] 看板读写失败: ${message}`)
        sendJson(res, 500, { ok: false, error: 'internal error' })
      }
    }
  })

  disposers.push(dispose)
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      for (const item of disposers) {
        if (typeof item === 'function') item()
      }
    })
  }
}
