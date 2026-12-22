/**
 * 跨工作区读取权限 + 对话明细入口的测试。
 *
 * 2026-11-24：**整套连线系统已删除**（workspace-links.js / workspace-links.json /
 * WorkspaceLinkStore / workspaceReadScope / 大脑页连线 UI）。原 'linked' 模式要求
 * 在大脑页逐条画线授权，是 O(n²) 手工成本（25 个工作区≈300 条边），2026-11-19 起
 * 就已改为全互通；连线此后只在大脑页留了条装饰性虚线，删除不损失任何实际能力。
 *
 * 因此授权判定只剩一条规则：**所有在中枢登记过的目标工作区一律可读**，除自己。
 * 本文件守住这条规则，防止有人重新引入"必须先连线"的收紧逻辑。
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import { canReadPeerWorkspace } from '../lib/index.js'
import { encodeSessionDirName, listSessionDirs } from '../lib/transcript.js'

test('授权：任一已登记工作区都可读（不再需要连线）', () => {
  const verdict = canReadPeerWorkspace({ selfId: 'ws-a', peerId: 'ws-b' })
  assert.equal(verdict.allowed, true)
})

test('授权：即使传入旧的 links/scope 参数也不再产生拒绝（连线系统已删）', () => {
  // 旧调用方可能还带着这两个参数；判定函数必须忽略它们，不能因为
  // scope='linked' 就突然全拒——那是已删除的能力。
  const verdict = canReadPeerWorkspace({
    selfId: 'ws-a',
    peerId: 'ws-b',
    links: { connected: () => false },
    scope: 'linked',
  })
  assert.equal(verdict.allowed, true, '连线系统已删除，任何遗留参数都不应导致拒绝')
})

test('授权：读自己被拒（提示改用不带 from 的 list）', () => {
  const verdict = canReadPeerWorkspace({ selfId: 'ws-a', peerId: 'ws-a' })
  assert.equal(verdict.allowed, false)
  assert.match(verdict.reason, /当前工作区/)
})

test('授权：目标 ID 为空拒绝', () => {
  const verdict = canReadPeerWorkspace({ selfId: 'ws-a', peerId: '' })
  assert.equal(verdict.allowed, false)
})

test('目录名编码：盘符冒号丢弃、分隔符变连字符', () => {
  assert.equal(
    encodeSessionDirName('C:\\Users\\x\\proj'),
    '--C-Users-x-proj--',
  )
})

test('目录名编码：连字符保持字面（曾误转义成 ~002D 导致全失配）', () => {
  const out = encodeSessionDirName('C:\\Users\\x\\dsh-my-taskboard')
  assert.equal(out, '--C-Users-x-dsh-my-taskboard--')
  assert.ok(!out.includes('~002D'), '连字符不能转义')
})

test('目录名编码：中文转四位大写十六进制码位', () => {
  const out = encodeSessionDirName('C:\\Users\\测试用户\\.dsh\\im')
  assert.equal(out, '--C-Users-~6D4B~8BD5~7528~6237-.dsh-im--')
})

test('目录名编码：空格转 ~0020（真实目录 super agent 即如此）', () => {
  const out = encodeSessionDirName('D:\\work\\super agent')
  assert.ok(out.includes('~0020'), '空格必须编码')
})

test('目录名编码：正反斜杠等价', () => {
  assert.equal(
    encodeSessionDirName('C:\\Users\\x\\a'),
    encodeSessionDirName('C:/Users/x/a'),
  )
})

test('目录名编码：空 cwd 返回空串', () => {
  assert.equal(encodeSessionDirName(''), '')
})

test('listSessionDirs：不存在的 cwd 返回空数组而不抛异常', () => {
  assert.deepEqual(listSessionDirs('C:\\这个路径\\肯定不存在\\zzz'), [])
})
