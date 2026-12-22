# AGENTS.md — dsh-super-hub

先读 [README.md](README.md) 了解结构,设计背景见 [DESIGN-V2.md](DESIGN-V2.md)。

## 验收
- 改完必须跑 `npm test`(`node --test test/*.test.mjs`)。改 `lib/` 里的哪个模块,就确认对应 `test/*.test.mjs` 通过(如 workspaces、attribution、soft-delete、ingress、http)。
- 改 `lib/schema.sql` 必须同时考虑迁移(旧库如何升级),并加测试。

## 约束
- 会话和任务只有一份规范身份。同一会话在 `registeredWorkspaceId` 与原生工作区身份之间要在这一层归一,不要指望前端去重。
- 删除是软删除:不要物理删除任务/卡片,保持 `soft-delete` 语义和迁移测试通过。
- 工作区归属判断以 `identity.js` / `attribution.js` 为唯一来源,不要在别处按 cwd 前缀另写一套。
- 中文文件读写只用 edit/write 工具,或 `[System.IO.File]` + `UTF8Encoding($false)`;禁止 BOM(宿主 `JSON.parse` 会崩)。
- 只读检查线上状态用 `../../中枢系统/scripts/` 下的脚本;写线上数据的操作先 dry-run 并确认。
- 改动后在 `package.json` 升版本号。
- 前端看板 `dsh-my-taskboard` 的 `client.js` 与另一工程是 junction 同一份文件,只做定点修改,规则见其 AGENTS.md。
