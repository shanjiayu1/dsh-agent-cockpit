-- ============================================================================
-- dsh-super-hub · 归属判定记录层（草稿）
--
-- 状态：**草稿。不执行、不接线、不被 init-db 引用。**
-- 用途：模型直调链路（POST /diagnostics/llm-probe）跑通后，按此文件一次性落库。
--
-- 落库方式（届时）：
--   1) decisions 的扩展列走 lib/db.js 的 ensureColumns（幂等 ALTER TABLE ADD COLUMN），
--      不重建表、不动 decisions.kind 的 CHECK，避免整表迁移。
--   2) attribution_candidates / decision_feedback 追加进 lib/schema.sql，
--      并同步 scripts/init-db.mjs 的 EXPECTED_COLUMNS。
--
-- 设计约束：
--   - 记录优先：每次判定都必须留下模型原始输出、候选、门禁逐项结果与决定来源。
--   - 学习层只留接口（lib/attribution-learning.js），本文件只负责「可供学习的数据」。
-- ============================================================================


-- ---------------------------------------------------------------- 1. decisions 扩展列
-- 语义补充：
--   decided_by       最终是谁定的：model+gate（模型给建议、门禁放行）/ rule / human
--   attribution_kind 归属结论。不复用 decisions.kind（那是准入语义，且有 CHECK 约束）
--   model_raw        模型原始输出，代码侧截断到 8KB，超限只保留前缀
--   gate_results     六道门禁逐项结果 [{gate, ok, code, detail}]
--   override_of      人工纠正时指向被推翻的原 decision_id，形成纠正链

ALTER TABLE decisions ADD COLUMN decided_by        TEXT    NOT NULL DEFAULT 'rule';
ALTER TABLE decisions ADD COLUMN attribution_kind  TEXT    NOT NULL DEFAULT '';
ALTER TABLE decisions ADD COLUMN model_provider    TEXT    NOT NULL DEFAULT '';
ALTER TABLE decisions ADD COLUMN model_name        TEXT    NOT NULL DEFAULT '';
ALTER TABLE decisions ADD COLUMN model_raw         TEXT    NOT NULL DEFAULT '';
ALTER TABLE decisions ADD COLUMN model_parsed      TEXT    NOT NULL DEFAULT '{}';
ALTER TABLE decisions ADD COLUMN model_confidence  REAL;
ALTER TABLE decisions ADD COLUMN gate_results      TEXT    NOT NULL DEFAULT '[]';
ALTER TABLE decisions ADD COLUMN latency_ms        INTEGER NOT NULL DEFAULT 0;
ALTER TABLE decisions ADD COLUMN override_of       TEXT    REFERENCES decisions(decision_id);


-- ---------------------------------------------------------------- 2. 候选与置信度
-- 一次判定产出的 Top-N 归属候选。rank 从 1 开始，score 越大越靠前。
-- origin 区分候选来源：model（模型给出）/ rule（规则补位）/ history（历史纠正样本带出）。

CREATE TABLE IF NOT EXISTS attribution_candidates (
  candidate_id   TEXT PRIMARY KEY,
  eval_id        TEXT REFERENCES evals(eval_id),
  decision_id    TEXT REFERENCES decisions(decision_id),
  kind           TEXT NOT NULL CHECK (kind IN ('project', 'task', 'new_project', 'new_task')),
  project_id     TEXT,
  task_id        TEXT,
  workspace_path TEXT NOT NULL DEFAULT '',
  rank           INTEGER NOT NULL CHECK (rank >= 1),
  score          REAL NOT NULL,
  origin         TEXT NOT NULL DEFAULT 'model' CHECK (origin IN ('model', 'rule', 'history')),
  reason         TEXT NOT NULL DEFAULT '',
  at             INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attr_cand_decision ON attribution_candidates(decision_id, rank);
CREATE INDEX IF NOT EXISTS idx_attr_cand_eval     ON attribution_candidates(eval_id, rank);


-- ---------------------------------------------------------------- 3. 人工反馈（纠正样本）
-- confirm/reject 是模型判定的正负例；edit 额外带纠正目标。
-- 与 decisions.decided_by='human' 的分工：
--   decided_by='human'  → 这一条最终结论由人给出（可能是新开的一条 decision）
--   decision_feedback   → 人对某条已有 decision 的表态，不改变原记录，只追加

CREATE TABLE IF NOT EXISTS decision_feedback (
  feedback_id          TEXT PRIMARY KEY,
  decision_id          TEXT NOT NULL REFERENCES decisions(decision_id),
  action               TEXT NOT NULL CHECK (action IN ('confirm', 'reject', 'edit')),
  actor                TEXT NOT NULL,
  corrected_kind       TEXT NOT NULL DEFAULT '',
  corrected_project_id TEXT,
  corrected_task_id    TEXT,
  note                 TEXT NOT NULL DEFAULT '',
  at                   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_feedback_decision ON decision_feedback(decision_id, at);
CREATE INDEX IF NOT EXISTS idx_feedback_action   ON decision_feedback(action, at DESC);
