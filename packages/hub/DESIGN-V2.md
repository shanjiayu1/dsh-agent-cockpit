# dsh-super-hub v2 设计定稿：吸收官方 Super-agent 的七条

> 状态：**未安装、未注册**。本目录只是代码与 schema 草稿，`package.json` / `cordis.patch.yml` 未加入任何 profile，
> 也没有动 `dsh-my-taskboard`。所有验证只在 `node --test`（内存库）里跑。
>
> 对照源码：`deepseek-ai/dsh-superagent-prototype`（本地只读副本 `%TEMP%\sa-ref\dsh-superagent-prototype-main`）。
> 只参考判定顺序与字段语义，不复制代码、不引入其依赖（TypeScript / zod / 其 Runtime）。

## 0. 七条总览

| # | 条目 | 官方落点 | 我方落点 | 结论 |
|---|---|---|---|---|
| 1 | 准入控制 | `src/admission.ts` + `core/evals.ts` + `Decision` | `admission_rules` / `evals` / `decisions`；`tasks.decision_id` | 判定顺序照搬，作用域扩到多工作区 |
| 2 | 阶段细分 | `core/stage.ts` `ticketStage()` | `tasks.state` + `waiting_kind` + `lib/stage.js` | 判定顺序照搬，状态名与兜底必须改 |
| 3 | 派工独立 | `core/assignments.ts` + `Assignment` | `assignments` / `assignment_reports` | 实体照搬；claim 语义改为「开派工」 |
| 4 | 报告类型化 | `Report.state` 六值 + `REQUEUES` | `assignment_reports.state` + `completeTask(report)` | 六值与约束照搬，`dropped` 加库级原因约束 |
| 5 | 同会话串行 + 批处理 | `Thread.pending` / 每 2s pass | `threads` / `thread_batches` / `thread_batch_items`；`tasks.thread_key` | 语义照搬，队列落表以便恢复 |
| 6 | 重试上限后显式暴露 | `REQUEUES = 2` → `unavailable` | `retry_count` / `max_retries` / `failure_kind='unavailable'` | 数值照搬，失败面扩到租约过期 |
| 7 | 结构化提问 | 官方无（它用自由文本 followup） | `task_questions`（问题 + 候选项 + 自定义退路） | **必须新增**，这是多工作区场景的本地需求 |

---

## 1. 准入控制：allowlist 定「谁有权发起」，模型只定「接不接单」

### 官方怎么做

- `AdmissionCellSchema`：按 `source` 维护一张三格矩阵 ——
  `listedAddressed / unlistedAddressed / unlistedUnaddressed`，取值 `explicit | inferred | ignore`。
- 候选进入 `Evals`，模型返回 `accept / stop / ignore / unavailable`；
  `stronger()` 保证一批触发里只要有一条 explicit，整批判为 explicit，模型不能把 inferred 升级成 explicit。
- 评估有 deadline；超时重排 `REQUEUES = 2` 次，第 3 次记 `unavailable`，不再无限重排。
- 结论写入 Decision（含 reason code），`DecisionKind = accept | stop | ignore | unavailable | reopen`。

### 我方怎么定

```sql
admission_rules(rule_id, source, actor, scope, scope_ref, addressed, effect, mode, priority, enabled)
  effect: explicit | inferred | ignore
  mode:   off | observe | auto          -- 照搬官方 AcceptMode
evals(eval_id, source, source_ref, actor, strength, admission_rule_id, status,
      delivered_at, deadline_at, paused_at, expired_count, decision_id)
decisions(decision_id, eval_id, source, source_ref, actor, project_id, task_id,
          kind, strength, reason_code, reason_text, admission_rule_id, audit, dismissed, at)
tasks.decision_id / tasks.mandate_strength
```

判定顺序（确定性优先，模型只处理「有权发起但要不要接」）：

1. `source + actor + (project|workspace|global)` 命中 allowlist，按 `priority DESC, rule_id` 取第一条；
2. `effect='ignore'` 或 `mode='off'` → 直接写 `decision(kind='ignore', reason_code='not-admissible')`，**不调用模型**；
3. `effect` 决定 `strength`（explicit / inferred），作为上限；
4. 模型返回 `accept/stop/ignore/unavailable`，`strength` 不得高于第 3 步；
5. `mode='observe'` → 照常评估并记 Decision，但不建卡；
6. 评估超时：`expired_count += 1`；`> 2` → `decision(kind='unavailable', reason_code='eval-timeout')`，
   并在看板「需要我」里显式出现；`<= 2` 才允许重排。

### 照搬 / 改动

- 照搬：三格矩阵的「明确性优先」、`stronger()`、`REQUEUES=2`、deadline 从送达评估会话起算。
- 必须改：官方 allowlist 一 source 一行、单仓库；我们是**多工作区身份**，所以规则多 `scope/scope_ref`
  与 `actor`，且同一 actor 可在 A 项目 explicit、在 B 项目 inferred。
- 必须改：官方 Decision 不落 SQLite（内存仓库）；我们落 `decisions` 表，`audit` 存方向判断与证据，
  这样看板能显示「这条卡是明确要求还是推断出来的」。

---

## 2. 阶段细分：状态是持久事实，阶段是现算展示

### 官方怎么做

```ts
ticketStage(ticket):
  ended → delivery → answer(attention) → review(ready)
  → blocked/failed(且 waitsForPerson) → queued(无派工/pending)
  → idle(report=waiting 或 assignment ended) → working
```

### 我方怎么定

**双层，不把 stage 落库**：

- `tasks.state`：命令准入用的持久生命周期，11 值：
  `blocked / todo / queued / running / idle / review / waiting / failed / done / dropped / cancelled`
- `waiting_kind`：`answer`（待回答）/ `blocked`（执行方报阻塞，等人）。
- `stage`：`lib/stage.js` 现算，`classifyStage()` 按官方同序。

`needs_input` 的四拆：

| v1 | v2 落点 | stage |
|---|---|---|
| 待人回答 | `state='waiting', waiting_kind='answer'` + `task_questions` | `person.answer` |
| 被阻塞 | `state='waiting', waiting_kind='blocked'` | `person.blocked` |
| 失败 | `state='failed'`（`failure_kind=error/unavailable`） | `person.failed` |
| 投递失败 | 任务状态不变；`assignments.delivery_error` | `person.delivery` |
| 两轮之间 | `state='idle'` | `idle` |

注意两个「blocked」不是一回事：

- `state='blocked'`：**串联子卡等父卡**，系统会在父卡 done 时自动入队，不需要人；
- `waiting_kind='blocked'`：**执行方报阻塞**，需要人处理，进「需要我」。

### 照搬 / 改动

- 照搬：判定优先级（ended > delivery > answer > review > blocked/failed > queued > idle > working）。
  顺序不能换，否则「已验收」会被「待回答」盖住。
- 必须改：官方 `waitsForPerson()` 靠「报告后有没有更新的真人消息」判断；我们是持久状态，
  `append` / `answerQuestion` 已把任务改回 `queued`，所以进入 `classifyStage` 时该条件已消解。
- 必须改：`classifyStage` 在没有 Assignment 时回退到 `state + waiting_kind`，
  这是 v1 库与迁移卡（`assignments` 还没接线）的兜底，不是新增业务分支。
- 必须改：并联/串联父树。串联子卡等父卡属于 `working.queued`，不能显示成「被阻塞需要人」。

---

## 3. 派工独立：claim 不再是「改任务」，而是「开一轮 Assignment」

### 官方怎么做

- Ticket 1 : N Assignment；Assignment 持有 `sessionId / state(pending|running|ended) / report`。
- 任务是否结束由 Thread 关闭决定，不由会话生命周期决定；重启后恢复中断的 Assignment。

### 我方怎么定

```sql
assignments(assignment_id, task_id, seq, state, session_id, owner, fence,
            report_state, report_summary, report_at,
            delivery_error, delivery_at, idle_at,
            started_at, ended_at, ended_reason, recovered_from)
UNIQUE(task_id, seq)
assignment_reports(report_id, assignment_id, task_id, state, summary,
                   reason_code, reason_text, question, asked_by, answers, payload, at)
tasks.assignment_session_id   -- DEPRECATED 过渡列，v3 删除
```

- `claim` 的语义变化：`queued → running` 之外，**追加一行 Assignment**（`seq = max+1`），
  把 `sessionId` 写到 Assignment，并同步回填过渡列供看板读。
- 报告/心跳/完成必须同时带 `assignmentId + fence`；旧 Assignment 的迟到报告写不进来。
- 重启恢复：宿主启动时把 `state='running'` 但无心跳的 Assignment 标 `ended(reason='host-restart')`，
  再按 `recovered_from` 开新 Assignment，不覆盖旧记录。
- 任务状态不再被会话结束覆盖：会话结束只 `Assignment.ended` + 任务 `idle`；
  只有 `report(ready)` 才进 `review`。

### 照搬 / 改动

- 照搬：1:N、每轮持有 session、`recovered_from`、报告挂在 Assignment 上。
- 必须改：官方单实例单写者，Assignment 不需要租约栅栏；我们保留 `fence` 快照，
  迟到报告必须 `assignmentId + fence` 双匹配。
- 必须改：官方一个 Thread 一个执行者；我们有 `project_locks` + 多工作区，因此 `claim` 还要过项目锁。
- **冲突点（见 §8）**：看板的 `sessionId` 与三列拖拽映射原本直读 `tasks.assignment_session_id`，
  派工独立后必须改为读「最新 Assignment」。这一步没有定论前，我没有改 `claim` 的写入路径。

---

## 4. 报告类型化：六种报告，`dropped` 必须带原因

### 官方怎么做

`Report.state = progress | waiting | ready | blocked | failed | dropped`；
`dropped` 结束 Ticket；`blocked/failed` 在有更新真人消息时可被重试。

### 我方怎么定

- `POST /tasks/:id/complete` 接受 `report`；v1 的 `outcome=submitted|failed` 作为兼容别名
  （`submitted → ready`，`failed → failed`）。
- 映射：

| report | 任务状态 | 说明 |
|---|---|---|
| `progress` | `idle` | 本轮结束，工作未完成 |
| `waiting` | `idle` | 等下一轮输入 |
| `ready` | `review` | 待验收 |
| `blocked` | `waiting/blocked` | 需要人处理，进「需要我」 |
| `failed` | `failed` | `retry_count+1`，超限 `failure_kind='unavailable'` |
| `dropped` | `dropped` | **必须 `reasonText`**，否则 400 `DROP_REASON_REQUIRED` |

- 库级约束：`CHECK (state <> 'dropped' OR end_reason <> '')`，代码绕过也会被 SQLite 拒绝。
- 报告 append-only 写 `assignment_reports`；`assignments.report_*` 只做最新值冗余。

---

## 5. 同会话串行 + 批处理（新增）

```sql
threads(thread_key PK, source, source_ref, project_id, status, active_eval_id, active_task_id)
thread_batches(batch_id, thread_key, seq, status, project_id, eval_id, task_id)
thread_batch_items(item_id, batch_id, text, actor, source_ref)
tasks.thread_key
```

- `thread_key = <source>:<source_ref>`（或调用方显式给），一条外部会话/群话题就是一条需求线。
- 同一线程同时只允许一个 `evaluating` 评估；期间到达的需求进 `thread_batches(status='queued')`，
  当前评估结束后**整批合并**成一次评估。
- 同一线程同时只允许一个任务处于 `running` 或 `idle`；`claim` 时若冲突返回 **423 `THREAD_BUSY`**
  （`ledger.js` 的 `assertThreadIdle`）。
- 与父子串行的区别与叠加：

| 维度 | 父子串行 | 同线程串行 |
|---|---|---|
| 范围 | 一棵任务树 | 一条需求线（可含多棵树/多批） |
| 谁等谁 | 串联子卡等父卡 done | 后一批需求等前一批评估/执行结束 |
| 解锁方式 | 父卡 verify pass 自动入队 | 前序任务离开 running/idle（review/done/failed/dropped） |
| 叠加 | 子卡仍受父卡约束 | 线程 gate 在 claim 前先判，父子规则照常生效 |

- **不会削弱并联**：并联子卡本来就在同一项目，`project_locks` 已保证同项目单执行；
  thread gate 只是把「同线不并发」显式化，并额外覆盖 `idle`（无项目锁）这段空窗。
  跨项目的并发不受影响（子卡不跨项目）。

---

## 6. 重试上限 + 显式暴露（新增）

- `max_retries` 默认 2（照搬 `REQUEUES`），`retry_count` 在每次**自动回收**时 +1。
- 自动回收点：租约过期（`sweepExpiredLeases` / claim 时发现过期锁）、评估超时。
- `retry_count > max_retries` → `state='failed'`, `failure_kind='unavailable'`, `end_reason='lease-expired'`；
  看板进「需要我」，**不再自动入队**。
- 人工 `enqueue` 视为显式重试：重置 `retry_count/failure_kind/end_reason`，但保留 `last_error`。
- `failed` 报告同样累计；执行方连续失败超限后不会静默重排。

---

## 7. 结构化提问（新增，替代自由文本 needs_input_reason）

```sql
task_questions(question_id, task_id, assignment_id, question, options JSON,
               allow_custom, status open|answered|withdrawn,
               answer_option_id, answer_text, asked_by, answered_by, created_at, answered_at)
tasks.waiting_question_id
```

协议：

- `POST /tasks/:id/request-info`
  ```json
  { "question": "统计口径用哪个？",
    "options": [{ "id": "v1", "label": "只算访视 1" }, { "id": "all", "label": "全部访视" }],
    "allowCustom": true,
    "reason": "缺少口径" }
  ```
  → `state='waiting', waiting_kind='answer'`，释放租约与项目锁，返回 `question`。
- `POST /questions/:id/answer`  `{ "optionId": "v1" }` 或 `{ "answerText": "只算第 3 次访视" }`
  → 校验选项存在/允许自定义 → 写 `requirements` 新版本（`回答「…」：…`）→ `waiting → queued`。
- 约束：选项 1–10 个，`id` 唯一，`label` ≤ 200；`allowCustom` 默认 `true`，
  客户端据此追加「其它/自定义」入口；`allowCustom=false` 时拒绝自由文本。
- 同一任务只保留一个 `open` 问题；再次提问会撤回旧问题；自由文本 `append` 也会撤回未答问题。
- 看板兼容：`hub.tasks[cardId].needsInputReason` 保留为问题摘要（过渡），
  新客户端读 `waiting: { kind, reason, since, question: { id, question, options, allowCustom } }`。

---

## 8. 与现有设计的冲突说明（已确认，按下方映射落地）

**冲突点：`claim` 从「领取任务」变成「开一轮 Assignment」，看板迁移映射要跟着改。**

现状：

- `tasks.assignment_session_id` 是看板 `sessionId` 的唯一来源（`board.js`）；
- `column` 兼容命令（迁移期三列拖拽）原本按 `state + sessionId` 推目标状态；
- `STEP1-CHANGES.md` 的 W5（启动 = enqueue + claim + launch-report）只传 `taskId`。

派工独立后的映射（已落地）：

| 旧语义 | 新语义 |
|---|---|
| claim 写 `tasks.assignment_session_id` | claim 新建 `assignments(seq+1)`，`session_id` 写在该行；过渡列仍回填一次 |
| 看板 `sessionId` 读任务列 | 读最新 Assignment（`latestAssignment`），读不到再回落过渡列 |
| 拖到 doing = 直接置 running？ | `todo/failed → enqueue`；只有 `queued` 才能被 claim，`column` 不直接造 running |
| 拖到 done = 置 done | 仍视为验收通过，但**必须翻译成 `verify(pass)`**；`running/idle` 走 `fromActive`，`column` 不直写状态、不返回 409 |
| 会话结束 = 任务结束 | 会话结束只结束 Assignment；任务进 `idle` 或 `review` |

`column` 兼容命令（**deprecated，仅迁移期使用**）：

```
POST /tasks/:id/column { "column": "todo" | "doing" | "review" | "done", "actor": "user" }
  done   review / running / idle → verify(pass)；running/idle 带 fromActive，本轮派工 ended('verified')
  todo   queued → 退回待办（记 column 事件）；review → verify(reject)；failed → enqueue
  doing  todo / failed → enqueue；queued/running/idle → 无操作
  review 已在本列无操作；其它状态 409 COLUMN_REQUIRES_ACTION（走 verify / request-info）
```

三个已确认点：

1. 看板 `sessionId` 改为读最新 Assignment，同时保留过渡列回填一个版本；
2. `column` 到 `done` 翻译成 `verify(pass)`，保留「拖进完成 = 验收通过」的习惯，
   驳回仍走 `verify(reject)`，「需要补充」仍走 `request-info`；
3. 迁移导入时为每张旧卡补一条 `assignments(seq=1)`，旧 `sessionId` 落到该行。

**迁移映射的一处同步调整**：原稿写「有 session 的 doing 卡 assignment 置 `running`」，
实际全部置 `ended('import')`。原因：这类旧卡导入后的任务状态是 `review`（防重复执行），
`running` 派工会被 `recoverStaleAssignments` 当成宿主重启留下的僵尸轮次清掉；
`session_id` 仍保留在派工行上，看板照样能读到。

---

## 9. 本次已落地的代码与未做项

已改（仅本目录，未安装）：

- `lib/schema.sql`：v2，新增 6 张表、`tasks` 8 个新列；`needs_input` 移除。
- `lib/assignments.js`：`openAssignment/bindAssignmentSession/appendReport/endAssignment/
  recordDeliveryFailure/recoverStaleAssignments`，一轮一 session、fence 快照。
- `lib/reports.js`：六类报告归一化（兼容 `outcome` 别名），`dropped` 无原因 400。
- `lib/admission.js`：allowlist 匹配、`openEval/expireEval`、`recordDecision`、
  `admitCandidate`（超时 `REQUEUES=2` 后 `unavailable`，observe 只记不接单）。
- `lib/ledger.js`：11 态状态机、`REPORT_STATES`/`REPORT_TO_STATE`、结构化提问/回答、
  同线程串行 `THREAD_BUSY`、租约重试上限、`claim/complete/verify` 切 Assignment、
  `moveToColumn` 列适配（deprecated）。
- `lib/stage.js`：官方 `ticketStage` 同序 + 本地兜底。
- `lib/board.js`：新状态列映射、`stage`/`waiting.question` 投影、`sessionId` 读最新派工、
  导入补 `assignments(seq=1)`。
- `lib/http.js`：`report`/`reasonText`/`assignmentId`、`fromActive`、
  `request-info` 结构化参数、`POST /questions/:id/answer`、`POST /tasks/:id/column`。
- `test/v2-state.test.mjs` + `test/assignments.test.mjs` + 既有用例：46 项全通过。

未做（下一步）：

- `lib/reasons.js`（原因码枚举）与 `GET /projects`、`PATCH /tasks/:id/meta`、
  `launch-report`、`bind-session`、`reopen` 的 HTTP 路由；
- 看板客户端接入 `column`（旧三列 UI 一行改动）与第二步 UI 重做；
- 旧看板任何改动、profile、安装与注册。
