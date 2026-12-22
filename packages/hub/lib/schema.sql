-- dsh-super-hub 任务库 schema v2
-- 单文件 SQLite，由中枢宿主进程独占写入；看板、调度器、会话适配器一律走命令接口。
-- 时间戳统一为 Unix 毫秒（INTEGER），与 DSH 看板现有 createdAt/history.at 一致。
--
-- v2 相对 v1 的改动（对应「吸收官方 Super-agent 四条」）：
--   1. 准入控制：admission_rules（确定性 allowlist）+ evals + decisions；
--      tasks.decision_id / mandate_strength 记录授权的明确性（explicit | inferred）。
--   2. 阶段细分：tasks.state 用 waiting 取代 needs_input，waiting_kind 区分
--      answer（待回答）/ blocked（被阻塞）；新增 idle（两轮之间空闲）与 dropped。
--   3. 派工独立：assignments + assignment_reports，claim 由「改任务」变为「开派工」；
--      tasks.assignment_session_id 降级为过渡列（v3 删除）。
--   4. 报告类型化：assignment_reports.state 六值；dropped 必须带原因（库级 CHECK）。
--   5. 同会话串行 + 批处理：threads / thread_batches / thread_batch_items；
--      tasks.thread_key 把同一需求线绑在一起。
--   6. 重试上限：tasks.retry_count / max_retries / failure_kind；
--      超限落 failed + unavailable，进「需要我」，不再自动重排。
--   7. 结构化提问：task_questions（问题 + 候选项 + 自定义退路），
--      取代 v1 的自由文本 needs_input_reason。
--
-- 注意：当前插件未安装、未注册，库中无存量数据，因此不做原地 ALTER；
-- 若将来已有 v1 库，必须先导出再重建，不能靠 IF NOT EXISTS 静默跳过。

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO meta(key, value) VALUES ('schema_version', '2');
INSERT OR IGNORE INTO meta(key, value) VALUES ('epoch', '0');
INSERT OR IGNORE INTO meta(key, value) VALUES ('legacy_import_done', '0');
-- 外部渠道消息合并的静默冷却（毫秒），默认 5 分钟；可在看板「来源」页签里改。
INSERT OR IGNORE INTO meta(key, value) VALUES ('ingress_cooldown_ms', '300000');

-- ---------------------------------------------------------------- 身份映射
-- project_id 是中枢生成的一次性稳定 ID；workspace_id 是宿主 uuid，可因
-- 「删工作区再添加」而变化，因此不做业务主键。
CREATE TABLE IF NOT EXISTS projects (
  project_id          TEXT PRIMARY KEY,
  workspace_id        TEXT NOT NULL UNIQUE,
  parent_workspace_id TEXT,
  root_path           TEXT NOT NULL,
  path_hash           TEXT NOT NULL,              -- sha1(root_path) 前 12 位
  remote_key          TEXT,                       -- normalizeRemoteUrl 的结果
  remote_hash         TEXT,                       -- sha1(remote_key) 前 12 位
  memory_rule         TEXT NOT NULL,              -- path-sha1 | remote-sha1
  memory_dir_name     TEXT NOT NULL,              -- ~/.dsh/memories/projects/<此名>
  title               TEXT NOT NULL DEFAULT '',   -- 工作区标题，仅用于需求归属匹配
  state               TEXT NOT NULL DEFAULT 'active'
                      CHECK (state IN ('active', 'pending', 'retired')),
  registration_key    TEXT UNIQUE,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_path_hash  ON projects(path_hash);
CREATE INDEX IF NOT EXISTS idx_projects_memory_dir ON projects(memory_dir_name);

-- Stable plugin-owned workspace identity. Native registry IDs may change on relocation.
CREATE TABLE IF NOT EXISTS workspace_nodes (
  workspace_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(project_id),
  native_id TEXT NOT NULL,
  native_ids TEXT NOT NULL DEFAULT '[]',
  title TEXT NOT NULL,
  path TEXT NOT NULL,
  previous_paths TEXT NOT NULL DEFAULT '[]',
  memory_dir_name TEXT NOT NULL,
  parent_id TEXT,
  parent_mode TEXT NOT NULL DEFAULT 'auto',
  status TEXT NOT NULL DEFAULT 'available',
  candidate_path TEXT,
  file_id TEXT,
  session_ids TEXT NOT NULL DEFAULT '[]',
  stale_session_ids TEXT NOT NULL DEFAULT '[]',
  revision INTEGER NOT NULL DEFAULT 1,
  path_version INTEGER NOT NULL DEFAULT 1,
  notice TEXT NOT NULL DEFAULT '',
  -- 工作区身份卡（2026-11-24）：一句话职责说明，每轮注入该工作区的会话。
  -- 与 KEY 的分工：KEY = 累积事实（决策/踩坑/架构），identity = 稳定职责边界
  -- （管哪个目录、交付什么、不做哪些事）。混进 KEY 会让长期记忆变岗位说明书。
  identity TEXT NOT NULL DEFAULT '',
 -- 默认对话权限（2026-11-25）：这个工作区开新会话时套用的 permission 预设。
 -- 空 = 跟随母工作区（沿 parent_id 往上找，直到有值的祖先）；
 -- 非空取 read-only / workspace-write / danger-full-access。
 -- 只是给看板和启动器读的默认值，真正的执行由沙箱服务负责。
 default_permission TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS workspace_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  at INTEGER NOT NULL
);

-- Experience extraction is a durable queue; only explicit review writes KEY.md.
-- scope 区分两种提炼来源：
--   task      一个已验收的任务（自动触发或手动重试）
--   workspace 用户在大脑页右键某个工作区，提炼它和它整棵子树的记忆
-- 工作区维度没有 task_id，所以 task_id 必须可空；SQLite 里多个 NULL 不互斥，
-- UNIQUE(task_id,requirement_version) 对工作区任务自然不生效（去重在 enqueueWorkspace 里做）。
CREATE TABLE IF NOT EXISTS experience_jobs (
  job_id TEXT PRIMARY KEY,
  scope TEXT NOT NULL DEFAULT 'task',
  task_id TEXT REFERENCES tasks(task_id),
  workspace_id TEXT NOT NULL DEFAULT '',
  requirement_version INTEGER NOT NULL DEFAULT 0,
  trigger TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued',
  input TEXT NOT NULL DEFAULT '{}',
  output TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(task_id,requirement_version)
);
CREATE TABLE IF NOT EXISTS experience_proposals (
  proposal_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES experience_jobs(job_id),
  source_workspace_id TEXT NOT NULL,
  target_workspace_id TEXT NOT NULL,
  content TEXT NOT NULL,
  applicability TEXT NOT NULL,
  reason TEXT NOT NULL,
  assessment TEXT NOT NULL DEFAULT '{}',
  evidence TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  revision INTEGER NOT NULL DEFAULT 1,
  review TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 身份变更历史：workspace 重注册、目录移动、手工重绑都追加一行，永不覆盖。
CREATE TABLE IF NOT EXISTS project_bindings (
  binding_id      TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(project_id),
  workspace_id    TEXT NOT NULL,
  root_path       TEXT NOT NULL,
  path_hash       TEXT NOT NULL,
  memory_dir_name TEXT NOT NULL,
  reason          TEXT NOT NULL,   -- register | workspace-reregister | path-change | manual
  note            TEXT NOT NULL DEFAULT '',
  created_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bindings_project ON project_bindings(project_id, created_at);

-- 用户确认过的项目别名（“数据分析”“示例项目B”等），用于需求归属匹配与误判纠正。
CREATE TABLE IF NOT EXISTS project_aliases (
  alias       TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(project_id),
  created_by  TEXT NOT NULL DEFAULT 'user',
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_aliases_project ON project_aliases(project_id);

-- ---------------------------------------------------------------- 1. 准入控制
-- 确定性 allowlist：回答「谁有权发起」，不经过模型。
-- 官方是「每个 source 一行三格矩阵（listed/unlisted × addressed）」；我们多工作区身份，
-- 因此增加 scope/scope_ref，允许某个 actor 只对某个项目或工作区有权发起。
-- effect：
--   explicit  该 actor 的提交直接算明确要求；
--   inferred  只能算候选，仍需评估后才接单；
--   ignore    直接忽略，连模型都不调用。
-- mode 照搬官方 AcceptMode：off 不接收；observe 照常评估并记 Decision 但不建卡；auto 正常接单。
CREATE TABLE IF NOT EXISTS admission_rules (
  rule_id     TEXT PRIMARY KEY,
  source      TEXT NOT NULL,                    -- direct | wechat | import | followup
  actor       TEXT NOT NULL,                    -- user | wechat:<wxid> | system | *
  scope       TEXT NOT NULL DEFAULT 'global'
              CHECK (scope IN ('global', 'project', 'workspace')),
  scope_ref   TEXT NOT NULL DEFAULT '',         -- project_id / workspace_id；global 用空串
  addressed   INTEGER NOT NULL DEFAULT 0        -- 是否必须点名中枢才能发起
              CHECK (addressed IN (0, 1)),
  effect      TEXT NOT NULL CHECK (effect IN ('explicit', 'inferred', 'ignore')),
  mode        TEXT NOT NULL DEFAULT 'auto' CHECK (mode IN ('off', 'observe', 'auto')),
  priority    INTEGER NOT NULL DEFAULT 0,       -- 数字大者优先；同优先级按 rule_id 稳定排序
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  note        TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (source, actor, scope, scope_ref, addressed)
);

CREATE INDEX IF NOT EXISTS idx_admission_lookup ON admission_rules(source, enabled, priority DESC);

-- 评估：一条外部消息（未来一批）进入模型前的排队与超时状态。
-- 照搬官方：deadline 从「候选送达评估会话」开始计；超时重排 REQUEUES=2 次，
-- 第 3 次仍超时记 unavailable，而不是无限重排。
CREATE TABLE IF NOT EXISTS evals (
  eval_id           TEXT PRIMARY KEY,
  source            TEXT NOT NULL,
  source_ref        TEXT NOT NULL,              -- 线程/会话稳定 key
  actor             TEXT NOT NULL,
  strength          TEXT NOT NULL CHECK (strength IN ('explicit', 'inferred')),
  admission_rule_id TEXT REFERENCES admission_rules(rule_id),
  project_id        TEXT REFERENCES projects(project_id),
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'delivered', 'finished')),
  payload           TEXT NOT NULL DEFAULT '{}', -- 待评估文本等，代码侧限制体积
  delivered_at      INTEGER,
  deadline_at       INTEGER,                    -- delivered_at + evalTimeoutMs
  paused_at         INTEGER,                    -- 处理暂停时顺延 deadline
  expired_count     INTEGER NOT NULL DEFAULT 0,
  decision_id       TEXT REFERENCES decisions(decision_id),
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_evals_status ON evals(status, deadline_at);

-- 决策：一次评估的结论，或 allowlist 直接给出的结论（此时 eval_id 为空）。
-- strength 是授权强度，模型不能把 inferred 升级成 explicit（照搬官方 stronger）。
CREATE TABLE IF NOT EXISTS decisions (
  decision_id       TEXT PRIMARY KEY,
  eval_id           TEXT REFERENCES evals(eval_id),
  source            TEXT NOT NULL,
  source_ref        TEXT,
  actor             TEXT NOT NULL,
  project_id        TEXT REFERENCES projects(project_id),
  task_id           TEXT REFERENCES tasks(task_id),
  kind              TEXT NOT NULL
                    CHECK (kind IN ('accept', 'stop', 'ignore', 'unavailable', 'reopen')),
  strength          TEXT NOT NULL CHECK (strength IN ('explicit', 'inferred')),
  reason_code       TEXT NOT NULL,              -- 官方 REASONS 的 code；见 lib/reasons.js
  reason_text       TEXT NOT NULL DEFAULT '',
  admission_rule_id TEXT REFERENCES admission_rules(rule_id),
  audit             TEXT NOT NULL DEFAULT '{}', -- 方向判断/证据/模型原话，代码侧限制体积
  dismissed         INTEGER NOT NULL DEFAULT 0 CHECK (dismissed IN (0, 1)),
  at                INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_decisions_at ON decisions(at DESC);
CREATE INDEX IF NOT EXISTS idx_decisions_task ON decisions(task_id);

-- ---------------------------------------------------------------- 5. 同会话串行 + 批处理
-- 一条「需求线」= 同一来源的同一条会话/issue/群话题。官方叫 Thread，我们沿用。
-- status 表达该线此刻在做什么：
--   idle       无评估、无执行
--   evaluating 有且只有一个评估在跑；期间到达的需求进入 thread_batches（queued）
--   executing  有且只有一个任务在执行/空闲等待下一轮（running 或 idle）
-- 与父子任务串行的区别：
--   父子串行是「同一任务树内，子等父」；thread 串行是「同一条会话内，后一条需求等前一批」。
--   两者可叠加：同一线程内既可能有多轮批次，也可能批次内建串/并联子树。
--   已由 project_locks 保证同项目单执行，因此 thread 串行主要补的是评估串行与
--   「上一任务 idle 时不允许同线再开一轮」这两点。
CREATE TABLE IF NOT EXISTS threads (
  thread_key    TEXT PRIMARY KEY,          -- 稳定 key：<source>:<source_ref>（或调用方显式给）
  source        TEXT NOT NULL,
  source_ref    TEXT NOT NULL,
  project_id    TEXT REFERENCES projects(project_id),
  status        TEXT NOT NULL DEFAULT 'idle'
                CHECK (status IN ('idle', 'evaluating', 'executing', 'ended')),
  active_eval_id TEXT REFERENCES evals(eval_id),
  active_task_id TEXT REFERENCES tasks(task_id),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_threads_status ON threads(status, updated_at);

-- 评估批次：同线程在 evaluating/executing 期间到达的需求先排队，一次评估消费一批。
-- 官方把队列放在 Thread.pending 数组；我们落表，便于审计和崩溃恢复。
CREATE TABLE IF NOT EXISTS thread_batches (
  batch_id    TEXT PRIMARY KEY,
  thread_key  TEXT NOT NULL REFERENCES threads(thread_key),
  seq         INTEGER NOT NULL,             -- 线程内递增
  status      TEXT NOT NULL DEFAULT 'queued'
              CHECK (status IN ('queued', 'evaluating', 'accepted', 'ignored', 'unavailable')),
  project_id  TEXT REFERENCES projects(project_id),
  eval_id     TEXT REFERENCES evals(eval_id),
  task_id     TEXT REFERENCES tasks(task_id),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (thread_key, seq)
);

CREATE INDEX IF NOT EXISTS idx_batches_thread ON thread_batches(thread_key, seq);

-- 批次内的单条需求。评估时整批合并成一段上下文交给模型。
CREATE TABLE IF NOT EXISTS thread_batch_items (
  item_id     TEXT PRIMARY KEY,
  batch_id    TEXT NOT NULL REFERENCES thread_batches(batch_id),
  text        TEXT NOT NULL,
  actor       TEXT NOT NULL,
  source_ref  TEXT,
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_batch_items ON thread_batch_items(batch_id, created_at);


-- ---------------------------------------------------------------- 任务与状态
CREATE TABLE IF NOT EXISTS tasks (
  task_id               TEXT PRIMARY KEY,
  legacy_card_id        TEXT UNIQUE,             -- 迁移期保留看板原卡 id
  project_id            TEXT NOT NULL REFERENCES projects(project_id),
  workspace_id          TEXT NOT NULL,
  parent_task_id        TEXT REFERENCES tasks(task_id),  -- 串/并联的父卡；根卡为 NULL
  relation              TEXT NOT NULL DEFAULT 'root'
                        CHECK (relation IN ('root', 'serial', 'parallel')),
  source                TEXT NOT NULL DEFAULT 'direct'
                        CHECK (source IN ('direct', 'wechat', 'import', 'followup')),
  source_ref            TEXT,
  -- 具体来源渠道 key（direct / wechat / wecom / 自定义）。source 受 CHECK 约束只表达
  -- 入库类别，渠道身份放这里，新旧库都通过 db.js 的 ADD COLUMN 补齐。
  channel               TEXT NOT NULL DEFAULT '',
  thread_key            TEXT REFERENCES threads(thread_key),  -- 需求线；NULL = 未归线，不参与同线串行
  title                 TEXT NOT NULL,
  note                  TEXT NOT NULL DEFAULT '',
  -- 授权来源：由哪次 Decision 接单；explicit/inferred 是它的明确性快照。
  decision_id           TEXT REFERENCES decisions(decision_id),
  mandate_strength      TEXT CHECK (mandate_strength IN ('explicit', 'inferred')),
  -- 四态模型（2026-11-22 定稿）：只有 todo / queued / running / done。
  -- 验收（review）、两轮之间（idle）、等人（waiting）、失败（failed）、
  -- 串联阻塞（blocked）、放弃（dropped）与终止（cancelled）全部取消。
  state                 TEXT NOT NULL
                        CHECK (state IN ('todo', 'queued', 'running', 'done')),
  waiting_kind          TEXT CHECK (waiting_kind IN ('answer', 'blocked')),
  waiting_reason        TEXT,
  waiting_since         INTEGER,
  waiting_question_id   TEXT REFERENCES task_questions(question_id),  -- 有待回答问题时指向该问题
  end_reason            TEXT,                    -- 终止（stopped）、阻塞/失败等事实标记
  retry_count           INTEGER NOT NULL DEFAULT 0,   -- 自动重排/重试次数
  max_retries           INTEGER NOT NULL DEFAULT 2,   -- 照搬官方 REQUEUES=2
  failure_kind          TEXT CHECK (failure_kind IN ('error', 'unavailable')),
  last_error            TEXT,
  priority              INTEGER NOT NULL DEFAULT 0,
  schedule_at           INTEGER NOT NULL DEFAULT 0,   -- 0 = 立即可调度
  requirement_version   INTEGER NOT NULL DEFAULT 1,
  revision              INTEGER NOT NULL DEFAULT 1,   -- 乐观并发令牌，每次变更 +1
  fence                 INTEGER NOT NULL DEFAULT 0,   -- 租约栅栏，每次开派工 +1
  lease_owner           TEXT,
  lease_expires_at      INTEGER,
  -- DEPRECATED 过渡列：v1 把会话直接挂在任务上；派工独立后以 assignments.session_id 为准。
  -- 保留只是为了 legacy3 投影与迁移期回填，v3 删除。
  assignment_session_id TEXT,
  -- 旧看板迁移期：列内排序与卡片展示配置（mode/acpAgent/model*/launch*/fork*）。
  -- 两者都只服务投影，不参与调度判断；v3 由客户端原生字段取代。
  board_order           REAL NOT NULL DEFAULT 0,
  card_meta             TEXT NOT NULL DEFAULT '{}',
  -- 软删除（2026-12-03）：删除一张卡不再是「各端各自记一笔不再显示」，
  -- 而是把删除时刻写进任务本身。0 = 没删；>0 = 删除时刻（Unix 毫秒）。
  -- 为什么必须落在任务上：以前删除只写 meta.dismissed_cards，中枢自己
  -- （定时扫描、claim、看板投影）完全不认这张表，只认 end_reason='stopped'。
  -- 于是「删干净」依赖每个端都自觉先 /cancel 再隐藏，手机端就漏了 /cancel；
  -- 任何一个新端漏一处，删掉的卡就会到点真的启动。
  -- 复活规则沿用原语义：deleted_at >= 这张卡最近一次启动时刻（launchedAt）
  -- 才算「删了还藏着」，重新跑过就自己回来。
  deleted_at            INTEGER NOT NULL DEFAULT 0,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL,
  -- waiting_kind 只在状态确实是 waiting 时才有值；四态下它恒为 NULL，
  -- 保留约束是为了旧库迁移期的写入安全。
  CHECK (waiting_kind IS NULL OR waiting_kind <> 'answer' OR waiting_question_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_tasks_queue   ON tasks(state, priority DESC, schedule_at, created_at);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id, state);
CREATE INDEX IF NOT EXISTS idx_tasks_thread  ON tasks(thread_key, state);
CREATE INDEX IF NOT EXISTS idx_tasks_parent  ON tasks(parent_task_id, relation);
-- 软删除列上的索引：定时扫描和看板投影都要按 deleted_at=0 过滤。
CREATE INDEX IF NOT EXISTS idx_tasks_deleted ON tasks(deleted_at);

-- ---------------------------------------------------------------- 3. 派工独立
-- 同一任务可以有多轮 Assignment（第一次执行、补需求后重跑、宿主重启后恢复）。
-- 每轮各自持有 session 与状态；任务状态不再被会话生命周期覆盖。
-- fence 是该轮开派工时 tasks.fence 的快照，迟到报告必须两者都匹配。
CREATE TABLE IF NOT EXISTS assignments (
  assignment_id  TEXT PRIMARY KEY,
  task_id        TEXT NOT NULL REFERENCES tasks(task_id),
  seq            INTEGER NOT NULL,               -- 任务内递增，从 1 开始
  state          TEXT NOT NULL DEFAULT 'pending'
                 CHECK (state IN ('pending', 'running', 'ended')),
  session_id     TEXT,
  owner          TEXT,
  fence          INTEGER NOT NULL,
  requirement_version INTEGER NOT NULL DEFAULT 1,
  acknowledged_requirement_version INTEGER NOT NULL DEFAULT 1,
  input_accepted_at INTEGER,
  report_state   TEXT CHECK (report_state IN ('progress', 'waiting', 'ready', 'blocked', 'failed', 'dropped')),
  report_summary TEXT NOT NULL DEFAULT '',
  report_at      INTEGER,
  delivery_error TEXT,                           -- 最近一次投递失败，成功投递后清空
  delivery_at    INTEGER,
  idle_at        INTEGER,                        -- 最近一次「本轮回合结束、暂无待办」
  started_at     INTEGER,
  ended_at       INTEGER,
  ended_reason   TEXT,
  recovered_from TEXT REFERENCES assignments(assignment_id),  -- 宿主重启恢复
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  UNIQUE (task_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_assignments_task    ON assignments(task_id, seq);
CREATE INDEX IF NOT EXISTS idx_assignments_session ON assignments(session_id);

-- Receipt of an existing-session user message; deliberately owns no lease.
CREATE TABLE IF NOT EXISTS task_input_deliveries (
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  requirement_version INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  request_id TEXT NOT NULL DEFAULT '',
  accepted_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, requirement_version, session_id),
  FOREIGN KEY (task_id,requirement_version) REFERENCES requirements(task_id,version)
);

-- Passive host evidence for one exact execution round; contains no chat text.
CREATE TABLE IF NOT EXISTS execution_observations (
  assignment_id TEXT PRIMARY KEY REFERENCES assignments(assignment_id),
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  fence INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  cursor INTEGER,
  idle_since INTEGER,
  observed_at INTEGER NOT NULL
);

-- 4. 报告类型化：append-only；assignments 上的 report_* 是最新一份的冗余投影。
-- dropped 必须带原因，用库级 CHECK 保证，避免「无限重排/无声丢弃」。
CREATE TABLE IF NOT EXISTS assignment_reports (
  report_id     TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES assignments(assignment_id),
  task_id       TEXT NOT NULL REFERENCES tasks(task_id),
  state         TEXT NOT NULL
                CHECK (state IN ('progress', 'waiting', 'ready', 'blocked', 'failed', 'dropped')),
  summary       TEXT NOT NULL DEFAULT '',
  reason_code   TEXT,
  reason_text   TEXT NOT NULL DEFAULT '',
  question      TEXT,                            -- 开放问题；ready 时不得同时有
  asked_by      TEXT,
  answers       TEXT,
  payload       TEXT NOT NULL DEFAULT '{}',      -- evidence / artifacts，代码侧限制体积
  at            INTEGER NOT NULL,
  CHECK (state <> 'dropped' OR (reason_code IS NOT NULL AND reason_code <> '' OR reason_text <> ''))
);

CREATE INDEX IF NOT EXISTS idx_reports_assignment ON assignment_reports(assignment_id, at);

-- ---------------------------------------------------------------- 7. 结构化提问
-- 「需要人回答」不再是自由文本：每个问题带候选项，并默认允许「其它/自定义」。
-- options 是 JSON 数组：[{ "id": "a", "label": "只统计访视 1" }, ...]
--   代码侧限制：1–10 项，id 唯一，label ≤ 200 字；allow_custom=1 时客户端追加「其它」。
-- 选定后：写 answer_option_id/answer_text → status='answered' → 追加一版需求 → 任务回到 queued。
-- 一条任务同一时刻最多一个 open 问题（由 waiting_question_id 与代码共同保证）。
CREATE TABLE IF NOT EXISTS task_questions (
  question_id      TEXT PRIMARY KEY,
  task_id          TEXT NOT NULL REFERENCES tasks(task_id),
  assignment_id    TEXT REFERENCES assignments(assignment_id),
  question         TEXT NOT NULL,
  options          TEXT NOT NULL DEFAULT '[]',
  allow_custom     INTEGER NOT NULL DEFAULT 1 CHECK (allow_custom IN (0, 1)),
  status           TEXT NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open', 'answered', 'withdrawn')),
  answer_option_id TEXT,
  answer_text      TEXT,
  asked_by         TEXT NOT NULL DEFAULT 'system',
  answered_by      TEXT,
  created_at       INTEGER NOT NULL,
  answered_at      INTEGER,
  CHECK (status <> 'answered' OR answer_option_id IS NOT NULL OR (answer_text IS NOT NULL AND answer_text <> ''))
);

CREATE INDEX IF NOT EXISTS idx_questions_task ON task_questions(task_id, status);


-- 需求版本：append 只追加新版本，不改写历史版本。
CREATE TABLE IF NOT EXISTS requirements (
  task_id    TEXT NOT NULL REFERENCES tasks(task_id),
  version    INTEGER NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('initial', 'followup')),
  text       TEXT NOT NULL,
  source_ref TEXT,
  event_id   TEXT,
  -- 旧看板 history[].error 的迁移落点：/tasks/:id/requirements/:rid/error 只写这里。
  error      TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, version)
);

-- 追加式事实流：任务当前状态可由 tasks 直接读，事件流用于审计、恢复与看板历史。
CREATE TABLE IF NOT EXISTS task_events (
  seq                 INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id            TEXT NOT NULL UNIQUE,
  task_id             TEXT NOT NULL,
  kind                TEXT NOT NULL,   -- create|enqueue|claim|heartbeat|append|report|verify|release|fail|cancel|drop|lease_expired|import
  actor               TEXT NOT NULL,
  requirement_version INTEGER,
  revision_before     INTEGER NOT NULL,
  revision_after      INTEGER NOT NULL,
  payload             TEXT NOT NULL DEFAULT '{}',
  at                  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_task ON task_events(task_id, seq);

-- 项目级执行锁：第一版同一项目同时只允许一个 running 任务。
CREATE TABLE IF NOT EXISTS project_locks (
  project_id  TEXT PRIMARY KEY REFERENCES projects(project_id),
  task_id     TEXT NOT NULL,
  owner       TEXT NOT NULL,
  fence       INTEGER NOT NULL,
  acquired_at INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);

-- 命令幂等：同一 idempotency_key + 同一请求体只生效一次，重放返回原响应。
CREATE TABLE IF NOT EXISTS idempotency (
  key          TEXT PRIMARY KEY,
  command      TEXT NOT NULL,
  task_id      TEXT,
  request_hash TEXT NOT NULL,
  response     TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);

-- 需求入口回执：同一来源的同一条外部消息只入账一次（微信入口将来复用）。
CREATE TABLE IF NOT EXISTS ingress_receipts (
  source       TEXT NOT NULL,
  external_id  TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  task_id      TEXT,
  sender       TEXT NOT NULL DEFAULT '',
  -- 由消息合并而来时记批次 id，可回查 thread_batch_items 里的每条原文。
  batch_id     TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (source, external_id)
);

-- 来源登记：渠道 key → 展示名。外部渠道首次投递时自动登记（见 lib/sources.js），
-- 内置渠道随建库写入；看板据此把 channel 显示成中文名。
CREATE TABLE IF NOT EXISTS sources (
  source_key TEXT PRIMARY KEY,
  label      TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'external'
             CHECK (kind IN ('local', 'external')),
  enabled    INTEGER NOT NULL DEFAULT 1,
  -- 建卡模式：confirm 一律先进待确认队列；auto 仅高置信直接落卡。
  -- 默认 confirm（保守），旧库由 db.js 的 ADD COLUMN 补齐。
  create_mode TEXT NOT NULL DEFAULT 'confirm'
             CHECK (create_mode IN ('auto', 'confirm')),
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO sources(source_key, label, kind, enabled, create_mode, created_at, updated_at) VALUES
  -- 本机看板有人在，沿用原有行为：判得准直接落卡。
  ('direct', '本机看板', 'local',    1, 'auto',    0, 0),
  -- 外部渠道默认保守：一律先进待确认队列。
  ('wechat', '微信',     'external', 1, 'confirm', 0, 0),
  ('wecom',  '企业微信', 'external', 1, 'confirm', 0, 0),
  ('other',  '其他渠道', 'external', 1, 'confirm', 0, 0);

-- 旧库补列后 direct 会落到列默认值 confirm；updated_at 仍为 0 说明用户没动过，
-- 这里把它归位成原有行为，用户改过（updated_at > 0）的不覆盖。
UPDATE sources SET create_mode = 'auto' WHERE source_key = 'direct' AND updated_at = 0;

-- 待确认队列：异步渠道没人守着界面，不能只靠浮层提示。
-- 每条记录保留原文、来源、候选与置信度；确认落卡或驳回后仍在表里留痕。
CREATE TABLE IF NOT EXISTS ingress_pending (
  pending_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  source       TEXT NOT NULL,
  external_id  TEXT NOT NULL DEFAULT '',   -- 外部消息 id，空串表示无去重键
  request_hash TEXT NOT NULL DEFAULT '',
  text         TEXT NOT NULL,
  command_json TEXT NOT NULL DEFAULT '{}',
  sender       TEXT NOT NULL DEFAULT '',
  candidates   TEXT NOT NULL DEFAULT '[]', -- JSON: [{projectId, workspaceId, title, rootPath, score}]
  reason       TEXT NOT NULL DEFAULT 'confirm'
               CHECK (reason IN ('confirm', 'low-confidence', 'no-project')),
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'resolved', 'rejected')),
  task_id      TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  resolved_at  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_pending_status ON ingress_pending(status, created_at DESC);
-- 同一外部消息只攒一条（空 external_id 不参与去重）。
CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_dedupe
  ON ingress_pending(source, external_id) WHERE external_id <> '';

-- 技能绑定：工作区一组有序 skill（position 即优先级），卡片（任务）可覆盖。
-- scope_key：global 为 ''，workspace 为小写归一化路径，task 为 task_id。
-- 工作区按路径存，祖先链因此可以直接做前缀比较（规则同 dsh-memory-hierarchy）。
CREATE TABLE IF NOT EXISTS skill_bindings (
  scope      TEXT NOT NULL CHECK (scope IN ('global', 'workspace', 'task')),
  scope_key  TEXT NOT NULL DEFAULT '',
  skill      TEXT NOT NULL,
  position   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, scope_key, skill)
);

CREATE INDEX IF NOT EXISTS idx_skill_bindings_scope
  ON skill_bindings(scope, scope_key, position);

-- 工作区显示别名：只用于大脑/看板的星球名字，不写宿主的工作区登记表（会被回写覆盖）。
-- path_key 与 skill_bindings 的 workspace scope_key 同一套归一化：小写、正斜杠、去尾斜杠。
CREATE TABLE IF NOT EXISTS workspace_aliases (
  path_key   TEXT PRIMARY KEY,
  alias      TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- 会话归属声明：大脑/看板把某个会话算到哪个工作区。
-- 只影响界面归属与开场技能解析；不改会话 cwd、不搬历史、不写宿主 workspace.json。
CREATE TABLE IF NOT EXISTS session_workspace_claims (
  session_id            TEXT PRIMARY KEY,
  workspace_id          TEXT NOT NULL,
  previous_workspace_id TEXT NOT NULL DEFAULT '',
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_claims_workspace ON session_workspace_claims(workspace_id);

-- 默认 allowlist：用户直接发给中枢 = 明确要求，auto。没有这条时所有入口都会被
-- 「no-admission-rule」拒绝；微信等其他来源必须显式加规则，默认不放行。
INSERT OR IGNORE INTO admission_rules(
  rule_id, source, actor, scope, scope_ref, addressed, effect, mode,
  priority, enabled, note, created_at, updated_at
) VALUES(
  'rule-default-direct-user', 'direct', 'user', 'global', '', 0, 'explicit', 'auto',
  0, 1, '默认：用户直接发给中枢即明确要求；其它来源需显式授权', 0, 0
);

-- ---------------------------------------------------------------- 归口历史
-- 每次「这句话落到哪个工作区」的判定都留一条：模型/规则怎么判、候选、
-- 是否待确认、最终落到哪张卡。归口画像会用它带上「最近同类说法落在哪」。
CREATE TABLE IF NOT EXISTS ingress_attributions (
  attribution_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  text              TEXT NOT NULL,
  source            TEXT NOT NULL DEFAULT 'direct',
  decided_by        TEXT NOT NULL DEFAULT 'rules',  -- model | rules | explicit | confirm | rejected
  chosen_project_id TEXT NOT NULL DEFAULT '',
  confidence        REAL NOT NULL DEFAULT 0,
  reason            TEXT NOT NULL DEFAULT '',
  candidates        TEXT NOT NULL DEFAULT '[]',
  task_id           TEXT NOT NULL DEFAULT '',
  pending_id        INTEGER NOT NULL DEFAULT 0,
  model_provider    TEXT NOT NULL DEFAULT '',
  model             TEXT NOT NULL DEFAULT '',
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ingress_attr_time ON ingress_attributions(attribution_id DESC);
CREATE INDEX IF NOT EXISTS idx_ingress_attr_pending ON ingress_attributions(pending_id);
