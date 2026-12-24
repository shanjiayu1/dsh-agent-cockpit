/* 工作台语音输入护栏：
 *   ① voiceEncodeWav16k 产出合法 16kHz mono PCM16 WAV；
 *   ② voiceInsertAtCursor 精准在光标/选区处插入文字并处理中英文边界；
 *   ③ 仅接入用户指定的四处入口：中枢输入框（脑图 & 贾维斯共用）、追问框、新建/定时/追问任务弹窗、补充引导输入框；
 *   ④ 点击按钮防失焦、Esc 取消录音、卸载自动释放麦克风，走 /dsh-agent-cockpit/api/v1/speech/transcribe。
 */
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function method(name, indent = '    ') {
  const start = source.indexOf(indent + 'function ' + name + '(')
  assert.ok(start >= 0, 'missing method ' + name)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error('unbalanced ' + name)
}

const c = { Math, JSON, Object, Array, String, Number, Uint8Array, Float32Array, DataView }
vm.createContext(c)
vm.runInContext(method('voiceEncodeWav16k'), c)
vm.runInContext(method('voiceInsertAtCursor'), c)
vm.runInContext(method('voiceFormatElapsed'), c)

/* —— ① WAV 编码头与采样边界 —— */
{
  const samples = new Float32Array([0, 0.5, -1, 1.5, -2])
  const wav = c.voiceEncodeWav16k(samples)
  assert.equal(wav.length, 44 + 10, '44 字节 WAV 头 + 5 采样 * 2 字节')
  const ascii = (start, len) => String.fromCharCode(...wav.slice(start, start + len))
  assert.equal(ascii(0, 4), 'RIFF')
  assert.equal(ascii(8, 4), 'WAVE')
  assert.equal(ascii(12, 4), 'fmt ')
  assert.equal(ascii(36, 4), 'data')
  const dv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  assert.equal(dv.getUint16(20, true), 1, 'PCM = 1')
  assert.equal(dv.getUint16(22, true), 1, 'mono = 1')
  assert.equal(dv.getUint32(24, true), 16000, 'sampleRate = 16000')
  assert.equal(dv.getUint16(34, true), 16, '16-bit')
  assert.equal(dv.getInt16(44, true), 0)
  assert.equal(dv.getInt16(48, true), -32768, '-1 映射为 -32768')
  assert.equal(dv.getInt16(50, true), 32767, '超 1 钳位到 32767')
  assert.equal(dv.getInt16(52, true), -32768, '低于 -1 钳位到 -32768')
}

/* —— ② 光标插入与选区替换 —— */
{
  const r1 = c.voiceInsertAtCursor('帮我分析一下', '这个表格', 6, 6)
  assert.equal(r1.text, '帮我分析一下这个表格')
  assert.equal(r1.cursor, 10)

  const r2 = c.voiceInsertAtCursor('先看旧内容再改', '新内容', 2, 5)
  assert.equal(r2.text, '先看新内容再改')
  assert.equal(r2.cursor, 5)

  const r3 = c.voiceInsertAtCursor('hello', 'world', 5, 5)
  assert.equal(r3.text, 'hello world', '英文词之间自动补空格')
  assert.equal(r3.cursor, 11)

  const r4 = c.voiceInsertAtCursor('原文', '   ', 2, 2)
  assert.equal(r4.text, '原文', '空白识别结果不改动原文')
}

/* —— ③ 时长格式化 —— */
{
  assert.equal(c.voiceFormatElapsed(0), '0:00')
  assert.equal(c.voiceFormatElapsed(9), '0:09')
  assert.equal(c.voiceFormatElapsed(65), '1:05')
}

/* —— ④ 精准接入范围护栏：只挂载在指定的 4 处（覆盖 5 类输入框） —— */
const callMatches = source.match(/renderVoiceMicButton\(\{\s*\n\s*target:\s*'([^']+)'/g) || []
const targets = callMatches.map((m) => (m.match(/target:\s*'([^']+)'/) || [])[1]).sort()
assert.deepEqual(targets, ['follow', 'guide', 'ingress', 'newtask'],
  '语音输入按钮必须精准挂载在 ingress / follow / newtask / guide 四处（实际：' + JSON.stringify(targets) + '）')

assert.match(source, /fetch\('\/dsh-agent-cockpit\/api\/v1\/speech\/transcribe'/, '前端通过同源 cockpit 语音接口调用宿主 speechToText')
assert.match(source, /onPointerDown: function \(event\) \{ event\.preventDefault\(\); stopEvent\(event\) \}/, '点击麦克风按钮不抢夺输入框焦点')
assert.match(source, /if \(voiceState\.phase !== 'recording'\) return/, '录音中按 Esc 可直接取消')

console.log('PASS: 工作台语音输入 —— WAV16k 编码、光标插入与四处指定输入框接入护栏全部通过')
