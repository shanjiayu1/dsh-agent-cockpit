/* 右键的落点约定：只在脑图的会话球上建追问，不要接管中枢输入框 / 回复详情的右键。
 * （会话球菜单本身的行为由 brain-followup-task.mjs 覆盖。） */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

assert.doesNotMatch(source, /openBrainComposerMenu/, '不在中枢输入框上加右键菜单')
assert.doesNotMatch(source, /openBrainReplyMenu/, '不在回复详情上加右键菜单')
assert.doesNotMatch(source, /brainComposerMenu|brainReplyMenu/, '没有残留的输入框/回复右键状态')

/* 输入框保持原生右键（粘贴/全选照常可用），不给它绑 onContextMenu。 */
const composerAt = source.indexOf("className: 'dtb-ingress dtb-brain-composer'")
const composerTag = source.slice(composerAt, source.indexOf('},', composerAt))
assert.equal(composerTag.indexOf('onContextMenu'), -1, '中枢输入框不接管右键')

/* 回复详情同理：只保留 role=region。 */
const replyAt = source.indexOf("className: 'dtb-brain-replybox'")
const replyTag = source.slice(replyAt, source.indexOf('},', replyAt))
assert.equal(replyTag.indexOf('onContextMenu'), -1, '回复详情不接管右键')

/* 会话球的右键仍然指向会话菜单。 */
assert.match(source, /onContextMenu: function \(event\) \{ openBrainSessionMenu\(event, sat\) \}/, '会话球右键打开会话菜单')

console.log('PASS: 右键只挂在会话球上，输入框与回复详情保持原生右键')