# dsh-super-hub

个人超级 AI 中枢:任务库 + 准入评估 + 派工/报告 + 旧看板迁移适配。Node >= 22.5,ESM,SQLite。

## 目录

| 路径 | 内容 |
|---|---|
| `index.js` | 插件入口与组装 |
| `lib/` | 业务模块:`ledger`(任务库)、`workspaces`、`identity`、`attribution`(归属)、`admission`(准入)、`execution-leases`、`ingress`、`http`、`board`、`experience`、`memory-links`、`launcher`;`schema.sql` 为库结构 |
| `scripts/` | `init-db`、`install`、`import-dry-run` 等 |
| `test/` | `node --test` 测试 |
| `docs/` | 决策记录 |
| `DESIGN-V2.md` | v2 设计定稿(准入、阶段、派工、报告、串行批处理、重试、结构化提问) |

## 常用命令

```bash
npm test            # node --test test/*.test.mjs
npm run init-db
npm run install-profile
```

HTTP 接口前缀:`/dsh-super-hub/api/v1/`(如 `/workspaces`)。
