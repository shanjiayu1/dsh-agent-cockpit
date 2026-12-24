# dsh-agent-cockpit

**DSH Agent Cockpit** 是面向 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) 的一体化多智能体贾维斯控制工作台插件，将 **中枢任务调度（hub）**、**脑图工作台与 JARVIS 3D 控制台（board）**、**分层项目记忆（memory）** 与 **目录作用域技能（skills）** 整合为单个零外部依赖插件包。

---

## 窗口展示

### JARVIS 3D 中枢调度控制台（`Ctrl+Shift+J`）
四层 3D 空间轨道（核内技能环 · 球壳记忆 · 一轨实时工具 · 二轨工作区与对话星点），支持多任务并发追踪、轨道间实时 `Agent · 模型` 标识、工具/技能/记忆联动点亮，以及记忆节点选中/悬停静止球壳交互：

![JARVIS 3D 中枢调度控制台（多任务实时运行）](./docs/images/jarvis-hud.jpg)

支持青蓝 / 粉紫 / 琥珀 / 赤红 4 套主题皮肤、透明壁纸联动与全量工作区/会话标签展示：

![JARVIS 3D 青蓝主题全量视图](./docs/images/jarvis-hud-blue.jpg)

### 工作台协同分栏视图
会话详情（修改节点时间线）+ JARVIS 3D 实时调度 + 底部快捷追问（支持原生 DSH / ACP 模型与推理强度切换）+ 右侧实时执行过程与回复详情：

![工作台协同分栏视图](./docs/images/workbench-split.jpg)

### 脑图工作台与记忆表层星轨图谱
按真实目录树自动排布的多工作区脑图与伴生会话卫星，以及以中枢全局记忆为核心的记忆表层星轨图谱（配合可选插件 `dsh-obsidian-panel`）：

| 脑图工作台视图 | 记忆表层星轨图谱 |
| :---: | :---: |
| ![脑图工作台视图](./docs/images/brain-map.jpg) | ![记忆表层星轨图谱](./docs/images/memory-star-graph.jpg) |

### 核心功能窗口
覆盖从任务创建、外部消息落卡确认、定时与已执行任务管理，到 AI 记忆提炼审核与会话节点回溯的完整工作流：

| 新建任务框（多 Agent / 立刻或定时 / 附件） | 落卡确认窗（入站归口 / 追加会话 / 自定义） |
| :---: | :---: |
| ![新建任务框](./docs/images/panel-new-task.png) | ![落卡确认窗](./docs/images/panel-drop-confirm.png) |

| 待执行 / 定时任务队列 | 已执行任务总览 |
| :---: | :---: |
| ![待执行任务](./docs/images/panel-pending-tasks.png) | ![已执行任务](./docs/images/panel-exec-tasks.png) |

| 待确认记忆审核（KEY 记忆建议） | 会话详情（修改节点时间线） |
| :---: | :---: |
| ![待确认记忆](./docs/images/panel-pending-memory.png) | ![会话详情](./docs/images/panel-session-detail.jpg) |

---

## 核心特性

- **开箱即用，单库单包**：安装单个插件即可同时获得脑图工作台、JARVIS 3D 控制台、任务中枢（SQLite）、分层项目记忆与 `.scoped-skills` 作用域技能发现。
  - **全新安装的示例中枢**：首次打开且尚未设置 `rootDir` 时，自动在 `<DSH_HOME>/agent-cockpit/示例中枢` 下创建「示例母工作区 → 示例工作区」（含 `README.md` 与 `示例任务卡.md`），立即直观展示母子工作区层级。已存在示例中枢时不会重复创建。
- **JARVIS 3D 中枢调度控制台**：
  - 核内技能环、118 节点满球均匀分布记忆球壳、一轨实时工具、二轨工作区及外围对话星点四层联动；
  - 运行中工作区在轨道间实时展示 `DSH · <模型名>`（标准模式）或 `<Agent> · <模型名>`（ACP 模式）；
  - 悬停或左键选中记忆节点及名称胶囊时，球壳自动刹停静止，支持一键在 Obsidian 或记忆表层图谱中定位；
  - 支持青蓝 / 粉紫 / 琥珀 / 赤红 4 套皮肤、滚轮缩放自适应标签字号、以及可选语音播报设置联动（配合 `dsh-plugin-tts`）。
- **单根工作目录与脑图两圈视图**：
  - 在 **DSH 设置 → 中枢工作台** 或脑图右上角齿轮菜单中设置「中枢根工作目录（`rootDir`）」。
  - `rootDir` 内的文件夹按真实目录树自动映射到脑图内圈主树；`rootDir` 外的散落工作区自动归入最外圈独立平级展示，并可随时通过开关隐藏/显示。
- **中枢智能归口与可视化任务编排**：
  - 结合 IDF 关键词召回、分段 `MEMORY.md` 索引与发件人绑定线索进行高精度任务归口；
  - 仅在收到带文件的任务时才自动建议新建工作区，并将附件直接放入新建工作区目录；
  - 落卡确认内置级联 **「自定义」** 选择器，可随时选择/新建目标工作区与目标会话；
  - 拖拽移动工作区/会话前弹出二次确认，支持同步迁移项目 KEY 记忆；
  - 支持新建任务、追问、定时任务与已执行任务右键「定时追问」，输入框支持 `/` 快捷指令与已安装技能菜单（自动区分原生 DSH 与 ACP 指令）。
- **分层记忆（可独立停用）与作用域技能**：
  - 支持全局记忆、项目日志与项目 KEY 记忆（子工作区自动继承母工作区 KEY），并支持 Obsidian 镜像同步；
  - 在 **DSH 设置 → 中枢工作台** 中可一键单独停用 **「内置记忆插件」**（即时卸载并在重启时完全跳过挂载），方便已安装其他记忆插件的新用户零冲突切换，不影响中枢、脑图与技能模块；
  - 附带独立 MCP Server（`packages/memory/mcp/memory-server.mjs`），可供外部 ACP/MCP 客户端共享同一份记忆库；
  - 支持工作区级 `.scoped-skills/` 隔离技能发现。
- **可选生态插件联动（均非强依赖）**：
  - `dsh-message-hub`（消息聚合）：本机微信 / 企业微信消息与文件自动入站落卡（通过 `superHubIngest` 契约对接，支持在「来源」页一键安装与 3 步向导初始化）；
  - `dsh-obsidian-panel`：记忆表层星轨图谱与 Obsidian 面板定位；
  - `dsh-plugin-tts`：任务状态与审批请求语音播报（可在贾维斯设置面板直接开关）。

---

## 环境要求

- **DeepSeek Harness (DSH)**：`>= 0.2.2-rc.3`（使用 `settings.section` 设置页分区 API）
- **Node.js**：`>= 22.5`（使用内置 `node:sqlite`）
- **平台兼容说明**：
  - **Windows**：完整支持（包括系统文件夹选择对话框）。
  - **macOS / Linux**：核心功能（脑图、JARVIS 3D、中枢调度、记忆、作用域技能、工作台内嵌子目录浏览与新建）均跨平台可用；设置页中「选择根目录」可直接手动输入路径（`pick-folder` 原生系统对话框目前仅实现 Windows PowerShell 版本）。

---

## 安装方式

### 方式一：通过 DSH 插件管理器 / npm 安装（推荐）

在 DSH 设置 → 插件管理中搜索 `dsh-agent-cockpit` 安装，或从 GitHub 仓库安装：

```bash
# 从 GitHub 安装到当前 DSH profile
npm install github:sssjjy/dsh-agent-cockpit
```

### 方式二：本地源码安装（开发 / 自定义）

```bash
git clone https://github.com/sssjjy/dsh-agent-cockpit.git
cd dsh-agent-cockpit
node scripts/install-cockpit.mjs --profile desktop --root-dir "/path/to/your/workspace-root"
```

安装完成后重启 DSH 客户端，在侧边栏打开 **工作台**，或在 **设置 → 中枢工作台** 中确认根目录与内置记忆插件开关。

---

## 目录结构

```text
dsh-agent-cockpit/
  index.js              # 统一宿主入口（config API + hub + board + 可选 memory + skills）
  client.js             # 统一客户端打包产物（DSH ModuleLoader 线格式）
  cordis.patch.yml      # 单包 profile bundle 补丁
  icon.svg              # 插件图标
  docs/
    images/             # README 窗口展示截图
  lib/
    config.js           # <DSH_HOME>/agent-cockpit/config.json 读写（rootDir / memoryEnabled / memoryLinkVault）
    cockpit-http.js     # /dsh-agent-cockpit/api/v1/{config,tools,list-subfolders,create-subfolder,pick-folder}
    two-ring.js         # 脑图两圈分组纯函数
  packages/
    hub/                # 中枢后端（SQLite 任务台账、工作区树、IDF 归口、定时调度、外部入站）
    board/              # 脑图工作台与 JARVIS 3D 前端（含 locale、tokens.css）
    memory/             # 个人整合记忆（含 MCP Server 与内置技能，可在设置页单独停用）
    skills/             # 目录作用域技能发现（.scoped-skills）
  scripts/
    build-client.mjs    # 合并打包 root client.js（含内置记忆前端按开关隔离加载）
    install-cockpit.mjs # 本地 profile 安装/回滚脚本
  test/                 # cockpit 配置、两圈与兼容契约测试
```

---

## 数据路径与兼容契约

- **本地数据目录**（卸载或升级插件不会删除用户数据）：
  - 配置文件：`<DSH_HOME>/agent-cockpit/config.json`（保存 `version`、`rootDir`，以及按需写入的 `memoryEnabled`、`memoryLinkVault`）
  - 任务中枢数据库：`<DSH_HOME>/dsh-super-hub/hub.sqlite`
  - 记忆库：`<DSH_HOME>/memories/`
- **HTTP 路由**：
  - `/dsh-agent-cockpit/api/v1/*`（配置、宿主工具目录与文件夹操作）
  - `/dsh-super-hub/api/v1/*`（任务中枢）
  - `/dsh-my-taskboard/*`（工作台辅助）
  - `/memory-evolve/*`（内置记忆管理；停用内置记忆插件后自动释放）
- **外部入站契约**：`superHubIngest`
- **前端显示开关**：最外圈独立项目显示开关 `showOthers` 仅存储在浏览器 `localStorage`（键名 `dtb-cockpit-show-others`），不写入宿主 `config.json`。
- **可选环境变量**：
  - `DSH_MEMORY_GRAPH_SYNC_SCRIPT`：指定外部脚本路径，在写入 `~/.dsh/memories` 时防抖触发自定义图谱同步。

---

## 拖拽与散落工作区规则

- 盘符根目录及不适合移动的散落工作区（跨盘、公共祖先为盘符根/用户主目录、只读/缺失、有任务运行、目标同名等）：拒绝物理移动并给出明确提示，物理目录与逻辑树均保持原状。
- 适合移动的文件夹：通过安全校验后允许搬进 `rootDir` 下的目标母工作区成为主树一部分，并可选择是否同步迁移项目 KEY 记忆。

---

## 开发与测试

修改 `packages/board/client.js` 后，请重新构建根目录 `client.js`：

```bash
npm run build:client
```

运行测试与守卫：

```bash
npm test                     # cockpit 配置 / 两圈 / ModuleLoader 契约测试
npm run test:board:lint      # board client.js ESLint 静态守卫
npm run test:skills          # skills 宿主契约与作用域隔离测试
npm run test:memory          # memory 单元测试
npm run test:hub             # hub 后端单元测试
```

---

## 许可协议与致谢

本项目基于 [MIT License](./LICENSE) 开源。

`packages/memory/` 模块基于开源项目 [csyangwen/dsh-memory-evolve](https://github.com/csyangwen/dsh-memory-evolve)（MIT License，`Copyright (c) 2026 dsh-external`）二次开发与整合，特此致谢并保留原许可证声明（详见 [packages/memory/LICENSE](./packages/memory/LICENSE) 与 [packages/memory/UPSTREAM.json](./packages/memory/UPSTREAM.json)）。
