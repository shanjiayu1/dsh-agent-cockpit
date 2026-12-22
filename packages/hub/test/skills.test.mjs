import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openHubDb } from '../lib/db.js'
import { HubError } from '../lib/errors.js'
import { registerProject } from '../lib/identity.js'
import { createTask } from '../lib/ledger.js'
import {
  ancestorWorkspaces,
  isInside,
  isTooBroad,
  resolveTaskSkills,
  resolveWorkspaceSkills,
  setBindings,
  setTaskSkills,
  setWorkspaceSkills,
  skillIndex
} from '../lib/skills.js'

/** 临时 dsh 主目录 + workspace.json 登记表。 */
function setupHome() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-skill-'))
  const root = path.join(base, 'repo')
  const child = path.join(root, 'pkg')
  const other = path.join(base, 'other')
  for (const dir of [root, child, other]) fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(path.join(base, 'storages'), { recursive: true })
  fs.writeFileSync(
    path.join(base, 'storages', 'workspace.json'),
    JSON.stringify({
      tables: {
        workspaces: {
          'w-root': { id: 'w-root', path: root, title: '母工作区' },
          'w-child': { id: 'w-child', path: child, title: '子工作区' },
          'w-other': { id: 'w-other', path: other, title: '隔壁工作区' }
        }
      }
    })
  )
  return { base, root, child, other }
}

test('路径前缀判定与 dsh-memory-hierarchy 一致：边界感知、泛父目录不当祖先', () => {
  assert.equal(isInside('C:\\data\\foo', 'C:\\data\\foo\\bar'), true)
  assert.equal(isInside('C:\\data\\foo', 'C:\\data\\foobar'), false, 'foo 不能匹配 foobar')
  assert.equal(isInside('C:\\data\\foo', 'C:\\data\\foo'), false, '同路径不算祖先')
  assert.equal(isTooBroad('C:\\'), true)
  assert.equal(isTooBroad(os.homedir()), true)

  const home = setupHome()
  const chain = ancestorWorkspaces(home.child, { home: home.base, maxDepth: 3 })
  assert.deepEqual(chain.map((w) => w.id), ['w-root'], '只有已登记的母工作区进链，隔壁不算')

  const deep = ancestorWorkspaces(home.child, { home: home.base, maxDepth: 0 })
  assert.deepEqual(deep.map((w) => w.id), ['w-root'], 'maxDepth 非正数时回落到默认 3')
})

test('解析顺序：本层 > 最近祖先 > 全局；清空后逐级回退', () => {
  const home = setupHome()
  const db = openHubDb()

  // 什么都没绑
  let resolved = resolveWorkspaceSkills(db, { id: 'w-child', path: home.child, title: '子工作区' }, { home: home.base })
  assert.deepEqual(resolved.skills, [])
  assert.equal(resolved.source, 'none')

  setBindings(db, { scope: 'global', skills: ['global-a'] })
  resolved = resolveWorkspaceSkills(db, { id: 'w-child', path: home.child, title: '子工作区' }, { home: home.base })
  assert.deepEqual(resolved.skills, ['global-a'])
  assert.equal(resolved.source, 'global')

  setWorkspaceSkills(db, { workspaceId: 'w-root', skills: ['root-a', 'root-b'], home: home.base, now: 1 })
  resolved = resolveWorkspaceSkills(db, { id: 'w-child', path: home.child, title: '子工作区' }, { home: home.base })
  assert.deepEqual(resolved.skills, ['root-a', 'root-b', 'global-a'])
  assert.equal(resolved.source, 'ancestor')
  assert.equal(resolved.from.id, 'w-root', '继承自母工作区')

  setWorkspaceSkills(db, { workspaceId: 'w-child', skills: ['child-x'], home: home.base, now: 2 })
  resolved = resolveWorkspaceSkills(db, { id: 'w-child', path: home.child, title: '子工作区' }, { home: home.base })
  assert.deepEqual(resolved.skills, ['child-x', 'root-a', 'root-b', 'global-a'])
  assert.equal(resolved.source, 'workspace')

  // 清空本层 → 回到祖先后再回到全局
  setWorkspaceSkills(db, { workspaceId: 'w-child', skills: [], home: home.base, now: 3 })
  resolved = resolveWorkspaceSkills(db, { id: 'w-child', path: home.child, title: '子工作区' }, { home: home.base })
  assert.equal(resolved.source, 'ancestor')
  setWorkspaceSkills(db, { workspaceId: 'w-root', skills: [], home: home.base, now: 4 })
  resolved = resolveWorkspaceSkills(db, { id: 'w-child', path: home.child, title: '子工作区' }, { home: home.base })
  assert.deepEqual(resolved.skills, ['global-a'])
  assert.equal(resolved.source, 'global')
})

test('卡片覆盖优先于工作区；清空覆盖后回到跟随工作区', () => {
  const home = setupHome()
  const db = openHubDb()
  const project = registerProject(db, {
    workspaceId: 'w-child',
    rootPath: home.child,
    title: '子工作区',
    now: 1
  })
  const created = createTask(db, { projectId: project.projectId, title: '整理数据', now: 2 })
  const task = created.task

  setWorkspaceSkills(db, { workspaceId: 'w-root', skills: ['root-a'], home: home.base, now: 3 })
  let resolved = resolveTaskSkills(db, { taskId: task.id, home: home.base })
  assert.deepEqual(resolved.skills, ['root-a'])
  assert.equal(resolved.source, 'ancestor')

  setTaskSkills(db, { taskId: task.id, skills: ['card-z'], now: 4 })
  resolved = resolveTaskSkills(db, { taskId: task.id, home: home.base })
  assert.deepEqual(resolved.skills, ['card-z'])
  assert.equal(resolved.source, 'task')

  setTaskSkills(db, { taskId: task.id, skills: [], now: 5 })
  resolved = resolveTaskSkills(db, { taskId: task.id, home: home.base })
  assert.equal(resolved.source, 'ancestor')

  assert.throws(
    () => setTaskSkills(db, { taskId: 'nope', skills: ['x'] }),
    (error) => error instanceof HubError && error.code === 'TASK_NOT_FOUND' && error.status === 404
  )
})

test('有序、去重、校验；旧值可回退；未登记工作区拒绝', () => {
  const home = setupHome()
  const db = openHubDb()

  const first = setBindings(db, { scope: 'global', skills: [' a ', 'b', 'A'] })
  assert.deepEqual(first.skills, ['a', 'b'], '保序去重（忽略大小写与首尾空格）')
  const second = setBindings(db, { scope: 'global', skills: ['c'] })
  assert.deepEqual(second.previous, ['a', 'b'], '返回旧值用于回退')

  assert.throws(
    () => setBindings(db, { scope: 'global', skills: 'not-an-array' }),
    (error) => error instanceof HubError && error.code === 'VALIDATION'
  )
  assert.throws(
    () => setBindings(db, { scope: 'global', skills: ['x'.repeat(121)] }),
    (error) => error instanceof HubError && error.code === 'VALIDATION'
  )
  assert.throws(
    () => setBindings(db, { scope: 'global', skills: Array.from({ length: 31 }, (_, i) => 'skill-' + i) }),
    (error) => error instanceof HubError && error.code === 'VALIDATION'
  )
  assert.throws(
    () => setWorkspaceSkills(db, { workspaceId: 'w-missing', skills: ['x'], home: home.base }),
    (error) => error instanceof HubError && error.code === 'WORKSPACE_NOT_FOUND' && error.status === 404
  )

  // 索引里带解析结果，客户端不再自己算祖先链
  setWorkspaceSkills(db, { workspaceId: 'w-root', skills: ['root-a'], home: home.base, now: 6 })
  const index = skillIndex(db, { home: home.base })
  assert.deepEqual(index.global, ['c'])
  const child = index.workspaces.find((w) => w.workspaceId === 'w-child')
  assert.deepEqual(child.skills, [])
  assert.deepEqual(child.resolved.skills, ['root-a', 'c'])
  assert.equal(child.resolved.source, 'ancestor')
  assert.equal(child.resolved.from.workspaceId, 'w-root')
  const other = index.workspaces.find((w) => w.workspaceId === 'w-other')
  assert.equal(other.resolved.source, 'global', '没有母层的用全局')
})
