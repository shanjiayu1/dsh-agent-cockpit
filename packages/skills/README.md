# dsh-skill-scoped

按工作区作用域提供技能：**技能只在一部分工作区可见，不进全局技能目录。**

## 解决什么问题

DSH 原生的技能发现只有两条路：

1. **全局** `~/.agents/skills` —— 所有会话都看得到，每个会话的上下文里都要带上它的描述；
2. **项目根** `<projectRoot>/.dsh/skills`、`<projectRoot>/.agents/skills` —— 但 `findProjectRoot` **只认 `.git` 且在第一层就停**，你的工作区大多没有 `.git`，等于用不上。

结果就是：想让某技能只给「论文二」用，只能塞进全局，所有工作区都跟着看。

本插件补上第三条路：**放在工作区目录里的 `.scoped-skills`，只有该工作区及其后代看得到。**

## 怎么用

在任意工作区目录下建 `.scoped-skills/`，按标准布局放技能：

```
<工作区>/
  .scoped-skills/
    hpv-ppe-endpoints/
      SKILL.md
      references/
    another-skill/
      SKILL.md
```

也可以放单文件：`.scoped-skills/quick-note.md`（需带 frontmatter）。

SKILL.md 格式与全局技能完全一致：

```markdown
---
name: hpv-ppe-endpoints
description: 整理HPV疫苗临床试验的PPE分析集…
---

正文…
```

## 可见性规则

| 技能放在 | 谁能看到 |
|---|---|
| `论文二/.scoped-skills/` | 论文二 及其所有子工作区（如 `261118问卷开发与应用`） |
| `疫苗临床试验/.scoped-skills/` | 疫苗临床试验、论文一、论文二、论文三… |
| `科研/.scoped-skills/` | 科研下所有工作区 |
| `~/.agents/skills/` | 所有工作区（原生全局，不受本插件影响） |

- **就近优先**：`论文二` 和 `科研` 都有同名技能时，`论文二` 的赢。
- **同级隔离**：`医学分析` 看不到 `疫苗临床试验` 里的技能。
- **祖先隔离**：`科研` 看不到 `疫苗临床试验` 里的技能。

## 与原生机制的关系

**并存，不冲突。**

- 本插件只扫 `.scoped-skills`，原生只扫 `.dsh/skills`、`.agents/skills`，目录名不同 → 不会重复发现同一个技能。
- 全局技能仍然全部可用；本插件只做「多一层按工作区可见的技能」。
- rank 取 150（介于 `project-dsh` 的 100 和 `project-agents` 的 200 之间），作用域技能之间按就近顺序决胜负。

## 注意事项

- **不会让全局目录变小**。要让某个技能从全局消失，得把文件从 `~/.agents/skills` **移走**，放进工作区的 `.scoped-skills`。
- **没有文件监听**。扫描结果缓存 2 秒；改完 SKILL.md 最多 2 秒后生效，不用重启。
- **不依赖中枢**。可见性纯按文件系统目录判定，中枢禁用也能用。

## 踩过的坑

### candidate 必须带 `provider`，且要等于注册名

宿主的 `validateCandidate` 对 `list()` 返回的每个 candidate 都做完整校验，其中两条容易漏：

```js
if (typeof candidate.provider !== "string") throw new TypeError(... "non-string provider")
if (candidate.provider !== providerName) throw new Error(... "for provider ...")
```

`providerName` 就是 `registerProvider` 时 provider 自报的 `name`（这里是 `skill-scoped`）。

**只给 `get()` 的返回值加 `provider` 是不够的**——`list()` 的 candidate 一样要加。漏了会怎样：

```
skill provider "skill-scoped" returned skill "motion-showreel" with a non-string provider
```

整个技能目录请求直接失败，表现为**该工作区下任何会话一开轮就 turn/end error**，一轮 0.1 秒就结束，什么都干不了。

`test/contract.mjs` 就是为这条补的回归护栏：它逐字复刻宿主的 `validateCandidate` / `validateDefinition`，并额外验证「篡改 provider 后必须被拒」，确保这条断言真的在起作用。

## 自测

```bash
node test/selftest.mjs     # 30 项：作用域隔离、就近覆盖、frontmatter 边界
node test/integration.mjs  # 17 项：候选与正文形状
node test/apply.mjs        # 13 项：apply() 注册与 dispose
node test/contract.mjs     # 21 项：宿主 validateCandidate/validateDefinition 逐条对齐
```
