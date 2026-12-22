import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { dispatchJsonRpc, TOOLS } from '../mcp/memory-server.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const serverPath = join(here, '..', 'mcp', 'memory-server.mjs')

test('dispatchJsonRpc：initialize / ping / tools/list 协议握手正确', async () => {
  const init = await dispatchJsonRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18' },
  })
  assert.equal(init.result.protocolVersion, '2025-06-18')
  assert.equal(init.result.serverInfo.name, 'dsh-memory')
  assert.equal(typeof init.result.instructions, 'string')
  assert.ok(init.result.instructions.includes('memory_context'), 'initialize 应包含 memory_context 用法说明')

  const list = await dispatchJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.equal(list.result.tools.length, TOOLS.length)
  const names = list.result.tools.map((t) => t.name)
  for (const expected of ['memory_context', 'memory_search', 'memory_expand', 'memory_propose', 'memory_log', 'transcript_search']) {
    assert.ok(names.includes(expected), `缺少工具 ${expected}`)
  }
})

test('stdio 端到端实测：真实子进程 JSON-RPC 调用 memory_context / memory_search / memory_expand / transcript_search', async () => {
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const tempHome = mkdtempSync(join(tmpdir(), 'dsh-mcp-e2e-'))
  const parentCwd = join(tempHome, 'work', 'core')
  const childCwd = join(parentCwd, 'memory-sys')
  const parentMemDir = join(tempHome, 'memories', 'projects', '1111aaaa2222')
  const childMemDir = join(tempHome, 'memories', 'projects', '3333bbbb4444')
  const hubDir = join(tempHome, 'dsh-super-hub')
  try {
    mkdirSync(childCwd, { recursive: true })
    mkdirSync(parentMemDir, { recursive: true })
    mkdirSync(childMemDir, { recursive: true })
    mkdirSync(hubDir, { recursive: true })
    writeFileSync(join(tempHome, 'memories', 'MEMORY.md'), '[id:aa11bb22] [2026-12-01] 全局约定：所有测试使用隔离目录\n', 'utf8')
    writeFileSync(join(parentMemDir, 'KEY.md'), '[id:cc33dd44] [2026-12-01] 母级约定：统一走 MCP 记忆服务\n', 'utf8')
    writeFileSync(join(childMemDir, 'KEY.md'), '[id:db19cf1a] [2026-12-01] ACP enqueue 队列采用串行派发策略\n', 'utf8')
    writeFileSync(join(hubDir, 'workspaces.json'), JSON.stringify({
      version: 1,
      nodes: [
        { workspaceId: 'ws-parent', title: '核心区', path: parentCwd, memoryDirName: '1111aaaa2222', parentWorkspaceId: null },
        { workspaceId: 'ws-child', title: '记忆系统', path: childCwd, memoryDirName: '3333bbbb4444', parentWorkspaceId: 'ws-parent' },
      ],
    }), 'utf8')

    const child = spawn(process.execPath, [serverPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, DSH_HOME: tempHome, DSH_PORT: '65432' },
    })

    let stdoutBuf = ''
    const responses = []
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk
      let idx
      while ((idx = stdoutBuf.indexOf('\n')) >= 0) {
        const line = stdoutBuf.slice(0, idx).trim()
        stdoutBuf = stdoutBuf.slice(idx + 1)
        if (line) responses.push(JSON.parse(line))
      }
    })

    const requests = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'memory_context',
          arguments: { cwd: childCwd },
        },
      },
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'memory_search', arguments: { keyword: 'ACP enqueue' } },
      },
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'memory_expand', arguments: { id: 'db19cf1a' } },
      },
      {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'transcript_search', arguments: { keyword: 'FTS5 索引', maxSessions: 3 } },
      },
    ]

    for (const req of requests) {
      child.stdin.write(JSON.stringify(req) + '\n')
    }
    child.stdin.end()

    const exitCode = await new Promise((resolve, reject) => {
      child.on('error', reject)
      child.on('close', resolve)
    })

    assert.equal(exitCode, 0)
    assert.equal(responses.length, 6)

    const byId = new Map(responses.map((r) => [r.id, r]))
    assert.equal(byId.get(1).result.serverInfo.name, 'dsh-memory')
    assert.equal(byId.get(2).result.tools.length, 6)

    const ctxText = byId.get(3).result.content[0].text
    assert.equal(byId.get(3).result.isError, false)
    assert.ok(ctxText.includes('全局长期记忆'), '应包含全局 MEMORY.md')
    assert.ok(ctxText.includes('记忆系统'), '应识别当前工作区')
    assert.ok(ctxText.includes('母工作区继承 KEY'), '应包含母工作区继承 KEY')

    const searchText = byId.get(4).result.content[0].text
    assert.equal(byId.get(4).result.isError, false)
    assert.ok(searchText.includes('enqueue') || searchText.includes('ACP'), 'memory_search 应命中 ACP enqueue')

    const expandText = byId.get(5).result.content[0].text
    assert.equal(byId.get(5).result.isError, false)
    assert.ok(expandText.includes('[id:db19cf1a]'), 'memory_expand 应展开完整条目')

    const trText = byId.get(6).result.content[0].text
    assert.equal(byId.get(6).result.isError, false)
    assert.ok(trText.length > 0)
  } finally {
    rmSync(tempHome, { recursive: true, force: true })
  }
})

test('memory_log 与 memory_propose 隔离环境端到端：写入 daily/project 并在 propose 时提示相似冲突', async () => {
  const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const tempHome = mkdtempSync(join(tmpdir(), 'dsh-mcp-home-'))
  const projCwd = join(tempHome, 'demo-proj')
  const memProjDir = join(tempHome, 'memories', 'projects', 'deadbeef1234')
  const hubDir = join(tempHome, 'dsh-super-hub')
  try {
    mkdirSync(projCwd, { recursive: true })
    mkdirSync(memProjDir, { recursive: true })
    mkdirSync(hubDir, { recursive: true })
    writeFileSync(join(hubDir, 'workspaces.json'), JSON.stringify({
      version: 1,
      nodes: [{
        workspaceId: 'ws-demo',
        title: 'Demo Project',
        path: projCwd,
        memoryDirName: 'deadbeef1234',
      }],
    }), 'utf8')
    writeFileSync(join(memProjDir, 'KEY.md'), '[id:abcd1234] [2026-12-01] 测试环境端口固定为 3080，禁止随意更改\n', 'utf8')

    const child = spawn(process.execPath, [serverPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, DSH_HOME: tempHome, DSH_PORT: '65432' },
    })

    let stdoutBuf = ''
    const responses = []
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk
      let idx
      while ((idx = stdoutBuf.indexOf('\n')) >= 0) {
        const line = stdoutBuf.slice(0, idx).trim()
        stdoutBuf = stdoutBuf.slice(idx + 1)
        if (line) responses.push(JSON.parse(line))
      }
    })

    const requests = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'memory_log',
          arguments: { cwd: projCwd, daily: '完成 MCP 留痕测试', project: '验证 project 日志写入' },
        },
      },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'memory_propose',
          arguments: { cwd: projCwd, content: '测试环境端口改为 3090，禁止随意更改' },
        },
      },
    ]
    for (const req of requests) child.stdin.write(JSON.stringify(req) + '\n')
    child.stdin.end()

    const exitCode = await new Promise((resolve, reject) => {
      child.on('error', reject)
      child.on('close', resolve)
    })
    assert.equal(exitCode, 0)
    const byId = new Map(responses.map((r) => [r.id, r]))

    const logRes = byId.get(2).result
    assert.equal(logRes.isError, false)
    assert.ok(logRes.content[0].text.includes('daily:'))
    assert.ok(logRes.content[0].text.includes('project:'))
    assert.ok(readFileSync(join(memProjDir, 'MEMORY.md'), 'utf8').includes('验证 project 日志写入'))

    const propRes = byId.get(3).result
    assert.equal(propRes.isError, false)
    assert.ok(propRes.content[0].text.includes('相似或可能冲突'), 'propose 应提示同工作区相似 KEY')
    assert.ok(propRes.content[0].text.includes('[abcd1234]'), 'propose 冲突提示应包含旧条目 ID')
  } finally {
    rmSync(tempHome, { recursive: true, force: true })
  }
})
