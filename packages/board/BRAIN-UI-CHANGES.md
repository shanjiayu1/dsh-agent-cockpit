# 大脑页面 UI 更新 · 0.34.0

## 1.0.32 开源脱敏：清除硬编码个人路径、个人工作区 UUID 与示例占位文本

- 清除 `FULL_ACCESS_ROOTS` / `FULL_ACCESS_TITLES` / `FULL_ACCESS_IDS` 中的个人硬编码项（权限完全由 `workspace_nodes.default_permission` 数据驱动）。
- 替换身份卡与根目录设置的占位示例为通用占位路径，满足 GitHub 开源与 DSH 插件发布规范。

## 1.0.31 修复 `/` 菜单被新建/追问弹窗裁切，并补全普通会话全部已安装技能

- **彻底防裁切**：`renderSlashPopover` 改为通过 `createPortal(..., document.body)` 渲染并基于输入框 `getBoundingClientRect()` 使用 `position: fixed`（`z-index: 99999`）自适应向上/向下定位，彻底摆脱弹窗 `overflow` 裁切。
- **补全普通会话技能与指令**：原生模式 `/` 菜单并入 `SKILL_INDEX.available` 全部全局技能（`~/.agents/skills`、`~/.dsh/skills`）及当前工作区与祖先链可见的作用域技能（`.scoped-skills`），同时通过 `sessionsSvc.using` 持有会话拉取完整宿主命令列表；打开 `/` 时若技能列表为空自动触发 `refreshSkillCandidates()`。

## 1.0.30 追问/新建/定时追问框接入同款 `/` 快捷指令菜单，已执行右键新增「定时追问」

- **同款 `/` 快捷指令菜单**：在追问对话框、新建任务框、追问/编辑任务框输入 `/` 即可在输入框上方弹出快捷指令列表（支持关键字实时模糊过滤、`↑/↓` 导航、`Enter/Tab`/点击插入、`Esc` 关闭）。
- **原生与 ACP 指令自动区分**：原生 DSH 模式展示「添加 / 指令」分组并动态合并 `commandRemote.list(sessionId)`；ACP 模式自动读取所选 Agent 在 `dsh-ntr` `agent/catalog` 中缓存的 `commands`（无缓存时兜底常用 ACP 指令），切模式/切 Agent 实时切换不串台。
- **已执行任务右键新增「定时追问」**：`renderBrainDoneMenu` 新增「定时追问」菜单项，点击直接打开对应会话的定时追问框并默认预设 1 小时后。

## 1.0.29 新建子工作区改为工作台内嵌目录列表 + 命名新建（不再弹老式系统选择框）

- 后端新增 `POST /dsh-agent-cockpit/api/v1/list-subfolders`，返回当前目录下非隐藏子文件夹列表。
- 前端「新建子工作区」弹窗直接内嵌展示母目录已有子文件夹（标出已添加/未添加、一键点「添加」或点文件夹名钻进下级目录），底部直接输入名称回车「新建并添加」，彻底告别老式 Windows 浏览文件夹弹窗。

## 1.0.28 加固待执行定时任务删除（防内存映射缺失导致漏删）

- **根因**：`cancelScheduledCard` 此前硬依赖内存映射 `hubState.tasks[card.id]`，刚建卡或刷新/切插件后映射缺失时会静默退出不发 `/delete`；且后端 `deleteTask` 只认 `task_id` 不认 `legacy_card_id`。
- **修复**：后端 `deleteTask` 支持按 `task_id` 或 `legacy_card_id` 查找（未跑过继续真删，已执行继续软删）；前端 `cancelScheduledCard` 映射缺失时自动回退用 `card.taskId || card.id` 发起真删，失败时明确提示仍在定时队列中。

## 1.0.27 移动确认（含 KEY 记忆勾选）、母目录新建子工作区与脑图权重扇区排布

- **移动工作区/会话双确认 + KEY 记忆可选**：移动工作区确认框新增「同步迁移/保留本工作区 KEY 记忆」勾选（透传后端 `migrateMemory`）；拖拽会话改为先弹统一确认框并异步预演关联 KEY 记忆条数，勾选后一并迁移，点击确认才执行。
- **新建子工作区从母目录启动**：弹出锚定母工作区路径的创建框，支持直接输入名称在母目录下创建并登记（`/dsh-agent-cockpit/api/v1/create-subfolder`），或点击「从母目录选择文件夹…」直接从母工作区目录打开 Windows 选择器（`/dsh-agent-cockpit/api/v1/pick-folder`）。
- **脑图排布与科研子网优化**：`compactRadialScene` 升级为子树叶权重扇区分配 + 每层周长自适应撑大轨道半径 + 按 `createdAt` 稳定顺位追加排序，解决第 3 层 14 节点挤爆、跨扇区斜拉与新增节点乱跳问题。

## 1.0.26 修正 DSH 设置页槽位为 settings.section（兼容 v0.2.2-rc.3+）

- **根因**：DSH 自 `v0.2.2-rc.3` 起已移除旧的 `settings.plugins.tab` 槽位，改为统一通过 `settings.section` 注册设置页分区，且 `label` 须为函数 `() => string`。
- **修复**：将 `CockpitSettingsTab` 改为注册到 `settings.section`（`order: 35`，`label: () => '中枢工作台'`）。

## 1.0.25 补齐 DSH 设置页标签（settings.plugins.tab）并与脑图齿轮双向同步

- 新增 `CockpitSettingsTab` 注册到 `settings.plugins.tab`（标签名「中枢工作台」），支持在 DSH 主设置页直接配置中枢根工作目录与切换最外圈独立项目显示开关，并通过 `dsh-agent-cockpit:settings-change` 与脑图画布实时同步。

## 1.0.24 整合 dsh-agent-cockpit：脑图两圈布局、rootDir 设置与 dsh-wechat 缺省提醒

- **两圈布局与开关**：全展开主布局（`radialBrainScene`）与聚焦布局（`compactRadialScene`）按物理 `path` 是否在 `rootDir` 下自动分主树内圈与最外圈独立项目；齿轮面板新增「中枢根工作目录」配置（读写 `/dsh-agent-cockpit/api/v1/config`）与「最外圈独立项目」显示开关（`showOthers`，唯一真源 `localStorage`）。
- **首次引导与拖拽健壮性**：首次加载探测 `needsOnboarding` 自动引导设置根目录；散落工作区移动被拒绝时明确提示「物理与逻辑均保持原状」，不提供拖拽仅改逻辑层级退路。
- **可选插件提示**：进入来源页、绑定信息来源、落卡确认时探测 `/wechat/subscriptions`，未安装 `dsh-wechat` 时给出友好提示且不阻塞主流程。

## 1.0.23 修复追问框按卡片状态误拦未归档会话（改为按宿主会话归档判定）

- **根因**：`session-6fd663` 的主卡 `20994974` 此前已从手机端软删除（`deleted_at > 0`），定时追问卡 `17c01994` 在执行后标为 `done`。即使 `findCardBySession` 优先找活跃卡，只要投影里只有 `done` 卡，`submitBrainFollow` 仍会按 `state === 'done'` 把**宿主里未归档的活会话**拦死。
- **修复**：`submitBrainFollow` 改为只检查宿主会话是否真正归档（`archivedSet[brainPickSession]`）；未归档的会话允许直接投递追问（`hubSaveBrainFollow` 依然只在卡片 `running` 时留痕，不向 `done` 卡发 `append`）。

## 1.0.22 修复同一会话挂有已归档附属卡时追问框误报「这张卡已归档」

- **根因**：一个活着的对话（例如 `session-6fd663`）同时挂着主卡 `20994974`（`queued`）与已归档的定时追问卡 `17c01994`（`done`）。旧的 `findCardBySession` 直接返回扫描到的第一张匹配卡，一旦命中 `done` 卡，`submitBrainFollow` 就会把整个仍可正常对话的 ACP / 标准会话拦下并提示「这张卡已归档，不能再追问」。
- **修复**：`findCardBySession(sid)` 改为按优先级返回（`running` > 未归档活跃卡 > `done` 归档卡），避免附属追问卡归档后连坐锁死主对话的追问框。

## 1.0.21 修复中枢输入框确认归属后仍残留在「落卡确认」栏的问题

- **根因**：中枢输入框提交低置信度需求返回 `409`（`WORKSPACE_AMBIGUOUS` / `NO_PROJECTS`）时，后端已先往 `ingress_pending` 写入一条 `pending` 记录（例如 `pending_id: 114`）。用户在输入框下方点击候选确认归属时，`submitIngress` 清空了 `ingressPendingRef.current` 并重新 `POST /ingress` 完成落卡/追加，但未关闭对应的 `ingress_pending` 记录，导致已执行的任务仍停留在「落卡确认」栏。
- **修复**：`submitIngress` 在同一条需求重投并落卡/追加成功后，自动调用 `POST /ingress/pending/:id/dismiss`（中性关闭，不建重复卡、不计负面驳回）并同步刷新待确认条数与面板；同时将候选按钮 React `key` 改为 `projectId:taskId`，避免同工作区多候选键冲突。

## 1.0.20 修复会话详情「修改节点」右键分叉截到对话末尾的 bug

- **根因**：长对话的历史节点是由私有分页加载进 `turns` 的，而 `forkBrainTurn` 直接读 `eventSource.getSnapshot()`（只包含最新一页）。当所选早期节点 `atSeq` 不在最新页中时，`event.seq <= atSeq` 一个都不跳过，循环直接命中最新页里的 `turn/end`，导致任意早期节点点分叉都会截到整条对话最后一轮。此外，循环遇到下一条真实用户消息时未提前停止，缺 `turn/end` 时也会串轮。
- **修复**：构造 `turns` 时为每个节点记录其本轮末尾 `endSeq` 并随右键菜单传给 `forkBrainTurn`；`resolveCut` 等待 `reference.ready` 后先校验 `events` 中确实包含 `seq === atSeq`，否则直接使用 `turn.endSeq`（不再误扫最新页），扫描本轮 `turn/end` 时遇到下一条真实用户消息即止步。同步在 `test/brain-node-fork-menu.mjs` 补充两项回归测试。

## 1.0.19 放宽中枢需求提交的前端超时到 65 秒

- **中枢提交超时匹配后端**（`hubIngress`）：`hubFetch('/ingress', ...)` 之前未传 `timeoutMs`，沿用 15 秒默认超时，导致后端归口模型判定（60 秒超时 + 1.5 秒会话检索）稍慢时前端提前报错 `请求超时（15s）（TIMEOUT）`；现显式传 `timeoutMs: 65000` 与后端对齐。

## 1.0.18 调大子网图与子关系图谱的自适应缩放比例

- **脑图子网图**（`fitBrainViewForScene`）：无对话的工作区不再把空的外围对话轨道算进包围盒，留白收紧至 `28×24`，自适应缩放上限由 `2.6x` 提高到 `5.2x`，小画布与叶子工作区子网图能真正撑满视野。
- **记忆子关系图谱**（`mgFitTarget`）：去掉节点外圈虚增的空轨道与大留白，自适应边距收紧到画布短边 `6%`（`16~34px`），放大上限由 `2.4x` 提高到 `3.8x`。

## 1.0.17 进入子网图与子关系图谱自动自适应缩放

- **脑图子网图自适应缩放**：新增 `fitBrainViewForScene(scene)`，按当前子网图所有可见节点（含对话外围轨道）与对话卡片的包围盒自动计算最佳缩放比例（上限 `2.6x`）并居中；通过双击、顶部筛选器等进入/切换子网图时自动适配一次（返回总网回到 `100%` 居中），普通数据刷新不干扰用户手动平移缩放。
- **子关系图谱自适应缩放优化**：`mgFitTarget` 放宽小图放大上限（`1.35` → `2.4`）、按画布尺寸自适应边距并将外围 KEY 轨道及标签留白纳入包围盒计算，同时在切换轨道紧凑度或 KEY 显隐时自动平滑重算视野。

## 1.0.16 最底层工作区支持双击进入子网图

- 去掉脑图节点 `onDoubleClick` 里对无子工作区节点的 `if (!desc) return` 拦截：双击最底层（叶子）工作区也会将其聚焦到画布中心，仅展示该工作区与其外围对话轨道，再次双击即可返回上级工作区或总网。
- 无子节点时提示文案调整为「已进入「xxx」子网图（再次双击返回上级）」，并在 `test/brain-focus-map.mjs` 补充叶子工作区聚焦与双击不拦截护栏。

## 1.0.15 工作区详情补回「记忆图谱」按钮：打开工作台内当前工作区的记忆图谱

用户在脑图页自行加了 `MemoryStarGraph` 星轨图谱（工具栏按钮 + 图谱界面）。本轮按用户
要求在工作区详情把按钮补回来，但入口语义变了——**不再跳到 dsh-obsidian-panel**（那是
1.0.12 的错误做法，已回退），而是打开**本插件工作台内**的记忆图谱，并聚焦当前工作区。

- 「已确认记忆」旁并排加「记忆图谱」按钮（`dtb-brain-side-open-row` 两颗各占一半）。
- 新增 `openWorkspaceMemoryGraph(workspaceId)`：
  ① `focusBrainRoot(workspaceId)` 把图谱焦点钉到该工作区（focusBrainRoot 自带不动详情
  选中态、并持久化到 brainFocusMode）——图谱的 `focusRootNow` / `focusRootTitle` 由它派生，
  `mgFilterSubnet` 按标题匹配出「工作区 + 子工作区 + KEY 节点」子网；
  ② `setBrainMemoryGraph(true)` 打开工作台内图谱，并复用 toggle 的附带清理（关齿轮 / 输入框 / 背景菜单），
  只开不关。
- 图谱焦点机制（读源码确认）：`MemoryStarGraph` 接 `focusRootId`/`focusRootTitle`，内部
  `mgFilterSubnet(rawNodes, rawLinks, focusRootId, focusRootTitle)` 用 basename/title 匹配根节点；
  `wsLabel(id)` 给出工作区别名/标题作为 title。传工作区 id 给 focusBrainRoot 即可，
  不必自己拼 title。
- 护栏 `test/brain-ws-detail-layout.mjs` ②a 从「按钮不存在」改为「按钮存在 + 接线到
  openWorkspaceMemoryGraph + focusBrainRoot + setBrainMemoryGraph(true) + 无旧 Obsidian helper」。

## 1.0.14 回退：移除工作区详情的「Dsh Obsidian 关系图谱」按钮

用户要求「去掉这个按钮 回退」。完整撤销 1.0.12 / 1.0.13 的改动：

- 移除「已确认记忆」旁并排的「Dsh Obsidian 关系图谱」按钮，「已确认记忆」恢复为
  单颗整宽按钮；删除 `dtb-brain-side-open-row` / `dtb-brain-obsidian-btn` 相关 CSS。
- 删除 `openObsidianGraph()`、`OBSIDIAN_PANEL_KEY`、`OBSIDIAN_DSH_GRAPH_VIEW`
  及那段 localStorage + selectPanel 的跨插件打开逻辑。
- 护栏 `test/brain-ws-detail-layout.mjs` 的 ②a 从「断言按钮存在」改为「断言按钮不存在」，
  锁死它不再回来。

护栏：`test/brain-ws-detail-layout.mjs` 补了按钮接线、localStorage 键、selectPanel 与
panel key 的断言。

## 1.0.11 修复落卡确认重复启动导致任务残留「待执行栏」

- 修复 `resolvePendingRow()` 在服务端 `/ingress/pending/:id/confirm` 已成功自动启动任务（`result.launch.ok === true`）后仍二次调用 `launchCard()` 的竞态 Bug，消除误写 `launchError: 无法核实该会话当前的执行轮次` 导致正在执行/已执行的卡片又留在「待执行栏」的问题。
- 当待确认项在前端挂载了本地附件时，确认请求透传 `deferLaunch: true`，由前端将附件一并带入会话后启动，避免纯文本先跑掉导致附件丢失。

## 1.0.10 追问框支持推理强度调整 + ACP 模式切换 Agent 模型与推理强度

- **原生会话追问框新增推理强度选择器**（`.dtb-brain-follow-effort`）：按当前模型支持的档位列出推理强度，默认跟随会话投影的 `reasoningEffort`，改动立即通过 `session.selectModel` 生效并给回执（失败自动回滚）；切换模型后自动重置为新模型默认档位。
- **ACP 模式对话追问框支持切换模型与推理强度**：选中 ACP 会话时通过 `dsh-ntr` 的 `/acp` `session/chat-list` 读取绑定的 Agent、当前模型与推理强度并加载 `agent/catalog`，模型切换走 `session/chat-model-set`、推理强度切换走 `session/chat-effort-set`（选「默认」时清空），不触碰 DSH 原生模型，不污染全局默认设置。

## 1.0.9 透明玻璃风细节美化（滚动条、详情框边框、追问框与顶部控件）

- **统一细滚动条**：覆盖工作台所有可滚容器（会话详情、回复详情、任务/记忆浮层、运行步骤、最新要求、追问输入、代码块、表格等），收窄为 `6px` 透明轨道 + 柔和冰蓝白圆角滑块（悬停平滑提亮）。
- **详情两栏边框与玻璃层**：保持壁纸通透不糊底，理顺此前被 `!important` 压住的样式层，改为柔和均匀的微光冰白玻璃边与顶缘高光，减轻标题文字重影并柔化内部分隔线。
- **追问框一体化**：去掉内部输入框的独立边框与重背景消除“框套框”挤压感，取消聚焦错位 outline 交由外框微光环统一反馈，发送按钮升级为冰青玻璃主按钮，优化模型选择器圆角与高度。
- **顶部胶囊与交互细节**：搜索 / 子脑图 /「只看今天」胶囊统一为清透毛玻璃风格（告别硬编码霓虹青粗边）；拖拽分隔线常驻极轻居中微抓手（悬停拉长高亮）；修改节点链与回复区「最新要求」增加左侧强调引导线，左下角图标栏圆角对齐并给数字角标补齐外描边。

## 1.0.8 确认图标栏竖向排列 + 追问框模型选择器缩小并右置

- 左下角 5 枚确认图标按钮栏改为**竖向排列**（紧贴最左侧 `left: 10px`），追问框与展开浮层统一让开左侧图标栏（`left: 58px`），彻底消除重叠并为追问输入框多腾出 ~128px 宽度。
- 追问框底部的模型选择器收紧为小尺寸（高 `20px`、字号 `10.5px`、最大宽 `176px`）并右对齐置于追问框右下方。

## 1.0.7 左下角 5 个确认栏改造成极简图标按钮栏（带角标，点击展开）

- 将左下角 5 个文字入口（待确认记忆 / 待执行 / 已执行 / 落卡确认 / 待处理）收拢为一行 5 枚语义图标按钮（星芒 / 时钟 / 脉冲 / 收件箱 / 铃铛），总高度压缩至单行 40px，大幅释放左下角画布空间。
- 数量 `> 0` 时右上角显示紧凑数字角标（运行中为翠绿、待处理/待确认为琥珀橙），`0` 项柔和半透明；悬停显示完整中文分类与计数 tooltip，点击即展开/收起对应面板（含「待确认记忆」二次点击收起）。

## 1.0.6 对话标题保留可见分层高亮、底部横向胶囊状态栏、右上角图标区分

- **对话标题可见 + 分层高亮**：卫星弧对话标题在全览下不再隐藏（保持柔化可见 `opacity: 0.72`），悬停或选中所属工作区星球、单个对话、运行中对话或放大查看时立即高亮清晰显示（`opacity: 1` + 轻投影）。
- **左下角 5 条状态入口瘦身**：由纵向 5 行堆叠改为横向紧凑圆角胶囊栏（`border-radius: 999px`），`0` 项自动弱化、`> 0` 项高亮亮起橙色圆点徽标，同步贴合左下角弹出面板底边。
- **右上角图标语义区分**：中枢输入改为对话框图标、画布设置改为三滑杆调参图标、外观主题改为水晶棱镜 / 明暗半圆对比图标（彻底区分原有两个相同太阳图标），并补全清晰 tooltip。

## 1.0.5 视觉质感与交互打磨（词边界断行、卫星文字缩放显隐、双击进入子网图、通透毛玻璃可读性）

- **星球标签智能断行**：`fusionLabelLines` 与 `wrapLabel` 优先按 `-` / `_` / `/` / 空格及日期数字与中文边界断行，避免 `dsh-my-tas / kboard`、`dsh-person / al-memory` 等英文单词被腰斩。
- **卫星弧文字缩放感知显隐**：全览缩放下实际像素字号小于 6.2px 的非活跃卫星弧文字平滑隐藏（保留干净发光星环与悬停预览），滚轮放大后平滑淡入。
- **双击工作区星球进入子网图**：双击有子工作区的星球直接进入该工作区的子网图（已在当前子网图中心时再次双击返回上级或总网）；原收起/展开后续节点保留在右键菜单。
- **通透毛玻璃质感与遮挡修复**：回复详情展开时右上角统计胶囊自动柔和退场不再压住正文；在不遮盖底层壁纸的前提下增强毛玻璃顶边微光、次级标签可读性与正文微影、统计与时间等宽数字（`tabular-nums`）以及悬停微动效。

## 1.0.4 性能与稳定性优化（轮询泄漏、异步竞态、渲染提速与进程内探活）

- 修复 `createChildWorkspace` 误用 `setInterval(..., 1200)` 导致的永久轮询与闭包内存泄漏（改为 `setTimeout` + 卸载清理）。
- 修复 `loadExperienceKey` 异步竞态覆写与失败清空旧数据；修复 `hubLoad` 轮询与本地写入并发时的游标覆写；为 `hubFetch` / `memoryFetch` 补默认 15s 超时与 `signal` 透传。
- 抽离独立 `ElapsedTimer` 消除每秒触发整棵 `TaskBoard` 重渲染；给 `renderMarkdown` 与布局计算补 `useMemo`；拖拽/缩放接入 `rAF` 节流；`wheel` 与侧栏监听撤离全文档高频回流；后台轮询补 `document.hidden` 门控与防重入锁；补齐拖拽 `blur`/unmount 清理与 `brainChainTurns` LRU 上限。
- `index.js` 优先通过中枢进程内通道探活（免疫宿主 401 鉴权），修复跨列重卡 ID 校验与并发原子写盘，补齐 `test/host-routes.mjs` 并修复 `test/run-all.mjs` 排除 `_*.mjs` 开发脚本。

## 1.0.3 修复模型选择器空目录：改读宿主 remote.models.catalog()

### 问题

工作台模型下拉只剩「宿主默认」，选不了模型（中枢输入、新建任务弹窗、追问框共用这一份目录）。

### 根因

当前桌面宿主是 `@deepseek-ai/dsh 0.3.0-rc.2`：`remote.models.catalog()` 才是模型目录的公开接口，返回 `{ ok, value: { default, groups } }`；`remote.session` 只提供 `selectModel` / `page` 等会话操作。插件此前向 `remote.session.modelCatalog()` 取目录，该函数在新宿主上不存在，且插件 `inject` 没有声明 `remote.models`，因此 `modelGroups` 永远是空数组。

### 修法

- `inject` 补上 `remote.models`；`apply` 单独取 `modelCatalogSvc = ctx.remote.models`，不复用会话服务。
- `loadCatalogs` 先调用 `remote.models.catalog()`，仅在它没有可用的 Promise 时兜底旧 `remote.session.modelCatalog()`。
- 成功、拒绝、异常、服务缺失均保持原有失败标记，失败时不清空已有选项；不改模型值格式，不改宿主原生模型位。

### 回归

新增 `test/brain-model-catalog.mjs`：真跑 `loadCatalogs` 与 `renderIngressModelOptions`，锁住注入声明、取值入口、成功写入 groups/default、失败/异常不覆盖已有目录、渲染成 provider|model 选项。

另：基线跑 `npm test` 时 `brain-acp-pending.mjs` 已失败——本机 dsh-ntr 0.7.0 的 dispatch 没有 `permission/list`（工作台侧调用仍在），属外部插件版本不匹配，本次未改。

## 1.0.2 接上 lint：ESLint 抓出 3 个真实会崩的 bug

### 起因

上一版我说「没有 git，所以做不了 lint」——这是错的。lint 就是一条本地命令，
跟 git 毫无关系；git/CI 只是「远程自动触发器」。用户指出后补上。

### ESLint 抓到的真 bug（不是风格问题）

只开四条「会崩」的规则（`no-undef` / `no-redeclare` / `no-dupe-keys` /
`no-unreachable`），第一次跑就报 **17 个错误**，其中 3 类是**真的会让界面崩**：

**① `hubIngress` 引用未声明变量 → 每提交一次需求就 ReferenceError**

```js
// 修前（模块级函数，却引用组件作用域里的名字）
function hubIngress(text, projectId, targetTaskId, intent) {
  if (ingressModel && ingressModel.provider && ingressModel.model) { ... }
  if (ingressEffort) body.modelEffort = ingressEffort
}
```

`ingressModel` / `ingressEffort` 在组件里声明（9177 行），`hubIngress` 是模块级
函数，看不到它们。而 10470 行**真的会调它**——用户点「发送」就崩。
修法：把 model 作为第 5 个参数传进去。

**② `LOCAL_PARENT_KEY` 从没定义过 → 一进大脑页就 ReferenceError**

```js
var raw = localStorage.getItem(LOCAL_PARENT_KEY)   // 8337 行
```

查遍所有历史备份，这个常量**从来没有被定义过**。修法：补上
`LOCAL_PARENT_KEY = 'dsh.my-taskboard.brain.localParents.v1'`。

**③ `brainPermissionBusy` 被 `useState` 声明了两次 → 多占 hook 槽位 + 语义错**

第一次初值 `''`（存「正在改哪个 key」，`setBrainPermissionBusy(target.key)` 传字符串），
第二次被覆盖成 `false`。后者既多调一次 `useState`，又把字符串语义改错。已删第二次。

### 另外 5 处重复声明（同一作用域内 `var` 撞名）

`_brs`、`_bhs`、`_bab`、`sessionListRef`、`depth`、`m`——后一个静默覆盖前一个。
其中 `_brs` / `_bhs` / `_bab` 是**两个完全不同的 useState 共用一个变量名**，
语义已经错乱；`sessionListRef` 重复 `useRef` 会让 7350 行写入的值失效。
全部改名或删重复，ESLint 现在 **0 错误**。

### 新增 `npm run lint`

`test/lint.mjs`：优先用本地 eslint，没有才 `npx eslint@8`（不往 junction 目录里
装 `node_modules`，避免被宿主插件加载器扫描）。默认已并入 `npm test`，
也可以用 `node test/run-all.mjs --no-lint` 跳过。

只开四条规则，不开风格规则——这个文件 2 万行历史代码，风格规则会刷上万条噪声
把真错误埋掉。lint 在这里的职责是「找会崩的写法」。

### 反向验证

| 注入的错误 | lint 结果 |
|---|---|
| 改回 `if (ingressModel && ...)` | `4701:11 'ingressModel' is not defined` ✓ |
| 重复 `var _bhid = useState(...)` | `8266:11 '_bhid' is already defined` ✓ |
| 对象字面量重复键 `{ a: 1, a: 2 }` | `51:29 Duplicate key 'a'` ✓ |

### 为什么这些 98 个测试全都没抓到

因为测试是「读源码找字符串」，而这三处错误**语法合法、字符串对得上**：
`ingressModel` 这个名字在文件里确实存在（只是不在那个作用域），
`var` 重复声明更是合法 JS。只有作用域分析（lint）或真跑一遍（vm 渲染）才抓得到。

## 1.0.1 把重复犯的错变成护栏：统一测试入口 + 编码护栏 + 真实渲染护栏 + 规则表

这一版不改界面，改的是「下次还会不会再犯同样的错」。

### 问题

这个仓库没有 git、没有 CI、没有 lint，95 个测试全是「读 `client.js` 源码做字符串
断言」（2606 条断言里 1072 条属于这类）。由此反复出现三类错误，每类都不止一次：

1. **改含中文的文件被 PowerShell 写坏**。`BRAIN-UI-CHANGES.md` 里 476 行中文变成
   「鎵惧埌銆屾敼浜嗗畬鍏ㄦ病鏁堟灉」这类乱码；`client.js` 12 行中文串曾被写坏。<!-- mojibake-sample -->
2. **CSS 大括号多一个 `}`**，导致它之后的所有规则静默失效 —— 当年表现是
   「改了无数次代码，界面毫无变化」，而 `node --check` 和 44 个测试全都发现不了。
3. **「元素看不见」只能靠肉眼发现**。用户报「展开按钮看不到」报了 4 次，每次都因为
   字符串断言只能证明「CSS 里写了这条规则」，证明不了「元素真的看得见」。

### 改了什么

**① 统一测试入口 `test/run-all.mjs` + `npm test`**

以前跑测试只能靠会话里记着的一条 PowerShell 单行命令，仓库里没有任何可执行入口。
新来的 agent 看不到那条命令，就会只跑自己改到的那一个文件。现在：

```bash
npm test                      # 跑全部
node test/run-all.mjs chain   # 只跑文件名含 chain 的
npm run test:list             # 列出全部
```

**② `test/encoding-integrity.mjs`：乱码与 BOM 护栏**

- 全仓库零 BOM、零 U+FFFD（正则字面量 `/<FFFD>/` 与 `\uFFFD` 例外）；
- 乱码行数不得超过 `MOJIBAKE_BASELINE`（**只许变少，不许变多**）。

判据不是拍脑袋的字表：用「在干净源码中从不出现的字」建集合（1365 个候选），
要求一行命中 ≥3 个才算乱码行。实测对 `client.js` 等干净文件**零误报**。

**③ `test/chain-toggle-rendered.mjs`：真实 Chrome 渲染护栏**

不依赖 puppeteer/playwright，直接起 Chrome headless + CDP（Node 22 自带
`WebSocket`），把 CSS 数组和一份最小 DOM 丢进去，在 6 种宽度（1600/1100/900/
760/620/500）下量 `getBoundingClientRect` 和 `elementFromPoint`，断言按钮
**在视口内、在标题行内、尺寸不为 0、可点击**。

**④ `AGENTS.md`：规则表**

9 条规则，每条都标注「谁在守」。

**⑤ `test/release-sync.mjs`：版本同步护栏**

「改完必须升版 + 写变更日志」这条规则**早在 2026-11-29 就写在 key 记忆里**
（junction 条目：「每次改完在 BRAIN-UI-CHANGES.md 记版本并在 package.json 同步
升版，便于判断谁覆盖了谁」），但一直没有护栏。按 `/correct` 的口径——**规则在、
却没东西守，就是会重复犯的错**——补上。

三向比对：`package.json` 版本 = 变更日志顶部版本 = `client.js` 指纹基线
（存在 `.release-stamp.json`）。**改了 `client.js` 却没升版会直接红**。

### 反向验证（每个新护栏都证明过它能红）

| 护栏 | 注入的真实错误 | 结果 |
|---|---|---|
| `css-integrity` | 一条规则多一个 `}` | 报错「有 1 条 CSS 规则括号不配平」 ✓ |
| `encoding-integrity` | 注入 GBK 乱码 | 报错「新增了乱码」 ✓ |
| `encoding-integrity` | 给文件加 UTF-8 BOM | 报错「带 UTF-8 BOM」 ✓ |
| `chain-toggle-rendered` | `display:none` | 报错 ✓ |
| `chain-toggle-rendered` | `opacity:0` | 报错 ✓ |
| `chain-toggle-rendered` | `right:-9999px` 推出视口 | 报错 ✓ |
| `release-sync` | 改 `client.js` 但不升版 | 报错「内容变了，但 version 还是 1.0.1」 ✓ |

### 如实记录的局限

**把开关从绝对定位改回 flex 子项时，`chain-toggle-rendered` 仍然通过。**
因为旧缺陷真正的触发条件是「链内容把父级撑宽、面板 `overflow-x:hidden` 裁掉右侧」，
而 0.90.1 已经给 `.dtb-brain-chain` 加了 `width/max-width:100%`，简化 DOM 里复现不出
那个宽度失控。所以「为什么必须用绝对定位」由 `brain-chain-scroll` 的源码断言守，
「按钮到底看不看得见」由新护栏守，两者互补而非互相替代。

### 历史乱码不可逆（试过，已回滚）

尝试把 476 行乱码整行 GBK→UTF-8 还原，确实能还原出
「找到「改了完全没效果」的真凶」，但**文档从 129110 字节压到 49769 字节**，
信息丢一半（原始字节已丢失，行尾塌成 `?`）。已回滚，改为冻结基线。
另外清掉了 `test/brain-dismiss-card.mjs` 的 UTF-8 BOM。

## 0.97.0 信息来源：与技能同款，同行显示已绑定来源 + 行尾修改按钮

用户要求：「信息来源 需要按照 技能那样修改 绑定按钮 放在最后 同行显示已绑定来源」。

- 信息来源从「逐条卡片清单 + 块尾按钮」改成与「绑定技能」完全同款：
  同一个 `dtb-brain-alias-row` 里，**左边**显示已绑定来源文本
  （`名字（渠道 · 类型）`，多条用「、」连接），**右边**放「修改 / 绑定」按钮。
- `title` 里放完整清单（每条一行 `\n`），鼠标悬停可看全，避免长列表撑高面板。
- 空列表仍写明「未绑定：这个工作区目前不接收外部会话的消息。」。

护栏：`test/brain-ws-sources-detail.mjs` 的行为测试原来按「确切字符串节点」找
联系人名，改 join 后所有来源并进一个文本节点，所以新增 `hasText()` 按子串匹配；
静态断言也从「每条一个 div」改成「值与按钮同处 alias-row」。

## 0.96.0 权限 / 技能 / 信息来源：按钮统一放行尾

用户要求：「对话权限 技能 和信息来源 也仿照这个 把修改/绑定 按钮放在后面」。
把 0.95.0 名称/职责的「只读值在左、修改按钮在右」推广到剩下三块：

- **默认对话权限**：默认只读显示当前档位（`跟随母工作区（实际档）` 或具体档位），
  右侧「修改」按钮；点修改才出下拉框 + 取消。新增独立编辑态
  `brainPermissionEditing`，与名称/职责一样在 `brainPick` 变化时归零。
- **绑定技能**：值（本层绑定列表 / 未绑定说明）与「修改」按钮同一行；按钮仍走
  `openSkillEditor('workspace', …)`，文案统一为「修改」（原来是「选择技能 / 调整技能」）。
- **已绑信息来源**：清单在前，「修改 / 绑定」按钮统一放进 `dtb-brain-alias-row`
  行尾（原来是块末尾的整宽按钮），文案统一为「修改 / 绑定」。

护栏同步：`test/brain-ws-detail-layout.mjs` 与 `test/brain-ws-sources-detail.mjs`
里断言旧按钮文案（调整技能/选择技能、调整信息来源/绑定信息来源）的地方改为新文案，
并补了权限只读态的断言。预览页四屏标题与内容同步更新。

## 0.95.0 工作区名称与职责：默认只读 + 修改按钮

用户要求：「工作区名称和职责都只显示当前名称和职责，后边放一个修改按钮就可以了」。

- 名称与职责两块不再常驻输入框，默认显示**当前值**（只读 `span`），右侧一颗
  「修改」按钮；点修改才切到输入框（保存 / 取消 / 恢复原名；职责是保存 / 取消 / 清除）。
- 标题从「星球名称」改为「工作区名称」（用户口径；「星球名称」只是画布上的沿用说法）。
- 两个编辑态 `brainAliasEditing` / `brainIdentityEditing` **分开存**，改一个不会
  把另一个也展开；`brainPick` 变化时一起归零，避免 A 的输入框带到 B 的详情。
- 只读值允许换行（`white-space:normal; overflow-wrap:anywhere; text-align:left`），
  长职责不会撑破面板；`title` 保留全文。
- 输入框仍支持 Enter 保存 / Esc 取消。

注意：`saveBrainAlias` 是**真的重命名文件夹**（会话日志一起跟随），不是只改显示名；
保存前要意识到这一点。

护栏：`test/brain-ws-detail-layout.mjs` 补了只读态 + 修改按钮 + 编辑态独立的断言。
预览页新增「点修改后」一屏，共四屏。

## 0.94.0 工作区详情重新排版：只留八块，撤掉诊断类信息

### 要求

> 「工作区详情布局重新优化一下 只显示已确认记忆 工作区名称 工作区职责」
> 追问后确认要留的完整清单是：名称、目录路径、已确认记忆、星球名称、
> 工作区职责、默认对话权限、绑定技能、已绑信息来源；「需要选择按钮」=
> 技能与信息来源各给一颗按钮；排法是**全部平铺，只删多余块**。

### 撤掉的块

| 撤掉的 | 原来在哪 | 现在去哪 |
| --- | --- | --- |
| 待确认记忆按钮 | 详情顶部 | 只留工作台底部「待确认记忆」页签 |
| 记忆父工作区下拉 + 拖动说明 | 详情中部 | 画布上拖工作区球（松手先登记意图、确认后才提交） |
| 任务数 / 对话显隐 | 详情下部 | 右键菜单的隐藏/显示对话 |
| 解析来源 / 生效技能 | 详情末尾 | 撤掉；本层绑定看「绑定技能」一行 |

「目录状态」是唯一**有条件保留**的块，判据必须只看这个工作区自己：
`pickItem.status !== 'available'`、`pickItem.notice`、或注册表报错时才出现，
并带「重新定位文件夹」；「撤销层级调整」只在 `workspaceUndo.id === pickItem.id`
时给。文件夹丢了、身份冲突时没有这个入口就再也救不回来，所以它不能跟着
一起删；但也不能把全局的 `workspaceUndo` / `workspaceRegistryError` 直接当条件
——那会让每个健康工作区的详情都冒出一块「目录状态 · 已定位」。

### 新增的两颗按钮

- 绑定技能：`openSkillEditor('workspace', { workspaceId, title })`，与右键
  「选择技能」同一个弹窗；按钮文案随状态变（未绑定→选择技能，已绑定→调整技能）。
- 已绑信息来源：`openWsSources(pickItem.id, pickItem.title)`，原来只能从右键改。

### 条数不再等点击

「已确认记忆 · N」的 N 来自 `experienceKeyCounts`。原来详情里还有一颗
「待确认记忆」按钮，点它才会顺带读 KEY；现在详情只剩一个入口，若仍等点击，
每次打开工作区都先看到「…」。所以新增一个 `useEffect`：`brainPick` 变化时调
`loadExperienceKeyCount(brainPick)`——**只读条数，不写 `experienceKey`**。
不能复用 `loadExperienceKey`：那份正文属于 `experienceScope`，选中 A 时把 A 的
条目写进去，而展开区 scope 还是 B，就会出现「标题 B、条目 A」的错配。

顺带：详情里的「任务数」撤掉后，`renderBrain` 不再每帧调 `brainTaskCounts()`
（函数本身保留，护栏测试还在用）。

### 护栏

`test/brain-ws-detail-layout.mjs`：八块都在、顺序固定（身份 → 记忆 → 可改设置）、
撤掉的四块不能回来、两颗按钮的接线、目录异常仍可救援。
`test/brain-no-board-entry.mjs` 里原本断言「详情末尾是生效技能」的那条改成
「已绑信息来源 + 绑定技能仍在、解析来源与生效技能已撤」。

预览页：`test/_ws-detail-preview.html`（由 `test/_extract-ws-detail-css.cjs`
与 `test/_build-ws-detail-preview.cjs` 生成，样式直接从 client.js 抽，不手抄）。

## 0.90.2 修改节点的「展开」开关改成绝对定位，彻底不再被挤走

### 问题

> 「会话详情的展开按钮还是看不到」
> 「我发现只有我展开上方的插件栏时 才能看到这个按钮 修复」

这是第 4 次报同一个症状。前几次分别修了「数据时序导致 turns 变短」
（0.90.0 的 `chainSeen`）和「节点行 nowrap 把链撑宽、面板横向裁掉右侧」
（0.90.1 的 `min-width:0`），但都没根治——用户这句「展开上方插件栏才看得到」
才是真正的线索：**面板一变宽它就出现**，说明按钮一直在，只是被推到可视区之外。

### 根因

开关是标题行里的 **flex 子项**，排在计数文字之后：

```
[ 修改节点 · N 步 · 已收起 M 条 ................ ] [展开]
```

它能不能被看见，取决于这一行实际有多宽、以及父级有没有横向裁切。
标题行宽度 = 链宽 = 面板内容宽，而面板 `.dtb-brain-side-session` 是
`overflow-x:hidden`。于是任何一处宽度失控都会把它挤出可视区：

- 节点行 `white-space:nowrap` 把链的 min-content 撑大（0.90.1 已修主路径）；
- 桌面端面板较窄、又有插件栏占位时，标题行右侧留白不够；
- 只要面板变宽（用户展开插件栏），留白回来，按钮就又出现了。

**位置不该由内容宽度决定**——这才是要修的东西。

### 改了什么

开关从「flex 子项」改成「绝对定位钉在标题行右端」：

```css
.dtb-brain-side-session .dtb-brain-chain>.dtb-brain-chain-head{
  position:relative; min-width:0;   /* 定位锚点 */
}
.dtb-brain-chain-head-text{
  flex:1; min-width:0; padding-right:46px;   /* 给开关预留位置，不重叠 */
}
.dtb-brain-chain-toggle{
  position:absolute; right:0; top:50%; transform:translateY(-50%); z-index:2;
}
```

同时修掉一处会让锚点失效的旧规则：原来
`.dtb-brain-chain>.dtb-brain-side-label{position:static}` 会把 `chain-head`
一起按回 `static`（它同时带 `dtb-brain-side-label` 类），已改成
`:not(.dtb-brain-chain-head)`，并补一条 `.dtb-brain-chain-head{position:relative}`。

现在开关的位置只由标题行决定，**与链内容多宽、节点文字多长完全无关**。

### 实测（真实 Web GUI，CDP，读 getBoundingClientRect + elementFromPoint）

| 视口宽 | 面板宽 | 标题行 | 开关 | position | 在标题行内 | 命中测试 |
|---|---|---|---|---|---|---|
| 1600 | 502 | [299,289,464,20] | [727,290,36,18] | absolute | ✅ | ✅ BUTTON |
| 1100 | 312 | [299,264,274,20] | [537,265,36,18] | absolute | ✅ | ✅ BUTTON |
| 900 | 321 | [75,264,283,20] | [322,265,36,18] | absolute | ✅ | ✅ BUTTON |
| 760 | 289 | [19,264,251,20] | [234,265,36,18] | absolute | ✅ | ✅ BUTTON |
| 620 | 236 | [19,294,198,20] | [181,295,36,18] | absolute | ✅ | ✅ BUTTON |
| 500 | 200 | [19,294,162,20] | [145,295,36,18] | absolute | ✅ | ✅ BUTTON |

六种宽度全部 `inViewport: true`、`insideHead: true`、`clickable: true`。
点击验证：展开前 6 个节点 → 点击 → **139 个节点**，按钮文案变「收起」。

## 0.91.0 任务框（待执行 / 已执行 / 落卡确认 / 待处理）与「待确认记忆」统一厚度

### 问题

> 「减少透明玻璃主题下 任务框的透明度 让待执行 已执行等任务框的透明度与待确认记忆框一致」

透明玻璃主题下，左边那几块任务框（`.dtb-brain-cards`）几乎全透，右边「待确认记忆」
（`.dtb-experience`）却是实心的，两块明显不是一种材质。

### 实测数据（真实 GUI，读 computedStyle）

| 面板 | 改前 `background-color` | 改前 `backdrop-filter` |
|---|---|---|
| 待确认记忆 | `color(srgb .023 .070 .109 / **0.405**)` | `blur(22px) saturate(1.1)` |
| 待执行 / 已执行 / 落卡确认 / 待处理 | `rgba(4,14,22,**0.07**)` | **`none`** |

根因：两栏和任务框都吃基础玻璃 `--dtb-glass-tint`（alpha **0.07**）+ `--dtb-glass-blur: none`，
而「待确认记忆」在 0.65 左右那版单独写死了一条覆盖
（`backdrop-filter:blur(22px) saturate(1.1)` + `color-mix(… 30%, rgba(6,18,28,.55))`），
任务框没跟上，于是差了一个数量级。

### 改了什么

**把「待确认记忆」那套厚玻璃抽成两个变量**（定义在 `.dtb-brain` 上，和清玻璃并列）：

```
--dtb-glass-dense-tint: color-mix(in srgb, var(--dtb-glass-tint) 30%, rgba(6,18,28,.55))
--dtb-glass-dense-blur: blur(22px) saturate(1.1)
```

- `.dtb-experience`（待确认记忆）改吃这两个变量；
- `.dtb-brain-cards`（待执行 / 已执行 / 落卡确认 / 待处理）新增一条规则，吃**同一组**
  变量——模糊与底色都不再各写一份；
- 删掉原来那条硬编码 `blur(22px) saturate(1.1)` 的覆盖，避免两处分叉。

### 实测（真实 Web GUI，无头 Chrome + CDP，1600×1000）

改后五个面板的 computedStyle **完全一致**：

| 面板 | `background-color` | `backdrop-filter` |
|---|---|---|
| 待确认记忆 | `color(srgb .023 .070 .109 / 0.405)` | `blur(22px) saturate(1.1)` |
| 待执行 | 同上 | 同上 |
| 已执行 | 同上 | 同上 |
| 落卡确认 | 同上 | 同上 |
| 待处理 | 同上 | 同上 |

**纸面主题（手机 App 主题）不受影响**：点主题按钮切到 `dtb-theme-app` 后，两块仍是
`rgb(255,255,255)` + `backdrop-filter: none`——那条规则带 `!important` 且优先级更高，
厚玻璃只在透明玻璃主题下生效。

测试 85 / 85 通过（`brain-cards-glass` 已补断言：两边必须引用同一组变量，
且不允许再出现散落的硬编码 `blur(22px) saturate(1.1)`）。

## 0.90.0 修改节点链缓存：切会话 / 切页面不再重读，展开按钮不再时有时无

### 用户报的两个现象，其实是同一个根因

> 「为啥每次切换会话都要重新读取修改节点 切换页面再回来工作台页面也是 怎么优化」
> 「展开按钮时有时无」

会话详情里那段 effect 的依赖是 `[view, brainReplySessionId]`。每换一条会话、或者
从别的页面切回工作台（宿主会把整块看板卸载再挂回来），effect 都会：

1. `setBrainReply({ ... turns: [] })` 先把 turns 清空；
2. 重新 `retain` 会话、重新订阅事件；
3. `loadHistory()` 从头按 200 条一页地往回翻，一直翻到 `hasMore` 为 false。

所以用户看到的是「修改节点一直在重新读取」。而展开按钮的渲染条件是
`turns.length > 6`——历史还没翻完的那段时间里 turns 很短，按钮就**消失了**，翻完
再出现。这就是「时有时无」。0.75.2 里「计数文字不会把开关挤到看不见」的约定没错，
但没人管到「读的过程中 turns 还没长起来」。

### 改了什么

**① 按会话缓存已读到的修改节点链**（`brainTurnCache`，模块级，最多留 12 条会话）

- `read()` 每次把 `{ messages, beforeSeq, hasMore, prompt, reply, turns, process, seenTurns }`
  写回缓存；
- effect 进来先看缓存：命中就**直接按上次的结果画面板**，不再先清空；
- `historyMessages / historyBeforeSeq / historyHasMore` 也从缓存接着用，只从断点往前
  补，不从头发一遍；`hasMore` 已经是 false 时连一次分页都不发。

**② 展开按钮的显隐改成「这条会话读到过的最大节点数」**（`brainChainTurns` / `seenTurns`）

- `read()` 里维护 `seenTurns = max(见过的最大值, turns.length)`；
- 渲染时 `chainSeen = Math.max(turns.length, selectedReply.seenTurns || 0)`，
  按钮按 `chainSeen > 6` 出；
- 这样即使某次重读让 turns 短暂变短，按钮也不会闪一下消失再出现。

### 实测（真实 Web GUI，无头 Chrome + CDP，1600×1000）

- 首次选中「任务看板 · 运行中」：`修改节点 · 135 步 · 已收起 129 条`，按钮「展开」可见。
- 切到「记忆整理」再切回来：每 150ms 采样 14 次，**全部**是 `展开 / 6 行`，
  135 步一秒都没掉过——切会话不再重读。
- 切到「费用」再切回「工作台」：采样 16 次同样全程稳定。
- 全量测试 84 / 84 通过（含 `brain-chain-scroll`、`brain-reply-history`、`brain-reply-selection`）。

## 0.89.0 工作区右键加「删除工作区」（移除登记，不是归档）

### 为什么之前没有

工作区球右键一直只有「归档工作区」——那是**只改显示**、随时能恢复的动作。真正的
「删除工作区」从来没做过，所以菜单里找不到。

### 现在的入口与语义

工作区球右键菜单，「归档工作区」下面新增一项红色的 **删除工作区**（排在新
建子工作区之前）。语义和宿主原生右键菜单完全一致：

- **只移除工作区登记**：从列表和脑图上消失，文件夹、会话日志、记忆文件全部保留；
- 它的对话回到「未分组」，随时能继续对话；
- 它的子工作区不受影响，会变成顶层；
- 中枢身份（记忆 / 任务）不在这里删——重新添加同一目录会认回原来的身份。

### 为什么要弹确认框

删除比归档更进一步，且宿主没有回收站，所以按项目既有约定（破坏性动作二次确认）
走同一套 `.dtb-brain-rename-layer` 弹层：

- 标题写明是哪个工作区、哪条路径；
- 说清「文件夹、会话日志和记忆全部保留」「N 个对话回到未分组」「N 个子工作区变顶层」；
- 额外指路：想以后还能一眼找回来，用「归档工作区」更合适；
- 失败时错误写回框里、按钮解锁、**不关框也不谎报成功**。

### 实现要点

- `deleteWorkspaceService()`：优先 `workspacesSvc.delete`，退回 `uiWorkspace.workspaces.delete`
  （两者是同一个宿主 `IWorkspaces` 控制器，`workspaces` 服务的 `delete()` 就是
  `ClientWorkspaceModel.delete` → `remote.delete({workspaceId})`）。
- `brainWorkspaceDeleteScope()`：影响面 = 该工作区账本里的 sessionIds + cwd 归属
  落在它名下的会话，与归档用的是同一套归属判定。
- 成功后只做**本地配套清理**：清 `brainArchives[ws]` / `brainCollapsed[ws]` /
  `brainHiddenSessions[ws]`，并把 `brainPick`、`brainPickSession` 指向它时收掉；
  **绝不**调用 `archiveSession` 或去删记忆——会话一个都没动。
- 新增 `.dtb-btn.danger` 样式（红色描边 + 悬停淡红底），此前只有 `.primary`。

### 实测

`test/brain-workspace-delete.mjs`（新增）在 vm 里跑真实函数：菜单项存在且带 danger、
顺序在归档之后、中枢菜单里不出现；弹框阶段零删除；确认后 `delete` 只调一次、
本地状态全部清干净、提示里报出「2 个对话已回到未分组」；失败留在框里、不报成功；
服务不可用时不弹框只提示；没有子工作区/没有对话的单个工作区也能删。

84 个测试全部通过。

## 0.85.0 设计台的插件栏入口：按脑图上选中的会话打开

- 真机现象：在脑图上选一条对话，点插件栏的「设计台」，右栏开出来的设计台并不是
  这条会话的（运行提示也不出现），必须先进原项目页面才行。
- 根因：右栏只在「主栏显示某条会话」时才挂载那条会话；工作台把看板画成浮层，
  从脑图点对话只改选中态，主栏并没有切过去。所以右栏挂的还是上一次那条会话，
  设计台也就连错了。
- 改法：新增 `__DSH_TASKBOARD_OPEN_DESIGN__` 这个 bridge（与 explorer / meeting
  两条同一写法），按 `brainPickSession` 走 `openNodeFiles({design:true})`：
  先 `openSession(id, {keepBoard:true})` 把右栏挂到这条会话，等 `mounted`
  对上了再 `openTab('design-studio')`，看板不收起。
- `dsh-design-link` 的插件栏入口优先调这个 bridge；没有它时退回旧路径。

## 0.79.0 脑图页不再占宿主主栏（Ctrl+Alt+B 在脑图页失效的根因修复）

- 真机现象：在脑图页按 Ctrl+Alt+B 打开右侧栏经常毫无反应，点一次图标 /「文件」
  之后又能用。
- 根因是两层叠加：
  1. 桌面端（Electron）把**所有已登记快捷键**在主进程 `before-input-event` 里
     `preventDefault` 后经 IPC 派发，页面收不到 keydown —— 插件在 window 捕获
     阶段抢键在桌面端根本不触发（只在浏览器版成立，而浏览器版宿主的默认键是
     Ctrl+Shift+B）。真正跑的是宿主命令 `sidebar.right.toggle`；
  2. 宿主 `ui-sidebar-right` 的 `show()` 在 `activePanelId !== null`（插件 main
     面板占着主栏）时把右侧栏的 mounted 会话置成 undefined，于是
     `commandTarget` 返回 undefined、命令 resolve 成 blocked —— 按键被吃掉、
     界面什么都不做。
- 修法：**脑图页不再停留在宿主主栏上**。面板一被激活就退回「会话 + 看板浮层」
  模式：先挂好 `boardNativeSession`，再用 `ctx.layout.selectPanel(null)` 把主栏
  还给会话（会话不在主视图时用 `uiWorkspace.openSession` 显式打开），看板继续
  以常驻浮层盖在上面。右侧栏因此始终挂着会话，宿主的 Ctrl+Alt+B 一直可用。
- 兜底：一个会话都没有时先让宿主 `startSession()` 开一个，接上后再挂看板；
  宿主 150 ms 内没把主栏切回来时也会强制让位，避免右侧栏一直停在「没有会话」。
- 只有用户切到**别的**面板才清 `boardNativeSession`；自己的面板正在退出，不能
  先把看板挂着的会话清掉。
- `test/brain-panel-exit.mjs` 守住这些不变量（源码契约 + apply 取 layout）。

## 0.78.0 会话树重新并入（曾被并行改动整文件覆盖）

- 2026-11-29 15:16–15:36 另一次改动（快捷键 / 侧栏 kind）整文件写回 `client.js`，
  把 0.76.0 的侧栏会话树整块冲掉了。本次把 0.76.0 的改动按顺序重放到新代码上：
  组件、`sessionTreeModel` 纯函数、`.dtb-st-*` 样式、`sidebar.workspaces`
  （priority -1）注册、收展持久化键、双击改名 / 置顶 / 归档 / 添加工作区全部回来，
  快捷键与侧栏 kind 的改动原样保留。
- 只有一份实现：`SessionTreeBrowser`、`sessionTreeModel` 各一处，
  `sidebar.workspaces` 只注册一次，`.dtb-st-*` 只有一组。

## 0.76.0 侧栏会话列表改成和脑图一致的树

- 左侧「工作区 / 会话」区不再是「一工作区一平铺」：现在是**和脑图同一棵树**
  ——母工作区 → 子工作区 → 会话，逐级收展。父子关系取自中枢
  `workspaces.json` 的 `parentWorkspaceId`（就是用户在脑图里拖出来的记忆继承链）；
  中枢还没登记的新工作区按路径包含推断，挂到最近的已登记母区下。
- 每个工作区行：折叠箭头 + 标题 + 会话/子区计数；有会话在跑时行首亮绿点，
  行尾「＋」直接在该工作区新建会话。
- 会话行：状态点 + 标题 + 相对时间 + 置顶（☆/★）/ 归档按钮。点标题走原生
  `openSession` 打开（不是另起一套导航）；**双击标题改名**（回车保存 / Esc 取消，
  走宿主的会话改名接口，看板卡片与脑图标题会一起变）；归档走
  `uiWorkspace.archiveSession`，正在跑的会话由宿主先问再停；已归档的行留在
  列表里淡显、不可点。
- 顶部一行：区块名「工作区 · 会话总数」（点它整块收起，收起后保留搜索）/ 搜索框
  （命中工作区名就整支放行，命中会话名则只留命中的分支并自动展开祖先链）/
  添加工作区（选目录后登记并展开）/「＋」新建会话。原生那块有的入口不弄丢。
- 收展状态按工作区 id 存在本地（`dsh.my-taskboard.sessions.open.v1`），刷新后保持。
- 实现方式：以 `priority:-1` 占住 `sidebar.workspaces` 这一格（数值最小者渲染）。
  原生注册项仍然存活，本插件卸载或抛错时宿主会自动退回原生列表，不会留下空栏。
- 窄栏（56px）放不下树，只留一个「展开侧栏」按钮。

### 测试

- `test/session-tree.mjs`：树的层级/深度/计数、会话归属优先级（宿主索引 > cwd
  最长路径包含）、路径推断父级、搜索展开与过滤、归档分组、孤儿兜底、收展持久化，
  以及源码契约（priority:-1 占位、类名前缀、非模态不写 role="dialog"）。
- `test/session-tree-render.mjs`：真渲染一遍，守注册口径 + 三层树/运行中/归档/
  孤儿/窄栏/空数据，防「模板里引用了不存在的变量」这类只在真机上才炸的问题。

## 0.75.3 去掉修改节点链里的收起提示行

- 折叠后链里不再插「⋯ 中间还有 N 条修改节点，点右上『展开』查看」这一行；
  收起多少条只由标题行「· 已收起 N 条」交代，节点列表直接就是节点。
- 相应删掉 `.dtb-brain-chain-more` 样式与测试断言（不再有第二处说明）。

### 测试

- `test/brain-chain-scroll.mjs`：改为断言链里不再出现提示行 / 提示文案。

## 0.75.2 折叠开关收进标题行末尾，文案只留「展开 / 收起」

- 开关从单独一行搬到「修改节点 · N 步 · 已收起 M 条」这行的**末尾**，
  高度 18px、字号 10px（比普通按钮小一号），文字只写「展开」/「收起」。
- 计数文字自己占剩余宽度、超长省略，不会把开关挤到看不见；按钮名细节
  （展开整条链 / 收起只看初始 + 最新 5 条）放到悬停提示里。
- 标题行因此少占一行高度，短链的会话详情更贴近内容。

### 测试

- `test/brain-chain-scroll.mjs`：断言开关在标题行内、文案只有两种、尺寸变小。

## 0.75.1 修改节点超过 6 条先折起中间

- 默认可见范围 = **初始节点 + 最新 5 条修改**（共 6 条）。超过 6 条时中间节点折起：
  标题写「已收起 N 条」，链里插一行「⋯ 中间还有 N 条修改节点」。
- 链上新增「展开全部 N 条」按钮；展开后变成「收起，只看初始 + 最新 5 条」。
- 展开状态按会话记（`brainChainExpandedId`），切到别的会话自然回到折叠态；
  行索引始终是**原链下标**，点击选中 / 高亮不会因为折叠错位。
- 折叠只发生在渲染层：中枢与历史一条不少，`brainChainRows(turns, expanded)`
  纯函数负责取行（6 条以内原样返回，展开态也原样返回）。

### 测试

- `test/brain-chain-scroll.mjs`：新增 6 / 7 / 12 条与展开态的纯函数断言，
  以及「已收起 N 条」、展开按钮、中间提示行的 UI 断言。

## 0.75.0 会话详情可切同工作区对话、整块可滚；定时任务按层级选工作区

### 1. 会话详情标题右侧「选择」

- 标题行拆成 `.dtb-brain-side-titlebar`：标题左、**选择**按钮右；点开列出
  **同一工作区**的其他对话（运行中优先、最近活动在前，带相对时间）。
- 过滤与脑图对话卫星同一套：subagent、空白未注册、已归档都不算；当前对话不在列表里。
- 点一条就 `setBrainPickSession` 切过去，回复详情自动跟过去；点画布 / 别处自动收起。
- 工作区标题找不到（当前子脑图或「只看今天」把它过滤了）时从完整网络回退，
  不再显示成「未归属已登记工作区」。

### 2. 会话详情整块滚动 + 滚轮进度条

- 以前：面板 `overflow:hidden`，内容超出上限就靠渲染层少画修改节点，底部「回到该会话」
  会被裁掉——用户看不到也滚不到（「内容显示不全」）。
- 现在：面板高度仍由 `--dtb-detail-cap` 封顶，**超出部分自己滚**；修改节点链不再单独
  开滚动面（`max-height:none`、全部节点按自然高度排），要求块也不再单独限高。
- 右侧画一条 9px 的滚动进度条（`::-webkit-scrollbar` + `scrollbar-color`），
  玻璃上也能看清当前位置；滚轮落在要求或节点上都能一路翻到底部按钮。
- 回复详情（`.dtb-brain-replybox-body`）用同一套滚动条配色，两块面板观感一致。

### 3. 「待执行任务」面板加「＋ 添加定时任务」

- 面板头部有独立按钮，打开新建任务弹窗时**已是定时模式**（默认一小时后），
  不用再去右键工作区绕一圈；默认落当前选中 / 会话所属 / 最近活跃工作区。

### 4. 任务弹窗：工作区按层级展开

- 新增「工作区」行：点开是一棵**层级树**，默认只露母工作区，点 `▸` 才出下一层，
  当前选中项的祖先链自动展开——不再把所有子工作区平铺几十行。
- 行内缩进按深度、有子区时右侧标数量；点名字选中并收起，点箭头只展开不选中。
- 编辑已有任务时工作区只读（创建后不可改）；新建任务没选工作区会被拦住。

### 测试

- 新增 `test/brain-detail-select-and-ws-tree.mjs`：层级树（折叠 / 逐层展开 / 选中项
  祖先链 / 环数据兜底）+ 选择按钮与同工作区过滤 + 面板入口。
- 改 `test/brain-chain-scroll.mjs`、`test/brain-dock-fixed.mjs`、
  `test/workbench-long-text-composer.mjs`：口径从「面板不滚」改为「整块滚 + 进度条」。
- `test/brain-render-smoke.mjs` 增加真渲染：打开「选择」清单与任务弹窗工作区树
  不许抛异常（防止闭包引用错位整页崩）。
- `test/_shot.mjs` 增加 `SWITCH` / `NEWTASK` / `CARDS` 三个截图开关，便于目视核对。

## 0.69.0 回复详情显示运行过程；修「已中断」漏标与误标

### 1. 脑图回复详情：像项目页一样显示运行过程

- 运行中不再只显示「该节点还没有回复」：回复正文位置出现跑马灯式的**运行过程**——
  思考、读取、运行命令、写入、网页、子代理……工具分类与详情字段（命令 / 路径 /
  查询词 / URL）沿用项目页 `process-activity` 的同一套口径；标题写明「运行中」和已用时。
- **正式回复一出现，整块运行过程立刻隐藏**：durable 的 assistant 文本、或流式阶段的
  `text-delta` 都算正式回复；正文接上之后只剩回复本身。
- 选更早的修改节点时只看那一轮，不会把最新一轮的过程搬过来。
- 中断 / 崩溃的那一轮没有正式回复，过程保留下来当诊断，标题写「已中断」并给出原因；
  步骤行区分进行中（脉冲点）/ 完成 / 失败。
- 步骤列表自己滚动（最多 240px），只在用户本来就在底部附近时追新，不抢滚动条；
  回复正文也按同样规则跟随流式文本。

### 2. 「已执行任务」的中断标记

真机对照（Electron Local Storage 里的标记 + 会话归档）证实两类问题：

1. **误标**：探测在 `turn/end(completed)` 落盘前读到「上一轮的旧失败」，又用
   `Date.now()` 写标记，于是刚跑成功的执行被标成「已中断」；一次误判后没有重试，永远挂着。
2. **漏标**：打开面板只补探前 12 条、按看板列顺序取，最近跑的额度耗尽任务常常排在后面
   探不到；而且只在「打开面板」那一下探，unknown 不重试。

改法：

- 标记时间 = **失败事件自己的时间**（`turn/end` / 末条事件），并写入原因；
  早于本轮开始时间的失败一律不算到本轮头上。
- 判定分四态：`completed` / `waiting` / `interrupted` / `unknown`。
  - `waiting`（项目页提问 / 权限确认 / `approval/asked`）既不标中断也不清标记；
  - `blocked`（等人）与 `max-tokens`（已产出、被截断）不再算中断；
  - 只有 `error` / `aborted` / `interrupted` 才算。
- `unknown` 在 1.5s / 5s 后重试；标记之后复核一次，若已正常收尾自动撤销（收掉竞态误标）。
- 面板补探改为**按执行时间从新到旧、最多 24 条**，候选覆盖卡片 + ACP/原生运行记录 +
  已标记会话；面板开着时跟着会话元数据继续复核，同一个执行只探一次。
- 手动终止写入原因「被手动终止」，悬停提示优先显示探测到的 provider 文案（如 429 额度不足）。

### 测试

- 新增 `test/brain-reply-process.mjs`：真实事件形状 → 步骤流 / 正式回复边界 / 隐藏时机 /
  中断诊断 / 更早节点不串过程。
- 重写 `test/brain-interrupt-probe.mjs`：失败时间作用域、waiting / blocked / max-tokens、
  unknown 重试、面板补探覆盖与标记可回收。

## 0.67.0 中枢右键菜单只留「今天没跑过的工作区」开关

按用户要求把中枢球右键菜单精简到只剩一项：

| 菜单项 | 处置 |
|---|---|
| 中枢输入（内嵌输入框 + 模型 / 新建工作区 / 来源 / 归档 / 文件） | **删除**——工具栏已有独立按钮（0.65.0） |
| 收起全部工作区 / 展开全部工作区 | **删除**——双击中枢球即可 |
| 隐藏 / 显示今天没跑过的工作区 | **保留**（唯一条目，下方保留「今天跑过 N / 共 M 个工作区」计数） |
| 外观设置在齿轮里 | **删除**——纯提示行，点完只是弹个 notice |

顺带修掉两处：

1. `.dtb-menu-sub`（那行「今天跑过 N / 共 M」）之前**根本没有 CSS 规则**，一直是靠继承在显示；现在补了真实样式，和 `.dtb-menu-label` 同一套小号灰字、省略号截断。
2. `openBrainCoreMenu` 的菜单尺寸从 `420x430`（那是给内嵌输入框留的）改成 `260x132`，右键点靠近屏幕右下角时不再被过早地往左上推。

### 实测

用真实 `renderBrainCoreMenu()` 在沙箱里渲染、Chrome 无头截图确认：菜单里只有一个按钮，宽约 160px，两态分别是「隐藏今天没跑过的工作区」/「显示今天没跑过的工作区」，下方计数行正常。

```
未开启态  1 个按钮：隐藏今天没跑过的工作区   今天跑过 5 / 共 32 个工作区
已开启态  1 个按钮：显示今天没跑过的工作区   今天跑过 5 / 共 32 个工作区
```

护栏 `test/brain-core-menu-actions.mjs` 重写：断言菜单里**只有一个 button**、`收起全部工作区`/`展开全部工作区`/`外观设置在齿轮里`/`中枢输入` 全部不得出现、菜单里不许再有 `dtb-core-menu-composer` 输入框容器；位置夹取的期望值同步改为 260/132。

65 个测试全部通过。

`BRAIN-UI-CHANGES.md` 同时被整体转成纯 UTF-8——此前该文件里混着大量 GBK 字节，`read` 工具直接报 invalid UTF-8，只能靠 PowerShell 乱码阅读。

## 0.65.0 长文本不再挤占版面；「中枢输入」搬到工具栏

### 1. 要求文本特别多时的显示问题

用无头浏览器复现（30 段长要求），实测到两处溢出：

| 位置 | 修复前 | 修复后 |
|---|---|---|
| 会话详情「最新要求」 | `max-height: min(240px, 35vh)`，把「修改节点」挤到 **y=-365**（完全看不见） | `min(132px, 22vh)` + 内部滚动 |
| 回复详情「最新要求」 | **完全没有高度上限**，「最新回复」被顶到 **y=847**（几乎出屏） | `min(160px, 26vh)` + 内部滚动 |

根因：`.dtb-brain-prompt` 有三条规则各自设 `max-height`（72px / 90px / min(240px,35vh)）互相覆盖，实际生效的是最大的那条；而 `.dtb-brain-replybox-prompt` 一条上限都没有。

改法：两块都改成「像素级上限 + `overflow-y:auto` + `overscroll-behavior:contain`」，并统一到同一个值，不再让多处规则打架。实测节点块回到 `y=257`、回复块回到 `y=352`，都可见。

### 2. 「中枢输入」有了独立按钮

原来只能「右键中枢球 → 菜单里找输入框」。现在工具栏上多了一个按钮（齿轮左边，图标是三横线），点一下就在原位展开输入面板：

- 面板复用现有 `renderBrainComposer()`，模型选择、附件、新建工作区、来源都在
- 浮在脑图区右上角工具栏下方（和齿轮面板同一套定位与玻璃）
- 与齿轮互斥：开输入面板自动关齿轮，反之亦然

### 实测

```
会话详情要求块   494x132   maxH=132px  overflowY=auto
回复详情要求块  832x176   maxH=160px  overflowY=auto
修改节点块      494x62    @y=257      （不再被挤走）
最新回复         y=352     可见
中枢输入面板    445x120   @(76,396)   display=flex
```

新增护栏 `test/workbench-long-text-composer.mjs`：两块要求文本都必须有像素级上限且可滚动（上限 ≤160/200px）、中枢输入按钮必须在齿轮之前、点击必须互斥关闭齿轮、面板必须复用既有组件且默认隐藏。

65 个测试全部通过。

## 0.37.95 修好「回复详情黑框 + 会话详情拖不动」（网格尺寸循环）

### 这次真的在浏览器里量了

用 Chrome 无头渲染真实两栏结构，实测暴露出两个真问题：

```
gridCols = 26582px 200px            ← 左列 26582px！
.dtb-brain-side     38x255 @(1,-135)  ← 左栏只有 38px，还跑到视口外
.dtb-brain-replybox 200x899 @(9,1)    ← 右栏被挤到左边，只有 200px 宽
side.maxHeight = min(300px, 100% - 152px)  ← 高度被锁死
```

### 根因：容器宽度循环计算

`.dtb-brain` 带 `container-type: inline-size`，**它的宽度取决于内容**；而 grid 子元素用的是裸百分比（`var(--dtb-side-w) 1fr`），百分比又依赖容器宽度 —— 形成循环，浏览器算出 `26582px` 这种天文数字。

尺寸一旦异常，`@container (max-width:840px)` 的窄屏规则就被触发，把会话详情的高度锁成 `min(300px, 100% - 152px)` —— 这就是「拖不动、高度不变」的原因。右栏被挤到 200px 宽、且背景规则失效，看起来就是黑框。

### 修法

```css
.dtb-brain.has-detail,.dtb-brain.has-reply{
  display:grid;
  width:100%; height:100%;          /* ← 容器尺寸必须确定，不能靠内容撑 */
  grid-template-columns:minmax(200px,var(--dtb-side-w,38%)) minmax(0,1fr);  /* ← 用 minmax 防空/防发散 */
  grid-template-rows:calc(var(--dtb-detail-h,46%) - 6px) minmax(0,1fr);
  grid-template-areas:"detail reply" "map reply";
}
```

同时把 `.dtb-brain-side.dtb-brain-side-session` 的 `max-height` 强制为 `none !important`，彻底断开窄屏封顶。

### 修复后实测（同一浏览器）

```
gridCols = 532px 862px              ? 正常
会话详情  532x408  @(0,1)           ? 左上格
脑图      694x485  @(0,415)         ? 左下格
回复详情  862x899  @(536,1)         ? 右列跨两行
side.maxHeight = none               ? 不再封顶，可随分隔线拖高
side.bgColor   = rgba(10,26,38,0.3) ? 半透明
reply.bgColor  = rgba(10,26,38,0.3) ? 与左栏完全一致，不再是黑框
```

### 新增护栏 `test/workbench-grid-guard.mjs`

- 网格容器必须有确定的 `width/height`（否则循环）
- 列宽/行高必须用 `minmax()`（裸百分比会发散）
- 会话详情 `max-height` 必须 `none`
- 两栏玻璃规则必须完全一致（防止一边黑框）
- 脑图必须在 `map` 格
- CSS 括号配平

46 个测试全部通过。

## 0.37.94 鎵惧埌銆屾敼浜嗗畬鍏ㄦ病鏁堟灉銆嶇殑鐪熷嚩锛欳SS 閲屼竴涓浣欑殑鍙虫嫭鍙?
### 鐪熸鐨勫師鍥?
鎴戣繖鍑犺疆鏀逛簡 CSS 鍗存鏃犲彉鍖栵紝涓嶆槸鏀归敊浜嗗湴鏂癸紝鑰屾槸**鏁翠釜 CSS 浠庝腑闂磋捣灏卞け鏁堜簡**銆?
`client.js` 閲屾湁涓€鏉¤鍒欏浜嗕竴涓?`}`锛?
```css
@container(max-width:1200px){.dtb-brain>.dtb-brain-composer{width:min(760px,calc(100% - 40px))}}
                                                                                        鈫?澶氬嚭鐨勫彸鎷彿
.dtb-brain>.dtb-brain-composer{top:166px}}
```

娴忚鍣ㄨВ鏋愬埌澶氫綑鐨勯偅涓?`}` 鍚庯紝**瀹冧箣鍚庣殑鍏ㄩ儴瑙勫垯閮借涓㈠純**銆傝€屾垜鐨勭幓鐠冦€佺綉鏍笺€佸垎闅旂嚎鏍峰紡鍏ㄩ兘鎺掑湪杩欐潯涔嬪悗 鈥斺€?鎵€浠ユ棤璁烘€庝箞鏀癸紝鐣岄潰涓婇兘涓嶄細鏈変换浣曞彉鍖栥€?
`node --check` 鍙鏌?JS 璇硶锛屾煡涓嶅嚭 CSS 瀛楃涓查噷鐨勬嫭鍙烽棶棰橈紱44 涓祴璇曚篃閮藉湪鍋氬瓧绗︿覆鏂█锛屽悓鏍锋煡涓嶅嚭鏉ャ€傝繖灏辨槸杩炵画鍥涜疆銆屾敼瀹屾病鏁堟灉銆嶇殑鏍规湰鍘熷洜銆?
宸插垹闄ゅ浣欑殑鍙虫嫭鍙凤紝楠岃瘉 `depth = 0`锛孋SS 鎭㈠瀹屾暣銆?
### 新增护栏 `test/css-integrity.mjs`

这类问题必须单独守，否则以后还会踩：

1. **姣忔潯 CSS 瑙勫垯鑷韩鎷彿閰嶅钩** 鈥斺€?绮剧‘瀹氫綅鍒扮鍑犳潯銆佸樊鍑犱釜鎷彿
2. **整体合并后配平，且不出现多余的右括号**
3. **鍏抽敭瑙勫垯蹇呴』瀛樺湪浜庡悎骞剁粨鏋滀腑**锛氫袱鏍忕幓鐠冦€佸崐閫忔槑搴曡壊銆佹ā绯娿€佺綉鏍煎竷灞€銆佽剳鍥?grid-area

閿欒淇℃伅浼氱洿鎺ユ寚鍑恒€岀 729 鏉?{ 3 } 4銆嶏紝涓€鐪煎畾浣嶃€?
### 顺带完成的三项（现在才真正生效）

**鈶?涓ゆ爮鐜荤拑涓€鑷淬€佸崐閫忔槑**

鍘熸潵鐢?`:is(.dtb-brain-replybox,.dtb-brain-side)` 鍚堝苟鍐欙紝瀹為檯琚竴鏉℃洿鏃╃殑鏃ц鍒欐媺骞筹紱鐜板湪**鎷嗘垚涓ゆ潯鐙珛瑙勫垯鍚勮嚜鏄惧紡澹版槑**锛屽眰鍙犳ā鎷熺‘璁や袱鏍忔渶缁堣儗鏅畬鍏ㄤ竴鑷达細

- 搴曡壊 `rgba(10,26,38,.30)`锛?0% 鍗婇€忔槑锛?- 妯＄硦 `blur(24px) saturate(1.4)`
- 杈规 `rgba(150,205,235,.28)` + 鍐呴珮鍏?
**鈶?浼氳瘽璇︽儏鍙嫋鍔ㄥ姞楂?*

缃戞牸琛岄珮 `calc(var(--dtb-detail-h) - 6px) / 1fr`锛宻plit-a 涓婁笅鎷栨敼 `--dtb-detail-h`锛宍max-height: none` 涓嶅啀灏侀《銆?
**鈶?鑴戝浘涓嶅啀琚崰浣嶅潡鎸′綇**

鐨偆搴曡‖浠庛€屼笌鑴戝浘鍚屽崰 `grid-area: map`銆嶆敼涓?`position: absolute` 绮剧‘瑕嗙洊宸︽爮涓嬪崐閮紝涓嶅弬涓庣綉鏍笺€佷笉鎸＄偣鍑汇€?
### 本次验证方式

涓嶅啀鍙湅婧愮爜瀛楃涓诧紝鑰屾槸**鎶?CSS 鏁扮粍鐪熸姹傚€笺€佹嫾鎺ャ€侀€愭潯瑙ｆ瀽**锛?
```
鉁?CSS 鎷彿閰嶅钩 depth=0
鉁?涓ゆ爮鑳屾櫙瀹屽叏涓€鑷?鉁?搴曡壊 30% 鍗婇€忔槑 / 妯＄硦 24px
鉁?鎷栧姩 split-a 鏀?--dtb-detail-h
鉁?搴曡‖缁濆瀹氫綅銆佷笉鍗犵綉鏍?鉁?鑴戝浘鐙珛缃戞牸椤?```

45 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.93 涓夋鏀瑰姩涓轰粈涔堟病鏁堟灉鈥斺€旀壘鍒颁簡鐪熸鐢熸晥鐨勯偅鏉¤鍒?
### 鏍瑰洜锛氫竴鐩存敼鐨勮鍒欒瑕嗙洊浜?
CSS 閲屾湁涓€鏉℃帓鍦?*鏈€鍚?*銆佸苟涓斿甫 `!important` 鐨勮鍒欙細

```css
.dtb-brain :is(.dtb-brain-replybox,.dtb-brain-side,.dtb-brain-composer,.dtb-brain-follow){
  background: var(--brain-glass-bg) !important;
  backdrop-filter: blur(18px) saturate(125%) !important;
  ...
}
```

瀹冨悓鏃朵綔鐢ㄤ簬涓ゆ爮锛屼綅缃湪鏂囦欢鏈熬 鈥斺€?**鎴戜箣鍓嶆敼鐨勯偅浜?`background` 鍏ㄩ儴琚畠瑕嗙洊浜?*锛屾墍浠ャ€屽畬鍏ㄦ病鏁堟灉銆嶃€?
现在直接改这一条：

```css
.dtb-brain :is(.dtb-brain-replybox,.dtb-brain-side){
  background: linear-gradient(...), rgba(10,26,38,.30) !important;   /* 閫忔槑搴?30% */
  backdrop-filter: blur(24px) saturate(1.4) !important;              /* 模糊 24px */
  border: 1px solid rgba(150,205,235,.28) !important;
}
```

涓ゆ爮鐜板湪鍏辩敤**鍚屼竴鏉¤鍒?*锛屼笉浼氬啀鍑虹幇銆屼竴杈规湁鐜荤拑銆佷竴杈圭函榛戙€嶏紱杈撳叆妗嗭紙composer / follow锛夊崟鐙媶鍑烘潵淇濇寔鍘熸牱锛屼笉琚浼ゃ€?
### 鈶?浼氳瘽璇︽儏鎷栦笉楂?
split-a 杩欐潯鍒嗛殧绾跨幇鍦ㄨ皟鐨勬槸**楂樺害**锛屼絾瀹冪殑鍙屽嚮琛屼负鍜屾彁绀烘枃妗堣繕鍐欑潃銆岃皟鏁村搴︺€佹仮澶?38%銆嶏紝鑰屼笖鎷栧姩鏃舵敼鐨勫彉閲忎竴搴︽槸瀹藉害鍙橀噺銆?
宸蹭慨姝ｄ负锛歚涓婁笅鎷栧姩璋冩暣銆屼細璇濊鎯呫€嶉珮搴︼紱鍙屽嚮鎭㈠ 46%`锛屾嫋鍔ㄦ敼 `--dtb-detail-h`銆?
鍙﹀鍒嗛殧绾垮師鏈?`background: transparent`锛堝彧鏈?hover 鎵嶄寒锛夆€斺€?*绛変簬鐪嬩笉瑙併€佷篃灏变笉鐭ラ亾鑳芥嫋**銆傜幇鍦ㄩ粯璁ゅ氨鏈変竴鏉″彲瑙佺殑缁嗙嚎锛坔over 鏃堕珮浜級锛宍z-index` 浠?13 鎻愬埌 30锛岄珮浜庝袱鏍忕殑 9锛屼繚璇佹嫋寰楀埌銆?
### 鈶?鑴戝浘琚€屽崰浣嶅潡銆嶆尅浣?
鐨偆搴曡‖ `.dtb-brain-skin-layer` 鍜岃剳鍥?*鍚屾椂鍗犵敤浜?`grid-area: map`**锛岃€屽簳琛槸 `position: relative` 鐨勬櫘閫氭祦鍏冪礌锛屼細鐪熷疄鍗犳嵁缃戞牸浣嶇疆锛屾妸鑴戝浘鎸ゆ帀銆?
宸叉敼涓?*瀹屽叏鑴辩缃戞牸**锛岀敤鍙橀噺绮剧‘瑕嗙洊宸︽爮涓嬪崐閮細

```css
position: absolute;
left: 0;
top: calc(var(--dtb-detail-h,46%));
width: var(--dtb-side-w,38%);
bottom: 0;
pointer-events: none;
```

涓嶅崰浣嶃€佷笉鎸＄偣鍑汇€?
### 浜や粯鍓嶉€愰」楠岃瘉锛堝叏閮?鉁擄級

| 椤?| 缁撴灉 |
|---|---|
| 涓ゆ爮鍏辩敤鍚屼竴鏉＄幓鐠冭鍒?| 鉁?甯?`!important` |
| 搴曡壊鍗婇€忔槑 | 鉁?`.30` |
| 鑳屾櫙妯＄硦 | 鉁?`24px` |
| 缃戞牸琛岄珮鐢?`--dtb-detail-h` 鎺у埗 | 鉁?|
| 浼氳瘽璇︽儏鏃犲浐瀹氶珮搴︿笂闄?| 鉁?|
| split-a 涓婁笅鎷栥€佹敼楂樺害 | 鉁?|
| 搴曡‖缁濆瀹氫綅銆佷笉鍗犵綉鏍?| 鉁?|
| 鑴戝浘鐙珛缃戞牸椤?| 鉁?|
| 鍒嗛殧绾块粯璁ゅ彲瑙併€佸眰绾?30 | 鉁?|

44 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.92 会话详情可拖高、脑图铺满左栏、两栏真半透明玻璃

### 1. 浼氳瘽璇︽儏娌℃湁璺熺潃杈规鍚戜笅鎷?
`dtb-brain-side-session` 鏈変竴鏉″啓姝荤殑楂樺害涓婇檺锛?
```css
max-height: min(600px, calc(100% - 40px))   /* 鈫?鎷栧埌鍐嶅ぇ涔熻鍗′綇 */
```

宸叉敼涓?`max-height: none`銆傜幇鍦ㄩ珮搴﹀畬鍏ㄧ敱缃戞牸琛岄珮 `calc(var(--dtb-detail-h) - 6px)` 鍐冲畾锛屽悜涓嬫嫋鍒嗛殧绾垮氨鑳藉姞楂樸€佺湅鍒版洿澶氬唴瀹广€?
### 2. 缂╁皬鐗堣剳鍥惧彸渚ф湁涓€鍧楃┖鐧?
鐨偆搴曡‖ `.dtb-brain-skin-layer` 杩樺湪鐢?*鏃х殑銆屼笁鏍忓苟鎺掋€嶅畾浣?*锛?
```css
left: calc(var(--dtb-side-w) + 6px);   /* 鈫?閭ｆ槸鏃т笁鏍忎腑缂濈殑浣嶇疆 */
width: var(--dtb-mid-w, 34%);
```

甯冨眬鏀规垚涓ゅ垪缃戞牸鍚庯紝杩欒鎶婂畠鎺ㄥ埌浜嗗乏鏍忓彸杈圭晫涔嬪锛屼簬鏄剳鍥惧尯鍩熷乏渚ф湁鍐呭銆佸彸渚х┖涓€鍧椼€?
宸叉敼涓鸿窡鑴戝浘**鍚屼竴涓綉鏍兼牸**锛?
```css
grid-area: map;
position: relative;
width: auto; height: auto;
align-self: stretch;
```

鑷纭搴曡‖涓庤剳鍥剧殑 `grid-area` 瀹屽叏涓€鑷达紝涓嶄細鍐嶉敊浣嶃€?
### 3. 两栏不是半透明玻璃

涓や釜鍘熷洜鍙犲姞锛?
**鈶?鑳屽悗娌℃湁涓滆タ鍙€?* 鈥斺€?`.dtb-brain` 瀹瑰櫒鑷韩鑳屾櫙鏄笉閫忔槑鐨?`var(--brain-bg)`锛岀幓鐠冨啀閫忎篃鍙兘閫忓嚭杩欏眰瀹炶壊銆傚凡鎶婂鍣ㄨ儗鏅敼涓?`transparent`锛岃瀹夸富鐨勯〉闈㈠簳鑹查€忎笂鏉ャ€?
**鈶?鐜荤拑鍙傛暟鍋忓疄** 鈥斺€?浠?`rgba(8,22,33,.42)` + `blur(16px)`
改为
`rgba(8,22,33,.28)` + `blur(22px) saturate(1.3)`銆?
搴曡壊涓嶉€忔槑搴︿粠 42% 闄嶅埌 28%锛屾ā绯婂姞寮猴紝涓や晶娓愬彉楂樺厜涔熻皟浜簡涓€鐐广€?
### 交付前自检

| 椤?| 缁撴灉 |
|---|---|
| 浼氳瘽璇︽儏 `max-height` | `none` 鉁?鍙殢杈规鍔犻珮 |
| 琛岄珮鎺у埗 | `calc(var(--dtb-detail-h) - 6px) 1fr` 鉁?|
| 鑴戝浘鏍?| `map` 鉁?|
| 搴曡‖鏍?| `map` 鉁?涓庤剳鍥惧悓鏍?|
| 涓ゆ爮閫忔槑搴?| `.28` 鉁?鍗婇€忔槑 |
| 涓ゆ爮妯＄硦 | `22px` 鉁?|
| 瀹瑰櫒鑳屾櫙 | 鍚?`transparent` 鉁?鑳屽悗鍙€忓嚭 |

44 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.91 甯冨眬鏀瑰锛氳剳鍥惧洖鍒板乏鏍忓唴锛堜細璇濊鎯?/ 鑴戝浘 涓婁笅涓ゆ牸锛?
### 鎴戜箣鍓嶇悊瑙ｉ敊浜?
浣犺鐨勬槸**涓や釜杈规**锛?
1. 宸︽爮鍐呴儴锛?*浼氳瘽璇︽儏 鈫?鑴戝浘**锛堟按骞崇嚎锛?2. 宸︽爮 鈫?鍙虫爮锛堝瀭鐩寸嚎锛?
鑰屾垜鍋氭垚浜?*涓夋爮骞舵帓**锛堜細璇濊鎯?| 鑴戝浘 | 鍥炲璇︽儏锛夛紝鎵€浠ヨ剳鍥捐窇鍑哄乏鏍忋€佸崟鐙崰浜嗕竴鏁村垪銆傛埅鍥鹃噷宸﹀崐杈圭┖鐫€銆佽剳鍥惧湪鍙宠竟锛屽氨鏄繖涓師鍥犮€?
### 鐜板湪鐨勭粨鏋?
```
鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹?  浼氳瘽璇︽儏       鈹?                 鈹?鈹溾攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?  鍥炲璇︽儏        鈹? 鈫?鍙冲垪璺ㄤ袱琛?鈹?   鑴戝浘          鈹?                 鈹?鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹粹攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?        鈫?                 鈫?     split-a            split-b
   锛堜笂涓嬫嫋锛屾敼楂樺害锛?  锛堝乏鍙虫嫋锛屾敼瀹藉害锛?```

鐢?CSS Grid 琛ㄨ揪锛屼袱鍒椾袱琛岋細

```css
grid-template-columns: var(--dtb-side-w,38%) 1fr;
grid-template-rows: calc(var(--dtb-detail-h,46%) - 6px) 1fr;
grid-template-areas: "detail reply" "map reply";
```

- `浼氳瘽璇︽儏` 鈫?`grid-area: detail`锛堝乏涓婃牸锛?- `鑴戝浘` 鈫?`grid-area: map`锛堝乏涓嬫牸锛?*瀹藉害涓庡乏鏍忕浉鍚?*锛?- `鍥炲璇︽儏` 鈫?`grid-area: reply`锛堝彸鍒楋紝璺ㄤ袱琛岋級

### 涓ゆ潯鍒嗛殧绾?
| 绾?| 浣嶇疆 | 鏂瑰悜 | 璋冧粈涔?|
|---|---|---|---|
| **split-a** | 浼氳瘽璇︽儏涓庤剳鍥句箣闂达紙`top: var(--dtb-detail-h)`锛?| 姘村钩锛宍row-resize` | 涓婁笅鎷?鈫?鏀?`--dtb-detail-h`锛堜細璇濊鎯呴珮搴︼級 |
| **split-b** | 宸︽爮涓庡彸鏍忎箣闂达紙`left: var(--dtb-side-w)`锛?| 鍨傜洿锛宍col-resize` | 宸﹀彸鎷?鈫?鏀?`--dtb-side-w`锛堝乏鏍忓搴︼級 |

鎷栧姩鍑芥暟鎸夋ā寮忓尯鍒嗭細`'a'` 鏀归珮搴︺€乣'b'` 鏀瑰搴︼紝鏉炬墜鍚勮嚜璁颁綇銆?
### 瀹炴祴鍑犱綍锛?920px / 宸︽爮 38% / detail 46%锛?
| 区域 | 尺寸 |
|---|---|
| 宸﹀垪瀹?| 730px锛堜細璇濊鎯呬笌鑴戝浘鍚屽 鉁擄級 |
| 会话详情 | 730 × 414px |
| 鑴戝浘 | 730 脳 486px锛?*鍦ㄥ乏鏍忓唴** 鉁擄級 |
| 回复详情 | 1190px 宽，整高 |

### 测试

鏂板 `workbench-two-split.mjs` 浣滀负鍞竴鏉冨▉楠屾敹锛氱綉鏍煎畾涔夈€佷笁鍧?grid-area 褰掍綅銆佷袱鏉＄嚎鏂瑰悜涓嶅悓涓斿悇鑷粦瀹氭纭殑鍙橀噺銆佹嫋鍔ㄥ嚱鏁版寜妯″紡鏀逛笉鍚屽彉閲忥紝骞跺畧浣忔煍鍏夌幓鐠冧笌鐨偆闅旂涓嶅洖褰掋€傚垹闄や簡鎸夋棫銆屼笁鏍忓苟鎺掋€嶅亣璁惧啓鐨勪袱涓祴璇曘€?
44 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.90 淇ソ銆岃剳鍥剧湅涓嶅埌浜嗐€嶁€斺€斾笁鏍忔€诲婧㈠嚭鎶婅剳鍥炬尋鍑鸿鍙?
### 现象

鎴浘閲屻€屼細璇濊鎯呫€嶅崰婊℃暣涓搴︼紝杩介棶妗嗕篃鍑犱箮妯疮鍏ㄥ睆锛屼腑闂村拰鍙宠竟閮界湅涓嶅埌鑴戝浘銆?
### 鏍瑰洜锛氫笁鏍忓搴︿箣鍜岃秴杩?100%

三栏各自的上限互不知情：

| 鏍?| 鍘熸潵 | 闂 |
|---|---|---|
| 浼氳瘽璇︽儏 | `width: var(--dtb-side-w)`锛屾渶澶?**62%** | |
| 鑴戝浘 | `width: var(--dtb-mid-w)`锛屾渶澶?**60%** | |
| 回复详情 | `flex:1` + `min-width:200px` | 挤不下就被推出去 |

宸︽爮鎷栧埌 60% 鏃讹細`60% + 34% + 200px` 宸茬粡瓒呭嚭瀹瑰櫒瀹藉害銆俧lex 涓嶄細璁╁畠浠崲琛岋紙`nowrap`锛夛紝浜庢槸**鑴戝浘琚暣涓帹鍑鸿鍙?*锛屽彧鐣欎笅宸︽爮閾烘弧 鈥斺€?鐪嬭捣鏉ュ氨鍍忋€岃剳鍥炬病浜嗐€嶃€?
### 改法：让脑图变成弹性项

```css
/* 涔嬪墠锛氬浐瀹氱櫨鍒嗘瘮锛屼細鍜屽乏鏍忓彔鍔犳孩鍑?*/
width: var(--dtb-mid-w,34%);

/* 现在：以 mid-w 作为 flex-basis 的期望值，但可伸缩 */
width: auto;
flex: 1 1 var(--dtb-mid-w,34%);
min-width: 180px;
```

鑴戝浘浠庛€屽浐瀹氱櫨鍒嗘瘮銆嶆敼涓?*鍚冩帀鍓╀綑绌洪棿**锛氭棤璁哄乏鏍忔嫋澶氬ぇ锛屾祻瑙堝櫒閮戒細鑷姩鎶婅剳鍥惧帇鍒板墿浣欏彲鐢ㄥ搴︼紝**姘歌繙涓嶄細婧㈠嚭**銆傚彸鏍忕殑 `min-width:200px` 渚濈劧鏄繚搴曘€?
宸︽爮涔熻ˉ浜嗙‖涓婇檺 `max-width: calc(66% - 208px)`锛屽弻淇濋櫓銆?
鎷栧姩閫昏緫鍚屾鍔犱簡浜掓枼绾︽潫锛堝彸鏍忚嚦灏戠暀 12%锛夛紝閬垮厤鎶婂竷灞€鎺ㄥ埌鏋佺銆?
### 验算结果

鍥涗釜瑙嗗彛 脳 鍥涙。宸︽爮瀹藉害锛?4% / 38% / 50% / 62%锛夛紝鍏?16 绉嶇粍鍚堬細

```
1280px: 宸?4%鉁?宸?8%鉁?宸?0%鉁?宸?2%鉁?1600px: 宸?4%鉁?宸?8%鉁?宸?0%鉁?宸?2%鉁?1920px: 宸?4%鉁?宸?8%鉁?宸?0%鉁?宸?2%鉁?2560px: 宸?4%鉁?宸?8%鉁?宸?0%鉁?宸?2%鉁?```

鍏ㄩ儴涓嶆孩鍑猴紝鑴戝浘濮嬬粓鍙銆?
45 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.89 淇ソ涓夋爮椤哄簭閿欎綅锛堣剳鍥捐窇鍒版渶宸︺€佸洖澶嶈鎯呭湪涓棿锛?
### 截图里的现象

浠庡乏鍒板彸鎴愪簡锛?*鑴戝浘 鈫?鍥炲璇︽儏 鈫?浼氳瘽璇︽儏**锛屾渶鍙充晶杩橀湶鍑哄簳灞傚師鐢熶細璇濄€?
### 原因

涓夋爮鍦?DOM 閲岀殑娓叉煋椤哄簭鏄?`svg 鈫?side 鈫?replyDock`锛堣剳鍥剧殑 JSX 鎺掑湪浼氳瘽璇︽儏涔嬪墠锛夈€傛敼鎴?`flex-direction: row` 鍚庯紝**flex 鎸?DOM 椤哄簭鎺掑垪**锛屼簬鏄細

- 鑴戝浘锛圖OM 绗竴锛夆啋 璺戝埌鏈€宸?- 浼氳瘽璇︽儏锛圖OM 绗簩锛夆啋 璺戝埌涓棿
- 回复详情（DOM 第三）→ 跑到右边

### 改法：用 `order` 显式指定次序

```css
.dtb-brain.has-detail .dtb-brain-side,     .dtb-brain.has-reply .dtb-brain-side{order:1}
.dtb-brain.has-detail .dtb-brain-svg,      .dtb-brain.has-reply .dtb-brain-svg{order:2}
.dtb-brain.has-detail .dtb-brain-replybox, .dtb-brain.has-reply .dtb-brain-replybox{order:3}
```

鍚屾椂娓呮帀涓ゆ潯閲嶅鐨勬棫 order 瑙勫垯锛坄order:1;flex:0 0 auto`銆乼abs 鐨?`order:2`锛夛紝瀹冧滑浼氫簰鐩歌鐩栥€?
### 鍙﹀淇帀涓ゅ浼氳甯冨眬婧㈠嚭鐨勯棶棰?
1. **宸︽爮 `margin-right: 6px`** 鈥斺€?涓夋爮瀹藉害涔嬪拰浼氬彉鎴?100% + 6px锛屾妸鍙虫爮鎸ゅ嚭瀹瑰櫒锛屽鑷村彸渚ч湶鍑哄簳灞備細璇濄€傚凡鍘绘帀銆?2. **瀹瑰櫒 `align-items: flex-start`** 鈥斺€?涓夋爮楂樺害涓嶄竴鑷淬€傛敼涓?`stretch`锛屼笁鏍忕瓑楂橀摵婊°€?3. 宸︽爮琛ヤ笂 `flex: 0 0 auto`锛岄伩鍏嶈 flex 鍘嬬缉銆?
### 新增护栏测试 `test/workbench-pane-order.mjs`

鐩存帴閽堝杩欐浜嬫晠锛?
- 三条 `order` 必须齐全且分别为 **1 / 2 / 3**
- 姣忔潯鍙兘鍑虹幇**涓€娆?*锛堥噸澶嶄細浜掔浉瑕嗙洊锛?- 宸︽爮涓嶈鐣?`margin-right: 0` 浠ュ鐨勮礋鍚?姝ｅ悜澶栬竟璺濓紙浼氭尋鍑哄鍣級
- 容器必须 `flex-direction: row` + `align-items: stretch`
- 涓嶈瀛樺湪閭ｄ袱鏉￠仐鐣欒鐩栬鍒欙紙`has-reply:not(.has-detail) svg`銆乣order:3;flex:1 1 auto`锛?- 涓夋爮閮藉繀椤绘湁 `min-width` 鍏滃簳

45 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.88 淇ソ銆岀缉灏忓悗鑴戝浘涓嶈浜嗐€嶄笌銆岄娇杞潰鏉夸笌鍏ュ彛鏍忛噸鍙犮€?
### 1. 缩小后脑图不见了

涓ゆ潯**閬楃暀鐨勮鐩栬鍒?*鎶婅剳鍥惧帇娌′簡锛?
```css
/* 鈶?鍙湁鍥炲璇︽儏銆佹病鏈変細璇濊鎯呮椂锛屽己鍒舵妸鑴戝浘鎸蛋骞舵敼瀹藉害 */
.dtb-brain.has-reply:not(.has-detail) .dtb-brain-svg{left:min(...);right:0;width:auto}

/* 鈶?鏃х殑涓婁笅鍒嗘爮鎺掑簭锛岃鑴戝浘鍙樻垚 flex:1 鎶㈣蛋瀹藉害 */
.dtb-brain.has-detail .dtb-brain-svg{order:3;flex:1 1 auto}
```

涓夋爮骞舵帓鍚庤繖涓ゆ潯閮藉け鏁堜簡锛屼絾浠嶅湪鐢熸晥鑼冨洿鍐咃紝缁撴灉鑴戝浘瑕佷箞琚尓璧般€佽涔堣 flex 鎸ゅ帇銆備袱鏉￠兘宸插垹闄ゃ€?
鍚屾椂缁欎笁鏍忛兘鍔犱簡**鏈€灏忓昂瀵稿厹搴?*锛屾嫋鍔ㄥ垎闅旂嚎鏃朵篃涓嶄細鎶婁换浣曚竴鏍忓帇鎴愮湅涓嶈锛?
| 鏍?| min-width | 璇存槑 |
|---|---|---|
| 会话详情 | 160px | |
| 鑴戝浘 | 180px锛堝彟鍔?`min-height:220px`锛?| |
| 回复详情 | 200px | |

> 琛ュ厖锛氭垜璇垹浜嗘暣鏉?`@container (max-width:840px)` 绐勫睆瑙勫垯锛堥噷闈㈣繕鏈夋娊灞夊皝椤剁瓑鏍峰紡锛夛紝宸叉寜鍘熸湁鎰忓浘琛ュ叏 鈥斺€?鍙幓鎺変笌涓夋爮鍐茬獊鐨?SVG 瑕嗙洊閮ㄥ垎銆?
### 2. 齿轮面板与入口栏重叠

鍘熸潵闈㈡澘瀹氫綅鍦?`left:24px; bottom:calc(...)`锛堝乏涓嬭锛夛紝鑰屽叆鍙ｆ爮涔熷湪宸︿笅瑙掞紝浜庢槸鐩栧湪鎸夐挳鏂囧瓧涓婏紱涓?`z-index:14` 浣庝簬鍏ュ彛鏍忕殑 16锛屽弽鑰岃鍘嬪湪涓嬮潰銆?
鏀逛负锛?
```css
left: 186px;          /* 鍏ュ彛鏍忓彸渚э紙168 + 8 + 10锛夛紝涓嶉噸鍙?*/
bottom: 10px;
z-index: 40;          /* 高于入口栏的 16 */
```

### 交付前自检

- 涓夋爮锛歚min-width` 鍏ㄩ儴灏变綅锛岃剳鍥句笉浼氳鍘嬫病 鉁?- 榻胯疆闈㈡澘锛歚z-index 40 > 16`銆乣left:186px` 鍦ㄥ叆鍙ｆ爮鍙充晶 鉁?- 鍐茬獊瑙勫垯锛歚has-reply:not(.has-detail)` 涓?`order:3;flex:1` 鍧囧凡娓呴櫎 鉁?
44 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.87 涓夋爮骞舵帓 + 涓ゆ潯鍙嫋鍒嗛殧绾?+ 鐨偆闅旂

### 1. 鍏ュ彛鍒楁敹绐?
瀹藉害 `200px 鈫?168px`锛堣拷闂宸︿晶璺熺潃浠?218px 璋冨埌 186px锛屼繚鎸?8px 闂磋窛锛夈€?
### 2. 涓夋爮骞舵帓 + 涓ゆ潯鍙嫋鍒嗛殧绾?
甯冨眬浠庛€屼笂涓嬪垎鏍忋€嶆敼涓?*妯悜涓夋爮**锛?
```
鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹?浼氳瘽璇︽儏  鈹?   鑴戝浘       鈹?  鍥炲璇︽儏    鈹?鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹粹攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹粹攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?          鈫?             鈫?       split-a        split-b
```

- **split-a**锛堝乏鏍?鑴戝浘锛夛細鎷栧姩鏀?`--dtb-side-w`锛屽弻鍑绘仮澶?38%
- **split-b**锛堣剳鍥?鍙虫爮锛夛細鎷栧姩鏀?`--dtb-mid-w`锛屽弻鍑绘仮澶?34%
- 涓ゆ爮瀹藉害涔嬪拰鎭掔瓑浜?100%锛屾嫋鍔ㄥ嚱鏁版敮鎸?`mode='a'|'b'` 涓ょ妯″紡
- 涓や唤瀹藉害閮芥寔涔呭寲锛坄layout.sideRatio.v1` / `layout.midRatio.v1`锛?
实测三档视口宽度分配（合计恒等于整宽）：

| 视口 | 左栏 | 脑图 | 右栏 |
|---|---|---|---|
| 1440 | 547 | 490 | 403 |
| 1920 | 730 | 653 | 538 |
| 2560 | 973 | 870 | 717 |

### 3. 鑴戝浘鐨偆涓嶅啀褰卞搷宸ヤ綔鍙?
**鍘熷洜**锛氱毊鑲よ儗鏅洿鎺ュ啓鍦?`.dtb-brain`锛堟暣涓伐浣滃彴瀹瑰櫒锛変笂锛岃€屼袱鏍忋€佸叆鍙ｅ垪閮藉湪瀹冨唴閮?鈥斺€?鎹㈢毊鑲ゆ椂鏁翠釜宸ヤ綔鍙拌儗鏅竴璧峰彉銆?
**改法**：把皮肤视觉全部收窄到一块专用的「脑图底衬」`.dtb-brain-skin-layer` 上：

- 三套皮肤（fusion / neural / gothic）的容器背景全部改为 `transparent`
- 瑁呴グ灞?`:before` / `:after`锛堟槦鐐瑰簳绾广€佸厜鏅曘€佺綉鏍硷級鍏ㄩ儴鏀瑰埌 `.dtb-brain-skin-layer` 涓?- 鍥涗釜鑳屾櫙棰勮锛坅urora / nebula / void / grid锛変篃鏀逛负浣滅敤鍦ㄥ簳琛?- 搴曡‖鍙鐩栬剳鍥句腑缂濋偅鍧楋紙`width: var(--dtb-mid-w)`锛夛紝涓嶈秺鐣屽埌涓ゆ爮

### 4. 涓ゆ爮鏀规煍鍏夌幓鐠?
```css
background: linear-gradient(150deg, rgba(150,215,240,.10), rgba(120,170,210,.03) 55%, rgba(90,140,185,.07)), rgba(8,22,33,.42);
backdrop-filter: blur(16px) saturate(1.15);
border: 1px solid rgba(150,205,235,.22);
box-shadow: 0 10px 26px rgba(0,0,0,.34), inset 0 1px 0 rgba(200,235,255,.10);
```

骞朵笖**涓嶅啀寮曠敤浠讳綍 `--brain-*` 鍙橀噺** 鈥斺€?杩欐牱鍗充娇鑴戝浘鎹㈣偆锛屼袱鏍忕殑鏉愯川涔熶笉鍙橈紙娴嬭瘯閲屼笓闂ㄦ柇瑷€浜嗚繖鐐癸級銆?
### 测试重组

涔嬪墠 10 涓鐗囨祴璇曢兘鍚勮嚜鏂█涓€閮ㄥ垎甯冨眬锛屾瘡娆℃敼甯冨眬瑕佸悓姝?10 澶勩€佹瀬鏄撴敼鍧忋€傛湰杞悎骞朵负涓€浠芥潈濞佹祴璇?`test/workbench-three-pane.mjs`锛岃鐩栵細涓夋爮瀹藉害鏉ユ簮銆佷袱鏉″垎闅旂嚎涓庢嫋鍔ㄦā寮忋€佺毊鑲ら殧绂汇€佷袱鏍忕幓鐠冧笖涓嶇户鎵?`--brain-*`銆佸乏涓嬭 L 褰€€?
44 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.86 修好工具栏仍被甩到右上角

### 你看到的现象

鎴浘閲岄偅涓や釜鎸夐挳锛堝ぇ灞?/ 榻胯疆锛夎繕鍦ㄥ彸涓婅锛屾病钀藉埌鍏ュ彛鍒椾笂鏂广€?
### 鐪熸鐨勫師鍥?
鎴戜笂娆″彧鏀逛簡**鍩虹瑙勫垯** `.dtb-brain-tools`锛屼絾杩樻湁涓€鏉?*閫夋嫨鍣ㄦ洿鍏蜂綋銆佸張鍚屾牱甯?`!important`** 鐨勮鍒欏湪鐢熸晥锛?
```css
.dtb-brain.has-detail .dtb-brain-tools,
.dtb-brain.has-reply  .dtb-brain-tools{
  right: calc(100% - var(--dtb-side-w,38%) + 16px) !important;   /* 鈫?鍙充笂瑙?*/
  top:   calc(var(--dtb-detail-h,46%) + 16px) !important;
}
```

瀹冩妸宸︿笅瑙掔殑瀹氫綅鏁翠釜鐩栨帀浜嗐€傝繖鏄笂涓€鐗堛€岃创鑴戝浘鍖哄彸涓婅銆嶆柟妗堢暀涓嬬殑瑙勫垯锛屾垜娌″悓姝ャ€?
鐜板湪鏀规垚涓庡叆鍙ｅ垪涓ユ牸瀵归綈锛?
```css
left: 10px !important;
right: auto !important;
top: auto !important;
bottom: calc(10px + 5 * 28px + 4 * 5px + 10px) !important;
```

绐勫睆閭ｆ潯鐨偆瑙勫垯锛坄@container(max-width:840px)`锛夐噷涔熸湁 `right:16px; top:12px`锛屼竴骞舵敼鍒板乏渚с€?
### 鍑犱綍鑷锛堝洓涓鍙ｉ€愪竴楠岃瘉锛?
| 瑙嗗彛 | 宸︽爮 | 鍏ュ彛鍒?| 杩介棶妗?| 宸︽爮鍐?| 涓嶉噸鍙?| 宸ュ叿鏍忓湪涓婃柟 |
|---|---|---|---|---|---|---|
| 1280 | 486px | 10鈫?10 | 218鈫?76 | 鉁?| 鉁?| 鉁?|
| 1920 | 730px | 10鈫?10 | 218鈫?20 | 鉁?| 鉁?| 鉁?|
| 2560 | 973px | 10鈫?10 | 218鈫?63 | 鉁?| 鉁?| 鉁?|
| 3840 | 1459px | 10鈫?10 | 218鈫?449 | 鉁?| 鉁?| 鉁?|

### 防止再犯

`workbench-left-bottom.mjs` 鏂板涓€鏉?*瑕嗙洊妫€鏌?*锛氶亶鍘嗘墍鏈?`.dtb-brain-tools` 瑙勫垯锛屼换浣曚竴鏉￠兘涓嶈鐢?`right: calc(100% ...)` 鈥斺€?閭ｆ鏄妸瀹冪敥鍥炲彸涓婅鐨勫啓娉曘€?
53 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.85 宸︿笅瑙掓敼涓?L 褰細杩介棶妗嗗湪鍏ュ彛鍒楀彸渚с€佸伐鍏锋爮鍦ㄥ叆鍙ｅ垪涓婃柟

按你的要求重新排布，形成 L 形：

```
鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹?澶у睆 榻胯疆 鈹?鈫?宸ュ叿鏍忥紝璐村湪鍏ュ彛鍒楁涓婃柟
鈹溾攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹?寰呯‘璁よ蹇?鈹?鈹?                   鈹?鈹?寰呮墽琛?    鈹?鈹?     杩介棶妗?        鈹?鈫?涓庡叆鍙ｅ垪鍚屼竴搴曡竟
鈹?宸叉墽琛?    鈹?鈹?                   鈹?鈹?寰呮巿鏉?    鈹?鈹?                   鈹?鈹?寰呯‘璁?    鈹?鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?```

具体几何（左栏内，坐标相对画布左上角）：

| 元素 | left | bottom | width |
|---|---|---|---|
| 鍏ュ彛鍒?| 10px | 10px | `min(200px, 宸︽爮-20px)` |
| 杩介棶妗?| **218px**锛堝叆鍙ｅ垪鍙充晶 + 8px 闂磋窛锛?| **10px**锛堜笌鍏ュ彛鍒楀悓涓€搴曡竟锛?| `宸︽爮 - 228px` |
| 宸ュ叿鏍?| 10px | `calc(10px + 5*28px + 4*5px + 10px)`锛堝叆鍙ｅ垪姝ｄ笂鏂癸級 | `max-content` |

### 实测三个视口

| 瑙嗗彛 | 宸︽爮 | 鍏ュ彛鍒?x | 杩介棶妗?x | 缁撴灉 |
|---|---|---|---|---|
| 1280px | 486px | 10鈫?10 | 218鈫?76 | 鉁?閮藉湪宸︽爮鍐咃紝搴曡竟瀵归綈 |
| 1920px | 730px | 10鈫?10 | 218鈫?20 | 鉁?鍚屼笂 |
| 2560px | 973px | 10鈫?10 | 218鈫?63 | 鉁?鍚屼笂 |

### 测试

`workbench-left-bottom.mjs` 鐨勪笉鍙橀噺浠庛€岃拷闂鍦ㄥ叆鍙ｈ涔嬩笂銆嶆敼涓恒€?*搴曡竟瀵归綈 + 浣嶄簬鍏ュ彛鍒楀彸渚?*銆嶏紝骞剁户缁湪鍥涗釜瑙嗗彛涓嬫牳绠楀彸杈圭晫涓嶈秴宸︽爮銆傚彟澶栦笁涓祴璇曠殑瀹藉害/浣嶇疆鏂█鍚屾鏇存柊涓?`left:218px` 涓?`width:calc(--dtb-side-w - 228px)`銆?
53 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.84 淇ソ銆屽緟纭鏍忛摵婊℃暣灞忋€佽拷闂鍙樺皬銆?
涓婁竴鐗堟垜璇淬€屽崰婊″乏鏍忋€嶅嵈鍐欐垚浜?`left:10px; right:10px`銆傚鍣ㄦ槸**鏁撮〉瀹?*鐨勶紝`right` 涓€鎾戝氨閾烘弧鏁翠釜灞忓箷锛涜拷闂鍚屾牱澶卞幓瀹藉害绾︽潫銆佸張娌℃湁楂樺害锛岀湅璧锋潵鐗瑰埆灏忋€?*杩欐鎴戝厛鎶婂疄闄呭儚绱犵畻鍑烘潵鍐嶄氦浠樸€?*

### 鍏抽敭淇锛氫笁浠跺閮介檺鍒跺湪宸︽爮鍐?
```css
/* 鍏ュ彛琛岋細宸︽爮鍐呫€佽创搴曘€佺珫鎺掋€佺揣鍑戝搴?*/
.dtb-brain-tabs{
  left:10px; right:auto; bottom:10px;
  width: min(200px, calc(var(--dtb-side-w,38%) - 20px));
  flex-direction: column;
}

/* 杩介棶妗嗭細鍗犳弧宸︽爮锛堜笉鏄暣椤碉級锛岄珮搴﹁冻澶?*/
.dtb-brain>.dtb-brain-follow{
  left:10px; right:auto;
  width: calc(var(--dtb-side-w,38%) - 20px);
  bottom: calc(10px + 5*28px + 4*5px + 10px + 44px + 10px);
}

/* 输入框：56px 高、半透明内嵌，玻璃质感不被深色块盖住 */
.dtb-brain-follow-input{ height:56px; background:rgba(6,18,28,.28); }
```

鍚屾椂鎶婂師鏉?`:is(.dtb-ingress-input,.dtb-brain-follow-input)` 閭ｆ潯娣辫壊搴曡鍒欐敹绐勬垚鍙綔鐢ㄤ簬涓灑杈撳叆妗嗭紝鍚﹀垯杩介棶妗嗙殑鐜荤拑鏉愯川浼氳鐩栨帀銆?
### 瀹炴祴锛?920脳1080锛屽乏鏍?38% = 730px锛?
| 鍏冪礌 | left | width | 鍙宠竟鐣?| 鏄惁鍦ㄥ乏鏍忓唴 |
|---|---|---|---|---|
| 鍏ュ彛琛?| 10px | min(200, 710) = **200px** | 210px | 鉁?|
| 杩介棶妗?| 10px | **710px** | 720px | 鉁?|

涓嶅啀鏈夈€岄摵婊?1920px銆嶇殑闂銆?
### 新增测试 `workbench-left-bottom.mjs`

鎶娿€屽乏鏍忓唴銆嶇畻鎴愬疄闄呭儚绱犳潵楠岃瘉锛岃€屼笉鏄彧鐪?CSS 鏂囨湰锛?
- 鍏ュ彛琛屼笌杩介棶妗?*蹇呴』 `right:auto`**锛堢敤 `right` 浼氱浉瀵规暣椤碉紝杩欐槸鏈 bug 鐨勬牴婧愶級
- 瀹藉害蹇呴』鐢?`--dtb-side-w` 鎺ㄥ嚭
- 鍦?**1280 / 1920 / 2560 / 3840** 鍥涗釜瑙嗗彛涓嬮€愪竴璁＄畻鍙宠竟鐣岋紝鍧囦笉寰楄秴宸︽爮
- 杩介棶妗?鈮?260px 瀹姐€佽緭鍏ユ 鈮?50px 楂?- 鑷笅鑰屼笂椤哄簭锛氬叆鍙ｈ璐村簳 10px 鈫?宸ュ叿鏍忓湪鍏朵笂 鈫?杩介棶妗嗗啀涓?
宸插弽鍚戦獙璇侊細鎶婂叆鍙ｈ鏀瑰洖 `right:10px`锛屾祴璇曠珛鍒绘姤銆屽叆鍙ｈ涓嶈兘鐢?right:10px锛堜細閾烘弧鏁撮〉锛夈€嶃€?
53 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.83 杩介棶妗嗘敼鏌斿厜鐜荤拑鍗曡緭鍏ユ锛涘叆鍙ｈ璐村簳銆佸伐鍏锋爮鍦ㄥ叾涓婃柟锛涘ぇ灞忎繚鐣欎袱鑰?
### 1. 杩介棶妗?
- **鍙暀涓€涓緭鍏ユ**锛氬幓鎺変簡銆岃拷闂?路 鏍囬銆嶈繖琛屾爣棰樻爮锛屼篃鍘绘帀浜嗗彸渚х殑銆屽彂閫併€嶆寜閽€傚彂閫佷粛鏄?Enter锛屾崲琛屼粛鏄?Ctrl+Enter锛堣緭鍏ユ鍘熸湁鐨勯敭鐩橀€昏緫涓嶅彉锛夛紝绮樿创鏂囦欢涔熺収鏃с€?- **鍗犳弧宸︽爮**锛歚left:10px; right:10px`锛屼笉鍐嶉檺瀹氱獎瀹藉害銆?- **鏌斿厜鐜荤拑鏉愯川**锛?  ```css
  background: linear-gradient(150deg, rgba(150,215,240,.10), rgba(120,170,210,.03) 55%, rgba(90,140,185,.07)), rgba(8,22,33,.42);
  backdrop-filter: blur(16px) saturate(1.15);
  border: 1px solid rgba(150,205,235,.22);
  border-radius: 12px;
  box-shadow: 0 10px 26px rgba(0,0,0,.34), inset 0 1px 0 rgba(200,235,255,.10);
  ```

### 2. 自下而上重新排布（都在缩小版脑图内）

```
杩介棶妗?           鈫?鏁村鍗曡锛屾煍鍏夌幓鐠?宸ュ叿鏍忥紙澶у睆+榻胯疆锛?鈫?绱ц创鍏ュ彛琛屼笂鏂?寰呭鐞嗗叆鍙ｈ       鈫?璐村簳閮?10px锛岀珫鎺掞紝鍗犳弧宸︽爮瀹藉害
```

- 鍏ュ彛琛屽師鏉ユ槸 `left:10px; width:136px`锛岀幇鍦ㄦ敼涓?`left:10px; right:10px; bottom:10px`锛堣创搴曘€佸崰婊″乏鏍忓搴︼級銆?- 宸ュ叿鏍忎粠鍙充笂瑙掔Щ鍒板叆鍙ｈ姝ｄ笂鏂癸細`bottom: calc(10px + 5*28px + 4*5px + 10px)`銆?- 杩介棶妗嗗湪宸ュ叿鏍忎箣涓婏細`bottom: calc(涓婇潰閭ｄ竴涓?+ 44px + 10px)`銆?
### 3. 澶у睆妯″紡涓嬩笁鑰呬綅缃笉鍙?
涔嬪墠澶у睆妯″紡浼氭妸鍏ュ彛琛屼竴璧?`display:none`銆傛寜浣犵殑瑕佹眰锛岀幇鍦?*澶у睆鏃朵繚鐣欏叆鍙ｈ涓庤拷闂**锛屽彧闅愯棌宸﹀彸涓ゆ爮涓庡垎闅旀潯 鈥斺€?浣嶇疆銆佸ぇ灏忓畬鍏ㄤ笉鍙樸€?
**鍥炲綊娴嬭瘯** `workbench-follow-tools` 宸查噸鍐欙紱`brain-tools-corner`銆乣workbench-follow-fullview`銆乣workbench-pending-tabs`銆乣workbench-tools-in-canvas` 鐨勫畾浣嶆柇瑷€鍚屾鏇存柊銆?
52 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.82 寰呭鐞嗘寜閽敹杩涜剳鍥惧尯宸︿笅瑙掑苟绔栨帓锛涜拷闂璐村湪瀹冨彸杈?
涓婁竴鐗堟妸杩欐帓鎸夐挳鍋氭垚浜嗐€屾暣琛屽潎鍒嗐€嶏紝缁撴灉閾烘弧鏁翠釜灞忓箷瀹藉害 鈥斺€?涓嶆槸鎯宠鐨勩€?
### 鐜板湪鐨勪綅缃?
涓よ€呴兘钀藉湪**缂╁皬鐗堣剳鍥剧殑宸︿笅瑙?*锛屽拰榻胯疆鎸夐挳鍚屽睘鐢诲竷鍐呯殑鎺т欢锛?
- **浜斾釜寰呭鐞嗗叆鍙?*锛氱粷瀵瑰畾浣?`left:10px`锛屽搴﹀浐瀹?**136px**锛宍flex-direction: column` **绔栨帓**锛屾寜閽崰婊¤鍒楋紙楂樺害 28px銆佸瓧鍙?11px锛夈€?- **杩介棶妗?*锛氱Щ鍒扮珫鎺掓寜閽?*鍙充晶**锛坄left:152px`锛夛紝瀹藉害鏀剁獎鍒?**300px**锛坄min(300px, calc(100% - 172px))`锛夛紝搴曡竟涓庢寜閽粍瀵归綈锛坄bottom: calc(--dtb-tools-bottom + 72px)`锛夈€?
涔嬪墠鍏ュ彛琛屾槸 flex 瀹瑰櫒閲岀殑瀛愰」锛宍width: calc(100% - 16px)` 璁╁畠鎾戞弧鍏ㄥ睆锛涚幇鍦ㄦ敼涓虹粷瀵瑰畾浣嶏紝涓嶅啀鍙備笌 flex 鎺掔増锛屽搴︿篃鍙埌 136px銆?
**鍥炲綊娴嬭瘯**锛氬悓姝ユ洿鏂颁簡 6 涓祴璇曢噷鍏充簬鍏ュ彛琛屼笌杩介棶妗嗕綅缃殑鏂█锛坄brain-tools-corner`銆乣workbench-follow-fullview`銆乣workbench-follow-tools`銆乣workbench-layout-spec`銆乣workbench-left-column`銆乣workbench-pending-tabs`锛夛紝鍏ㄩ儴鏀逛负鎸夈€屽乏涓嬭绔栨帓 + 杩介棶妗嗗湪鍏跺彸渚с€嶆牎楠屻€?
52 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.81 寰呭鐞嗘寜閽帓鎴愪竴琛屽苟鏀惧ぇ锛涖€屽緟纭銆嶆敼涓恒€屽璇濋噷绛夋垜閫夐€夐」銆?
### 1. 排成一行并放大

- 鍏ュ彛琛?`flex-wrap: nowrap`锛屽搴︽敼涓烘暣琛?`calc(100% - 16px)`锛堝師鏉ュ彧鏈夊乏鏍忓搴︼紝瀹规槗鎸ゆ垚涓よ锛夈€?- 鎸夐挳 `flex: 1 1 0` 鍧囧垎鏁磋锛岄珮搴?24px 鈫?**30px**锛屽瓧鍙?10px 鈫?**12px**锛屽唴杈硅窛 6px 鈫?10px銆?
### 2. 「待确认」的含义修正

浣犺寰楀锛屼箣鍓嶃€屽緟纭銆嶅拰銆屽緟纭璁板繂銆嶉噸澶嶄簡銆傜幇鍦ㄥ垎寮€锛?
| 按钮 | 含义 | 数据来源 |
|---|---|---|
| **寰呯‘璁よ蹇?* | 璁板繂寤鸿绛変綘纭锛堝缓璁槦鍒楋級 | `pendingMemoryCount()` |
| **寰呯‘璁?* | **瀵硅瘽閲屽脊鍑轰簡閫夋嫨妗嗭紝绛変綘鍘荤偣閫夐」** | 鏂板 `pendingQuestionSessions()` |

鏂板鐨勭粺璁″嚱鏁板彧璁ゃ€屾湁 questions 涓旀湭鍏抽棴銆佷笖涓嶆槸鏉冮檺瀹℃壒銆嶇殑浼氳瘽 鈥斺€?鏉冮檺瀹℃壒浠嶅綊銆屽緟鎺堟潈銆嶏紝涓よ€呬笉娣枫€?
鐐广€屽緟纭銆嶄細灞曞紑寰呭鐞嗛潰鏉匡紝閲岄潰鍒嗕袱缁勫垪鍑猴細寰呮巿鏉冿紙鏉冮檺纭锛変笌寰呯‘璁わ紙閫夋嫨棰橈級锛岀偣浠绘剰涓€鏉＄洿鎺ュ垏鍒伴偅涓細璇濈獥鍙ｃ€?
**鍥炲綊娴嬭瘯** `test/workbench-pending-tabs.mjs`锛氬緟纭蹇呴』鏉ヨ嚜 `pendingQuestionSessions()`銆佸繀椤绘帓闄?`approval`銆佸繀椤昏姹?questions 涓庢湭鍏抽棴锛涗袱涓€屽緟纭銆嶄笉鑳藉鐢ㄥ悓涓€鏁版嵁婧愶紱鍏ュ彛琛屽繀椤诲崟琛屻€佸搴﹀崰婊°€佹寜閽潎鍒嗕笖鏀惧ぇ锛涢潰鏉垮繀椤诲悓鏃跺垪鍑轰袱绫诲苟鑳藉垏绐楀彛銆?
52 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.80 璁剧疆鏀惰繘榻胯疆锛涘幓鎺夊彲鎷栬竟妗?
### 1. 宸ュ叿鏍忓彧鍓┿€屽ぇ灞忋€嶄笌銆岄娇杞€?
鍘熸潵閭ｄ竴鎺掓槸锛氶娇杞€佺缉灏忋€?00%銆佹斁澶с€佸ぇ灞忓垏鎹€€侀噸缃閲庛€傜幇鍦ㄥ彧鐣欎袱涓細

| 按钮 | 作用 |
|---|---|
| **大屏** | 收起两栏 / 回到工作台（唯一保留在工具栏的功能按钮） |
| **齿轮** | 打开设置面板 |

**缂╂斁涓庨噸缃閲庨兘鎼繘浜嗛娇杞潰鏉?*锛堥潰鏉块噷鏂板涓€缁勩€岃閲庛€嶏細`鈭抈 / 鐧惧垎姣?/ `+` / 閲嶇疆锛夈€傜毊鑲ゃ€佸姩鏁堛€佽儗鏅€佺悆浣撴潗璐ㄣ€佸竷灞€鏃嬭浆鍘熸湰灏卞湪闈㈡澘閲岋紝鐜板湪鍜岃閲庡悎鎴愪竴涓叆鍙ｃ€?
榻胯疆鎸夐挳鐨勫浘鏍囨崲鎴愪簡鐪熸鐨勯娇杞紙涓績鍦?+ 涓€鍦堝榻匡級锛屾枃妗堜粠銆屽瑙傝缃€嶆敼鎴愩€岃缃€嶃€?
### 2. 那条可拖边框

浣犵湅鍒扮殑銆屽彲璋冩暣杈规銆嶆槸涓ゆ爮涓庤剳鍥句箣闂寸殑鍒嗛殧鏉★紙`.dtb-brain-split`锛屽甫 `cursor: row-resize`锛夈€傛嫋鍔ㄥ畠浼氭敼涓ゆ爮楂樺害姣斾緥锛屽鏄撹瑙︺€?
鐜板湪**鐩存帴闅愯棌瀹?*锛屼袱鏍忛珮搴﹀浐瀹氱敱 `--dtb-detail-h` 鍐冲畾锛屼綅缃笉鍐嶈璇嫋鍔ㄦ敼鍙樸€?
**鍥炲綊娴嬭瘯** `test/workbench-gear-settings.mjs`锛氬伐鍏锋爮蹇呴』鍙墿 2 涓寜閽€佺缉鏀?閲嶇疆涓嶅緱鐣欏湪宸ュ叿鏍忋€侀娇杞寜閽敤榻胯疆鍥炬爣涓旀枃妗堜负銆岃缃€嶃€侀娇杞潰鏉块噷蹇呴』鏈夌缉鏀?閲嶇疆/鏃嬭浆/鐨偆銆佸彲鎷栧垎闅旀潯蹇呴』宸查殣钘忋€傚悓鏃舵洿鏂颁簡 `brain-tools-corner` 涓?`workbench-entries` 閲屽叧浜庣缉鏀句綅缃笌鎸夐挳鏂囨鐨勬柇瑷€銆?
51 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.79 璁剧疆鎸夐挳璐村埌銆岀缉灏忕増鑴戝浘銆嶇殑鍙充笂瑙?
涓婁竴鐗堟妸宸ュ叿鏍忔斁鍒颁簡**鏁撮〉**鍙充笂瑙掞紝浣嗘墦寮€涓ゆ爮鍚庤剳鍥惧彧鍗犲乏鏍忓搴︺€佷綅浜庨〉闈笅鍗婇儴鍒?鈥斺€?鎵€浠ユ寜閽鍒颁簡鍙虫爮鍖哄煙閲岋紝涓嶅湪鑴戝浘涓娿€?
### 鏀规硶锛氫袱鏍忔ā寮忎笅鎸夎剳鍥惧尯鍩熷畾浣?
脑图区域 = **左栏宽度** × 从两栏下沿到底部，工具栏就贴这个小区域的右上角：

```css
.dtb-brain.has-detail .dtb-brain-tools,
.dtb-brain.has-reply  .dtb-brain-tools{
  right: calc(100% - var(--dtb-side-w,38%) + 16px) !important;  /* = 左栏右沿 */
  top:   calc(var(--dtb-detail-h,46%) + 16px) !important;        /* = 两栏下沿 */
  left: auto !important; bottom: auto !important;
}
```

鍩虹瑙勫垯锛堝ぇ灞忔ā寮忕敤锛変粛鏄暣椤靛彸涓婅 `right:24px; top:16px`銆備笁濂楃毊鑲ょ殑宸ュ叿鏍忚鍒欎笉甯?`!important`锛屾墍浠ヤ袱鏍忛檺瀹氳兘姝ｅ父瑕嗙洊瀹冧滑銆?
### 鍚屾椂淇濈暀鐨勫叧閿慨澶?
`width: max-content` 涓嶈兘涓?鈥斺€?涔嬪墠宸ュ叿鏍忓湪 flex 瀹瑰櫒閲屽闄锋垚闆跺锛屽鑷存寜閽畬鍏ㄧ湅涓嶈銆?
**鍥炲綊娴嬭瘯** `test/workbench-tools-in-canvas.mjs`锛氬熀纭€浣嶇疆鍦ㄥ彸涓婁笖蹇呴』鏈?`width:max-content`锛涗袱鏍忔ā寮忕殑鍙宠竟鐣?椤惰竟蹇呴』鍒嗗埆璐村悎宸︽爮鍙虫部涓庝袱鏍忎笅娌匡紱杩介棶妗?闄勪欢鍑虹幇鏃朵笉寰楁尓鍔ㄥ伐鍏锋爮锛涜剳鍥惧尯鍩熷搴︿笌宸ュ叿鏍忓彸杈圭晫浜掔浉鍚诲悎銆傚凡鍙嶅悜楠岃瘉锛氬垹鎺変袱鏍忛檺瀹氳鍒欙紝娴嬭瘯绔嬪埢鎶ャ€屼袱鏍忔ā寮忎笅蹇呴』鏈変笓闂ㄧ殑宸ュ叿鏍忓畾浣嶈鍒欍€嶃€?
鍙﹀淇浜?`brain-tools-corner` 閲屼竴鏉¤繃鏃舵柇瑷€锛堝師鏉ヨ姹傘€屼换浣曠姸鎬侀兘涓嶈鎸姩宸ュ叿鏍忋€嶏紝涓庢湰娆￠渶姹傚啿绐侊級锛屾敼涓猴細涓嶈琚拷闂/闄勪欢鎸姩锛屼絾涓ゆ爮妯″紡蹇呴』鎸埌鑴戝浘鍖恒€?
50 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.78 淇ソ銆岀湅涓嶅埌鑴戝浘璁剧疆鎸夐挳涓庡ぇ灞忔寜閽€?
### 排查结论

鍏堢敤鐪熷疄娓叉煋鍋氫簡楠岃瘉锛氬伐鍏锋爮鍦ㄨ櫄鎷?DOM 閲?*鏄瓨鍦ㄧ殑** 鈥斺€?
```
dtb-brain-tools 容器: 1
工具按钮(dtb-brain-tool): 5
外观设置齿轮: 1
澶у睆/鍥炲埌宸ヤ綔鍙版寜閽? 1
```

鎵€浠ヤ笉鏄病娓叉煋锛岃€屾槸琚?CSS 鎺掑埌鐪嬩笉瑙佺殑浣嶇疆銆?
### 根因

瀹瑰櫒鍦ㄦ墦寮€涓ゆ爮鏃跺彉鎴愪簡 `display:flex; flex-direction:column`锛岃€屽伐鍏锋爮鏄繖涓?flex 瀹瑰櫒閲岀殑缁濆瀹氫綅瀛愰」锛?
- `left:auto; right:24px` 鍦?flex 瀹瑰櫒閲岋紙閰嶅悎 `align-items:flex-start`锛変細琚畻鎴?*闆跺搴?*锛屼簬鏄暣鏉″伐鍏锋爮濉岄櫡涓嶅彲瑙侊紱
- 涔嬪墠鍔犵殑 `order:-1` 鍙堜細骞叉壈缁濆瀹氫綅鍏冪礌鍦?flex 涓殑瑙ｆ瀽銆?
### 改法

```css
.dtb-brain-tools{
  position:absolute!important; z-index:20;
  left:auto!important; right:24px!important; top:16px!important; bottom:auto!important;
  flex:0 0 auto!important; align-self:auto!important;
  width:max-content!important; min-width:0!important; max-width:calc(100% - 48px)!important;
}
```

- 鍘绘帀 `order`锛堢粷瀵瑰畾浣嶄笉闇€瑕佸畠锛屽弽鑰屽共鎵帮級锛?- **鏄惧紡缁?`width: max-content`** 鈥斺€?杩欐槸瀹為檯涓婅В鍐炽€屽闄锋垚闆跺銆嶇殑鍏抽敭锛?- `flex:0 0 auto` + `align-self:auto` 璁╁畠鍦?flex 瀹瑰櫒閲屼笉琚媺浼?鍘嬬缉銆?
涓夊鐨偆锛堣瀺鍚?/ 绁炵粡锛夌殑宸ュ叿鏍忓畾浣嶈鍒欏悓姝ヤ负 `right:24px; top:16px`銆?
### 修正过程中自己踩的坑

鏀硅繖娈垫椂璇垹浜嗗伐鍏锋爮 JSX 鐨勬敹灏炬嫭鍙凤紝涓€搴︽妸鏂囦欢鏀规垚璇硶閿欒锛涘凡閫愬眰鏍稿鎷彿锛坄svg` / `path` / `button` / 鏈€澶栧眰 `div` 鍏?4 涓彸鎷彿锛夋仮澶嶃€?
49 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.77 杩介棶妗嗗湪宸︽爮灞呬腑骞跺姞瀹藉噺楂橈紱鑴戝浘璁剧疆鎸夐挳绉诲埌鍙充笂瑙?
### 1. 杩介棶妗?
- **浣嶇疆**锛氭敼涓哄湪**宸︽爮鍐呮按骞冲眳涓?* 鈥斺€?`left: calc(var(--dtb-side-w,38%) / 2)` + `translateX(-50%)`锛屽缁堣窡鐫€宸︽爮瀹藉害璧帮紝涓嶄細琚彸鏍忕洊浣忋€?- **鍔犲**锛歚width: calc(var(--dtb-side-w) - 32px)`锛岄摵婊″乏鏍忓彲鐢ㄥ搴︼紙鍘熷厛鍙湁 420px锛屾槑鏄惧亸绐勶級銆?- **鍑忛珮**锛歚padding` 浠?8px 鏀跺埌 `6px 8px`锛屽簳閮ㄨ创 `24px`銆?- 鍚屾椂鍒犳帀浜嗙獎灞忛偅鏉?`@container(max-width:1640px){...bottom:calc(...)}` 鈥斺€?瀹冧細鍦ㄧ獎绐楀彛鎶婅拷闂寰€涓婃姮锛屽鑷翠綅缃贡璺炽€?
### 2. 鑴戝浘璁剧疆鎸夐挳绉诲埌鍙充笂瑙?
宸ュ叿鏍忥紙榻胯疆 / 缂╂斁 / 閲嶇疆 / 澶у睆鍒囨崲锛変粠**宸︿笅瑙?*绉诲埌**鍙充笂瑙?*锛?
```css
left: auto; right: 24px; top: 16px; bottom: auto;
```

涓夊鐨偆锛堣瀺鍚?/ 3D 鏄熺悆 / 3D 鏄熺┖杞ㄩ亾锛屼互鍙婄缁忕毊鑲わ級鍚勮嚜鐨勫伐鍏锋爮瀹氫綅瑙勫垯涔熶竴璧锋敼鍒板彸涓婅锛岄伩鍏嶆煇濂楃毊鑲や笅鍙堟妸瀹冩媺鍥炲乏涓嬨€?
**鍥炲綊娴嬭瘯** `test/workbench-follow-tools.mjs`锛氳拷闂蹇呴』浠ュ乏鏍忓搴︿负鍩哄噯灞呬腑銆佸搴︽寜宸︽爮閾哄紑銆佽创搴曢儴銆佷笉璁哥敤 `--dtb-tools-clearance`锛涘伐鍏锋爮蹇呴』鍦?`right:24px / top:16px`锛涗袱濂楃毊鑲ょ殑宸ュ叿鏍忎篃蹇呴』鍦ㄥ彸涓婅锛涚獎灞忔姮楂樿鍒欏繀椤诲凡鍒犻櫎锛涗腑鏋㈣緭鍏ユ浠嶄繚鎸佺敾甯冨眳涓€傚凡鍙嶅悜楠岃瘉锛氭妸宸ュ叿鏍忔敼鍥炲乏涓嬶紝娴嬭瘯绔嬪埢鎶ャ€屽伐鍏锋爮璐村彸杈广€嶃€?
49 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.76 追问框回到左栏内、工具栏上方

涓婁竴鐗堟妸杩介棶妗嗘斁鍒?`left: calc(var(--dtb-tools-clearance) + 10px)`锛岃€?`--dtb-tools-clearance` 鏄?*鍥哄畾 560px** 鈥斺€?閭ｆ槸鏃╂湡銆岃拷闂姘村钩灞呬腑銆佺粰宸ュ叿鏍忚浣嶃€嶆柟妗堢暀涓嬬殑鍊笺€傛墦寮€涓ゆ爮鍚庡乏鏍忓彧鍗?38%锛?60px 鏃╁氨瓒婅繃瀹冭繘鍒板彸鏍忛噷锛屼簬鏄拷闂琚彸鏍忕洊浣忋€佸彸杈圭紭杩樿瑁佹帀銆?
鐜板湪锛?
```css
left: 10px;
bottom: calc(var(--dtb-tools-bottom) + var(--dtb-tools-height) + 8px);
width: min(420px, calc(var(--dtb-side-w,38%) - 20px));
```

- **璐村乏杈?*锛屽搴︿笉瓒呰繃宸︽爮锛坄--dtb-side-w`锛夛紝淇濊瘉鏁村潡钀藉湪宸︽爮鍖哄煙鍐咃紱
- **钀藉湪宸ュ叿鏍忎笂鏂?*锛屼笉鍐嶅帇鍦ㄥ伐鍏锋爮閭ｄ竴琛岋紱
- 褰诲簳涓嶄緷璧?`--dtb-tools-clearance`锛?- 绐勫睆閭ｆ潯 `@container(max-width:600px)` 鐨勯摵婊¤鍒欎篃涓嶅啀浣滅敤鍒拌拷闂锛岄伩鍏嶅畠鎾戞弧鏁村鍙堣窇鍒板彸鏍忎笅闈€€?
**鍥炲綊娴嬭瘯**锛歚workbench-follow-fullview` 涓?`brain-tools-corner` 鐨勮拷闂鏂█閮芥洿鏂颁负銆岃创宸?+ 宸ュ叿鏍忎笂鏂?+ 瀹藉害涓嶈秴宸︽爮 + 涓嶈鍑虹幇 `--dtb-tools-clearance`銆嶃€傚凡鍙嶅悜楠岃瘉锛氭妸 `left` 鏀规垚 `37%`锛堟ā鎷熻窇杩涘彸鏍忥級锛屾祴璇曠珛鍒绘姤銆岃拷闂瑕佽创宸﹁竟骞惰惤鍦ㄥ乏鏍忓搴﹀唴銆嶃€?
48 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.75 杩介棶妗嗙Щ鍒板伐鍏锋爮鍙充晶骞舵敹绐勶紱鏂板銆屽ぇ灞忚剳鍥俱€嶅垏鎹?
### 1. 追问框不再被回复详情挡住

杩介棶妗嗗師鏉ョ敤 `left:50%; transform:translateX(-50%)` **姘村钩灞呬腑**锛岃€屽彸鏍忥紙鍥炲璇︽儏锛変粠 38% 璧峰崰婊″彸渚?鈥斺€?浜庢槸瀹冩濂借鍘嬪湪鍙虫爮涓嬮潰锛岀偣涓嶅埌銆?
现在改成贴着底部工具栏右侧：

```css
left: calc(var(--dtb-tools-clearance) + 10px);
transform: none;
width: min(430px, calc(var(--dtb-side-w,38%) - 24px));
```

瀹藉害鍚屾椂鏀剁獎锛坄430px` 涓婇檺锛屼笖涓嶈秴杩囧乏鏍忓搴︼級锛屼繚璇佹暣鍧楄惤鍦ㄨ剳鍥惧尯鍩熷唴銆?
### 2. 默认工作台，可一键切大屏脑图

- **榛樿**锛氫細璇濊鎯?+ 鍥炲璇︽儏 + 缂╁皬鐨勮剳鍥撅紙灏辨槸浣犺鐨勯偅绉嶅伐浣滃彴鐣岄潰锛夈€?- 宸ュ叿鏍忔柊澧炰竴涓?*鏀惧ぇ鎸夐挳**锛堝湪銆岄噸缃閲庛€嶅乏杈癸級锛氱偣涓€涓嬫敹璧蜂袱鏍忥紝鑴戝浘閾烘弧鏁村潡锛涘啀鐐逛竴娆″洖鍒板伐浣滃彴銆?- 杩欎釜閫夋嫨浼氳鍦?`layout.fullView.v1`锛屼笅娆¤繘鏉ヤ繚鎸併€?
瀹炵幇涓婄敤瀹瑰櫒绫诲悕 `full-brain`锛歚display:block` + 闅愯棌涓ゆ爮/鍏ュ彛琛?鍒嗛殧鏉?+ 鑴戝浘 `inset:0` 閾烘弧銆?
**鍥炲綊娴嬭瘯** `test/workbench-follow-fullview.mjs`锛氳拷闂蹇呴』璐村伐鍏锋爮鍙充晶涓斾笉灞呬腑銆佸搴︽敹绐勪笖涓嶈秴宸︽爮銆侀粯璁ら潪澶у睆銆佸ぇ灞忔椂鏀惰捣涓ゆ爮涓旇剳鍥鹃摵婊°€佸垏鎹㈡寜閽笌鎸佷箙鍖栭兘鍦ㄣ€傚凡鍙嶅悜楠岃瘉锛氭妸 `left` 鏀瑰洖 `50%`锛屾祴璇曠珛鍒绘姤銆岃拷闂瑕佽创鍦ㄥ伐鍏锋爮鍙充晶锛屼笉鑳芥按骞冲眳涓€嶃€?
48 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.74 褰诲簳绉婚櫎鎮诞鐞?
按你的要求，把之前做的悬浮球相关实现清理干净。当前代码里已确认：

| 检查项 | 结果 |
|---|---|
| `core-ball` | 0 澶?|
| `floatBall` / `FloatBall` | 0 澶?|
| `float-ball` / `FLOAT_BALL` | 0 澶?|
| `layoutSvc`锛堝綋鏃朵负鎮诞鐞冨垏闈㈡澘寮曞叆锛?| 0 澶?|

### 鏈娓呮帀鐨勪笢瑗?
- 6 鏉?`.dtb-brain-core-ball*` 姝绘牱寮忥紙DOM 鍏冪礌鏃╁凡涓嶆覆鏌擄紝鍙墿鏍峰紡娈嬬暀锛?- `.dtb-brain.core-ball` 杩欐潯闅愯棌瑙勫垯
- 瀹瑰櫒 className 閲岀殑 `core-ball` 鏍囧織浣?- 鎶婂甫 Ball 瀛楁牱鐨勬嫋鍔ㄥ嚱鏁版敼鍚嶄负 `startBrainCoreDrag`锛岄伩鍏嶄互鍚庤璇涓烘偓娴悆閫昏緫锛?*娉ㄦ剰锛氬畠鐜板湪鏄腑鏋㈡嫋鍔紝灞炰簬鑴戝浘鏈韩鐨勫姛鑳斤紝涓嶆槸鎮诞鐞?*锛?
### 淇濈暀鐨?
- 涓灑灏卞湪鐢诲竷 SVG 鐨?`translate(brainView)/scale(k)` 鍙樻崲缁勯噷锛屼綅缃敱鍧愭爣绯讳繚璇?- 鎷栧姩涓灑 = 骞崇Щ鏁村紶鍥?- 鍙屽嚮 / 鐐瑰嚮鏀惰捣灞曞紑銆佸彸閿彍鍗曘€乣Tab` + `Enter` 閿洏鎿嶄綔

### 测试

- `test/workbench-core-ball.mjs` 宸查噸鍐欙細鐜板湪鏂█銆屾偓娴悆鐩稿叧鏍囪瘑涓€涓兘涓嶈鏈夈€?銆屼腑鏋㈠彧鏈変竴浠姐€佺暀鍦ㄥ潗鏍囩郴閲屻€佸瑙備笌浜や簰瀹屾暣銆?- `test/brain-render-smoke.mjs` 閲屽叧浜庢偓娴悆鐨勮繃鏃舵弿杩颁竴骞舵洿姝?- `test/brain-core-focus-ring.mjs`銆乣test/brain-registration.mjs` 鍘熸湰灏辨槸銆屾偓娴悆宸茬Щ闄ゃ€嶇殑姝ｅ悜鏂█锛岀户缁繚鐣欎綔涓烘姢鏍?
47 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.73 鑴戝浘鍥炲埌绾㈡鍖哄煙锛氬乏鏍忓唴瀹?鈫?鍏ュ彛琛?鈫?鑴戝浘锛岀旱鍚戞祦寮?
鎴浘鏆撮湶鍑轰袱涓棶棰橈細绾㈡鍖哄煙鏄┖鐨勶紙鑴戝浘璺戝埌鍏ュ彛琛屼笅闈㈠幓浜嗭級锛岃€屼笖鍙虫爮涓嬫柟涔熻鑴戝浘鍗犵敤銆?
### 两个根因

**鈶?绐勫睆瀹瑰櫒鏌ヨ閲屾湁涓€鏉¤€佽鍒欏湪鎹ｄ贡**

```css
@container(max-width:1200px){
  .dtb-brain>.dtb-brain-svg{top:260px;height:calc(100% - 260px)}
}
```

绐楀彛瀹藉害涓嶈冻 1200px 鏃讹紝瀹冧細鎶婅剳鍥惧己琛屾帹鍒?260px 浠ヤ笅 鈥斺€?姝ｅソ鎶婅鏄剧ず鑴戝浘鐨勭孩妗嗗尯鍩熺暀绌恒€傚凡鍒犻櫎銆?
**鈶?鐢ㄧ櫨鍒嗘瘮鎺ㄧ畻浣嶇疆锛屼絾宸︽爮楂樺害鏄唴瀹硅嚜閫傚簲鐨?*

涔嬪墠鐢?`top: calc(var(--dtb-detail-h) + Npx)` 瀹氫綅鍏ュ彛琛屽拰鑴戝浘锛岃€?`--dtb-detail-h` 鍙槸涓瘮渚嬩笂闄愶紝宸︽爮鐪熷疄楂樺害鐢卞唴瀹瑰喅瀹氾紝涓よ€呮案杩滃涓嶄笂 鈥斺€?浜庢槸璇︽儏妗嗗拰鍏ュ彛琛屼箣闂寸┖鍑轰竴鏁存潯銆?
### 鏀规硶锛氭敼涓虹旱鍚戞祦寮?
鎵撳紑璇︽儏鏃讹紝瀹瑰櫒鍙樻垚 flex 鍒楋紝鐢?`order` 鎺掑簭锛?
| order | 元素 |
|---|---|
| 1 | 宸︽爮銆屼細璇濊鎯呫€嶏紙楂樺害鎸夊唴瀹癸紝`max-height` 灏侀《锛?|
| 2 | 浜斾釜寰呭鐞嗗叆鍙?|
| 3 | 鑴戝浘锛坄flex:1`锛屽悆鎺夊墿浣欓珮搴︼紝瀹藉害 = 宸︽爮瀹藉害锛?|

鑴戝浘绱ц窡鍦ㄥ乏鏍忓唴瀹圭殑**鐪熷疄搴曡竟**涔嬪悗锛屼笉鍐嶆湁浠讳綍鐧惧垎姣旂寽娴嬨€傚彸鏍忋€屽洖澶嶈鎯呫€嶆敼鎴愮粷瀵瑰畾浣嶃€佺嫭绔嬪崰婊″彸渚ф暣楂橈紝涓嶅啀琚剳鍥炬尋鍗犮€?
### 椤烘墜鏀舵嬀浜嗘祴璇?
涔嬪墠杩欎簺甯冨眬绾︽潫鍒嗘暎鍦?`workbench-core-pan` / `workbench-core-alignment` / `workbench-pane-fill` / `workbench-stack-layout` / `workbench-layout` 浜斾釜鏂囦欢閲岋紝姣忔鏀瑰竷灞€閮借鍚屾浜斿锛屾湰杞氨鏄繖鏍锋妸瀹冧滑鏀瑰潖鐨勶紙鍑虹幇璇硶閿欒锛夈€?
现在合并为两个：

- `test/workbench-layout-spec.mjs` 鈥斺€?甯冨眬鎬婚獙鏀讹紙鍧愭爣绯汇€佹嫋鎷姐€佺缉鏀俱€佷袱鏍忓彉閲忋€佺旱鍚戞祦寮忋€佽剳鍥惧搴︺€佸叆鍙ｅ畧鍗級
- `test/workbench-left-column.mjs` 鈥斺€?鏈疆鏍稿績锛氭祦寮忛『搴忎笌鑴戝浘瀹藉害

宸插弽鍚戦獙璇侊細鍘绘帀 `flex-direction:column`锛屼袱涓祴璇曢兘绔嬪埢鎶ラ敊銆?
47 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.72 鑴戝浘鏀惰繘宸︽爮瀹藉害鍐咃紝浣嶄簬銆屽洖鍒拌浼氳瘽銆嶄笅闈?
涓婁竴鐗堟妸鑴戝浘鍋氭垚銆屼袱鏍忓湪涓娿€佹í璺ㄦ暣琛屽湪涓嬨€嶏紝鏂瑰悜閿欎簡銆傝鐨勬槸鑴戝浘璺熺潃宸︽爮璧帮細瀹藉害灏辨槸宸︽爮瀹藉害锛屼綅缃湪宸︽爮鍐呭锛堝惈銆屽洖鍒拌浼氳瘽銆嶆寜閽級鐨勪笅鏂广€?
### 现在的布局

- **浼氳瘽璇︽儏锛堝乏鏍忥級**锛氬搴?`--dtb-side-w`锛堥粯璁?38%锛夛紝楂樺害鐢卞唴瀹瑰喅瀹氾紝鏈€澶?`--dtb-detail-h`锛?6%锛夛紝瓒呭嚭鍐呴儴婊氬姩銆?- **鍥炲璇︽儏锛堝彸鏍忥級**锛氭帴鍦ㄥ乏鏍忓彸渚э紝鍚屾牱鍐呭鑷€傚簲銆乣max-height` 灏侀《銆?- **鑴戝浘**锛歚left:0; width:var(--dtb-side-w)` 鈥斺€?**鍙湪宸︽爮瀹藉害鍐?*锛屼粠 `top:calc(var(--dtb-detail-h) + 6px)` 寮€濮嬪線涓嬪崰婊°€備笉鍐嶆í璺ㄦ暣琛屻€?- **浜斾釜鍏ュ彛**锛氬彧鍗犲乏鏍忓搴︼紝鏀舵垚绱у噾鏍囩锛坄flex:0 1 auto` + 鐪佺暐鍙凤級锛屼笉鍐嶈鎷夋垚绛夊鏁磋銆佷篃涓嶅啀鍘嬬潃鍒嗙晫绾裤€?- **鍒嗛殧鏉?*锛氬彧瑕嗙洊宸︽爮瀹藉害锛屾嫋鍔ㄨ皟鏁翠笂涓嬫瘮渚嬨€?
### 鐩告瘮涓婁竴鐗?
- 涓ゆ爮楂樺害浠庛€屽畾楂?46%銆嶆敼鎴愩€岃嚜閫傚簲 + max-height銆嶁€斺€斿唴瀹瑰皯鏃朵笉浼氭拺鍑轰竴澶у潡绌虹櫧銆?- 鑴戝浘浠庛€屾í璺ㄦ暣琛屻€嶆敼鎴愩€屽乏鏍忓搴﹀唴銆嶃€?- 鍏ュ彛琛屼粠銆岀瓑瀹芥媺婊℃暣琛屻€嶆敼鎴愩€岀揣鍑戞爣绛俱€佸彧鍗犲乏鏍忋€嶃€?
**鍥炲綊娴嬭瘯** `test/workbench-left-column.mjs`锛氱敾甯冨搴﹀繀椤荤瓑浜庡乏鏍忋€佷笂杈圭晫鍦ㄥ乏鏍忓唴瀹逛笅鏂广€佷袱鏍忛珮搴﹁嚜閫傚簲銆佸叆鍙ｈ鍙崰宸︽爮涓旀槸绱у噾鏍囩銆佷腑鏋粛鍦ㄧ敾甯冨潗鏍囩郴鍐呫€傚凡鍙嶅悜楠岃瘉锛氳鐢诲竷妯法鏁磋锛屾祴璇曠珛鍒绘姤銆岀敾甯冨搴﹁绛変簬宸︽爮瀹藉害锛屼笉鑳芥í璺ㄦ暣琛屻€嶃€?
鍚屾鏇存柊浜?`workbench-stack-layout`銆乣workbench-pane-fill`銆乣workbench-layout`銆乣workbench-core-pan`銆乣workbench-core-alignment` 浜斾釜娴嬭瘯鐨勮竟鐣屾柇瑷€銆?1 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.71 鑴戝浘绱ц创浼氳瘽璇︽儏涓嬫柟锛堜笉鏄睆骞曚笅鍗婂尯锛?
涓婁竴鐗堟妸涓ゆ爮楂樺害纭垏鎴?52%锛屽鑷磋剳鍥捐鎺ㄥ埌灞忓箷涓嬪崐鍖恒€佸拰璇︽儏妗嗕箣闂撮殧鐫€涓€澶у潡绌虹櫧銆傛寜鎴浘瑕佺殑鍏跺疄鏄細**绾㈡鐨勯《杈圭揣璐淬€屼細璇濊鎯呫€嶆鐨勫簳杈?*銆?
- 涓ゆ爮楂樺害鏀圭敤 `--dtb-detail-h`锛堥粯璁?**46%**锛夛紝骞跺姞浜?`max-height` 涓?`overflow:auto`锛氬唴瀹瑰皯鏃朵笉浼氭拺鍑哄浣欑┖鐧斤紝鍐呭澶氭椂鍐呴儴婊氬姩銆?- 鐢诲竷涓婅竟鐣屾敼鎴?`top: calc(var(--dtb-detail-h) + 8px)`锛?*绱ц窡鐫€涓ゆ爮鐨勪笅娌?*寰€涓嬮摵婊?鈥斺€?涓棿鍙暀 8px 缂濋殭锛屼笉鍐嶆湁涓€澶у潡绌哄尯銆?- 妯悜鍒嗛殧鏉¤创鍦ㄤ袱鏍忓簳杈逛笂锛坄top: calc(... - 1px)`锛?0px 楂橈級锛屾嫋鍔ㄥ彲璋冧笂涓嬫瘮渚嬶紝鏉炬墜璁颁綇銆?- 浜斾釜鍏ュ彛琛岃创鍦ㄤ袱鏍忓簳杈逛箣鍐咃紙`- 36px`锛夈€?
**鍥炲綊娴嬭瘯**锛氬悓姝ユ洿鏂颁簡 `workbench-stack-layout`銆乣workbench-pane-fill`銆乣workbench-layout`銆乣workbench-core-pan` 鍥涗釜娴嬭瘯鐨勮竟鐣屾柇瑷€锛?6% + calc 鍋忕Щ锛夈€?0 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.70 改成上下分栏：两栏在上、脑图在下，互不遮挡

銆岃剳鍥炬诞鍦ㄤ袱鏍忎箣涓娿€嶈繖涓柟鍚戞斁寮冧簡銆傚畠蹇呴』缁欐暣鍧楃敾甯冨姞 `pointer-events: none` 鍐嶆妸鎸囬拡鍗曠嫭杩樼粰鏌愪簺鍏冪礌锛岀粨鏋滅悆浣撳拰瀵硅瘽鏍忕偣涓嶅姩锛屽眰绾т篃闅剧淮鎶ゃ€傛寜浣犵殑寤鸿鏀规垚涓婁笅鍒嗘爮銆?
### 现在的布局

- 涓婂崐锛氬乏銆屼細璇濊鎯呫€? 鍙炽€屽洖澶嶈鎯呫€嶅乏鍙冲苟鎺掞紝楂樺害鐢?`--dtb-detail-h` 鎺у埗锛堥粯璁?52%锛夈€?- 涓嬪崐锛氳剳鍥惧崰婊″墿浣欏尯鍩燂紝**涓嶈鐩栦换浣曚笢瑗?*銆?- 涓棿涓€鏉℃í鍚戝垎闅旀潯锛屼笂涓嬫嫋鍔ㄨ皟鏁存瘮渚嬶紝鏉炬墜璁颁綇锛坄layout.detailRatio.v1`锛岃寖鍥?30%鈥?5%锛夈€?- 浜斾釜寰呭鐞嗗叆鍙ｈ创鍦ㄤ袱鏍忓簳杈广€佹í璺ㄦ暣琛屻€?
### 涓轰粈涔堣繖鏍锋洿濂?
涓よ€呭湪绌洪棿涓婂氨涓嶉噸鍙狅紝浜庢槸锛?
- **涓嶉渶瑕佷换浣曟寚閽堢┛閫忚ˉ涓?* 鈥斺€?鐢诲竷閲岀殑鐞冧綋銆佸璇濆崱鐗囥€佽繛绾垮叏閮ㄧ収甯稿彲鐐广€佸彲鎷栥€?- 涓灑鍧愭爣浠嶇敱鐢诲竷鍧愭爣绯伙紙`translate(brainView)/scale(k)`锛変繚璇侊紝涓嶄細鍥犱负鍒嗘爮鑰岄敊浣嶃€?- 涔嬪墠閭ｅ `pointer-events: none` / `z-index: 12` 鐨勬潈琛¤ˉ涓?*宸插叏閮ㄥ垹闄?*銆?
**鍥炲綊娴嬭瘯** `test/workbench-stack-layout.mjs`锛氫袱鏍忎笌鐢诲竷蹇呴』鍏辩敤 `--dtb-detail-h` 鍚屼竴缁勮竟鐣屻€佷笉璁告畫鐣欐寚閽堢┛閫忚ˉ涓併€佷笉璁告妸鐢诲竷鎻愬埌涓ゆ爮涔嬩笂銆佸垎闅旀潯鏀逛负 `row-resize` 涓旇兘璁颁綇姣斾緥銆佷腑鏋粛鍦ㄧ敾甯冨潗鏍囩郴鍐呫€?
宸插弽鍚戦獙璇侊細鎶婄敾甯冩敼鍥炪€屾诞鍦ㄤ袱鏍忎箣涓娿€嶏紝娴嬭瘯绔嬪埢鎶ャ€岀敾甯冧粠涓ゆ爮涓嬫部寮€濮嬨€佸崰婊″墿浣欓珮搴︺€嶃€?
鍚屾鏇存柊浜?`workbench-pane-fill`銆乣workbench-core-pan`銆乣workbench-layout`銆乣workbench-core-alignment` 鍥涗釜娴嬭瘯銆?0 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.69 涓ゆ爮閾烘弧銆佹棤绌虹紳锛涚敾甯冩诞鍦ㄤ袱鏍忎箣涓婁笖鍙湁涓灑鎺ユ寚閽?
鎴浘閲屽乏鏍忓唴瀹硅瑁佹帀涓€鍗娿€佸彸鏍忓畬鍏ㄧ湅涓嶅埌锛岃剳鍥句篃娌℃诞涓婃潵銆備袱涓嫭绔嬬己闄峰彔鍦ㄤ竴璧枫€?
### 1. 两栏占位不对

鍙虫爮鐢ㄧ殑鏄?`var(--dtb-reply-w, 34%)`锛屼絾 **`--dtb-reply-w` 浠庢潵娌¤璧嬭繃鍊?*锛屽搴﹀彧鑳介潬 fallback 鐚滐紱鍚屾椂宸︽爮琚啓鎴?38%銆佸彸鏍忎粠宸︿晶鎺ヤ簡涓€鍗?鈥斺€?涓ゆ爮鍔犺捣鏉ヤ笉鍒?100%锛屼腑闂寸暀鍑轰竴鏉＄┖缂濓紝鍐呭琚銆?
鐜板湪锛?- `--dtb-side-w` 涓?`--dtb-reply-w` 閮藉湪 style 涓?*鐪熺殑璧嬪€?*锛屼袱鑰呯浉鍔犳亽绛変簬 `100%`銆?- 宸︽爮 `left:0; width:var(--dtb-side-w)`锛屽彸鏍?`left:var(--dtb-side-w); right:0` 鈥斺€?涓ヤ笣鍚堢紳锛屼笉鍐嶆湁缂濄€佷篃涓嶅啀鏈?6px 鐨勫彸缂濄€?- 楂樺害閾烘弧鍙敤鍖哄煙锛堟墸鎺夊伐鍏锋爮涓庡叆鍙ｈ锛夈€?
### 2. 鑴戝浘娌℃诞鍦ㄤ袱鏍忎笂灞?
鐢诲竷鍘熸潵鍥哄畾鍦?`z-index: 1`锛屼袱鏍忔槸 9锛屾墍浠ヤ竴鐩磋鍘嬬潃銆?
现在画布 `z-index: 12`，浮在两栏之上。但整块 SVG 浮上去会挡住两栏的所有点击，所以：

- SVG 鏈綋 `pointer-events: none`锛?- SVG 閲屾墍鏈夊浘褰?`pointer-events: none`锛堝惁鍒欐槦鐞冧篃浼氭尅浣忎袱鏍忥級锛?- **鍙湁涓灑閭ｄ竴缁?*鎶婃寚閽堟敹鍥炴潵 鈥斺€?瀹冧粛鐒惰兘鎷栥€佽兘鐐癸紙鎷栧畠渚濇棫鏄钩绉绘暣寮犲浘锛夈€?
涓灑鏈韩浠嶅湪 `translate(brainView)/scale(k)` 鍙樻崲缁勯噷锛屽潗鏍囩敱绯荤粺淇濊瘉锛屼笉浼氬洜涓烘诞灞傚寲鑰岄敊浣嶃€?
**鍥炲綊娴嬭瘯** `test/workbench-pane-fill.mjs`锛氫袱涓搴﹀彉閲忓繀椤荤湡鐨勮祴鍊笺€佷袱鏍忕浉鍔犳亽 100%銆佺敾甯?12 楂樹簬涓ゆ爮 9銆佹寚閽堜簨浠跺彧鐣欑粰涓灑銆佷腑鏋粛鍦ㄧ敾甯冨潗鏍囩郴鍐呫€傚凡鍙嶅悜楠岃瘉锛氬垹鎺?`--dtb-reply-w` 鐨勮祴鍊硷紝娴嬭瘯绔嬪埢澶辫触銆?
鍚屾鏇存柊浜?`workbench-core-pan`銆乣workbench-layout` 鐨勭浉鍏虫柇瑷€銆?9 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.68 中枢位置错位修好了（撤销浮层方案，回到坐标系内）

鎴浘閲屼腑鏋㈠亸鍒颁簡闅斿鏄熺悆韬笂銆傛牴鍥犳槸涓婁竴鐗堜负浜嗚涓灑銆屾诞鍦ㄤ袱鏍忎箣涓娿€嶏紝鎶婂畠鎼嚭鐢诲竷 SVG 鍋氭垚浜嗙粷瀵瑰畾浣嶆诞灞傦紝鍐嶇敤 JS 鎸夈€屽鍣ㄥ昂瀵?+ viewBox 鐣欑櫧銆嶅弽绠楀睆骞曞潗鏍囷細

```js
var px = boxW / 2 + (cx + brainView.x - 500) * fit * k
```

浣嗛偅鏃剁敾甯冨凡缁忚瑁佸埌涓ゆ爮涓紳锛?*瀹瑰櫒涓績 鈮?SVG 涓績**锛屽弽绠楀繀鐒跺亸锛屽昂瀵镐篃浼氳窡鐫€閿欍€?
### 鐜板湪鐨勫仛娉?
涓灑**鐣欏湪鐢诲竷 SVG 閲?*锛岀暀鍦ㄥ悓涓€涓彉鎹㈢粍鍐咃細

```js
h('g', { transform: 'translate(brainView.x brainView.y) scale(brainView.k)' }, ...)
```

浣嶇疆鐢卞潗鏍囩郴鏈韩淇濊瘉锛屼笉闇€瑕佷换浣?JS 鎹㈢畻锛屼篃灏变笉浼氬亸銆傚悓鏃讹細

- 鍒犳帀浜嗘墜绠楀睆骞曞潗鏍囩殑 `coreBallStyle`锛?- 鐢诲竷鎭㈠鏁村潡瀹藉害锛坄left:0; right:0; width:100%`锛夆€斺€?瑁佺獎浼氳 viewBox 涓庡鍣ㄤ笉鍐嶅悓蹇冿紝杩欐鏄敊浣嶇殑鍙︿竴鍗婂師鍥狅紱
- 鎷栦腑鏋粛鐒跺钩绉绘暣寮犲浘锛坄setBrainView`锛夛紝鎵€浠ユ嫋鍔ㄦ椂鍏跺畠鑺傜偣鐓ф棫璺熼殢銆?
> 浠ｄ环璇存槑锛氫袱鏍忎粛娴湪鐢诲竷涔嬩笂锛坺-index 9 > 1锛夛紝鐢诲竷搴曢儴浼氳瀹冧滑鐩栦綇涓€閮ㄥ垎銆傝鍚屾椂鍋氬埌銆屼腑鏋㈡诞鍦ㄤ袱鏍忎箣涓娿€嶅拰銆屼綅缃粷瀵瑰噯纭€嶏紝SVG 鍐呴儴鏄仛涓嶅埌鐨勶紙SVG 閲?z-index 瀵瑰悓绾у厓绱犳棤鏁堬級锛岄渶瑕佹妸涓灑鎼嚭鍘诲啀绮剧‘鍙嶇畻 鈥斺€?鑰岀簿纭弽绠椾緷璧栬繍琛屾湡娴嬮噺锛屽鏄撳啀鍋忋€傛墍浠ヨ繖娆′紭鍏堜繚璇?*浣嶇疆姝ｇ‘**銆?
**鍥炲綊娴嬭瘯** `test/workbench-core-alignment.mjs`锛氫腑鏋㈠繀椤诲湪 SVG 鍙樻崲缁勫唴銆佷笉璁稿啀鍑虹幇鎵嬬畻鍍忕礌鐨勪唬鐮併€佺敾甯冨繀椤绘暣鍧楀搴︺€佹嫋涓灑浠嶈骞崇Щ鏁村紶鍥俱€傚凡鍙嶅悜楠岃瘉锛氭妸瑁佷腑缂濇敼鍥炲幓锛屾祴璇曠珛鍒绘姤銆寁iewBox 涓庡鍣ㄤ笉鍐嶅悓蹇冿紝涓灑浼氬亸銆嶃€?
鍚屾鏇存柊浜嗗彈褰卞搷鐨勪簲涓祴璇曘€?8 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.67 拖中枢改成平移整张图；脑图不再被两栏完全盖住

涓や釜闂閮藉嚭鍦ㄤ笂涓€鐗堛€屾妸涓灑鎻愬嚭鐢诲竷銆嶈繖涓敼鍔ㄤ笂銆?
### 1. 鎷栦腑鏋㈡椂鍏跺畠鑺傜偣涓嶈窡鐫€鍔?
涓灑涓轰簡娴湪涓ゆ爮涔嬩笂琚惉鍑轰簡鐢诲竷 SVG锛屼絾鎷栧姩鏃跺彧鏀逛簡娴眰鑷繁鐨?`left/top` 鈥斺€?瀹冨凡缁忎笉灞炰簬閭ｅ紶鍥句簡锛屾墍浠ュ彧鏈夊畠鑷繁鍔ㄣ€?
鏀规硶锛?*鎷栦腑鏋?= 骞崇Щ鏁村紶鑴戝浘**銆?- 鎷栧姩鏀规垚鏇存柊鐢诲竷鐨?`brainView`锛堜笌鎷栧姩鐢诲竷绌虹櫧瀹屽叏鍚屼竴濂楁崲绠楋細灞忓箷鍍忕礌 梅 閫傞厤姣旓級銆?- 涓灑鑷繁鐨勫潗鏍囦篃鐢?`brainView` + 鍥句腑蹇冿紙`cx/cy`锛夋帹鍑烘潵锛屽苟涔樹笂褰撳墠缂╂斁銆?- 浜庢槸鎷栦腑鏋€€佹嫋鐢诲竷绌虹櫧銆佹粴杞缉鏀撅紝涓灑鍜屽叾浣欒妭鐐瑰缁堝悓杩涘悓閫€锛岀浉瀵逛綅缃案杩滀竴鑷淬€?- 浣嶇疆涓嶅啀鍗曠嫭瀛?`layout.corePos.v1`锛堝畠灏辨槸鍥剧殑涓€閮ㄥ垎锛岃窡鐫€瑙嗗浘璧帮級銆?
### 2. 只剩中枢浮着，其它节点看不见

涓ゆ爮鍚堣鍗犳弧 100% 瀹斤紝鐢诲竷琚帇鍦ㄤ笅闈㈠畬鍏ㄩ伄浣忋€?
鏀规硶锛氬彸鏍忔敼鐢ㄧ嫭绔嬪彉閲?`--dtb-reply-w`锛堥粯璁?34%锛夛紝宸︽爮浠嶆槸 `--dtb-side-w`锛堥粯璁?38%锛夛紝涓棿鍓╀笅鐨勪竴鏉′腑缂濅笓闂ㄧ暀缁欒剳鍥撅細

- 鐢诲竷瑁佸埌涓紳锛歚left: calc(var(--dtb-side-w) + 4px)`锛宍right: calc(var(--dtb-reply-w) + 4px)`銆?- 鍘绘帀浜嗘棫鐨?`.has-detail .dtb-brain-svg{width:100%}` 鈥斺€?閭ｆ鏄妸鑴戝浘鐩栨鐨勫師鍥犮€?
**鍥炲綊娴嬭瘯** `test/workbench-core-pan.mjs`锛?- 鎷栦腑鏋㈠繀椤昏皟鐢?`setBrainView`锛屼笉璁稿啀鍙尓娴眰
- 浮层坐标要跟着 `brainView` 与缩放走
- 涓嶈鍐嶅嚭鐜?`width:100%` 鐨勯摵婊¤鍒欙紱涓紳鐨勫乏鍙宠竟鐣屽繀椤婚兘瀵逛笂
- 涓灑浠嶅彧娓叉煋涓€浠姐€佷粛鍦ㄤ袱鏍忎箣涓?
宸插弽鍚戦獙璇侊細鎶娿€屽彧鎸诞灞傘€嶇殑鍐欐硶鏀惧洖鍘伙紝娴嬭瘯绔嬪埢鎶ャ€屾嫋涓灑蹇呴』鏀圭敾甯冪殑骞崇Щ閲忋€嶃€?
47 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.66 涓灑鎻愬埌鐙珛娴眰锛氫笉璁烘敹涓嶆敹璧凤紝閮芥诞鍦ㄤ袱鏍忎箣涓婁笖鍙寜浣忔嫋鍔?
涔嬪墠鐨勫仛娉曟槸銆屼腑鏋㈢敾鍦ㄨ剳鍥?SVG 閲屻€嶏紝鑰?SVG 鐨?`z-index` 鍙湁 1锛屼袱鏍忔槸 9 鈥斺€?浜庢槸涓灑锛堜互鍙婃暣寮犺剳鍥撅級姘歌繙琚袱鏍忓帇浣忥紝閫変腑浼氳瘽鍚庢牴鏈湅涓嶅埌瀹冦€傛敹璧锋椂鍙﹀仛鐨勬偓娴悆鍙堝彧鍦ㄦ敹璧锋€佹墠瀛樺湪銆?
鐜板湪鎶婁腑鏋?*浠庣敾甯?SVG 閲屾暣浣撶Щ鍑烘潵**锛屽仛鎴愪竴涓嫭绔嬬殑娴眰锛?
- `z-index: 16`锛岄珮浜庡乏銆屼細璇濊鎯呫€嶄笌鍙炽€屽洖澶嶈鎯呫€嶏紙閮芥槸 9锛夛紝鎵€浠ュ畠濮嬬粓鐩栧湪涓ゆ爮涓婇潰 鈥斺€?鍙槸**涓灑閭ｄ竴鍧楀尯鍩?*锛屽叾浣欒剳鍥惧唴瀹逛粛鎸夊師鏉ョ殑灞傜骇鏄剧ず锛屼笉浼氭暣涓洊浣忎袱鏍忋€?- 涓嶈鏀惰捣杩樻槸灞曞紑锛?*鎸変綇灏辫兘鎷?*鍒颁换鎰忎綅缃紙浣嶇疆璁?`layout.corePos.v1`锛夈€?- 澶栬浠嶆槸鍘熶腑鏋㈡湰韬紙澶嶇敤 `renderBrainCoreVisual`锛屽惈 3D 鐨偆鐨勭悆浣撲笌鎭掓槦鐜級锛屽叏椤靛彧娓叉煋杩欎竴浠斤紝涓嶄細鍑虹幇涓や釜鐞冦€?- 鐐逛竴涓嬪垏鎹㈡敹璧?/ 灞曞紑锛涘彸閿粛鏄腑鏋㈣彍鍗曪紱`Tab` 鍙仛鐒︺€乣Enter` / 绌烘牸涔熻兘鍒囨崲锛堥敭鐩樺彲鐢ㄦ€т繚鐣欙級銆?- 鏀惰捣鏃剁悆涓嬫柟鏄剧ず銆孨 涓伐浣滃尯銆嶃€?
**鍥炲綊娴嬭瘯**锛氭洿鏂?`workbench-core-ball`銆乣workbench-layout`銆乣workbench-entries`銆乣brain-core-focus-ring` 鍥涘鏂█浠ュ尮閰嶆柊缁撴瀯锛堜腑鏋㈢Щ鍑虹敾甯冦€佸眰绾?16銆佺偣鍑昏涔夊彉涓哄垏鎹€€侀敭鐩樺紑鍏宠窡鐫€娴眰璧帮級銆?
46 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.65 鎮诞鐞冩敼鍥炪€屼腑鏋㈠師鏍枫€嶏紝骞朵笖鍙嚭鐜颁竴涓?
鎴浘閲屽悓鏃跺嚭鐜颁簡鏂瑰潡鐞冨拰鍘熶腑鏋紙甯﹁建閬撶幆閭ｄ釜锛夛紝涓や釜闂涓€璧蜂慨銆?
### 1. 为什么有两个

涓婁竴鐗堢殑鎮诞鐞冩槸**鍙︾敾鐨勪竴涓柟鍧楃悆**锛岃€岀敾甯冮偅棰楀師涓灑鍙潬 CSS 鍔犻€忔槑搴﹁棌璧锋潵銆?D 鐨偆鐨勭悆浣撴槸閫氳繃 `renderBrainSphere` / `renderBrainCrystal` 鐢荤殑锛岀被鍚嶆病琚偅鏉￠殣钘忚鍒欒鐩栵紝鎵€浠ュ畠杩樼湅寰楄 鈥斺€?浜庢槸鐢婚潰涓婁竴涓柟鍧楃悆銆佷竴涓師涓灑銆?
### 2. 改法：中枢绘制抽成一份，两边共用

- 鏂板 `renderBrainCoreVisual(opts)`锛屾妸涓灑閭ｉ鐞冪殑瀹屾暣缁樺埗锛堝厜鏅曘€佽建閬撱€佽繍琛屽姩鏁堛€佷笁濂楃毊鑲ゅ悇鑷殑鐞冧綋銆佷腑鏋㈡枃瀛楋級鏀舵垚涓€涓嚱鏁般€?- **鐢诲竷**鍜?*鎮诞鐞?*閮借皟瀹冿紝澶栬澶╃劧涓€鑷?鈥斺€?涓嶉渶瑕佺淮鎶や袱濂楁爣璁帮紝涔熷氨涓嶄細鍐嶅嚭鐜般€岄殣钘忎簡涓€鍗娿€嶃€?- 鏀惰捣鏃剁敾甯?*鐩存帴涓嶆覆鏌?*涓灑锛坄brainCoreCollapsed ? null : ...`锛夛紝鑰屼笉鏄潬 CSS 闅愯棌锛欳SS 钘忎笉浣?DOM 鑺傜偣锛岃鏁颁笌鏃犻殰纰嶉兘浼氶噸澶嶃€傚叏椤靛缁堝彧鏈変竴浠戒腑鏋€€?- 鎮诞鐞冪敤鍥哄畾鍧愭爣绯伙紙`viewBox 0 0 160 160`銆乣scale: 1`锛夛紝涓嶈窡鐢诲竷缂╂斁锛屽ぇ灏忎笉浼氶殢鍐呭璺冲姩銆?
### 3. 浮在两栏之上

鎮诞鐞?`z-index: 15`锛屽乏銆屼細璇濊鎯呫€嶄笌鍙炽€屽洖澶嶈鎯呫€嶉兘鏄?9锛屾墍浠ュ睍寮€鏀惰捣鍚庡畠閮界洊鍦ㄤ袱鏍忎笂闈€€備粛鍙寜浣忔嫋鍔紙浣嶇疆璁?`layout.corePos.v1`锛夛紝娌℃嫋鍔ㄧ殑閭ｄ竴涓嬪綋鐐瑰嚮灞曞紑锛屽彸閿粛鏄腑鏋㈣彍鍗曘€?
**鍥炲綊娴嬭瘯** `test/workbench-core-ball.mjs`锛?- 涓灑缁樺埗鍙湁涓€浠藉疄鐜帮紝涓旂敾甯冧笌鎮诞鐞冮兘澶嶇敤瀹?- 鏀惰捣鏃剁敾甯冧笉璁稿啀娓叉煋涓灑锛堝彧闈?CSS 闅愯棌浼氱暀涓嬬浜屼唤 DOM锛?- 涓嶅厑璁稿啀鍑虹幇鏃ф柟鍧楃悆鐨勭棔杩?- 鐞冧负 15銆佷袱鏍忎负 9锛涘彲鎷栥€佷綅缃兘璁颁綇銆佺偣鍑诲彲灞曞紑
- 三套皮肤的球体与「中枢」文字都还在

宸插弽鍚戦獙璇侊細鎶?CSS 闅愯棌鐨勫啓娉曟斁鍥炲幓锛屾祴璇曠珛鍒绘姤銆屾敹璧锋椂鐢诲竷涓婁笉鑳藉啀娓叉煋涓灑锛屽彧闈?CSS 闅愯棌浼氱暀涓嬬浜屼唤 DOM銆嶃€?
鍚屾淇浜?`brain-render-smoke` 涓?`workbench-layout` 閲岄殢鏂拌涔夊彉鍖栫殑鏂█锛堟敹璧峰悗鏍稿績鍦ㄧ悆閲屻€佷氦浜掑彉涓烘嫋鍔?鐐瑰嚮锛夈€?
46 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.64 去掉重复入口，修好入口点了没反应

鎴浘閲屼袱涓棶棰橈紝閮藉嚭鍦ㄤ笂涓€鐗堟柊鍔犵殑鍏ュ彛琛屼笂銆?
### 1. 功能重叠

涓婁竴鐗堟妸銆屽緟鎵ц / 宸叉墽琛屻€嶇瓑鍏ュ彛鍔犲埌浜嗕細璇濊鎯呮涓嬫柟锛屼絾**搴曢儴宸ュ叿鏍忛噷閭ｄ唤娌″垹**锛屼簬鏄悓涓€鎵瑰姛鑳戒笂涓嬪悇鍑虹幇涓€娆★紝鐢ㄦ埛涓嶇煡閬撹鐐瑰摢涓€?
- 宸ュ叿鏍忕幇鍦ㄥ彧鍓┿€岃閲庛€嶇浉鍏虫帶浠讹細澶栬璁剧疆榻胯疆銆佺缉灏?/ 鏀惧ぇ銆佺缉鏀剧櫨鍒嗘瘮銆侀噸缃閲庛€?- 浠诲姟绫诲叆鍙ｇ粺涓€鍦ㄤ細璇濊鎯呮涓嬫柟閭ｄ竴鎺掞紝鍙湁涓€浠姐€?- 鍚屾椂鍒犳帀浜嗗伐鍏锋爮閲岀殑銆屽緟纭璁板繂銆嶏紝瀹冧篃鍦ㄩ偅涓€鎺掗噷銆?
### 2. 鐐瑰嚮娌″弽搴?
鏍瑰洜涓嶆槸浜嬩欢娌＄粦涓婏紝鑰屾槸**`click` 鏍规湰娌℃満浼氬彂鐢?*锛氱敾甯冩牴鑺傜偣鍦?`pointerdown` 涓婂紑骞崇Щ锛屽苟瀵圭洰鏍囪皟鐢?`setPointerCapture`銆傚叆鍙ｈ娌℃湁鑷繁鎷︿綇 `pointerdown`锛屼簨浠朵竴鍐掓场涓婂幓灏辫鐢诲竷鎺ョ锛屾寚閽堣鎹曡幏鍚庢祻瑙堝櫒涓嶅啀娲惧彂 `click`銆?
- 鍏ュ彛琛岃ˉ涓?`onPointerDown: stopEvent`銆?- 榻胯疆闈㈡澘鍚屾牱婕忎簡杩欓亾瀹堝崼锛堥潰鏉块噷鐨勬寜閽篃浼氱偣涓嶅姩锛夛紝涓€骞惰ˉ涓娿€?- 椤哄甫鏍稿浜嗗叾浣欐诞灞傦細寰呮墽琛岄潰鏉裤€佸凡鎵ц闈㈡澘銆佸緟鎺堟潈闈㈡澘銆佸垎鏍忓垎闅旀潯銆佷腑鏋㈠皬鐞冮兘宸茶嚜甯﹀畧鍗€?
**鍥炲綊娴嬭瘯** `test/workbench-entries.mjs`锛?- 宸ュ叿鏍忛噷涓嶈鍐嶅嚭鐜颁换浣曚换鍔″叆鍙ｅ瓧鏍凤紝鍙鏈夎閲庢帶浠?- 浜斾釜鍏ュ彛鍙湪鍏ュ彛琛岄噷鍑虹幇锛屽伐鍏锋爮涓嶈鏈夌浜屼唤
- 涓冨潡娴眰锛堝叆鍙ｈ / 寰呮巿鏉冮潰鏉?/ 榻胯疆闈㈡澘 / 鍒嗛殧鏉?/ 涓灑灏忕悆 / 寰呮墽琛岄潰鏉?/ 宸叉墽琛岄潰鏉匡級閮藉繀椤昏嚜宸辨嫤 `pointerdown`
- 四个面板仍然能分别被对应入口打开

宸插弽鍚戦獙璇侊細鍘绘帀鍏ュ彛琛岀殑瀹堝崼锛屾祴璇曠珛鍒绘姤銆屽繀椤昏嚜宸辨嫤 pointerdown锛屽惁鍒欑敾甯冪殑鎷栨嫿浼氬悆鎺?click銆嶃€?
鍚屾椂鏇存柊浜?`brain-executed-tasks` 涓?`brain-scheduled-tasks` 涓や釜鏃㈡湁娴嬭瘯鐨勫畾浣嶈寖鍥达紙鍏ュ彛宸蹭粠宸ュ叿鏍忔尓鍒板叆鍙ｈ锛夈€?
45 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.63 「任务看板」改名「工作台」，并按工作台重排整个脑图页

鏀瑰悕鐨勯儴鍒嗭細渚ф爮鍏ュ彛涓庝富闈㈡澘鍚嶆敼涓?**宸ヤ綔鍙?*锛屽穿婧冨厹搴曟枃妗堜笌鎻掍欢鎻忚堪涓€骞舵洿鏂般€?
### 1. 涓灑杈撳叆妗嗘暣鍧楁惉杩涗腑鏋㈢悆鐨勫彸閿彍鍗?
- 鐢诲竷涓婁笉鍐嶅父椹昏緭鍏ユ銆傚彸閿腑鏋㈠脊鍑虹殑鑿滃崟閲屽氨鏄師鏉ラ偅鏉¤緭鍏ユ锛氫竴鍙ヨ瘽闇€姹傘€佹ā鍨嬮€夋嫨銆佹柊寤哄伐浣滃尯銆佹潵婧愩€佸綊妗ｃ€佹枃浠讹紝鍏ㄩ儴淇濈暀銆?- 鑿滃崟鎸夎緭鍏ユ鐨勫昂瀵告斁瀹斤紙420脳430锛夊苟閲嶆柊澶瑰彇浣嶇疆锛岄伩鍏嶈创杈硅瑁佹帀銆?
### 2. 外观设置收进齿轮

- 宸ュ叿鏍忔渶鍙充晶鏂板榻胯疆鎸夐挳锛岀偣寮€鍚庢槸涓€涓珫鎺掗潰鏉匡紝娴湪宸ュ叿鏍忎笂鏂广€?- 闈㈡澘閲岄泦涓簡锛氬竷灞€鏃嬭浆锛堚喍 / 瑙掑害杈撳叆 / 鈫凤級銆佺毊鑲わ紙铻嶅悎鏄熻建 / 3D 鏄熺悆 / 3D 鏄熺┖杞ㄩ亾锛夈€佺悆浣撴潗璐紙纾ㄧ爞鐜荤拑 / 鍗婇€忔槑娉℃场锛夈€佺嚎璺姩鏁堬紙鍏夋潫 / 鐢垫祦 / 鑴夊啿锛夈€佽儗鏅璁俱€?- 鏃嬭浆鎺т欢宸蹭粠宸ュ叿鏍忕Щ闄わ紱榻胯疆闈㈡澘鎸傚湪鐢诲竷鏍硅妭鐐逛笅锛屽畾浣嶅熀鍑嗘槸鏁村潡鐢诲竷锛屼笉浼氳窡鐫€鏍囬鍖哄亸绉汇€?
### 3. 收起后的中枢变成可拖动的小球

- 鏀惰捣鏁村紶鍥惧悗锛岀敾甯冮噷鐨?SVG 涓灑闅愯棌锛屾敼鐢变竴棰楀皬鐞冩诞鍦ㄤ袱鏍忎箣涓婏紙z-index 15锛屼袱鏍忔槸 9锛夈€?- 鎸変綇鍙嫋鍒颁换鎰忎綅缃紝浣嶇疆璁板湪 `layout.corePos.v1`锛涙病鎷栧姩鐨勯偅涓€涓嬪綋鐐瑰嚮锛岀洿鎺ュ睍寮€鍏ㄩ儴宸ヤ綔鍖猴紱鍙抽敭浠嶇劧鎵撳紑涓灑鑿滃崟銆?
### 4. 涓ゆ爮閾烘弧锛氬乏銆屼細璇濊鎯呫€嶃€佸彸銆屽洖澶嶈鎯呫€?
- 鐢ㄥ叡浜彉閲?`--dtb-side-w` 鎺у埗宸︽爮瀹藉害锛岄粯璁?38% / 62%锛屼袱鏍忛珮搴﹂兘閾烘弧鍙敤鍖哄煙锛堟墸鎺夊簳閮ㄥ伐鍏锋爮涓庡叆鍙ｈ锛夈€?- 涓棿涓€鏉″彲鎷栫殑鍒嗛殧鏉★細鎷栧姩瀹炴椂鏇存柊鏍忓锛屾澗鎵嬭惤鐩?`layout.sideRatio.v1`锛屽弻鍑诲洖鍒?38%銆?- 鍥炲璇︽儏涓嶅啀鍐欐鍐呰仈 left/top/width/height锛堥偅浼氱洊杩囧竷灞€锛夛紝鏃х殑鐙珛鎷栨嫿鎶婃墜涓€骞堕殣钘忋€?
### 5. 浼氳瘽璇︽儏妗嗕笅鏂逛簲涓叆鍙?
浠庡乏鍒板彸锛?*寰呯‘璁よ蹇?路 N**銆?*寰呮墽琛?路 N**銆?*宸叉墽琛?路 N**銆?*寰呮巿鏉?路 N**銆?*寰呯‘璁?路 N**銆?
- 鏈夊緟鍔炴椂鎸夐挳涓婂甫姗欑偣楂樹寒锛岀偣寮€鍚庡乏鏍忓簳閮ㄥ睍寮€瀵瑰簲鍒楄〃銆?- 寰呮巿鏉冩槸鏂板鐨勫畬鏁村垪琛紙涓嶅啀鍙烦绗竴涓級锛氱偣涓€鏉″垏鍒伴偅涓細璇濈獥鍙ｅ鐞嗘巿鏉冿紝璺宠浆鍓嶅厛鎶婇€変腑鎬佽惤鍦ㄨ浼氳瘽涓婏紝涓囦竴璺充笉杩囧幓鍙虫爮浠嶈兘瀹氫綅銆?
**鍥炲綊娴嬭瘯** `test/workbench-layout.mjs`锛氭敼鍚嶃€佽緭鍏ユ浣嶇疆銆侀娇杞敹绾充笌闈㈡澘瀹氫綅銆佷袱鏍忎笌鍒嗛殧鏉°€佷簲涓叆鍙ｃ€佸彲鎷栦腑鏋㈢悆锛岄€愭潯鏂█銆傚悓鏃舵洿鏂颁簡鍙楀奖鍝嶇殑涓変釜鏃㈡湁娴嬭瘯锛堝伐鍏锋爮涓嶅啀鏈夋棆杞?璁板繂鍏ュ彛銆佽彍鍗曞す鍙栧昂瀵搞€佸緟鎵ц鍏ュ彛鐨勯偦灞咃級銆?
44 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.62 婊氳疆缂╂斁涓嶅啀銆屾湁鏃剁伒鏈夋椂涓嶇伒銆?
- 鐜拌薄锛氶紶鏍囨粴杞湪鑴戝浘涓婄缉鏀撅紝鏈夋椂鑳界敤銆佹湁鏃跺畬鍏ㄦ病鍙嶅簲锛屽埛鏂版垨鍒囦竴涓嬮〉绛惧張濂戒簡銆?- 鏍瑰洜锛氭粴杞洃鍚師鏉ユ寕鍦?*鑴戝浘閭ｄ竴灞?DOM** 涓婏紙`brainRef.current`锛夛紝鑰岃剳鍥捐绛夊竷灞€鏁版嵁灏辩华锛坄brainLayoutDataReady`锛変箣鍚庢墠娓叉煋銆傞灞忛偅涓€鍒诲畠杩樹笉鍦紝ref 鏄?`null`锛宔ffect 鐩存帴 `return`锛涘亸鍋?effect 鐨勪緷璧栧彧鏈?`[view]`锛寁iew 涓嶅彉灏卞啀涔熶笉浼氶噸璺?鈥斺€?浜庢槸杩欐銆屾病鎸備笂銆嶄細涓€鐩存寔缁埌 view 鍙樺寲涓烘銆傝繖灏辨槸銆屽疄鏈夊疄鏃犮€嶃€?- 鏀规硶锛氱洃鍚Щ鍒?`document` 涓婏紝鐢?`target.closest('.dtb-brain')` 鍒ゆ柇鎸囬拡鏄惁钀藉湪鑴戝浘鍐咃紝鍐嶅彇閭ｄ竴灞傞噷鐨?`.dtb-brain-svg` 鍋氬潗鏍囨崲绠椼€傛寕杞芥椂鏈轰笌鍏冪礌浣曟椂鍑虹幇褰诲簳瑙ｈ€︼紝娌℃湁绔炴€併€?- 椤哄甫淇帀涓や釜灏忔瘺鐥咃細
  - `deltaY === 0`锛堣Е鎺ф澘妯悜鍒掞級浠ュ墠浼氳褰撴垚銆岀缉灏忋€嶏紝鐜板湪鐩存帴蹇界暐锛?  - 宸茬粡鍒扮缉鏀句笂涓嬮檺锛?.45 / 3锛夋椂涓嶅啀杩斿洖鏂板璞★紝閬垮厤鏃犳剰涔夌殑閲嶅娓叉煋鈥斺€旈偅绉嶃€屽ソ鍍忕偣浜嗘病鍙嶅簲銆嶇殑瑙傛劅涔熶竴骞舵秷澶便€?- 鎺掗櫎鍖哄煙缁存寔鍘熸牱锛氳緭鍏ユ銆佸彸鏍忋€佸洖澶嶆銆佽窡杩涙銆佸伐鍏锋潯銆佸緟鎵ц/宸叉墽琛岄潰鏉裤€佹悳绱㈡銆佺毊鑲よ彍鍗曘€佸悇绫诲脊灞傞噷婊氳疆鐓ф棫褰掑畠浠嚜宸便€?
**鍥炲綊娴嬭瘯** `test/brain-wheel-zoom.mjs`锛氱洃鍚繀椤诲湪 document 涓斾笉渚濊禆 ref锛涙寚閽堝繀椤昏惤鍦?`.dtb-brain` 鍐咃紱鑷甫婊氬姩鐨勫尯鍩熻鎺掗櫎锛沗deltaY=0` 涓嶈Е鍙戯紱涓婁笅闄愪笌杈圭晫涓嶄骇鐢熷浣欐洿鏂帮紱鍍忕礌鈫抳iewBox 鐨勬崲绠椾笌 preventDefault 閮藉湪锛涘伐鍏锋爮鏀惧ぇ缂╁皬鎸夐挳鏈璇激銆傚凡鍙嶅悜楠岃瘉锛氭敼鍥炴寕鍦?`brainRef` 涓婏紝娴嬭瘯绔嬪埢澶辫触銆?
43 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.61 删除「待执行任务」后不再残留在列表里

- 鐜拌薄锛氱偣銆屽垹闄ゃ€嶆彁绀恒€屽凡鍒犻櫎銆嶏紝鍗＄墖鍗磋繕鎸傚湪宸︿笅銆屽緟鎵ц浠诲姟銆嶉噷銆?- 鏍瑰洜锛氫腑鏋㈡病鏈夌‖鍒犻櫎鎺ュ彛銆俙POST /tasks/:id/cancel` 鍙槸鎶婁换鍔?*鍋滃洖 `queued`**锛坄end_reason='stopped'`锛夛紝鑰?`queued` 鍦?legacy3 鎶曞奖閲岃惤鍒般€岃繘琛屼腑銆嶅垪锛屽崱鐗囦緷鐒躲€屾病 session + scheduleAt 娌℃竻銆嶁€斺€斾簬鏄張琚畻鍥炲緟鎵ц銆備篃灏辨槸璇达細涓灑閭ｈ竟纭疄銆屽仠銆嶄簡锛屼絾璁板綍杩樺湪锛屾彃浠惰繖杈规病鏈変换浣曟湰鍦拌璐︼紝鎵€浠ュ垪琛ㄧ収鏃с€?- 鎻掍欢閲屾湰灏辨湁涓€鏉?`dismissedCards`锛堟湰鍦伴殣钘忓凡鍒犻櫎鍗＄墖锛夋満鍒讹紝浣?*鍙涓嶅啓**锛宍setDismissedCards` 浠庢湭琚皟鐢ㄨ繃锛岀瓑浜庢浠ｇ爜銆傝繖娆℃妸瀹冭ˉ瀹屾暣锛?  - 鏂板 `dismissCard(card)`锛氭妸 `cardId 鈫?鍒犻櫎鏃堕棿` 鍐欒繘鐘舵€佸苟钀界洏锛坄dismissedCards.v1`锛夈€?  - 鏂板 `cardDismissed(card)`锛氱粺涓€鐨勫垽瀹氣€斺€斿垹杩囧氨闅愯棌锛涗絾**鑻ュ崱鐗囧湪鍒犻櫎涔嬪悗鍙堣閲嶆柊璺戣繃锛坄launchedAt` 鍙樻柊锛夛紝鑷姩鎭㈠鏄剧ず**锛屼笉浼氳姘镐箙鍩嬫帀銆?  - 鍒犻櫎璺緞 `cancelScheduledCard` 鐜板湪鏄袱姝ワ細鍏堣涓灑鍋滄満锛屽啀鏈湴鏍囪锛?*鏍囪鍦ㄦ彁绀轰箣鍓?*锛屾墍浠ャ€屽凡鍒犻櫎銆嶅嚭鐜版椂鍗＄墖宸茬粡涓嶅湪鍒楄〃閲屻€?  - 涓夊灞曠ず鍏ュ彛缁熶竴鎸?`cardDismissed` 杩囨护锛氳剳鍥剧粺璁″垪 `brainColumns`銆佺湅鏉垮垪鏋勫缓锛坄rawColumns.map`锛夈€佷互鍙?*寰呮墽琛屽垪琛?*鈥斺€旀渶鍚庝竴澶勬鏄湰娆℃紡鎺夌殑鍦版柟锛屼箣鍓嶅畬鍏ㄦ病杩囨护銆?- 椤哄甫淇锛歚dismissedCards` 浠ュ墠瀛樺竷灏斿€硷紝鐜板湪瀛樻椂闂存埑锛屽洜姝ら噸璺戣繃鐨勫崱鑳借嚜宸卞洖鏉ャ€?
**鍥炲綊娴嬭瘯** `test/brain-dismiss-card.mjs`锛?- 鍒犻櫎璺緞蹇呴』鍚屾椂鏈夈€屼腑鏋?/cancel銆嶄笌銆屾湰鍦?dismissCard銆嶏紝涓旀爣璁拌鏃╀簬鎻愮ず
- 涓夊鍏ュ彛閮借繃婊わ紝`visibleCards` 涓嶅緱缁曡繃宸茶繃婊ょ殑鍒楄嚜宸遍噸绠?- `cardDismissed` 鍒ゅ畾锛氭病鍒犺繃/鍒犺繃/鍒犻櫎鍓嶈窇杩?鍒犻櫎鍚庨噸璺?璁版垚 0/绌哄崱锛岄€愭潯楠岃瘉
- `dismissCard`：落盘、连删多张不互相覆盖、空参数不写脏键

宸插弽鍚戦獙璇侊細鎶?`dismissCard` 浠庡垹闄よ矾寰勬嬁鎺夛紝娴嬭瘯绔嬪埢鎶ャ€屽垹闄ゅ繀椤诲悓鏃舵妸鍗＄墖鏍囪涓烘湰鍦板凡鍒犻櫎銆嶃€?
42 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.60 布局角度可以点击自己输入

- 浠ュ墠宸ュ叿鏍忎腑闂撮偅棰椼€?5掳銆嶆寜閽偣涓€涓嬪彧浼氬洖姝ｏ紙鏈€鍒濆彧鍋氫簡銆岀偣涓€涓嬫仮澶嶉粯璁ゆ湞鍚戙€嶏級銆傜幇鍦ㄧ偣瀹?*灏卞湴鍙樻垚杈撳叆妗?*锛屽彲浠ュ～浠绘剰瑙掑害銆?- 浜や簰锛?  - 鐐瑰嚮瑙掑害鎸夐挳 鈫?杩涘叆缂栬緫锛岃嚜鍔ㄨ仛鐒﹀苟鍏ㄩ€夛紝鐩存帴鎵撳瓧鍗冲彲瑕嗙洊
  - **鍥炶溅**搴旂敤 路 **Esc** 鍙栨秷 路 **鐐瑰埆澶勶紙澶辩劍锛?* 涔熺畻纭
  - 鐣欑┖鍥炶溅 = 鍥炴锛堜繚鐣欏師鏉ョ殑鐢ㄦ硶锛?- 瑙ｆ瀽瑙勫垯锛坄parseBrainRotationInput`锛夛細鎺ュ彈 `45`銆乣45掳`銆乣45 搴銆乣-45`銆乣12.5`锛涚粺涓€褰掍竴鍖栧埌 0鈥?59锛坄-45` 鈫?315锛宍450` 鈫?90锛夈€傚～浜嗛潪鏁板瓧涓嶅姩褰撳墠瑙掑害锛屽彧鎻愮ず銆岃搴﹁濉暟瀛楋紝渚嬪 45銆嶃€?- 璁剧疆鍚庡啓 `dsh.my-taskboard.brain.rotation.v1`锛屽埛鏂颁繚鎸侊紱宸﹀彸涓ら 卤15掳 姝ヨ繘鎸夐挳鐓ф棫銆?- 鍥炶溅 / Esc 涔嬪悗浼氳ˉ鍙戜竴娆?blur锛岀敤涓€閬撱€屽凡澶勭悊銆嶆爣璁版尅浣忥紝閬垮厤閲嶅鎻愪氦銆?
**鍥炲綊娴嬭瘯** `test/brain-rotation-input.mjs`锛?3 鏉¤В鏋愮敤渚嬶紙鍚礋瑙掋€佽秴鍦堛€佸皬鏁般€佸害鏁扮鍙枫€佺┖鏍笺€佺暀绌哄洖姝ｏ級+ 5 鏉￠潪娉曡緭鍏ワ紝澶栧姞鎺ョ嚎妫€鏌ワ紙鐐瑰嚮杩涘叆缂栬緫銆丒nter/Esc/blur 閮藉湪銆佽嚜鍔ㄨ仛鐒﹀叏閫夈€佹寔涔呭寲銆佹彁绀烘枃妗堛€佽緭鍏ユ鏍峰紡銆伮?5掳 鎸夐挳鏈鐮村潖锛夈€傚凡鍙嶅悜楠岃瘉锛氭妸鏃ф爣棰樺鍥炲幓锛屾祴璇曠珛鍒诲け璐ャ€?
41 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.59 绉婚櫎鎮诞鐞?
- 鎸夌敤鎴疯姹傛暣浣撳垹闄?0.37.55 鍔犵殑鎮诞鐞冿細缁勪欢 `BrainFloatBall`銆佹ā鍧楃骇鐘舵€佷笌璁㈤槄锛坄floatBallState` / `floatBallListeners` / `floatBallRestore`锛夈€佷綅缃寔涔呭寲锛坄floatball.pos.v1`锛夈€乣layoutSvc`銆乣shell.overlay` 涓婄殑 `my-taskboard.floatball` 娉ㄥ唽锛屼互鍙?6 鏉?`.dtb-float-ball*` 鏍峰紡銆傜浉鍏虫祴璇曟枃浠?`test/brain-float-ball.mjs` 涓€骞跺垹闄ゃ€?- 涓灑鍙屽嚮鏀惰捣 / 灞曞紑銆佸彸閿€屽彧鐪嬩粖澶╄窇杩囩殑宸ヤ綔鍖恒€?*淇濇寔涓嶅彉**锛屾敹璧锋椂涓灑浠嶇暀鍦ㄥ師浣嶃€佸ぇ灏忎笉鍙樸€?
### 椤哄甫淇帀涓€涓妸渚ф爮鎸夐挳鎼炴病鐨勬晠闅?
鍒犻櫎杩囩▼涓竴搴﹀嚭鐜般€屾彃浠舵爮閲岀殑浠诲姟鐪嬫澘鎸夐挳娑堝け銆嶏細鍏堟槸鍒犳帀浜?`layoutSvc` 鐨勫０鏄庯紝鍗寸暀涓嬩簡 `apply()` 閲岀粰 `layoutSvc` 璧嬪€肩殑閭ｄ竴娈靛拰鎮诞鐞冩敞鍐屻€俙apply()` 鍥犳鎶涘嚭 `ReferenceError: layoutSvc is not defined`锛?*鏁翠唤 client 娉ㄥ唽澶辫触**锛宍sidebar.panellist` 鍏ュ彛鍜?`main` 闈㈡澘閮芥病鎸備笂鈥斺€旂晫闈笂娌℃湁浠讳綍鎶ラ敊锛屽彧鏄寜閽病浜嗐€?
现在已彻底清理干净，并新增 `test/brain-registration.mjs` 专门守这条：
- `apply()` 涓嶈鎶涘紓甯?- `main` / `sidebar.panellist` / `shell.overlay` 涓変釜 inject 蹇呴』閮芥寕涓?- 璺戝畬 inject 鍥炶皟鍚庯紝`main` 涓庝晶鏍忓叆鍙ｅ繀椤荤湡鐨勬敞鍐屾垚鍔?- 涓嶈鍐嶆敞鍐屼换浣?`floatball` 鍏ュ彛
- 插件卸载回调也要干净

宸插弽鍚戦獙璇侊細鎶婇偅琛屾畫鐣欒祴鍊煎鍥炲幓锛屾祴璇曠珛鍒绘姤銆宎pply() 鎶涘嚭寮傚父灏辩瓑浜庢暣涓彃浠舵敞鍐屽け璐ャ€佷晶鏍忔寜閽秷澶便€嶃€?
40 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.58 鏀惰捣 / 灞曞紑宸ヤ綔鍖烘椂锛岀悆浣撳ぇ灏忎笉鍐嶈烦鍔?
- 鐜拌薄锛氬弻鍑绘敹璧蜂竴涓伐浣滃尯锛屽墿涓嬬殑鐞冧細涓€璧疯儉澶э紱灞曞紑鍙堢缉鍥炲幓锛屾瘡鍙屽嚮涓€娆¤烦涓€涓嬨€?- 鍘熷洜锛氭暣寮犲浘鐨勭缉鏀炬槸鎸夊唴瀹归噺鍙嶆瘮绠楃殑銆備互鍓嶆敹璧锋槸鎶婅钘忕殑瀛愭爲**浠庡竷灞€鐨?items 閲岀洿鎺ュ垹鎺?*锛屼簬鏄唴瀹瑰彉灏?鈫?缂╂斁鍙樺ぇ 鈫?鎵€鏈夌悆锛堝惈涓灑锛変竴璧峰彉鑳栥€傝繖涓庝箣鍓嶃€屾敹璧峰叏閮ㄥ伐浣滃尯鍚庝腑鏋㈠彉鎴愬ぇ榛戠悆銆嶆槸鍚屼竴涓牴鍥狅紝褰撴椂鍙慨浜嗕腑鏋㈤偅涓€涓叆鍙ｃ€?- 鏀规硶锛氬嚑浣曚竴寰嬫寜**瀹屾暣鏍?*绠楋紝鏀惰捣鍙喅瀹氥€岀敾涓嶇敾銆嶃€?  - `brainLayout` 杩斿洖 `items`锛堝彲瑙侊紝鐢ㄤ簬缁樺埗锛変笌 `allItems / allSessions / pos`锛堝畬鏁达紝鐢ㄤ簬鍑犱綍锛夛紝骞跺甫涓?`hiddenIds` 鏍囪琚棌鐨勫瓙鏍戙€?  - 鍦烘櫙灞傦紙铻嶅悎 / 3D 鏄熺悆 / 3D 鏄熺┖锛夋帴鏀跺畬鏁存爲锛屾墍浠ョ缉鏀句笌鍧愭爣鍦ㄦ敹璧峰墠鍚庡畬鍏ㄤ竴鑷达紱`stableFusionScene` 鐨勭紦瀛橀敭涔熷洜姝や笉鍐嶅洜鏀惰捣鑰屽け鏁堬紝杩為噸鎺掗兘涓嶄細鍙戠敓銆?  - `renderBrain` 閲屽垎鍑?`drawItems / satList` 涓や釜缁樺埗鍒楄〃锛岃妭鐐广€佽繛绾裤€佸厜鏉熴€佸渾鐜€佽鏁颁笌绌虹姸鎬侀兘鏀圭敤瀹冿紱鍑犱綍鐩稿叧鐨勶紙鏍硅妭鐐硅搴︺€佷腑鏋綅缃級浠嶇敤瀹屾暣鏍戙€?- 闄勫甫涓ゅ鍙ｅ緞淇锛?  - 闄嶅櫔闃堝€兼敼鎴愭寜**瀹為檯鐢诲嚭鏉ョ殑鑺傜偣鏁?*锛坄drawItems`锛夊垽瀹氾細鏀惰捣澶х墖瀛愭爲鍚庡彧鍓╁嚑涓悆锛屽氨璇ユ寜鍑犱釜鐞冪殑寮€閿€绠椼€?  - `fullParentOf`锛堢畻銆屽悗缁妭鐐规暟銆嶇敤鐨勫簳绋匡級鎸埌褰掓。涓庛€屽彧鐪嬩粖澶┿€嶈繃婊や箣鍚庯紝閬垮厤鎶婂凡缁忚繃婊ゆ帀鐨勮妭鐐逛篃绠楄繘鍚庣画鏁般€?- 璇箟寰皟锛堟洿鍚堢悊锛夛細鏀惰捣 + 銆屽彧鐪嬩粖澶┿€嶅悓鏃剁敓鏁堟椂锛岃鏀惰捣鐨勯偅涓伐浣滃尯**鑷繁浼氱暀涓?*锛堟敹璧疯棌鐨勬槸瀹冨悗闈㈢殑瀛愭爲锛夛紝浠ュ墠浼氬洜涓鸿繃婊ら『搴忔妸瀹冧竴璧锋姽鎺夈€?
**回归测试**

- 鏂板 `test/brain-collapse-geometry.mjs`锛氭敹璧蜂竴妫?16 涓伐浣滃尯鐨勬爲锛岄€愮偣姣斿鍙鑺傜偣鐨勫潗鏍囥€佹瘡灞傝建閬撳崐寰勩€佷富鐜崐寰勩€佺旱鍚戝帇缂╂瘮銆佸崱鐗囦綅缃紝鏀惰捣鍓嶅悗蹇呴』**瀹屽叏鐩哥瓑**锛涘苟楠岃瘉鍙闆?= 瀹屾暣鏍?鈭?闅愯棌闆嗐€佸睍寮€鍥炴潵閫愪綅杩樺師銆佸線杩斾笁杞笉婕傜Щ銆?- `test/brain-render-smoke.mjs` 澧炲姞鐪熷疄娓叉煋鏂█锛氭敹璧?w1锛堝叾涓嬫寕鐫€ w1a锛夊悗涓灑鍗婂緞蹇呴』涓庢敹璧峰墠涓€鑷达紝灞曞紑鍚庝粛涓€鑷淬€?
40 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.57 去掉点击中枢时出现的边框

- 鐜拌薄锛氱偣涓€涓嬩腑鏋紝鍦嗕笂灏卞鍑轰竴鍦堟槑鏄剧殑杈规銆?- 鍘熷洜锛氫腑鏋㈡槸 SVG 閲岀殑涓€涓?circle锛屼负浜嗘敮鎸佸弻鍑讳笌閿洏鎿嶄綔甯︿簡 `role="button"` 鍜?`tabIndex`銆傜偣涓€涓嬫祻瑙堝櫒灏辨妸鐒︾偣缁欏畠锛宍:focus-visible` 鍛戒腑锛岃€岄偅鏉¤鍒欓噷鍐欎簡 `stroke-width:2.5`鈥斺€旀弿杈逛粠 1.5px 鍔犵矖鍒?2.5px 骞跺彉鎴愰珮浜摑锛岀湅璧锋潵灏辨槸骞崇櫧澶氫簡涓€鍦堣竟妗嗐€?- 鏀规硶锛氱劍鐐硅鍒欏彧淇濈暀 `outline:none`锛堝悓鏃惰鐩?`:focus` 涓?`:focus-visible`锛屾妸娴忚鍣ㄩ粯璁ょ劍鐐规涔熸尅鎺夛級锛屼笉鍐嶆敼鎻忚竟棰滆壊涓庡搴︺€?- 鍒绘剰淇濈暀鐨勶細
  - 收起态的虚线描边——那是「整张图被收起来了」的状态指示，不是焦点环；
  - 鎵嬪瀷鍏夋爣鈥斺€旇鐢ㄦ埛鐭ラ亾杩欎釜鍦嗗彲浠ョ偣锛?  - Enter / 绌烘牸鐨勯敭鐩樺紑鍏斥€斺€斿幓鎺夌劍鐐圭幆涓嶇瓑浜庢斁寮冮敭鐩樺彲鐢ㄦ€э紱
  - 鎮诞鐞冪殑鐒︾偣鐜€斺€斿畠鏄湡姝ｇ殑 button锛岄敭鐩樼敤鎴烽渶瑕佺湅寰楄鐒︾偣銆?- 鏂板 `test/brain-core-focus-ring.mjs` 瀹堜綇杩欏嚑鏉★紝宸插弽鍚戦獙璇侊紙鎶婃棫瑙勫垯鏀惧洖鍘伙紝娴嬭瘯绔嬪埢澶辫触锛夈€?
39 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.56 杩愯鍔ㄦ晥涓嶅啀鍥犱负宸ヤ綔鍖哄彉澶氳€屾暣浣撴秷澶?
- 鐜拌薄锛氳剳鍥句笂銆岃窇璧锋潵銆嶇殑鍔ㄦ晥鍏ㄦ病浜嗏€斺€斾腑鏋笉鍛煎惛銆佹病鏈夊厜鐜拰鐢佃嵎鐜€佹槦鐞冧笉闂€佷俊鍙风數娴佷笉璧般€?- 鍘熷洜锛氳剳鍥炬湁涓€濂楀ぇ鍥鹃檷鍣紑鍏筹紝鑺傜偣鏁拌秴杩囬槇鍊煎氨缁欑敾甯冨姞 `calm` 绫伙紝CSS 閲屾妸閫愯妭鐐瑰姩鐢荤粺涓€鍏虫帀锛堟槦鐞冮棯鐑併€佺缁忎俊鍙枫€佺數娴併€佽兘閲忕幆銆佽矾绾胯剦鍐茬瓑锛夈€傚師鏉ョ殑闃堝€兼槸 **24**锛岃€屽綋鍓嶇櫥璁颁簡 **28** 涓伐浣滃尯锛屼簬鏄暣寮犲浘琚垽鎴愩€屽ぇ鍥俱€嶁€斺€旇繛銆屼腑鏋㈡鍦ㄨ繍琛屻€嶈繖涓渶鍏抽敭銆佷笖鍙崰涓€涓厓绱犵殑淇″彿涔熻涓€璧峰叧鎺変簡銆?- 鏀规硶锛?  1. 闃堝€间粠 24 鎻愬埌 **40**锛屾甯歌妯′笉浼氬啀琚鍒ゆ垚澶у浘銆?  2. 涓灑鑷韩鐨勮繍琛屽姩鏁堬紙鍛煎惛 / 鍏夌幆 / 鐢佃嵎鐜級**姘镐箙璞佸厤闄嶅櫔**鈥斺€旀暣寮犵敾甯冧笂銆岀郴缁熷湪璺戙€嶅彧鏈夎繖涓€涓俊鍙凤紝鑰屼笖鍙槸 3 涓渾锛屾垚鏈彲蹇界暐锛涜妭鐐瑰鐨勬椂鍊欒鍏崇殑鏄€愯妭鐐瑰姩鐢汇€?- 娌℃湁鍔ㄧ殑閮ㄥ垎锛氶€愯妭鐐瑰姩鏁堜粛鐒跺彈 `calm` 淇濇姢锛? 鏉¤鍒欏師鏍蜂繚鐣欙級锛岀獥鍙ｅけ鐒︽殏鍋溿€佺郴缁熴€屽噺灏戝姩鎬佹晥鏋溿€嶄篃閮界収甯哥敓鏁堛€傚崼鏄熸暟閲忎笂闄愰偅濂楅€昏緫锛坄calmSat`锛岄槇鍊?24锛夋槸鍙︿竴鍥炰簨锛屼繚鎸佸師鍊笺€?- 闄勫甫淇锛歚test/brain-collapse-flow.mjs` 鍘熸潵鎶婇槇鍊兼暟瀛楀啓姝诲湪瀹氫綅閿氱偣閲岋紝璋冮槇鍊煎氨浼氳鍒ゆ垚銆宮issing the route-marking block銆嶃€傞敋鐐规敼鎴愬彧璁よ鍙ワ紝涓嶅啀鑰﹀悎鍏蜂綋鏁板€笺€?- 鏂板 `test/brain-motion-calm.mjs`锛氬畧浣忛槇鍊艰冻澶熷銆佷腑鏋㈢壒鏁堜笉琚檷鍣叧鎺夈€侀€愯妭鐐瑰姩鏁堜粛鍦ㄤ繚鎶ゃ€佹殏鍋滀笌鏃犻殰纰嶈鍒欐湭琚墛鎺夈€傚洓鏉￠兘鍋氳繃鍙嶅悜楠岃瘉銆?
38 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.55 收起后保持原大小，并把中枢变成可拖动的悬浮球

**修复：收起后中枢胀成一个巨大的黑球**

- 鍘熷洜锛氫笂涓€鐗堟敹璧锋椂鎶娿€岃妭鐐归泦鍚堛€嶄紶鎴愮┖鐨勭粰甯冨眬灞傘€備腑鏋㈠崐寰勬槸鎸夊唴瀹归噺鍙嶆瘮绠楃殑锛?D 鐨偆鐨勭缉鏀句笉灏侀《锛夛紝鍐呭涓€绌虹缉鏀惧氨椤跺埌鏈€澶у€硷紝鍗婂緞浠?26.6 鐩存帴娑ㄥ埌 81锛岄厤涓婃繁鑹插～鍏呭氨鎴愪簡涓€涓ぇ榛戠悆銆?- 鏀规硶锛氬嚑浣曠収甯哥畻锛屾敹璧峰彧浣撶幇鍦ㄣ€屼笉鐢汇€嶄笂鈥斺€旇建閬撱€佽繛绾裤€佸伐浣滃尯鑺傜偣銆佸璇濆崼鏄熺粺涓€鐢?`contentHidden` 鎺愭帀锛屼腑鏋㈢殑澶у皬銆佷綅缃€佹弿杈瑰畬鍏ㄤ笉鍙樸€傝櫄绾挎弿杈逛繚鐣欙紝涓€鐪艰兘鐪嬪嚭鏄敹璧锋潵浜嗐€?
**鏂板锛氭敹璧峰悗鍙樻垚涓€涓诞鍦ㄦ暣涓?DSH 涓婂眰鐨勬偓娴悆**

- 鎸傚湪 `shell.overlay`锛坮oot 浣滅敤鍩熺殑 overlay 灞傦級锛屾墍浠ュ垏鍒板埆鐨勪細璇濄€佸埆鐨勯潰鏉垮畠閮借繕鍦紝鍍忓井淇?/ 缃戞槗浜戦偅绉嶅皬鍦嗙悆銆?- 鐐逛竴涓?= 鍥炲埌鑴戝浘骞跺睍寮€鍏ㄩ儴宸ヤ綔鍖猴紱鍙屽嚮 = 鍚屾牱鏁堟灉锛涘彸閿笉寮瑰師鐢熻彍鍗曘€?- 鍙互鎷栧埌浠绘剰浣嶇疆锛屾澗鎵嬭浣忎綅缃紙`floatball.pos.v1`锛夛紝鎷栧嚭瑙嗗彛浼氳嚜鍔ㄥす鍥炴潵銆傛嫋鎷芥湡闂寸洿鎺ユ敼 DOM銆佷笉璧?React 娓叉煋銆?- 鐞冧笂甯︿竴涓鏍囷紝鏄剧ず褰撳墠鏀惰捣浜嗗嚑涓伐浣滃尯銆?- 鐪嬫澘鑷繁灏卞湪鍓嶅彴鏃朵笉鏄剧ず鈥斺€旈偅鏃舵敹璧风殑涓灑灏卞湪鐪煎墠锛屽啀椋樹竴涓悆鏄浣欑殑銆?
> 璇存槑锛氭偓娴悆鍦?0.37.49 閲岃鏁翠綋绉婚櫎杩囥€傝繖娆℃槸鎸変綘鐨勬槑纭姹傞噸鏂板疄鐜帮紝浠ｇ爜鏄叏鏂板啓鐨勶紝鍜屾棫瀹炵幇娌℃湁澶嶇敤鍏崇郴銆?
**实现要点**

- 鎮诞鐞冨拰鐪嬫澘鏄袱妫?React 鏍戯紝鎷夸笉鍒板郊姝ょ姸鎬侊紝鎵€浠ョ敤妯″潡绾?`floatBallState` + 璁㈤槄閫氫俊锛岃窡 `boardHost` 鏄悓涓€濂楀仛娉曘€?- 鐐瑰嚮鎭㈠鏃跺厛鎶婃敹璧风姸鎬佸啓杩?localStorage锛屽啀鍒囬潰鏉匡細鐪嬫澘姝ゅ埢鍙兘宸茬粡鍗歌浇锛屾病鏈?setState 鍙皟锛屽彧鏈夋寔涔呭寲灞傝兘淇濊瘉閲嶆柊鎸傝浇鏃舵槸灞曞紑鐨勩€?
**回归测试**

- 鏂板 `test/brain-float-ball.mjs`锛氭樉绀烘潯浠讹紙鏀惰捣涓旂湅鏉夸笉鍦ㄥ墠鍙帮級銆佺偣涓€涓嬫仮澶?+ 鍒囧洖闈㈡澘銆佹嫋鍔ㄤ笉璇Е鎭㈠銆佷綅缃寔涔呭寲銆佽秺鐣屽す鍙栥€佸弻鍑绘仮澶嶃€佸彸閿嫤鎴€佹仮澶嶅悗鐞冩秷澶便€?- `test/brain-render-smoke.mjs` 澧炲姞銆屾敹璧峰墠鍚庝腑鏋㈠崐寰勫繀椤诲畬鍏ㄧ浉绛夈€嶇殑鏂█锛屽苟鎶婃祴璇曠毊鑲ゅ浐瀹氭垚 3D鈥斺€旈粯璁ょ殑銆岃瀺鍚堛€嶇毊鑲ゆ妸缂╂斁灏侀《鍦?0.9锛屽唴瀹瑰彉绌轰篃涓嶄細鑳€澶э紝娴嬩笉鍑鸿繖涓洖褰掋€?- 涓ゅ閮藉仛浜嗗弽鍚戦獙璇侊細鎶婂畧鍗敼鍥炲幓锛屾祴璇曠珛鍒诲け璐ャ€?
37 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.54 涓灑鍙弻鍑绘敹璧?/ 灞曞紑锛屽彸閿彲鍙湅浠婂ぉ璺戣繃鐨勫伐浣滃尯

- 鍙屽嚮鑴戝浘涓績閭ｄ釜銆屼腑鏋€€嶅渾锛氭暣寮犲浘锛堝伐浣滃尯銆佸璇濆崼鏄熴€佽繛绾匡級鍏ㄩ儴鏀惰捣鏉ワ紝鍙暀涓灑涓€涓偣锛涘啀鍙屽嚮灞曞紑銆傝涔変笌鍙屽嚮宸ヤ綔鍖烘敹璧峰瓙鏍戜竴鑷达紝鍙槸灞傜骇钀藉埌鏈€椤跺眰銆傛敹璧锋€佺粰涓灑濂椾竴鍦堣櫄绾匡紝涓€鐪艰兘鐪嬪嚭鏄€屾敹璧锋潵浜嗐€嶈€屼笉鏄€屾暟鎹病浜嗐€嶃€?- 鍙抽敭涓灑锛氬脊鍑恒€屼腑鏋?路 鏁村紶鍥俱€嶈彍鍗?  - **鏀惰捣鍏ㄩ儴宸ヤ綔鍖?/ 灞曞紑鍏ㄩ儴宸ヤ綔鍖?*
  - **闅愯棌浠婂ぉ娌¤窇杩囩殑宸ヤ綔鍖?/ 鏄剧ず浠婂ぉ娌¤窇杩囩殑宸ヤ綔鍖?*锛屼笅闈㈠甫涓€琛屻€屼粖澶╄窇杩?N / 鍏?M 涓伐浣滃尯銆嶏紱浠婂ぉ涓€涓兘娌¤窇杩囨椂璇ラ」绂佺敤锛岄伩鍏嶇偣鍑轰竴寮犵┖鍥?  - 鍙屽嚮鏀惰捣 / 灞曞紑鐨勬彁绀洪」
- 銆屼粖澶╄窇杩囥€嶇殑鍒ゅ畾锛坄brainRanTodayMap`锛夛細浠诲姟鍗′粖澶╁惎鍔ㄨ繃銆佹鍒绘湁浼氳瘽鍦ㄨ繍琛屻€佷粖澶╂湁 ACP 鎵ц璁板綍锛屼笁鑰呭彇骞堕泦銆傚拰銆屽凡鎵ц浠诲姟銆嶉潰鏉跨敤鐨勬槸鍚屼竴濂楀彛寰勩€?- 杩囨护鍙奖鍝嶇粯鍒讹細琚殣钘忕殑宸ヤ綔鍖鸿繛鍚屽畠鍦ㄦ爲涓婄殑**姣嶇骇**涓€璧蜂繚鐣欏垽瀹氾紝淇濈暀鐨勮妭鐐逛細鑷姩甯︿笂鎵€鏈夌鍏堬紝閬垮厤瀛愬伐浣滃尯澶卞幓鎸傞潬鐐广€佸眰绾ц烦鎺夈€傚叧鎺夊紑鍏崇珛鍒诲師鏍锋仮澶嶏紝浠诲姟鍗°€佷細璇濄€佷腑鏋㈡暟鎹竴鐐逛笉鍔ㄣ€?- 杩囨护寮€鐫€鏃讹紝鍙充笂瑙掓瑙堟潯閲屼細澶氫竴涓€屽彧鐪嬩粖澶?路 N銆嶅皬鎸夐挳锛岀偣涓€涓嬪嵆鎭㈠鍏ㄩ儴鈥斺€斿惁鍒欑敤鎴蜂細浠ヤ负宸ヤ綔鍖鸿鍒犱簡銆?- 涓や釜寮€鍏抽兘瀛?localStorage锛坄brain.coreCollapsed.v1` / `brain.hideIdleToday.v1`锛夛紝涓嬫杩涙潵淇濇寔涓婃鐨勬牱瀛愩€?
实现上两处关键改动：

1. `brainLayout(withSessions, collapsedMap, keepOnly)` 鏂板绗笁涓弬鏁般€俙null/undefined` = 涓嶈繃婊わ紱`{}` = 涓€涓兘涓嶇暀锛堜腑鏋㈡敹璧风敤杩欎釜璇箟锛夛紱浼犲叿浣撻泦鍚堝垯鍙暀杩欎簺鑺傜偣鍙婂叾绁栧厛銆傜┖瀵硅薄涓?null 蹇呴』鍖哄垎寮€锛屽惁鍒欍€屽叧鎺夎繃婊ゃ€嶄細鎶婃暣寮犲浘娓呯┖銆?2. `brainLayout` 閲岃繃婊ゆ斁鍦?*褰掓。涓庢敹璧蜂箣鍚?*锛屾寜閭ｅ紶銆岀湡姝ｄ細鐢诲嚭鏉ョ殑鏍戙€嶅啀绠楃鍏堥棴鍖咃紝宸插綊妗ｇ殑鍒嗘敮涓嶄細鍥犱负琚垪鍏ヤ繚鐣欓泦鍚堣€屽娲汇€?
鍥炲綊娴嬭瘯锛堟柊澧?2 涓€佹墿鍏?1 涓級锛?
- `test/brain-core-menu.mjs`锛歬eepOnly 鐨勪竷绉嶈涔夆€斺€斾笉杩囨护銆佺┖闆嗗悎銆佷繚鐣欏崟鐐广€佷繚鐣欐繁灞傜偣銆佷繚鐣欏鍒嗘敮銆佷笌鏀惰捣鍙犲姞銆佷笌褰掓。鍙犲姞銆?- `test/brain-core-menu-actions.mjs`锛氳彍鍗曞紑鍙ｄ綅缃す鍙栵紙鍚瀬灏忚鍙ｏ級銆佽鏁颁笌鐘舵€佸甫鍏ャ€佹枃妗堥殢鐘舵€佺炕杞€佷粖澶╂病璺戣繃鏃剁鐢ㄣ€佺偣鍑诲厛鍏宠彍鍗曞啀鍒囧紑鍏炽€佸弻鍑诲紑鍏崇殑鎸佷箙鍖栦笌鎻愮ず鏂囨銆?- `test/brain-render-smoke.mjs`锛氬湪鐪熷疄娓叉煋閲屾暟 `data-workspace-drop` 鑺傜偣鏁帮紝纭榛樿 2 涓€佹敹璧峰悗 0 涓€佸彧鐪嬩粖澶╁悗 1 涓€佸叧鎺夊悗鍥炲埌 2 涓紱骞舵柇瑷€鏀惰捣鍚庝腑鏋㈡牳蹇冪殑鍗婂緞蹇呴』鏄湁闄愭鏁般€佸弻鍑讳笌鍙抽敭澶勭悊鍣ㄩ兘鍦ㄢ€斺€斿崐寰勪竴鏃﹀彉鎴?NaN锛屼腑鏋㈠氨鐪嬩笉瑙佷簡锛岀敤鎴锋案杩滅偣涓嶅洖鏉ャ€?
36 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.53 淇鎻掍欢鍥炬爣鐐逛笉寮€锛堢湡姝ｇ殑娓叉煋宕╂簝鍘熷洜锛?
- 鐜拌薄锛氫晶鏍忔彃浠舵爮閲岀殑浠诲姟鐪嬫澘鍥炬爣杩樺湪銆佷篃鑳界偣锛屼絾鐐瑰畬鍙充晶涓€鐗囩┖鐧斤紝鑴戝浘杩涗笉鍘汇€?- 鍘熷洜锛歚TaskBoard` 閲屼竴琛?hook 瑙ｆ瀯鍐欓敊浜嗛厤瀵光€斺€?  ```js
  var _l = useState(null)
  var drag = _g[0]      // _g 从未声明
  var setDrag = _g[1]
  ```
  `_l` 澹版槑浜嗘病浜虹敤锛宍drag`/`setDrag` 鍗翠粠涓€涓牴鏈笉瀛樺湪鐨?`_g` 鍙栧€笺€俙TaskBoard` 涓€鎵ц鍒扮 3791 琛屽氨鎶?`ReferenceError: _g is not defined`锛岃 `BoardBoundary` 鍏滀綇锛岀晫闈㈠彧鍓╀竴鍙ャ€屼换鍔＄湅鏉挎覆鏌撳け璐ャ€嶃€傚浘鏍囪兘鏄剧ず鏄洜涓哄畠鐢辨竻鍗曟敞鍐岋紝涓嶈蛋杩欐娓叉煋锛屾墍浠?鍥炬爣鍦ㄣ€佺偣寮€绌?銆?- 涓轰粈涔堜箣鍓嶅嚑杞病鏌ュ嚭鏉ワ細`node --check` 鍙煡璇硶锛宍_g` 璇硶瀹屽叏鍚堟硶锛?2 涓祴璇曢兘鏄潤鎬佸垏鐗囨柇瑷€锛屾病鏈夌湡姝ｆ墽琛?`TaskBoard` 鐨勫嚱鏁颁綋銆傝繖娆℃敼鎴愭妸缁勪欢浠?factory 閲屽彇鍑烘潵銆佸杺鐪熷疄鐨勫伐浣滃尯/浼氳瘽鏁版嵁瀹屾暣璺戜竴閬嶆覆鏌擄紝涓€璺戝氨鐐稿湪 3791 琛屻€?- 鏀规硶锛歚drag`/`setDrag` 鏀逛负浠?`_l` 鍙栧€笺€?- 椤哄甫淇 0.37.52 鐨勪竴涓鍒わ細`brainTaskCounts`/`brainRunning` 鍜?`boardColumns` 鍏跺疄鍚屽 `TaskBoard` 鍑芥暟浣撳唴锛堥兘鍦ㄧ缉杩?6 閭ｄ竴灞傦級锛屽師鏈氨鏄悎娉曢棴鍖咃紝涓嶆槸鑷敱鍙橀噺銆傛柊鍔犵殑 `brainColumns()` 鑷寘鍚€佹棤鍓綔鐢紝浜堜互淇濈暀锛堣缁熻鍑芥暟涓嶄緷璧栨覆鏌撻『搴忥紝鏈韩鏄ソ浜嬶級锛屼絾 0.37.52 閲?璺ㄤ綔鐢ㄥ煙 ReferenceError"鐨勮娉曚笉鎴愮珛锛岀湡姝ｇ殑鍘熷洜鏄湰鏉°€?- 鏂板鍥炲綊娴嬭瘯 `test/brain-render-smoke.mjs`锛氣憼 闈欐€佹壂鎻忥紝绂佹鍑虹幇銆屼粠娌″０鏄庤繃鐨?`_x[0]`/`_x[1]` 瑙ｆ瀯銆嶏紱鈶?鍔ㄦ€佹妸 `TaskBoard` 瀹屾暣娓叉煋涓€閬嶏紝蹇呴』涓嶆姏寮傚父涓旇繑鍥?`div`銆傚凡鍙嶅悜楠岃瘉锛氭妸 `_g` 鏀瑰洖鍘伙紝娴嬭瘯绔嬪埢鎶ュ嚭琛?3791/3792銆?- 34 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.52 淇娓呯悊鍚庤剳鍥炬覆鏌撳穿婧?
- 鐜拌薄锛?.37.51 娓呯悊瀹岀湅鏉夸唬鐮佸悗锛屾墦寮€浠诲姟鐪嬫澘鐩存帴鏄剧ず銆屼换鍔＄湅鏉挎覆鏌撳け璐ャ€嶏紝鑴戝浘鍑轰笉鏉ャ€?- 鍘熷洜锛歚brainTaskCounts()`锛堟槦鐞冧笂鐨勪换鍔℃暟瀛楋級鍜?`brainRunning()`锛堟槦鐞冪殑杩愯鐏級閲岀敤浜?`boardColumns` 杩欎釜鍙橀噺锛岃€屽畠鏄湪鏂囦欢鍚庨潰閭ｄ釜娓叉煋鍑芥暟浣撻噷鎵嶇畻鍑烘潵鐨勫眬閮ㄩ噺銆備袱澶勭浉闅斾笂鍗冭锛岄潬 `var` 鎻愬崌铏界劧鑳?璺?锛屼絾鍙娓叉煋鍑芥暟鎻愬墠杩斿洖銆佹垨鑰呯粺璁″厛浜庢覆鏌撴墽琛岋紝鎷垮埌鐨勫氨鏄?`undefined`锛宍boardColumns.length` 绔嬪埢鎶?TypeError锛岃 `BoardBoundary` 鍏滀綇灏辨垚浜嗛偅鍙ャ€屼换鍔＄湅鏉挎覆鏌撳け璐ャ€嶃€?- 杩欐槸 0.37.51 鍒犵湅鏉夸唬鐮佹椂鐣欎笅鐨勶細鍘熸潵 `boardColumns` 鏄湅鏉垮垪璁＄畻鐨勪骇鐗╋紝缁熻鍑芥暟椤烘墜澶嶇敤浜嗗畠锛涚湅鏉块摼璺竴鍒狅紝杩欎釜璺ㄥ嚱鏁颁緷璧栧氨鏂簡銆?- 鏀规硶锛氭柊澧?`brainColumns()`锛岀洿鎺ヤ粠 `board.columns` 鐜扮畻锛堟寜 `dismissedCards` 杩囨护鎺夎 dismiss 鐨勫崱锛夛紝`brainTaskCounts()` 鍜?`brainRunning()` 鍚勮嚜鍦ㄥ嚱鏁板紑澶?`var boardColumns = brainColumns()`锛屼笉鍐嶄緷璧栧灞傚眬閮ㄩ噺銆?- 鏂板鍥炲綊娴嬭瘯 `test/brain-stats-scope.mjs`锛氣憼 闈欐€佹柇瑷€杩欎袱涓嚱鏁板繀椤昏嚜甯?`var boardColumns = brainColumns()`锛屼笖 `brainColumns` 涓嶅緱寮曠敤 `rawColumns` / `autoCards` / `selectedWs` / `hideArchived` 杩欑被娓叉煋灞€閮ㄩ噺锛涒憽 鐢ㄧ湡瀹炵粨鏋勫疄璺戜笁涓嚱鏁帮紝楠岃瘉琚?dismiss 鐨勫崱涓嶈鍏ャ€佹墜宸ュ崱涓庝細璇濋兘鎸夊伐浣滃尯褰掔被銆佽繍琛岀伅鍙寒鍦ㄨ窇鐨勪細璇濅笂銆傚凡鍙嶅悜楠岃瘉锛氭妸澹版槑鍒犳帀锛屾祴璇曠珛鍒诲け璐ャ€?- 33 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.51 清除看板遗留代码，只保留脑图

- 鎸夈€屽彧瑕佽剳鍥剧姸鎬侊紝鐪嬫澘鐨勫彲浠ュ垹銆嶇殑瑕佹眰锛屾妸 0.37.49 涔嬪悗浠嶇暀鍦?`client.js` 閲岀殑鐪嬫澘娓叉煋閾炬暣鏉℃竻鎺夈€俙client.js` 浠?14029 琛岄檷鍒?12462 琛岋紝鍑?1567 琛屻€?- 鍒犳帀鐨勭湅鏉夸笓灞炲嚱鏁帮細`renderCard` / `renderColumnCards` / `renderFollow` / `renderCardOptions` / `renderCardSkillLine` / `renderCardFiles` / `renderThumbStrip` / `CardLive` / `archiveAutoCard` / `groupCards` / `toggleGroup` / `cardStatus` / `cardStatusText` / `renderAcpAgentOptions` / `renderModeOptions` / `renderModelOptions` / `renderWorkspaceOptions` / `workspaceSkillLabel` / `sessionAgentOf` / `defaultModeLabel` / `defaultAcpAgentTitle`锛屼互鍙婂崱鐗囦氦浜掗摼 `startEdit` / `finishEdit` / `onDragStart` / `onDrop` / `adoptAutoCard` / `submitAdd` / `submitFollow` / `sendManagedFollow` / `deleteCard` / `archiveThenRemove` / `chooseMode` / `chooseModel` / `chooseWorkspace` / `chooseAcpAgent` / `modelValueOf` / `ensureExpanded` / `flowOf` / `chainOf` / `setFollowBusyFlag` / `addFollowFiles` / `removeFollowFile` / `sentFor` / `markHistoryError` / `shortTaskText` / `mergeFlow` / `skillInfoText` / `recentlyLaunched` / `extractExperience` / `modeLabel` / `acpAgentTitle` / `encodeAddressPath` / `insertCard` / `dismissCard` / `dismissSession` / `renderBrainStar`銆?- 涓€璧峰垹鎺夌殑杩樻湁锛歚cols` 鍒楄绠楀潡锛?3 琛岋級銆佺湅鏉垮崱鐗囧彸閿?`menu` 娓叉煋鍧楋紙56 琛岋級涓庡叾 `menu` 鐘舵€?/ `menuRef` / 鍏抽棴 `useEffect`銆佷互鍙?45 鏉＄湅鏉夸笓灞?CSS锛坄.dtb-col` `.dtb-card` `.dtb-body` `.dtb-add` `.dtb-search` `.dtb-group` 绛夛級銆?- 淇濈暀涓嶅姩鐨勮剳鍥捐兘鍔涳細`renderBrain`銆佸崱鐗囩姸鎬佹牱寮?`.dtb-brain-scard`锛堝惈 `.run`/`.via`/`.on`/`.fold`/`.linking`锛夈€佽鏄熻繍琛屾€?`.dtb-brain-planet.run`銆乣.dtb-neural-pill`銆佷慨鏀硅妭鐐归摼 `.dtb-brain-chain`銆佹枃浠跺潪 `renderFileDock`銆乣launchCard` / `terminateBrainTask` / `brainTaskCounts` / `brainRunning`銆佸崱鐗囧鍒犳敼 `addCard` / `patchCard` / `removeCard` / `moveCard`銆佷互鍙婅剳鍥捐嚜宸辩殑鍙抽敭鑿滃崟锛坄.dtb-menu`锛屽伐浣滃尯 / 浼氳瘽 / 瀹屾垚浠诲姟涓夊浠嶅湪鐢級銆?- 鐗瑰埆娉ㄦ剰 `.dtb-menu` 涓嶈兘璺熺潃鐪嬫澘涓€璧峰垹锛氳剳鍥剧殑宸ヤ綔鍖鸿彍鍗曘€佷細璇濊彍鍗曘€佸凡瀹屾垚浠诲姟鑿滃崟閮界敤瀹冿紝鍒犱簡浼氫笁澶勪竴璧峰け鏁堛€?- 鍥涙€佹ā鍨嬶紙`todo` / `queued` / `done` / `running`锛夋病鏈夋敼鍔紝浠嶇敱 `state: typeof task.state === 'string' ? task.state : ...` 鍘熸牱閫忎紶銆?- `toggleView` 淇濈暀涓哄吋瀹瑰嚱鏁帮紙鍙傛暟蹇界暐銆佷竴寰嬭惤鍥?`brain`锛夛紝鍥犱负鍚勫璋冪敤鐐硅繕鍦ㄤ紶鍙傘€?- 椤烘墜淇簡涓や釜鏃╁氨澶辨晥鐨勬祴璇曟柇瑷€锛歚brain-done-menu.mjs` 鍘熸柇瑷€銆岃彍鍗曞彧鏈変袱椤广€嶏紝瀹為檯浠ｇ爜宸插姞鍏ャ€屽綊妗ｄ换鍔°€嶅彉鎴愪笁椤癸紱`brain-executed-tasks.mjs` 鍘熸柇瑷€鍙湁銆屽凡缁撴潫銆嶏紝瀹為檯浠ｇ爜鏃╁凡鍖哄垎銆屽凡鍋滄 路 鏃堕棿銆嶅拰銆屽凡缁撴潫 路 鏃堕棿銆嶃€備袱涓柇瑷€閮藉湪 0.37.50 灏卞凡缁忓け璐ワ紝涓庢湰娆℃竻鐞嗘棤鍏炽€?- `brain-home-archives.mjs` 涓?`brain-layout-bootstrap.mjs` 鐨勬簮鐮佸垏鐗囩粨鏉熸爣璁颁粠 `menu && h('div'` 鎹㈡垚 `memMove && h('div'`锛屽洜涓?menu 鍧楀凡鍒犻櫎銆?- 楠岃瘉锛?2 涓祴璇曞叏閮ㄩ€氳繃锛涙浠ｇ爜鎵弿鍙墿 `neuralSoma` 涓€涓€屾棤璋冪敤鑰呫€嶏紝浣嗗畠鏄?`neural-geometry.mjs` 鐩存帴璋冪敤鐨勶紝灞炰簬瀵煎嚭闈紝淇濈暀銆?
## 0.37.51 淇宓屽 Agent 浠嶇嫭鑷垚鑹诧紙瑙嗛 鈫?鍔ㄧ敾绉戞櫘绫?鈫?super agent锛?
- 鐜拌薄锛歚瑙嗛` 鍜屽畠鐨勫瓙绾?`鍔ㄧ敾绉戞櫘绫籤 鏄悓涓€绉嶉鑹诧紙绱壊锛夛紝鍐嶄笅涓€灞傜殑 `super agent` 鍗存槸鍙︿竴绉嶏紙缁胯壊锛夛紝鍦ㄣ€岃棰戝埗浣溿€嶈繖鏉″垎鏀笂纭敓鐢熸柇浜嗕竴鑺傘€?- 鍘熷洜锛氶厤鑹查敋鐐圭殑鍒ゅ畾鍙寜鏍囬姝ｅ垯鍙栥€屾渶澶栧眰鍛戒腑鑰呫€嶁€斺€擿/(?:agent|鏅鸿兘浣搢鍔╂墜|鎻掍欢鍒朵綔|鎻掍欢寮€鍙?\s*$/i`銆傜湡瀹炴暟鎹噷 `瑙嗛`銆乣鍔ㄧ敾绉戞櫘绫籤 閮戒笉浠?agent 缁撳熬锛屽敮涓€鍛戒腑鐨勬槸 `super agent`锛屼簬鏄畠鑷繁鎴愪簡鍦烘櫙閿氱偣銆?*鏃у洖褰掓祴璇曟病鎶撳埌锛屾槸鍥犱负娴嬭瘯鏁版嵁閲?`瑙嗛` 鐨?`hostTitle` 鎭板ソ鏄?`瑙嗛agent`锛堜篃鍛戒腑姝ｅ垯锛夛紝鏈€澶栧眰鍛戒腑鑰呭彉鎴愪簡 `瑙嗛`锛宍super agent` 灏遍『鐞嗘垚绔犲湴缁ф壙浜嗐€?* 娴嬭瘯閫犵殑鏁版嵁姣旂湡瀹炴暟鎹€屾洿閰嶅悎銆嶏紝鎵€浠ヤ竴鐩寸豢鐏€?- 鏀规硶锛歚brainWorkspaceColors` 涓?`neuralBrainColors` 閮芥敼鎴愬厛鏀堕泦銆岃嚜宸?鈫?鏍广€嶇殑瀹屾暣閾撅紝鍐嶈鍦烘櫙杈圭晫**鍙鏍癸紙depth 0锛夊拰鏍圭殑鐩存帴鍒嗘敮锛坉epth 1锛?*锛涙洿娣辩殑宓屽 Agent 涓€寰嬫部鍒嗘敮缁ф壙銆傝繖鏍锋棤璁虹埗绾у彨浠€涔堝悕瀛楋紝绗笁灞傚強浠ヤ笅閮戒笉浼氬啀鍗曠嫭鍒嗚壊銆?- 椤哄甫锛歚neuralBrainColors` 閲屽悓鏍风殑鍒ゅ畾涓€骞舵敼浜嗭紝涓や釜閰嶈壊鍑芥暟浠庢璇箟涓€鑷达紙姝ゅ墠鍙湁 `brainWorkspaceColors` 鏄疄闄呭湪鐢ㄧ殑閭ｆ潯璺緞锛夈€?- 楠岃瘉锛氭嬁涓灑鐪熷疄 27 涓伐浣滃尯鏁版嵁鍥炴斁锛宍瑙嗛` / `鍔ㄧ敾绉戞櫘绫籤 / `super agent` 涓夎€呭悓涓?`hsl(176 78% 69%)`锛涘啀妯℃嫙銆屾祻瑙堝櫒閲屽凡瀛樼潃 `super agent` 鐨勬棫鑹茬浉 356銆嶇殑鎯呭喌锛岃縼绉诲悗浠嶉噰鐢ㄥ垎鏀壊锛堟棫缂撳瓨涓嶇敓鏁堬紝绗﹀悎鏂囨。鏃㈡湁鎵胯锛夈€?2 涓祴璇曞叏閮ㄩ€氳繃銆?- 娉ㄦ剰锛氳壊鐩哥紦瀛橈紙`localStorage` 鐨?`dsh.my-taskboard.brain.colors.v1`锛夐噷 `super agent` 閭ｆ潯鏃ц褰曚笉浼氳涓诲姩鍒犻櫎锛屼絾宸蹭笉鍐嶅弬涓庡彇鑹诧紱`瑙嗛` 鑷繁鐨勮壊鐩镐繚鐣欎笉鍙樸€?
## 0.37.50 淇敼鑺傜偣閾炬粴鍔ㄦ椂涓嶅啀琚爣棰樻尅浣?
- 淇锛氬彸渚т細璇濊鎯呴噷銆屼慨鏀硅妭鐐?路 N 姝ャ€嶉偅涓€鏉★紝婊戝姩婊氳疆缈昏妭鐐规椂锛屾渶涓婇潰閭ｄ釜鑺傜偣浼氳杩欒鏍囬鍘嬫帀鍗婅锛岀湅涓嶆竻銆?- 鍘熷洜鏄垜涔嬪墠鎶婃爣棰樺仛鎴愪簡 `position:sticky` 閽夊湪閾剧殑椤堕儴锛岃繕缁欏畠鍔犱簡涓€灞備笉閫忔槑鑳屾櫙锛坄background:var(--brain-panel)`锛夈€傝€?`.dtb-brain-chain` 鏈韩鏃㈡槸婊氬姩瀹瑰櫒銆佸張瑁呯潃杩欎釜鏍囬锛屼簬鏄妭鐐瑰線涓婄炕灏遍捇鍒版爣棰樺簳涓嬪幓锛岃閭ｅ眰鑳屾櫙鍚冩帀銆傚綋鍒濈殑鐢ㄦ剰鏄€岀炕鍒板摢閮界煡閬撲竴鍏卞嚑姝ャ€嶏紝浠ｄ环鏄案杩滅湅涓嶈鏈€涓婇潰涓€鏉°€?- 鏀规垚涓ゅ眰锛氬灞?`.dtb-brain-chain` 涓嶅啀婊氬姩锛堝彧璐熻矗鎺掔増涓庤鍒囷級锛屽唴灞傛柊澧?`.dtb-brain-chain-list` 瑁呰妭鐐广€佺敱瀹冭嚜宸辨粴锛宍max-height:112px` 鐨勪笂闄愪篃鎸埌杩欓噷銆傛爣棰樺洖鍒?`position:static`锛岀ǔ绋冲緟鍦ㄦ粴鍔ㄥ尯澶栭潰鈥斺€旀棦涓嶄細琚妭鐐圭洊浣忥紝涔熶笉浼氱洊浣忚妭鐐广€?- 椤哄甫鏀舵帀涓ゅ闅忎箣澶卞幓鎰忎箟鐨勬牱寮忥細閫忔槑鐨偆涓嬬粰閾炬爣棰樺姞鐨勯偅灞傚簳锛堜笉鍐嶅惛椤跺氨涓嶉渶瑕佷簡锛岀暀鐫€鍙嶈€屽湪閫忔槑鑳屾櫙涓婂嚟绌哄涓€鏉¤壊甯︼級锛屼互鍙婃爣棰樼殑 `z-index`銆?- 鏂板鍥炲綊娴嬭瘯 `test/brain-chain-scroll.mjs`锛屾妸杩欎釜缁撴瀯閽夋锛氬灞傚繀椤?`overflow:hidden`銆佸唴灞傚繀椤?`max-height:112px` + `overflow-y:auto`銆佹爣棰樺繀椤绘槸 `position:static` 涓斾笉甯?`background`/`z-index`銆佹暣涓牱寮忚〃涓嶈鍐嶅嚭鐜?`position:sticky`锛屽苟妫€鏌ユ爣璁扮粨鏋勯噷鑺傜偣纭疄琚偅灞傚垪琛ㄥ寘浣忋€佽鏁版爣棰樻槸鍒楄〃涔嬪墠鐨勫厔寮熻妭鐐广€傚凡楠岃瘉锛氭妸鏍囬鏀瑰洖 sticky锛屾祴璇曠珛鍒诲湪 `the counter sits above the list instead of floating over it` 涓婂け璐ャ€?- `brain-dock-fixed.mjs` 涓?`brain-bg-transparent.mjs` 閲屾柇瑷€鏃у啓娉曠殑涓ゅ璺熺潃鏇存柊銆?2 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.49 绉婚櫎璺ㄩ〉鎮诞鐞?
- 鎸夌敤鎴疯姹傛暣浣撳垹闄よ法椤垫偓娴悆鍔熻兘锛?.37.47 鍔犲叆銆?.37.48 鏀圭増锛夈€傜湅鏉垮洖鍒?0.37.46 鐨勬牱瀛愶紝澶ц剳椤垫湰韬病鏈変换浣曟敼鍔ㄣ€?- 娓呮帀鐨勪笢瑗匡細`BrainFab` 缁勪欢銆乣shell.overlay` 閲岄偅鏉?`my-taskboard.fab` 娉ㄥ唽銆佸洓涓寔涔呭寲杈呭姪鍑芥暟銆佷袱涓敭鍚嶅父閲忋€?2 琛?`.dtb-fab-*` 鏍峰紡锛屼互鍙婁笁涓祴璇曪紙`brain-fab-layout` / `brain-fab-scope` / `brain-fab-render`锛夈€傛牳瀵硅繃 `client.js` 閲?`BrainFab` / `BRAIN_FAB` / `dtb-fab` / `my-taskboard.fab` / `鎮诞鐞僠 鍧囦负 0 澶勶紝娌℃湁鍗婃埅娈嬬暀銆?- 鏃х増鏈啓杩涙祻瑙堝櫒鐨?`dsh.my-taskboard.brain.fab.v1` 涓?`.fab.expanded.v1` 涓や釜鍋忓ソ閿紝鍦?`apply` 鍚姩鏃堕『鎵嬫竻鎺夆€斺€斿姛鑳芥病浜嗭紝鍊肩暀鐫€涔熸病鏈変富浜恒€?- 鐪嬫澘鑷韩鍔熻兘鍏ㄩ儴淇濈暀锛歚my-taskboard.surface` 涓婚潰鏉挎敞鍐屻€乣TaskBoardSurface`銆乣renderBrain`銆佸伐浣滃尯鏀惰捣銆佷晶鏍忓叆鍙ｉ兘杩樺湪銆?1 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.46 收起后仍能看到中枢的运行光效

- 淇锛氭敹璧蜂竴涓伐浣滃尯鍚庯紝涓灑鍒板畠涔嬮棿閭ｆ潯杩愯鍏夋晥鏁存娑堝け浜嗐€備緥濡傛敹璧枫€屾牳蹇冭兘鍔涖€嶏紝鑰屽畠涓嬮潰鏈夊璇濆湪璺戞椂锛屼腑鏋⑩啋鏍稿績鑳藉姏鐨勫厜鏁堢湅涓嶅埌銆?- 鍘熷洜鏄偣浜矾寰勭殑寰幆涓€璺笂琛屾椂瑕佹眰鑺傜偣銆屾湁鍧愭爣銆嶏紙`layout.pos[cursor]`锛夛紝鑰屾敹璧峰仛鐨勬伆鎭版槸鎶婇偅浜涜妭鐐逛粠甯冨眬閲屾嬁鎺夈€佹病鏈夊潗鏍囦簡鈥斺€斿惊鐜涓€鍦堝氨閫€鍑猴紝杩炶鏀惰捣鐨勯偅棰楃悆锛堝畠鑷繁杩樼敾鍦ㄧ敾闈笂锛夐兘涓嶇偣浜紝浜庢槸鏁存潯绾挎殫鎺夈€?- 鐜板湪鎸?`fullParentOf`锛堟敹璧峰墠鐨勫畬鏁寸埗瀛愬叧绯伙級涓婅锛屽彧鍦ㄣ€岀‘瀹炰細鐢诲嚭鏉ャ€嶇殑鑺傜偣涓婃墦鏍囪銆傝鏀惰捣鐨勬牴鍥犳浼氭甯哥偣浜紝闅愯棌鐨勫熬宸村彧璺繃涓嶆爣璁扳€斺€斿畠浠湰鏉ュ氨涓嶆覆鏌撱€?- 鍚屼竴涓爣璁拌繕璐熻矗鐞冧綋鐨勮繍琛屾€侊紙`workspaceRunning`锛夛紝鎵€浠ユ敹璧风姸鎬佷笅杩愯涓殑宸ヤ綔鍖轰篃浼氭甯告樉绀鸿繍琛岀伅銆?- 鏂板鍥炲綊娴嬭瘯 `test/brain-collapse-flow.mjs`锛氫粠婧愮爜閲岀洿鎺ュ彇鍑?`markNeuralRoute` 閭ｆ璺戯紝涓嶅彟鍐欏壇鏈紝鎵€浠ユ簮鐮佹敼鍔ㄦ祴璇曚細璺熺潃鍙樸€傝鐩栥€岃鏀惰捣鐨勮妭鐐硅嚜宸变細浜€嶃€岄殣钘忓熬宸翠笉鏍囪銆嶃€屾棤鍏冲伐浣滃尯淇濇寔鐔勭伃銆嶃€岀幆鐘剁埗瀛愪笉姝诲惊鐜€嶃€岄殣钘忚妭鐐逛笅鐨勫璇濆湪璺戜篃鐐逛寒鍒板彲瑙佺鍏堛€嶃€傚凡楠岃瘉锛氭妸 `fullParentOf` 鎹㈠洖 `parentOf`锛屾祴璇曠珛鍒诲湪 `route marking walks the pre-collapse tree` 涓婂け璐ャ€?- 鐪熷疄褰㈢姸鏁版嵁鏍稿锛氭敹璧枫€屾牳蹇冭兘鍔涖€嶅悗锛岀偣浜殑鍙鑺傜偣涓恒€屼腑鏋㈡牴銆佹牳蹇冭兘鍔涖€嶁€斺€斾腑鏋㈠埌鏍稿績鑳藉姏鐨勫厜鏁堝瓨鍦紱闅愯棌鐨勩€屽瓙A銆嶄笉鎵撴爣璁帮紱鏃犲叧宸ヤ綔鍖轰繚鎸佺唲鐏€?1 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.45 收起标记恢复第一版的朴素样式

- 鎸夌敤鎴疯姹傚幓鎺?0.37.43 璧峰姞鐨勬繁鑹插渾搴曪紙`.dtb-collapse-badge-disc`锛夛紝鍥炲埌绗竴鐗堢殑鏍峰瓙锛氫竴鍦堣櫄绾?+ 涓€涓€?銆嶅瓧锛屾病鏈夊埆鐨勮楗般€侰SS 閲岄偅鏉″渾搴曟牱寮忎竴骞跺垹闄わ紝涓嶇暀姝讳唬鐮併€?- 浣嶇疆浠嶆槸 0.37.44 瀹氫笅鐨勩€岀悆鍐呫€佹爣棰樹笂鏂广€嶏紝瀛楀彿涓庤惤浣嶇畻娉曚笉鍙樸€?- 30 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.44 鏀惰捣鏍囪鐨勫姞鍙锋敼鍒扮悆鍐呫€佹爣棰樹笂鏂?
- 浣嶇疆鎸夌敤鎴疯姹傞噸鎺掞細鍔犲彿鍦?*鐞冨唴**銆佸伐浣滃尯鏍囬**涓婃柟**锛?.37.43 鏇炬妸瀹冩寕鍒扮悆澶栭《閮紝鏂瑰悜閿欎簡锛夈€?- 杩欓噷绌洪棿寰堢獎鈥斺€旂悆鍗婂緞鍙湁 15~19px锛屾爣棰樺張鍘嬪湪鐞冨績锛屾墍浠ヤ笉鑳藉啓姝诲亸绉婚噺銆傜幇鍦ㄥ厛绠楀嚭銆岀悆椤跺唴澹併€嶅埌銆屾爣棰樹笂娌裤€嶈繖娈电┖闅欙紝鎶婂姞鍙锋憜鍦ㄧ┖闅欐涓紝瀛楀彿鎸夌┖闅欓珮搴︽敹鏀撅紙`min(9, max(5, 绌洪殭 * .72))`锛夛紝鐞冨澹侀偅鍦堣櫄绾夸繚鐣欎綔鏀惰捣鎻愮ず銆?- 绌洪殭涓嶈冻 3px 鏃跺彧鐢昏櫄绾夸笉鐢诲姞鍙凤紝閬垮厤绯婂嚭鐞冨鎴栧帇鍒版爣棰樸€?- 鏍囬涓婃部鐢ㄧ殑鏄笌鏍囬娓叉煋瀹屽叏鍚屼竴濂楀瓧鍙?鎹㈣绠楁硶锛坄fusionLabelLines`锛夌畻鍑烘潵鐨勶紝涓嶆槸浼扮畻锛屾墍浠ユ崲闀挎爣棰樸€佸眰绾у彉鍖栭兘涓嶄細閿欎綅銆?- 鐪熷疄褰㈢姸鐨?27 涓伐浣滃尯鏁版嵁鏍稿锛?7 涓叏閮ㄧ敾鍑哄姞鍙凤紝鍏ㄩ儴婊¤冻銆屽湪鐞冨唴銆佸湪鏍囬涓婃柟銆佸湪鐞冨績涓婃柟銆嶏紝闆朵笉鍚堟牸銆備竴绾х悆锛氬崐寰?18.9px锛屽姞鍙?9.0px锛岀悆椤?400.9 / 鍔犲彿 409.4 / 鐞冨績 419.9锛涗簩~鍥涚骇鐞冿細鍗婂緞 14.9px锛屽姞鍙?8.2px锛岀悆椤?407.1 / 鍔犲彿 413.8 / 鐞冨績 422.0銆?0 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.43 鏀惰捣鏍囪鐨勫姞鍙锋尓鍒扮悆椤?
- 淇锛氭敹璧峰悗閭ｄ釜銆?銆嶅彿鐢诲湪鐞冨績锛屾濂借宸ヤ綔鍖烘爣棰樺帇浣忥紝鐪嬩笉娓呫€?- 鍔犲彿鏀规寕鍦ㄧ悆椤跺渚э紙鐞冨澹佽櫄绾垮渾鐨勬涓婃柟锛夛紝骞跺湪鍔犲彿鑳屽悗鍔犱簡涓€涓繁鑹插皬鍦嗗簳锛岃瀹冧粠铏氱嚎鍦堜笂娓呮鍒嗗嚭鏉ャ€?- 鍚屾椂淇帀涓€涓昂瀵搁殣鎮ｏ細瀛楀彿鍘熸寜鐞冨緞姣斾緥绠楋紙`w * .26`锛夛紝涓€绾х悆鐩村緞绾?146 鏃剁畻鍑烘潵鏄?38px 鐨勫法鍨嬪姞鍙枫€傜幇鍦ㄦ敼鎴?`min(13, max(8, w * .17))`锛屽疄闄呮覆鏌撶粺涓€钀藉湪 8px 杩欎釜閲忕骇锛屽洓涓眰绾х湅璧锋潵涓€鏍峰ぇ銆?- 鐢ㄧ湡瀹炲舰鐘剁殑 27 涓伐浣滃尯鏁版嵁鏍稿鍑犱綍锛氬姞鍙蜂笌鏍囬鐨勬渶灏忓瀭鐩撮棿闅?11.84px锛堜笉閲嶅彔锛夈€佸姞鍙锋渶楂樼偣 y=82.7锛堝湪 `0 0 1000 700` 鐢诲竷鍐咃級銆佹棤鑺傜偣瓒婄晫銆?0 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.42 淇銆屾敹璧蜂箣鍚庡睍涓嶅紑銆?
- 淇 0.37.41 鐨勭湡鏈?bug锛氬弻鍑绘敹璧锋甯革紝浣嗘敹璧蜂箣鍚庡啀鍙屽嚮灞曚笉寮€锛岀敾闈竴鐩村仠鍦ㄨ鏀惰捣鐨勬牱瀛愩€?- 鍘熷洜鏄瓙瀛欐暟閲忕畻閿欎簡瀵硅薄銆傚弻鍑诲鐞嗛噷鐢?`layout.parentOf` 鏁般€岃繖涓妭鐐规湁澶氬皯涓悗缁€嶏紝鑰屾敹璧锋伆鎭板氨鏄妸閭ｄ簺瀛愬瓩浠?`parentOf` 閲屽垹鎺夌殑鈥斺€旀敹璧蜂箣鍚庡悓涓€涓妭鐐圭畻鍑烘潵姘歌繙鏄?0锛屼唬鐮佹嵁姝ゅ垽瀹氥€屾病鏈夊悗缁彲鏀躲€嶇洿鎺?return锛屽睍寮€鍒嗘敮鏍规湰璧颁笉鍒般€傛敹璧疯兘鐢ㄣ€佸睍寮€涓嶈兘鐢ㄧ殑涓嶅绉板氨鏉ヨ嚜杩欓噷銆?- 鐜板湪 `brainLayout` 棰濆杩斿洖涓€浠?`fullParentOf`锛氭敹璧疯繃婊?*涔嬪墠**鐨勫畬鏁寸埗瀛愬叧绯汇€傚弻鍑讳笌鍙抽敭鑿滃崟閮界敤瀹冪畻瀛愬瓩鏁般€俙brainVisibleParents` 姣忔閮借繑鍥炴柊瀵硅薄锛屾墍浠ヨ繖浠藉簳绋夸笉浼氳鍚庣画杩囨护姹℃煋銆?- 鍥炲綊娴嬭瘯琛ヤ笂銆屾敹璧风姸鎬佷笅浠嶇畻寰楀嚭瀛愬瓩鏁般€嶄笌銆屾敹璧?灞曞紑寰€杩斿娆′笉婕傜Щ銆嶄袱缁勬柇瑷€銆傚凡楠岃瘉锛氭妸 `fullParentOf` 閫€鍥炴寚鍚戞敹璧峰悗鐨?`parentOf`锛屾祴璇曠珛鍒诲湪 `fullParentOf still knows the two descendants` 涓婂け璐モ€斺€旇繖涓柇瑷€纭疄鑳芥姄浣忓師 bug銆?- 鐪熷疄褰㈢姸鐨?27 涓伐浣滃尯鏁版嵁鏍稿锛氭敹璧?w1/w2/x1/y1 鍚?`fullParentOf` 鍒嗗埆绠楀嚭 2/4/1/1 涓悗缁紙鍏ㄩ儴鍙睍寮€锛夛紝鍙跺瓙 z1 绠楀嚭 0锛堟纭湴涓嶅彲灞曞紑锛夛紱涓夋鏀惰捣/灞曞紑寰€杩旂悆浣撴暟 25 鈫?27 鈫?25 鈫?27 鈫?25 鈫?27 绋冲畾涓嶆紓绉汇€?0 涓祴璇曞叏閮ㄩ€氳繃銆?
## 0.37.41 鍙屽嚮宸ヤ綔鍖烘敹璧?/ 灞曞紑瀹冨悗闈㈢殑鎵€鏈夌嚎璺?
- 鏂板锛氬弻鍑讳竴涓伐浣滃尯鏄熺悆锛屾妸瀹冨悗闈㈢殑鏁存５瀛愭爲鈥斺€斿瓙宸ヤ綔鍖恒€佸瓩宸ヤ綔鍖衡€︹€︿互鍙婃寕鍦ㄨ繖浜涜妭鐐逛笂鐨勫璇濆崱鐗団€斺€斾竴璧蜂粠鐢婚潰涓婃敹璧锋潵锛屽彧鐣欏畠鑷繁褰撳叆鍙ｏ紱鍐嶅弻鍑讳竴娆″師鏍峰睍寮€銆傛敹璧锋椂缁欏嚭鎻愮ず锛屽啓鏄庢敹璧蜂簡澶氬皯涓悗缁妭鐐广€?- 鏀惰捣鏄暣妫靛瓙鏍戣€屼笉鏄竴灞傦細鍙屽嚮銆孌SH鎻掍欢鍒朵綔銆嶈繖绉嶆寕鐫€鍑犲崄涓璇濄€佷笅闈㈣繕鏈変竴涓插瓙宸ヤ綔鍖虹殑鑺傜偣锛屼竴娆″氨鑳芥妸閭ｄ竴鐗囧叏閮ㄦ敹骞插噣銆傚彾瀛愭槦鐞冩病鏈夊悗缁彲鏀讹紝鍙屽嚮浠嶇劧鍙仛閫変腑锛屼笉浼氭妸鐢婚潰鐐圭┖銆?- 鏀惰捣闆嗗悎鎸?workspaceId 瀛樺湪 `dsh.my-taskboard.brain.collapsed.v1`锛屽埛鏂板悗淇濇寔銆傚彧瀛樸€岃鍙屽嚮鏀惰捣鐨勬牴銆嶏紝鍏蜂綋钘忓摢浜涘瓙瀛欐瘡娆℃寜褰撳墠鍙鏍戠幇绠椻€斺€旀墍浠ュ綊妗ｃ€佸垹闄ゅ伐浣滃尯銆佹敼鍔ㄧ埗绾т箣鍚庝笉浼氱暀涓嬫寚鍚戝凡娑堝け鑺傜偣鐨勯檲鏃ч敭銆?- 鏀惰捣鍙奖鍝嶇粯鍥撅細涓灑閲岃褰曠殑鐪熷疄鐖跺瓙鍏崇郴銆佷細璇濄€佷换鍔″崱涓€姒備笉鍔紝灞曞紑鍚庨€愬瓧鑺傚鍘熴€傝繃婊ょ偣鏀惧湪褰掓。杩囨护涓庡彲瑙佺埗绾у綊涓€涔嬪悗锛屽洜姝ゅ凡褰掓。鐨勫垎鏀笉浼氳銆屾敹璧枫€嶈繛甯﹀娲汇€?- 瑙嗚鏍囪瘑锛氳鏀惰捣鐨勫伐浣滃尯鍦ㄧ悆澶栧涓婂涓€鍦堣櫄绾夸笌涓€涓€?銆嶈鏍囷紝`title` 鎻愮ず琛ヤ笂銆屽悗缁凡鏀惰捣锛堝弻鍑诲睍寮€锛夈€嶏紝`aria-label` 涔熷甫涓婅繖鍙ャ€?- 鍙抽敭鑿滃崟鏂板銆屾敹璧峰悗缁?路 N / 灞曞紑鍚庣画 路 N銆嶄竴椤癸紝N 鏄悗缁妭鐐规暟锛涙病鏈夊悗缁妭鐐规椂璇ラ」缃伆骞舵彁绀恒€岃繖涓伐浣滃尯娌℃湁鍚庣画鑺傜偣鍙敹銆嶃€傝彍鍗曢」涓庡弻鍑诲叡鐢ㄥ悓涓€濂楃姸鎬併€?- 瀹炵幇瑕佺偣锛氭敹璧烽棴鍖呭湪 `brainLayout(withSessions, collapsedMap)` 閲屽氨鍦板睍寮€锛屼笉璋冪敤妯″潡绾ц緟鍔╁嚱鏁扳€斺€旇繖涓嚱鏁颁細琚涓祴璇曞崟鐙娊杩?vm 娌欑锛岄偅閲屽彧鏈夎嚜甯︿緷璧栥€俙brainDescendantCount` 浠嶇暀鍦ㄦā鍧楃骇渚涙彁绀烘枃妗堜娇鐢ㄣ€?- 鏂板鍥炲綊娴嬭瘯 `test/brain-collapse-subtree.mjs`锛堝灞備竴璧锋敹銆佸彾瀛愭棤鍓綔鐢ㄣ€佺湡瀹炵埗瀛愬叧绯讳笉鍔ㄣ€侀檲鏃ч敭涓庡綊妗ｄ簰涓嶅共鎵般€佷笉浼犵浜屼釜鍙傛暟鏃惰涓轰笉鍙橈級锛?0 涓祴璇曞叏閮ㄩ€氳繃銆傜湡瀹炲舰鐘剁殑 27 涓伐浣滃尯鏁版嵁涓嬫牳瀵癸細鏀惰捣 w1 鎭板ソ鍑忓皯 2 涓悆浣撲笌 3 寮犲崱鐗囷紝涓庡叾鍚庣画鑺傜偣鏁颁竴鑷淬€?
## 0.37.40 移除「缩紧轨道」，恢复默认轨道间距

- 绉婚櫎 0.37.36 寮曞叆鐨勩€岀缉绱ц建閬撱€嶆寜閽笌鏁村鏀剁揣鍔熻兘銆傛寜鐢ㄦ埛瑕佹眰澶嶅師鍒拌鍔熻兘鍑虹幇涔嬪墠鐨勭姸鎬侊細涓嶅啀鏈夋寜閽€佷笉鍐嶆湁闂磋窛妗ｄ綅銆佷笉鍐嶅啓鏈湴瀛樺偍 `dsh.my-taskboard.brain.orbitgap.v1`銆傜浉鍏充唬鐮佸叏閮ㄥ垹闄も€斺€擿BRAIN_ORBIT_GAP_KEY` / `_MIN` / `_MAX` / `_STOPS` 甯搁噺銆乣nextBrainOrbitGap` / `normalizeBrainOrbitGap` / `readBrainOrbitGap` 涓変釜杈呭姪鍑芥暟銆乣brainOrbitGap` 鐘舵€佷笌 `setBrainOrbitGapValue`銆佸伐鍏锋爮鎸夐挳銆乣radialBrainScene` 閲岀殑鏁存鏀剁揣涓庝簩鍒嗘煡鎵俱€乣brainLayout` 閲屼袱澶勬寜绯绘暟缂╂斁鐨勫眰闂磋窛锛屼互鍙婂満鏅紦瀛?key 閲岀殑 `layout.orbitGap`銆?- 淇濈暀鍚屾湡椤哄甫淇ソ鐨勩€屽璇濆崱鐗囪创鐞冨澹併€嶏細鍗＄墖鐜崐寰勪笅闄愪负銆岀悆鍗婂緞 + 鍗＄墖鍗婂 + 14銆嶏紝鐩搁偦宸ヤ綔鍖哄崱鐗囨挒鍦ㄤ竴璧锋椂娌垮垏绾块敊寮€銆傝繖涓棶棰樹笌鏈姛鑳芥棤鍏筹紝鏄崱鐗囨湰鏉ュ氨鏈変竴鍗婃彃鍦ㄧ悆浣撻噷锛涜繕鍘熷畠浼氳鍗＄墖閲嶆柊鍩嬭繘鐞冧綋锛屾墍浠ユ寜鐢ㄦ埛閫夋嫨淇濈暀銆?- 灞傞棿璺濆洖鍒板浐瀹氬€硷細`radialBrainScene` 鐨勫鎵╂闀?24 / 鍖呯粶浣欓噺 6锛宍brainLayout` 鐨?122 / 108锛宍brainLayout` 鐨勫彟涓€澶?24 / 6锛屽潎涓嶅啀涔樹换浣曠郴鏁般€俙radialBrainScene` 涔熶笉鍐嶈鍙?`layout.orbitGap`銆?- 鍦烘櫙缂撳瓨 key 鐨勭毊鑲ゆ爣璇嗕粠 `radial3d-adaptive-compact-orbits-v7` 鍗囧埌 `v8`锛岀‘淇濆埛鏂板悗涓嶅懡涓棫鍑犱綍缂撳瓨銆?- 29 涓洖褰掓祴璇曞叏閮ㄩ€氳繃銆傛祴璇曟柇瑷€ `dialogue cards sit outside the sphere wall` 涓?`sparse root layouts do not reserve a large empty hub gap` 淇濈暀锛屽洜涓哄畠浠牎楠岀殑姝ｆ槸涓婇潰淇濈暀鐨勩€屽崱鐗囧湪鐞冨澹併€嶈涓恒€?
## 0.37.35 鏂板璇濆湪澶ц剳椤典笂鐪嬪緱瑙?
- 淇銆屾柊瀵硅瘽娌℃湁鏄剧ず鍦ㄥぇ鑴戦〉闈㈤噷銆嶏細鏂板璇濆叾瀹炰竴鐩村湪鍥句笂锛屽彧鏄崱鐗囪鍘嬪埌 33脳7 鍍忕礌銆佽繛 9.5px 鐨勬爣棰樺瓧閮借涓嶄笅锛岀湅涓婂幓灏卞儚涓嶅瓨鍦ㄣ€傜湡瀹炴暟鎹噷 `DSH鎻掍欢鍒朵綔` 涓€涓伐浣滃尯鎸備簡 45 涓璇濓紝鎵囧舰鎺掑竷璺濈鎸?`count 脳 24` 娑ㄥ埌 1080锛屽叏灞€缂╂斁琚揩鍘嬪埌 0.22锛屾墍鏈夊崱鐗囦竴璧风缉鎴愪竴鏉＄粏绾裤€傜幇鍦ㄦ墖褰㈣窛绂诲皝椤?300銆佹挒浣嶉伩璁╀粠 18px脳256 娆℃敹鎴?10px脳12 娆★紝鍚屾牱鏁版嵁涓嬪崱鐗囧洖鍒?90脳19 鍍忕礌锛岃兘鏄剧ず銆屽伐浣滀腑鏋㈡彃浠舵帹鈥︺€嶈繖鏍风殑鏍囬銆?- 鍚屼竴宸ヤ綔鍖哄唴鏀逛负鎸夋渶杩戞椿鍔ㄦ帓搴忥紙鍘熷厛 3D 鐨偆鎸変細璇?id 鐨勫瓧鍏稿簭鎺掞紝鏂板璇濅細闅忔満鍩嬪湪鍑犲崄寮犲崱閲岋級銆傜幇鍦ㄦ柊寮€鐨勫璇濆浐瀹氭帓鍦ㄧ涓€涓綅缃紝鏃堕棿鎴冲吋瀹规绉掓暟涓?ISO 瀛楃涓诧紝鍚屾椂闂村啀鐢?id 鍏滃簳淇濊瘉钀戒綅绋冲畾銆?- 瀵硅瘽澶氱殑鏄熺悆涓嶅啀鎶婂叏閮ㄥ崱鐗囨憡寮€锛?D 鐨偆鎸夊伐浣滃尯鏁伴噺鐣欏悕棰濓紙鏈€澶?6锝?0 涓級锛屽叾浣欐姌鎴愩€?N銆嶈鏁板崱銆傛姌鍙犲崱鐜板湪浼氱湡姝ｇ敾杩涜瀺鍚?/ 鏄熺┖鍦烘櫙锛堝師鍏堣鍦烘櫙灞傜洿鎺ヨ繃婊ゆ帀锛岀瓑浜庢倓鎮勬秷澶憋級锛屽竷灞€灞傛病缁欑殑鎶樺彔鍗′篃鑳介潬鍑犱綍鏁版嵁鍏滃簳鏄剧ず銆?- 鏂板 `test/brain-session-card-legibility.mjs`锛氭柇瑷€鍗＄墖楂樺害瑁呭緱涓嬪瓧鍙枫€佹嫢鎸ゅ伐浣滃尯蹇呴』鎶樺彔銆乣+N` 鐨勬暟瀛楃瓑浜庣湡姝ｆ姌鍙犵殑鏁伴噺銆佹渶鏂颁細璇濇帓鍦ㄧ涓€浣嶃€佷紶杩涙潵鐨勬暟缁勯『搴忎笉褰卞搷钀戒綅銆両SO 鏃堕棿鎴冲悓鏍锋寜鏈€杩戞椿鍔ㄦ帓搴忋€?
## 中枢球体与母子工作区分组

- 淇 super taskboard 鍒嗘敮鏁寸粍瀵硅瘽缂哄け鐨勫疄闄呭師鍥狅細瑙嗛鍒朵綔浠嶅紩鐢ㄥ凡浠庡涓诲垹闄ょ殑涓婄骇 work锛屽師濮嬪竷灞€娌℃湁涓鸿瀛愭爲鍒嗛厤鍧愭爣锛屽璇濊鎻愬墠涓㈠純锛涙槦绌虹毊鑲ら殢鍚庝慨澶嶅绔嬪眰绾э紝鍙仮澶嶄簡鐞冧綋銆傜幇鍦ㄥ湪鍒嗛厤鐞冧綋鍧愭爣鍜屽璇濅箣鍓嶇粺涓€瑙勮寖褰撳墠鍙鐖剁骇锛屼慨澶嶇己澶辩鍏堜笌寰幆鍏崇郴锛屼粎褰卞搷缁樺浘锛屼笉淇敼涓灑瀛樺偍鐨勮蹇嗙埗绾с€備娇鐢ㄥ綋鍓嶇湡瀹炲師鐢熺櫥璁版暟鎹疮绌垮師濮嬪竷灞€涓庢槦绌哄竷灞€楠岃瘉锛宻uper taskboard 鐨?4 鏉′細璇濆叏閮ㄤ繚鐣欙紱鏂板娣卞眰鍒嗘敮缂哄け椤跺眰绁栧厛鐨勫洖褰掓渚嬨€?
- 琛ュ厖澶辫触浼氳瘽鐨勫浘璋卞厹搴曪細瀹夸富鎽樿鍒楄〃缂哄け鏃讹紝浣跨敤褰撳墠宸ヤ綔鍖哄凡纭鐨勪細璇?ID 鍜屽凡鏈夋墽琛岃褰曚繚鐣欏璇濆崱鐗囥€傚彧琛ュ厖鐪熷疄瀛樺湪涓旀湁鎵ц璇佹嵁鐨勪細璇濓紝涓嶅垱寤轰换鍔°€佷笉淇敼浼氳瘽銆佷笉鎶婃棫杩愯鏍囪褰撴垚褰撳墠杩愯鐘舵€侊紱鎵嬪姩褰掓。浠嶇敓鏁堛€傞拡瀵硅棰戝垎鏀凡鍙鏍稿鍘熺敓鐧昏銆佹棩蹇楀拰褰掓。鐘舵€侊紝鍥炲綊瑕嗙洊鎽樿绌哄垪琛ㄦ椂鐨勫崱鐗囨樉绀恒€?
- 淇浼氳瘽涓庡凡鎵ц浠诲姟婕忔樉绀猴細褰掑睘璇嗗埆鍏煎鍘嗗彶鍘熺敓宸ヤ綔鍖?ID 鍜屾棫鐩綍锛屽悎骞跺悓涓€閫昏緫宸ヤ綔鍖哄叏閮ㄥ師鐢熻韩浠界殑浼氳瘽鍒楄〃銆傝剳鍥捐鍙?IDs 涓庝細璇濇憳瑕佺殑骞堕泦锛屼腑鏂?/ 鏈懡鍚嶄絾宸叉墽琛岀殑浼氳瘽缁х画鏄剧ず锛涜繍琛屼細璇濅紭鍏堣繘鍏ュ彲瑙佸悕棰濄€傛墽琛屽巻鍙蹭笉鍐嶉檺浜?ACP锛岀撼鍏ュ涓婚潪绌虹櫧鍘嗗彶鍙婂凡鎺ュ彈杩愯锛屼繚鐣欏悓涓€娆℃墽琛屽垹闄ら殣钘忋€佺湡姝ｉ噸鏂版墽琛屾墠鎭㈠鐨勮鍒欍€傝繘鍏ヨ剳鍥炬垨鍒囨崲鎵ц浠诲姟寮圭獥鏃跺埛鏂板師鐢熷厓鏁版嵁锛屼笉鎵撳紑浼氳瘽鎺у埗鍣ㄣ€?
- 淇鏂板姣嶅伐浣滃尯瀵艰嚧杞ㄩ亾鍗婂緞绐佸锛氬彇娑堝浐瀹氭墖鍖哄す瑙掔洿鎺ュ弽鎺ㄦ暣鍦堝崐寰勶紝鏀逛负鎸夊疄闄呯悆浣?/ 瀵硅瘽杞ㄩ亾鍗犵敤鍒嗛厤鍦嗗懆瑙掑害锛岃搴︿笉澶熸椂鍏堥噸鏂板垎閰嶇┖闅欙紝鍐嶆寜鐪熷疄瀹归噺涓庡唴鍦堥伩璁╂墿澶у崐寰勩€備繚鐣欏悓灞備腑鏋㈠叡杞ㄣ€佸垎鏀繛缁帓鍒楀拰姣嶇骇鏂瑰悜鍋忓ソ銆傚洖褰掕鐩栬繛缁柊澧?12 涓瘝宸ヤ綔鍖哄強 20 缁勪笉鍧囪　澶氬眰鐩綍锛屾鏌ュ崐寰勫彉鍖栧拰闃查噸鍙狅紱娴忚鍣ㄩ獙璇佸瘑闆嗗璇濅笌鍔ㄧ敾銆?
- 淇閲嶆柊娣诲姞瀛愬伐浣滃尯鐨勬樉绀猴細鏍规嵁鏂板師鐢熷伐浣滃尯鐨勫垱寤烘椂闂存竻鐞嗘洿鏃╃殑鍚岃韩浠?/ 鍚岃矾寰勫綊妗ｈ褰曪紝姝ｅ父鍒锋柊涓嶄細鎭㈠浠嶈涓诲姩褰掓。鐨勫伐浣滃尯銆傚垱寤烘垚鍔熷悗鐭湡淇濈暀瀹夸富纭杩斿洖鐨勮妭鐐癸紝閬垮厤瀹夸富鍒楄〃灏氭湭鏇存柊鏃惰璇綋鎴愬凡鍒犻櫎銆傚洖褰掕鐩栨棫韬唤澶嶇敤銆佽矾寰勫尮閰嶃€侀噸鏂板綊妗ｅ拰鍏朵粬褰掓。淇濈暀銆?
- 鏂板鐙珛銆岀悆浣撱€嶅瑙傛寜閽紝娌跨敤鑳屾櫙鎸夐挳鏍峰紡锛屾棤绠ご銆傛槦绌鸿建閬撶毊鑲ゅ彲閫夋嫨銆岀（鐮傜幓鐠冦€嶆垨銆屽崐閫忔槑娉℃场銆嶏紝鏈湴淇濆瓨閫夋嫨銆傛场娉￠檷浣庡唴閮ㄥ～鍏咃紝淇濈暀閫忔槑钖勮竟銆佸弽鍏夈€佹枃瀛椼€佷腑鏋㈠唴閮ㄥ厜鏍镐互鍙婅繍琛?/ 閫変腑鐘舵€侊紱鍒囨崲鏉愯川涓嶄慨鏀瑰竷灞€鎴栬儗鏅弬鏁般€?
- 淇宓屽 Agent 棰滆壊鏂眰锛氬悓涓€鍦烘櫙鍒嗘敮涓殑 super agent 绛夊懡鍚嶅瓙宸ヤ綔鍖轰笉鍐嶇嫭绔嬪垎鑹诧紝娌挎渶澶栧眰鍦烘櫙缁ф壙銆備繚鐣欏叕鍏辨牴鐩綍涓嬩笉鍚屼富鍦烘櫙鐨勭嫭绔嬮厤鑹诧紱鏃ц壊鐩哥紦瀛樹笉褰卞搷缁ф壙锛岃縼绉诲悗閲囩敤鏂板垎鏀鑹层€傞厤鑹蹭笌甯冨眬鍥炲綊閫氳繃銆?
- 鏄熺┖杞ㄩ亾鏉愯川鏀归€狅細涓灑浣跨敤娣辫摑鐜荤拑澹炽€佸唴閮ㄥ厜鏍稿拰鍙岀幆锛岃繍琛屾椂缂撴參娴佸姩骞跺懠鍚革紱宸ヤ綔鍖烘敼涓虹（鐮傛笎鍙樼悆浣擄紝缂╁皬楂樺厜骞跺姞寮烘殫闈笌杈圭紭鍙嶅皠銆傚瓙宸ヤ綔鍖虹畝鍖栬楗帮紝缁存寔鍘熷昂瀵稿眰绾с€?- 杩愯鐘舵€佷娇鐢ㄥ僵鑹茬煭寮у厜甯︼紝閫変腑 / 鎮仠浣跨敤闈欐€佹祬鑹茬粏澶栫幆锛涘急鍖栭潤姝㈣妭鐐瑰浣欏厜鏅曘€傚ぇ杞ㄩ亾鍜岄潤姝㈠璇濊建閬撳噺娣★紝鎮仠銆侀€変腑涓庤繍琛屾椂鍔犲己瀵瑰簲灏忚建閬撱€傛墍鏈夋柊瑁呴グ涓嶆帴鏀舵寚閽堬紝鏆傚仠涓庣郴缁熷噺灏戝姩鎬佽缃潎鐢熸晥銆?- 鏈浠呬慨鏀规槦绌鸿建閬撶毊鑲ゆ潗璐ㄤ笌鐘舵€佹牱寮忥紝淇濈暀涓灑鍚屽績鍒嗗眰甯冨眬銆佸垎鏀墖鍖恒€佸師閰嶈壊鍜岃儗鏅缃€傜嫭绔嬫祻瑙堝櫒楠岃瘉 22 寮犲璇濄€? 涓柊鏉愯川鐞冧綋銆佹笎鍙?ID 鍞竴銆佽繍琛屽姩鐢汇€佹殏鍋滀笌鍑忓皯鍔ㄦ€佹晥鏋溿€?
- 鏈€鏂拌建閬撹鍒欙細鎵€鏈夊伐浣滃尯杞ㄩ亾浠ヤ腑鏋负鍦嗗績锛屽悓涓€娣卞害鍙繚鐣欎竴鏉″叡浜鍦堛€傛寜姣嶅瓙鍒嗘敮鍒嗛厤杩炵画鎵囧尯锛屽瓙宸ヤ綔鍖轰綅浜庢瘝宸ヤ綔鍖烘柟鍚戝懆鍥达紝鍒嗘敮杈冨鏃舵寜鍚庝唬鏁伴噺鍒嗛厤绌洪棿锛涘垹闄や互姣嶅伐浣滃尯涓哄渾蹇冪殑瀛愬伐浣滃尯杞ㄩ亾銆傚崐寰勬寜鍚屽眰鍙婂唴灞傚疄闄呰建閬撹竟鐣岃绠楋紝淇濇寔绱у噾涓庨伩璁┿€傚璇濅粛娌垮悇宸ヤ綔鍖鸿嚜宸辩殑灏忚建閬撴帓鍒椼€?
- 缁х画鍘嬬缉澶氬眰鍒嗘敮锛氫粠鍙跺瓙鍚戜笂鎸夊疄闄呰建閬撹竟鐣屾敹绱ф瘝瀛愯窛绂伙紝涓嶅啀涓烘暣妫靛悗浠ｅ垎鏀鐣欐瘝瀛愰棿闅斻€傚悓涓€姣嶅伐浣滃尯鐨勫瓙宸ヤ綔鍖轰繚鎸佺瓑璺濓紝骞剁粯鍒朵互姣嶅伐浣滃尯涓哄渾蹇冪殑鍏卞悓铏氱嚎杞ㄩ亾锛涜建閬撲腑蹇冧笌鍗婂緞鐩存帴浣跨敤甯冨眬缁撴灉銆傛柊澧炲灞傞摼闂磋窛涓庡叡鍚岃建閬撳洖褰掓鏌ャ€?
- 绱у噾甯冨眬锛氭寜瀹為檯宸ヤ綔鍖哄強瀵硅瘽杞ㄩ亾鐨勮竟鐣屾悳绱㈡洿灏忕殑姣嶅伐浣滃尯鐜崐寰勶紝鍙栨秷姣嶅伐浣滃尯鍐呬晶鏁存５瀛愭爲鐨勬棤鏁堢暀鐧斤紱姣嶅瓙鍒嗙粍棰濆闂磋窛浠?22 鏀惰嚦 14锛屽璇濊建閬撲笌鐞冧綋闂磋窛浠?32 鏀惰嚦 26銆備繚鐣欎腑鏋㈠畨鍏ㄨ窛绂汇€佺粍闂撮伩璁╀笌绋冲畾缂撳瓨銆?
- 鍚庣画淇锛氫腑鏋笉鍐嶄緷鎹腑蹇冪暀鐧界嫭绔嬫斁澶э紝鏀逛笌宸ヤ綔鍖哄叡鐢ㄥ叏鍥剧缉鏀剧郴鏁般€傛瘝 / 瀛愬伐浣滃尯鍩虹鐩村緞杩涗竴姝ヨ皟鏁翠负 196 / 154锛屼腑鏋㈢洿寰勪负 162锛涙枃瀛椼€佹弿杈瑰拰涓灑鍏夌幆闅忓昂瀵哥缉鏀撅紝閬垮厤灏忕悆澶у瓧銆傛柊澧炰腑鏋笌姣嶅伐浣滃尯姣斾緥鍥炲綊鏂█銆?
- 鏄熺┖杞ㄩ亾鐨偆鐨勪腑鏋㈡敼鐢ㄤ笌宸ヤ綔鍖虹浉鍚岀殑钃濊壊鐜荤拑鐞冩潗璐紝淇濈暀杩愯鑳介噺鍔ㄧ敾銆?- 姣嶅伐浣滃尯鐩村緞鐢?100 璋冩暣涓?148锛屽瓙宸ヤ綔鍖轰负 116锛涘璇濈户缁娇鐢ㄥ悇宸ヤ綔鍖鸿嚜宸辩殑鍦嗗舰铏氱嚎杞ㄩ亾銆?- 绉婚櫎灏嗘墍鏈夊瓙宸ヤ綔鍖洪噸鏂板钩鍧囧垎閰嶅埌鍏ㄥ眬鍦嗙幆鐨勬楠ゃ€傛寜姣嶅伐浣滃尯閫掑綊鍒嗙粍锛屽瓙宸ヤ綔鍖哄湪姣嶅伐浣滃尯闄勮繎鍚戝灞曞紑锛屾暣缁勯鐣欑┖闂撮伩鍏嶄氦鍙夐噸鍙狅紱姣嶅瓙杩炴帴浣跨敤鐩存帴鏇茬嚎銆?- 妫€鏌ヨ鐩栨瘝瀛愬昂瀵搞€佸瓙宸ヤ綔鍖哄綊灞炶窛绂汇€佸瘑闆嗙粍閬胯銆佺姸鎬佹洿鏂扮ǔ瀹氭€у拰鎷栧姩杩佺Щ锛涚嫭绔嬫祻瑙堝櫒妫€鏌ユ櫘閫氫笌 22 寮犲璇濆満鏅殑鍙鑼冨洿鍙婂姬褰㈡爣棰樸€?
## 閲嶆柊缁熶竴涓恒€?D 鏄熺┖杞ㄩ亾銆嶄富棰?
- 娌跨敤鐜版湁 radial3d 閫夋嫨璁板綍锛岀毊鑲ゆ樉绀哄悕鏀逛负銆?D 鏄熺┖杞ㄩ亾銆嶏細涓灑浣滀负鏆栭噾鑹叉亽鏄燂紝宸ヤ綔鍖轰负鍚屽昂瀵稿僵鑹茬幓鐠冭鏄燂紝瀵硅瘽涓哄皬鍨嬪崼鏄熷姬褰㈠崱鐗囥€?- 姣忓眰宸ヤ綔鍖轰綅浜庝互鎭掓槦涓哄渾蹇冪殑鐪熷疄鍦嗗舰杞ㄩ亾涓婏紝鏁寸粍鎸夊寘鍚崼鏄熺殑鑼冨洿淇濇寔闂磋窛锛涘悇宸ヤ綔鍖虹户缁繚鐣欎互鑷韩涓哄渾蹇冪殑鐙珛鍗槦杞ㄩ亾銆?- 琛屾槦涓庡崼鏄熻建閬撳潎浣跨敤鍦嗗舰铏氱嚎銆傚伐浣滃尯灞傞棿杩炵嚎缁曡建杩炴帴锛岄潤姝㈠叧鑱旂嚎娣″寲锛岃繍琛屽厜鏁堢户缁部瀹為檯绾胯矾鎾斁銆?- 鎭掓槦浣跨敤鐑牳娓愬彉涓庢棩鍐曞厜鏅曪紝鍋滄缁樺埗鍘熺缁忓厓澶栬啘锛涜繍琛屾椂鍏夋檿鍛煎惛锛屾殏鍋滃拰鍑忓皯鍔ㄦ€佽缃潎鐢熸晥銆備繚鐣欒儗鏅€夋嫨鍙婂師澹佺焊鍙傛暟銆?- 妫€鏌ヨ鐩栧悇灞傝鏄熷悓蹇?/ 绛夎鎺掑垪銆佹墍鏈夊崼鏄熶笌鎵€灞炶鏄熷悓蹇冦€佺粍闂撮伩璁┿€佹亽鏄熷畨鍏ㄩ棿璺濄€佸垵濮嬭閲庡強绋冲畾鏇存柊銆傛祻瑙堝櫒楠岃瘉涓€涓亽鏄熴€佷袱鏉¤鏄熷渾褰㈣櫄绾胯建閬撱€佸叚鏉″崼鏄熻櫄绾胯建閬撱€?2 涓姬褰㈠崱鐗囷紝浠ュ強鎭掓槦杩愯 / 鏆傚仠 / 鍑忓皯鍔ㄦ€佽涓恒€?
## 姣忎釜宸ヤ綔鍖轰娇鐢ㄧ嫭绔嬪璇濆鍥磋建閬?
- 鏀惧皠鐗堟敼涓哄伐浣滃尯鏈湴鍗槦鐜細姣忎釜宸ヤ綔鍖虹悆浣撳缁樺埗鍚岃壊杞ㄩ亾锛屽寘鎷殏鏃舵病鏈夊璇濈殑宸ヤ綔鍖猴紱瀵硅瘽鍦嗗績鏀逛负瀵瑰簲宸ヤ綔鍖轰腑蹇冦€?- 瀵硅瘽鎸夊浐瀹氶『搴忋€佹渶灏忓畨鍏ㄨ闂磋窛绱у噾鎺掑垪锛屼繚鐣欏皬寮у舰妗嗗拰鍚屽昂瀵稿伐浣滃尯鐞冧綋锛涗細璇濆鏃朵粎鎸夋湰缁勬暟閲忚皟鏁存湰鍦板崐寰勩€?- 甯冨眬浠ュ伐浣滃尯鍜屾暣涓鍥村璇濈幆浣滀负涓€涓暣浣撻伩璁╋紝闃叉鐩搁偦缁勭┛鎻掞紱棣栧睆鑼冨洿鍖呭惈瀹屾暣缁勩€傜Щ闄ゅ洿缁曚腑鏋㈢殑澶у瀷鍏变韩瀵硅瘽 / 宸ヤ綔鍖哄紩瀵肩幆锛岀獊鍑哄悇鑷綊灞炪€?- 杩炵嚎鏀逛负宸ヤ綔鍖虹悆浣撳埌鏈湴鍗＄墖鐨勭煭寰勫悜绾匡紝涓夌杩愯鍏夋晥娌跨煭绾挎挱鏀撅紱绐佽Е鐐规寜鐞冧綋涓庡崱鐗囬棿鐨勫疄闄呴棿闅欏畾浣嶏紝閬垮厤缂╁皬鏃惰惤杩涘伐浣滃尯鐞冧綋銆?- 缂撳瓨淇濈暀姣忓紶鍗＄殑鏈湴杞ㄩ亾鍦嗗績锛岀姸鎬?/ 鏍囬鏇存柊绋冲畾锛涜縼绉诲悗鎸夋柊褰掑睘閲嶆柊鎺掑垪銆?- 妫€鏌ヨ鐩栧悇宸ヤ綔鍖虹嫭绔嬪渾蹇冦€佸崱鐗囪惤鍦ㄥ搴斿鍥村湀銆佹暣缁勪笉閲嶅彔銆佺粺涓€鐞冧綋銆佸垵濮嬭閲庛€佺揣鍑戦棿璺濄€佺缉鏀剧獊瑙︿綅缃強杩佺Щ绋冲畾銆傛祻瑙堝櫒妫€鏌?22 寮犲姬褰㈠璇濓紝纭姣忎釜杞ㄩ亾涓庢墍灞炲伐浣滃尯鍚屽績銆?
## 鏀惧皠鐗堢獊鍑哄伐浣滃尯锛屽急鍖栧璇濆眰绾?
- 鎵€鏈夊伐浣滃尯灞傜骇缁熶竴涓虹洿寰?100 鐨勭幓鐠冨渾鐞冿紝鏍囬閲囩敤涓€鑷村瓧绾э紱涓嶅啀閫愬眰缂╁皬鐞冧綋銆?- 瀵硅瘽寮у舰妗嗕粠 154 脳 44 缂╄嚦 112 脳 28锛屽瓧鍙疯寖鍥翠粠 9.5鈥?4 璋冧负 8鈥?0.5锛屼繚鐣欑櫧瀛椼€佸姣斿害涓庡畬鏁存爣棰樻偓鍋滄彁绀恒€?- 宸ヤ綔鍖鸿建閬撴敼涓烘洿浜€佹洿绮楃殑杩炵画瀹炵嚎骞跺甫鏌斿厜锛涘璇濊建閬撲娇鐢ㄦ洿娣°€佹洿缁嗙殑铏氱嚎銆傚嚑浣曠紦瀛樺悓姝ユ洿鏂板昂瀵告爣璇嗐€?- 甯冨眬妫€鏌ヨ鐩栬法灞傜悆浣撲竴鑷淬€佸璇濈揣鍑戝昂瀵稿拰闈㈢Н姣斾緥锛涙祻瑙堝櫒妫€鏌?22 涓璇濓紝纭寮у舰鏍囬瀹圭撼銆佸垵濮嬭閲庢棤瑁佸垏銆佺悆浣撳悓灏哄鍙婁袱绫昏建閬撹瑙夊己寮卞樊寮傘€傚竷灞€涓庢嫋鍔ㄥ洖褰掗€氳繃銆?
## 淇鍋忔枩鍒嗘敮鎶婂璇濇帹鍒板睆骞曞鐨勯棶棰?
- 鏍瑰洜锛氭寜鏈€鎷ユ尋鍒嗘敮鐨勫浐瀹氬皬鎵囧尯璁＄畻鏁村眰鍗婂緞锛屽鑷村ぇ闈㈢Н绌哄湀鍜岃繙璺濆璇濓紱寮哄埗 0.6 鐨勯€傞厤涓嬮檺涓庢棫骞崇Щ / 缂╂斁鍙堜娇杩滃鑺傜偣琚鎺夈€?- 姣忓眰瀵硅瘽鏀逛负鍒╃敤瀹屾暣鍦嗗懆绛夎鍒嗛厤锛屾寜褰掑睘淇濇寔鐩搁偦锛涘伐浣滃尯瀛愯妭鐐逛繚鐣欐湞鍚戞瘝绾х殑鍒嗘敮鍏崇郴銆傚悓灞傚悓鍦堛€佸伐浣滃尯涓庡璇濊建閬撲氦鏇夸繚鎸併€?- 鍚勫眰鎸夎嚜韬€绘暟閲忓垎鍒‘瀹氬崐寰勶紝閬垮厤涓偣鍏紡灏嗗悗缁眰绾ф垚鍊嶆帹杩滐紱閫傞厤瀹屾暣鍦嗗懆鐨勭湡瀹炲杈圭晫锛屾挙鎺夊鑷磋鍒囩殑鏈€灏忕缉鏀鹃檺鍒躲€?- 瀵硅瘽杩炵嚎娌垮眰闂磋建閬撶粫琛屽悗鎺ュ叆鍗＄墖锛屼笉鍐嶄粠鍚勪釜鏂逛綅绌胯繃涓灑锛涗笁绉嶈繍琛屽厜鏁堟部瀹為檯璺緞杩愯銆?- 鏂扮増棣栨杩涘叆鏀惧皠鐨偆娓呴櫎鏃ц閲庡亸绉伙紝鍚庣画閲嶆柊杩涘叆淇濈暀鐢ㄦ埛瑙嗛噹锛涙樉寮忓垏鎹㈢毊鑲ゆ椂澶嶄綅瑙嗛噹銆傚瓧鍙蜂繚鐣欏彲璇讳笅闄愬強瀵规瘮搴﹀鐞嗐€?- 鍋忔枩 / 瀵嗛泦灞傜骇妫€鏌ヨ鐩栧畬鏁村渾鍛ㄧ瓑瑙掑垎閰嶃€佸叏閮ㄨ建閬撲笌鍗＄墖钀藉叆鍒濆瑙嗛噹銆佸姬褰㈣竟鐣屾棤閲嶅彔銆佹棫瑙嗛噹閲嶇疆涓庡悗缁繚鐣欙紱鐙珛娴忚鍣ㄩ瑙?22 涓璇濓紝纭鏃犺妭鐐硅鍒囥€佸姬褰㈡爣棰樺绾虫甯搞€?
## 鏀惧皠杞ㄩ亾鏀剁揣锛屽姬褰㈡爣棰樹繚鎸佸彲璇?
- 鏅€氱浉閭诲伐浣滃尯杞ㄩ亾闂磋窛鐢?360 缂╁埌 200锛屽搴斾腑闂村璇濊建閬撻殢涔嬫敹绱э紱瀵嗛泦灞備粛鎸夐槻閲嶅彔鎵€闇€鍗婂緞鎵╁睍銆?- 寮у舰鍗＄墖鍘氬害鐢?32 澧炶嚦 44锛屾爣棰樻敼涓烘渶浣?11.5 鐨勬竻鏅扮櫧瀛椼€?50 瀛楅噸鍜岀粏鏆楁弿杈癸紝灞€閮ㄧ幓鐠冨簳澧炲己瀵规瘮搴︼紱寮х嚎瀹归噺涓嶈冻鏃舵埅鐭爣棰橈紝鎮仠淇濈暀鍏ㄥ悕銆?- 鍙栨秷瀵嗛泦鍥炬棤闄愮缉灏忕殑棣栧睆閫傞厤锛屽嚑浣曟瘮渚嬩繚搴?0.6锛涘鏉傚浘閫氳繃鐜版湁缂╂斁鍜屽钩绉绘祻瑙堬紝閬垮厤鑷姩鍘嬫垚鏃犳硶闃呰鐨勭缉鐣ュ浘銆傚叾浠栫毊鑲や笉鍙樸€?- 妫€鏌ユ柊澧炵揣鍑戣建閬撹窛绂汇€佸崱鐗囨渶灏忛珮搴﹀強瀵嗛泦鍦烘櫙姣斾緥锛涙祻瑙堝櫒纭寮у舰鏍囬浠嶅绾冲湪鏂囧瓧寮х嚎涓婏紝骞堕獙璇佹渶灏忓瓧鍙枫€?
## 瀵硅瘽杞ㄩ亾鎻掑叆宸ヤ綔鍖哄眰闂达紝鍗＄墖娌胯建閬撳集鏇?
- 鏀惧皠鐗堟敼涓哄伐浣滃尯杞ㄩ亾涓庡璇濊建閬撲氦鏇挎帓鍒楋紱鍚屽眰宸ヤ綔鍖轰篃缁熶竴鍗婂緞锛屽搴斿璇濊建閬撲綅浜庢湰灞備笌涓嬩竴灞傚伐浣滃尯杞ㄩ亾鐨勪腑鐐广€傚彾瀛愬伐浣滃尯瀵硅瘽淇濈暀涓€鏉″鎺ヨ建閬撱€?- 杞ㄩ亾闂磋窛鎸夋暣灞傚瘑搴﹀叡鍚屾墿灞曪紝淇濈暀鍚屽眰鍚屽湀銆佽闂磋窛涓庨槻閲嶅彔锛涙病鏈夊璇濈殑涓棿灞備篃淇濈暀瀵硅瘽杞ㄩ亾寮曞绾裤€?- 鏀惧皠鐗堝璇濅粠鐭╁舰鏀逛负甯﹀渾瑙掔澶寸殑鐜舰寮ф锛屾枃瀛楁部鍚屼竴鍦嗗姬鎺掔増锛屼笅鍗婂湀鍙嶅悜鏂囧瓧璺緞閬垮厤鍊掔疆锛涘叾浠栫毊鑲や笉鏀瑰舰鐘躲€?- 杩炵嚎涓庣獊瑙︾偣鏀规帴寮у舰鍗＄墖鐨勫唴渚ц竟缂橈紝杩愯鍙婂緟澶勭悊鏍囪瘑闅忓姬褰綅缃畾浣嶏紝鍘熺偣鍑汇€佸弻鍑汇€佸彸閿拰鎷栧姩澶勭悊淇濈暀銆?- 妫€鏌ヨ鐩栧眰闂磋建閬撲腑鐐广€佸悓灞傜粺涓€鍗婂緞銆佹洸绾块棴鍚堜笌鏂瑰悜銆佺鐐硅创鍚堛€佸瘑闆嗗竷灞€鍜岀姸鎬佺ǔ瀹氥€傜嫭绔嬫祻瑙堝櫒纭 6 涓璇濆潎涓哄疄闄?SVG 寮у舰妗嗭紝鏍囬闀垮害绗﹀悎鏂囧瓧寮х嚎瀹归噺銆?
## 同一层级的对话固定在同一轨道

- 杞ㄩ亾鐢辨墍灞炲伐浣滃尯娣卞害 + 1 鍞竴鍐冲畾锛屽悓灞傚璇濊法宸ヤ綔鍖哄叡浜崐寰勶紱涓嶅悓灞傜骇鎵嶄娇鐢ㄤ笉鍚岀殑鍚屽績杞ㄩ亾銆?- 鎾ゆ帀鎸夊閲忔崲鍦堢殑瑙勫垯銆傛嫢鎸ゆ椂鎸夋暣灞傛渶澶у瘑搴︽墿澶у崐寰勶紝淇濇寔瑙掗棿闅斾笌闃查噸鍙狅紝涓嶅皢鍚屽眰瀵硅瘽鎷嗘垚澶氬湀銆?- 甯冨眬缂撳瓨鏍囪瘑鍚屾鏇存柊锛屼繚鐣欏浐瀹氭帓搴忋€佸姩鎬佺姸鎬佺ǔ瀹氬拰鍙杞ㄩ亾涓庡璇濅腑蹇冮噸鍚堛€?- 妫€鏌ユ柊澧炶法宸ヤ綔鍖哄悓灞傚悓鍗婂緞銆佹繁灞傚璇濆崐寰勯€掑锛屼互鍙?17 涓悓灞傚璇濅粛鍙湁涓€鏉¤建閬擄紱鍘熸湁瀵嗛泦纰版挒鍜屽疄鏃舵洿鏂版鏌ラ€氳繃銆?
## 鏀惧皠鐗堝璇濆疄闄呮帓鍒楀湪杞ㄩ亾涓?
- 鎸夌敤鎴锋緞娓呮挙鍥炵綉鏍兼帓娉曪紱瀵硅瘽妗嗕腑蹇冧娇鐢ㄤ互涓灑涓哄渾蹇冪殑鍚屽績鍦嗗潗鏍囷紝鍚屼竴鍦嗗姬绛夎搴︽帓鍒楋紝鏂囧瓧缁х画淇濇寔姘村钩銆?- 瀵硅瘽鎸夋墍灞炰竴绾у伐浣滃尯鍒嗛厤鎵囧尯锛屽瓙宸ヤ綔鍖哄璇濇寜鏂瑰悜涓庡綊灞炴帓搴忥紱姣忔潯杞ㄩ亾浣跨敤鍏变韩鍗婂緞锛屽閲忎笉瓒虫椂杩涘叆涓嬩竴鏉¤建閬擄紝涓嶅崟鐙暎绉汇€?- 鏂板鐪熷疄瀵硅瘽杞ㄩ亾绾垮強瀵硅瘽鏁伴噺璇存槑锛岀粯鍒跺崐寰勪笌瀵硅瘽涓績涓ユ牸涓€鑷淬€傝建閬撻棿璺濅笌瑙掗棿闅旀寜鍗＄墖灏哄璁＄畻锛屼繚鐣欓槻閲嶅彔銆佸畬鏁翠細璇濆拰绋冲畾鏇存柊銆?- 妫€鏌ヨ鐩栧璇濅腑蹇?/ 澹版槑鍗婂緞 / 鍙杞ㄩ亾鍗婂緞涓€鑷淬€佽法鎵囧尯鍏辩敤鍗婂緞銆佸渾寮х瓑璺濄€佽建閬撴孩鍑哄強瀵嗛泦鍦烘櫙鏃犻噸鍙狅紱鐙珛娴忚鍣ㄥ凡鏌ョ湅 22 瀵硅瘽棰勮銆?
## 鏀惧皠鐗堝璇濇敼涓哄垎缁勫榻愮綉鏍?
- 瀵硅瘽涓嶅啀涓庡瓙宸ヤ綔鍖烘贩鎺掓垚瑙掑害涓嶅悓鐨勬斁灏勫垎鏀紱宸ヤ綔鍖轰粛淇濇寔鍚屽績鏀惧皠缁撴瀯锛屽璇濇寜鎵€灞炲伐浣滃尯褰㈡垚鐙珛鐨勭瓑瀹藉崱鐗囩綉鏍笺€?- 宸﹀彸鍒嗘敮鏈€澶氱害浜旇鍚庢崲鍒楋紝涓婁笅鍒嗘敮鎸夋暟閲忎娇鐢ㄦ渶澶氬洓鍒楋紱鎵€鏈夌粍鍐呰鍒椾弗鏍煎榻愩€侀棿璺濅竴鑷达紝鎸夊浐瀹氫細璇濋『搴忎粠涓婂埌涓嬨€佷粠宸﹀埌鍙虫帓鍒椼€?- 纰版挒鏃舵暣缁勫悜澶栫Щ鍔紝涓嶅啀閫愬紶鍚戝鏁ｅ紑銆傚叏閮ㄤ細璇濅繚鐣欙紝甯冨眬缂撳瓨鍖哄垎鏂扮増缃戞牸锛岃繍琛屼笌鏍囬鏇存柊涓嶈Е鍙戦噸鏂版帓鐗堛€?- 甯冨眬妫€鏌ユ柊澧炶鍒楀榻愩€佺粺涓€瀹藉害鍙?17 涓璇濈殑鍥涘垪浜旇妗堜緥锛涘瘑闆嗗垎鏀棤閲嶅彔銆佸疄鏃舵洿鏂扮ǔ瀹氥€佹嫋鍔ㄥ洖褰掗€氳繃銆傜嫭绔嬫祻瑙堝櫒浠?22 涓璇濋瑙堟鏌ョ綉鏍兼晥鏋溿€?
## 鏂板銆?D 鏀惧皠鏄熷浘銆嶇毊鑲?
- 淇濈暀鍘?3D 鏄熺悆锛屽彟澧炵嫭绔嬬毊鑲ら€夐」涓庢寔涔呭寲閫夋嫨锛涙柊甯冨眬浠ヤ腑鏋负鍦嗗績锛屼竴绾у伐浣滃尯鍚屽崐寰勩€佺瓑瑙掑害鍒嗗竷銆?- 瀛愬伐浣滃尯涓庡璇濇寜鍚勮嚜鎵囧尯鍚戝灞曞紑锛屽垎鏀帓搴忓浐瀹氥€侀棿璺濈粺涓€锛涙嫢鎸ゆ椂娌垮師鏂瑰悜澧炲姞澶栧眰浣嶇疆锛岄伩鍏嶆í鍚戜贡鎸ゃ€傝建閬撴寜鐪熷疄宸ヤ綔鍖哄崐寰勭粯鍒躲€?- 鐘舵€併€佸洖澶嶅拰鏍囬鏇存柊缁х画澶嶇敤鍑犱綍缂撳瓨锛涘垏鎹㈠竷灞€浣跨敤鐙珛缂撳瓨鏍囪瘑銆傛棆杞€佺缉鏀俱€佹嫋鍔ㄨ縼绉诲拰 3D 鐜荤拑鏉愯川銆佽繍琛屽姩鐢诲潎娌跨敤銆?- 鏂板 brain-radial-layout.mjs锛氶獙璇佺瓑瑙掑害鍚屽崐寰勩€佸瓙鑺傜偣澶栨墿銆佸瘑闆嗗垎鏀棤閲嶅彔銆佷細璇濆畬鏁存€с€佸疄鏃舵洿鏂扮ǔ瀹氥€佸竷灞€鍒囨崲銆佹棆杞強瀛ょ珛 / 寰幆灞傜骇瀹归敊锛涢澶栬鐩?1 / 2 / 8 / 13 / 24 涓牴鑺傜偣鏃嬭浆鍚庣殑闂磋窛銆?- 鐙珛娴忚鍣ㄩ瑙堢‘璁ゆ柊鐨偆鍏ュ彛銆佺悆浣撴潗璐ㄥ強瀹為檯鏀惧皠鎺掔増锛涗繚鐣欏師鑳屾櫙鍜屽绾稿弬鏁般€?
## 鏂板銆?D 鏄熺悆銆嶇毊鑲?
- 宸︿笂鏂板涓庤儗鏅?/ 鍏夋晥鍚屾鐨勭毊鑲ゆ寜閽紝鍙湪銆岃瀺鍚堟槦杞ㄣ€嶃€?D 鏄熺悆銆嶄箣闂村垏鎹㈠苟淇濆瓨閫夋嫨锛屽師鏈夎儗鏅亸濂戒笌澹佺焊鍙傛暟淇濇寔銆?- 浣跨敤 SVG 鍒嗗眰寰勫悜娓愬彉鍒朵綔鐜荤拑鐞冿細鏈夎壊鐞冧綋銆佹殫閮ㄣ€侀€忔槑杈圭紭鎶樺皠銆佸姬闈㈤珮鍏変笌搴曢儴鍙嶅厜锛涘伐浣滃尯銆佷腑鏋㈠拰瀵硅瘽绐佽Е灏忕悆浣跨敤鍚屼竴鏉愯川銆?- 涓灑淇濈暀澶栭儴鑳介噺鑶滀笌杩愯鍔ㄧ敾锛屽璇濇浣跨敤鏈夎壊鐜荤拑鏉愯川锛岃繛绾块噰鐢ㄧ氦缁嗗彂鍏夋洸绾匡紱娌跨敤鎵€鏈夎繍琛屽厜鏁堜笌寰呭鐞嗘爣璁般€?- 涓ゆ鐨偆鍏变韩铻嶅悎甯冨眬銆佸畬鏁翠細璇濆垪琛ㄥ強鎺掑簭锛屽垏鎹笉绉诲姩鑺傜偣銆佷笉鏀瑰彉褰掑睘鎴栧睍寮€鐘舵€併€傝楗板眰鍧囦笉鎺ユ敹鎸囬拡锛屽師鐢熸嫋鍔ㄣ€佺偣鍑汇€佸彸閿粛鐢卞師鑺傜偣澶勭悊銆?- 娴忚鍣ㄩ獙璇?13 涓悆浣撴潗璐ㄣ€?6 涓笎鍙樹笖 ID 涓嶉噸澶嶏紝宸叉鏌ユ埅鍥撅紱瀹為檯鍒囨崲鍑芥暟閫夋嫨鎸佷箙鍖栧強涓ょ毊鑲ゅ伐浣滃尯鍧愭爣涓€鑷存鏌ラ€氳繃銆傚竷灞€绋冲畾銆佷細璇濇嫋鍔ㄣ€佹潈闄愭彁绀哄拰绁炵粡鍏冨嚑浣曞洖褰掗€氳繃銆?
## 中枢主球运行动画

- 杩愯鏃朵腑鏋㈣竟缂樹互 2.4 绉掕妭濂忓懠鍚稿彂鍏夛紝澶栦晶鍏夋檿杞诲井鎵╂暎锛岄潚鑹蹭笌绱壊寮ф鍒嗗埆浠?12 / 18 绉掑弽鍚戞棆杞紱鏂囧瓧鍜屼富鐞冨嚑浣曚笉缂╂斁銆佷笉鏃嬭浆锛岃Е鎵嬭繛鎺ヤ繚鎸佺ǔ瀹氥€?- 杩愯鍒ゅ畾鍚屾椂璇诲彇鑴戝浘杩愯缁熻鍜屽涓婚潪绌恒€佹湭褰掓。鐨勮繍琛屼細璇濓紝閬垮厤鏃犲綊灞炶繍琛屼細璇濇湭鐐逛寒涓灑銆傚叏閮ㄧ粨鏉熷悗绉婚櫎鑳介噺鍦堬紝涓荤悆鎭㈠闈欐€併€?- 淇濈暀鑳屾櫙閫忔槑锛屾部鐢ㄦ殏鍋溿€佷綆璐熻浇涓庣郴缁熷噺灏戝姩鎬佹晥鏋滆缃€?- 鐙珛娴忚鍣ㄤ娇鐢ㄥ疄闄呬腑鏋㈡覆鏌撶墖娈甸獙璇侊細绌洪棽鏃犳柊澧炲姩鐢伙紱杩愯鏈夊洓椤瑰姩鐢伙紱鏆傚仠鍏ㄩ儴鏆傚仠锛涘噺灏戝姩鎬佹ā寮忔棤鏂板鍔ㄧ敾銆傚竷灞€涓庣缁忓厓鍑犱綍妫€鏌ラ€氳繃銆?
## 已执行任务运行中优先

- 杩愯涓换鍔＄殑鐘舵€佹枃瀛楀墠澧炲姞缁胯壊鍦嗙偣锛屽凡缁撴潫浠诲姟涓嶆樉绀虹豢鐐广€?- 鍒楄〃鍏堟帓杩愯涓紝鍐嶆帓宸茬粨鏉燂紱涓ょ粍鍐呴儴缁х画鎸夋墽琛屾椂闂村€掑簭锛屽畬鎴愬悗鑷姩褰掑叆宸茬粨鏉熺粍銆?- 璇硶鍜屾墽琛屽巻鍙叉鏌ラ€氳繃锛岃鐩栨棫杩愯浠诲姟鎺掑湪杈冩柊缁撴潫浠诲姟鍓嶃€佸悇缁勫唴閮ㄦ帓搴忥紝浠ュ強鍘熸湁鍒犻櫎鍜?ACP 琛屼负銆?
## 大脑页处理原生与 ACP 权限确认

- 璇诲彇鍘熺敓 uiSession.sessionStatus 涓殑鏉冮檺寰呭姙锛岃闃呰鐩栨湭閫変腑鐨勪細璇濓紱宸ュ叿鏍忔樉绀恒€屽緟鎺堟潈 路 N銆嶏紝鐐瑰嚮瀹氫綅棣栦釜寰呭鐞嗕細璇濓紝瀵硅瘽寰呭鐞嗘爣璁板悓姝ヤ寒璧枫€?- 浼氳瘽璇︽儏鏂板鏉冮檺纭鍧楋紝鏄剧ず宸ュ叿銆佽姹傚師鍥犲拰鍙彇寰楃殑璋冪敤鍙傛暟锛涚洿鎺ュ伐鍏峰鎵逛娇鐢ㄥ師鐢?pending.answer 鐨?allowed-once / rejected锛屼笉淇敼鏉冮檺棰勮銆?- ACP 鐨?approval 鎰忓浘浣跨敤璋冪敤鏂规彁渚涚殑鍥哄畾閫夐」锛涗粎瀹為檯鎻愪緵鏃舵樉绀烘寔缁巿鏉冮€夐」锛屾潈闄愮‘璁や笉鎻愪緵鑷敱杈撳叆鎴栬烦杩囥€備粛缁忓師鐢熸彁闂綔绛旈€氶亾鎻愪氦銆?- 鐩存帴瀹℃壒鏍￠獙璇锋眰韬唤涓庡彲绛旂姸鎬侊紝闃绘閲嶅鎻愪氦鍜屾棫璇锋眰璇瓟锛涙彁浜ゅけ璐ヤ繚鐣欐搷浣滐紝鍛戒护璇︽儏璇诲彇澶辫触涓嶉殣钘忔潈闄愭搷浣溿€?- 鏂板 brain-native-permission.mjs 瑕嗙洊涓ょ璇锋眰銆佸厑璁?/ 鎷掔粷銆佺簿纭瓟妗堛€侀噸澶嶄笌澶辨晥璇锋眰銆佸け璐ラ噸璇曘€佸悗鍙拌姹傝闃呬笌娓呯悊锛涘師鐢熼€夋嫨銆佷富椤靛拰浼氳瘽瀵艰埅鍥炲綊妫€鏌ラ€氳繃銆傛湭瀵圭湡瀹炲緟鍔炴墽琛屾巿鏉冩搷浣溿€?
## 琛ュ叆鐩存帴鍦ㄩ」鐩〉鎵ц鐨?ACP 浠诲姟

- 鍘熷洜锛氬凡鎵ц浠诲姟鍙灇涓句腑鏋换鍔″崱锛屽師鐢?ACP 浼氳瘽鍙兘瀹屽叏娌℃湁瀵瑰簲鍗＄墖锛屽洜姝よ婕忔帀銆?- 浠庡涓诲凡灏辩华浼氳瘽鐩綍璇嗗埆瀹為檯 ACP preset / 鏈€杩戜娇鐢ㄧ殑 ACP 妯″瀷锛岃ˉ鍏呴潪绌?ACP 浼氳瘽锛涘悓浼氳瘽涓庡凡鏈夊崱鐗囧悎骞跺幓閲嶏紝鏅€氳亰澶┿€佺┖浼氳瘽鍜屽瓙 Agent 涓嶆贩鍏ャ€?- 鏈満淇濆瓨 ACP 鏈€杩戞墽琛岃褰曪紝瀹屾垚鍚庣户缁繚鐣欍€傞娆″彂鐜板巻鍙蹭細璇濅娇鐢ㄧ洰褰曟椂闂达紱闅忓悗浠呰娴嬪埌缁撴潫鍒拌繍琛岀殑鍙樺寲鏃惰褰曟柊鎵ц鏃堕棿锛屼笉闅忓洖澶嶆祦銆佹敼鍚嶆垨缁撴潫鏃堕棿鏇存柊鑰岄噸鏂板嚭鐜般€?- 娌跨敤鍒犻櫎瑙勫垯锛氬凡鍒犳墽琛屾寔缁殣钘忥紝鏂颁竴娆℃墽琛岃嚜鍔ㄥ姞鍏ワ紱涓嶅鍔犳仮澶嶆寜閽€備笉璇诲彇瀵硅瘽鍘嗗彶銆佷笉淇濈暀棰濆浼氳瘽鎺у埗鍣ㄣ€佷笉鏂板缃戠粶杞銆?- 琛屼负妫€鏌ヨ鐩栨棤鍗＄墖 ACP 杩愯銆佺粨鏉熶繚鐣欍€佸垹闄ゅ悗鏀瑰悕涓嶆仮澶嶃€佹柊鎵ц鍔犲叆銆佸崱鐗囧幓閲嶅拰鐩綍鍒锋柊瀹夊叏銆?
## 浼氳瘽杩佺Щ涓庡伐浣滃尯鎷栧姩浣跨敤涓€鑷村弽棣?
- 鏍瑰洜锛氳瀺鍚?/ 绁炵粡鍏冪毊鑲ょ殑鎶曟斁楂樹寒鍦堜粎鍒ゆ柇宸ヤ綔鍖烘嫋鍔紝浼氳瘽鐩爣鐘舵€佹湭鎺ュ叆銆?- 涓ょ鎷栧姩鍏辩敤鐩爣楂樹寒鍦堬紱浼氳瘽绉诲埌鍏朵粬宸ヤ綔鍖烘椂鍚屾鏄剧ず楂樹寒锛屽師宸ヤ綔鍖轰笉浣滀负鏂扮洰鏍囬珮浜€?- 浼氳瘽鎻愮ず娌跨敤宸ヤ綔鍖烘嫋鍔ㄧ殑鏍峰紡锛屾樉绀轰細璇濇爣棰樸€佸師褰掑睘鍜屻€屾澗寮€锛氳縼鍏ョ洰鏍囧悕绉般€嶏紱鍘熷伐浣滃尯鎻愮ず鏃犻渶杩佺Щ銆傛彁绀哄潗鏍囩浉瀵圭敾甯冿紝閬垮厤鍥哄畾瀹氫綅鍋忕Щ銆?- 淇濈暀鏉炬墜鍚庢墠鎻愪氦銆佸彇娑堟竻鐞嗐€佺偣鍑诲閿欏拰杩愯涓姝㈣縼绉汇€傜湡瀹炲鐞嗗嚱鏁版鏌ヨ鐩栧懡涓弽棣堛€佺洰鏍囨爣璇嗐€佹彁绀哄潗鏍囧拰鏉炬墜鎻愪氦銆?
## 鍒犻櫎鍚庝粎鏂版墽琛岃嚜鍔ㄩ噸鏂板姞鍏?
- 鎸夋渶鏂拌姹傛挙鎺夈€屾仮澶嶅凡闅愯棌銆嶅叆鍙ｅ強鐩稿叧璁℃暟锛涗繚鐣欏師鏈夊垹闄よ褰曪紝涓嶈嚜鍔ㄦ竻绌恒€?- 鍚屼竴浼氳瘽鐨勬墽琛屾椂闂村繀椤绘櫄浜庤鍒犻櫎閭ｆ鎵嶉噸鏂版樉绀猴紱鏃у揩鐓у洖閫€銆佸崟绾埛鏂拌繍琛屾爣璁般€佽法澶╅兘涓嶈Е鍙戞仮澶嶃€?- 鏇存柊琛屼负妫€鏌ワ紝瑕嗙洊鍒犻櫎鍚庢寔缁殣钘忋€佹柊鎵ц鑷姩鍔犲叆銆佺粨鏉熷悗淇濈暀銆侀檲鏃у揩鐓у拰杩愯鐘舵€佸埛鏂般€?
## 宸叉墽琛屼换鍔＄殑缁撴潫鏍囪瘑涓庨殣钘忚褰曟仮澶?
- 鏍告煡褰撳墠绛涢€夊嚱鏁板苟鏈檺鍒朵负杩愯涓紱鏈満鍙鎶曞奖涔熷寘鍚甫浼氳瘽鐨勫巻鍙插崱鐗囥€傛鍓嶇粨鏉熻鍙樉绀烘椂闂达紝闅愯棌璁板綍缁х画鐢熸晥锛屽鏄撹璁や负鍙樉绀鸿繍琛屼腑銆?- 缁撴潫琛屾槑纭樉绀恒€屽凡缁撴潫 路 鏃堕棿銆嶏紝闈㈡澘椤堕儴鏄剧ず杩愯涓笌宸茬粨鏉熸暟閲忥紱琚殣钘忚褰曞瓨鍦ㄦ椂鎻愪緵銆屾仮澶嶅凡闅愯棌銆嶅叆鍙ｏ紝浠呮竻闄ゆ湰鏈哄垪琛ㄩ殣钘忓亸濂斤紝涓嶉噸鏂版墽琛屾垨淇敼浠诲姟銆?- 缁х画鍙粺璁＄湡瀹炰换鍔″崱锛屼笉灏嗘櫘閫氳亰澶╁啋鍏呭凡鎵ц浠诲姟锛涙棦鏈夎法澶╀繚鐣欍€佸悓浼氳瘽鍘婚噸鍙婂啀鎵ц閲嶆柊鍑虹幇閫昏緫淇濇寔銆?
## 娓呴櫎璇︽儏娴獥涓嬫柟鐨勬暣鍒楀崰浣?
- 涓婃鍙缉灏忚鎯呭唴瀹癸紝閬楁紡浜嗙敾甯冨湪鎵撳紑璇︽儏鏃跺噺鍘?324px 瀹藉害鐨勬棫瑙勫垯锛涘洜姝ゅ脊绐椾笅鏂逛粛娌℃湁鑴戝浘銆?- 鍙充晶璇︽儏鏀逛负瑕嗙洊鍦ㄥ畬鏁寸敾甯冧笂锛屼笉鍐嶇缉绐勭敾甯冿紱绉婚櫎绐勫睆涓嬪洜璇︽儏鎴栬拷闂澶栨墸鍑忕敾甯冮珮搴︾殑鏃ц鍒欍€?- 鐙珛娴忚鍣ㄩ獙璇?1440px 鍜?700px 瑙嗗彛锛氭墦寮€璇︽儏鍓嶅悗鐢诲竷灏哄鐩稿悓锛岃鎯呯獥澶栫殑涓嬫柟鍖哄煙鍛戒腑鐢诲竷锛屽彲姝ｅ父浜や簰銆?
## 会话详情优先展示要求与选择

- 淇敼鑺傜偣鍒楄〃鍙栨秷鍗犳弧鍓╀綑绌洪棿鍜?96px 鏈€灏忛珮搴︼紝鏀逛负鏈€楂?112px 鐨勭揣鍑戞粴鍔ㄥ鑸紝灏戦噺鑺傜偣鎸夊疄闄呭唴瀹规敹绱с€?- 瑕佹眰姝ｆ枃鍙楂樺害涓婇檺鐢?90px 鎻愰珮鑷?240px锛堝皬绐楀彛涓嶈秴杩?35vh锛夛紱鎻愰棶鍜岄€夐」鍖轰笉鍐嶈鑺傜偣閾惧帇缂┿€?- 鍘嬬缉鐘舵€佽鍜屽垎鍖洪棿璺濓紱鍐呭瓒呭嚭绐楀彛鏃舵暣浣撳彲婊氬姩锛岀‘淇濆洖绛斻€佹彁浜ゅ拰浼氳瘽鍏ュ彛浠嶅彲鍒拌揪銆?- 鐙珛娴忚鍣ㄤ互鐪熷疄鏍峰紡楠岃瘉锛氬崟鑺傜偣鍖哄煙 58px銆?0 鑺傜偣鍖哄煙 112px銆侀暱瑕佹眰姝ｆ枃 240px锛涘簳閮ㄤ粎淇濈暀姝ｅ父鍐呰竟璺濓紝鏃犻澶栫┖鐧藉崰浣嶃€傝妭鐐归€夋嫨涓庡畬鏁村巻鍙插洖褰掓鏌ラ€氳繃銆?
## 0.37.34 宸ヤ綔鍖鸿鎯呭幓鎺夈€屽湪鐪嬫澘涓墦寮€銆?
- 鐪嬫澘瑙嗗浘宸茬粡涓嬬嚎锛岃繖涓寜閽槸**姝绘寜閽?*锛歚toggleView` 鎭掓妸瑙嗗浘钀藉洖 `brain`锛屾暣涓覆鏌撴爲閲屽彧鍓?`renderBrain()`锛岀偣瀹冧粈涔堜篃涓嶄細鍙戠敓銆傜暀鐫€鍙細璁╀汉浠ヤ负鍗′綇銆?- 鍒犳帀銆屽伐浣滃尯璇︽儏銆嶅簳閮ㄧ殑銆屽湪鐪嬫澘涓墦寮€銆嶏紝杩炲甫閭ｅ崐鍙ユ病鐢ㄧ殑 `pickWorkspace(pickItem.id)`鈥斺€斿ぇ鑴戦〉鐨勯€変腑鐘舵€佹湰鏉ュ氨鐢?`brainPick` 绠★紝涓嶉渶瑕佺粫鍘荤湅鏉跨殑閫夋嫨銆?- 鍚屼竴涓潵婧愯繕鏈夌浜屼釜鍏ュ彛锛?*鍙屽嚮宸ヤ綔鍖鸿妭鐐?*涔熶細璋?`toggleView('board')`銆傜幇鍦ㄤ繚鐣欏弻鍑伙紙浠嶇劧閫変腑璇ュ伐浣滃尯锛夛紝鍙槸涓嶅啀鍒囪鍥俱€?- `toggleView` 椤烘墜鏀舵垚涓€涓笉鍐嶉獥浜虹殑鍑芥暟锛氬弬鏁颁繚鐣欐槸涓轰簡涓嶆敼鍔ㄥ悇澶勮皟鐢ㄧ偣锛屼絾鍐呴儴鐩存帴 `setView('brain')`銆佸瓨 `brain`锛屼笉浼氬啀寰€ `localStorage` 鍐欎竴涓笉瀛樺湪鐨勮鍥俱€傚師鍏堥偅鍙?`if (value === 'board' || value === 'brain') loadSkills()` 涔熺畝鍖栨垚鐩存帴 `loadSkills()`銆?- 椤甸潰鐜板湪鍙墿澶ц剳涓€涓鍥撅紝涓嶅瓨鍦ㄣ€屽垏杩囧幓鏄櫧灞忋€嶇殑鍙兘銆?- 娌℃湁鍔ㄧ殑閮ㄥ垎锛氳剳鍥句笂鐨勪换鍔℃暟銆佸乏涓嬨€屽凡鎵ц浠诲姟銆嶃€佸崱鐗囨暟鎹兘杩樿 `board` 鎶曞奖锛岄偅鏄腑鏋㈢殑鏁版嵁妯″瀷锛屼笉鏄湅鏉跨晫闈€€備腑鏂囨彁绀洪噷鍋舵湁銆岀湅鏉裤€嶅瓧鏍凤紙濡傘€屽凡浠庣湅鏉跨Щ闄ゃ€嶏級璇寸殑鏄繖鏉′换鍔¤褰曪紝涓嶆槸閭ｄ釜椤甸潰銆?- 楠岃瘉锛氭柊澧?`test/brain-no-board-entry.mjs`锛屾柇瑷€銆屽湪鐪嬫澘涓墦寮€銆嶄笌 `toggleView('board')` 閮藉凡娑堝け銆乣toggleView` 鍙細钀藉洖 brain 涓斿瓨鐨勬槸 brain銆佽鎯呴潰鏉夸粛浠ャ€岀敓鏁堟妧鑳姐€嶆敹灏句笖涓婁竴鐗堝姞鐨勩€屽凡缁戜俊鎭潵婧愩€嶈繕鍦ㄣ€佸弻鍑讳粛鑳介€変腑銆侀〉闈㈠澹冲彧娓叉煋 `renderBrain()`銆傛妸鎸夐挳鍔犲洖鍘诲啀璺戯紝绗竴鏉℃柇瑷€鍗冲け璐ャ€傚叏濂?27 涓敤渚嬮€氳繃銆?
## 0.37.33 宸ヤ綔鍖鸿鎯呰ˉ涓娿€屽凡缁戜俊鎭潵婧愩€?
- 鐜拌薄锛氬彸閿伐浣滃尯鑳界粦淇℃伅鏉ユ簮锛屼絾鎵撳紑銆屽伐浣滃尯璇︽儏銆嶇湅涓嶅埌缁戜簡浠€涔堚€斺€斿彧鏈変换鍔℃暟銆佸璇濄€佺粦瀹氭妧鑳姐€傜粦瀹屼笉鐭ラ亾鏈夋病鏈夌敓鏁堬紝鎯虫牳瀵瑰彧鑳藉啀鐐瑰紑涓€娆″脊绐椼€?- 璇︽儏闈㈡澘鏂板銆屽凡缁戜俊鎭潵婧愩€嶄竴鏍忥細鏍囬甯︽暟閲忥紙濡傘€屽凡缁戜俊鎭潵婧?路 2 涓€嶏級锛屼笅闈㈤€愭潯鍒楀嚭**鑱旂郴浜?/ 缇ょ殑鍚嶅瓧**锛屽彸渚ф爣鍑?*娓犻亾 路 绫诲瀷**锛堛€屽井淇?路 缇よ亰銆嶃€屼紒涓氬井淇?路 鑱旂郴浜恒€嶏級銆傚悕瀛楄繃闀跨渷鐣ユ樉绀猴紝鎮仠鍙湅鍏ㄥ悕锛屼笉浼氭妸闈㈡澘鎾戝銆?- 鏈粦鏃朵笉鐣欑┖琛岋紝鐩存帴鍐欐槑鍚箟锛氥€屾湭缁戝畾锛氳繖涓伐浣滃尯鐩墠涓嶆帴鏀跺閮ㄤ細璇濈殑娑堟伅銆傘€嶁€斺€旈伩鍏嶅拰銆岃繕娌″姞杞藉嚭鏉ャ€嶆贩涓轰竴璋堛€?- 涓€鏍忓簳涓嬬粰鎸夐挳锛岀洿鎺ユ墦寮€鍚屼竴濂楁潵婧愬脊绐楋細宸茬粦鏃跺啓銆岃皟鏁翠俊鎭潵婧愩€嶏紝鏈粦鏃跺啓銆岀粦瀹氫俊鎭潵婧愩€嶏紝涓嶇敤鍐嶅洖鍙抽敭鑿滃崟鎵俱€?- 鍚嶅瓧缂哄け鏃剁敤 `username` 鍏滃簳锛屼笉鍑虹幇绌虹櫧琛屻€?- 鏁版嵁鏉ユ簮灏辨槸閭ｅ紶 `brainWsSources` 琛紙`wsSourcesOf`锛夛紝鍜屽彸閿彍鍗曘€佸脊绐楀叡鐢ㄤ竴浠斤紝涓嶉澶栧彂璇锋眰銆佷笉鏂板瀛樺偍閿紱鍦ㄥ脊绐楅噷鏀瑰畬锛屽叧鎺夊啀寮€璇︽儏绔嬪埢鏄柊鐨勩€?- 楠岃瘉锛氭柊澧?`test/brain-ws-sources-detail.mjs`锛岄櫎浜嗘柇瑷€鎺ョ嚎锛岃繕鐢ㄦ渶灏?`h()` 鎶婅鎯呴噷閭ｄ竴娈?*鐪熺殑娓叉煋鍑烘潵**锛屾鏌ユ竻鍗曢噷纭疄鏈夈€岃棰戝埗浣滅兢銆嶃€屽紶涓夈€嶃€佹爣绛炬槸銆屽井淇?路 缇よ亰銆嶃€屼紒涓氬井淇?路 鑱旂郴浜恒€嶃€佹湭缁戞椂鍑虹幇绌虹姸鎬佷笌缁戝畾鍏ュ彛銆佹棤鍚嶅瓧鏃跺洖閫€鍒?`username`銆傛妸璇诲彇涓庢覆鏌撳垹鎺夊啀璺戝悓涓€濂楃敤渚嬶紝绗竴鏉℃柇瑷€鍗冲け璐ャ€傚叏濂?25 涓敤渚嬮€氳繃銆?
## 0.37.32 淇銆屽姪鎵嬨€嶅拰銆岃棰戝埗浣溿€嶄袱涓伐浣滃尯棰滆壊瀹屽叏涓€鏍?
- 鐜拌薄锛氳瀺鍚堟槦杞ㄧ毊鑲や笅锛屽姪鎵嬨€佽棰戝埗浣溿€佺鐮斻€佷复搴婅瘯楠屻€佺梾渚嬭鏁般€佹暟鎹垎鏋愩€佽鏂囨挵鍐欍€佹枃浠舵暣鐞嗐€佹妧鑳界鐞嗐€丏SH鎻掍欢鍒朵綔銆乀askboard銆丷銆乨eepseek-harness鈥︹€?涓€澶х墖宸ヤ綔鍖哄叏鏄悓涓€绉嶉噾鑹诧紝鑲夌溂鍒嗕笉鍑鸿皝鏄皝銆?- 鏍瑰洜鍦?`fusionBrainColors`锛氬畠鎶婃瘡涓伐浣滃尯**涓€璺蛋鍒版渶椤跺眰绁栧厛**锛屽啀鎸夐偅涓牴鐨勫悕瀛楀彇鑹层€傝繖浜涘伐浣滃尯閮藉湪 `OneDrive\work` 搴曚笅锛屾牴鍏ㄦ槸 `work`锛屼簬鏄懡涓?`/^work$/` 鍒嗘敮锛?*24 涓伐浣滃尯閲屾湁 21 涓鍒锋垚 `#f2c86f`**銆傜浉閭诲厔寮熺洰褰曟湰鏉ュ氨鏄潬棰滆壊鍖哄垎鐨勶紝鏍圭洰褰曞嵈鎴愪簡涓€涓妸鏁存５瀛愭爲鍚炴帀鐨勯厤鑹插崟浣嶃€?- 鍙︿竴涓悗鏋滐細`/鍏朵粬/` 閭ｆ潯 `#52d6c5` 鍒嗘敮涔熶竴璧峰け鏁堜簡鈥斺€斿畠鍒ゆ柇鐨勬槸鏍圭殑鍚嶅瓧锛岃€屾牴鏄?`work` 涓嶆槸 `鍏朵粬`锛屾墍浠ヨ繖鏉¤鍒欓暱鏈熷舰鍚岃櫄璁俱€?- 鏀规硶锛氳瀺鍚堢毊鑲や笉鍐嶈嚜宸卞彂鏄庝竴濂楅厤鑹诧紝鐩存帴澶嶇敤鏅€氱毊鑲ら偅濂?`brainWorkspaceColors`鈥斺€斿畠鎸?*鍦烘櫙閿氱偣**鍒嗚壊锛堥亣鍒?Agent 鍦烘櫙灏卞仠锛屼笉鍐嶅線涓婄埇鍒版牴锛夛紝鏂板満鏅彇銆岀宸茬敤鑹叉渶杩溿€嶇殑鑹茬浉锛屽苟涓旇壊鐩告寜璺緞瀛樿繘 `localStorage`銆傝瀺鍚堝彧鎶婇ケ鍜屽害鍜屼寒搴︽崲鎴愯嚜宸遍偅妗ｆ洿浜殑 `78% / 69%`锛岃壊鐩镐笉鍔ㄣ€?- 鏁堟灉锛堢湡瀹炰腑鏋㈡暟鎹洖鏀撅級锛?4 涓伐浣滃尯寰楀埌 11 涓簰涓嶇浉鍚岀殑棰滆壊锛屽姪鎵?`hsl(174)` 闈掕摑銆佽棰戝埗浣?`hsl(241)` 钃濈传銆佺鐮?`hsl(106)` 榛勭豢銆佷复搴婅瘯楠?`hsl(129)` 缁裤€佺瑪璁板簱 `hsl(196)` 澶╄摑銆傚瓙鐩綍浠嶈窡闅忔墍灞炲満鏅紙`鍔ㄧ敾绉戞櫘绫籤 璺熺潃 `瑙嗛鍒朵綔`锛夛紝杩欐槸鍘熸湰灏辨兂瑕佺殑灞傜骇鍏崇郴锛屼笉鏄挒鑹层€?- 閰嶈壊杩樺彉绋充簡锛氫互鍓嶆瘡娆″埛鏂伴兘鎸夌洰褰曟爲鐜扮畻锛岀幇鍦ㄨ壊鐩歌惤鐩橈紝閲嶅紑椤甸潰銆佺洰褰曢『搴忓彉鍖栥€佹柊澧炲伐浣滃尯閮戒笉浼氳宸叉湁宸ヤ綔鍖烘崲鑹层€?- 楠岃瘉锛氭柊澧?`test/brain-workspace-colors.mjs`锛堟鍓?`fusionBrainColors` **涓€鏉℃祴璇曢兘娌℃湁**锛屾墍浠ヨ繖涓洖褰掓墠鑳芥倓鎮勪笂绾匡級锛岃鐩栥€屽厔寮熷満鏅悇鑷垚鑹层€嶃€屽瓙绾т粛缁ф壙銆嶃€岃壊鐩搁棿闅?鈮?0掳銆嶃€岀洰褰曢『搴忓彉鍖栦笉鎹㈣壊銆嶃€屽埛鏂板悗浠嶄竴鑷淬€嶃€屾柊澧炲満鏅笉鎶㈠崰宸叉湁棰滆壊銆嶃€岄厤鑹蹭笉鏀规暟鎹€嶃€傛妸鏃у疄鐜拌繕鍘熻繘涓存椂鏂囦欢璺戝悓涓€濂楃敤渚嬶紝绗竴鏉℃柇瑷€銆屽姪鎵?and 瑙嗛鍒朵綔 must not share a colour銆嶅嵆澶辫触锛岀‘璁ゆ祴璇曠湡鐨勬姄寰椾綇杩欎釜 bug銆傚叏濂?24 涓敤渚嬮€氳繃銆?
## 0.37.30 銆屽凡鎵ц浠诲姟銆嶄笉鍐嶈嚜宸辨帀琛岋細鍙湁鐐广€屽垹闄ゃ€嶆墠浼氫笉瑙?
- 掉行的根因是两道静默过滤，都跟「删除」无关：
  1. **闆剁偣鍒?*锛歚brainExecutedToday` 鐢?`at < startOfToday()` 鎶婃槰澶╁惎鍔ㄧ殑浠诲姟涓㈡帀銆備换鍔′竴鏃﹁窇瀹岋紙`running` 鍙?false锛夛紝璺ㄨ繃闆剁偣閭ｄ竴鍒诲氨浠庡垪琛ㄩ噷娑堝け鈥斺€旂敤鎴锋病鐐硅繃浠讳綍鎸夐挳銆?  2. **闅愯棌琛ㄦ瘮杈冭繃瀹?*锛歚entry.at <= hiddenAt` 浼氭妸銆屼换浣曚竴娆′笉鏅氫簬鍒犻櫎璁板綍鐨勬墽琛屻€嶉兘鍚炴帀銆傝繖鏉′繚鐣欐槸鏈夋剰鐨勨€斺€旈檲鏃у揩鐓э紙鍗＄墖鍚姩鏃堕棿姣斿垹闄よ褰曡繕鏃э級涓嶈兘璁╄鍒犵殑浼氳瘽澶嶆椿锛涗絾閰嶅悎涓婇潰鐨勯浂鐐瑰垏锛屽氨鎴愪簡銆屾病鐐瑰垹闄や篃鎺夎銆嶇殑涓€閮ㄥ垎銆?- 鐜板湪鐨勮鍒欙細璺戣繃鐨勪换鍔′竴鐩寸暀鍦ㄥ垪琛ㄩ噷锛屽彧鏈夌敤鎴风偣銆屽垹闄ゃ€嶆墠娑堝け銆傝法澶┿€佹墽琛岀粨鏉熴€佷細璇濆垪琛ㄧ煭鏆傜己涓€鏉￠兘涓嶅啀璁╁畠鎺夎銆?- 鍒犻櫎鐨勫垽瀹氾細鍙棌銆屼笉鏅氫簬鍒犻櫎璁板綍銆嶇殑鎵ц鈥斺€旇鍒犵殑閭ｄ竴娆′笉浼氬洜涓哄埛鏂般€佹敼鍚嶃€佽繍琛屾爣璁板彉鍖栬€屽娲伙紱鍚屼竴浼氳瘽鐪熸閲嶆柊鎵ц锛坄launchedAt` 鍙樻柊锛夌収甯稿嚭鐜般€俙hideBrainDoneTask` 鍘婚噸鏉′欢鍚屾鏀规垚 `=== stamp`锛屽垹鍚屼竴鏉′袱娆℃槸绌烘搷浣溿€?- 鍘绘帀鍒楄〃 40 鏉′笂闄愶細浠ュ墠绗?41 鏉¤捣浼氳闈欓粯鎴柇锛岀湅涓婂幓涔熷儚銆岃嚜宸卞皯浜嗐€嶃€傞潰鏉挎湰韬湁 `max-height:46%` 鍔犳粴鍔紝涓嶄細鎾戠牬鐢诲竷銆?- 鏃堕棿鍒楋細浠婂ぉ鐨勪粛鍙啓 `10:58`锛涙洿鏃╃殑琛ユ垚 `11-17 10:58`锛岃法澶╂贩鎺掓椂涓嶄細鍑虹幇涓ゆ潯鐪嬬潃鏃堕棿涓€鏍风殑璁板綍銆?- 宸ュ叿鏉℃彁绀烘敼涓恒€岃窇杩囩殑浠诲姟閮界暀鍦ㄨ繖閲岋紝鍙湁鐐广€屽垹闄ゃ€嶆墠浼氫笉瑙併€嶏紱琛屽唴鍒犻櫎鎸夐挳鎻愮ず鏀逛负銆岀Щ闄よ繖涓€鏉★紙涓嶅垹闄や細璇濓級銆嶃€?- 楠岃瘉锛歚test/brain-executed-tasks.mjs` 鏂█涓嶅啀鍑虹幇 `at < from`锛沗test/brain-executed-tasks-behavior.mjs` 鐪熻窇鍑芥暟锛屾柊澧炪€屾墽琛岀粨鏉熶笉鎺夎銆嶃€岄檲鏃у揩鐓т笉澶嶆椿琚垹浼氳瘽銆嶄袱鏉＄敤渚嬨€傚叏濂?22 涓敤渚嬮€氳繃銆?
## 0.37.31 「已执行任务」每行右键：终止任务 / 补充引导

- 鍙抽敭銆屽凡鎵ц浠诲姟銆嶉噷鐨勪换鎰忎竴琛岋紝寮瑰嚭璇ヨ鑷繁鐨勮彍鍗曪紝**鍙湁涓ら」**锛?*缁堟浠诲姟**銆?*琛ュ厖寮曞**銆傝鐨勬偓鍋滄彁绀哄悓姝ヨ鏄庛€屽彸閿彲缁堟浠诲姟鎴栬ˉ鍏呭紩瀵笺€嶏紝涓嶇敤闈犵寽銆?- **缁堟浠诲姟**瑕佷袱姝ヤ竴璧峰仛锛岀己涓€姝ュ氨鐣欏潙锛?  1. `Session.cancel()` 鎺愭柇杩欎竴杞€斺€斿彧鏀朵腑鏋换鍔＄殑璇濓紝Agent 杩涚▼杩樺湪璺戯紝鍥炲杩樹細缁х画鍐掑嚭鏉ャ€?  2. `POST /tasks/:id/cancel`锛坄reason: terminated-from-brain`锛夋妸涓灑杩欒疆鏀跺熬鈥斺€斿彧鎺愪細璇濈殑璇濓紝鍗＄墖浼氭案杩滃仠鍦ㄣ€岃繘琛屼腑銆嶏紝绛変竴涓啀涔熶笉浼氭潵鐨勫洖鎶ャ€?  - 浼氳瘽閭ｈ竟鎶?`TASK_CLOSED` / `TASK_NOT_FOUND` 瑙嗕负宸叉敹灏撅紝涓嶅脊閿欙紱瀹夸富淇濈暀鎺掗槦涓殑寰呭姙锛坄cancel` 鍙仠褰撳墠杞紝闃熷垪 FIFO 缁х画锛夈€?  - 宸茬粨鏉熺殑浠诲姟娌℃湁姝ｅ湪璺戠殑杞锛岃繖涓€椤逛繚鐣欎絾缃伆锛堟偓鍋滆鏄庡師鍥狅級锛岃彍鍗曠粨鏋勪笉闅忕姸鎬佸彉鏉ュ彉鍘伙紱璇皟涔熺洿鎺ユ彁绀恒€屽凡缁忕粨鏉熶簡锛屼笉闇€瑕佺粓姝€€嶃€?- **琛ュ厖寮曞**涓嶆柊璧蜂换鍔°€佷笉鐢宠鎵ц璁稿彲锛岀洿鎺ュ線鍘熶細璇濊ˉ涓€鏉¤姹傦細
  - 姝ｅ湪鎵ц 鈫?`prompt(content, 'steer')` 鎻掕繘褰撳墠杩欎竴杞紝璁╁畠绔嬪埢鏀规柟鍚戯紱
  - 宸茬粡缁撴潫 鈫?`prompt(content, 'queue')` 鎺掑湪鍚庨潰锛岃瀹冩帴鐫€鍋氫笅涓€姝ャ€?  - 杩欐槸銆岃ˉ鍏呫€嶅拰銆屽啀寮€涓€涓换鍔°€嶇殑鍖哄埆锛屼篃閬垮厤涓轰竴鍙ュ紩瀵煎張鍗犱竴娆℃墽琛岃鍙€傚彂閫佽蛋 `buildPromptContent`锛岄檮浠朵笌鍥剧墖瑙勫垯鍜屽乏渚ц拷闂涓€鑷淬€?- 寮瑰眰娌跨敤銆屼慨鏀瑰璇濇爣棰樸€嶉偅濂楋紙`dtb-brain-rename-layer`锛夛細Esc 鎴栫偣閬僵鍏抽棴锛宍Ctrl+Enter` 鍙戦€侊紝绌哄唴瀹逛笉鑳芥彁浜わ紝鍙戦€佷腑绂佺敤鎸夐挳骞舵樉绀哄け璐ュ師鍥犮€?- 缁堟鍚庡埛鏂扮湅鏉垮揩鐓э紝琚粓姝㈢殑鍗℃寜涓灑瑙勫垯钀藉埌 `done` 鍒楋紝琛屼粛鍦ㄥ垪琛ㄩ噷銆佺姸鎬佸彉鎴愩€屽凡缁撴潫銆嶁€斺€斾笉浼氬洜涓虹粓姝㈠氨浠庡垪琛ㄦ秷澶便€?- 楠岃瘉锛氭柊澧?`test/brain-done-menu.mjs`锛屾柇瑷€銆岃彍鍗曟濂戒袱椤广€佹病鏈夊浣欏叆鍙ｃ€嶃€屽凡缁撴潫鐨勪换鍔′笉鑳界粓姝€€嶃€屽厛鍋滀細璇濆啀鏀朵腑鏋€€嶃€宍steer` / `queue` 鎸夎繍琛岀姸鎬佸垎娴併€嶃€屽紩瀵间笉鐢宠鎵ц璁稿彲銆嶃€孍sc 涓?Ctrl+Enter 閮藉湪銆嶏紱鍏ㄥ 22 涓敤渚嬮€氳繃銆?- 椤哄甫淇?`test/brain-dock-fixed.mjs`锛氬畠杩樺湪鏂█鏃х殑銆屽脊绐楁暣浣撲笉婊?/ 鑺傜偣閾惧悆婊″墿浣欓珮搴︺€嶏紝鑰?`client.js` 鏃╁凡鏀规垚銆屽唴瀹逛紭鍏堛€佽妭鐐归摼鏈€楂?112px銆佹瀬灏忕獥鍙ｆ暣浣撴粴鍔ㄣ€嶃€傛柇瑷€鏀规垚涓庣幇琛屾牱寮忎竴鑷达紝閬垮厤杩欐潯闀挎湡璇姤鎺╃洊鐪熷疄鍥炲綊銆?
## 0.37.29 「已执行任务」显示所有新执行的任务，删除不再永久生效

- 姝ｅ湪鎵ц鐨勪换鍔′竴寰嬫樉绀猴紝鍝€曞畠鏄槰澶╁惎鍔ㄣ€佽法杩囬浂鐐硅繕鍦ㄨ窇鐨勶紱琛屽熬鍐欍€岃繍琛屼腑銆嶈€屼笉鏄椂闂淬€備互鍓嶆寜銆屼粖澶╅浂鐐逛箣鍚庡惎鍔ㄣ€嶇‖鍒囷紝璺ㄥ鐨勯暱浠诲姟浼氱洿鎺ヤ粠鍒楄〃閲屾秷澶便€?- 宸茬粨鏉熺殑浠诲姟浠嶇劧鍙垪浠婂ぉ鐨勶紝閬垮厤鍒楄〃鏃犻檺闀裤€?- 鍒犻櫎鐨勮涔夋敼浜嗭細浠ュ墠鏄€岃繖涓細璇濇案涔呬笉鍐嶅嚭鐜般€嶏紝鐜板湪鏄€岃棌鎺夎繖涓€娆℃墽琛屻€嶃€傞殣钘忚〃浠?`{浼氳瘽: 1}` 鏀规垚 `{浼氳瘽: 璇ユ鎵ц鐨勬椂闂磢`锛屽悓涓€涓細璇濆啀璺戜竴娆★紙鍚姩鏃堕棿鏇存柊锛夊氨閲嶆柊鍑虹幇锛屼笉绠′箣鍓嶅垹杩囧灏戞銆?- 姝ｅ湪鎵ц鐨勮涓嶇粰鍒狅紙鎸夐挳缃伆锛屾彁绀恒€屼换鍔℃鍦ㄦ墽琛岋紝缁撴潫鍚庢墠鑳戒粠鍒楄〃绉婚櫎銆嶏級锛岄伩鍏嶈浜鸿浠ヤ负鍒犻櫎绛変簬鍙栨秷浠诲姟銆?- 浠嶇劧鍙鐪熷疄浠诲姟鍗★紙鍗′笂鏈変細璇?+ 鏈夊惎鍔ㄦ椂闂达級锛屾櫘閫氳亰澶╀笉杩涜繖涓垪琛紱鍒犻櫎渚濈劧鍙啓鏈満闅愯棌琛紝涓嶅垹浼氳瘽銆佷笉鍔ㄥ崱鐗囥€佷笉鍙栨秷瀹氭椂浠诲姟銆?- 楠岃瘉锛歚test/brain-executed-tasks.mjs` 鍚屾鏂拌涔夛紱鏂板 `test/brain-executed-tasks-behavior.mjs` 鐪熻窇鍑芥暟楠岃瘉涓夋潯瑙勫垯鈥斺€旀槰澶╁惎鍔ㄤ絾鍦ㄨ窇鐨勪换鍔′細鏄剧ず銆佹槰澶╁凡缁撴潫鐨勪笉鏄剧ず銆佸垹杩囦箣鍚庡悓涓€浼氳瘽鍐嶈窇浼氬洖鏉ャ€佸湪璺戠殑浠诲姟鍗充娇鍒犺繃涔熸樉绀恒€佸悓涓€浼氳瘽澶氬紶鍗″彧鐣欐渶鏂颁竴鏉°€?
## 0.37.28 修复「信息来源」关不掉，候选改成微信已订阅会话

- 鍏充笉鎺夌殑鍘熷洜锛氬脊绐楄鎸傚湪鐢诲竷 `.dtb-brain` 鍐呴儴锛岃€岀敾甯冨湪 `onPointerDown` 閲屽仛浜?`preventDefault()` + `setPointerCapture()`銆傛寚閽堣鐢诲竷鎹曡幏鍚庯紝鎸変笅涓庢姮璧蜂笉鍐嶈惤鍦ㄩ伄缃╂垨 脳 鎸夐挳涓婏紝`click` 灏变笉浼氳Е鍙戯紝鐪嬭捣鏉ュ氨鏄€屾墦寮€鍚庡叧涓嶆帀銆嶃€?- 淇硶锛氭妸寮圭獥鎸埌椤甸潰灞傦紝鍜屻€屽綊妗ｃ€嶅脊绐楀苟鎺掓覆鏌擄紝褰诲簳绂诲紑鐢诲竷鎷栧姩瀹瑰櫒锛涘悓鏃堕潰鏉垮唴閮ㄥ `mousedown` / `pointerdown` / `click` 鍏ㄩ儴闃绘鍐掓场锛岄伄缃╂敼涓哄湪鎸変笅鏃跺氨鍏抽棴銆偯?銆併€屽畬鎴愩€嶃€丒sc銆佺偣閬僵鍥涙潯鍏抽棴璺緞閮芥仮澶嶃€?- 鍊欓€夋潵婧愭敼浜嗭細涓嶅啀鎷夋暣涓€氳褰曪紙`/wechat/contacts`锛夛紝鍙垪寰俊鎻掍欢閲?*宸茬粡璁㈤槄杩?*鐨勪細璇濓紙`/wechat/subscriptions`锛夈€備篃灏辨槸銆屽井淇℃彃浠剁瓫杩囪皝锛岃繖閲屽氨鍙垪璋併€嶏紱瑕佸姞鏂扮殑鍊欓€夛紝鍏堝幓寰俊鎻掍欢璁㈤槄銆?- 鍥犱负鍊欓€夊彧鏈夊凡璁㈤槄鐨勫嚑鍗佹潯锛屾悳绱㈡敼鎴愮函鏈湴杩囨护锛屼笉鍐嶉€愬瓧璇锋眰鎺ュ彛锛涙笭閬撳垎椤靛幓鎺夛紙璁㈤槄椤硅嚜甯︽笭閬擄紝鐩存帴鏍囧湪琛屼笂锛夛紝绫诲瀷绛涢€夋墿鍒板叏閮?/ 鑱旂郴浜?/ 缇よ亰 / 鍏紬鍙凤紝骞跺姞浜嗐€屽埛鏂般€嶆寜閽墜鍔ㄩ噸璇昏闃呫€?- 璁㈤槄涓虹┖鏃舵槑纭彁绀恒€屽井淇℃彃浠惰繕娌℃湁璁㈤槄浠讳綍浼氳瘽锛氬厛鍦ㄥ井淇℃彃浠堕噷璁㈤槄鑱旂郴浜?/ 缇わ紝杩欓噷鎵嶄細鍑虹幇鍊欓€夈€嶏紝涓嶅啀鏄剧ず鎴愮┖鍒楄〃銆?- 楠岃瘉锛歚test/brain-ws-sources.mjs` 澧炲姞鏂█鈥斺€斿€欓€夊彧鏉ヨ嚜 `/wechat/subscriptions` 涓斾笉鍐嶅嚭鐜?`/wechat/contacts`銆佹悳绱笉鍙戣姹傘€佸脊绐楁寕鍦ㄩ〉闈㈠眰涓斾笉鍦ㄧ敾甯冨潡鍐呫€佸洓鏉″叧闂矾寰勯綈鍏ㄣ€俙brain-home-archives` / `brain-layout-bootstrap` 涓や釜椤靛３娴嬭瘯琛ヤ笂鏂版覆鏌撳嚱鏁扮殑妗┿€?
## 0.37.27 鍙抽敭宸ヤ綔鍖猴細鍘绘帀銆屾柊寤虹┖瀵硅瘽銆嶏紝鎹㈡垚銆屼俊鎭潵婧愩€?
- 銆屾柊寤虹┖瀵硅瘽銆嶄粠宸ヤ綔鍖哄彸閿彍鍗曚笅绾匡紱绌哄璇濇病鏈夊悕瀛椼€佹病鏈夌洰鏍囷紝瀹规槗鍙樻垚涓€鍫嗘棤涓讳細璇濄€傞渶瑕佸紑鏂板璇濇椂璧般€屾柊寤轰换鍔°€嶏紝浠诲姟鏈韩灏变細甯︿笂宸ヤ綔鍖轰笌鎻忚堪銆?- 鏂板銆屼俊鎭潵婧愩€嶏細鐐瑰紑鏄繖涓伐浣滃尯涓撳睘鐨勬潵婧愰€夋嫨闈㈡澘锛岀敤鏉ユ寚瀹氥€岃繖涓伐浣滃尯鎺ユ敹鍝簺澶栭儴浼氳瘽鐨勬秷鎭€嶃€?- 闈㈡澘閲屾寜娓犻亾鍒嗛〉锛堝井淇?/ 浼佷笟寰俊锛夈€佹寜绫诲瀷绛涢€夛紙鍏ㄩ儴 / 鑱旂郴浜?/ 缇よ亰锛夛紝鍙悳绱㈠悕瀛楋紱鍊欓€夋潵鑷井淇℃彃浠剁殑鑱旂郴浜烘帴鍙ｏ紝璇讳笉鍒版椂濡傚疄鎶ラ敊锛屼笉浼氬亣瑁呯┖鍒楄〃銆傛悳绱㈠仠鎵?250ms 鎵嶅彂璇锋眰锛屾參鍝嶅簲涓嶄細鐩栨帀鏂扮粨鏋溿€?- 鐐逛竴琛屽嵆鍔犲叆锛屽啀鐐瑰嵆绉诲嚭锛涘凡鎸囧畾鐨勬潵婧愬湪涓婃柟浠ユ爣绛惧垪鍑猴紝鏍囩涓婄殑 脳 鍙洿鎺ョЩ闄ゃ€傚凡鎸囧畾 0 涓椂鏄庣‘鍐欍€岃繖涓伐浣滃尯鐩墠涓嶆帴鏀跺閮ㄤ細璇濈殑娑堟伅銆嶃€?- 鏉ユ簮琛ㄦ寜宸ヤ綔鍖哄瓨鍦ㄦ湰鏈猴紙`dsh.my-taskboard.brain.wsSources.v1`锛夛紝鍙褰曘€屽摢涓伐浣滃尯鐨勬秷鎭潵鑷皝銆嶏紱涓嶅缓浼氳瘽銆佷笉鏀逛换鍔″崱銆佷笉鍙栨秷浠讳綍瀹氭椂浠诲姟銆傝鍧忎簡鎸夌┖琛ㄥ鐞嗭紝涓嶅奖鍝嶈剳鍥炬覆鏌撱€?- 绉婚櫎銆屾柊寤虹┖瀵硅瘽銆嶅悗锛屽彧鏈嶅姟浜庡畠鐨?`createConversationInWorkspace` 涓€骞跺垹闄わ紝涓嶇暀姝讳唬鐮併€?- 楠岃瘉锛氳彍鍗曢」涓庨『搴忋€佹潵婧愯〃璇诲啓銆佸幓閲嶄笌绉婚櫎銆佸€欓€夋媺鍙栦笌绛涢€夈€侀潰鏉跨┖鎬佷笌鏍囩锛屽叏閮ㄧ敱鏂板鐨?`test/brain-ws-sources.mjs` 瑕嗙洊锛沗test/brain-scheduled-tasks.mjs` 鐨勮彍鍗曢『搴忔柇瑷€鍚屾鏇存柊銆?
## 浼樺寲鍙嶅杩涘叆鐪嬫澘鐨勭瓑寰?
- 鍘熷洜锛氭瘡娆￠噸鎸傞〉闈㈤兘娓呯┖鍏崇郴鏁版嵁骞剁瓑寰呬笁涓帴鍙ｅ強瀹夸富鐩綍锛屾渶鎱㈡帴鍙ｅ喅瀹氶灞忕瓑寰呮椂闂淬€?- 鍚屼竴瀹㈡埛绔繍琛屾湡闂翠繚鐣欐渶鍚庝娇鐢ㄧ殑宸ヤ綔鍖哄眰绾с€佷細璇濆綊灞炪€佸埆鍚嶅拰宸插氨缁洰褰曪紱閲嶆柊杩涘叆鐩存帴鎭㈠瀹屾暣鑴戝浘锛屾帴鍙ｅ湪鍚庡彴鏇存柊銆?- 缂撳瓨璺熼殢椤甸潰鍐呯殑鍏崇郴淇敼鏇存柊锛涘埛鏂板け璐ヤ繚鐣欏搴旀暟鎹紝鎴愬姛杩斿洖鐨勭┖缁撴灉姝ｅ父搴旂敤鍒犻櫎銆傚涓荤洰褰曚复鏃?pending/loading/error 鏃剁户缁樉绀哄凡鏈夌洰褰曘€?- 缂撳瓨涓嶆寔鏈変細璇濇帶鍒跺櫒鎴栧洖澶嶈闃咃紝涓嶅啓纾佺洏锛涢娆″惎鍔ㄤ粛绛夊緟鍏崇郴灏辩华锛岄伩鍏嶉噸鏂板紩鍏ヤ复鏃跺竷灞€闂垏銆傜寮€椤甸潰鍚庣殑杩熷埌鍝嶅簲浠嶄笉鍙戝竷銆?- 楠岃瘉锛氱敓浜х姸鎬佸垵濮嬪寲鏃犻渶缃戠粶鍗冲彲鎭㈠锛涙帴鍙ｅけ璐ヤ繚鐣欐暟鎹€佹垚鍔熷垹闄ゃ€佸師蹇収涓嶈淇敼銆侀灞忛棬鎺с€佸嵏杞芥竻鐞嗗強甯冨眬绋冲畾鎬ф祴璇曢€氳繃銆傛湭瀵圭湡瀹炲鎴风鍔犺浇鑰楁椂鍋氶噺鍖栨祴閲忋€?
## 涓婁笅杈撳叆妗嗗昂瀵镐竴鑷?
- 涓灑涓庤拷闂潰鏉垮叡鐢?10px / 12px 鍐呰竟璺濆拰 6px 鍐呭闂磋窛锛涜拷闂爣棰樿瀵归綈涓灑妯″瀷鏍忕殑 25px 琛岄珮銆?- 涓ゅ鏂囨湰杈撳叆鍖虹粺涓€涓哄崟琛岄粯璁?34px 楂樺害銆?0px 琛岄珮銆佺浉鍚屽唴杈硅窛锛涙彁浜?/ 鍙戦€佹寜閽悓涓?34px 楂樸€?3px 瀛楀彿鍜岀浉鍚屽搴﹁鍒欍€?- 淇濈暀涓婁笅灞呬腑銆佸悓瀹戒笌鐜荤拑鏉愯川锛涢檮浠跺拰鍙嶉鍐呭浠嶅彲鎸夐渶瑕佽嚜鐒跺睍寮€銆?
## 修复重新进入时先显示临时布局

- 鏍瑰洜锛歍askBoard 閲嶆寕鏃跺眰绾?/ 浼氳瘽褰掑睘鍒濆涓虹┖锛屽厛鎸夊涓荤洰褰曞叧绯荤敾涓€鐗堬紱宸ヤ綔鍖烘敞鍐岃〃銆佷細璇濆綊灞炲拰鍒悕鍒嗗埆杩斿洖鍚庯紝鍥捐氨鍐嶆鎺掔増銆?- 鍒濆鍖栧苟琛屽姞杞戒笁浠藉叧绯绘暟鎹紝鍏ㄩ儴鎴愬姛鎴栨槑纭け璐ュ悗缁熶竴鍙戝竷锛涘涓诲伐浣滃尯鍙婁細璇濈洰褰曟湭灏辩华鍓嶆樉绀恒€屾鍦ㄦ仮澶嶈剳鍥惧竷灞€鈥︺€嶏紝涓嶅厛缁樺埗涓存椂鍥捐氨銆?- 棣栨鍏崇郴鍔犺浇鏈?8 绉掕秴鏃朵笌鏄惧紡闄嶇骇鎻愮ず锛涚寮€椤甸潰鍚庡拷鐣ヨ繜鍒板搷搴旓紝棣栨鍙戝竷瀹屾垚鍚庢墠鍚姩宸ヤ綔鍖哄眰绾ц疆璇€€?- 鍚庣画鐩綍澶勪簬 pending/loading 鏃朵繚鐣欎笂涓€浠藉畬鏁村揩鐓э紝鐪熷疄 ready 缁撴灉锛堝惈鍒犻櫎锛夌収甯哥敓鏁堬紱鍚屼竴瀹㈡埛绔唴閲嶆柊杩涘叆淇濈暀骞崇Щ銆佺缉鏀撅紝鏃嬭浆缁х画娌跨敤宸蹭繚瀛樿搴︺€?- brain-layout-bootstrap.mjs 瑕嗙洊鎺ュ彛涔卞簭銆佸涓诲氨缁€佽秴鏃跺け璐ャ€佸嵏杞芥竻鐞嗗拰棣栧睆闂ㄦ帶锛涚嫭绔?React 娴忚鍣ㄥす鍏烽獙璇佷袱娆¤繘鍏ュ潎鍙寕杞戒竴娆＄湡瀹炲叧绯诲浘锛屼腑闂村浘璋辨暟閲忎负 0銆?
## 杩介棶妗嗕笌涓灑杈撳叆妗嗕笂涓嬪榻?
- 椤堕儴涓灑涓庡簳閮ㄨ拷闂叡鐢ㄥ悓涓€瀹藉害瑙勫垯鍜?50% 姘村钩涓酱锛屾墦寮€ / 鍏抽棴鍥炲璇︽儏鍜屼細璇濊鎯呬笉鍐嶅皢杩介棶妗嗘尋鍋忋€?- 绉婚櫎鏃х殑鍙充晶 340px 鍗犱綅銆佸乏渚у伐鍏锋爮閬胯鍙?560px 瀹藉害涓婇檺锛涘绐勫睆閮戒笌椤堕儴杈撳叆鍖哄乏鍙宠竟鐣屼竴鑷淬€?- 绐勪簬 1640px 鏃跺皢搴曢儴杩介棶鏀惧湪宸ュ叿鏍忎笂鏂圭暀鍑洪棿闅旓紝閬垮厤杈撳叆鍖轰笌缂╂斁 / 鏃嬭浆宸ュ叿閲嶅彔銆?
## 四处详情与输入面板统一玻璃材质

- 鍥炲璇︽儏銆佷細璇濊鎯呫€侀《閮ㄤ腑鏋㈣緭鍏ュ尯涓庡簳閮ㄨ拷闂鍏辩敤涓€濂楀崐閫忔槑娓愬彉搴曘€?8px 妯＄硦銆?25% 楗卞拰銆佺粏鎻忚竟銆?4px 鍦嗚鍙婂唴澶栭槾褰便€?- 鍏ㄩ€忔槑鑳屾櫙妯″紡缁х画娓呯┖鐢诲竷锛屽洓澶勪氦浜掗潰鏉夸繚鐣欑粺涓€鐜荤拑鏉愯川锛涜緭鍏ユ鍐呭簳涓庣劍鐐广€佹彁浜ゆ寜閽篃淇濇寔涓€鑷淬€?- 淇濈暀璇︽儏绐楃缉鏀俱€佹嫋鍔ㄣ€佸瓧鍙枫€佹枃浠剁偣鍑诲強杈撳叆琛屼负锛涗笉璋冩暣澹佺焊鎻掍欢鍙傛暟銆?
## 加强工作区与对话框自身辨识度

- 鍏ㄩ€忔槑缁х画琛ㄧず鐢诲竷閫忔槑锛涗负宸ヤ綔鍖轰笌瀵硅瘽妗嗘仮澶嶅眬閮ㄥ崐閫忔槑涓婚鑹插簳锛岃繍琛?/ 閫変腑鑺傜偣搴曡壊鏇村己锛屼腑鏋㈤€忔槑琛屼负淇濇寔鍘熸牱銆?- 鏅€氳竟妗嗕粠缁嗙嚎鎻愰珮鍒?1.25px锛屽伐浣滃尯澶栨 1.5px锛涜繍琛屽懠鍚歌竟妗嗕繚鎸?1.6鈥?.7px锛屾偓鍋?/ 閫変腑澧炲己杞粨涓庢煍鍏夈€?- 鏍囬缁熶竴浜櫧銆佸姞閲嶏紝骞舵坊鍔犲眬閮ㄦ繁鑹叉弿杈癸紝鎻愰珮澶嶆潅澹佺焊涓婄殑鍙鎬с€?- 涓嶆敼澹佺焊鏆楀寲銆佷寒搴︺€佸姣斿害銆侀ケ鍜屽害銆侀€忔槑搴︽垨婊ら暅鍙傛暟銆?
## 撤销壁纸参数绕过（当前行为）

- 鎸夌敤鎴疯姹傛挙鎺?Wallpaper Engine 鐨勬殫鍖栥€佹护闀溿€佸獟浣撻€忔槑搴︽樉绀鸿鐩栵紝鍚屾椂鎾ゆ帀 dsh-boot-suite 绾卞箷鐨勪复鏃堕殣钘忋€備笅鏂逛袱鑺傛弿杩扮殑缁曡繃琛屼负宸插彇娑堛€?- 鑴戝浘銆屽叏閫忔槑銆嶅彧娓呯悊鑷韩涓庡涓诲鍣ㄥ簳鑹诧紱澹佺焊浜害銆佹殫鍖栥€佸姣斿害銆侀ケ鍜屽害銆侀€忔槑搴﹀強妯＄硦鍏ㄩ儴璺熼殢澹佺焊鎻掍欢璁剧疆锛岀敱鐢ㄦ埛鑷璋冩暣銆?- 娓呯悊鏃х儹鍔犺浇鐗堟湰娈嬬暀鐨?html 缁曡繃鏍囪锛屼笉淇敼澹佺焊閰嶇疆銆?
## 接入实际 Wallpaper Engine 显示链路

- 纭鍚屾椂瀹夎浜?dsh-boot-suite 涓?dsh-plugin-wallpaper-engine锛屽墠涓€娆′粎閫傞厤鍓嶈€呫€俉allpaper Engine 浣跨敤鐙珛鐨?`#dsh-wallpaper-engine-scrim` 鍙?body 鍙橀噺锛屽師鍏堢殑 `.dsh-cw-veil` 瑙勫垯鏃犳硶褰卞搷瀹冦€?- 褰撳墠 Wallpaper Engine 淇濆瓨鍊间负 scrim=0.5銆乥rightness=85銆乧ontrast=110銆乻aturate=150銆亀allpaperOpacity=0锛涘師鍥句細缁忔护闀滀笌鍗婇€忔槑榛戝箷澶勭悊銆?- 浠呭湪鑴戝浘鍏ㄩ€忔槑婵€娲绘湡闂磋鐩?WE 鐨?scrim/media-filter/leaf-opacity 鏄剧ず鍙橀噺锛岃鍘熷浘鍘熻壊鏄剧ず锛涗繚鐣?live-iframe 鐨勯甯ф贰鍏ワ紝涓嶅己鍒舵樉闇叉湭灏辩华鐨勬覆鏌撻〉銆?- 涓嶅啓 Wallpaper Engine 閰嶇疆锛岀寮€鑴戝浘鎴栧叧闂叏閫忔槑鍗虫仮澶嶇敤鎴蜂繚瀛樺€笺€?
## 鍏ㄩ€忔槑妯″紡鏄剧ず鏈帇鏆楃殑鍘熷绾?
- 纭搴曞浘鍙樻殫鏉ヨ嚜宸插畨瑁?dsh-boot-suite 鐨勮亰澶╁绾稿眰锛歚#dsh-cw-bg > .dsh-cw-veil` 鐙珛浜庤剳鍥撅紝娣辫壊澶栬榛樿鍙犲姞娣辫壊娓愬彉锛屽苟鍙兘闄勫甫妯＄硦銆?- 鑴戝浘鍏ㄩ€忔槑妯″紡婵€娲绘椂涓存椂鍏抽棴璇ョ罕骞曠殑鑳屾櫙銆侀€忔槑搴﹀強妯＄硦锛岀洿鎺ユ樉绀哄師鏉ョ殑鍥剧墖 / 瑙嗛锛涘垏鎹㈣儗鏅€佺寮€鑴戝浘銆侀殣钘忔垨鍗歌浇鏃舵仮澶嶅绾告彃浠跺師鏈夎缃€?- 涓嶄慨鏀瑰绾告彃浠朵唬鐮併€侀厤缃枃浠躲€侀€夊浘鎴栧叏灞€绾卞箷鍙傛暟锛屼粎浣跨敤鑴戝浘宸叉湁鐨勫彲鎭㈠鏄剧ず鐢熷懡鍛ㄦ湡銆?
## 补齐 Windows 宿主外层透明

- 涓婃鍙竻闄や簡涓婚潰鏉匡紱褰撳墠瀹夎鐗?ui-layout 杩樺湪 Windows centerCol 涓?frame 涓婄粯鍒跺簳鑹诧紝鏍瑰鍣ㄤ篃鍙兘鏈夊疄搴曪紝鍐呭眰閫忔槑浠嶄細閫忓埌杩欎簺搴曡壊銆?- 鏂板鍙仮澶嶇殑绁栧厛閾鹃€忔槑鏍囪锛屼粠甯搁┗鑴戝浘瀹瑰櫒鍒板簲鐢ㄦ牴瀹瑰櫒娓呴櫎 background-color 涓?backdrop-filter锛屼笉鏀?body / html锛屼篃涓嶆竻闄ゅ绾?background-image銆?- 鑳屾櫙鍒囨崲銆佷富瀹瑰櫒閲嶆寕銆佸垏绂婚〉闈€€佸闄愰殣钘忓強鎻掍欢鍗歌浇鍧囧悓姝ユ竻鐞嗘垨鎭㈠鏍囪锛涙姌鍙犲崱娈嬬暀濉厖涓€骞舵竻闄ゃ€?- 鐙珛娴忚鍣ㄥ姞杞藉綋鍓嶅畨瑁呯増 DSH 鐨勫師鐢?Windows 甯冨眬 CSS锛岄噸鐜版牴瀹瑰櫒 / frame / centerCol 涓夊眰涓嶉€忔槑锛涢獙璇佷笁灞?alpha 鍏ㄩ儴涓?0銆佸绾稿浘鐗囦繚鐣欍€侀€€鍑哄悗鍘熻壊鎭㈠銆傞瑙堜笉鎿嶄綔鐪熷疄搴旂敤鐘舵€併€?
## 鐪熼€忔槑銆佺ǔ瀹氬竷灞€涓庢棆杞?
- 鍏ㄩ€忔槑妯″紡娓呮帀鐢诲竷銆佷腑鏋€€佽妭鐐广€佽緭鍏ュ尯鍜屼富瑕佽鎯呴潰鏉跨殑搴曡壊涓庤儗鏅ā绯婏紱涓婚潰鏉垮涓诲簳鑹蹭粎鍦ㄨ妯″紡婵€娲绘椂娓呴櫎锛岄€€鍑烘垨鍗歌浇鎭㈠锛屼繚鐣欒彍鍗曞拰缂栬緫寮圭獥鐨勫彲璇诲簳鑹层€?- 铻嶅悎甯冨眬鏀逛负鎸夊浐瀹氳韩浠芥帓搴忥紱鍑犱綍缂撳瓨鍙湪宸ヤ綔鍖?/ 浼氳瘽鎷撴墤銆佷粠灞炲叧绯绘垨鏃嬭浆瑙掑彉鍖栨椂閲嶅缓銆傝繍琛岀姸鎬併€佹洿鏂版椂闂淬€佹爣棰樺拰鐩綍蹇収椤哄簭鍙樺寲涓嶈Е鍙戣妭鐐规崲浣嶏紝瀹炴椂鏍囬鍜岀姸鎬佷粛鏇存柊銆?- 宸ュ叿鏍忔柊澧炲乏鍙虫棆杞寜閽紝姣忔 15掳锛岀偣鍑昏搴︽仮澶嶉粯璁ゃ€傚彧鏀瑰彉甯冨眬鍧愭爣锛屾枃瀛椾繚鎸佹鍚戯紝瑙掑害瀛樹簬鏈満銆?- brain-layout-stability.mjs 楠岃瘉 100 娆＄姸鎬佹洿鏂板潗鏍囦笉鍙樸€佹嫇鎵戝彉鍖栭噸绠椼€佹棆杞浣嶄笌淇濆瓨锛涚嫭绔嬫祻瑙堝櫒鏍稿鑳屾櫙 alpha=0銆佹棤鑳屾櫙鍥?/ 妯＄硦銆佽妭鐐归€忔槑鍙婂涓诲簳鑹叉仮澶嶃€?
## 鎭㈠宸ヤ綔鍖烘嫋鍔ㄨ皟鏁翠粠灞?
- 宸ヤ綔鍖烘嫋鍔ㄦ敼鐢ㄧ獥鍙ｇ骇鎸囬拡鐩戝惉锛屽吋瀹?SVG 鎸囬拡鎹曡幏澶辫触锛涙澗寮€鏃堕噸鏂板懡涓洰鏍囷紝鍙栨秷銆佸け鐒﹀強鍗歌浇鍧囨竻鐞嗙洃鍚€?- 铻嶅悎鐨偆澧炲姞鐩爣鎶曟斁杞粨鍜岄殢鎸囬拡鎻愮ず銆傛嫋鍒板伐浣滃尯璁句负鍏跺瓙绾э紝鎷栧埌涓灑鎭㈠椤跺眰锛涚姝㈣嚜韬笌瀛愮骇褰㈡垚寰幆銆?- 鏈畬鎴愪腑鏋㈢櫥璁板強淇濆瓨澶辫触鏄庣‘鎻愮ず锛屼笉鍐嶆棤鍙嶉锛涗粎淇敼璁板繂鐖剁骇锛屼笉绉诲姩鐩綍銆?- brain-workspace-drag.mjs 瑕嗙洊瀹為檯澶勭悊鍑芥暟锛涚嫭绔?React SVG 娴忚鍣ㄥす鍏烽獙璇佺湡瀹為紶鏍囨嫋鏀惧埌宸ヤ綔鍖?/ 涓灑銆佸惊鐜繚鎶ゅ強娓呯悊锛屼笉淇敼鐪熷疄宸ヤ綔鍖恒€?
## 涓夌鍏夋晥鎸夊浘褰㈢粨鏋勯噸鍋?
- 鍏夋潫锛氳繛缁暱灏句寒绾匡紱鐢垫祦锛氭部鍘熺嚎璺噰鏍风敓鎴愬弻灞傞敮榻跨數寮э紱鑴夊啿锛氭部鐪熷疄璺緞绉诲姩鐨勭櫧鑹插厜鍥€€佹煍鍏夊強鎵╂暎鍦嗙幆銆備笁鑰呬娇鐢ㄧ嫭绔?SVG 鍏冪礌锛屼笉鍐嶄粎鏇存敼铏氱嚎閫熷害銆?- 鐢靛姬棣栧熬涓庡師绾胯矾涓ユ牸鐩告帴锛涜剦鍐查€氳繃 CSS motion path 璺熼殢鍘熻矾寰勶紝淇濈暀鎷栨嫿銆佺缉鏀惧強闈欐€佹殏鍋溿€?- 鐙珛娴忚鍣ㄩ獙璇佷笁绉嶅浘褰簰鏂ャ€佽剦鍐插疄闄呬綅绉讳笌绾胯矾鍧愭爣涓€鑷淬€佹殏鍋滅敓鏁堬紱鏈繍琛屼細璇濇病鏈夊姩鎬佷俊鍙峰眰銆?
## 运行线路光效选择

- 銆岃儗鏅€嶆寜閽梺鏂板銆屽厜鏁堛€嶉€夋嫨锛氬厜鏉熴€佺數娴併€佽剦鍐诧紱榛樿淇濈暀鍏夋潫锛屽苟鍦ㄦ湰鏈轰繚瀛橀€夋嫨銆?- 鍏夋潫寤剁画娴佸厜锛涚數娴佷娇鐢ㄧ粏瀵嗐€佸揩閫熺殑浜偣浼犲锛涜剦鍐蹭娇鐢ㄦ湁闂撮殧鐨勮兘閲忔尝鍖呮部绾胯矾浼犻€掋€?- 浠呭杩愯绾胯矾宸叉湁鐨勪俊鍙峰眰鐢熸晥锛屼笉缁欓潤姝㈢嚎璺坊鍔犲姩鐢汇€傞潤鎬佹ā寮忋€侀〉闈㈡殏鍋溿€佸瘑闆嗗浘闄嶇骇鍙婂噺灏戝姩鎬佹晥鏋滆缃户缁敓鏁堛€?
## 杩愯绾胯矾涓庡璇濈姸鎬佸寮?
- 杩愯绾胯矾鍔犵矖甯镐寒鍩虹嚎銆佸寮烘煍鍏夊強娴佸姩淇″彿锛屾部瀹為檯杩愯浼氳瘽鐨勭鍏堥摼鐐逛寒锛涙湭杩愯鑺傜偣鍜岃儗鏅淮鎸佸師鏍枫€?- 宸ヤ綔鍖轰笌瀵硅瘽浣跨敤鐩稿悓鐨?1.8 绉掑懠鍚歌竟妗嗭紝浜害浣庣偣鎻愰珮锛岄伩鍏嶅懠鍚告椂璇湅鎴愬仠姝紱杩愯瀵硅瘽澧炲姞鍗婇€忔槑搴曞拰鐧借壊绮楁爣棰樸€?- 杩愯瀵硅瘽涓婃柟澧炲姞鐙珛銆岃繍琛屼腑銆嶅皬鏍囪锛屼笉鍗犵敤鏍囬瀹藉害锛涜繍琛岀獊瑙︾偣閲囩敤娓╁拰鑴夊啿銆?- 淇濈暀闈欐€佹ā寮忋€侀〉闈㈡殏鍋滃拰鍑忓皯鍔ㄦ€佹晥鏋滆缃紱鍑忓皯鍔ㄦ€佹晥鏋滄椂浠ュ父浜嚎璺拰杈规琛ㄧず杩愯銆?
## 0.37.26 左下常驻「已执行任务」，可点开回复详情、可删除

- 宸︿笅宸ュ叿鏉°€屽緟鎵ц浠诲姟銆嶅彸杈瑰啀鍔犱竴涓父椹绘寜閽€屽凡鎵ц浠诲姟 路 N銆嶏紙涓?0 鏃跺彉鏆楋級锛屽拰銆屽緟纭璁板繂銆嶃€屽緟鎵ц浠诲姟銆嶅悓涓€濂楀瑙傦紝涓嶅崰鐢诲竷绌洪棿銆?- 鍙垪浠婂ぉ鐨勶細浠ユ湰鏈洪浂鐐瑰垏鍒嗭紙Asia/Shanghai 鐨勫綋鍦版棩鍘嗘棩锛夛紝涓嶆槸婊氬姩 24 灏忔椂绐楀彛銆傚垽瀹氫緷鎹槸鍗＄墖涓婄湡姝ｈ窇杩囩殑 `launchedAt`锛堢己鐪侀€€鍥?`createdAt`锛夛紝娌℃湁浼氳瘽鐨勫崱鐗囦笉绠楁墽琛岃繃銆?- 鍚屼竴浼氳瘽鍙樉绀轰竴鏉★細鎸?`sessionId` 鍘婚噸锛屼繚鐣欐渶鏂伴偅寮犲崱锛涙墍浠ヤ竴涓璇濆弽澶嶈拷闂篃涓嶄細鍦ㄥ垪琛ㄩ噷鍫嗗琛屻€?- 鐐逛竴琛屽嵆鎶婂乏渚с€屽洖澶嶈鎯呫€嶅垏鍒伴偅涓細璇濓細澶嶇敤 `setBrainPick` / `setBrainPickSession` / `setBrainReplyOpen(true)`锛屽彸渚с€屼細璇濊鎯呫€嶅拰淇敼鑺傜偣閾捐窡鐫€鍚屾锛屼笉鏂伴€犵姸鎬併€?- 姣忚鍙充晶銆屽垹闄ゃ€嶅彧鎶婅浼氳瘽璁拌繘闅愯棌琛紙`dsh.my-taskboard.brain.doneHidden.v1`锛夛紝鍒楄〃閲岀珛鍒绘秷澶卞苟鎸佷箙鍖栵紱涓嶅垹浼氳瘽銆佷笉鍔ㄤ换鍔″崱锛屼篃涓嶅奖鍝嶈剳鍥惧崼鏄熴€?- 銆屽緟鎵ц浠诲姟銆嶅拰銆屽凡鎵ц浠诲姟銆嶄袱涓潰鏉夸簰鏂ワ細鐐瑰紑涓€涓細鏀惰捣鍙︿竴涓紝閬垮厤鍚屼竴浣嶇疆鍙犱袱涓诞灞傘€?- 宸ュ叿鏉″浜嗙涓変釜瀹芥寜閽紝`--dtb-tools-clearance` 浠?392px 鎻愬埌 560px锛屽簳閮ㄨ拷闂浠嶅湪鍚屼竴鏉″簳绾夸笂灞呬腑锛屽彧鍦ㄦ按骞虫柟鍚戝璁╀竴鐐癸紝涓嶄笂绉汇€?- 鏂板 brain-executed-tasks.mjs锛氬伐鍏锋潯浣嶇疆涓庡父椹汇€佹湰鏈洪浂鐐瑰垏鍒嗐€佷細璇濆幓閲嶃€侀殣钘忚〃鎸佷箙鍖栦笖涓嶅垹浼氳瘽銆佽鐐瑰嚮鍒囦細璇濄€侀潰鏉挎寕杞姐€?
## 0.37.25 鏂板缓浠诲姟缃《銆佸彲瀹氭椂銆佸乏涓嬪父椹汇€屽緟鎵ц浠诲姟銆?
- 鍙抽敭宸ヤ綔鍖鸿彍鍗曟妸銆屾柊寤轰换鍔°€嶆彁鍒扮涓€涓彍鍗曢」锛堝伐浣滃尯鍚嶅瓧涓嬮潰绗竴琛岋級锛屽叾浣欓」椤哄簭涓嶅彉銆?- 鏂板缓浠诲姟瀵硅瘽妗嗗涓€琛屻€屾墽琛屾椂闂淬€嶏細銆岀珛鍒绘墽琛屻€嶏紙榛樿锛岃涓哄拰浠ュ墠瀹屽叏涓€鏍凤紝鍥炶溅鍗冲垱寤哄苟杩愯锛?銆屽畾鏃躲€嶃€傜偣銆屽畾鏃躲€嶅厛缁欎竴灏忔椂鍚庢暣鍒嗙殑榛樿鍊硷紝鍐嶇敤 datetime-local 閫夊叿浣撴椂闂达紱鎻愪氦鎸夐挳璺熺潃鍙樻垚銆屽垱寤哄苟鎺掑畾銆嶃€?- 瀹氭椂鎻愪氦鍙妸 `scheduleAt` 鍐欏埌鍗＄墖涓婏紝涓嶈皟鐢?`launchCard`锛屾彁绀恒€屽凡鎺掑畾浠诲姟鈥︼紙鍒扮偣鍦ㄥ乏涓嬨€屽緟鎵ц浠诲姟銆嶉噷杩愯锛夈€嶃€傞€変簡宸茬粡杩囧幓鐨勬椂闂翠細琚嫤浣忓苟鎻愮ず閲嶉€夈€?- `scheduleAt` 涔嬪墠鍙槸琚锛堝緟鍚姩闈㈡澘锛夛紝杩欐鏄涓€娆″啓锛氳ˉ杩?`HUB_META_FIELDS` 璁╁畠闅忓崱鐗囧悓姝ュ埌涓灑锛宍hubCard` 鏄犲皠涔熷甫鍥?`scheduleAt`锛堝惁鍒欎腑鏋㈡姇褰变細鎶婅鍒掓椂闂村悆鎺夛級锛屽缓鍗℃椂涓€骞朵笅鍙戙€?- 宸︿笅宸ュ叿鏉°€屽緟纭璁板繂銆嶅彸杈瑰父椹汇€屽緟鎵ц浠诲姟 路 N銆嶏細浠ュ墠鍙湪鏈夊畾鏃跺崱鏃舵墠鍑虹幇鐨勩€屽緟鍚姩 路 N銆嶏紝鐜板湪姘歌繙鏄剧ず锛堜负 0 鏃舵寜閽彉鏆楋級锛岀偣寮€闈㈡澘銆?- 闈㈡澘鏍囬鏀规垚銆屽緟鎵ц浠诲姟 路 N銆嶏紝绌哄垪琛ㄦ椂缁欏嚭璇存槑鑰屼笉鏄粈涔堥兘涓嶆樉绀猴紱姣忚淇濈暀銆岃繍琛屻€嶃€屽垹闄ゃ€嶏紝鏂板銆屾敼鏃堕棿銆嶁€斺€斿睍寮€ datetime-local 閫夊畬鍗冲啓鍏ュ崱鐗?`scheduleAt`锛屽悓鏍锋嫤杩囧幓鏃堕棿锛岀粷涓嶉『鎵嬪惎鍔ㄤ换鍔°€?- 鏂板 brain-scheduled-tasks.mjs锛氳彍鍗曢『搴忋€佸璇濇榛樿绔嬪埢鎵ц涓庡畾鏃跺垎鏀€佹彁浜ゆ枃妗堛€佸伐鍏锋潯浣嶇疆涓庡父椹汇€侀潰鏉跨┖鎬?鍒犻櫎/鏀规椂闂淬€乣scheduleAt` 鐨勪腑鏋㈠悓姝ラ摼璺€?
## 0.37.24 鐢诲竷宸ュ叿鏉￠拤鍥炲乏涓嬭銆佸幓鎺夊姩鎬?闈欐€佸紑鍏?
- 宸ュ叿鏉★紙鏃嬭浆銆佸緟纭璁板繂銆佺缉鏀俱€侀噸缃閲庯級涔嬪墠浼氶殢杩介棶妗嗘垨闄勪欢鍑虹幇琚竴璺姮楂橈紝鏈€澶氶《鍒扮敾甯冧腑閮ㄣ€傜幇鍦ㄥ畠鍥哄畾璐村湪鐢诲竷宸︿笅瑙掞紝浠讳綍鏃跺€欓兘涓嶅姩銆?- 浣嶇疆缁熶竴鏀跺埌 `--dtb-tools-bottom` 涓€鏉″彉閲忎笂锛岀毊鑲よ鍒欏拰绐勫睆瑙勫垯閮藉紩鐢ㄥ畠锛屼笉鍐嶅悇鍐欎竴涓暟瀛楋紱绐勫睆鍙妸宸﹁竟璺濇敹绱у埌 16px銆?- 杩介棶妗嗕繚鎸佸簳閮ㄥ眳涓紝涓嶅啀涓婄Щ锛氬彧鍦ㄦ按骞虫柟鍚戣寮€宸ュ叿鏉★紝鐢?`--dtb-tools-clearance` 鎵樺簳锛岀獥鍙ｅ啀绐勪篃涓嶄細鍜屽伐鍏锋潯鍙犲湪涓€璧枫€?- 鎮仠鎻愮ず銆佸乏鏍忓洖澶嶇獥鎵撳紑鏃剁殑杩介棶妗嗕綅缃竴璧疯窡鐫€瀵归綈鍒板悓涓€鏉″簳杈广€?- 鍒犳帀銆屽姩鎬?/ 闈欐€併€嶆寜閽細鐨偆宸插浐瀹氫负 fusion锛岀敾甯冨姩鏁堢敱鐨偆鍜屽噺灏戝姩鎬佹晥鏋滆缃喅瀹氾紝杩欎釜寮€鍏虫病鏈夊疄闄呬綔鐢紱`brainStill` 鐘舵€佷繚鐣欙紝鍥犱负鏍硅妭鐐圭殑 paused 绫诲拰鍔ㄦ晥渚濊禆杩樺湪鐢ㄥ畠銆?- 鏂板 brain-tools-corner.mjs锛氬伐鍏锋潯鍙墿鏃嬭浆/璁板繂/缂╂斁/閲嶇疆銆佷綅缃浐瀹氬乏涓嬭銆佹病鏈夋寜杩介棶/闄勪欢鎶珮瀹冪殑瑙勫垯銆佺毊鑲や笌绐勫睆鍏辩敤鍚屼竴鏉″簳杈广€佽拷闂浠嶅湪搴曢儴灞呬腑涓旀按骞宠浣嶃€?
## 0.37.23 鍒囦慨鏀硅妭鐐规椂宸︿晶鍥炲璇︽儏璺熺潃璧?
- 鐜拌薄锛氬湪鍙充晶銆屼細璇濊鎯呫€嶇偣鍙︿竴杞殑淇敼鑺傜偣锛屽乏渚с€屽洖澶嶈鎯呫€嶇殑绐楀彛鏍囬杩樻槸銆屽洖澶嶈鎯呫€嶏紝闀垮洖澶嶅張鍋滃湪涓婁竴娆＄殑婊氬姩浣嶇疆锛岀湅鐫€鍍忓唴瀹规病鎹€€傚唴瀹瑰叾瀹炲凡缁忔崲鎴愪簡璇ヨ疆鐨勮姹備笌鍥炲锛屽彧鏄敾闈㈡病鏈夊彲杈ㄨ鐨勫垏鎹㈢棔杩广€?- 鏍囬鐜板湪鏍囧嚭褰撳墠杞锛氭渶鏂颁竴杞啓銆屽洖澶嶈鎯?路 鏈€鏂般€嶏紝鏇存棭鐨勫啓銆屄?鍒濆銆嶆垨銆屄?鏀?N銆嶏紝鍜屽彸渚ц妭鐐归摼鐨勭紪鍙峰寰椾笂锛屾壂涓€鐪煎氨鐭ラ亾鍦ㄧ湅鍝竴杞€?- 鎹㈣妭鐐规垨鎹細璇濇椂锛屽洖澶嶅尯鑷姩婊氬洖椤堕儴锛屼笉浼氬仠鍦ㄤ笂涓€杞鍒扮殑閭ｄ竴娈点€?- brain-reply-selection.mjs 澧炶ˉ锛氭爣棰橀殢鑺傜偣鍙樺寲銆佸垏鎹㈣妭鐐瑰悗鍥炲鍖烘粴鍥為《閮ㄣ€佸洖鍒版渶鏂颁竴杞爣棰樺浣嶃€?
## 0.37.22 澶ц剳椤典笉鍐嶉棯鍥炰細璇濈晫闈?
- 闂殑鍘熷洜锛氬涓绘瘡娆℃敹鍒颁富闈㈡澘鎻掓Ы浜嬩欢閮戒細閲嶆柊鏀堕泦涓€閬嶄繚娲荤殑闈㈡澘 key锛屾敹闆嗚繃绋嬩腑閫変腑鎬佷細鐭殏鍙樻垚绌猴紝瀹夸富浜庢槸鍏堣惤鍥炰細璇濈晫闈€€侀殢鍚庡啀鎭㈠锛涚湅鏉挎湰韬病鍑洪敊锛屾槸琚繖涓€甯х殑銆岀┖閫変腑銆嶈鍒ゆ垚绂诲紑浜嗐€?- 閫変腑鎬佹媶鎴愪袱灞傦細瀹夸富缁欑殑鍘熷鍒ゆ柇鍙綔涓轰緷鎹紝鐪熸鍐冲畾鏄句笉鏄剧ず鐨勬槸鎻掍欢鑷繁鐨勯棭鈥斺€旂湡閫変腑绔嬪埢涓婇棭锛岀┖閫変腑涓嶉┈涓婂嵏锛岀瓑 160 姣杩樼┖鐫€鎵嶈浣嶃€?- 鐢ㄦ埛鏄庣‘鍒囧埌鍒殑涓婚潰鏉匡紙閫変腑鎬佹槸鍙︿竴涓潰鏉?id锛夋椂绔嬪埢璁╀綅锛屼笉鎷挎棫鐢婚潰鐩栦綇鍒汉鐨勭晫闈紱鍏虫帀鐪嬫澘涔熶笉浼氱暀涓嬫畫褰便€?- 瀹夸富閲嶅缓涓婚潰鏉胯妭鐐规椂锛屽父椹诲眰鑷姩鎸傚洖鏂扮殑涓婚潰鏉匡紝骞舵妸鏃ц妭鐐逛笂鐨勯伄缃╃被鎽樻帀锛岄伩鍏嶆棫浼氳瘽鍐呭涓€鐩撮殣韬€?- 鎻掓Ы閲嶆柊娉ㄥ唽鎹㈡帀搴т綅鑺傜偣鏃讹紝甯搁┗灞傝窡鐫€鎸埌鏂扮殑涓婚潰鏉匡紝涓嶅啀鐣欏湪鏃ф爲涓娿€?- 鍗歌浇涔熻蛋鍚屼竴閬撳闄愶細鎻掓Ы閲嶆柊娉ㄥ唽浼氳鏁翠釜娴眰鍏堝嵏鍐嶆寕锛岀幇鍦ㄥ闄愬唴閲嶆柊鎸備笂灏辩洿鎺ユ帴鐫€鏄剧ず锛屼笉鍏堥粦涓€甯э紱瀹介檺鍒板ご鎵嶇湡鐨勬敹璧锋潵锛屾敹璧锋椂鎶婁富闈㈡澘涓婄殑閬僵绫诲拰 inert 涓€璧锋挙鎺夛紝涓嶄細璁╁簳涓嬬殑浼氳瘽鍐呭涓€鐩撮殣韬偣涓嶅姩锛涙彃浠跺嵏杞芥椂鎶婅鏃跺櫒鍜岄棭涓€璧锋竻鎺夈€?- 閲嶆柊鎸傝浇浼氭妸瀹介檺浠庡ご绠楋紝涓嶄細鎶婁笂涓€娆″嵏杞芥椂鐐规帀鐨勯偅鍗婃埅璁℃椂绠楀埌杩欎竴娆″ご涓娿€?- brain-surface-persist.mjs 瑕嗙洊锛氬闄愬父鏁般€佸師濮嬪垽鏂笌闂╃殑缁勫悎銆佺灛鏃剁┖閫変腑涓嶅嵏銆佹槑纭垏璧扮珛鍗宠浣嶃€佷富闈㈡澘鑺傜偣閲嶅缓鍚庢寕鍥炪€佸嵏杞借蛋瀹介檺銆侀噸鏂版寕杞芥帴鐫€鏄剧ず銆佹彃浠跺嵏杞芥竻闂┿€?
## 0.37.21 全透明背景真的透出壁纸

- 涔嬪墠銆屽叏閫忔槑銆嶅彧鎶婄敾甯冭嚜宸遍偅灞傚簳鑹叉竻鎺夛紝鍩虹鐢诲竷鍜岀毊鑲ゅ悇鑷殑娓愬彉浠嶆寜婧愮爜椤哄簭鍘嬪湪涓婇潰锛岀湅璧锋潵灏辨槸涓€灞傞浘锛涚幇鍦ㄨ繖涓ゅ眰涓€寰嬬敤 !important 娓呯┖锛屾崲鐨偆鎴栨彃浠剁儹鏇存柊閮戒笉浼氬啀绯婂洖鍘汇€?- 娴獥锛堝彸渚т細璇濊鎯呫€佸乏渚у洖澶嶈鎯呫€佸伐鍏锋潯銆佸叧娉ㄦ銆佹寚鏍囥€佹偓鍋滄彁绀猴級鍘熸潵鐢?94% 瀹炲簳锛岀幇鍦ㄩ檷鍒?34% 鐨勮杽鐜荤拑锛屾ā绯婁粠 22px 鏀跺埌 6px锛屽绾哥殑绾圭悊鍜岄鑹茶兘閫忎笂鏉ワ紱姝ｆ枃闈犺竟妗嗗拰鏂囧瓧闃村奖淇濇寔鍙銆?- 鏄熺悆鍜岃妭鐐瑰崱鐗囨槸鐢诲竷涓婃渶澶х殑涓€鍧楁殫鑹诧紝涔嬪墠涓嶇閫変粈涔堣儗鏅兘鏄疄蹇冩繁鑹茬洏锛屽绾稿彧鍦ㄧ紳闅欓噷闇插嚭鏉ワ紱鐜板湪涓€璧烽€忥細鏄熺悆 56%銆佽妭鐐瑰崱鐗?58%銆佹姌鍙犺妭鐐?36%銆佷腑蹇冪洏 50%锛岃繍琛?閫変腑/閫旂粡鐨勮妭鐐逛粛甯︿富棰樿壊锛?6%锛夛紝灞傛杩樺湪銆?- 鑺傜偣鏂囧瓧鍔犱簡鎻忚竟鍘嬪湪瀛楀舰涓嬮潰锛坧aint-order:stroke fill锛屾弿杈圭敤 --brain-bg锛夛紝浜绾镐笂涔熻寰楀嚭瀛椼€?- 閲嶅懡鍚嶅脊绐楄鎵撳瓧銆佽妭鐐归摼椤堕儴閭ｈ鏍囬瑕佺洊浣忔粴鍔ㄧ殑鑺傜偣锛岃繖涓ゅ淇濈暀 62% 鐨勫簳锛屼笉鑷充簬杈规墦瀛楄竟琚绾稿共鎵般€?- 搴曢儴杈撳叆妗嗗師鏉ョ殑娣辫壊娓愬彉鎹㈡垚 38% 鐨勮杽搴曪紝妯＄硦 8px銆?- 鏍囬銆佹寚鏍囥€佹彁绀鸿銆佸乏鍙虫诞绐楄ˉ浜嗘枃瀛楅槾褰憋紝浜绾镐笂涔熻寰楁竻锛涜彍鍗曞拰杈撳叆妗嗕粛淇濇寔瀹炲簳锛岄伩鍏嶉€夐」绯婃垚涓€鐗囥€?- brain-bg-transparent.mjs 澧炲姞鏂█锛氭竻搴曞繀椤诲甫 !important銆佹诞绐楀繀椤昏蛋钖勭幓鐠冦€佽緭鍏ョ被鍗＄墖蹇呴』鐣欐洿瀹炵殑搴曘€佹槦鐞冧笌鑺傜偣鍗＄墖蹇呴』涓€璧烽€忋€佽妭鐐规枃瀛楀繀椤绘弿杈瑰帇瀛楀舰銆?
## 0.37.20 点击会话不再被误判成拖动

- 鍘熸潵鍦ㄦ寚閽堟寜涓嬬殑閭ｄ竴鍒诲氨鍒ゆ柇浼氳瘽鏄惁鍦ㄨ繍琛岋紝杩愯涓殑浼氳瘽涓€鎸夊氨寮广€屼細璇濇鍦ㄨ繍琛岋紝缁撴潫鍚庡啀杩佺Щ銆嶏紝鎯崇偣寮€鐪嬭鎯呴兘鐐逛笉浜嗐€傜幇鍦ㄦ寜涓嬪彧鏄涓捣鐐癸紝涓嶅垽鏂篃涓嶆彁绀恒€?- 鍙湁鎸囬拡鐪熺殑璧板嚭 10px 鎵嶇畻鎷栧姩锛堝師鏉?7px锛屾墜鎶栧氨瑙﹀彂锛夛紱娌¤蛋鍑哄幓灏辨槸涓€娆＄偣鍑伙紝鐓у父鎵撳紑鍙充晶浼氳瘽璇︽儏銆?- 杩愯涓殑浼氳瘽浠嶇劧鍙互鎸変綇銆佸彲浠ユ檭鍔紝浣嗕笉浼氬彉鎴愭嫋鎷藉舰鎬併€佷笉鏄剧ず鎷栨嫿璺熼殢鏍囩锛涘彧鏈夌‘瀹炴嫋鍔ㄤ箣鍚庢墠鎻愮ず銆屼細璇濇鍦ㄨ繍琛岋紝缁撴潫鍚庡啀杩佺Щ銆嶃€?- 宸茬粨鏉熺殑浼氳瘽鍚屾牱鍙楃泭锛氭墜鎶栦笉鍐嶈Е鍙戙€屾湭鍛戒腑宸ヤ綔鍖猴紝璇锋嫋鍒版槦鐞冮珮浜悗鏉惧紑銆嶈繖绉嶈鎶ャ€?- 鏂板 brain-session-drag.mjs 瑕嗙洊鍘熷湴鐐瑰嚮銆?鈥?px 鎶栧姩銆佹枩鍚戞姈鍔ㄣ€佺湡鎷栧姩涓庤繍琛屼腑鎷掔粷杩佺Щ銆?
## 0.37.19 会话详情弹窗固定大小

- 鍙充晶銆屼細璇濊鎯呫€嶄笉鍐嶈淇敼鑺傜偣閾炬拺闀匡細楂樺害灏侀《鍦?600px锛堢敾甯冩洿鐭椂鎸夌敾甯冨噺 40px锛夛紝鑺傜偣鍐嶅涔熷彧鍦ㄨ繖涓珮搴﹂噷鎺掋€?- 瓒呭嚭鐨勮妭鐐规敼涓哄湪寮圭獥鍐呴儴婊戝姩锛岄紶鏍囨粴杞粴鐨勬槸鑺傜偣閾撅紝涓嶄細甯︾潃鑳屽悗鐨勭敾甯冧竴璧峰姩銆?- 澶撮儴鏍囬銆佺姸鎬併€佹洿鏂版椂闂淬€佹渶鏂拌姹傚拰搴曢儴銆屽洖鍒拌浼氳瘽銆嶉兘涓嶅弬涓庝几缂╋紝婊氳妭鐐规椂浣嶇疆涓嶅姩锛涖€屼慨鏀硅妭鐐?路 N 姝ャ€嶉拤鍦ㄩ摼鐨勯《閮紝缈诲埌涓嬮潰涔熺煡閬撲竴鍏卞嚑姝ャ€?- 绛夊緟閫夋嫨鍖哄潡鍐呭杩囬暱鏃惰嚜宸辨敹缂╁苟婊氬姩锛屼笉浼氭妸搴曢儴鎸夐挳椤跺嚭寮圭獥銆?- 鑺傜偣灏戠殑浼氳瘽浠嶇劧鎸夊唴瀹硅创鍚堬紝涓嶄細鐣欎竴鍧楃┖鐧斤紱绐勫睆锛?840px锛変笅鍙樻垚搴曢儴鎶藉眽鏃跺悓鏍峰皝椤躲€?- 鏂板 brain-dock-fixed.mjs 瑕嗙洊灏侀《銆佸悇鍖哄潡涓嶄几缂┿€佽妭鐐归摼鍐呴儴婊氬姩涓庣獎灞忔娊灞夈€?
## 0.37.18 澶ц剳鑳屾櫙鏂板銆屽叏閫忔槑銆?
- 鑳屾櫙鑿滃崟锛堢敾甯冨乏涓娿€岃儗鏅?路 鈥︺€嶏級澶氫簡鏈€鍚庝竴椤广€屽叏閫忔槑銆嶏細鐢诲竷涓嶅啀鐢讳换浣曞簳鑹层€佺偣闃靛簳绾广€佹槦鐐逛笌鍐呭彂鍏夛紝鐩存帴璁╁嚭鍚庨潰鐨勪笢瑗裤€?- 鐨偆鑷甫鐨勯偅灞傚緞鍚戞笎鍙樹篃涓€骞舵竻鎺夛紝鍚﹀垯閫忓嚭鏉ョ殑鏄畠鑰屼笉鏄儗鏅€?- 鑺傜偣涓庢爣棰樻枃瀛楁敼鐢ㄥ崐閫忔槑鏆楄壊鎻忚竟鍔犳姇褰憋紝浜壊澹佺焊涓婄収鏍疯寰楁竻锛涘彸渚ц鎯呫€佸洖澶嶇獥銆佸伐鍏锋潯杩欎簺娴獥浠嶄繚鐣欒嚜宸辩殑闈㈡澘搴曪紝姝ｆ枃涓嶄細璺熺潃鍙戣櫄銆?- 鑳屾櫙鑿滃崟鏈韩璇?`--brain-bg`锛岄€忔槑鍚庝細鍙戣櫄锛岃繖閲屽崟鐙ˉ鍥炲疄搴曪紱鑿滃崟鑹插潡鐢绘垚铏氱嚎鍦堢殑妫嬬洏鏍硷紝涓€鐪艰兘璁ゅ嚭鏄€岄€忋€嶃€?- 閫夋嫨璁板湪鏈湴锛屽埛鏂般€侀噸寮€閮戒繚鎸侊紱瀛樺埌鏈煡鍙栧€兼椂鍥炶惤鍒般€屾槦杞?路 榛樿銆嶏紝涓嶄細璁╃敾甯冨彉鎴愪竴鐗囩┖鐧姐€?- 鏂板 brain-bg-transparent.mjs 瑕嗙洊棰勮璇诲啓銆佹湭鐭ュ€煎洖钀戒笌鍚勬潯鏍峰紡瑙勫垯銆?
## 回复详情文件直达原生右侧预览

- 鍥炲涓殑 Markdown 鏂囦欢閾炬帴銆佽鍐呬唬鐮佹枃浠惰矾寰勫彲鐐瑰嚮锛屾寜鍥炲鎵€灞炰細璇濇墦寮€鍘熺敓鍙充晶 dock 棰勮锛屼繚鐣欏ぇ鑴戦〉闈€€?- 鏀寔鐩稿璺緞銆乄indows / POSIX 缁濆璺緞銆乫ile URI銆佸師鐢熻祫婧愬湴鍧€浠ュ強琛屽彿锛涗腑鏂囥€佺┖鏍煎拰鎷彿璺緞鎸夋缂栫爜锛屽閮ㄧ綉椤甸摼鎺ヤ繚鎸佸師琛屼负銆?- 渚ф爮鎸傝浇瀹屾垚鍚庢墠鎵撳紑璧勬簮锛岃繛缁偣鍑诲彇娑堟棫璇锋眰锛屾墦寮€澶辫触鏄庣‘鎻愮ず锛涙棦鏈夈€岀郴缁熼瑙堛€嶆寜閽篃澶嶇敤鍚屼竴璺緞銆?- 浣跨敤鏈湴瀹夸富鐨?fileAddressFor / sidebarRight.openResourceIn 鍗忚锛涙柊澧?brain-reply-files.mjs 瑕嗙洊瀹為檯 Markdown 鐐瑰嚮涓庝晶鏍忎氦鎺ワ紝涓嶆搷浣滅湡瀹炴枃浠舵垨浼氳瘽銆?
## 涓灑杈撳叆鍖虹Щ鍏ヨ剳鍥鹃《閮ㄤ腑澶?
- 杈撳叆妗嗐€佹彁浜ゃ€佹ā鍨嬮€夋嫨鍙婃柊寤哄伐浣滃尯 / 褰掓。 / 鏂囦欢鎸夐挳鏁寸粍鏀捐繘澶ц剳鐢诲竷椤堕儴涓ぎ锛岀Щ闄ょ敾甯冨鐨勭嫭绔嬭緭鍏ユ潯銆?- 瀹藉睆涓庢爣棰樸€佹悳绱㈠苟鎺掞紱绐勫睆鍦ㄦ爣棰樺強鎼滅储涓嬫柟灞呬腑锛屽苟缁欏浘褰㈠唴瀹圭暀鍑虹┖闂淬€?- 杈撳叆鍖洪殧绂荤敾甯冩嫋鍔ㄣ€佹粴杞缉鏀惧強杩炵嚎钀界偣妫€娴嬶紝淇濈暀鍘熸湁杈撳叆鍜岄檮浠惰涓恒€?- 1440px / 600px 鐙珛娴忚鍣ㄩ瑙堢‘璁ゆ按骞冲眳涓€佷笉涓庢爣棰樻垨鎼滅储閲嶅彔銆佹棤妯悜婧㈠嚭銆?
## 大脑成为任务看板主页

- 绉婚櫎鏃т换鍔＄湅鏉块《鏍忓強鍏堕〉绛撅紝鏃х殑 board / sources 鍋忓ソ缁熶竴杩佺Щ鍒板ぇ鑴戙€傚巻鍙蹭换鍔℃暟鎹繚鐣欍€?- 涓灑杈撳叆鍖虹疆浜庤剳鍥句笂鏂癸紝淇濈暀 Enter 鎻愪氦銆丆trl/Cmd+Enter 鎹㈣銆侀檮浠剁矘璐淬€佹ā鍨嬮€夋嫨鍜屽綊鍙ｅ€欓€夛紱鍚屽尯鎻愪緵鏂板缓宸ヤ綔鍖恒€佸綊妗ｆ仮澶嶅強鏂囦欢渚ф爮鍏ュ彛銆?- 宸ヤ綔鍖哄彸閿鍔犮€岄€夋嫨鎶€鑳姐€嶏紝澶嶇敤鐜版湁鎶€鑳藉€欓€夈€佺户鎵垮強淇濆瓨鎺ュ彛銆?- 宸ヤ綔鍖哄彸閿鍔犮€屽綊妗ｅ伐浣滃尯銆嶏細鏈満 localStorage 淇濆瓨褰掓。璁板綍锛屾暣涓瓙鏍戜粠鑴戝浘闅愯棌锛涗笉鍒犻櫎鐩綍锛屼笉鎵归噺淇敼浼氳瘽銆傚彲浠庝笂鏂广€屽綊妗ｃ€嶆仮澶嶃€傚涓荤洰鍓嶅彧鏈変細璇濆綊妗ｆ帴鍙ｏ紝娌℃湁宸ヤ綔鍖哄綊妗ｆ帴鍙ｃ€?- 瀵硅瘽鍙抽敭澧炲姞銆屽綊妗ｅ璇濄€嶏紝浣跨敤瀹夸富 archiveSession锛涘綊妗ｉ潰鏉块€氳繃 unarchiveSession 鎭㈠銆傚け璐ユ槑纭彁绀猴紝闃叉閲嶅璇锋眰銆?- 鎵╁厖鍙抽敭鑿滃崟灞忓箷杈圭紭澶瑰彇鍙婂皬灞忔粴鍔紝淇濈暀鏃㈡湁鍙屽嚮璺宠浆淇濇姢銆?
## 0.37.17 鍦ㄥぇ鑴戦〉鍥炵瓟椤圭洰椤电殑鍘熺敓閫夋嫨妗?
- 椤圭洰椤靛脊鍑哄師鐢?`ask_user_question` 閫夋嫨妗嗘椂锛屼笉鐢ㄥ啀鍒囧洖椤圭洰椤碉細鍦ㄥぇ鑴戦噷閫変腑璇ヤ細璇濓紝鍙充晶銆屼細璇濊鎯呫€嶄細澶氬嚭涓€鍧椼€岀瓑寰呬綘鐨勯€夋嫨锛堥」鐩〉鎻愰棶锛夈€嶏紝棰樺共銆侀€夐」銆佸閫夋爣璁伴兘鍦紝鐩存帴鐐瑰氨鑳界瓟銆?- 鏁版嵁鍙栬嚜瀹樻柟 `uiSession.sessionStatus` 鐨勫緟浜や簰娉ㄥ唽琛ㄢ€斺€旀瘡涓細璇濆彧鐣欎竴鏉″緟浣滅瓟鎻愰棶锛屾棤璁洪」鐩〉寮€鐫€杩樻槸鍏崇潃閮藉湪锛屾墍浠ュぇ鑴戦〉璇诲緱鍒帮紱鍙湁銆岃繖閬撻鏈韩銆嶅彉浜嗭紙鎹㈤銆佹崲鐘舵€併€佹崲閫氶亾锛夋墠閲嶆覆鏌擄紝娉ㄥ唽琛ㄩ绻佸彂甯冩椂涓嶅埛鐣岄潰銆?- 涓ょ鐘舵€侀兘鑳界瓟锛歚open`锛堝墠鍙扮瓑寰呰繕鍦ㄨ窇锛岃蛋 waterfall锛変笌 `continued`锛堝伐鍏峰凡缁х画锛屼綔绛旇蛋鍗＄墖鑷繁鐨?RPC 閫氶亾锛夈€傛彁浜ゆ垚鍔熷悗鎸夊畼鏂?composer 鐨勫仛娉曟妸 `continued` 鐨勫崱鐗囨挙涓嬶紱閫氶亾杩樻病鎺ヤ笂鏃舵彁绀恒€岃繖涓彁闂繕鎸傚湪椤圭洰椤碉紝璇峰洖椤圭洰椤典綔绛斻€嶏紝涓嶉潤榛樺け璐ャ€?- 绛旀褰㈢姸鐓ф妱瀹樻柟 composer锛歚selected` 閲屾斁閫夐」**鏍囩**鑰屼笉鏄?id锛岃嚜鐢辫緭鍏ヨ繘 `custom`锛涘崟閫夋椂鑷敱杈撳叆椤舵浛鍕鹃€夛紝澶氶€夊彲浠ュ嬀閫変笌鑷敱杈撳叆骞跺瓨锛涗竴鎵瑰繀椤昏鐩栨湰娆℃彁闂殑姣忎竴閬撻锛岀己涓€棰樺氨鐐瑰悕鎻愮ず涓斾笉鍙戣姹傦紙瀹夸富浼氬垽 `BAD_ANSWER`锛夈€?- 鍗曢€夌偣涓€涓嬪氨浜わ紝涓嶅繀鍐嶆寜鎻愪氦锛涘閫夌疮绉嬀閫夈€佸彇娑堝嬀閫夊悗鎸夈€屾彁浜ゃ€嶏紱鍙︽湁銆岃烦杩囥€嶆寜瀹樻柟璇箟缁欐瘡涓€棰樺洖涓€涓┖閫夋嫨锛涙崲鍒版柊棰樻椂涓婁竴棰樼殑鑽夌ǹ鑷姩娓呯┖锛堥鐩?id 甯告槸 q1锛屼笉鑳戒覆锛夈€?- 閿綅涓庢彃浠跺叾瀹冭緭鍏ユ缁熶竴锛欵nter 鎻愪氦锛孋trl/Cmd+Enter 涓?Shift+Enter 淇濈暀鍘熺敓鎹㈣锛涜鍒掔‘璁わ紙plan-review锛夌殑鏍囬鏀圭敤銆岀瓑寰呬綘纭璁″垝锛堥」鐩〉鎻愰棶锛夈€嶃€?- 杞ㄩ亾鍥句笂鐨勯粍鐐逛篃浼氫负鍘熺敓鎻愰棶鐐逛寒锛屼笉鍐嶅彧璁や腑鏋㈢殑缁撴瀯鍖栨彁闂紝鏂逛究涓€鐪兼壘鍒板摢涓細璇濆湪绛変綘銆?- 鏂板 test/brain-native-question.mjs 瑕嗙洊璇诲彇銆佸崟閫夊嵆浜ゃ€佸閫夌疮绉笌鍙栨秷銆佽嚜鐢辫緭鍏ラ《鏇裤€佹暣鎵硅鐩栥€佽烦杩囥€乺pc 鍚庢挙鍗°€侀€氶亾寮傚父涓枃鎻愮ず涓庢帴绾裤€?
## 0.37.16 宸ヤ綔鍖恒€屽緟纭璁板繂銆嶅彧鐪嬭宸ヤ綔鍖?
- 鐐规煇涓伐浣滃尯鐨勩€屽緟纭璁板繂銆嶆寜閽紝闈㈡澘鎵撳紑鏃跺凡鎸夎宸ヤ綔鍖洪绛涳細涓灑鎻愭涓庤蹇嗗缓璁袱涓尯鍧楅兘鍙垪杩欎竴鏉″伐浣滃尯鐨勬潯鐩紝涓嶅啀鎶婂叏灞€闃熷垪鍏ㄥ€掑嚭鏉ャ€?- 褰掑睘鍒ゅ畾缁熶竴鎴愪竴濂楋細涓灑鎻愭璁ゆ潵婧愬伐浣滃尯銆佺洰鏍囧伐浣滃尯锛屼互鍙婂湪鏍稿鏃舵敼杩囩殑鐩爣宸ヤ綔鍖猴紱璁板繂寤鸿璁ゅ悗绔В鏋愬嚭鐨勭洰鏍囧伐浣滃尯銆佹潯鐩嚜甯︾殑 workspaceId锛屾渶鍚庣敤 cwd 鎸夋渶闀垮墠缂€鍖归厤宸ヤ綔鍖虹殑鍘嗗彶璺緞鍏滃簳锛圓I 鍦ㄥ璇濋噷涓诲姩鎻愮殑寤鸿甯稿父鍙湁 cwd锛夈€?- 涓€鏉℃彁妗堝鏋滄潵婧愭槸 A銆佺洰鏍囨槸 B锛孉 鍜?B 涓よ竟閮借兘鐪嬪埌瀹冣€斺€旀潵婧愭柟瑕佽兘杩借嚜宸辩殑鍊欓€夛紝鐩爣鏂硅鑳芥牳瀵瑰嵆灏嗗啓鍏ョ殑鍐呭銆?- 闈㈡澘閲岀殑宸ヤ綔鍖轰笅鎷夋浠嶇劧鏄€屽叏閮ㄥ伐浣滃尯 / 鍏蜂綋鏌愪釜銆嶏紝鍒囨崲鍗抽噸鏂扮瓫閫夛紱鏍囬涓婄殑鏁板瓧銆侀《閮ㄥ伐鍏锋潯鐨勬€绘暟銆佸伐浣滃尯璇︽儏椤垫寜閽笂鐨勬暟瀛楃幇鍦ㄩ兘鐢卞悓涓€涓嚱鏁扮畻鍑烘潵锛屼笉浼氬啀鍑虹幇鎸夐挳鍐?3銆佺偣寮€鍙墿 1 鐨勬儏鍐点€?- 璇ュ伐浣滃尯纭疄娌℃湁寰呯‘璁ら」鏃讹紝浼氬啓銆屻€屽伐浣滃尯鍚嶃€嶆病鏈夊緟纭璁板繂銆嶏紝骞跺湪鍚庨潰鎻愮ず鍏朵粬宸ヤ綔鍖鸿繕鍓╁灏戞潯锛岃€屼笉鏄彧缁欎竴鍙ャ€屾殏鏃犲€欓€夈€嶃€?- 纭 / 蹇界暐 / 鎷掔粷浠嶇劧鎸夐槦鍒楅噷鐨勫師濮嬪簭鍙锋彁浜ゃ€傜瓫閫夊彧褰卞搷鏄剧ず锛屼笉閲嶆柊缂栧彿锛屾墍浠ョ瓫鎺夊埆浜虹殑鏉＄洰涔嬪悗鐐圭‘璁や笉浼氳鏀瑰埌闃熷垪閲屽埆鐨勪綅缃€?- 鏂板 test/experience-scope.mjs 瑕嗙洊褰掑睘鍒ゅ畾锛堜笁绉嶅瓧娈垫潵婧?+ 鏃ц矾寰?cwd锛夈€佸弻鍚戝彲瑙併€佺┖宸ヤ綔鍖烘彁绀轰笌鍘熷搴忓彿淇濇寔銆?
## 0.37.15 新建任务对话框支持附件与快捷提交

- 澶ц剳椤靛彸閿伐浣滃尯銆屾柊寤轰换鍔°€嶇殑杈撳叆妗嗙幇鍦ㄥ彲浠ョ洿鎺ョ矘璐村浘鐗囧拰鏂囦欢锛氳蛋鐨勬槸澶ц剳杩介棶妗嗗悓涓€濂楀壀璐存澘鍏ュ彛锛屾渶澶?6 涓€佸崟涓笉瓒呰繃 20MB銆侀噸鍚嶅悓灏哄鐨勮嚜鍔ㄨ烦杩囥€?- 鍓创鏉块噷鍙湁鏂囦欢璺緞鎴栭摼鎺ャ€佽涓嶅嚭鏂囦欢鍐呭鏃剁粰鍑烘彁绀猴紝璁╀綘鏀规垚澶嶅埗鍥剧墖鏈韩锛岃€屼笉鏄潤榛樹涪鎺夎繖娆＄矘璐淬€?- 瀵硅瘽妗嗛噷鍔犱簡銆岄檮浠躲€嶆寜閽拰闄勪欢鍒楄〃锛屽彲浠ョ户缁寫鏂囦欢銆佷篃鑳介€愪釜绉婚櫎锛涙妸鏂囦欢浠庢枃浠剁鐞嗗櫒鐩存帴鎷栬繘瀵硅瘽妗嗗悓鏍蜂細鍙樻垚闄勪欢銆傞檮浠跺厛鍦ㄥ璇濇閲屾殏瀛橈紝鍒涘缓鎴愬姛鎵嶉殢鍗＄墖涓€璧峰彂鍑哄幓锛屼腑鏋㈡嫆鏀舵椂闄勪欢鐣欏湪瀵硅瘽妗嗛噷锛屼笉鐢ㄩ噸鏂版寫涓€閬嶃€?- 閿綅璺熸彃浠跺叾瀹冭緭鍏ユ缁熶竴锛欵nter 鍒涘缓骞惰繍琛岋紝Ctrl/Cmd+Enter 鎹㈣锛孲hift+Enter 鍘熺敓鎹㈣锛沺laceholder 閲屽啓鏄庝簡杩欏閿綅銆?- 鍙创浜嗛檮浠舵病鍐欏瓧涔熻兘鎻愪氦锛屾爣棰樺彇绗竴涓檮浠剁殑鏂囦欢鍚嶏紝涓嶄細鍐嶅垱寤轰竴寮犵┖鐧藉崱锛汦sc 鍏抽棴瀵硅瘽妗嗗苟娓呯┖鏆傚瓨闄勪欢銆?- 鏂板 test/brain-new-task.mjs 瑕嗙洊涓婅堪琛屼负锛堢矘璐磋惤閿€侀樆濉炴彁绀恒€佷袱绉?Enter銆侀檮浠惰縼绉汇€佷粎闄勪欢鎻愪氦銆佺┖杈撳叆鎷︽埅銆佷腑鏋㈡嫆鏀跺洖婊氾級銆?
## 0.37.14 绉婚櫎鍏崇郴鍥捐氨锛屽彧淇濈暀澶ц剳涓庝换鍔＄湅鏉?
- 椤堕儴宸ュ叿鏉″幓鎺夈€屽叧绯诲浘璋便€嶆寜閽紝瑙嗗浘鍙墿銆屼换鍔＄湅鏉?/ 澶ц剳 / 鏉ユ簮銆嶄笁涓紱榛樿浠嶆槸澶ц剳锛屾祻瑙堝櫒閲屾畫鐣欑殑 graph 鍋忓ソ璇诲彇鏃跺洖钀藉埌澶ц剳銆?- 鍏崇郴鍥捐氨鏁村潡瀹炵幇琚垹闄わ細SVG 鍥捐氨娓叉煋銆佽嚜鐢辩敾甯冿紙鑺傜偣鎷栧姩 / 缂╂斁 / 杩炵嚎 / 灏忓湴鍥?/ 鍚搁檮瀵归綈锛夈€佽妭鐐瑰彸閿彍鍗曘€佸浘鐗囩矘璐村埌鑺傜偣銆佸竷灞€鏁寸悊涓庢挙閿€銆佺敾甯冮敭鐩樺揩鎹烽敭锛屽叡绾?3300 琛屼唬鐮併€?- 鐢诲竷涓撳睘鐨勬寔涔呭寲涓€骞剁Щ闄わ紙dsh.my-taskboard.graph.v1 鐨勮鍐欍€佸竷灞€鐗堟湰鍙枫€侀暅鍍忔暟鎹級锛屼笉鍐嶆湁瀛ょ珛鐘舵€侊紱鏃ф祻瑙堝櫒閲岀殑杩欎唤鏁版嵁涓嶅啀琚鍙栵紝涔熶笉浼氳鍒犻櫎銆?- 鍥捐氨 / 鐢诲竷涓撶敤鏍峰紡琛ㄨ鍒欙紙.dtb-graph*銆?dtb-canvas*銆?dtb-cnode*銆?dtb-cws*銆?dtb-cedge*銆?dtb-minimap*銆?dtb-reply* 绛夌害 120 鏉★級鍚屾鍒犻櫎锛屾牱寮忚〃涓嶅啀鐣欐瑙勫垯銆?- 淇濈暀骞剁户缁伐浣滐細澶ц剳杞ㄩ亾鍥俱€佷换鍔＄湅鏉夸笁鍒椼€佹潵婧愰〉銆佸伐浣滃尯鏂囦欢澶规娊灞夈€佹枃浠朵晶鏍忋€佸彸閿伐浣滃尯闅愯棌 / 鏄剧ず瀵硅瘽銆佸洖澶嶈鎯呮诞绐椼€佽儗鏅洿鎹€€?- 鍘熷厛鐢诲竷閲岀殑銆岄殣钘忓綊妗?/ 鏄剧ず褰掓。銆嶅紑鍏抽殢瑙嗗浘涓€璧锋秷澶憋紱hideArchived 鐨勮繃婊ら€昏緫淇濈暀锛岄粯璁ゅ€间粛涓烘樉绀哄綊妗ｃ€?- 鍙楀奖鍝嶇殑娴嬭瘯鍚屾璋冩暣锛歵est/workspace-layout.mjs锛堟暣浠介兘鍦ㄦ祴鐢诲竷甯冨眬绠楁硶锛夊垹闄わ紱neural-geometry銆乥rain-reply-history銆乥rain-reply-selection銆乥rain-session-navigation 鍏ㄩ儴閫氳繃銆?
## 澶ц剳鍙屽嚮璺宠浆涓庡巻鍙茬獥鍙ｉ殧绂?
- 璺宠浆鍓嶅悓姝ュ仠姝㈣鎯呭巻鍙茶姹傘€侀噴鏀捐闃呭拰鎷栨嫿鐩戝惉锛屽厛绉婚櫎鍥捐氨锛屽啀杩涘叆鍘熺敓浼氳瘽椤点€?- 杩炵画鍙屽嚮鍏辩敤鍚屼竴娆¤烦杞紱澶辫触浼氭仮澶嶇湅鏉垮苟鏄剧ず鎻愮ず锛屽悓姝ラ敊璇笌 Promise 鎷掔粷鍧囪鎹曡幏銆?- 瀹屾暣淇敼鍘嗗彶鏀圭敤鐙珛銆佸彲鍙栨秷鐨勫喎鍒嗛〉锛屽彧淇濈暀瑕佹眰鍜屽洖澶嶏紝涓嶅啀鎵╁睍鍘熺敓 Session 鍏变韩浜嬩欢绐楀彛銆?- 姝ｅ父璺宠浆娓呴櫎鏂囦欢渚ф爮鐨勭湅鏉胯鐩栫姸鎬侊紱鎵嬪姩鎵撳紑鏂囦欢渚ф爮淇濈暀鍘熸湁瑕嗙洊妯″紡銆?- 鏍￠獙浼氳瘽鐩綍涓殑鏈夋晥韬唤锛岄伩鍏嶉€氳繃鍊熺敤灏氭湭淇濈暀鐨?uiConversation binding 鎷掔粷鍚堟硶鍐蜂細璇濄€?
## 会话详情完整修改节点

- 浼氳瘽璇︽儏鍘绘帀鏈€杩?60 鏉℃秷鎭殑鎴柇锛屼繚鐣欏綋鍓嶅凡鍔犺浇鍘嗗彶涓殑鍏ㄩ儴瑕佹眰涓庡洖澶嶃€?- 閫変腑浼氳瘽鍚庨€氳繃鐙珛鍘嗗彶鍒嗛〉閫愰〉琛ラ綈鏇存棭璁板綍锛屾樉绀鸿ˉ杞界姸鎬侊紱鏈姞杞芥垚鍔熸椂淇濈暀宸叉湁鍐呭骞舵彁渚涢噸璇曪紝涓嶆墿灞曞師鐢熶細璇濋〉鐨勫巻鍙茬獥鍙ｃ€?- 浠呭湪鍘嗗彶瀹屾暣鏃朵娇鐢ㄥ垵濮嬶紡淇敼搴忓彿锛岄儴鍒嗗巻鍙蹭笉浼氬啋鍏呭畬鏁撮摼銆?- 鍘嗗彶鑺傜偣鎸夋秷鎭韩浠藉浐瀹氶€夋嫨锛岃ˉ杞芥棫璁板綍鏃跺乏鍙宠鎯呯户缁樉绀哄悓涓€杞紱鍒囨崲浼氳瘽鍚庡仠姝㈡棫浼氳瘽鐨勫悗缁ˉ杞戒笌鐘舵€佸啓鍏ャ€?
## 淇敼鑺傜偣涓庡洖澶嶈鎯呭悓姝?
- 鍙充晶浼氳瘽璇︽儏鍒囨崲鍒濆鎴栦慨鏀硅妭鐐规椂锛屽乏渚у悓姝ヨ鍙栧悓涓€杞殑瑕佹眰涓庡洖澶嶏紝骞舵樉绀哄搴旀爣绛俱€?- 鐐瑰嚮淇敼鑺傜偣鍙噸鏂版墦寮€宸插叧闂殑鍥炲璇︽儏锛涘皻鏈洖澶嶇殑杞鏄剧ず绌烘€侊紝涓嶄娇鐢ㄤ笂涓€杞洖澶嶃€?- 鍥炲蹇収缁戝畾浼氳瘽韬唤锛屽垏鎹細璇濇椂绔嬪嵆灞忚斀鏃у唴瀹癸紝淇濈暀璁㈤槄閲婃斁鍜屾棫璇锋眰澶辨晥妫€鏌ャ€?

## 0.37.13 鍙繚鐣欒瀺鍚堟槦杞ㄧ毊鑲わ紝鍘熺毊鑲ゆ寜閽敼鎴愯儗鏅洿鎹?
- 鐨偆鍥哄畾涓恒€岃瀺鍚堟槦杞ㄣ€嶏紝榛樿銆佹繁钃濄€佽禌鍗氱缁忎笁濂楃毊鑲や粠閫夋嫨閲屽幓鎺夛紱浠嶅瓨鍦ㄦ祻瑙堝櫒閲岀殑鏃х毊鑲ゅ€间細鍦ㄨ鍙栨椂鑷姩鏀舵暃鎴?`fusion`锛岀晫闈笉浼氬啀鍥炲埌鍒殑鐨偆銆?- 鍘熸潵鏍囬涓嬫柟閭ｄ釜銆岀毊鑲?路 xxx銆嶄笅鎷夋鏀规垚銆岃儗鏅?路 xxx銆嶆寜閽紝鐐瑰紑鏄竴涓皬鑿滃崟锛屾彁渚?5 濂楄儗鏅細鏄熻建 路 榛樿銆佹瀬鍏夈€佹槦浜戙€佹繁绌恒€佺綉鏍笺€?- 鑳屾櫙鍙崲搴曡壊涓庡簳绾癸紙瀹瑰櫒搴曡壊銆佹槦鐐?缃戞牸绾圭悊锛夛紝鍥捐氨缁撴瀯銆佽妭鐐归鑹层€佷細璇濊兌鍥娿€佽繍琛屾祦鍏夈€佸乏鍙宠鎯呯獥鍏ㄩ儴涓嶅彈褰卞搷銆?- 閫変腑鐨勮儗鏅瓨鍦ㄦ祻瑙堝櫒鏈湴锛坄dsh.my-taskboard.brain.bg.v1`锛夛紝鍒锋柊鍚庝繚鎸侊紱鑿滃崟閲屽綋鍓嶉」甯﹀嬀閫夋爣璁颁笌鑹插潡棰勮銆?- 鑿滃崟鎵撳紑鏃舵爣棰樺眰浼氫复鏃舵彁鍒板乏鍙虫诞绐椾箣涓婏紝閬垮厤琚洖澶嶈鎯呯獥鍘嬩綇锛涚偣鑿滃崟澶栧尯鍩熸垨鎸?Esc 鏀惰捣锛屾粴杞缉鏀句笌鐢诲竷鎷栧姩涓嶅彈鑿滃崟鐐瑰嚮褰卞搷銆?
## 融合星轨皮肤

- 杞ㄩ亾鎸夊疄闄呭伐浣滃尯灞傜骇鍜屾渶缁堝潗鏍囩敓鎴愶紝缁忚繃瀵瑰簲灞傜骇鑺傜偣锛涙病鏈夊伐浣滃尯鐨勫眰绾т笉鐢荤┖杞ㄩ亾锛屽璇濆崱鐗囦笉鍙備笌灞傜骇杞ㄩ亾璁＄畻銆?
- 鏂板鐙珛鐨勩€岀毊鑲?路 铻嶅悎鏄熻建銆嶉€夐」锛岄€夋嫨鎸佷箙淇濆瓨锛涢粯璁ゃ€佹繁钃濅笌璧涘崥绁炵粡鐨偆缁х画淇濈暀銆?- 浠ヤ腑鏋负涓績鐜舰鎺掑竷鍦嗗舰宸ヤ綔鍖猴紝瀛愬伐浣滃尯涓庝細璇濇部鎵€灞炴墖鍖哄悜澶栧睍寮€锛屾彁渚涚鎾為伩璁╁拰鐢诲竷杈圭晫閫傞厤銆?- 铻嶅悎鏄熺偣鑳屾櫙銆佷富杞ㄩ亾銆佺偣鐘跺杞ㄩ亾銆佽妭鐐圭粏鐜笌鐜版湁绁炵粡鑶滃眰锛涗細璇濅繚鎸佽交閲忚兌鍥婏紝浣跨敤鎵€灞炲伐浣滃尯鐨勯鑹层€?- 淇濈暀涓€涓細璇濅竴涓獊瑙︺€佹偓鍋滆仛鐒︺€佸彸閿彍鍗曘€佸綊灞炴嫋鎷姐€佽鎯呬笌鏂囦欢渚ф爮绛夌幇鏈変氦浜掋€?- 鏈繍琛岀殑鑺傜偣鍜岀嚎璺暐鏆楋紝浠呰繍琛岀嚎璺祦鍔紱鏀寔闈欐€佹ā寮忋€佹殏鍋滃拰鍑忓皯鍔ㄦ€佹晥鏋滆缃€?
## 0.37.12 鍙抽敭宸ヤ綔鍖哄彲闅愯棌/鏄剧ず璇ュ伐浣滃尯鐨勫璇?
- 澶ц剳椤靛彸閿换鎰忓伐浣滃尯鏄熺悆锛岃彍鍗曢噷鏂板銆岄殣钘忚宸ヤ綔鍖虹殑瀵硅瘽銆嶏紱闅愯棌鍚庤彍鍗曢」鍙樻垚銆屾樉绀鸿宸ヤ綔鍖虹殑瀵硅瘽銆嶏紝闅忔椂鍙垏鍥炪€?- 闅愯棌鍙奖鍝嶅ぇ鑴戦〉鏄惁鐢昏宸ヤ綔鍖虹殑浼氳瘽鍗槦锛氫細璇濇湰韬€佷换鍔″崱銆佷腑鏋㈡暟鎹兘涓嶅姩锛岄噸鏂版樉绀哄悗鍘熸牱鍥炴潵銆?- 闅愯棌鏈熼棿璇ユ槦鐞冪殑銆屼换鍔℃暟銆嶄笉鍐嶇粺璁¤繖浜涗細璇濓紝杩愯娴佸厜涔熶竴骞跺仠鎺夛紝閬垮厤鐪嬩笉鍒板崱鐗囧嵈涓€鐩撮棯銆?- 闅愯棌鐘舵€佹寜宸ヤ綔鍖?id 瀛樺湪娴忚鍣ㄦ湰鍦帮紙`dsh.my-taskboard.brain.hiddenSessions.v1`锛夛紝鍒锋柊椤甸潰鍚庝繚鎸併€?- 宸ヤ綔鍖鸿鎯呬晶鏍忔柊澧炪€屽璇濄€嶄竴琛屾樉绀哄綋鍓嶆槸銆屾樉绀轰腑銆嶈繕鏄€屽凡闅愯棌銆嶏紝鏄熺悆 tooltip 涔熶細琛ヤ笂銆屽璇濆凡闅愯棌銆嶏紝闅愯棌鍚庝笉鑷充簬鎵句笉鍒板叆鍙ｃ€?- 濡傛灉褰撳墠閫変腑鐨勬鏄宸ヤ綔鍖虹殑鏌愪釜浼氳瘽锛岄殣钘忔椂浼氶『鎵嬫敹璧峰乏鍙充袱涓鎯呯獥锛岄伩鍏嶆寚鍚戝凡闅愯棌鐨勫崱鐗囥€?
## 涓灑鑶滃眰涓庤Е鎵嬫牴閮ㄨ瀺鍚?
- 涓灑杞粨鎸夌湡瀹炶Е鎵嬫柟鍚戝眬閮ㄦ媺浼革紝闀挎洸绾跨粏涓濇部鑶滃眰浜ら敊璧蜂紡锛屽噺灏戝緞鍚戠紪缁囧渾鐜劅銆?- 淇濈暀鍊炬枩绱壊杞ㄨ抗鍜屼寒鐐癸紱鎸夋渶鏂拌姹傜Щ闄や腑鏋㈣楗版€х粏灏忎晶鏋濄€?
- 涓灑澶栫紭浣跨敤钃濈传娓愬彉鐨勭幆鐘惰啘灞傚強浜ょ粐鏇茬嚎缁嗙綉锛屼腑蹇冧繚鎸侀€忔槑锛屼笉鍐嶇敤鍑犳潯鐙珛鍦嗙幆浠ｆ浛鑶滃眰銆?- 涓灑瑙︽墜浠庤啘灞傚唴閮ㄥ睍瀹斤紝蹇€熸敹缁嗕负鏈绾挎潯锛涢伄缃╅伩鍏嶅垎鏀┛杩囦腑鏋㈡枃瀛楀尯鍩熴€?- 瀛愬伐浣滃尯鍒嗘敮鐩存帴浠庣埗宸ヤ綔鍖哄崱鐗囪竟缂樿捣绗旓紝鍘婚櫎澶栦晶鐣欑櫧瀵艰嚧鐨勬柇鍙ｃ€?- 鑶滃眰鍙湪杩愯鏃惰交寰懠鍚革紝鏆傚仠涓庡噺灏戝姩鎬佹晥鏋滅户缁敓鏁堬紝涓嶅鍔犻澶栧璇濈獊瑙︾偣銆?
## 杞婚噺绁炵粡鍥炬牱寮?
- 鎸夋渶鏂板弬鑰冨浘鏀逛负缁嗙嚎鍒嗘敮锛屼繚鐣欐牴閮ㄥ埌鏈鐨勮交寰敹缁嗭紝闄嶄綆绾ょ淮鏁伴噺鍜屽ぇ闈㈢Н杈夊厜銆?- 宸ヤ綔鍖轰繚鐣欒兌鍥婃爣棰橈紝瀵硅瘽浣跨敤绛夊銆佸崟琛屻€佺揣鍑戝渾瑙掔煩褰紱鍚岀粍瀵硅瘽缂╃煭鍒嗘敮璺濈鍜屼笂涓嬮棿璺濄€?- 涓灑浣跨敤杞昏杽鐨勮摑绱啘灞備笌缁嗙氦缁磋疆寤擄紝绉婚櫎鍘氶噸鐨勮兘閲忕幆鏁堟灉銆?- 缂╁皬绐佽Е鐐癸紝淇濈暀鍒板崱鐗囪竟缂樼殑鐭帴绾垮拰鐐瑰嚮鑼冨洿锛涗笉澧炲姞鑴辩鐪熷疄瀵硅瘽鐨勮楗扮偣銆?- 缁х画浣跨敤鍗婇€忔槑搴曡壊銆佺幇鏈夊垎鍖洪鑹层€佺┖闂茶交寰檷浜拰杩愯娴佸厜瑙勫垯銆?
## 鑳跺泭瀵硅瘽涓庤矾寰勮仛鐒?
- 瀵硅瘽鍗＄墖浣跨敤涓庡伐浣滃尯涓€鑷寸殑鑳跺泭杞粨銆佸崐閫忔槑濉厖锛涘澶у瓧鍙峰拰琛岄珮锛屾寜鏍囬闀垮害鍒嗛厤瀹藉害锛屾渶澶氭樉绀轰袱琛屻€?- 鍗曡鍜屽弻琛屾爣棰樺垎鍒眳涓紱鏈€澶栦晶鍗＄墖淇濈暀鐢诲竷瀹夊叏杈硅窛锛岄槻姝㈢獎灞忚鍒囥€?- 鎮仠宸ヤ綔鍖烘椂绐佸嚭鍏剁鍏堣矾寰勫拰瀛愭爲锛屾偓鍋滃璇濇垨鏈绐佽Е鏃朵粎绐佸嚭璇ュ璇濆埌涓灑鐨勫畬鏁磋矾寰勶紱绉诲紑鍚庢仮澶嶅師浜害銆?- 鎼滅储鏃舵部鐢ㄦ悳绱㈤珮浜紱鎮仠涓嶄細鏀瑰彉浠诲姟鐘舵€佹垨鍚姩闈欐绾胯矾鐨勫姩鐢汇€?- 宸ヤ綔鍖轰笌瀵硅瘽鏀寔閿洏鑱氱劍锛屾寜鍥炶溅鎴栫┖鏍煎彲鍦ㄥ浘涓€変腑銆?
## 0.37.11 默认页改为大脑，图谱按钮换成任务看板

- 鎻掍欢鎵撳紑鏃堕粯璁よ繘澶ц剳椤碉紱鏈湴鍋忓ソ閿崌绾у埌 `view.v2`锛屾棫鐨勩€岀湅鏉裤€嶆垨銆屽叧绯诲浘璋便€嶅亸濂戒笉鍐嶆部鐢ㄣ€?- 宸ュ叿鏍忋€屽叧绯诲浘璋便€嶆寜閽崲鎴愩€屼换鍔＄湅鏉裤€嶏細鐐瑰畠鍒囧埌鍗＄墖鐪嬫澘锛屽啀鐐广€屽ぇ鑴戙€嶅垏鍥炴潵锛涖€屾潵婧愩€嶅叧闂悗鍥炲埌澶ц剳銆?- 鍏崇郴鍥捐氨娓叉煋浠ｇ爜浠嶅湪锛坄renderCanvasGraph`锛夛紝鍙槸鍏ュ彛鎸夐挳鎾や簡銆?
## 绁炵粡绐佽Е褰㈡€佺編鍖?
- 绌洪棽鍗＄墖淇濇寔 94% 涓嶉€忔槑搴︺€佺嚎璺繚鎸?78%锛岃交寰噺寮辫緣鍏夛紱杩愯涓殑绾胯矾鍜岃妭鐐逛繚鐣欏畬鏁翠寒搴︺€?- 宸ヤ綔鍖烘爣棰樹笌瀵硅瘽妗嗗叡鐢?36% 涓嶉€忔槑搴︾殑鐜荤拑搴曡壊锛岄€変腑銆佹偓鍋滀笌杩愯鏃朵篃涓嶄細鍥炲埌涓嶉€忔槑榛戝簳銆?- 鍚屼竴宸ヤ綔鍖哄唴鍒嗗埆鍒ゆ柇姣忎釜瀵硅瘽鐨勮繍琛岀姸鎬侊紱鑳屾櫙鎭㈠鍘熷厛鐨勫崐閫忔槑钃濋粦搴曡壊銆?
- 鍙傝€冨浘閰嶈壊鏍℃锛氳禌鍗氱毊鑲や娇鐢ㄧ數钃濄€佺传绾€€佷寒闈掋€佺繝缁垮拰閲戞锛涗笉鍚屽満鏅嚜鍔ㄥ垎鑹诧紝瀛愬伐浣滃尯缁ф壙鍚屼竴鍦烘櫙棰滆壊锛屼笉鍐嶆部鐢ㄥ叾浠栫毊鑲ょ殑浣庨ケ鍜岃壊鍊笺€?- 鎺ヨ繎绾粦鐨勫簳鑹茶‖鎵橀湏铏逛富骞诧紝澧炲姞鐧借壊绾ょ淮楂樺厜銆佸鏌斿厜銆佽摑绱腑鏋㈣啘灞傦紱宸ヤ綔鍖恒€佸璇濇鍜屽搴旂獊瑙︾偣鍏辩敤鑹插僵銆?- 杩愯涓殑涓诲共鍙犲姞鐧借壊娴佸厜锛屽仠姝€€佹殏鍋溿€侀潤鎬佹ā寮忓拰鍑忓皯鍔ㄦ€佹晥鏋滄椂閬靛惊鍘熸湁鎺у埗銆?
- 涓诲共鏀圭敤娌挎洸绾胯繛缁敹缁嗙殑濉厖杞粨锛岀敱涓灑绔矖鏍硅繃娓″埌鏈缁嗕笣锛涘唴閮ㄧ氦缁村叡鐢ㄤ富骞茶蛋鍔垮苟閫愭笎姹囪仛銆?- 瀵硅瘽鍒嗘敮鍚屾牱鐢辩矖鍒扮粏锛屽師濮嬬獊瑙︾偣涓庡璇濇柟妗嗙殑鐭繛鎺ヤ繚鎸佷笉鍙樸€?- 绐佽Е鐐逛娇鐢ㄦ煍鍏夈€佺粏鐜拰浜牳锛涗腑鏋㈠缂樻敼涓轰笉瑙勫垯鑳炰綋杞粨锛屽噺灏戞満姊板渾鐜劅銆?- 浠嶇劧姣忎釜瀵硅瘽瀵瑰簲涓€涓湯绔獊瑙︼紝浠呰繍琛岀嚎璺嚭鐜版祦鍔ㄥ姩鐢伙紝淇濈暀鏆傚仠鍜屽噺灏戝姩鎬佹晥鏋滆缃€?
## 0.37.10 修正：右侧恢复修改节点链

- 淇 0.37.9 鐨勮鍒狅細鍙充晶銆屼細璇濊鎯呫€嶉噸鏂版樉绀恒€屼慨鏀硅妭鐐?路 N 姝ャ€嶉摼锛岀偣鏌愪竴杞粛浼氬垏鎹㈣杞殑瑕佹眰锛涘彧鏄笉鍐嶆樉绀哄洖澶嶆鏂囥€?- 宸︿晶銆屽洖澶嶈鎯呫€嶄繚鎸佷笉鏄剧ず淇敼鑺傜偣閾撅紝鍙湁鏈€鏂拌姹備笌鏈€鏂板洖澶嶃€?- 閲嶆柊鎺ュ洖鑺傜偣閫夋嫨鐘舵€侊紝涓ゆ爮涓嶅啀鍏辩敤鍚屼竴浠介摼灞曠ず閫昏緫銆?
## 0.37.9 左右两栏分工

- 宸︿晶銆屽洖澶嶈鎯呫€嶅彧鐣欐渶鏂拌姹備笌鏈€鏂板洖澶嶏紝涓嶅啀鏄剧ず淇敼鑺傜偣閾撅紝绐楀彛鏇寸煭鏇磋仛鐒︺€?- 鍙充晶銆屼細璇濊鎯呫€嶄笉鍐嶆樉绀哄洖澶嶅唴瀹癸紝涔熶笉鏄剧ず淇敼鑺傜偣閾撅紝鍙繚鐣欎細璇濇爣棰樸€佹墍灞炲伐浣滃尯銆佺姸鎬併€佹洿鏂版椂闂淬€佺瓑寰呬腑鐨勯€夋嫨涓庢渶鏂拌姹傦紱鐪嬪洖澶嶈鐢ㄥ乏渚х獥銆?- 闅忎箣绉婚櫎銆岄€変腑鏌愪竴杞慨鏀硅妭鐐广€嶇殑鐘舵€佷笌鐩稿叧鏍峰紡锛屼袱鏍忛兘涓嶅啀闅忚妭鐐瑰垏鎹€€?
## 0.37.8 淇澶ц剳椤垫覆鏌撳け璐?
- 淇杩涘叆澶ц剳椤垫姤銆屼换鍔＄湅鏉挎覆鏌撳け璐?路 findCardBySession is not a function銆嶏細鏌ユ壘浠诲姟鍗＄殑杈呭姪鍑芥暟鏀规垚鍑芥暟澹版槑锛屼細璇濆崱鐗囧湪瀹冧笂鏂瑰氨鑳界敤锛屼笉鍐嶅洜涓鸿祴鍊奸『搴忔嬁涓嶅埌鑰屾暣椤垫覆鏌撳け璐ャ€?
## 0.37.7 宸︿晶鍥炲璇︽儏绐?
- 鍦ㄥぇ鑴戦〉鐐逛細璇濆崼鏄燂紝宸︿晶娴嚭銆屽洖澶嶈鎯呫€嶇獥锛氫細璇濆悕銆佹墍灞炲伐浣滃尯銆佹渶鏂拌姹傘€佹渶鏂板洖澶嶏紙Markdown 娓叉煋锛変笌淇敼鑺傜偣閾撅紝閫変腑鑺傜偣鍗冲垏鎹㈠埌璇ヨ疆鐨勮姹備笌鍥炲锛涘彸渚т細璇濊鎯呬繚鎸佸師鏍枫€?- 鏍囬鏍忔寜浣忓彲鎷栧姩绐楀彛锛屽弻鍑诲洖鍒板乏涓婅锛涘彸杈广€佷笅杈逛笌鍙充笅瑙掍笁澶勫彲鎷栧姩鏀瑰楂橈紝鍙屽嚮鎵嬫焺鎭㈠榛樿澶у皬銆傜獥鍙ｄ笉浼氭嫋鍑虹敾甯冦€?- 鏍囬鏍忓彸渚х殑瀛楀彿鏉″彲 A鈭?/ A锛?閫愮骇璋冩暣锛?0鈥?4px锛夛紝銆岄粯璁ゃ€嶅洖鍒?13px锛涙鏂囥€佹爣棰樸€佷唬鐮佸潡鎸夊悓涓€姣斾緥缂╂斁銆?- 浣嶇疆銆佸昂瀵搞€佸瓧鍙峰瓨娴忚鍣ㄦ湰鍦帮紝鍒锋柊鍚庝繚鎸侊紱鍏抽棴绐楀彛鍚庢爣棰樿鍑虹幇銆屽洖澶嶈鎯呫€嶆寜閽彲閲嶆柊鎵撳紑锛屾崲閫変細璇濆崼鏄熸椂鑷姩閲嶆柊灞曞紑銆?- 宸︾獥鎵撳紑鏃剁敾甯冦€佸簳閮ㄦ彁绀恒€佹偓鍋滄爣绛句笌杩介棶妗嗚嚜鍔ㄥ彸绉昏浣嶏紱鍚屾椂寮€鐫€鍙充晶浼氳瘽璇︽儏鏃剁敾甯冧笉鎸紝宸︾獥鐩存帴娴湪涓婇潰銆傜獎灞忥紙鈮?40px锛変笅鐢诲竷鍥炲埌鏁村銆佺獥鍙ｉ檺楂橈紝涓嶄笌鍙充晶璇︽儏閲嶅彔銆?
## 0.37.6 杩愯褰掑睘涓庤竟妗嗗悓姝?
- 杩愯鐘舵€佷娇鐢ㄥ璇濆綋鍓嶆墍灞炲伐浣滃尯锛屼慨澶嶆棫浠诲姟鍗′粛璁板綍鐖跺伐浣滃尯鏃讹紝涓棿宸ヤ綔鍖轰笉闂儊鐨勯棶棰橈紱鍚屼竴瀵硅瘽鍙粺璁′竴娆°€?- 鍙鐨勮繍琛屽璇濆悓鏃剁偣浜墍灞炲伐浣滃尯鍜岀鍏堢嚎璺€?- 宸ヤ綔鍖哄拰瀵硅瘽缁熶竴浣跨敤鏈綋杈规闂儊锛屽懆鏈熷潎涓?1.8 绉掞紝缁熶竴鑺傚涓庣浉浣嶏紝绉婚櫎澶氫綑鐨勫妗嗚剦鍐层€?- 鏆傚仠鍔ㄧ敾銆侀潤鎬佹ā寮忓拰鍑忓皯鍔ㄦ€佹晥鏋滆缃户缁敓鏁堛€?
## 0.37.5 杩愯涓殑宸ヤ綔鍖鸿竟妗嗛棯鐑?
- 杩愯涓殑宸ヤ綔鍖鸿妭鐐硅竟妗嗕互 1.8 绉掑懆鏈熸煍鍜岄棯鐑侊紝鍙敼鍙樿竟妗嗙殑浜害涓庣嚎瀹斤紝鏍囬淇濇寔娓呮櫚銆?- 璧涘崥鐨偆涓紝杩愯绾胯矾涓婄殑鐖剁骇宸ヤ綔鍖轰篃鍚屾鏍囪瘑锛涚┖闂叉垨缁撴潫鍚庤嚜鍔ㄧЩ闄ら棯鐑併€傞粯璁ゃ€佹繁钃濈毊鑲ょ殑宸ヤ綔鍖哄渾褰㈣竟妗嗗悓鏍锋敮鎸佽繍琛屾爣璇嗐€?- 闈欐€佹ā寮忋€佸悗鍙版殏鍋滀互鍙婄郴缁熷噺灏戝姩鎬佹晥鏋滆缃潎缁х画鐢熸晥銆?
## 0.37.4 右键修改对话标题

- 鍦ㄥぇ鑴戦〉闈㈠彸閿偣鍑荤湡瀹炲璇濇柟妗嗭紝鍗虫墦寮€鏍囬缂栬緫妗嗐€傚垵濮嬪€奸噰鐢ㄥ綋鍓嶅畬鏁翠細璇濇爣棰橈紝Enter 淇濆瓨銆丒sc 鎴栧彇娑堥€€鍑猴紱榛樿銆佹繁钃濄€佽禌鍗氱毊鑲ゅ潎鏀寔銆?- 淇濆瓨璋冪敤鍘熺敓浼氳瘽鏀瑰悕鎺ュ彛锛屾垚鍔熷悗鍚屾鍏宠仈鐪嬫澘浠诲姟鐨勬爣棰樺苟鍒锋柊浼氳瘽鐩綍銆傚け璐ヤ繚鐣欒緭鍏ュ苟鏄剧ず鍘熷洜锛岀┖鐧芥爣棰樺拰閲嶅鎻愪氦琚嫤鎴€傛暟閲忔姌鍙犲崱涓嶆槸鍗曚竴鐪熷疄浼氳瘽锛屼笉鎻愪緵鏀瑰悕銆?- 缂栬緫妗嗘搷浣滀笉浼氳Е鍙戠敾甯冨钩绉汇€佺缉鏀炬垨浼氳瘽杩佺Щ锛屼繚瀛樻爣棰樹笉浼氬彂閫佹柊瀵硅瘽瑕佹眰銆?
## 0.37.3 涓€涓璇濆搴斾竴涓獊瑙?
- 璧涘崥鐨偆鎸夌湡瀹炪€佹湭褰掓。鐨勫璇濈敓鎴愮獊瑙︼細鍑犱釜瀵硅瘽灏辨湁鍑犱釜鐐癸紱娌℃湁瀵硅瘽鐨勫伐浣滃尯涓嶇敾瀵硅瘽鏈ⅱ锛屼笉鍐嶅浐瀹氳ˉ瓒充笁涓楗扮偣銆?- 瀵硅瘽鏂规鏀惧湪瀵瑰簲鍦嗙偣澶栦晶锛屼簩鑰呭瀭鐩村眳涓榻愶紝鍙殧涓€灏忔鐩寸嚎锛涘垎鍙夌缁忕嚎浠庢墍灞炲伐浣滃尯寤朵几鑷冲渾鐐癸紝涓嶅啀缁曞洖涓嬫柟鏂规銆?- 璧涘崥鐨偆灞曠ず鍏ㄩ儴瀵硅瘽锛屼笉鎸夎繍琛?閫変腑鐘舵€侀殣钘忕┖闂插璇濓紝涔熶笉浣跨敤鍘熺毊鑲ょ殑鏁伴噺鎶樺彔鍗′唬鏇跨湡瀹炲璇濄€傜缉灏忚閲庝粛淇濈暀涓€涓€瀵瑰簲鍏崇郴锛屽彲閫氳繃骞崇Щ銆佺缉鏀炬祻瑙堛€?- 姒傝澧炲姞鐪熷疄瀵硅瘽鏁伴噺銆傚彧鏈夎繍琛屼腑鐨勫璇濈嚎璺強涓婄骇閾捐矾鏄剧ず娴佸姩鍔ㄧ敾锛岀┖闂插璇濅繚鎸侀潤鎬併€?
## 0.37.2 保留原突触并连接会话

- 鎭㈠姣忎釜宸ヤ綔鍖哄師鏉ョ殑鍒嗗弶缁嗙嚎涓庢湯姊㈠渾鐐癸紝鍖呮嫭娌℃湁鍙浼氳瘽鏃剁殑闈欐€佹湯姊€€?- 鐪熷疄浼氳瘽浣跨敤鍘熸湯姊綔涓鸿繛鎺ョ偣锛岃繛绾跨粡杩囧渾鐐瑰悗缁х画寤朵几鍒板搴斾細璇濇柟妗嗚竟缂橈紱涓嶅啀鐢ㄦ柟妗嗚竟缂樻柊鐐规浛浠ｅ師绐佽Е銆傚渾鐐广€佽繛绾夸笌鏂规閫氳繃鍚屼竴浼氳瘽 ID 缁戝畾锛岀偣鍑荤粦瀹氬渾鐐瑰彲閫変腑瀵瑰簲浼氳瘽銆?- 淇濈暀涓婁竴鐗堢殑杩愯鐘舵€佹帶鍒讹細鍙湁杩愯涓殑浼氳瘽绾胯矾鍙婂叾绁栧厛閾捐矾浜х敓娴佸姩淇″彿锛岀┖闂茬嚎璺拰鏈粦瀹氱殑鏈ⅱ鍧囦繚鎸侀潤鎬併€?
## 0.37.1 绐佽Е涓庤繍琛岀嚎璺牎姝?
- 绉婚櫎娌℃湁瀵瑰簲鐪熷疄浼氳瘽鐨勮楗版€ф湯姊㈠渾鐐广€傛瘡寮犲彲瑙佷細璇濆崱鐗囦娇鐢ㄨ嚜韬細璇?ID 缁戝畾涓€涓獊瑙︼紱绐佽Е涓庤繛鎺ョ嚎缁堢偣鍏辩敤鍚屼竴涓崱鐗囪竟缂樺潗鏍囥€?- 鍙湁鐪熷疄杩愯涓殑浼氳瘽杩炵嚎锛屼互鍙婂畠鎵€鍦ㄥ伐浣滃尯鑷充腑鏋㈢殑绁栧厛閾捐矾缁樺埗娴佸姩淇″彿銆傚悓涓€宸ヤ綔鍖轰腑鐨勭┖闂蹭細璇濅笌鍏朵粬鍒嗘敮淇濇寔闈欐€侊紝鍏ㄩ儴绌洪棽鏃朵腑鏋篃鍋滄鏃嬭浆涓庡懠鍚稿姩鐢汇€?- 鑺傜偣閫夋嫨銆佷細璇濇嫋鏀俱€佸绐勫睆銆佸姩鎬佹殏鍋滀笌绯荤粺鍑忓皯鍔ㄦ€佹晥鏋滆缃户缁敓鏁堛€?- 鐙珛娴忚鍣ㄩ瑙堥獙璇侊細浼氳瘽鍗＄墖涓庣獊瑙︿竴涓€瀵瑰簲涓斿潗鏍囪惤鍦ㄥ搴斿崱鐗囪竟缂橈紱杩愯绀轰緥浠呮湁 2 鏉″伐浣滃尯绾胯矾鍜?2 鏉′細璇濈嚎璺骇鐢熶俊鍙凤紱绌洪棽绀轰緥娌℃湁娴佸姩淇″彿锛岃繍琛屼腑鐨勫姩鐢绘暟閲忎负 0銆傛湭鍙戦€佺湡瀹炴ā鍨嬭姹傛垨杩佺Щ鐪熷疄浼氳瘽銆?
## 0.37.0 赛博神经皮肤

- 杩涘叆銆屼换鍔＄湅鏉?鈫?澶ц剳銆嶏紝鍦ㄥ乏涓婅鐨偆鑿滃崟閫夋嫨銆岃禌鍗氱缁忋€嶃€傞粯璁ゃ€佹繁钃濅袱绉嶇毊鑲ょ户缁繚鐣欙紝閫夋嫨缁撴灉淇濆瓨鍦ㄦ湰鍦般€?- 鏂扮毊鑲ら噰鐢ㄧ缁忎腑鏋€€佷袱渚у垎鏀€佸僵鑹插鑲＄缁忔潫銆佺獊瑙︾鐐逛笌鎸佺画娴佸姩鐨勮剦鍐诧紱鐪熷疄杩愯涓殑宸ヤ綔鍖洪噰鐢ㄦ洿蹇殑淇″彿鍔ㄧ敾銆傜骞昏竟妗嗕笌閫忔槑鏆楄壊搴曞眰鍙厤鍚堝涓诲绾搞€?- 宸ヤ綔鍖轰互鍙戝厜鑳跺泭鑺傜偣灞曠ず锛涚偣鍑婚€変腑鍚庡睍寮€璇ュ伐浣滃尯浼氳瘽锛岃繍琛屼腑浼氳瘽淇濇寔鍙銆傝妭鐐广€佺埗绾с€佷細璇濆綊灞炲強閰嶈壊韬唤娌跨敤鐪熷疄鏁版嵁锛屼笉鍐欏叆绀轰緥鑺傜偣鎴栦慨鏀逛笟鍔¤褰曘€?- 鍙充笂瑙掓悳绱㈣妭鐐瑰苟楂樹寒鍖归厤椤癸紝Enter 瀹氫綅棣栦釜鍖归厤宸ヤ綔鍖猴紱鏀寔鑺傜偣閿洏閫夋嫨銆傚乏涓嬪伐鍏锋潯鎻愪緵鏃嬭浆銆佺缉鏀句笌閲嶇疆瑙嗛噹锛堝姩鎬?闈欐€佸紑鍏冲凡鍦?0.37.24 绉婚櫎锛夈€?- 淇濈暀鑺傜偣鎷栨斁褰掑睘銆佸弻鍑绘墦寮€鐪嬫澘銆佷細璇濊鎯呫€佷細璇濊縼绉讳笌璁板繂瀹℃牳鍏ュ彛銆傞殣钘忛〉闈㈡椂鏆傚仠鍔ㄧ敾锛岀郴缁熻姹傚噺灏戝姩鎬佹晥鏋滄椂鍋滅敤鍔ㄧ敾锛涘伐浣滃尯杈冨鏃跺噺灏戠缁忔潫鏁伴噺鍜岃楗般€?- 楠岃瘉锛氫娇鐢ㄧ嫭绔嬫棤鐣岄潰 Edge 鍔犺浇铏氭瀯鏁版嵁棰勮锛屾牳瀵?1440脳960銆?60脳960銆佸伐浣滃尯璇︽儏銆佽妭鐐瑰懡涓€佸姩鐢绘殏鍋滃拰鍑忓皯鍔ㄦ€佹晥鏋溿€傚鎴风鍑芥暟妫€鏌ュ師濮嬭韩浠?鐖剁骇/浼氳瘽褰掑睘涓嶅彉锛屾悳绱€€侀敭鐩樸€佺毊鑲や繚瀛樸€佽妭鐐规嫋鍔ㄥ叆鍙ｆ甯革紱鍘熸湁浼氳瘽鎷栨斁鍙婂伐浣滃尯瀹夊叏妫€鏌?8 椤归€氳繃銆傛湭杩佺Щ鐪熷疄浼氳瘽锛屾湭鍙戦€佹ā鍨嬭姹傘€?
## 0.36.1 对话卡片拖放修复

- 浠呮秹鍙婂ぇ鑴戦〉闈細鏉惧紑榧犳爣鏃堕噸鏂拌瘑鍒伐浣滃尯锛岃В鍐冲揩閫熸嫋鏀炬渶鍚庝竴娆＄Щ鍔ㄤ簨浠剁己澶卞鑷寸殑婕忓垽銆?- 鎷栨斁鏈熼棿浣跨敤绐楀彛鎹曡幏鐩戝惉锛屽嵆浣?SVG 鍗＄墖閲嶇粯鎴栨祻瑙堝櫒涓嶆敮鎸佽妭鐐规崟鑾凤紝涔熻兘鏀跺埌鍚庣画绉诲姩鍜屾澗寮€浜嬩欢锛涘垏鎹㈣鍥俱€佸け鐒︽垨鍙栨秷鏃舵竻鐞嗙洃鍚€?- 鎵╁ぇ鏄熺悆鐨勯€忔槑鎶曟斁鍖哄煙锛岃瘑鍒鐩栧浘褰笅鏂圭殑宸ヤ綔鍖猴紝骞舵樉绀鸿窡闅忛紶鏍囩殑鎶曟斁鎻愮ず銆?- 杩佺Щ鎴愬姛鍚庨€変腑鏂板伐浣滃尯涓殑瀵硅瘽锛涙湭鍛戒腑鍜屾帴鍙ｆ湭鍔犺浇鏃舵槑纭彁绀恒€傝繍琛屼腑鎴栨湁鍚庡彴娲诲姩鐨勪細璇濈敱瀹㈡埛绔拰瀹夸富鎷掔粷杩佺Щ銆?- 鐪熷疄杩愯涓殑 `GET /dsh-super-hub/api/v1/session-claims` 杩斿洖 404锛岃€屽伐浣滃尯鍙婄粡楠屾帴鍙ｅ彲鐢紝琛ㄦ槑褰掑睘鎺ュ彛灏氭湭鍔犺浇銆傛湰娆″涓绘敼鍔ㄩ渶閲嶅惎 DSH锛屽崟鐙埛鏂板鎴风涓嶈兘鍔犺浇缂哄け鐨勫涓昏矾鐢便€?- 瀹屾暣鍥炲綊 120 椤归€氳繃锛屽苟鐢ㄧ嫭绔嬫棤鐣岄潰娴忚鍣ㄥ畬鎴愮湡瀹為紶鏍囨嫋鏀炬祴璇曪紱鏈縼绉讳换浣曠湡瀹炲璇濄€傝繖閲岃皟鏁撮€昏緫褰掑睘锛屼笉淇敼鍘熷璇?cwd 鎴栨惉杩愬巻鍙叉枃浠躲€?
## 0.36.0 大脑记忆审核

- 澶ц剳澧炲姞銆屽緟纭璁板繂銆嶉潰鏉匡紝閫変腑宸ヤ綔鍖哄悗鍙煡鐪嬫湰椤圭洰缁忛獙鍙婃帹鑽愪繚瀛樺埌璇ユ瘝绾х殑缁忛獙銆?- 鏀寔缂栬緫鍐呭銆侀€傜敤鏉′欢銆佸垏鎹繚瀛樼洰鏍囥€佹潵婧愯瘉鎹牳瀵广€佺‘璁ゆ垨鎷掔粷锛屽苟鏌ョ湅澶勭悊璁板綍銆?- 浠诲姟楠屾敹鍚庤嚜鍔ㄧ敓鎴愮粡楠屽€欓€夛紱淇濈暀浠诲姟鍗″拰闈㈡澘鍐呯殑鎵嬪姩鎻愮偧鍏ュ彛銆傛寮忚蹇嗕粎鍦ㄦ槑纭‘璁ゅ悗杩藉姞銆?- 鐩爣璁板繂鐨勫鏍稿揩鐓у湪鍚庡彴鍒锋柊鏃朵繚鎸佷笉鍙橈紝闃叉缂栬緫杩囩▼涓倓鎮勬洿鏂板鏍镐緷鎹紱骞跺彂淇敼銆佺埗绾у彉鍖栧拰鏉ユ簮鐗堟湰鍙樺寲鐢辨湇鍔＄鏍￠獙銆?- 璇存槑瑙?[澶ц剳璁板繂瀹℃牳](EXPERIENCE-REVIEW.md)銆?
## 0.35.0 工作区层级与位置追踪

- 鏄熺悆鏀寔鎷栧埌鍙︿竴鏄熺悆鎴愪负閫昏緫瀛愬伐浣滃尯锛屾嫋鍒颁腑鏋㈡仮澶嶉《灞傦紱璇︽儏澧炲姞鐖跺伐浣滃尯涓嬫媺閫夋嫨涓庢挙閿€銆?- 璇︽儏鏄剧ず褰撳墠璺緞銆佺洰褰曠姸鎬佸拰閲嶆柊瀹氫綅鍏ュ彛銆傜洰褰曠Щ鍔ㄥ悗淇濈暀浠诲姟銆佸巻鍙层€佽蹇嗗拰棰滆壊韬唤銆?- 鍥捐氨涓嶅啀灏嗘繁灞傚伐浣滃尯鍘嬪埌涓夊眰锛涙妧鑳戒笌璁板繂鏀逛负閬靛惊鎸佷箙淇濆瓨鐨勯€昏緫鐖剁骇銆?- 鍏蜂綋鎿嶄綔銆佽嚜鍔ㄦ煡鎵捐寖鍥村強鏃т細璇濋檺鍒惰 [宸ヤ綔鍖鸿韩浠借鏄嶿(WORKSPACE-IDENTITY.md)銆?- 鏈鍦ㄤ复鏃剁洰褰曞拰瀹㈡埛绔嚱鏁颁腑楠岃瘉锛屽彟妫€鏌ヤ簡鍖呭惈鏂板闈㈡澘鐨勬闈㈤瑙堬紱杩愯涓?DSH 鏈噸鍚紝鐜板満鎿嶄綔闇€瑕佸姞杞藉悗鏍搁獙銆?
## 0.34.1 配色修订

- 绉婚櫎鍥涜壊寰幆銆傚満鏅鑹查噰鐢ㄤ笉鍚岃壊鐩革紝骞朵紭鍏堟墿澶ф柊鑹蹭笌宸茬敤鑹蹭箣闂寸殑璺濈銆?- 棰滆壊浠ュ伐浣滃尯璺緞涓洪敭淇濆瓨浜庢祻瑙堝櫒鐨勭嫭绔嬪睍绀洪厤缃紝璋冩暣鍒楄〃椤哄簭銆佷慨鏀瑰埆鍚嶄笉浼氶噸鏂板垎閰嶏紱澧炲姞鍦烘櫙鏃朵繚鐣欏凡鏈夊満鏅壊銆?- 椤跺眰宸ヤ綔鍖虹嫭绔嬫垚鑹诧紱鍚嶇О浠gent銆佹櫤鑳戒綋銆佸姪鎵嬨€佹彃浠跺埗浣滄垨鎻掍欢寮€鍙戠粨灏剧殑宓屽宸ヤ綔鍖鸿涓烘柊鐨勫満鏅竟鐣岋紝鏅€氶」鐩户鎵挎渶杩戝満鏅€傚綋鍓嶆病鏈夋柊澧炰笟鍔＄被鍨嬪瓧娈碉紝涓嶆洿鏀瑰伐浣滃尯鐧昏鍜岃蹇嗙户鎵垮叧绯汇€?- 浣跨敤瀹為檯鐧昏鐨?涓伐浣滃尯鏍稿锛?涓牴宸ヤ綔鍖洪鑹插潎涓嶅悓锛岄」鐩户鎵挎纭紱鍙﹂獙璇佷簡鍏叡姣嶇洰褰曚笅鐨勪袱涓狝gent鍦烘櫙鐙珛鎴愯壊銆?- 閰嶈壊缂撳瓨浠呭奖鍝嶆樉绀猴紝涓嶄慨鏀归」鐩枃浠躲€佷换鍔℃垨璁板繂鏁版嵁銆?
浠ヤ笅涓?.34.0鍘熸湁鐣岄潰鏀瑰姩銆?
淇濈暀鍘熸湁鏄熺悆甯冨眬銆佷换鍔″綊灞炪€佷細璇濊烦杞€佹敼鍚嶅拰杩介棶閫昏緫锛屾敼杩涘ぇ鑴戦〉闈㈢殑鍛堢幇涓庤閲庢搷浣溿€?
- 澧炲姞鏍囬鍖恒€佸伐浣滃尯鏁伴噺鍜岃繍琛屼腑浼氳瘽鏁伴噺姒傝锛屾暟鍊煎彇鑷幇鏈夎鍥炬暟鎹€?- 璋冩暣鐢诲竷缃戠偣銆佽建閬撱€佸厜鏉熴€佹牳蹇冨拰鍗＄墖鐨勫眰娆★紝鍑忓皯绮楅噸杈规锛涘悓涓€鏍瑰伐浣滃尯涓嬬殑瀛愬伐浣滃尯娌跨敤鐩稿悓鑹茬郴銆?- 鎻愰珮鑺傜偣鍐呮枃瀛楀ぇ灏忥紝閫変腑鐘舵€佹洿娓呮櫚锛屼娇鐢ㄥ涓讳富棰樺彉閲忛€傞厤娣辫壊鍜屾祬鑹蹭富棰樸€?- 璇︽儏闈㈡澘缁熶竴鏍囬銆佷俊鎭銆佽緭鍏ユ涓庢寜閽紱鏂板鍏抽棴鎸夐挳銆傚灞忎负璇︽儏棰勭暀绌洪棿锛岄伩鍏嶉伄鎸″浘璋憋紱绐勭獥鍙ｉ噰鐢ㄤ笅鏂硅鎯呭竷灞€銆?- 澧炲姞缂╁皬銆佹斁澶с€佺缉鏀炬瘮渚嬩笌閲嶇疆瑙嗛噹鎸夐挳锛屾部鐢ㄥ師鏈?5%鈥?00%缂╂斁鑼冨洿銆?- 杩介棶杈撳叆鍖轰笌璇︽儏闈㈡澘缁熶竴鏍峰紡锛涚┖宸ヤ綔鍖烘樉绀哄紩瀵笺€?- 淇璇︽儏闈㈡澘婊氬姩鍚屾椂缂╂斁鐢诲竷鐨勯棶棰橈紝骞舵寜瀹為檯SVG灏哄璁＄畻骞崇Щ/缂╂斁锛涗繚鐣欏噺灏戝姩鎬佹晥鏋滅殑绯荤粺鍋忓ソ鏀寔銆?
楠岃瘉鏂瑰紡锛氱洿鎺ユ彁鍙栧疄闄匔SS涓巖enderBrain鍑芥暟锛屼娇鐢ㄨ櫄鏋勫伐浣滃尯鍜屼細璇濇暟鎹敓鎴愰瑙堬紱鍦ㄦ棤鐣岄潰Edge鏍稿1440脳900娣辫壊銆?440脳900娴呰壊銆?60脳900绐勭獥鍙ｄ笌杩介棶鐘舵€併€傞瑙堜笉璇诲彇鐪熷疄浠诲姟鏁版嵁銆?
妗岄潰Computer Use鍘熺敓绠￠亾涓嶅彲鐢紙绯荤粺鎵句笉鍒版寚瀹氭枃浠讹級锛屾湭瀹屾垚杩愯涓璂SH鐨勭幇鍦烘埅鍥惧拰瀹為檯鐐瑰嚮楠岃瘉銆傚凡瀹夎鎻掍欢閫氳繃鐩綍閾炬帴鎸囧悜鏈簮鐮侊紝閲嶆柊鍔犺浇瀹㈡埛绔悗鍔犺浇鏂扮晫闈€€?