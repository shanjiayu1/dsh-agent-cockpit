# dsh-agent-cockpit

**DSH Agent Cockpit** 是面向 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) 的一体化多工作区工作台插件，将 **中枢任务调度（hub）**、**脑图工作台（board）**、**分层项目记忆（memory）** 与 **目录作用域技能（skills）** 整合为单个零外部依赖插件包。

## 核心特性

- **开箱即用，单库单包**：安装单个插件即可同时获得脑图工作台、任务中枢（SQLite）、分层项目记忆与 `.scoped-skills` 作用域技能发现。
  - **全新安装的示例中枢**：第一次打开时如果还没设置过 `rootDir`，会自动在 `<DSH_HOME>/agent-cockpit/示例中枢` 里建好「示例中枢 + 示例工作区」（含 `README.md` 和一张演示任务卡 `示例任务卡.md`），并把 `rootDir` 指到示例中枢——不配也能先看到脑图里有什么。已存在示例中枢时不会重复创建。
- **单根工作目录与脑图两圈视图**：
  - 在 **DSH 设置 → 中枢工作台** 或脑图右上角齿轮菜单中设置「中枢根工作目录（`rootDir`）」。
  - `rootDir` 内的文件夹按真实目录树自动映射到脑图内圈主树；`rootDir` 外的散落工作区自动归入最外圈独立平级展示，并可随时通过开关隐藏/显示。
- **可视化工作区与任务编排**：
  - 权重扇区自动排布与子脑图聚焦；
  - 工作台内嵌父目录浏览与一键新建子工作区；
  - 拖拽移动工作区/会话前弹出二次确认，并可勾选是否同步迁移项目 KEY 记忆；
  - 支持新建任务、追问、定时任务与已执行任务右键「定时追问」；
  - 新建/追问/定时输入框支持 `/` 快捷指令与已安装技能菜单（自动区分原生 DSH 指令与 ACP 模式指令）。
- **分层记忆与作用域技能**：
  - 支持全局记忆、项目日志与项目 KEY 记忆（子工作区自动继承母工作区 KEY）；
  - 附带独立 MCP Server（`packages/memory/mcp/memory-server.mjs`），可供外部 ACP/MCP 客户端共享同一份记忆库；
  - 支持工作区级 `.scoped-skills/` 隔离技能发现。
- **可选微信接入**：如需微信消息/语音自动落卡，可另行安装可选插件 `dsh-wechat`（通过 `superHubIngest` 契约对接，不强依赖）。

---

## 环境要求

- **DeepSeek Harness (DSH)**：`>= 0.2.2-rc.3`（使用 `settings.section` 设置页分区 API）
- **Node.js**：`>= 22.5`（使用内置 `node:sqlite`）
- **平台兼容说明**：
  - **Windows**：完整支持（包括系统文件夹选择对话框）。
  - **macOS / Linux**：核心功能（脑图、中枢调度、记忆、作用域技能、工作台内嵌子目录浏览与新建）均跨平台可用；设置页中「选择根目录」可直接手动输入路径（`pick-folder` 原生系统对话框目前仅实现 Windows PowerShell 版本）。

---

## 安装方式

### 方式一：通过 DSH 插件管理器 / npm 安装（推荐）

在 DSH 设置 → 插件管理中搜索 `dsh-agent-cockpit` 安装，或从 GitHub 仓库安装：

```bash
# 从 GitHub 安装到当前 DSH profile
npm install github:shanjiayu1/dsh-agent-cockpit
```

### 方式二：本地源码安装（开发 / 自定义）

```bash
git clone https://github.com/shanjiayu1/dsh-agent-cockpit.git
cd dsh-agent-cockpit
node scripts/install-cockpit.mjs --profile desktop --root-dir "/path/to/your/workspace-root"
```

安装完成后重启 DSH 客户端，在侧边栏打开 **工作台**，或在 **设置 → 中枢工作台** 中确认根目录配置。

---

## 目录结构

```text
dsh-agent-cockpit/
  index.js              # 统一宿主入口（config API + hub + board + memory + skills）
  client.js             # 统一客户端打包产物（DSH ModuleLoader 线格式）
  cordis.patch.yml      # 单包 profile bundle 补丁
  icon.svg              # 插件图标
  lib/
    config.js           # <DSH_HOME>/agent-cockpit/config.json 读写（仅 version + rootDir）
    cockpit-http.js     # /dsh-agent-cockpit/api/v1/{config,list-subfolders,create-subfolder,pick-folder}
    two-ring.js         # 脑图两圈分组纯函数
  packages/
    hub/                # 中枢后端（SQLite 任务台账、工作区树、定时调度、外部入站）
    board/              # 脑图工作台前端（含 locale、tokens.css）
    memory/             # 个人整合记忆（含 MCP Server 与内置技能）
    skills/             # 目录作用域技能发现（.scoped-skills）
  scripts/
    build-client.mjs    # 合并打包 root client.js
    install-cockpit.mjs # 本地 profile 安装/回滚脚本
  test/                 # cockpit 配置、两圈与兼容契约测试
```

---

## 数据路径与兼容契约

- **本地数据目录**（卸载或升级插件不会删除用户数据）：
  - 配置文件：`<DSH_HOME>/agent-cockpit/config.json`（仅存 `version` 与 `rootDir`）
  - 任务中枢数据库：`<DSH_HOME>/dsh-super-hub/hub.sqlite`
  - 记忆库：`<DSH_HOME>/memories/`
- **HTTP 路由**：
  - `/dsh-agent-cockpit/api/v1/*`（配置与目录操作）
  - `/dsh-super-hub/api/v1/*`（任务中枢）
  - `/dsh-my-taskboard/*`（工作台辅助）
  - `/memory-evolve/*`（记忆管理）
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
