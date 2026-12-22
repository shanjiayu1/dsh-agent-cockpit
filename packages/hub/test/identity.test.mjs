import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import {
  normalizeRemoteUrl,
  pathHash,
  rebindProjectPath,
  registerProject,
  remoteHash,
  resolveMemoryDir
} from '../lib/identity.js'

test('pathHash 与 memory-evolve projectHash 实测值一致', () => {
  assert.equal(pathHash('C:\\Users\\alice\\Documents\\deepseek-harness\\default-workspace'), 'cd8a80db7d43')
  assert.equal(pathHash('C:\\Users\\alice\\work\\analytics-agent'), '085f1105ed2e')
})

test('normalizeRemoteUrl 收敛 https / ssh / scp 形态', () => {
  assert.equal(normalizeRemoteUrl('https://github.com/user/repo.git'), 'github.com/user/repo')
  assert.equal(normalizeRemoteUrl('git@github.com:user/repo.git'), 'github.com/user/repo')
  assert.equal(normalizeRemoteUrl('ssh://git@GITHUB.com:22/user/repo.git'), 'github.com/user/repo')
  assert.equal(normalizeRemoteUrl('https://token@github.com/user/repo'), 'github.com/user/repo')
  assert.equal(normalizeRemoteUrl('https://github.com:8443/user/repo'), 'github.com:8443/user/repo')
})

test('normalizeRemoteUrl 拒绝不可共享的本地形态', () => {
  assert.equal(normalizeRemoteUrl('file:///c:/repo'), undefined)
  assert.equal(normalizeRemoteUrl('C:\\repo'), undefined)
  assert.equal(normalizeRemoteUrl('/home/me/repo'), undefined)
  assert.equal(normalizeRemoteUrl(''), undefined)
})

test('resolveMemoryDir 只在远端目录已有 PROVENANCE 时用 remote-sha1', () => {
  const memoriesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-memory-'))
  const rootPath = 'C:\\fake\\project-a'
  const gitRemote = 'https://github.com/user/repo.git'
  const remoteDir = remoteHash(gitRemote)

  const noInit = resolveMemoryDir({ rootPath, gitRemote, memoriesRoot })
  assert.equal(noInit.memoryRule, 'path-sha1')
  assert.equal(noInit.memoryDirName, pathHash(rootPath))

  fs.mkdirSync(path.join(memoriesRoot, 'projects', remoteDir), { recursive: true })
  fs.writeFileSync(path.join(memoriesRoot, 'projects', remoteDir, 'PROVENANCE'), 'cwd=...', 'utf8')
  const initialized = resolveMemoryDir({ rootPath, gitRemote, memoriesRoot })
  assert.equal(initialized.memoryRule, 'remote-sha1')
  assert.equal(initialized.memoryDirName, remoteDir)

  fs.rmSync(memoriesRoot, { recursive: true, force: true })
})

test('registerProject 幂等，并在 workspaceId 变化时保留 projectId', () => {
  const db = openHubDb()
  const rootPath = 'C:\\fake\\project-a'
  const first = registerProject(db, { workspaceId: 'w1', rootPath, now: 1000 })
  const again = registerProject(db, { workspaceId: 'w1', rootPath, now: 1100 })
  assert.equal(again.projectId, first.projectId)
  assert.equal(again.memoryDirName, pathHash(rootPath))

  const reregistered = registerProject(db, { workspaceId: 'w2', rootPath, now: 1200 })
  assert.equal(reregistered.projectId, first.projectId)
  assert.equal(reregistered.workspaceId, 'w2')

  const bindings = db.prepare('SELECT * FROM project_bindings WHERE project_id = ? ORDER BY created_at').all(first.projectId)
  assert.equal(bindings.length, 2)
  assert.equal(bindings[1].reason, 'workspace-reregister')
  assert.throws(
    () => registerProject(db, { workspaceId: 'w2', rootPath: 'C:\\fake\\other', now: 1300 }),
    (error) => error.code === 'WORKSPACE_BOUND_TO_OTHER_PATH'
  )
  db.close()
})

test('rebindProjectPath 更新映射但不迁移记忆目录，并给出待决策警告', () => {
  const db = openHubDb()
  const project = registerProject(db, { workspaceId: 'w1', rootPath: 'C:\\fake\\project-a', now: 1000 })
  const result = rebindProjectPath(db, {
    projectId: project.projectId,
    newRootPath: 'C:\\fake\\project-a-moved',
    now: 2000
  })
  assert.equal(result.project.memoryDirName, pathHash('C:\\fake\\project-a-moved'))
  assert.equal(result.memoryWarning.needsDecision, true)
  assert.equal(result.memoryWarning.oldDirName, project.memoryDirName)

  const bindings = db.prepare('SELECT * FROM project_bindings WHERE project_id = ? ORDER BY created_at').all(project.projectId)
  assert.equal(bindings.at(-1).reason, 'path-change')
  assert.match(bindings.at(-1).note, /未自动迁移/)
  db.close()
})
