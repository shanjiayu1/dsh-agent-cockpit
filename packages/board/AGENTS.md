# AGENTS.md — dsh-my-taskboard

给在这个仓库里干活的 agent 看的。**先读这一页再动手。**

## 跑测试

```bash
npm test              # 跑全部（99 个，含 lint）
npm run lint          # 只跑 lint
node test/run-all.mjs chain        # 只跑文件名含 chain 的（不含 lint）
node test/run-all.mjs --no-lint    # 全量但跳过 lint
npm run test:list     # 列出全部测试文件
```

**`npm test` 就是唯一验收标准**，改完必须跑。没有 git 仓库、没有远程 CI——
lint 和测试本来就是本地命令，跟 git 无关。

## 这个仓库是什么

DSH 工作台（脑图工作台 / 任务看板）前端插件。单个巨型文件 `client.js`（约 2 万行），
React 无 JSX（`h = React.createElement`），CSS 是 JS 数组 `var CSS = [...]`，无构建步骤。

---

## 规则表

每条规则都对应一类**真实发生过、且发生过不止一次**的错误。改代码前对照这张表。

| # | 规则 | 谁在守 |
|---|---|---|
| 1 | 改含中文的文件**只能**用 `edit` / `write` 工具。禁止 PowerShell `Get-Content`/`Set-Content`、`Out-File`、`>` 重定向往返读写。用 PowerShell 写文件必须 `[System.IO.File]::WriteAllText` + `UTF8Encoding($false)`。 | `test/encoding-integrity.mjs`（乱码行数只许变少） |
| 2 | 写 DSH 的 json 不许带 UTF-8 BOM，否则宿主 `JSON.parse` 抛 `Unexpected token '\ufeff'`，启动即崩。 | `test/encoding-integrity.mjs`（BOM 零容忍） |
| 3 | 改 CSS 数组后必须保证大括号配平。多一个 `}` 会让**它之后的所有规则静默失效**，表现是「改了无数次代码界面毫无变化」。 | `test/css-integrity.mjs` |
| 4 | 「元素看不见」这类问题**不能只靠读源码断言**证明。必须用 `test/chain-toggle-rendered.mjs` 那种真实 Chrome 渲染 + 量几何的方式。 | `test/chain-toggle-rendered.mjs` |
| 5 | 布局里凡是「靠内容宽度决定位置」的元素都是隐患：父级 `overflow-x:hidden` 会把它裁掉。固定位置用绝对定位钉在锚点上。 | `test/brain-chain-scroll.mjs` |
| 6 | 网格容器必须有确定的 `width`/`height`，列宽用 `minmax()`。裸百分比 + `container-type:inline-size` 会形成循环，算出天文数字。 | `test/workbench-grid-guard.mjs` |
| 7 | React 里 `useState` 只能在顶层解构一次，**禁止**在子渲染函数里重复 `var` 同名状态变量。 | `test/brain-render-smoke.mjs` + `test/lint.mjs`（`no-redeclare`） |
| 8 | `client.js` 与另一工程目录是 **junction 同一份文件**。并行会话整文件写回会吃掉别人的改动。改之前先读，只做定点 `edit`。 | 无自动护栏（靠这条纪律） |
| 9 | 每次改动都要在 `BRAIN-UI-CHANGES.md` 顶部加一节，并升 `package.json` 的 `version`。 | `test/release-sync.mjs`（版本三方一致 + client.js 指纹） |
| 10 | 不许引用未声明的变量、不许重复声明、不许对象重复键。**语法合法但运行时会崩或静默覆盖**——读源码的断言抓不到。 | `test/lint.mjs`（ESLint `no-undef` / `no-redeclare` / `no-dupe-keys` / `no-unreachable`） |

### 规则 10 的由来

1.0.2 第一次接 ESLint 就抓出 3 个真会崩的 bug：`hubIngress` 引用组件作用域的
`ingressModel`（每提交一次需求就 ReferenceError）、`LOCAL_PARENT_KEY` 从没定义过、
`brainPermissionBusy` 被 `useState` 声明两次。**98 个测试全都没抓到**，因为
这些写法语法合法、字符串也对得上，只有作用域分析才看得见。

lint 只开这四条规则，不开风格规则：文件 2 万行，风格规则会刷上万条噪声把真错误埋掉。

### 规则 8 为什么没有护栏

规则 8 是流程纪律，不是代码形态，静态检查抓不住：破坏发生在「另一个进程同时写同一个文件」，本仓库的测试看不到那一刻。只能靠自觉。

规则 9 原本也没有护栏（只在 key 记忆里写着「改完必须升版」），1.0.1 补上了：
`test/release-sync.mjs` 比对 `package.json` 版本、日志顶部版本、`client.js` 指纹三者，
**改了 client.js 不升版会直接红**。基线存在 `.release-stamp.json`，升版时它会跟着更新。

### 升版的正确顺序

1. 改 `client.js`；
2. 在 `BRAIN-UI-CHANGES.md` **顶部**加 `## x.y.z 标题` 一节；
3. 把 `package.json` 的 `version` 改成同一个号；
4. 更新 `.release-stamp.json` 的 `version` 和 `clientHash`（跑一次下面的命令）：

```bash
node -e "const fs=require('fs'),c=require('crypto');const h=c.createHash('sha256').update(fs.readFileSync('client.js','utf8')).digest('hex').slice(0,16);const v=JSON.parse(fs.readFileSync('package.json','utf8')).version;fs.writeFileSync('.release-stamp.json',JSON.stringify({version:v,clientHash:h},null,2)+'\n');console.log(v,h)"
```

5. `npm test` 全绿再交付。

---

## 已知的历史遗留问题（不要试图"修"）

`BRAIN-UI-CHANGES.md` 里有约 536 行乱码（`鎵惧埌銆屾敼浜嗗畬鍏ㄦ病鏁堟灉` 这种），<!-- mojibake-sample -->
是 0.37.x 时代被 GBK 往返写坏的中文。

**这些行不可逆**：原始字节已经丢失（行尾塌成 `?`）。试过整行 GBK→UTF-8 还原，
会把 129KB 文档压到 50KB，信息丢一半 —— 已回滚。

`test/encoding-integrity.mjs` 用 `MOJIBAKE_BASELINE` 把它冻结住了：
**只许变少，不许变多**。修好一部分就同步下调那个数字。

---

## 临时探针文件

排查问题时写的 `_probe_*.mjs` / `_probe_*.ps1` 是临时文件，**交付前删掉**。
`test/encoding-integrity.mjs` 会跳过它们，但别留在仓库里。

## 写 PowerShell 脚本的坑（本机特有）

- 系统代码页是 936（GBK），`powershell.exe` 会**按 GBK 读取 `.ps1` 文件**。
  所以 `.ps1` 里**不要写中文**，写了会被读成乱码并导致语法错误。
- 需要中文正则时，用 `[char]0x951B` 这样的码点构造，不要写字面量。
- 用 `pwsh -Command` 内联跑含中文/引号的 node 代码容易踩转义坑，
  **改用 `write` 工具写一个 `.mjs` 文件再 `node` 执行**。
- `new URL(import.meta.url).pathname` 会把中文路径百分号编码，
  必须用 `fileURLToPath(import.meta.url)`。

## DSH 动态记忆（非 DSH 工具按需读取）

- 本工作区演进口径与历史踩坑见 `~/.dsh/memories/projects/7ebd79ebf9ee/KEY.md`（母层 DSH插件 KEY 见 `~/.dsh/memories/projects/e6aab945b1ac/KEY.md`）；DSH 原生会话已自动注入，ACP / NTR 外部 Agent 优先通过 `dsh-memory` MCP（`memory_context` / `memory_search` / `memory_expand` / `memory_propose`）读写记忆，不要手工编辑 `KEY.md`。
