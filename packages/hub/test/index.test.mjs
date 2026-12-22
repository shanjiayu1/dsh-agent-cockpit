import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { apply } from '../index.js'
import { API_PREFIX } from '../lib/http.js'

function fakeCtx() {
  const logs = []
  const registered = []
  const effects = []
  const ctx = {
    logger: {
      info(message) {
        logs.push(String(message))
      },
      warn(message) {
        logs.push(String(message))
      }
    },
    get(name) {
      if (name !== 'webServer') return undefined
      return {
        register(options) {
          registered.push(options)
          return () => {
            registered.push({ disposed: true })
          }
        }
      }
    },
    effect(fn) {
      effects.push(fn)
    }
  }
  return { ctx, logs, registered, effects }
}

test('apply 启动自检：挂载前缀、schema=2、source=hub，并声明旧看板不受影响', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-hub-apply-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { ctx, logs, registered, effects } = fakeCtx()
    apply(ctx)
    assert.equal(registered.length, 1)
    assert.equal(registered[0].kind, 'prefix')
    assert.equal(registered[0].path, API_PREFIX)
    assert.equal(typeof registered[0].handler, 'function')
    assert.ok(logs.some((line) => line.includes(`mounted prefix=${API_PREFIX}`)))
    assert.ok(logs.some((line) => line.includes('schema=2')))
    assert.ok(logs.some((line) => line.includes('source=hub')))
    assert.ok(logs.some((line) => line.includes('/dsh-my-taskboard/board untouched')))
    assert.equal(effects.length, 1)
    effects[0]()()
    assert.ok(registered.some((item) => item.disposed === true))
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('apply 失败兜底：任务库打不开时只告警，不阻断 DSH 启动', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-hub-apply-bad-'))
  const dbDir = path.join(home, 'dsh-super-hub', 'hub.sqlite')
  fs.mkdirSync(dbDir, { recursive: true })
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { ctx, logs, registered } = fakeCtx()
    assert.doesNotThrow(() => apply(ctx))
    assert.equal(registered.length, 0)
    assert.ok(logs.some((line) => line.includes('任务库初始化失败')))
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('注册 hub_create_task：参数契约完整；没有工作区上下文时返回可读错误', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-hub-tool-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const tools = []
    const pending = []
    const ctx = {
      logger: { info() {}, warn() {} },
      get(name) {
        if (name === 'webServer') return { register() { return () => {} } }
        return undefined
      },
      effect(fn) {
        pending.push(fn)
      },
      tools: {
        register(spec) {
          tools.push(spec)
          return () => {}
        }
      }
    }
    apply(ctx)
    for (const fn of pending) fn()

    const tool = tools.find((item) => item.name === 'hub_create_task')
    assert.ok(tool, '没有注册 hub_create_task')
    assert.deepEqual(tool.parameters.required, ['title'])
    assert.match(tool.description, /任务卡/)

    // 没有 workspaceRegistry：workspaceManager 为 null，解析不到工作区，只能如实报错
    const result = await tool.execute({ title: '试试' },
      { agent: { session: { header: { cwd: path.join(os.tmpdir(), 'no-workspace') } } } })
    assert.equal(result.ok, false)
    assert.match(result.error, /工作区/)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})
