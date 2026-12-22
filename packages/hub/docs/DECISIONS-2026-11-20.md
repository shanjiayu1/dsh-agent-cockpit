# 中枢对话决策日志 · 2026-11-20

来源：本对话（Codebuddy 会话，2026-11-19 15:00 ~ 2026-11-20 10:00）
范围：微信入口、归口判定、待确认交互、自动执行、批次冷却

---

## 1. 微信机器人定位

- 机器人只作为中枢的远控入口（输入 + 确认），不再承担聊天 agent。
- 新网关 `lib/weixin-gateway.js` 直接复用 ilink 协议收发，不创建 DSH 会话、不消耗模型。
- dsh-im 的微信账号已停用；网关账号副本在 `~/.dsh/dsh-super-hub/weixin-account.json`，避免 dsh-im 停用即删配置。
  - 来源：本对话「纯净网关」实现；`lib/weixin-gateway.js:CONFIG/OWN_CONFIG_FILE`
- 通知优先走网关 `sendText`，失败回落 `dshIm.send`。
  - 来源：`index.js` `sendImNotificationDetailed`

## 2. 消息方向与批次

- sidecar 的方向字段是 `fromSelf`，不是 `self`；之前漏过滤导致「我发给别人的回复」被当需求。
  - 来源：`dsh-wechat/sidecar/provider_wechat.py:413`（`fromSelf`）
  - 修复：`dsh-wechat/index.js:forwardTick` 同时判 `fromSelf/self`
- 外部消息按会话缓冲，静默 **5 分钟** 合并成一条提交；期间继续发会重置计时。
  - 来源：`dsh-wechat/index.js:forwardTick`（`forwardBuffers` / `cooldownMs`）
  - 中枢侧配置：`meta.ingress_cooldown_ms = 300000`
- 纯应答不建卡：`可以的/好的/收到/谢谢/嗯/哦/没问题`，12 字以内直接忽略。
  - 来源：`index.js:isAcknowledgement`；`lib/ingress.js` 待确认指令解析

## 3. 归口动作

模型可选五种动作：

| 动作 | 含义 | 结果 |
|---|---|---|
| `new` | 新交付 | 新建卡片 |
| `append` | 修改/补充需求 | 追加到已有卡并启动 |
| `ask` | 问进度/要解释 | 投到原卡会话，不改需求版本 |
| `ignore` | 闲聊/确认/无关 | 不建卡 |
| `serial` / `parallel` | 明确依赖 | 新建并建立关系 |

- 判定带同来源最近 6 条消息作为上下文。
  - 来源：`lib/attribution.js:MODEL_SYSTEM`；`index.js` 归口调用处 `recentMessages`
- 历史驳回会压低置信度；已按用户要求清空过驳回记录（两次，共 45 条归口 + 50 条待确认）。
  - 来源：`ingress_attributions.decided_by='rejected'` 清理记录

## 4. 待确认交互

- 待确认一次只展开一条，带编号、类型、脑图层级名、真实磁盘路径。
- 处理完当前一条后才发下一条；期间新增只提示数量。
  - 来源：`index.js:pendingNotifySweep` / `meta.notify_active_pending`
- 编号支持 `1/2/3`、`二`、`第2个`、`确认 2`；`yes` 确认默认；`no` 驳回。
  - 来源：`lib/ingress.js:quickPendingCommand`
- 自由文本回复视为「新方案」，旧待确认标记为被替代，不写入驳回历史。
  - 来源：`lib/ingress.js:supersedeLatestPending`

## 5. 新建工作区选项

- 待确认候选会追加「新建工作区」，位置取最佳候选工作区的上一级；名称取需求前 16 字。
- 信息性消息（含 文件夹/位置/路径/在哪/怎么/为什么）不提议新建。
  - 来源：`lib/workspace-suggest.js`
- 选中后：建目录 → `workspaceRegistry.create` → 同步中枢 → 落卡 → 启动。

## 6. 归档排除

- 卡片会话已归档时，不再进入归口候选、待确认候选和「追加到」匹配。
  - 来源：`lib/archived-sessions.js`（读 `~/.dsh/storages/workspace.json` 的 `archivedSessionIds`）
  - 接入点：`lib/routing-context.js`、`index.js:pendingMessage`、显式追加分支

## 7. 自动执行

- 用户确认落卡或追加后，Host 直接执行，不依赖看板页面。
  - 来源：`lib/launcher.js`
- 流程：`claimTask` → 复用已有会话（`agents.get` / `agents.resume`）或新建 → `agent.followup(需求正文)` → `bindSessionTask` → `launchReport(started)`。
- 启动只发最新一条需求正文，不再带标题，避免会话看起来重新开始。
  - 来源：`lib/launcher.js:buildPrompt`
- 失败自动释放租约，避免卡在 running。
- 看板页面已删除，因此启动不再依赖前端。

## 8. 冷却显示修复

- 存储值 `300000ms` 正确，界面把 `ms/600` 当分钟，显示成 50。
  - 修复：`dsh-my-taskboard/client.js` 改为 `Math.round(ms / 6000) / 10`（3 处）
  - 版本：taskboard 0.37.47

---

## 清理记录

- 删除重复需求：`推广视频` 卡保留 v2，删除 v3/v4
- 取消误建卡：「追加到 视频制作」「可以的」
- 驳回误转：注入上下文（48/50）、乱码记录（56/57）、闲聊（60/62/63）
