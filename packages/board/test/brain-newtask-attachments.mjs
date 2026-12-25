import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

// 1. Verify addPendingFiles & removePendingFile synchronously update pendingFilesRef.current
const addMatch = source.match(/function addPendingFiles\(key, incoming\) \{[\s\S]*?\n      \}\n\n      function removePendingFile\(key, index\) \{[\s\S]*?\n      \}/)
assert.ok(addMatch, 'addPendingFiles and removePendingFile found')
assert.match(addMatch[0], /function addPendingFiles[\s\S]*?pendingFilesRef\.current = next\s*\n\s*setPendingFiles\(next\)/, 'addPendingFiles must sync pendingFilesRef.current before setPendingFiles')
assert.match(addMatch[0], /function removePendingFile[\s\S]*?pendingFilesRef\.current = next\s*\n\s*setPendingFiles\(next\)/, 'removePendingFile must sync pendingFilesRef.current before setPendingFiles')

// 2. Verify submitBrainNewTask passes attached explicitly to launchCard & closeTask guards task.busy
const startedMatch = source.match(/function started\(\) \{[\s\S]*?launchCard\([^\n]+\)/)
assert.ok(startedMatch, 'started() found')
assert.match(startedMatch[0], /launchCard\(fresh,\s*attached\.length \? attached : undefined\)/, 'started() must pass attached snapshot to launchCard')

const closeMatch = source.match(/function closeTask\(\) \{[\s\S]*?\n        \}/)
assert.ok(closeMatch, 'closeTask() found')
assert.match(closeMatch[0], /if \(task\.busy\) return/, 'closeTask() must not clear attachments while submitting')

// 3. Execute clipboardFiles + clipboardPayload in VM
const clipMatch = source.match(/function clipboardFiles\(event\) \{[\s\S]*?\n      \}\n\n      \/\*[\s\S]*?function clipboardPayload\(event\) \{[\s\S]*?\n      \}/)
assert.ok(clipMatch, 'clipboardPayload found')
const ctx = vm.createContext({ Array, String })
vm.runInContext(clipMatch[0], ctx)

const winPath = ctx.clipboardPayload({ clipboardData: { files: [], items: [], getData: () => 'C:\\Users\\test\\shot.png' } })
assert.equal(winPath.blocked, false, 'Windows path string must not be flagged as blocked')
assert.equal(winPath.files.length, 0)

const uncPath = ctx.clipboardPayload({ clipboardData: { files: [], items: [], getData: () => '\\\\server\\share\\doc.pdf' } })
assert.equal(uncPath.blocked, false, 'UNC path string must not be flagged as blocked')

const urlPaste = ctx.clipboardPayload({ clipboardData: { files: [], items: [], getData: () => 'https://example.com/a.png' } })
assert.equal(urlPaste.blocked, false, 'URL text must not be flagged as blocked')

const emptyFilePlaceholder = ctx.clipboardPayload({
  clipboardData: {
    files: [],
    items: [{ kind: 'file', getAsFile: () => null }],
    getData: () => ''
  }
})
assert.equal(emptyFilePlaceholder.blocked, true, 'Empty unreadable file placeholder still reports blocked')

const fakeImg = { name: 'image.png', type: 'image/png', size: 1234 }
const realImage = ctx.clipboardPayload({ clipboardData: { files: [fakeImg], items: [], getData: () => '' } })
assert.equal(realImage.blocked, false)
assert.equal(realImage.files.length, 1)
assert.equal(realImage.files[0], fakeImg)

console.log('PASS: 新建任务附件 —— pendingFilesRef 同步、attached 快照直传、提交中防误关、本地路径粘贴不再误报全部通过')
