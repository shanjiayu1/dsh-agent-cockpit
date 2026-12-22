/* 真实渲染护栏：把插件的 CSS 真的塞进 Chrome 里排版，量关键元素是否可见。
 *
 * 为什么需要它：95 个测试里绝大多数是「读 client.js 源码做字符串断言」。这类
 * 断言只能证明「CSS 里写了某条规则」，证明不了「这条规则真的生效、元素真的
 * 看得见」。用户反复报的「展开按钮看不到」正是后者。
 *
 * 它能抓到的：按钮被 display:none / opacity:0 / 挤出视口 / 被别的元素盖住 /
 * 尺寸塌成 0 / 跑到标题行外面 —— 这些都是字符串断言看不见的。
 *
 * 它抓不到的（如实记录，别当成万灵药）：把开关从绝对定位改回 flex 子项时，
 * 这个测试**仍然通过**。因为旧缺陷真正的触发条件是「链内容把父级撑宽、面板
 * overflow-x:hidden 裁掉右侧」，而 0.90.1 已经给 .dtb-brain-chain 加了
 * width/max-width:100%，简化 DOM 里复现不出那个宽度失控。所以「为什么必须
 * 用绝对定位」这条由 test/brain-chain-scroll.mjs 的源码断言守，
 * 而「按钮到底看不看得见」由本文件守，两者互补。
 *
 * 做法：不依赖 puppeteer/playwright，直接起 Chrome headless + CDP
 * （Node 22 自带 WebSocket），把 CSS 数组和一份最小 DOM 丢进去，量几何。
 *
 * 找不到 Chrome 时跳过（打印 SKIP），不让 CI 因为环境问题红。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = fs.readFileSync(path.join(root, 'client.js'), 'utf8')

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
]
const chrome = CHROME_CANDIDATES.find((p) => { try { return fs.statSync(p).isFile() } catch { return false } })
if (!chrome) {
  console.log('SKIP: 本机没有 Chrome，跳过真实渲染护栏')
  process.exit(0)
}

/* —— 取出 CSS 数组 —— */
const start = src.indexOf('var CSS = [')
const end = src.indexOf("].join('\\n')", start)
assert.ok(start > 0 && end > start, '应能找到 CSS 数组')
const cssRules = eval('[' + src.slice(start + 'var CSS = ['.length, end) + ']')
const css = cssRules.join('\n')

/* —— 最小 DOM：复刻「会话详情 + 修改节点链」的结构 ——
 * 关键：节点文字必须足够长且不折行（white-space:nowrap），因为旧写法的缺陷
 * 正是「链内容把面板内容宽撑大，面板 overflow-x:hidden 把开关裁掉」。
 * DOM 太干净的话，这个测试抓不到真问题（已验证：短文本下旧写法照样绿）。 */
const LONG = '\u4fee\u6539\u8282\u70b9\u7684\u63cf\u8ff0\u6587\u5b57\u5f88\u957f\u5f88\u957f\uff0c\u4e00\u76f4\u4e0d\u6362\u884c\u5730\u5f80\u540e\u6392\uff0c\u7528\u6765\u6a21\u62df\u771f\u5b9e\u4f1a\u8bdd\u91cc\u90a3\u4e9b\u88ab\u622a\u65ad\u7684\u957f\u4efb\u52a1\u63cf\u8ff0'
const steps = Array.from({ length: 6 }, (_, i) =>
  '<div class="dtb-gd-step"><span class="dtb-gd-steptext">' + LONG + ' #' + (i + 1) + '</span></div>'
).join('')

const dom = `
<div class="dtb-brain-page dtb-theme-glass" style="width:100vw;height:100vh">
  <div class="dtb-brain has-detail" style="--dtb-side-w:38%;--dtb-detail-h:46%">
    <div class="dtb-brain-side dtb-brain-side-session">
      <div class="dtb-brain-side-block dtb-brain-chain">
        <div class="dtb-brain-side-label dtb-brain-chain-head">
          <span class="dtb-brain-chain-head-text" title="t">\u4fee\u6539\u8282\u70b9 \u00b7 139 \u6b65 \u00b7 \u5df2\u6536\u8d77 133 \u6761</span>
          <button class="dtb-brain-chain-toggle" type="button">\u5c55\u5f00</button>
        </div>
        <div class="dtb-brain-chain-list">${steps}</div>
      </div>
    </div>
  </div>
</div>`

const html = `<!doctype html><html><head><meta charset="utf-8">
<style>${css}</style>
<style>html,body{margin:0;padding:0;width:100%;height:100%}</style>
</head><body>${dom}</body></html>`

const htmlPath = path.join(root, '_probe_render.html')
fs.writeFileSync(htmlPath, html, 'utf8')

/* —— 起 Chrome —— */
const port = 9411
const profile = path.join(process.env.TEMP || '/tmp', 'cdp-render-guard-' + Date.now())
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--remote-debugging-port=' + port, '--user-data-dir=' + profile, 'about:blank'
], { stdio: 'ignore' })

let ws
try {
  let ready = false
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch('http://127.0.0.1:' + port + '/json/version'); if (r.ok) { ready = true; break } } catch {}
    await sleep(250)
  }
  assert.ok(ready, 'Chrome 没能在 20 秒内起来')

  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  const page = targets.find((t) => t.type === 'page')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)
    }
  })
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id
    pending.set(mid, { resolve, reject })
    ws.send(JSON.stringify({ id: mid, method, params }))
  })

  await send('Page.enable')
  await send('Runtime.enable')

  const probe = `(function(){
    var head = document.querySelector('.dtb-brain-chain-head');
    var btn = document.querySelector('.dtb-brain-chain-toggle');
    if (!head || !btn) return { missing: !head ? 'head' : 'toggle' };
    var hr = head.getBoundingClientRect();
    var r = btn.getBoundingClientRect();
    var cs = getComputedStyle(btn);
    var top = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
    return {
      head: [Math.round(hr.x), Math.round(hr.y), Math.round(hr.width), Math.round(hr.height)],
      btn: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      position: cs.position,
      display: cs.display,
      opacity: cs.opacity,
      inViewport: r.x >= 0 && r.right <= window.innerWidth && r.y >= 0 && r.bottom <= window.innerHeight,
      insideHead: r.right <= hr.right + 1 && r.left >= hr.x - 1,
      hasSize: r.width > 0 && r.height > 0,
      hit: top ? top.tagName + '.' + String(top.getAttribute('class') || '').split(' ')[0] : null,
      clickable: !!(top && (top === btn || btn.contains(top)))
    };
  })()`

  const failures = []
  for (const w of [1600, 1100, 900, 760, 620, 500]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: 'file:///' + htmlPath.replace(/\\/g, '/') })
    await sleep(600)
    const r = await send('Runtime.evaluate', { expression: probe, returnByValue: true })
    const v = r.result.value
    if (v.missing) { failures.push(w + 'px: 找不到 ' + v.missing); continue }
    const ok = v.inViewport && v.insideHead && v.hasSize && v.clickable && v.display !== 'none' && +v.opacity > 0.05
    console.log('  ' + String(w).padStart(4) + 'px  按钮 ' + JSON.stringify(v.btn) +
      '  position=' + v.position + '  在视口=' + v.inViewport + '  在标题行内=' + v.insideHead +
      '  可点=' + v.clickable + '  ' + (ok ? 'OK' : 'FAIL'))
    if (!ok) failures.push(w + 'px: ' + JSON.stringify(v))
  }

  assert.deepEqual(failures, [],
    '\u5c55\u5f00\u6309\u94ae\u5728\u771f\u5b9e\u6e32\u67d3\u4e2d\u4e0d\u53ef\u89c1 / \u4e0d\u53ef\u70b9\uff1a\n  ' + failures.join('\n  '))
  console.log('PASS: \u5c55\u5f00\u6309\u94ae\u5728 6 \u79cd\u5bbd\u5ea6\u7684\u771f\u5b9e\u6e32\u67d3\u4e2d\u90fd\u5728\u89c6\u53e3\u5185\u3001\u5728\u6807\u9898\u884c\u5185\u3001\u53ef\u70b9\u51fb')
} finally {
  try { ws && ws.close() } catch {}
  try { proc.kill() } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
  try { fs.rmSync(htmlPath, { force: true }) } catch {}
}
