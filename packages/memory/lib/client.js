window.__ModuleLoader__.load({ id: "dsh-personal-memory", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.ts
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  en: () => en,
  inject: () => inject,
  zh: () => zh
});
module.exports = __toCommonJS(index_exports);

// src/client/MemoryTabView.tsx
var import_react2 = require("react");

// src/client/MemoryQueueView.tsx
var import_react = require("react");
var import_jsx_runtime = require("react/jsx-runtime");
function todoTargetLabel(t, target) {
  const track = target.slice(5);
  if (track === "life") return `${isEn() ? "Todo" : "\u5F85\u529E"}\xB7${t("todo.track.life")}`;
  if (track === "work") return `${isEn() ? "Todo" : "\u5F85\u529E"}\xB7${t("todo.track.work")}`;
  if (track === "project") return `${isEn() ? "Todo" : "\u5F85\u529E"}\xB7${t("todo.track.project")}`;
  if (track === "daily") return `${isEn() ? "Todo" : "\u5F85\u529E"}\xB7${t("todo.track.daily")}`;
  return target;
}
function suggestTargetLabel(t, target) {
  if (target.startsWith("todo-")) return todoTargetLabel(t, target);
  if (target === "memory") return t("panel.suggestions.target.memory");
  if (target === "user") return t("panel.suggestions.target.user");
  if (target === "key") return t("panel.suggestions.target.key");
  return target;
}
function suggestTargetClass(target) {
  return target.startsWith("todo-") ? "todo" : target;
}
var SUGGEST_TARGETS = ["memory", "user", "key"];
function projectName(cwd) {
  const parts = cwd.split(/[\\/]/).filter((part) => part.length > 0);
  return parts.length > 0 ? parts[parts.length - 1] : cwd;
}
async function api(path, init) {
  const res = await fetch(`/memory-evolve${path}`, {
    headers: { "content-type": "application/json" },
    ...init
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return res.json();
}
function summarizeReport(report) {
  const head = report.lines?.join(isEn() ? "; " : "\uFF1B") ?? (isEn() ? `${report.removed ?? 0} handled` : `\u5DF2\u5904\u7406 ${report.removed ?? 0} \u6761`);
  return isEn() ? `${head} (${report.remaining} remaining)` : `${head}\uFF08\u5269\u4F59 ${report.remaining} \u6761\uFF09`;
}
function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}
var isEn = () => typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("en");
function MemoryQueueView(props) {
  const { t, feature, onChanged } = props;
  const [entries, setEntries] = (0, import_react.useState)(null);
  const [skills, setSkills] = (0, import_react.useState)(null);
  const [config, setConfig] = (0, import_react.useState)(null);
  const [draft, setDraft] = (0, import_react.useState)(null);
  const [edits, setEdits] = (0, import_react.useState)({});
  const [targetPicks, setTargetPicks] = (0, import_react.useState)({});
  const [notice, setNotice] = (0, import_react.useState)(null);
  const [busy, setBusy] = (0, import_react.useState)(false);
  const load = () => {
    void Promise.all([
      api("/api/suggestions"),
      api("/api/pending-skills"),
      api("/api/config")
    ]).then(([s, sk, c]) => {
      const sorted = [...s.entries].map((entry, index) => ({ entry, origIndex: index })).sort((a, b) => (b.entry.hits ?? 1) - (a.entry.hits ?? 1));
      setEntries(sorted);
      setSkills(sk.entries);
      setEdits({});
      setTargetPicks({});
      setConfig(c.config);
      setDraft((prev) => prev ?? c.config);
    }).catch((error) => {
      setNotice({ kind: "error", text: t("panel.config.failed", { message: error.message }) });
    });
  };
  (0, import_react.useEffect)(() => {
    load();
  }, []);
  const runSuggestions = (op, indices, replaceMatches) => {
    setBusy(true);
    const body = {};
    body.indices = indices;
    if (op === "approve") {
      const contents = indices.map((index) => edits[index] ?? "");
      if (contents.some((content) => content !== "")) body.contents = contents;
      const overrides = {};
      for (const index of indices) {
        const pick = targetPicks[index];
        const row = (entries ?? []).find((candidate) => candidate.origIndex + 1 === index);
        if (pick !== void 0 && pick !== row?.entry.target) overrides[String(index)] = pick;
      }
      if (Object.keys(overrides).length > 0) body.targets = overrides;
      if (replaceMatches && Object.keys(replaceMatches).length > 0) body.replaceMatches = replaceMatches;
    }
    void api(`/api/suggestions/${op}`, {
      method: "POST",
      body: JSON.stringify(body)
    }).then((report) => {
      setNotice({ kind: "ok", text: summarizeReport(report) });
      load();
      onChanged();
    }).catch((error) => {
      setNotice({ kind: "error", text: t("panel.config.failed", { message: error.message }) });
    }).finally(() => setBusy(false));
  };
  const runSkill = (op, name) => {
    setBusy(true);
    void api(`/api/pending-skills/${op}`, {
      method: "POST",
      body: JSON.stringify({ name })
    }).then(() => {
      setNotice({ kind: "ok", text: t("panel.skills.done", { op: op === "approve" ? t("panel.skills.approve") : t("panel.skills.reject") }) });
      load();
      onChanged();
    }).catch((error) => {
      setNotice({ kind: "error", text: t("panel.config.failed", { message: error.message }) });
    }).finally(() => setBusy(false));
  };
  const saveConfig = () => {
    if (draft === null) return;
    setBusy(true);
    const patch = {
      reviewEnabled: draft.reviewEnabled,
      reviewInterval: draft.reviewInterval,
      perTurnProjectWrites: draft.perTurnProjectWrites,
      perTurnDailyWrites: draft.perTurnDailyWrites,
      perTurnKeyWrites: draft.perTurnKeyWrites,
      perTurnWriteGuard: draft.perTurnWriteGuard,
      writeGuardThreshold: draft.writeGuardThreshold,
      syncEnabled: draft.syncEnabled,
      ...typeof draft.transcriptReadEnabled === "boolean" ? { transcriptReadEnabled: draft.transcriptReadEnabled } : {},
      keyProgressiveDisclosure: draft.keyProgressiveDisclosure,
      keyFullInjectThreshold: draft.keyFullInjectThreshold,
      keyFullInjectCharLimit: draft.keyFullInjectCharLimit
    };
    void api("/api/config", {
      method: "POST",
      body: JSON.stringify({ patch })
    }).then((res) => {
      setConfig(res.config);
      setDraft(res.config);
      setNotice({ kind: "ok", text: t("panel.config.saved") });
    }).catch((error) => {
      setNotice({ kind: "error", text: t("panel.config.failed", { message: error.message }) });
    }).finally(() => setBusy(false));
  };
  const patchDraft = (patch) => {
    setDraft((prev) => prev === null ? prev : { ...prev, ...patch });
  };
  const suggestionRows = (entries ?? []).map((row) => ({ entry: row.entry, index: row.origIndex + 1 })).filter(({ entry }) => feature === "todo-suggestions" ? entry.target.startsWith("todo-") : !entry.target.startsWith("todo-"));
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-panel", children: [
    notice !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: `me-notice me-notice-${notice.kind}`, children: notice.text }),
    feature === "guide" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "me-block", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "me-block-head", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { className: "me-heading", children: t("panel.guide.title") }) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-help", children: t("panel.guide.intro") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F9E0}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.memory.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.memory.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F504}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.review.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.review.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u2705" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.todo.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.todo.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F6E0}\uFE0F" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.skill.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.skill.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F50D}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.search.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.search.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F680}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.coi.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.coi.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F4CC}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.prompt.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.prompt.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F9E9}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.models.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.models.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F9D0}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.advisor.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.advisor.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F4E8}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.broadcast.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.broadcast.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F4E1}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.session.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.session.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F9ED}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.sessionOrch.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.sessionOrch.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F3A8}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.uiSettings.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.uiSettings.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u2B50" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.bookmark.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.bookmark.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F5BC}\uFE0F" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.canvas.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.canvas.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F501}" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.sync.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.sync.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-guide-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-guide-icon", children: "\u{1F6E1}\uFE0F" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-guide-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("panel.guide.confirm.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("panel.guide.confirm.desc") })
          ] })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h4", { className: "me-guide-sub", children: t("panel.guide.best.title") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("ul", { className: "me-guide-tips", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: t("panel.guide.best.1") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: t("panel.guide.best.2") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: t("panel.guide.best.3") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: t("panel.guide.best.4") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-guide-loop", children: t("panel.guide.loop") })
    ] }),
    (feature === "suggestions" || feature === "todo-suggestions") && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "me-block", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-block-head", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { className: "me-heading", children: feature === "todo-suggestions" ? t("panel.todoSuggestions.title") : t("panel.suggestions.title") }),
        suggestionRows.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-count", children: suggestionRows.length })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-help", children: feature === "todo-suggestions" ? t("panel.todoSuggestions.help") : t("panel.suggestions.help") }),
      entries === null ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-muted", children: t("panel.loading") }) : suggestionRows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-empty", children: feature === "todo-suggestions" ? t("panel.todoSuggestions.empty") : t("panel.suggestions.empty") }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", { className: "me-list", children: suggestionRows.map(({ entry, index }) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", { className: "me-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-item-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "span",
              {
                className: `me-badge me-badge-suggest me-badge-suggest-${suggestTargetClass(entry.target)}`,
                title: t("panel.suggestions.targetHint"),
                children: suggestTargetLabel(t, entry.target)
              }
            ),
            entry.cwd && (entry.target === "key" || entry.target === "todo-project") && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
              "span",
              {
                className: "me-badge me-badge-project",
                title: t("panel.suggestions.projectHint", { path: entry.cwd }),
                children: [
                  "\u{1F4C1} ",
                  projectName(entry.cwd)
                ]
              }
            ),
            (entry.hits ?? 1) > 1 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-badge me-badge-hits", title: t("panel.suggestions.hitsHint"), children: t("panel.suggestions.hits", { count: entry.hits ?? 1 }) }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-item-time", title: entry.time, children: formatTime(entry.time) }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-item-actions", children: [
              !entry.target.startsWith("todo-") && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "select",
                {
                  className: "me-pick-target",
                  title: t("panel.suggestions.targetHint"),
                  value: targetPicks[index] ?? entry.target,
                  onChange: (event) => setTargetPicks((prev) => ({ ...prev, [index]: event.target.value })),
                  children: SUGGEST_TARGETS.map((target) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: target, children: suggestTargetLabel(t, target) }, target))
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "button",
                {
                  type: "button",
                  className: "me-btn me-btn-ok",
                  disabled: busy,
                  onClick: () => runSuggestions("approve", [index]),
                  children: t("panel.suggestions.approve")
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "button",
                {
                  type: "button",
                  className: "me-btn me-btn-archive",
                  disabled: busy,
                  title: t("panel.suggestions.archiveHint"),
                  onClick: () => runSuggestions("archive", [index]),
                  children: t("panel.suggestions.archive")
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "button",
                {
                  type: "button",
                  className: "me-btn me-btn-danger",
                  disabled: busy,
                  onClick: () => runSuggestions("reject", [index]),
                  children: t("panel.suggestions.reject")
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "textarea",
            {
              className: "me-item-edit",
              rows: 3,
              value: edits[index] ?? entry.content,
              onChange: (event) => setEdits((prev) => ({ ...prev, [index]: event.target.value }))
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-item-reason", children: entry.reason !== void 0 && entry.reason !== "" ? entry.reason : t("panel.suggestions.editHint") }),
          Array.isArray(entry.conflicts) && entry.conflicts.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
            "div",
            {
              className: "me-notice me-notice-warn",
              style: { marginTop: 6, flexDirection: "column", alignItems: "stretch", gap: 4 },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontWeight: 600 }, children: isEn() ? `Similar / potentially conflicting existing entries (${entry.conflicts.length}):` : `\u68C0\u6D4B\u5230 ${entry.conflicts.length} \u6761\u76F8\u4F3C\u6216\u53EF\u80FD\u51B2\u7A81\u7684\u73B0\u6709\u8BB0\u5FC6\uFF1A` }),
                entry.conflicts.map((conflict, ci) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
                  "div",
                  {
                    style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 },
                    children: [
                      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: { flex: 1 }, children: [
                        conflict.id ? `[${conflict.id}] ` : "",
                        `(${Math.round(conflict.score * 100)}%) ${conflict.summary || conflict.excerpt}`
                      ] }),
                      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "me-btn me-btn-ok",
                          disabled: busy,
                          title: conflict.excerpt,
                          onClick: () => runSuggestions("approve", [index], { [String(index)]: conflict.match }),
                          children: isEn() ? "Approve & Archive Old" : "\u91C7\u7EB3\u5E76\u5F52\u6863\u6B64\u65E7\u6761"
                        }
                      )
                    ]
                  },
                  `${conflict.id || ci}`
                ))
              ]
            }
          )
        ] }, `${entry.time}-${index}`)) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-bulk", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "button",
            {
              type: "button",
              className: "me-btn me-btn-ok",
              disabled: busy,
              onClick: () => runSuggestions("approve", suggestionRows.map((row) => row.index)),
              children: t("panel.suggestions.approveAll")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "button",
            {
              type: "button",
              className: "me-btn me-btn-danger",
              disabled: busy,
              onClick: () => runSuggestions("reject", suggestionRows.map((row) => row.index)),
              children: t("panel.suggestions.rejectAll")
            }
          )
        ] })
      ] })
    ] }),
    feature === "skills" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "me-block", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-block-head", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { className: "me-heading", children: t("panel.skills.title") }),
        skills !== null && skills.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-count", children: skills.length })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-help", children: t("panel.skills.help") }),
      skills === null ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-muted", children: t("panel.loading") }) : skills.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-empty", children: t("panel.skills.empty") }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", { className: "me-list", children: skills.map((skill) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", { className: "me-item", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-item-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-badge me-badge-target", children: skill.name }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "me-item-time", children: t("panel.skills.pending") }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-item-actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "me-btn me-btn-ok",
                disabled: busy,
                onClick: () => runSkill("approve", skill.name),
                children: t("panel.skills.approve")
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                type: "button",
                className: "me-btn me-btn-danger",
                disabled: busy,
                onClick: () => runSkill("reject", skill.name),
                children: t("panel.skills.reject")
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-item-reason", children: skill.description })
      ] }, skill.name)) })
    ] }),
    feature === "config" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "me-block", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "me-block-head", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { className: "me-heading", children: t("panel.config.title") }) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-help", children: t("panel.config.help") }),
      draft === null ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "me-muted", children: t("panel.loading") }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-form", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-group", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.reviewEnabled"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.reviewEnabled.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                type: "checkbox",
                className: "me-switch",
                checked: draft.reviewEnabled,
                onChange: (event) => patchDraft({ reviewEnabled: event.target.checked })
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.reviewInterval"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.reviewInterval.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                type: "number",
                className: "me-input",
                min: 1,
                value: draft.reviewInterval,
                onChange: (event) => patchDraft({ reviewInterval: Number(event.target.value) })
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-group", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.perTurnWriteGuard"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.perTurnWriteGuard.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                type: "checkbox",
                className: "me-switch",
                checked: draft.perTurnWriteGuard,
                onChange: (event) => patchDraft({ perTurnWriteGuard: event.target.checked })
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.writeGuardThreshold"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.writeGuardThreshold.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                type: "number",
                className: "me-input",
                min: 1,
                value: draft.writeGuardThreshold,
                onChange: (event) => {
                  const n = Number(event.target.value);
                  patchDraft({ writeGuardThreshold: Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1 });
                }
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-group", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.perTurnProjectWrites"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.perTurnProjectWrites.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                type: "checkbox",
                className: "me-switch",
                checked: draft.perTurnProjectWrites,
                onChange: (event) => patchDraft({ perTurnProjectWrites: event.target.checked })
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.perTurnDailyWrites"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.perTurnDailyWrites.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                type: "checkbox",
                className: "me-switch",
                checked: draft.perTurnDailyWrites,
                onChange: (event) => patchDraft({ perTurnDailyWrites: event.target.checked })
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.perTurnKeyWrites"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.perTurnKeyWrites.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                type: "checkbox",
                className: "me-switch",
                checked: draft.perTurnKeyWrites,
                onChange: (event) => patchDraft({ perTurnKeyWrites: event.target.checked })
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "me-group", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.keyProgressiveDisclosure"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.keyProgressiveDisclosure.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
              "select",
              {
                className: "me-todo-select",
                value: draft.keyProgressiveDisclosure ?? "off",
                onChange: (event) => patchDraft({ keyProgressiveDisclosure: event.target.value }),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: "auto", children: t("panel.config.keyProgressiveDisclosure.auto") }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: "off", children: t("panel.config.keyProgressiveDisclosure.off") }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: "on", children: t("panel.config.keyProgressiveDisclosure.on") })
                ]
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.keyFullInjectThreshold"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.keyFullInjectThreshold.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                type: "number",
                className: "me-input",
                min: 1,
                value: draft.keyFullInjectThreshold ?? 3,
                onChange: (event) => {
                  const n = Number(event.target.value);
                  patchDraft({ keyFullInjectThreshold: Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1 });
                }
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
              t("panel.config.keyFullInjectCharLimit"),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.keyFullInjectCharLimit.hint") })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "input",
              {
                type: "number",
                className: "me-input",
                min: 100,
                value: draft.keyFullInjectCharLimit ?? 1500,
                onChange: (event) => {
                  const n = Number(event.target.value);
                  patchDraft({ keyFullInjectCharLimit: Number.isFinite(n) && n >= 100 ? Math.floor(n) : 100 });
                }
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "me-group", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { className: "me-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "me-field-label", children: [
            t("panel.config.syncEnabled"),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("em", { className: "me-field-hint", children: t("panel.config.syncEnabled.hint") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "input",
            {
              type: "checkbox",
              className: "me-switch",
              checked: draft.syncEnabled,
              onChange: (event) => patchDraft({ syncEnabled: event.target.checked })
            }
          )
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "me-actions", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "me-btn me-btn-primary", disabled: busy, onClick: saveConfig, children: t("panel.config.save") }) })
      ] })
    ] })
  ] });
}

// src/client/TabGuideView.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
function TabGuideView({ sections }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "me-panel", children: sections.map((section, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "me-block", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "me-block-head", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("h3", { className: "me-heading", children: [
      section.icon,
      " ",
      section.title
    ] }) }),
    section.body !== void 0 && section.body !== "" && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "me-help", children: section.body }),
    section.items !== void 0 && section.items.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "me-guide", children: section.items.map((item, itemIndex) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "me-guide-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "me-guide-icon", children: "\u2022" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "me-guide-body", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: item }) })
    ] }, itemIndex)) })
  ] }, index)) });
}

// src/client/MemoryTabView.tsx
var import_jsx_runtime3 = require("react/jsx-runtime");
var ENTRY_DELIMITER = "\n\xA7\n";
var BRANCH_TAG_RE = /(?:^\[\d{4}-\d{2}-\d{2}[^\]]*\]\s*)?\[branch:([^\]]*)\]\s*/;
var DSH_ONLY_RE = /\[dsh-only\]\s*/;
var TIME_PREFIX = {
  project: /^\[(\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}(?::\d{2})?)\]\s*/,
  daily: /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*/,
  date: /^\[(\d{4}-\d{2}-\d{2})\]\s*/
};
var ENTRY_KEYS = /* @__PURE__ */ new Set(["memory", "user", "archive-memory", "archive-user", "archive-key", "project", "key", "daily"]);
var EDIT_KEYS = /* @__PURE__ */ new Set(["memory", "user", "project", "key", "daily"]);
var INJECTED_KEYS = /* @__PURE__ */ new Set(["memory", "user", "key"]);
function parseEntries(row) {
  const prefix = row.key === "project" ? TIME_PREFIX.project : row.key === "daily" ? TIME_PREFIX.daily : TIME_PREFIX.date;
  const entries = [];
  for (const raw of row.content.split(ENTRY_DELIMITER)) {
    let text = raw.trim();
    if (text === "") continue;
    const rawText = text;
    let time = null;
    let tag = null;
    let branch = null;
    let branches = null;
    let dshOnly = false;
    const timeMatch = prefix.exec(text);
    if (timeMatch !== null) {
      time = timeMatch[1];
      text = text.slice(timeMatch[0].length);
      text = text.replace(/^\[src:[0-9a-f]{8}\]\s*/, "");
      if (row.key === "daily" || row.key === "project") {
        const gitMatch = /^\[git ([^\]]+)\]\s*/.exec(text);
        if (gitMatch !== null) {
          branch = gitMatch[1];
          text = text.slice(gitMatch[0].length);
        }
      }
      if (row.key === "daily") {
        const tagMatch = /^\[([^\]]+)\]\s*/.exec(text);
        if (tagMatch !== null) {
          tag = tagMatch[1];
          text = text.slice(tagMatch[0].length);
        }
      } else if (row.key === "key") {
        const branchMatch = BRANCH_TAG_RE.exec(rawText);
        if (branchMatch !== null) {
          const list = branchMatch[1].split(",").map((b) => b.trim()).filter(Boolean);
          branches = list.length > 0 ? list : null;
          text = text.replace(BRANCH_TAG_RE, "");
        }
      }
      if (DSH_ONLY_RE.test(text)) {
        dshOnly = true;
        text = text.replace(DSH_ONLY_RE, "");
      }
      text = text.replace(/^\[summary:[^\]]*\]\s*/, "");
    }
    entries.push({ time, tag, branch, text, branches, dshOnly, raw: rawText });
  }
  return entries;
}
function entryMatches(entry, q) {
  return entry.text.toLowerCase().includes(q) || (entry.time ?? "").toLowerCase().includes(q) || (entry.tag ?? "").toLowerCase().includes(q);
}
var PAGE_SIZE = 50;
async function api2(path, init) {
  const res = await fetch(`/memory-evolve${path}`, {
    headers: { "content-type": "application/json" },
    ...init
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return res.json();
}
var persistedFeatures = /* @__PURE__ */ new Map();
var persistedFileKeys = /* @__PURE__ */ new Map();
function memoryGuideSections(t) {
  return [
    {
      icon: "\u{1F9E0}",
      title: t("memoryTab.guide.tracks.title"),
      body: t("memoryTab.guide.tracks.body"),
      items: [
        t("memoryTab.guide.tracks.item1"),
        t("memoryTab.guide.tracks.item2"),
        t("memoryTab.guide.tracks.item3"),
        t("memoryTab.guide.tracks.item4"),
        t("memoryTab.guide.tracks.item5")
      ]
    },
    {
      icon: "\u{1F4C2}",
      title: t("memoryTab.guide.files.title"),
      body: t("memoryTab.guide.files.body"),
      items: [
        t("memoryTab.guide.files.item1"),
        t("memoryTab.guide.files.item2"),
        t("memoryTab.guide.files.item3")
      ]
    },
    {
      icon: "\u{1F33F}",
      title: t("memoryTab.guide.branch.title"),
      body: t("memoryTab.guide.branch.body"),
      items: [
        t("memoryTab.guide.branch.item1"),
        t("memoryTab.guide.branch.item2")
      ]
    },
    {
      icon: "\u{1F6E0}\uFE0F",
      title: t("memoryTab.guide.maintain.title"),
      body: t("memoryTab.guide.maintain.body"),
      items: [
        t("memoryTab.guide.maintain.item1"),
        t("memoryTab.guide.maintain.item2"),
        t("memoryTab.guide.maintain.item3")
      ]
    },
    {
      icon: "\u2705",
      title: t("memoryTab.guide.suggestions.title"),
      body: t("memoryTab.guide.suggestions.body"),
      items: [
        t("memoryTab.guide.suggestions.item1"),
        t("memoryTab.guide.suggestions.item2")
      ]
    },
    {
      icon: "\u{1F6E1}\uFE0F",
      title: t("memoryTab.guide.confirm.title"),
      body: t("memoryTab.guide.confirm.body")
    }
  ];
}
function MemoryTabView(props) {
  const { sessionId, t } = props;
  const [files, setFiles] = (0, import_react2.useState)(null);
  const [notice, setNotice] = (0, import_react2.useState)(null);
  const [cwd, setCwd] = (0, import_react2.useState)(null);
  const [branch, setBranch] = (0, import_react2.useState)(null);
  const [branches, setBranches] = (0, import_react2.useState)([]);
  const [view, setView] = (0, import_react2.useState)("pretty");
  const [query, setQuery] = (0, import_react2.useState)("");
  const [page, setPage] = (0, import_react2.useState)(0);
  const [activeKey, setActiveKey] = (0, import_react2.useState)(persistedFileKeys.get(sessionId) ?? null);
  const [keyDraft, setKeyDraft] = (0, import_react2.useState)("");
  const [keySaving, setKeySaving] = (0, import_react2.useState)(false);
  const [globalDrafts, setGlobalDrafts] = (0, import_react2.useState)({});
  const [globalSaving, setGlobalSaving] = (0, import_react2.useState)(false);
  const [keyDshOnly, setKeyDshOnly] = (0, import_react2.useState)(false);
  const [keyScope, setKeyScope] = (0, import_react2.useState)([]);
  const [scopeEdit, setScopeEdit] = (0, import_react2.useState)(null);
  const [scopeDraft, setScopeDraft] = (0, import_react2.useState)([]);
  const [scopeSaving, setScopeSaving] = (0, import_react2.useState)(false);
  const [editEntryRaw, setEditEntryRaw] = (0, import_react2.useState)(null);
  const [editDraft, setEditDraft] = (0, import_react2.useState)("");
  const [editSaving, setEditSaving] = (0, import_react2.useState)(false);
  const [deleting, setDeleting] = (0, import_react2.useState)(false);
  const [feature, setFeature] = (0, import_react2.useState)(persistedFeatures.get(sessionId) ?? null);
  const [badge, setBadge] = (0, import_react2.useState)({ suggestions: 0 });
  const pollBadge = (0, import_react2.useCallback)(() => {
    void api2("/api/badge").then((data) => setBadge({ suggestions: data.suggestions ?? 0 })).catch(() => {
    });
  }, []);
  (0, import_react2.useEffect)(() => {
    pollBadge();
    const timer = window.setInterval(pollBadge, 3e4);
    return () => window.clearInterval(timer);
  }, [pollBadge]);
  (0, import_react2.useEffect)(() => {
    setActiveKey(persistedFileKeys.get(sessionId) ?? null);
    setFeature(persistedFeatures.get(sessionId) ?? null);
  }, [sessionId]);
  (0, import_react2.useEffect)(() => {
    persistedFeatures.set(sessionId, feature);
  }, [feature, sessionId]);
  (0, import_react2.useEffect)(() => {
    persistedFileKeys.set(sessionId, activeKey);
  }, [activeKey, sessionId]);
  const load = (0, import_react2.useCallback)(() => {
    setFiles(null);
    void api2(
      `/api/memory-files?sessionId=${encodeURIComponent(String(sessionId))}`
    ).then((res) => {
      setFiles(res.files);
      setCwd(res.cwd);
      setBranch(res.branch);
      setBranches(res.branches ?? []);
    }).catch((error) => {
      setNotice({ kind: "error", text: error.message });
      setFiles([]);
    });
  }, [sessionId]);
  (0, import_react2.useEffect)(() => {
    load();
  }, [load]);
  (0, import_react2.useEffect)(() => {
    if (files === null || files.length === 0) return;
    if (activeKey !== null && files.some((row) => row.key === activeKey)) return;
    const fallback = files.find((row) => row.available) ?? files[0];
    setActiveKey(fallback.key);
  }, [files, activeKey]);
  const flash = (text) => {
    setNotice({ kind: "ok", text });
    window.setTimeout(() => {
      setNotice((current) => current?.text === text ? null : current);
    }, 3500);
  };
  const openWithSystem = (row) => {
    const target = row.key === "memory" ? "memoryFile" : row.key === "user" ? "userFile" : row.key === "daily" ? "dailyFile" : row.key === "project" || row.key === "key" ? "projectsDir" : row.key === "archive-memory" ? "archiveMemoryFile" : row.key === "archive-user" ? "archiveUserFile" : row.key === "archive-key" ? "projectsDir" : "agentsFile";
    void api2("/api/reveal", { method: "POST", body: JSON.stringify({ target }) }).then(() => flash(t("memoryTab.opened"))).catch((error) => setNotice({ kind: "error", text: error.message }));
  };
  const saveKey = () => {
    const content = keyDraft.trim();
    if (content === "" || keySaving) return;
    setKeySaving(true);
    void api2("/api/memory/key", {
      method: "POST",
      body: JSON.stringify({ sessionId: String(sessionId), content, branches: keyScope, dshOnly: keyDshOnly })
    }).then(() => {
      setKeyDraft("");
      setKeyDshOnly(false);
      load();
      flash(t("memoryTab.keyAdded"));
    }).catch((error) => {
      setNotice({ kind: "error", text: error.message });
    }).finally(() => setKeySaving(false));
  };
  const saveGlobal = (key) => {
    const content = (globalDrafts[key] ?? "").trim();
    if (content === "" || globalSaving) return;
    setGlobalSaving(true);
    void api2(`/api/memory/${key}`, {
      method: "POST",
      body: JSON.stringify({ content })
    }).then(() => {
      setGlobalDrafts((prev) => ({ ...prev, [key]: "" }));
      load();
      flash(t("memoryTab.memoryUserAdded"));
    }).catch((error) => {
      setNotice({ kind: "error", text: error.message });
    }).finally(() => setGlobalSaving(false));
  };
  const toggleScopeBranch = (b) => {
    setScopeDraft((prev) => prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]);
  };
  const toggleKeyScopeBranch = (b) => {
    setKeyScope((prev) => prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]);
  };
  const openScope = (entry) => {
    setScopeEdit(entry.raw);
    setScopeDraft(entry.branches ?? []);
  };
  const saveScope = () => {
    if (scopeEdit === null || activeRow === null || scopeSaving) return;
    setScopeSaving(true);
    void api2("/api/key/scope", {
      method: "POST",
      body: JSON.stringify({ sessionId: String(sessionId), match: scopeEdit, branches: scopeDraft })
    }).then(() => {
      setScopeEdit(null);
      load();
      flash(t("memoryTab.keyScopeSaved"));
    }).catch((error) => {
      setNotice({ kind: "error", text: error.message });
    }).finally(() => setScopeSaving(false));
  };
  const toggleDshOnly = (entry) => {
    if (activeRow === null || deleting) return;
    setDeleting(true);
    void api2("/api/memory/dsh-only", {
      method: "POST",
      body: JSON.stringify({
        sessionId: String(sessionId),
        target: activeRow.key,
        match: entry.raw,
        on: !entry.dshOnly
      })
    }).then(() => {
      load();
      flash(entry.dshOnly ? t("memoryTab.dshOnlyRemoved") : t("memoryTab.dshOnlySet"));
    }).catch((error) => {
      setNotice({ kind: "error", text: error.message });
    }).finally(() => setDeleting(false));
  };
  const deleteEntry = (entry) => {
    if (activeRow === null || deleting) return;
    const snippet = entry.text.length > 60 ? `${entry.text.slice(0, 60)}\u2026` : entry.text;
    if (!window.confirm(t("memoryTab.deleteConfirm", { snippet }))) return;
    setDeleting(true);
    void api2("/api/memory/delete", {
      method: "POST",
      body: JSON.stringify({
        sessionId: String(sessionId),
        target: activeRow.key,
        match: entry.raw
      })
    }).then(() => {
      load();
      flash(t("memoryTab.deleted"));
    }).catch((error) => {
      setNotice({ kind: "error", text: error.message });
    }).finally(() => setDeleting(false));
  };
  const startEdit = (entry) => {
    setEditEntryRaw(entry.raw);
    setEditDraft(entry.text);
  };
  const saveEdit = () => {
    if (editEntryRaw === null || activeRow === null || editSaving) return;
    const content = editDraft.trim();
    if (content === "") return;
    if (INJECTED_KEYS.has(activeRow.key)) {
      const snippet = content.length > 60 ? `${content.slice(0, 60)}\u2026` : content;
      if (!window.confirm(t("memoryTab.editConfirm", { snippet }))) return;
    }
    setEditSaving(true);
    void api2("/api/memory/update", {
      method: "POST",
      body: JSON.stringify({
        sessionId: String(sessionId),
        target: activeRow.key,
        match: editEntryRaw,
        content: editDraft
      })
    }).then(() => {
      setEditEntryRaw(null);
      load();
      flash(t("memoryTab.updated"));
    }).catch((error) => {
      setNotice({ kind: "error", text: error.message });
    }).finally(() => setEditSaving(false));
  };
  const moveEntry = (entry, op) => {
    if (activeRow === null || deleting) return;
    if (op === "archive") {
      const snippet = entry.text.length > 60 ? `${entry.text.slice(0, 60)}\u2026` : entry.text;
      if (!window.confirm(t("memoryTab.archiveConfirm", { snippet }))) return;
    }
    setDeleting(true);
    const path = op === "archive" ? "/api/memory/archive" : "/api/archive/promote";
    const target = op === "archive" ? activeRow.key : activeRow.key === "archive-memory" ? "memory" : activeRow.key === "archive-key" ? "key" : "user";
    void api2(path, {
      method: "POST",
      body: JSON.stringify({ sessionId: String(sessionId), target, match: entry.raw })
    }).then(() => {
      load();
      flash(op === "archive" ? t("memoryTab.archived") : t("memoryTab.promoted"));
    }).catch((error) => {
      setNotice({ kind: "error", text: error.message });
    }).finally(() => setDeleting(false));
  };
  const q = query.trim().toLowerCase();
  const activeRow = (files ?? []).find((row) => row.key === activeKey) ?? null;
  let activeEntries = null;
  let activeHidden = false;
  if (activeRow !== null && activeRow.available && activeRow.exists) {
    if (view === "raw" || !ENTRY_KEYS.has(activeRow.key)) {
      activeHidden = q !== "" && !activeRow.content.toLowerCase().includes(q);
    } else {
      const all = parseEntries(activeRow);
      activeEntries = q === "" ? all : all.filter((entry) => entryMatches(entry, q));
      activeHidden = q !== "" && activeEntries.length === 0;
    }
  }
  const pageCount = activeEntries === null ? 1 : Math.max(1, Math.ceil(activeEntries.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageEntries = activeEntries === null ? null : [...activeEntries].reverse().slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-panel", children: [
    notice !== null && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: `mt-notice mt-notice-${notice.kind}`, children: notice.text }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-file-tabs", role: "tablist", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": feature === "guide",
          className: feature === "guide" ? "mt-file-tab mt-file-tab-active" : "mt-file-tab",
          onClick: () => setFeature(feature === "guide" ? null : "guide"),
          children: t("memoryTab.feature.guide")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": feature === "suggestions",
          className: feature === "suggestions" ? "mt-file-tab mt-file-tab-active" : "mt-file-tab",
          onClick: () => setFeature(feature === "suggestions" ? null : "suggestions"),
          children: [
            t("memoryTab.feature.suggestions"),
            badge.suggestions > 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-feature-count", children: badge.suggestions })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-tab-sep", role: "presentation" }),
      files !== null && (files ?? []).map((row) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": row.key === activeKey,
          className: row.key === activeKey ? "mt-file-tab mt-file-tab-active" : "mt-file-tab",
          onClick: () => {
            setActiveKey(row.key);
            setFeature(null);
            setPage(0);
          },
          children: row.title
        },
        row.key
      ))
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("p", { className: "mt-warning", children: [
      "\u26A0\uFE0F ",
      t("memoryTab.warning")
    ] }),
    cwd !== null && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("p", { className: "mt-cwd", children: [
      t("memoryTab.cwd"),
      ": ",
      cwd
    ] }),
    feature !== null ? feature === "guide" ? (
      // 记忆专属指南：详细介绍记忆 Tab 自己的功能（五轨/文件页签/分支/
      // 编辑维护/待确认建议机制）。整体插件指南在「Memory Evolve 设置」Tab。
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(TabGuideView, { sections: memoryGuideSections(t) })
    ) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
      MemoryQueueView,
      {
        t,
        feature: "suggestions",
        onChanged: () => {
          pollBadge();
          window.dispatchEvent(new CustomEvent("dsh-memory-evolve:badge-change"));
        }
      }
    ) : files === null ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { className: "mt-muted", children: t("memoryTab.loading") }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_jsx_runtime3.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-toolbar", children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-view-toggle", role: "group", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
            "button",
            {
              type: "button",
              className: view === "pretty" ? "mt-view-btn mt-view-btn-active" : "mt-view-btn",
              onClick: () => setView("pretty"),
              children: t("memoryTab.viewPretty")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
            "button",
            {
              type: "button",
              className: view === "raw" ? "mt-view-btn mt-view-btn-active" : "mt-view-btn",
              onClick: () => setView("raw"),
              children: t("memoryTab.viewRaw")
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
          "input",
          {
            type: "search",
            className: "mt-search",
            value: query,
            placeholder: t("memoryTab.searchPlaceholder"),
            onChange: (event) => {
              setQuery(event.target.value);
              setPage(0);
            }
          }
        )
      ] }),
      q !== "" && activeHidden && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { className: "mt-empty", children: t("memoryTab.noResults") }),
      activeRow !== null && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-card", children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-card-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-card-title", children: activeRow.title }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-badge mt-badge-ro", children: t("memoryTab.readonly") }),
          activeEntries !== null && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-badge mt-badge-count", children: t("memoryTab.entryCount", { count: activeEntries.length }) }),
          activeRow.path !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-card-path", title: activeRow.path, children: activeRow.path }),
          activeRow.available && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-card-actions", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("button", { type: "button", className: "mt-btn", onClick: () => openWithSystem(activeRow), children: t("memoryTab.open") }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("p", { className: "mt-card-desc", children: [
          t(`memoryTab.desc.${activeRow.key}`),
          activeRow.key === "key" && branch !== null && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "mt-card-desc-branch", children: [
            " ",
            t("memoryTab.keyBranchInfo", { branch })
          ] })
        ] }),
        activeRow.key === "key" && activeRow.available && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-key-add", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
            "textarea",
            {
              className: "mt-key-input",
              rows: 2,
              value: keyDraft,
              placeholder: t("memoryTab.keyAddPlaceholder"),
              onChange: (event) => setKeyDraft(event.target.value)
            }
          ),
          branches.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-key-scope", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "mt-key-scope-label", children: [
              t("memoryTab.keyScope"),
              ":"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("label", { className: "mt-scope-opt", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "input",
                {
                  type: "checkbox",
                  checked: keyScope.length === 0,
                  onChange: () => setKeyScope([])
                }
              ),
              t("memoryTab.keyScopeAll")
            ] }),
            branches.map((b) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("label", { className: "mt-scope-opt", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "input",
                {
                  type: "checkbox",
                  checked: keyScope.includes(b),
                  onChange: () => toggleKeyScopeBranch(b)
                }
              ),
              b
            ] }, b))
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-key-add-foot", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-key-help", children: t("memoryTab.keyAddHelp") }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("label", { className: "mt-key-dsh-opt", title: t("memoryTab.dshOnlyHint"), children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "input",
                {
                  type: "checkbox",
                  checked: keyDshOnly,
                  onChange: (event) => setKeyDshOnly(event.target.checked)
                }
              ),
              t("memoryTab.dshOnlyAdd")
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
              "button",
              {
                type: "button",
                className: "mt-btn mt-btn-primary",
                disabled: keySaving || keyDraft.trim() === "",
                onClick: saveKey,
                children: t("memoryTab.keyAdd")
              }
            )
          ] })
        ] }),
        (activeRow.key === "memory" || activeRow.key === "user") && activeRow.available && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-key-add", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
            "textarea",
            {
              className: "mt-key-input",
              rows: 2,
              value: globalDrafts[activeRow.key] ?? "",
              placeholder: activeRow.key === "memory" ? t("memoryTab.memoryAddPlaceholder") : t("memoryTab.userAddPlaceholder"),
              onChange: (event) => setGlobalDrafts((prev) => ({ ...prev, [activeRow.key]: event.target.value }))
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-key-add-foot", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-key-help", children: t("memoryTab.memoryUserAddHelp") }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
              "button",
              {
                type: "button",
                className: "mt-btn mt-btn-primary",
                disabled: globalSaving || (globalDrafts[activeRow.key] ?? "").trim() === "",
                onClick: () => {
                  void saveGlobal(activeRow.key);
                },
                children: t("memoryTab.memoryAdd")
              }
            )
          ] })
        ] }),
        !activeRow.available ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { className: "mt-muted", children: t("memoryTab.noCwd") }) : !activeRow.exists ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("pre", { className: "mt-content", children: t("memoryTab.empty") }) : activeEntries === null ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("pre", { className: "mt-content", children: activeRow.content }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "mt-entries", children: (pageEntries ?? []).map((entry, index) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-entry", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-entry-head", children: [
            entry.time !== null && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-entry-time", children: entry.time }),
            entry.branch !== null && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-entry-branch mt-entry-branch-tag", title: t("memoryTab.gitBranch"), children: entry.branch }),
            entry.tag !== null && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-entry-tag", title: t("memoryTab.projectTag"), children: entry.tag }),
            entry.dshOnly && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "mt-entry-dsh-only", title: t("memoryTab.dshOnlyHint"), children: [
              "\u{1F512} ",
              t("memoryTab.dshOnly")
            ] }),
            activeRow.key === "key" && branches.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
              "button",
              {
                type: "button",
                className: entry.branches === null ? "mt-entry-branch mt-entry-branch-all" : "mt-entry-branch",
                title: entry.branches === null ? t("memoryTab.keyScopeAllHint") : t("memoryTab.keyScopeHint"),
                onClick: () => openScope(entry),
                children: [
                  t("memoryTab.keyScopeLabel"),
                  ": ",
                  entry.branches === null ? t("memoryTab.keyScopeAll") : entry.branches.join(", "),
                  " \u25BE"
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "mt-entry-ops", children: [
              (activeRow.key === "memory" || activeRow.key === "user" || activeRow.key === "key") && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "button",
                {
                  type: "button",
                  className: "mt-btn mt-entry-op",
                  title: t("memoryTab.archive"),
                  disabled: deleting,
                  onClick: () => moveEntry(entry, "archive"),
                  children: t("memoryTab.archive")
                }
              ),
              (activeRow.key === "archive-memory" || activeRow.key === "archive-user" || activeRow.key === "archive-key") && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "button",
                {
                  type: "button",
                  className: "mt-btn mt-entry-op",
                  title: t("memoryTab.promote"),
                  disabled: deleting,
                  onClick: () => moveEntry(entry, "promote"),
                  children: t("memoryTab.promote")
                }
              ),
              EDIT_KEYS.has(activeRow.key) && editEntryRaw !== entry.raw && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "button",
                {
                  type: "button",
                  className: "mt-btn mt-entry-op",
                  title: t("memoryTab.edit"),
                  disabled: deleting,
                  onClick: () => startEdit(entry),
                  children: t("memoryTab.edit")
                }
              ),
              (activeRow.key === "memory" || activeRow.key === "user" || activeRow.key === "key") && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "button",
                {
                  type: "button",
                  className: `mt-btn mt-entry-op${entry.dshOnly ? " mt-entry-dsh-on" : ""}`,
                  title: t("memoryTab.dshOnlyToggleHint"),
                  disabled: deleting,
                  onClick: () => toggleDshOnly(entry),
                  children: entry.dshOnly ? t("memoryTab.dshOnlyOff") : t("memoryTab.dshOnlyOn")
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "button",
                {
                  type: "button",
                  className: "mt-btn mt-entry-del",
                  title: t("memoryTab.delete"),
                  disabled: deleting,
                  onClick: () => deleteEntry(entry),
                  children: t("memoryTab.delete")
                }
              )
            ] })
          ] }),
          editEntryRaw === entry.raw ? /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-entry-edit", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
              "textarea",
              {
                className: "mt-item-edit",
                rows: 3,
                value: editDraft,
                onChange: (event) => setEditDraft(event.target.value.replaceAll("\xA7", ""))
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-entry-edit-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-entry-edit-hint", children: t("memoryTab.editHint") }),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "button",
                {
                  type: "button",
                  className: "mt-btn mt-btn-primary",
                  disabled: editSaving || editDraft.trim() === "",
                  onClick: saveEdit,
                  children: t("memoryTab.save")
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("button", { type: "button", className: "mt-btn", disabled: editSaving, onClick: () => setEditEntryRaw(null), children: t("memoryTab.cancel") })
            ] })
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { className: "mt-entry-text", children: entry.text }),
          activeRow.key === "key" && scopeEdit === entry.raw && branches.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-scope", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "mt-key-scope-label", children: [
              t("memoryTab.keyScope"),
              ":"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("label", { className: "mt-scope-opt", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "input",
                {
                  type: "checkbox",
                  checked: scopeDraft.length === 0,
                  onChange: () => setScopeDraft([])
                }
              ),
              t("memoryTab.keyScopeAll"),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("em", { className: "mt-scope-all-hint", children: t("memoryTab.keyScopeAllWeight") })
            ] }),
            branches.map((b) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("label", { className: "mt-scope-opt", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "input",
                {
                  type: "checkbox",
                  checked: scopeDraft.includes(b),
                  onChange: () => toggleScopeBranch(b)
                }
              ),
              b
            ] }, b)),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "mt-scope-actions", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "button",
                {
                  type: "button",
                  className: "mt-btn mt-btn-primary",
                  disabled: scopeSaving,
                  onClick: saveScope,
                  children: t("memoryTab.keyScopeSave")
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("button", { type: "button", className: "mt-btn", disabled: scopeSaving, onClick: () => setScopeEdit(null), children: t("memoryTab.keyScopeCancel") })
            ] })
          ] })
        ] }, index)) }),
        activeEntries !== null && pageCount > 1 && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "mt-pager", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
            "button",
            {
              type: "button",
              className: "mt-btn",
              disabled: safePage <= 0,
              onClick: () => setPage(safePage - 1),
              children: t("memoryTab.pagePrev")
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "mt-pager-info", children: t("memoryTab.pageInfo", { page: safePage + 1, total: pageCount, count: activeEntries.length }) }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
            "button",
            {
              type: "button",
              className: "mt-btn",
              disabled: safePage >= pageCount - 1,
              onClick: () => setPage(safePage + 1),
              children: t("memoryTab.pageNext")
            }
          )
        ] }),
        activeRow.truncated && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { className: "mt-muted", children: t("memoryTab.truncated") })
      ] })
    ] })
  ] });
}

// src/client/SettingsTabView.tsx
var import_react4 = require("react");

// src/client/VersionTabView.tsx
var import_react3 = require("react");
var import_jsx_runtime4 = require("react/jsx-runtime");
async function fetchStatus(force) {
  const res = await fetch(`/memory-evolve/api/update/status${force ? "?force=1" : ""}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}
function formatTime2(ms) {
  if (typeof ms !== "number" || Number.isNaN(ms)) return "\u2014";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function VersionTabView(props) {
  const { t } = props;
  const [state, setState] = (0, import_react3.useState)(null);
  const [releaseNotes, setReleaseNotes] = (0, import_react3.useState)("");
  const [checking, setChecking] = (0, import_react3.useState)(false);
  const [updating, setUpdating] = (0, import_react3.useState)(false);
  const [error, setError] = (0, import_react3.useState)(null);
  const refresh = (force) => {
    setError(null);
    if (force) setChecking(true);
    fetchStatus(force).then((data) => {
      setState(data);
      window.dispatchEvent(new CustomEvent("dsh-memory-evolve:badge-change"));
    }).catch((err) => setError({ code: "network", message: err instanceof Error ? err.message : "network error" })).finally(() => setChecking(false));
  };
  (0, import_react3.useEffect)(() => {
    refresh(false);
  }, []);
  const doUpdate = () => {
    if (updating || !state?.latestTag) return;
    setUpdating(true);
    setError(null);
    void fetch("/memory-evolve/api/update", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedTag: state.latestTag })
    }).then(async (res) => {
      const outcome = await res.json();
      if (!res.ok || !outcome.ok) {
        setError({ code: outcome.code ?? "unknown", message: outcome.error ?? "" });
        return;
      }
      setReleaseNotes(outcome.releaseNotes ?? "");
      setState({ ...state ?? {}, restartRequired: true });
      try {
        const data = await fetchStatus(false);
        setState(data);
      } catch {
      }
      setError(null);
      window.dispatchEvent(new CustomEvent("dsh-memory-evolve:badge-change"));
    }).catch((err) => setError({ code: "network", message: err instanceof Error ? err.message : "network error" })).finally(() => setUpdating(false));
  };
  const busy = checking || updating || state === null;
  const noteText = state?.noteCode ? t(`version.note.${state.noteCode}`) : "";
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "me-panel", children: [
    state?.restartRequired === true && /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "me-notice me-notice-warn", role: "alert", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("strong", { children: t("version.restart.title") }),
      "\uFF1A",
      t("version.restart.hint")
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "me-block", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "me-group", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "me-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "me-field-label", children: t("version.current") }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "me-field-value", children: state?.localTag ?? "\u2014" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "me-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "me-field-label", children: t("version.latest") }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "me-field-value", children: state?.latestTag ?? "\u2014" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "me-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "me-field-label", children: t("version.statusLabel") }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "me-field-value", children: state === null ? t("version.loading") : t(`version.status.${state.status ?? "unknown"}`) })
      ] }),
      noteText !== "" && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "me-help", children: noteText }),
      state?.lastError && /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("p", { className: "me-help", children: [
        t("version.lastError"),
        "\uFF1A",
        state.lastError.message ?? state.lastError.kind ?? "\u2014"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("p", { className: "me-help", children: [
        t("version.checkTime"),
        "\uFF1A",
        formatTime2(state?.lastSuccessAt ?? state?.lastAttemptAt)
      ] })
    ] }) }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "me-block", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "me-btn", disabled: busy, onClick: () => refresh(true), children: checking ? t("version.checking") : t("version.checkNow") }),
      state?.status === "outdated" && state.latestTag && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", className: "me-btn me-btn-primary", disabled: busy, onClick: doUpdate, children: updating ? t("version.updating") : t("version.updateNow", { tag: state.latestTag }) }),
      error && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "me-notice me-notice-error", role: "alert", children: t(`version.error.${error.code}`, { message: error.message }) })
    ] }),
    (releaseNotes !== "" || state?.lastUpdated?.notes) && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "me-block", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "me-group", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "me-field", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "me-field-label", children: t("version.releaseNotes") }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "me-field-value me-notes-pre", children: state?.lastUpdated?.notes ?? releaseNotes })
    ] }) }) }),
    state?.status === "unsupported" && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "me-block", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "me-help", children: t("version.unsupported.hint") }) })
  ] });
}

// src/client/SettingsTabView.tsx
var import_jsx_runtime5 = require("react/jsx-runtime");
var persistedSettingsFeature = null;
function SettingsTabView(props) {
  const { t } = props;
  const [feature, setFeature] = (0, import_react4.useState)(persistedSettingsFeature ?? "guide");
  (0, import_react4.useEffect)(() => {
    persistedSettingsFeature = feature;
  }, [feature]);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "mt-panel", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "mt-file-tabs", role: "tablist", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": feature === "guide",
          className: feature === "guide" ? "mt-file-tab mt-file-tab-active" : "mt-file-tab",
          onClick: () => setFeature("guide"),
          children: t("settingsTab.feature.guide")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": feature === "config",
          className: feature === "config" ? "mt-file-tab mt-file-tab-active" : "mt-file-tab",
          onClick: () => setFeature("config"),
          children: t("settingsTab.feature.config")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": feature === "version",
          className: feature === "version" ? "mt-file-tab mt-file-tab-active" : "mt-file-tab",
          onClick: () => setFeature("version"),
          children: t("settingsTab.feature.version")
        }
      )
    ] }),
    feature === "version" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(VersionTabView, { t }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      MemoryQueueView,
      {
        t,
        feature,
        onChanged: () => {
          window.dispatchEvent(new CustomEvent("dsh-memory-evolve:badge-change"));
        }
      }
    )
  ] });
}

// src/client/SyncView.tsx
var import_react5 = require("react");
var import_jsx_runtime6 = require("react/jsx-runtime");
var API = "/memory-evolve/memory-sync";
var GLOBAL_FILESET = { memory: "memory-global", user: "user-global", daily: "daily-global", todo: "todo-global" };
var GLOBAL_TRACK_LABEL = {
  memory: "syncTab.global.trackMemory",
  user: "syncTab.global.trackUser",
  daily: "syncTab.global.trackDaily",
  todo: "syncTab.global.trackTodo"
};
async function api3(path, init) {
  const res = await fetch(`${API}${path}`, {
    headers: { "content-type": "application/json" },
    ...init
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return res.json();
}
function clamp(text, max = 60) {
  if (text === null) {
    return typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("en") ? "(none)" : "\uFF08\u65E0\uFF09";
  }
  const flat = text.replace(/\s+/g, " ");
  return flat.length > max ? `${flat.slice(0, max)}\u2026` : flat;
}
function SyncView(props) {
  const { t, sessionId } = props;
  const [status, setStatus] = (0, import_react5.useState)(null);
  const [conflicts, setConflicts] = (0, import_react5.useState)([]);
  const [globalConflicts, setGlobalConflicts] = (0, import_react5.useState)({});
  const [busy, setBusy] = (0, import_react5.useState)(false);
  const [notice, setNotice] = (0, import_react5.useState)(null);
  const [initialized, setInitialized] = (0, import_react5.useState)(false);
  const [feature, setFeature] = (0, import_react5.useState)("project");
  const [remoteUrl, setRemoteUrl] = (0, import_react5.useState)("");
  const remoteUrlEdited = (0, import_react5.useRef)(false);
  const [remoteOn, setRemoteOn] = (0, import_react5.useState)(false);
  const refresh = (0, import_react5.useCallback)(async () => {
    try {
      const [s, c] = await Promise.all([
        api3(`/status?sessionId=${encodeURIComponent(sessionId)}`),
        api3(`/conflicts?sessionId=${encodeURIComponent(sessionId)}`)
      ]);
      const nextStatus = "status" in s && s.status !== void 0 ? s.status : s;
      setStatus(nextStatus);
      if (!remoteUrlEdited.current) setRemoteUrl(nextStatus.global?.url ?? "");
      setRemoteOn(nextStatus.global?.enabled === true);
      setConflicts(c.conflicts ?? []);
      const gMap = {};
      const gCounts = nextStatus.global?.conflicts ?? {};
      const gTracks = Object.keys(gCounts).filter((track) => (gCounts[track] ?? 0) > 0);
      await Promise.all(gTracks.map(async (track) => {
        const fileset = GLOBAL_FILESET[track];
        if (!fileset) return;
        const r = await api3(`/conflicts?sessionId=${encodeURIComponent(sessionId)}&fileset=${encodeURIComponent(fileset)}`);
        gMap[track] = r.conflicts ?? [];
      }));
      setGlobalConflicts(gMap);
    } catch (error) {
      setNotice({ kind: "error", text: t("syncTab.loadFailed", { message: error.message }) });
    } finally {
      setInitialized(true);
    }
  }, [sessionId, t]);
  (0, import_react5.useEffect)(() => {
    remoteUrlEdited.current = false;
    setRemoteUrl("");
  }, [sessionId]);
  (0, import_react5.useEffect)(() => {
    void refresh();
  }, [refresh]);
  const run = async (op) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await op();
      const r = result;
      setNotice({ kind: r.ok === false ? "error" : "ok", text: r.text ?? "ok" });
    } catch (error) {
      setNotice({ kind: "error", text: error.message });
    } finally {
      setBusy(false);
      void refresh();
    }
  };
  const setProjectMode = async (mode) => {
    if (mode === "off") {
      const r2 = await api3("/off", { method: "POST", body: JSON.stringify({ sessionId }) });
      return r2;
    }
    if (mode === "shared") {
      if (status?.global?.enabled !== true || status?.global?.initialized !== true) {
        setFeature("remote");
        return { ok: false, text: t("syncTab.project.mode.shared.needRemote") };
      }
      const url = status.global.url;
      const r2 = await api3("/setup", { method: "POST", body: JSON.stringify({ sessionId, url }) });
      return r2;
    }
    const r = await api3("/setup", { method: "POST", body: JSON.stringify({ sessionId }) });
    return r;
  };
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "mt-panel", children: !initialized ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "bb-empty", children: t("syncTab.loading") }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
    notice !== null && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: notice.kind === "ok" ? "me-notice-ok" : "me-notice-error", children: notice.text }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "mt-file-tabs", role: "tablist", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": feature === "project",
          className: feature === "project" ? "mt-file-tab mt-file-tab-active" : "mt-file-tab",
          onClick: () => setFeature("project"),
          children: t("syncTab.tab.project")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": feature === "global",
          className: feature === "global" ? "mt-file-tab mt-file-tab-active" : "mt-file-tab",
          onClick: () => setFeature("global"),
          children: t("syncTab.tab.global")
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": feature === "remote",
          className: feature === "remote" ? "mt-file-tab mt-file-tab-active" : "mt-file-tab",
          onClick: () => setFeature("remote"),
          children: t("syncTab.tab.remote")
        }
      )
    ] }),
    feature === "project" && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "sv-section", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "sv-section-title", children: t("syncTab.section.project") }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: "8px" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { className: `sv-radio-row${status?.projectEnabled !== true ? " sv-radio-active" : ""}`, children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              "input",
              {
                type: "radio",
                name: "sync-project-mode",
                checked: status?.projectEnabled !== true,
                onChange: () => {
                  void run(() => setProjectMode("off"));
                }
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { style: { flex: 1 }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-label", children: t("syncTab.project.mode.off") }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-desc", children: t("syncTab.project.mode.off.desc") })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { className: `sv-radio-row${status?.projectEnabled === true && status?.remoteKind === "main-repo" ? " sv-radio-active" : ""}`, children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              "input",
              {
                type: "radio",
                name: "sync-project-mode",
                checked: status?.projectEnabled === true && status?.remoteKind === "main-repo",
                onChange: () => {
                  void run(() => setProjectMode("main"));
                }
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { style: { flex: 1 }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-label", children: t("syncTab.project.mode.main") }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-desc", children: t("syncTab.project.mode.main.desc") })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { className: `sv-radio-row${status?.projectEnabled === true && status?.remoteKind === "shared-repo" ? " sv-radio-active" : ""}`, children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              "input",
              {
                type: "radio",
                name: "sync-project-mode",
                checked: status?.projectEnabled === true && status?.remoteKind === "shared-repo",
                onChange: () => {
                  void run(() => setProjectMode("shared"));
                }
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { style: { flex: 1 }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-label", children: t("syncTab.project.mode.shared") }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-desc", children: t("syncTab.project.mode.shared.desc") })
            ] })
          ] })
        ] }),
        status?.projectEnabled === true && status?.initialized === true && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "sv-status", style: { marginTop: "10px" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("p", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("strong", { children: t("syncTab.status.remoteKind", { kind: status?.remoteKind === "main-repo" ? t("syncTab.status.remoteKindMain") : status?.remoteKind === "shared-repo" ? t("syncTab.status.remoteKindShared") : t("syncTab.status.remoteKindNone") }) }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("br", {}),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-status-url", children: status?.originUrl || t("syncTab.status.remoteKindNone") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("p", { children: [
            t("syncTab.status.branch", { branch: status?.remoteBranch ?? "?" }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("br", {}),
            t("syncTab.status.counts", {
              pending: String((status?.uncommitted ?? 0) + (status?.ahead ?? 0)),
              behind: String(status?.behind ?? 0),
              conflicts: String(status?.conflicts ?? 0)
            })
          ] }),
          status?.migrateFrom != null && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { children: t("syncTab.status.migrate", { dir: status.migrateFrom }) })
        ] }),
        status?.projectEnabled === true && status?.initialized === true && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "sv-actions", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn me-btn-primary", disabled: busy, onClick: () => {
            void run(() => api3("/sync", { method: "POST", body: JSON.stringify({ sessionId }) }));
          }, children: t("syncTab.actions.sync") }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn me-btn-ok", disabled: busy, onClick: () => {
            void run(() => api3("/sync", { method: "POST", body: JSON.stringify({ sessionId, push: true }) }));
          }, children: t("syncTab.actions.push") })
        ] }),
        status?.enabled === true && status?.projectEnabled === true && status?.initialized !== true && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "bb-meta", style: { marginTop: "8px" }, children: t("syncTab.status.notInit") })
      ] }),
      status?.enabled === true && conflicts.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "sv-section", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "sv-section-title", children: t("syncTab.conflicts.title", { count: conflicts.length }) }),
        conflicts.map((c) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "bb-session-line", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("strong", { children: [
              "#",
              c.index,
              " ",
              c.entryKey
            ] }),
            "\uFF08",
            c.file,
            "\uFF09\xB7 ",
            c.reason,
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("br", {}),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "bb-meta", children: [
              t("syncTab.conflicts.base"),
              "\uFF1A",
              clamp(c.base),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("br", {}),
              t("syncTab.conflicts.ours"),
              "\uFF1A",
              clamp(c.ours),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("br", {}),
              t("syncTab.conflicts.theirs"),
              "\uFF1A",
              clamp(c.theirs)
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "bb-actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn", disabled: busy, onClick: () => {
              void run(() => api3("/resolve", { method: "POST", body: JSON.stringify({ sessionId, index: c.index, choice: "ours" }) }));
            }, children: t("syncTab.conflicts.oursBtn") }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn", disabled: busy, onClick: () => {
              void run(() => api3("/resolve", { method: "POST", body: JSON.stringify({ sessionId, index: c.index, choice: "theirs" }) }));
            }, children: t("syncTab.conflicts.theirsBtn") }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn", disabled: busy, onClick: () => {
              void run(() => api3("/resolve", { method: "POST", body: JSON.stringify({ sessionId, index: c.index, choice: "both" }) }));
            }, children: t("syncTab.conflicts.bothBtn") })
          ] })
        ] }, c.index))
      ] })
    ] }),
    feature === "global" && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "sv-section", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "sv-section-title", children: t("syncTab.section.global") }),
      status?.global?.enabled === true && status?.global?.initialized === true ? /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
        [
          ["memory", "syncTab.global.trackMemory"],
          ["user", "syncTab.global.trackUser"],
          ["daily", "syncTab.global.trackDaily"],
          ["todo", "syncTab.global.trackTodo"]
        ].map(([track, labelKey]) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { className: "me-field", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "me-field-label", children: t(labelKey) }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "input",
            {
              type: "checkbox",
              className: "me-switch",
              checked: status.global?.tracks?.[track] === true,
              onChange: (event) => {
                const target = event.target.checked;
                void run(() => api3("/global-track", { method: "POST", body: JSON.stringify({ sessionId, track, on: target }) }));
              }
            }
          )
        ] }, track)),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("p", { className: "bb-meta", children: [
          t("syncTab.global.uncommitted", { n: String((status.global.uncommitted ?? 0) + (status.global.ahead ?? 0)) }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("br", {}),
          t("syncTab.global.hint")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "sv-actions", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn me-btn-primary", disabled: busy, onClick: () => {
            void run(() => api3("/global-sync", { method: "POST", body: JSON.stringify({ sessionId }) }));
          }, children: t("syncTab.global.sync") }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn me-btn-ok", disabled: busy, onClick: () => {
            void run(() => api3("/global-sync", { method: "POST", body: JSON.stringify({ sessionId, push: true }) }));
          }, children: t("syncTab.global.push") })
        ] }),
        Object.entries(globalConflicts).map(([track, items]) => items.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "sv-section", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "sv-section-title", children: t("syncTab.conflicts.titleGlobal", { track: t(GLOBAL_TRACK_LABEL[track] ?? "syncTab.global.title"), count: String(items.length) }) }),
          items.map((c) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "bb-session-line", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("strong", { children: [
                "#",
                c.index,
                " ",
                c.entryKey
              ] }),
              "\uFF08",
              c.file,
              "\uFF09\xB7 ",
              c.reason,
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("br", {}),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "bb-meta", children: [
                t("syncTab.conflicts.base"),
                "\uFF1A",
                clamp(c.base),
                /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("br", {}),
                t("syncTab.conflicts.ours"),
                "\uFF1A",
                clamp(c.ours),
                /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("br", {}),
                t("syncTab.conflicts.theirs"),
                "\uFF1A",
                clamp(c.theirs)
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "bb-actions", children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn", disabled: busy, onClick: () => {
                void run(() => api3("/resolve", { method: "POST", body: JSON.stringify({ sessionId, index: c.index, choice: "ours", fileset: GLOBAL_FILESET[track] }) }));
              }, children: t("syncTab.conflicts.oursBtn") }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn", disabled: busy, onClick: () => {
                void run(() => api3("/resolve", { method: "POST", body: JSON.stringify({ sessionId, index: c.index, choice: "theirs", fileset: GLOBAL_FILESET[track] }) }));
              }, children: t("syncTab.conflicts.theirsBtn") }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "button", className: "me-btn", disabled: busy, onClick: () => {
                void run(() => api3("/resolve", { method: "POST", body: JSON.stringify({ sessionId, index: c.index, choice: "both", fileset: GLOBAL_FILESET[track] }) }));
              }, children: t("syncTab.conflicts.bothBtn") })
            ] })
          ] }, `g-${track}-${c.index}`))
        ] }, `g-${track}`) : null)
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "bb-settings-desc", children: t("syncTab.global.notInit") })
    ] }),
    feature === "remote" && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "sv-section", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "sv-section-title", children: t("syncTab.section.remote") }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "bb-settings-desc", children: t("syncTab.remote.desc") }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: "8px" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { className: `sv-radio-row${!remoteOn ? " sv-radio-active" : ""}`, children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "input",
            {
              type: "radio",
              name: "sync-remote-enabled",
              checked: !remoteOn,
              onChange: () => {
                if (status?.global?.enabled === true) {
                  void run(() => api3("/global-remote", { method: "POST", body: JSON.stringify({ enabled: false }) }));
                } else {
                  setRemoteOn(false);
                }
              }
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { style: { flex: 1 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-label", children: t("syncTab.remote.mode.off") }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-desc", children: t("syncTab.remote.mode.off.desc") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("label", { className: `sv-radio-row${remoteOn ? " sv-radio-active" : ""}`, children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "input",
            {
              type: "radio",
              name: "sync-remote-enabled",
              checked: remoteOn,
              onChange: () => setRemoteOn(true)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { style: { flex: 1 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-label", children: t("syncTab.remote.mode.on") }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "sv-radio-desc", children: t("syncTab.remote.mode.on.desc") })
          ] })
        ] })
      ] }),
      remoteOn ? /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "sv-actions", style: { marginTop: "10px" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "input",
            {
              type: "text",
              className: "me-input",
              style: { flex: "1 1 360px", width: "auto", minWidth: "min(280px, 100%)" },
              placeholder: t("syncTab.remote.placeholder"),
              value: remoteUrl,
              onChange: (event) => {
                remoteUrlEdited.current = true;
                setRemoteUrl(event.target.value);
              }
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "button",
            {
              type: "button",
              className: "me-btn me-btn-primary",
              disabled: busy || remoteUrl.trim() === "",
              onClick: () => {
                void run(() => api3("/global-remote", { method: "POST", body: JSON.stringify({ url: remoteUrl.trim(), enabled: true }) }));
              },
              children: status?.global?.initialized === true && status?.global?.url !== "" ? t("syncTab.remote.modify") : t("syncTab.remote.save")
            }
          ),
          status?.global?.initialized === true && status?.global?.url !== "" && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "button",
            {
              type: "button",
              className: "me-btn me-btn-danger",
              disabled: busy,
              onClick: () => {
                void run(() => api3("/global-remote", { method: "POST", body: JSON.stringify({ enabled: false }) }));
              },
              children: t("syncTab.remote.disable")
            }
          )
        ] }),
        status?.global?.initialized === true && status?.global?.url !== "" && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "bb-meta", style: { marginTop: "8px" }, children: t("syncTab.remote.current", { url: status.global.url }) })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "bb-meta", style: { marginTop: "8px" }, children: t("syncTab.remote.switchHint") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "bb-empty", children: t("syncTab.footnote") })
  ] }) });
}

// src/client/styles.css
var styles_default = `/**\r
 * dsh-memory-evolve panel styles \u2014 DSH design tokens, \`me-\` prefix.\r
 * Colors come exclusively from --dsw-alias-* / --dsw-static-* tokens so the\r
 * panel follows the light/dark theme automatically (no hardcoded colors).\r
 */\r
\r
/* ---------- Root ---------- */\r
\r
.me-panel {\r
  height: 100%;\r
  box-sizing: border-box;\r
  display: flex;\r
  flex-direction: column;\r
  gap: 20px;\r
  overflow-y: auto;\r
  padding: 4px 2px 28px;\r
  font-family: var(--dsw-font-family, inherit);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
/* Inside the session memory tab: the panel is a sub-view, not a full-height\r
   settings column \u2014 cap its height so the tab never grows the page. */\r
.mt-panel .me-panel {\r
  height: auto;\r
  max-height: 62vh;\r
}\r
\r
/* ---------- Notice bar (success / error) ---------- */\r
\r
.me-notice {\r
  flex: none;\r
  display: flex;\r
  align-items: flex-start;\r
  gap: 8px;\r
  padding: 8px 12px;\r
  border-radius: 8px;\r
  font-size: 12px;\r
  line-height: 1.5;\r
}\r
\r
.me-notice::before {\r
  content: '';\r
  flex: none;\r
  width: 6px;\r
  height: 6px;\r
  margin-top: 6px;\r
  border-radius: 50%;\r
}\r
\r
.me-notice-ok {\r
  color: var(--dsw-alias-state-success-primary);\r
  background: var(--dsw-alias-state-success-tertiary);\r
  border: 1px solid var(--dsw-alias-state-success-primary);\r
}\r
.me-notice-ok::before {\r
  background: var(--dsw-alias-state-success-primary);\r
}\r
\r
.me-notice-error {\r
  color: var(--dsw-alias-state-error-primary);\r
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);\r
  border: 1px solid var(--dsw-alias-state-error-secondary);\r
}\r
.me-notice-error::before {\r
  background: var(--dsw-alias-state-error-primary);\r
}\r
\r
/* \u8B66\u544A\u63D0\u793A\uFF08\u672A\u6DF1\u5EA6\u6D4B\u8BD5\u7B49\u9700\u8981\u7528\u6237\u77E5\u60C5\u7684\u573A\u666F\uFF09 */\r
.me-notice-warn {\r
  color: var(--dsw-alias-state-warning-primary, #b8860b);\r
  background: color-mix(in srgb, #b8860b 10%, transparent);\r
  border: 1px solid color-mix(in srgb, #b8860b 40%, transparent);\r
}\r
.me-notice-warn::before {\r
  background: var(--dsw-alias-state-warning-primary, #b8860b);\r
}\r
\r
/* ---------- Section cards ---------- */\r
\r
.me-block {\r
  flex: none;\r
  display: flex;\r
  flex-direction: column;\r
  gap: 10px;\r
  padding: 14px;\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  border-radius: 12px;\r
  background: var(--dsw-alias-bg-layer-1);\r
}\r
\r
.me-block-head {\r
  display: flex;\r
  align-items: center;\r
  gap: 8px;\r
}\r
\r
.me-heading {\r
  margin: 0;\r
  font-size: 13px;\r
  font-weight: 600;\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-count {\r
  flex: none;\r
  min-width: 18px;\r
  box-sizing: border-box;\r
  padding: 1px 6px;\r
  border-radius: 9px;\r
  font-size: 11px;\r
  line-height: 16px;\r
  text-align: center;\r
  color: var(--dsw-alias-state-business-primary);\r
  background: var(--dsw-alias-state-business-tertiary);\r
}\r
\r
.me-help {\r
  margin: -4px 0 0;\r
  font-size: 12px;\r
  line-height: 1.5;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
.me-muted {\r
  margin: 0;\r
  padding: 8px 0;\r
  font-size: 12px;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* Friendly empty state */\r
.me-empty {\r
  margin: 0;\r
  padding: 22px 12px;\r
  border: 1px dashed var(--dsw-alias-border-l3);\r
  border-radius: 10px;\r
  font-size: 12px;\r
  line-height: 1.5;\r
  text-align: center;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* ---------- Suggestion list (own scroll area) ---------- */\r
\r
.me-list {\r
  margin: 0;\r
  padding: 0 2px 0 0;\r
  list-style: none;\r
  display: flex;\r
  flex-direction: column;\r
  gap: 10px;\r
  max-height: 380px;\r
  overflow-y: auto;\r
}\r
\r
.me-item {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 8px;\r
  padding: 10px 12px;\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  border-radius: 10px;\r
  background: var(--dsw-alias-bg-base);\r
  transition: border-color 120ms ease;\r
}\r
\r
.me-item:hover {\r
  border-color: var(--dsw-alias-border-l3);\r
}\r
\r
.me-item-head {\r
  display: flex;\r
  align-items: center;\r
  gap: 8px;\r
  min-width: 0;\r
}\r
\r
.me-badge {\r
  flex: none;\r
  max-width: 45%;\r
  padding: 1px 8px;\r
  border-radius: 9px;\r
  font-size: 10px;\r
  line-height: 16px;\r
  font-weight: 600;\r
  white-space: nowrap;\r
  overflow: hidden;\r
  text-overflow: ellipsis;\r
  color: var(--dsw-alias-state-business-primary);\r
  background: var(--dsw-alias-state-business-tertiary);\r
}\r
\r
.me-badge-hits {\r
  color: var(--dsw-alias-state-warn-primary);\r
  background: var(--dsw-alias-state-warn-tertiary);\r
}\r
\r
/* \u5F85\u786E\u8BA4\u5EFA\u8BAE\u7684\u76EE\u6807\u5FBD\u6807\uFF1A\u6309\u8F68\u7740\u8272\uFF0C\u9192\u76EE\u533A\u5206\u8981\u5199\u5165\u54EA\u7C7B\u8BB0\u5FC6 */\r
.me-badge-suggest {\r
  border: 1px solid transparent;\r
  font-size: 11px;\r
  line-height: 18px;\r
  padding: 1px 10px;\r
}\r
\r
.me-badge-suggest-memory {\r
  color: var(--dsw-static-blue-5, #3b82f6);\r
  background: color-mix(in srgb, var(--dsw-static-blue-5, #3b82f6) 16%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-blue-5, #3b82f6) 45%, transparent);\r
}\r
\r
.me-badge-suggest-user {\r
  color: var(--dsw-static-green-5, #16a34a);\r
  background: color-mix(in srgb, var(--dsw-static-green-5, #16a34a) 16%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-green-5, #16a34a) 45%, transparent);\r
}\r
\r
.me-badge-suggest-key {\r
  color: var(--dsw-static-amber-6, #d97706);\r
  background: color-mix(in srgb, var(--dsw-static-amber-5, #f59e0b) 18%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-amber-5, #f59e0b) 48%, transparent);\r
}\r
\r
.me-badge-suggest-todo {\r
  color: var(--dsw-static-purple-5, #9333ea);\r
  background: color-mix(in srgb, var(--dsw-static-purple-5, #9333ea) 16%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-purple-5, #9333ea) 45%, transparent);\r
}\r
\r
/* \u9879\u76EE\u7EA7\u5EFA\u8BAE\u7684\u6765\u6E90\u9879\u76EE\u5FBD\u6807\uFF08key / todo-project\uFF09\uFF1A\u4E2D\u6027\u8272 + \u865A\u7EBF\u8FB9\u6846\uFF0C\r
   \u89C6\u89C9\u4E0A\u533A\u522B\u4E8E"\u5199\u5165\u54EA\u7C7B\u8BB0\u5FC6"\u7684\u5F69\u8272\u76EE\u6807\u5FBD\u6807\u2014\u2014\u5B83\u6807\u6CE8\u7684\u662F"\u54EA\u4E2A\u9879\u76EE"\u3002 */\r
.me-badge-project {\r
  color: var(--dsw-alias-label-secondary);\r
  background: var(--dsw-alias-bg-layer-2);\r
  border: 1px dashed var(--dsw-alias-border-l3);\r
  max-width: 40%;\r
}\r
\r
/* \u91C7\u7EB3\u76EE\u6807\u9009\u62E9\u4E0B\u62C9\uFF08\u9ED8\u8BA4=AI \u63A8\u8350\u8F68\uFF0C\u53EF\u6539\u5206\u7C7B\uFF09 */\r
.me-pick-target {\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  border-radius: 6px;\r
  padding: 2px 6px;\r
  font-size: 11px;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
/* \u4F7F\u7528\u6307\u5357\u9762\u677F */\r
.me-guide {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 8px;\r
}\r
\r
.me-guide-row {\r
  display: flex;\r
  gap: 10px;\r
  align-items: flex-start;\r
  padding: 8px 10px;\r
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.25));\r
  border-radius: 8px;\r
  background: var(--dsw-alias-bg-l2, rgba(128, 128, 128, 0.06));\r
}\r
\r
.me-guide-icon {\r
  flex: none;\r
  font-size: 16px;\r
  line-height: 20px;\r
}\r
\r
.me-guide-body {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 2px;\r
  min-width: 0;\r
}\r
\r
.me-guide-body strong {\r
  font-size: 12px;\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-guide-body span {\r
  font-size: 12px;\r
  line-height: 1.55;\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.me-guide-sub {\r
  margin: 14px 0 6px;\r
  font-size: 12px;\r
  font-weight: 600;\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-guide-tips {\r
  margin: 0;\r
  padding-left: 18px;\r
  display: flex;\r
  flex-direction: column;\r
  gap: 4px;\r
  font-size: 12px;\r
  line-height: 1.55;\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.me-guide-loop {\r
  margin: 12px 0 0;\r
  font-size: 12px;\r
  font-weight: 600;\r
  color: var(--dsw-static-blue-5, #3b82f6);\r
}\r
\r
.me-item-time {\r
  flex: 1;\r
  min-width: 0;\r
  font-size: 11px;\r
  white-space: nowrap;\r
  overflow: hidden;\r
  text-overflow: ellipsis;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
.me-item-actions {\r
  flex: none;\r
  display: flex;\r
  gap: 6px;\r
}\r
\r
.me-item-edit {\r
  width: 100%;\r
  box-sizing: border-box;\r
  padding: 8px 10px;\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  border-radius: 8px;\r
  outline: none;\r
  background: var(--dsw-alias-bg-layer-1);\r
  color: var(--dsw-alias-label-primary);\r
  font-family: var(--dsw-font-family, inherit);\r
  font-size: 12px;\r
  line-height: 1.6;\r
  resize: vertical;\r
  transition: border-color 120ms ease, background-color 120ms ease;\r
}\r
\r
.me-item-edit:hover {\r
  border-color: var(--dsw-alias-border-l3);\r
}\r
\r
.me-item-edit:focus-visible {\r
  border-color: var(--dsw-alias-state-business-primary);\r
}\r
\r
.me-item-reason {\r
  margin: 0;\r
  padding-left: 8px;\r
  border-left: 2px solid var(--dsw-alias-border-l3);\r
  font-size: 11px;\r
  line-height: 1.5;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* Bulk actions: separated from the list by a hairline */\r
.me-bulk {\r
  display: flex;\r
  gap: 8px;\r
  padding-top: 10px;\r
  border-top: 1px solid var(--dsw-alias-border-l1);\r
}\r
\r
/* ---------- Buttons ---------- */\r
\r
.me-btn {\r
  display: inline-flex;\r
  align-items: center;\r
  justify-content: center;\r
  height: 26px;\r
  padding: 0 10px;\r
  border: 1px solid var(--dsw-alias-border-l3);\r
  border-radius: 6px;\r
  background: transparent;\r
  color: var(--dsw-alias-label-primary);\r
  font: inherit;\r
  font-size: 12px;\r
  white-space: nowrap;\r
  cursor: pointer;\r
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;\r
}\r
\r
.me-btn:hover:not(:disabled) {\r
  background: var(--dsw-alias-interactive-bg-hover);\r
}\r
\r
.me-btn:active:not(:disabled) {\r
  background: var(--dsw-alias-interactive-bg-active);\r
}\r
\r
.me-btn:disabled {\r
  opacity: 0.5;\r
  cursor: default;\r
}\r
\r
.me-btn-archive {\r
  border-color: var(--dsw-alias-border-l3);\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.me-btn-archive:hover:not(:disabled) {\r
  border-color: var(--dsw-alias-interactive-fg-default);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-archive-list {\r
  max-height: 320px;\r
  overflow-y: auto;\r
}\r
\r
.me-archive-content {\r
  margin: 0;\r
  padding: 10px 12px;\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  border-radius: 8px;\r
  background: var(--dsw-alias-bg-layer-1);\r
  font: inherit;\r
  font-size: 12px;\r
  line-height: 1.6;\r
  white-space: pre-wrap;\r
  word-break: break-word;\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-btn-ok {\r
  color: var(--dsw-alias-state-success-primary);\r
  border-color: var(--dsw-alias-state-success-primary);\r
}\r
.me-btn-ok:hover:not(:disabled) {\r
  background: var(--dsw-alias-state-success-tertiary);\r
}\r
\r
.me-btn-danger {\r
  color: var(--dsw-alias-state-error-primary);\r
}\r
.me-btn-danger:hover:not(:disabled) {\r
  background: var(--dsw-alias-interactive-bg-hover-danger);\r
  border-color: var(--dsw-alias-state-error-secondary);\r
}\r
\r
.me-btn-primary {\r
  border-color: transparent;\r
  background: var(--dsw-alias-button-primary-fill);\r
  color: var(--dsw-alias-label-primary-inverted);\r
  font-weight: 600;\r
}\r
.me-btn-primary:hover:not(:disabled) {\r
  background: var(--dsw-alias-button-primary-hover);\r
}\r
.me-btn-primary:disabled {\r
  background: var(--dsw-alias-button-primary-dimmed);\r
}\r
\r
.me-btn:focus-visible,\r
.me-switch:focus-visible,\r
.me-input:focus-visible,\r
.me-select:focus-visible {\r
  outline: 2px solid var(--dsw-alias-state-business-primary);\r
  outline-offset: 1px;\r
}\r
\r
/* ---------- Config form ---------- */\r
\r
.me-form {\r
  display: flex;\r
  flex-direction: column;\r
}\r
\r
/* Visual grouping: value rows vs. toggle rows, hairline between groups */\r
.me-group {\r
  display: flex;\r
  flex-direction: column;\r
}\r
.me-group + .me-group {\r
  margin-top: 8px;\r
  padding-top: 4px;\r
  border-top: 1px solid var(--dsw-alias-border-l1);\r
}\r
\r
.me-field {\r
  display: flex;\r
  align-items: center;\r
  justify-content: space-between;\r
  gap: 12px;\r
  padding: 7px 2px;\r
  font-size: 13px;\r
  color: var(--dsw-alias-label-primary);\r
  cursor: pointer;\r
}\r
\r
.me-field-label {\r
  flex: 1;\r
  min-width: 0;\r
  display: flex;\r
  flex-direction: column;\r
  gap: 2px;\r
}\r
\r
.me-field-hint {\r
  font-style: normal;\r
  font-size: 11px;\r
  line-height: 1.4;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* \u2500\u2500 \u957F\u6587\u672C\u9632\u6EA2\u51FA\uFF08issue #31\uFF0C2026-09-04\uFF09\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\r
 * \u79FB\u52A8\u7AEF\uFF08~400px \u89C6\u53E3\uFF09\u300CMemory Evolve \u8BBE\u7F6E\u300D\u9875\u4F1A\u88AB\u62C9\u957F\u6EA2\u51FA\uFF1A\u914D\u7F6E\u9879\r
 * \u8BF4\u660E\uFF08me-field-hint\uFF09\u3001\u7248\u672C\u53F7\uFF08me-field-value\uFF0C\u65E0\u7A7A\u683C\u957F\u4E32\u5982\r
 * dsh-v0.1.2-rc.1\uFF09\u7B49\u5728 flex \u884C\u5185\u4E0D\u6362\u884C\u3001\u6491\u7834\u7236\u5BB9\u5668\uFF0C\u6700\u540E\u4E00\u9879\u628A\u6574\u4E2A\r
 * \u9875\u9762\u9876\u51FA\u89C6\u53E3\u3002\u7ED9\u6587\u672C\u9762\u52A0\u300C\u4EFB\u610F\u4F4D\u7F6E\u65AD\u8BCD + \u8BCD\u5185\u6362\u884C\u300D\uFF0C\u4EFB\u4F55\u89C6\u53E3\u90FD\r
 * \u5B89\u5168\uFF08\u684C\u9762\u6587\u672C\u957F\u5EA6\u4E0D\u53D8\uFF0C\u7A84\u5C4F\u81EA\u52A8\u6362\u884C\u4E3A\u591A\u884C\uFF09\uFF1B\u63A7\u4EF6\u9650\u5BBD 100%\uFF0C\r
 * \u907F\u514D\u56FA\u5B9A\u5BBD\u5EA6 input/select \u5728\u7A84\u5C4F\u6EA2\u51FA\uFF08\u539F\u89C4\u5219\u53EA\u4F9D\u8D56 data-dsh-mobile\r
 * \u901A\u9053\uFF0C\u672A\u88C5 dsh-android-edapp \u7684\u79FB\u52A8\u7AEF\u6D4F\u89C8\u5668\u4E0D\u751F\u6548\u2014\u2014\u6B64\u89C4\u5219\u901A\u7528\uFF09\u3002 */\r
.me-field-label,\r
.me-field-hint,\r
.me-field-sub,\r
.me-field-value,\r
.me-heading,\r
.me-help {\r
  overflow-wrap: anywhere;\r
  word-break: break-word;\r
}\r
.me-input,\r
.me-select,\r
.me-todo-select,\r
.me-todo-date {\r
  max-width: 100%;\r
  box-sizing: border-box;\r
}\r
\r
/* \u6B21\u7EA7\u5F00\u5173\u884C\uFF08\u5B50\u529F\u80FD\u5F00\u5173\uFF0C\u5982 ws-coord \u7684\u5FEB\u7167/\u786C\u62E6\u622A\uFF09\uFF1A\u7F29\u8FDB + \u5F31\u5316\uFF0C\r
   \u89C6\u89C9\u4E0A\u4E0E\u4E3B\u5F00\u5173\uFF08\u6A21\u5757\u603B\u5F00\u5173\uFF09\u533A\u5206 */\r
.me-field-sub {\r
  padding-left: 18px;\r
  border-left: 2px solid var(--dsw-alias-border-l2);\r
  margin-left: 2px;\r
}\r
\r
/* \u88AB\u7981\u7528\u7684\u5F00\u5173\uFF08\u5982\u5E7F\u64AD\u5173\u65F6 ws-coord \u603B\u5F00\u5173\u4E0D\u53EF\u70B9\uFF09\uFF1A\u5F31\u5316\u63D0\u793A */\r
.me-switch:disabled {\r
  opacity: 0.4;\r
  cursor: not-allowed;\r
}\r
\r
/* Toggle switch (accent when on) */\r
.me-switch {\r
  appearance: none;\r
  flex: none;\r
  position: relative;\r
  width: 36px;\r
  height: 20px;\r
  margin: 0;\r
  border: 1px solid var(--dsw-alias-border-l3);\r
  border-radius: 10px;\r
  background: var(--dsw-alias-interactive-bg-active);\r
  cursor: pointer;\r
  transition: background-color 150ms ease, border-color 150ms ease;\r
}\r
\r
.me-switch::after {\r
  content: '';\r
  position: absolute;\r
  top: 2px;\r
  left: 2px;\r
  width: 14px;\r
  height: 14px;\r
  border-radius: 50%;\r
  background: var(--dsw-static-neutral-00);\r
  transition: transform 150ms ease;\r
}\r
\r
.me-switch:hover {\r
  border-color: var(--dsw-alias-border-l4);\r
}\r
\r
.me-switch:checked {\r
  border-color: var(--dsw-alias-state-business-primary);\r
  background: var(--dsw-alias-state-business-primary);\r
}\r
\r
.me-switch:checked::after {\r
  transform: translateX(16px);\r
}\r
\r
/* Number / select inputs, right-aligned and uniform width */\r
.me-input,\r
.me-select {\r
  flex: none;\r
  width: 120px;\r
  height: 28px;\r
  box-sizing: border-box;\r
  padding: 0 8px;\r
  border: 1px solid var(--dsw-alias-border-l3);\r
  border-radius: 6px;\r
  outline: none;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
  font: inherit;\r
  font-size: 12px;\r
  transition: border-color 120ms ease;\r
}\r
\r
.me-input:hover,\r
.me-select:hover {\r
  border-color: var(--dsw-alias-border-l4);\r
}\r
\r
.me-select {\r
  cursor: pointer;\r
}\r
\r
.me-actions {\r
  display: flex;\r
  /* 2026-08-14 \u7528\u6237\u53CD\u9988\uFF1A\u4FDD\u5B58\u6309\u94AE\u5C45\u4E2D\u5BF9\u9F50 */\r
  justify-content: center;\r
  gap: 8px;\r
  margin-top: 8px;\r
  padding-top: 12px;\r
  border-top: 1px solid var(--dsw-alias-border-l1);\r
}\r
\r
/* \u914D\u7F6E\u4FDD\u5B58\u6309\u94AE\u52A0\u5927\uFF082026-08-14 \u7528\u6237\u53CD\u9988\uFF1A\u5927\u4E00\u70B9\u66F4\u9192\u76EE\uFF09 */\r
.me-actions .me-btn {\r
  font-size: 14px;\r
  padding: 9px 32px;\r
  border-radius: 8px;\r
}\r
\r
/* ---------- Open-files button grid ---------- */\r
\r
.me-reveal-grid {\r
  display: grid;\r
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));\r
  gap: 8px;\r
}\r
\r
.me-btn-reveal {\r
  justify-content: flex-start;\r
  height: 30px;\r
  padding: 0 10px;\r
  color: var(--dsw-alias-label-secondary);\r
  overflow: hidden;\r
  text-overflow: ellipsis;\r
}\r
\r
.me-btn-reveal:hover:not(:disabled) {\r
  color: var(--dsw-alias-label-primary);\r
  border-color: var(--dsw-alias-state-business-primary);\r
}\r
\r
/* ---------- Scrollbars (token-driven, fall back to border color) ---------- */\r
\r
.me-panel::-webkit-scrollbar,\r
.me-list::-webkit-scrollbar {\r
  width: 8px;\r
}\r
\r
.me-panel::-webkit-scrollbar-thumb,\r
.me-list::-webkit-scrollbar-thumb {\r
  border-radius: 4px;\r
  background: var(--dsw-alias-scrollbar-bg-l1, var(--dsw-alias-border-l3));\r
}\r
\r
.me-panel::-webkit-scrollbar-thumb:hover,\r
.me-list::-webkit-scrollbar-thumb:hover {\r
  background: var(--dsw-alias-scrollbar-hover-l1, var(--dsw-alias-border-l4));\r
}\r
\r
.me-panel::-webkit-scrollbar-track,\r
.me-list::-webkit-scrollbar-track {\r
  background: transparent;\r
}\r
\r
/* ---- memory tab (conversation.view) ---- */\r
\r
/* DSH 0.1.2-rc \u8D77\uFF0C\u4F1A\u8BDD\u5217\u4E24\u4FA7\u6E32\u67D3\u300C\u62C9\u5BBD\u300D\u7528\u7684\u5BBD\u5EA6\u624B\u67C4\uFF1Aabsolute \u5168\u9AD8\u3001\r
 * z-index 8\u3001\u62E6\u622A\u70B9\u51FB\u7684 col-resize \u7AD6\u6761\uFF0C\u5143\u7D20\u5E26 [data-width-handle]\r
 * \uFF08ConversationRoot.tsx \u7684 .widthHandle\uFF0C\u4F4D\u4E8E .body \u5185\uFF09\u3002\u63D2\u4EF6\u7684\u7BA1\u7406 Tab\r
 * \u90FD\u662F**\u5360\u6EE1\u6574\u5217\u5BBD**\u7684\u9762\u677F\uFF08\u4E0D\u968F --dsh-chat-content-width \u6536\u7A84\uFF09\uFF0C\u628A\u5BF9\u8BDD\r
 * \u6846\u62C9\u5BBD\u540E\u624B\u67C4\u6761\u8D34\u8FD1\u9762\u677F\u8FB9\u7F18\uFF0C\u6B63\u597D\u538B\u4F4F\u9876\u90E8\u5B50\u5BFC\u822A\u884C\uFF08\u6307\u5357 / \u5168\u5C40\u89C4\u5219\r
 * AGENTS.md \u2026\uFF09\uFF0C\u5BFC\u81F4\u906E\u6321\u3001\u65E0\u6CD5\u70B9\u51FB\uFF08issue #40\uFF09\u3002\r
 *\r
 * \u5904\u7406\u65B9\u5F0F\u4E0E DSH \u5B98\u65B9\u5BF9\u5168\u5BBD overlay \u89C6\u56FE\u7684\u5148\u4F8B\u4E00\u81F4\u2014\u2014\u5B98\u65B9\u5728\r
 * ConversationRoot.module.css \u7528\r
 * .root:has([data-conversation-composer-overlay]) .widthHandle{display:none}\r
 * \u5173\u6389\u624B\u67C4\u3002\u8FD9\u91CC\u5BF9\u63D2\u4EF6\u7684\u5168\u5BBD\u89C6\u56FE\u505A\u540C\u7B49\u5904\u7406\uFF1A\u4EFB\u4E00\u63D2\u4EF6 Tab \u6302\u8F7D\u671F\u95F4\u9690\u85CF\r
 * \u624B\u67C4\uFF0C\u5207\u56DE\u4F1A\u8BDD\u7B49\u5176\u5B83\u89C6\u56FE\u65F6\u81EA\u52A8\u6062\u590D\u3002\u62C9\u5BBD\u504F\u597D\uFF08--dsh-chat-user-width\uFF09\r
 * \u672C\u8EAB\u4E0D\u53D7\u5F71\u54CD\uFF0C\u56DE\u4F1A\u8BDD Tab \u4ECD\u53EF\u7EE7\u7EED\u62D6\u62FD\u3002\r
 *\r
 * \u9009\u62E9\u5668\u7528 [data-phase] \u5C5E\u6027\u800C\u975E CSS-module \u54C8\u5E0C\u7C7B\u540D\uFF08.root \u88AB\u54C8\u5E0C\u5316\uFF0C\r
 * \u9009\u4E0D\u4E2D\uFF09\uFF1B[data-phase] \u5728 DSH \u91CC\u975E\u552F\u4E00\uFF08ConnectionIndicator/InputBar\r
 * \u4E5F\u6709\uFF09\uFF0C\u4F46\u5B83\u4EEC\u4E0D\u542B\u4E0B\u5217\u6839\u5BB9\u5668\uFF0C\u4E0D\u4F1A\u8BEF\u4F24\u3002\r
 *\r
 * \u8986\u76D6\u6E05\u5355 = \u63D2\u4EF6\u5168\u90E8 conversation.view \u89C6\u56FE\u7684\u6839\u5BB9\u5668\u7C7B\u540D\uFF1A\r
 *   .mt-panel  \u8BB0\u5FC6 / \u6280\u80FD / \u5F85\u529E / \u8BBE\u7F6E / \u6A21\u578B / \u540C\u6B65\r
 *   .me-panel  UI \u8BBE\u7F6E / \u7248\u672C / \u6307\u5357\r
 *   .coi-root  COI \u8C03\u5EA6      .bb-pane  \u4F1A\u8BDD\u5E7F\u64AD\r
 *   .pm-root   \u63D0\u793A\u8BCD\u5E93      .bm-panel \u4F1A\u8BDD\u4E66\u7B7E\r
 * \u26A0 \u65B0\u589E Tab \u82E5\u4F7F\u7528\u65B0\u7684\u6839\u5BB9\u5668\u7C7B\u540D\uFF0C\u9700\u540C\u6B65\u52A0\u5165\u6B64\u5217\u8868\uFF0C\u5426\u5219\u8BE5 Tab \u4ECD\u4F1A\u88AB\r
 *   \u624B\u67C4\u906E\u6321\u3002\r
 */\r
[data-phase]:has(.mt-panel, .me-panel, .coi-root, .bb-pane, .pm-root, .bm-panel) [data-width-handle] {\r
  display: none;\r
}\r
\r
.mt-panel {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 10px;\r
  padding: 6px 12px 12px;\r
  overflow-y: auto;\r
  height: 100%;\r
  box-sizing: border-box;\r
}\r
\r
.mt-notice {\r
  padding: 8px 12px;\r
  border-radius: 8px;\r
  font-size: 12px;\r
  line-height: 1.5;\r
}\r
\r
.mt-notice-ok {\r
  color: var(--dsw-alias-state-success-primary);\r
  background: var(--dsw-alias-state-success-tertiary);\r
}\r
\r
.mt-notice-error {\r
  color: var(--dsw-alias-state-error-primary);\r
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);\r
  border: 1px solid var(--dsw-alias-state-error-secondary);\r
}\r
\r
.mt-cwd {\r
  margin: 0;\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-tertiary);\r
  white-space: nowrap;\r
  overflow: hidden;\r
  text-overflow: ellipsis;\r
}\r
\r
.mt-muted {\r
  margin: 0;\r
  font-size: 12px;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
.mt-list {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 12px;\r
}\r
\r
.mt-card {\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  border-radius: 12px;\r
  padding: 12px;\r
  display: flex;\r
  flex-direction: column;\r
  gap: 8px;\r
  background: var(--dsw-alias-bg-layer-1);\r
}\r
\r
.mt-card-head {\r
  display: flex;\r
  align-items: center;\r
  gap: 8px;\r
  min-width: 0;\r
}\r
\r
/* \u6BCF\u4E2A\u6587\u4EF6\u9875\u7B7E\u9876\u90E8\u7684\u4E00\u884C\u5C0F\u5B57\u8BF4\u660E\uFF08\u4F5C\u7528\u4E0E\u673A\u5236\uFF09 */\r
.mt-card-desc {\r
  margin: 0;\r
  font-size: 11px;\r
  line-height: 1.5;\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.mt-card-title {\r
  flex: none;\r
  font-size: 13px;\r
  font-weight: 600;\r
}\r
\r
.mt-badge {\r
  flex: none;\r
  padding: 1px 8px;\r
  border-radius: 9px;\r
  font-size: 10px;\r
  line-height: 16px;\r
  font-weight: 600;\r
}\r
\r
.mt-badge-ro {\r
  color: var(--dsw-alias-label-secondary);\r
  background: var(--dsw-alias-interactive-bg-active);\r
}\r
\r
.mt-card-path {\r
  flex: 1;\r
  min-width: 0;\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-tertiary);\r
  white-space: nowrap;\r
  overflow: hidden;\r
  text-overflow: ellipsis;\r
  direction: rtl;\r
  text-align: left;\r
}\r
\r
.mt-card-actions {\r
  flex: none;\r
}\r
\r
.mt-btn {\r
  padding: 3px 10px;\r
  border-radius: 6px;\r
  border: 1px solid var(--dsw-alias-border-l3);\r
  background: transparent;\r
  color: var(--dsw-alias-label-primary);\r
  font-size: 12px;\r
  cursor: pointer;\r
}\r
\r
.mt-btn:disabled {\r
  opacity: 0.5;\r
  cursor: default;\r
}\r
\r
/* ---- manual project KEY add box ---- */\r
\r
/* Branch-scope line in the KEY add box and in the per-entry scope editor. */\r
.mt-key-scope {\r
  display: flex;\r
  flex-wrap: wrap;\r
  align-items: center;\r
  gap: 4px 12px;\r
}\r
\r
.mt-key-scope-label {\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.mt-scope-opt {\r
  display: inline-flex;\r
  align-items: center;\r
  gap: 4px;\r
  font-size: 12px;\r
  cursor: pointer;\r
}\r
\r
.mt-scope-opt input {\r
  margin: 0;\r
  accent-color: var(--dsw-alias-state-business-primary);\r
}\r
\r
.mt-scope-all-hint {\r
  font-style: normal;\r
  font-size: 10px;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* Per-entry branch-scope badge (click to edit). */\r
.mt-entry-branch {\r
  flex: none;\r
  max-width: 45%;\r
  padding: 1px 8px;\r
  border: 1px solid var(--dsw-alias-border-l3);\r
  border-radius: 9px;\r
  background: transparent;\r
  font-size: 10px;\r
  line-height: 16px;\r
  font-weight: 600;\r
  white-space: nowrap;\r
  overflow: hidden;\r
  text-overflow: ellipsis;\r
  color: var(--dsw-alias-state-business-primary);\r
  cursor: pointer;\r
}\r
\r
.mt-entry-branch:hover {\r
  border-color: var(--dsw-alias-interactive-fg-default);\r
  background: var(--dsw-alias-interactive-bg-hover);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.mt-entry-branch-all {\r
  color: var(--dsw-alias-label-secondary);\r
  font-weight: 500;\r
}\r
\r
/* Static source-branch tag on daily/project log entries (not clickable). */\r
.mt-entry-branch-tag {\r
  color: var(--dsw-alias-state-success-primary);\r
  cursor: default;\r
  border-style: dashed;\r
}\r
\r
/* \u300C\u4EC5 DSH\u300D\u6807\u8BB0\u5FBD\u7AE0\uFF1A\u8BE5\u6761\u76EE\u53EA\u6CE8\u5165 DSH \u81EA\u8EAB\uFF0C\u6CE8\u5165\u5916\u90E8\u6267\u884C\u5668\uFF08COI\uFF09\u65F6\u8DF3\u8FC7\u3002 */\r
.mt-entry-dsh-only {\r
  flex: none;\r
  padding: 1px 8px;\r
  border: 1px solid var(--dsw-alias-state-warning-border, var(--dsw-alias-border-l3));\r
  border-radius: 9px;\r
  background: transparent;\r
  font-size: 10px;\r
  line-height: 16px;\r
  font-weight: 600;\r
  white-space: nowrap;\r
  color: var(--dsw-alias-state-warning-fg, var(--dsw-alias-state-business-primary));\r
}\r
\r
/* \u300C\u4EC5 DSH\u300Dtoggle \u6309\u94AE\u7684\u5DF2\u6807\u8BB0\u6FC0\u6D3B\u6001\uFF08\u9AD8\u4EAE\u533A\u5206\u5DF2\u6253\u6807\uFF09\u3002 */\r
.mt-entry-dsh-on {\r
  border-color: var(--dsw-alias-state-warning-border, var(--dsw-alias-border-l3)) !important;\r
  color: var(--dsw-alias-state-warning-fg, var(--dsw-alias-state-business-primary)) !important;\r
  font-weight: 600;\r
}\r
\r
/* key \u624B\u52A8\u6DFB\u52A0\u6846\u7684\u300C\u4EC5 DSH\u300D\u52FE\u9009\u3002 */\r
.mt-key-dsh-opt {\r
  display: inline-flex;\r
  align-items: center;\r
  gap: 4px;\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-secondary);\r
  cursor: pointer;\r
  user-select: none;\r
}\r
\r
/* Inline scope editor panel under a KEY entry. */\r
.mt-scope {\r
  display: flex;\r
  flex-wrap: wrap;\r
  align-items: center;\r
  gap: 4px 12px;\r
  padding: 8px 10px;\r
  border: 1px dashed var(--dsw-alias-border-l4);\r
  border-radius: 8px;\r
  background: var(--dsw-alias-bg-base);\r
}\r
\r
.mt-scope-actions {\r
  margin-left: auto;\r
  display: flex;\r
  gap: 6px;\r
}\r
\r
/* Current-branch suffix on the KEY tab description line. */\r
.mt-card-desc-branch {\r
  color: var(--dsw-alias-state-business-primary);\r
  font-weight: 600;\r
}\r
\r
.mt-key-add {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 6px;\r
  padding: 10px;\r
  margin-bottom: 10px;\r
  border: 1px dashed var(--dsw-alias-border-l4);\r
  border-radius: 8px;\r
  background: var(--dsw-alias-bg-base);\r
}\r
\r
.mt-key-input {\r
  box-sizing: border-box;\r
  width: 100%;\r
  padding: 8px 10px;\r
  border: 1px solid var(--dsw-alias-border-l3);\r
  border-radius: 8px;\r
  outline: none;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
  font: inherit;\r
  font-size: 12px;\r
  line-height: 1.5;\r
  resize: vertical;\r
  transition: border-color 120ms ease;\r
}\r
\r
.mt-key-input:hover {\r
  border-color: var(--dsw-alias-border-l4);\r
}\r
\r
.mt-key-input:focus-visible {\r
  outline: 2px solid var(--dsw-alias-state-business-primary);\r
  outline-offset: 1px;\r
}\r
\r
.mt-key-input::placeholder {\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
.mt-key-add-foot {\r
  display: flex;\r
  align-items: center;\r
  justify-content: space-between;\r
  gap: 10px;\r
}\r
\r
.mt-key-help {\r
  font-size: 11px;\r
  line-height: 1.5;\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.mt-btn-primary {\r
  flex: none;\r
  border-color: var(--dsw-alias-state-business-primary);\r
  background: var(--dsw-alias-state-business-primary);\r
  color: var(--dsw-alias-label-on-primary, #fff);\r
  font-weight: 600;\r
}\r
\r
.mt-btn-primary:hover:not(:disabled) {\r
  filter: brightness(1.1);\r
}\r
\r
.mt-content {\r
  margin: 0;\r
  padding: 10px;\r
  border-radius: 8px;\r
  background: var(--dsw-alias-bg-base);\r
  border: 1px solid var(--dsw-alias-border-l3);\r
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;\r
  font-size: 12px;\r
  line-height: 1.6;\r
  white-space: pre-wrap;\r
  word-break: break-word;\r
  max-height: 320px;\r
  overflow-y: auto;\r
}\r
\r
\r
.mt-warning {\r
  margin: 0;\r
  font-size: 11px;\r
  line-height: 1.5;\r
  color: var(--dsw-alias-state-warn-primary);\r
}\r
\r
/* ---- memory tab toolbar (view toggle + search) ---- */\r
\r
.mt-file-tabs {\r
  display: flex;\r
  flex-wrap: wrap;\r
  gap: 2px;\r
  padding: 0;\r
  border-bottom: 1px solid var(--dsw-alias-interactive-bg-hover);\r
  margin-bottom: 10px;\r
}\r
\r
.mt-file-tab {\r
  appearance: none;\r
  height: 32px;\r
  padding: 0 12px;\r
  border: none;\r
  border-radius: 6px 6px 0 0;\r
  background: transparent;\r
  color: var(--dsw-alias-label-secondary);\r
  font: inherit;\r
  font-size: 13px;\r
  cursor: pointer;\r
  transition: background-color 120ms ease, color 120ms ease;\r
}\r
\r
.mt-file-tab:hover:not(.mt-file-tab-active) {\r
  background: var(--dsw-alias-interactive-bg-hover);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.mt-file-tab-active,\r
.mt-file-tab-active:hover {\r
  background: var(--dsw-alias-interactive-bg-active);\r
  color: var(--dsw-alias-brand-primary);\r
  font-weight: 600;\r
}\r
\r
/* Vertical divider between the feature tabs and the file tabs. */\r
.mt-tab-sep {\r
  flex: none;\r
  align-self: center;\r
  width: 1px;\r
  height: 16px;\r
  margin: 0 4px;\r
  background: var(--dsw-alias-border-l3);\r
}\r
\r
/* Pending-count badge inside a feature tab (e.g. \u5F85\u786E\u8BA4\u8BB0\u5FC6\u5EFA\u8BAE (2)). */\r
.mt-feature-count {\r
  display: inline-block;\r
  min-width: 14px;\r
  margin-left: 6px;\r
  padding: 0 4px;\r
  border-radius: 8px;\r
  font-size: 10px;\r
  line-height: 16px;\r
  text-align: center;\r
  font-weight: 700;\r
  color: var(--dsw-alias-label-on-primary, #fff);\r
  background: var(--dsw-alias-state-error-primary);\r
}\r
\r
.mt-toolbar {\r
  display: flex;\r
  align-items: center;\r
  gap: 10px;\r
  flex-wrap: wrap;\r
}\r
\r
/* Segmented \u7F8E\u89C2/\u7EAF\u6587\u672C toggle */\r
.mt-view-toggle {\r
  flex: none;\r
  display: inline-flex;\r
  padding: 2px;\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  border-radius: 8px;\r
  background: var(--dsw-alias-bg-base);\r
}\r
\r
.mt-view-btn {\r
  padding: 3px 12px;\r
  border: none;\r
  border-radius: 6px;\r
  background: transparent;\r
  color: var(--dsw-alias-label-secondary);\r
  font: inherit;\r
  font-size: 12px;\r
  white-space: nowrap;\r
  cursor: pointer;\r
  transition: background-color 120ms ease, color 120ms ease;\r
}\r
\r
.mt-view-btn:hover {\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.mt-view-btn-active,\r
.mt-view-btn-active:hover {\r
  background: var(--dsw-alias-interactive-bg-active);\r
  color: var(--dsw-alias-label-primary);\r
  font-weight: 600;\r
}\r
\r
.mt-view-btn:focus-visible,\r
.mt-search:focus-visible {\r
  outline: 2px solid var(--dsw-alias-state-business-primary);\r
  outline-offset: 1px;\r
}\r
\r
.mt-search {\r
  flex: 1;\r
  min-width: 160px;\r
  height: 28px;\r
  box-sizing: border-box;\r
  padding: 0 10px;\r
  border: 1px solid var(--dsw-alias-border-l3);\r
  border-radius: 8px;\r
  outline: none;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
  font: inherit;\r
  font-size: 12px;\r
  transition: border-color 120ms ease;\r
}\r
\r
.mt-search:hover {\r
  border-color: var(--dsw-alias-border-l4);\r
}\r
\r
.mt-search::placeholder {\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* Search hit count badge in the card head */\r
.mt-badge-count {\r
  color: var(--dsw-alias-state-business-primary);\r
  background: var(--dsw-alias-state-business-tertiary);\r
}\r
\r
/* Friendly empty state (no search results) */\r
.mt-empty {\r
  margin: 0;\r
  padding: 22px 12px;\r
  border: 1px dashed var(--dsw-alias-border-l3);\r
  border-radius: 10px;\r
  font-size: 12px;\r
  line-height: 1.5;\r
  text-align: center;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* ---- pretty view: \xA7 entry cards ---- */\r
\r
.mt-entries {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 8px;\r
  max-height: 320px;\r
  overflow-y: auto;\r
}\r
\r
.mt-entry {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 6px;\r
  padding: 10px 12px;\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  border-radius: 10px;\r
  background: var(--dsw-alias-bg-base);\r
  transition: border-color 120ms ease, background-color 120ms ease;\r
}\r
\r
.mt-entry:hover {\r
  border-color: var(--dsw-alias-border-l3);\r
  background: var(--dsw-alias-interactive-bg-hover);\r
}\r
\r
.mt-entry-head {\r
  display: flex;\r
  align-items: center;\r
  gap: 6px;\r
  min-width: 0;\r
}\r
\r
.mt-entry-time {\r
  flex: none;\r
  padding: 1px 8px;\r
  border-radius: 9px;\r
  font-size: 10px;\r
  line-height: 16px;\r
  font-weight: 600;\r
  font-variant-numeric: tabular-nums;\r
  color: var(--dsw-alias-label-primary);\r
  background: var(--dsw-alias-interactive-bg-active);\r
}\r
\r
.mt-entry-tag {\r
  flex: none;\r
  max-width: 60%;\r
  padding: 1px 8px;\r
  border-radius: 9px;\r
  font-size: 10px;\r
  line-height: 16px;\r
  font-weight: 600;\r
  white-space: nowrap;\r
  overflow: hidden;\r
  text-overflow: ellipsis;\r
  color: var(--dsw-alias-state-business-primary);\r
  background: var(--dsw-alias-state-business-tertiary);\r
}\r
\r
/* Per-entry action buttons (pretty view): right-aligned group. */\r
.mt-entry-ops {\r
  flex: none;\r
  margin-left: auto;\r
  display: flex;\r
  align-items: center;\r
  gap: 4px;\r
}\r
\r
/* Neutral action (archive / promote back). */\r
.mt-entry-op {\r
  padding: 1px 8px;\r
  font-size: 11px;\r
  line-height: 16px;\r
  border-color: transparent;\r
  color: var(--dsw-alias-label-secondary);\r
  opacity: 0.8;\r
}\r
\r
.mt-entry-op:hover:not(:disabled) {\r
  opacity: 1;\r
  border-color: var(--dsw-alias-border-l3);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
/* Per-entry delete button (pretty view): danger tint. */\r
.mt-entry-del {\r
  padding: 1px 8px;\r
  font-size: 11px;\r
  line-height: 16px;\r
  border-color: transparent;\r
  color: var(--dsw-alias-state-error-primary);\r
  opacity: 0.7;\r
}\r
\r
.mt-entry-del:hover:not(:disabled) {\r
  opacity: 1;\r
  background: var(--dsw-alias-interactive-bg-hover-danger);\r
  border-color: var(--dsw-alias-state-error-secondary);\r
}\r
\r
.mt-entry-text {\r
  margin: 0;\r
  font-size: 12px;\r
  line-height: 1.6;\r
  white-space: pre-wrap;\r
  word-break: break-word;\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
/* \u6761\u76EE\u6B63\u6587\u7F16\u8F91\u6846\uFF08\u7F8E\u89C2\u89C6\u56FE\u300C\u7F16\u8F91\u300D\uFF09\uFF1A\u53EA\u6539\u5185\u5BB9\uFF0C\u6807\u8BB0\u7A0B\u5E8F\u7EF4\u62A4 */\r
.mt-entry-edit {\r
  margin-top: 6px;\r
  display: flex;\r
  flex-direction: column;\r
  gap: 6px;\r
}\r
\r
.mt-item-edit {\r
  width: 100%;\r
  box-sizing: border-box;\r
  border: 1px solid var(--dsw-alias-border-l, rgba(128, 128, 128, 0.3));\r
  border-radius: 6px;\r
  padding: 6px 8px;\r
  font-size: 12px;\r
  line-height: 1.5;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
  resize: vertical;\r
  min-height: 56px;\r
}\r
\r
.mt-item-edit:focus-visible {\r
  outline: 2px solid var(--dsw-static-blue-6, #2563eb);\r
  outline-offset: 1px;\r
}\r
\r
.mt-entry-edit-row {\r
  display: flex;\r
  align-items: center;\r
  gap: 8px;\r
  flex-wrap: wrap;\r
}\r
\r
.mt-entry-edit-hint {\r
  flex: 1 1 auto;\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* Entry list scrollbar (token-driven, fall back to border color) */\r
.mt-entries::-webkit-scrollbar {\r
  width: 8px;\r
}\r
\r
.mt-entries::-webkit-scrollbar-thumb {\r
  border-radius: 4px;\r
  background: var(--dsw-alias-scrollbar-bg-l1, var(--dsw-alias-border-l3));\r
}\r
\r
.mt-entries::-webkit-scrollbar-thumb:hover {\r
  background: var(--dsw-alias-scrollbar-hover-l1, var(--dsw-alias-border-l4));\r
}\r
\r
.mt-entries::-webkit-scrollbar-track {\r
  background: transparent;\r
}\r
\r
/* \u5206\u9875\u5668\uFF08\u7F8E\u89C2\u89C6\u56FE\u5927\u6587\u4EF6\u5206\u9875\uFF0C2026-08-10\uFF09 */\r
.mt-pager {\r
  display: flex;\r
  align-items: center;\r
  justify-content: center;\r
  gap: 8px;\r
  margin-top: 10px;\r
  padding-top: 10px;\r
  border-top: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.2));\r
}\r
\r
.mt-pager-info {\r
  font-size: 12px;\r
  color: var(--dsw-alias-label-secondary, rgba(128, 128, 128, 0.85));\r
}\r
}\r
\r
/* ---------- Todo sub-tab ---------- */\r
\r
.me-tabs {\r
  flex: none;\r
  display: flex;\r
  flex-wrap: wrap;\r
  gap: 6px;\r
}\r
\r
.me-tab {\r
  border: 1px solid var(--dsw-alias-border-l, rgba(128, 128, 128, 0.3));\r
  border-radius: 6px;\r
  padding: 4px 12px;\r
  font-size: 12px;\r
  color: var(--dsw-alias-label-secondary);\r
  background: transparent;\r
  cursor: pointer;\r
}\r
\r
.me-tab:hover {\r
  background: var(--dsw-alias-interactive-bg-hover);\r
}\r
\r
.me-tab-active {\r
  color: var(--dsw-alias-label-primary);\r
  border-color: var(--dsw-alias-brand-primary);\r
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);\r
}\r
\r
.me-todo-add {\r
  flex: none;\r
  display: flex;\r
  gap: 8px;\r
  align-items: center;\r
}\r
\r
.me-todo-input {\r
  flex: 1;\r
  min-width: 0;\r
  border: 1px solid var(--dsw-alias-border-l, rgba(128, 128, 128, 0.3));\r
  border-radius: 6px;\r
  padding: 6px 10px;\r
  font-size: 12px;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-todo-select,\r
.me-todo-date,\r
.me-todo-filters select {\r
  border: 1px solid var(--dsw-alias-border-l, rgba(128, 128, 128, 0.3));\r
  border-radius: 6px;\r
  padding: 5px 8px;\r
  font-size: 12px;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-todo-filters {\r
  flex: none;\r
  display: flex;\r
  gap: 16px;\r
  align-items: center;\r
}\r
\r
.me-todo-filter {\r
  display: flex;\r
  align-items: center;\r
  gap: 6px;\r
  font-size: 12px;\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.me-todo-filter-check {\r
  cursor: pointer;\r
  user-select: none;\r
}\r
\r
.me-todo-filter-check input {\r
  accent-color: var(--dsw-static-blue-5, #3b82f6);\r
}\r
\r
/* \u8FC7\u5F80 daily \u5F85\u529E\u7684\u5206\u7EC4\u6807\u9898\uFF08\u5982 8\u67085\u65E5\uFF09 */\r
.me-todo-day {\r
  list-style: none;\r
  margin: 10px 0 2px;\r
  font-size: 12px;\r
  font-weight: 600;\r
  color: var(--dsw-alias-label-secondary);\r
  border-bottom: 1px dashed var(--dsw-alias-border-l, rgba(128, 128, 128, 0.3));\r
  padding-bottom: 2px;\r
}\r
\r
.me-badge-day {\r
  color: var(--dsw-static-amber-7, #b45309);\r
  background: color-mix(in srgb, var(--dsw-static-amber-5, #f59e0b) 14%, transparent);\r
  border: 1px solid color-mix(in srgb, var(--dsw-static-amber-5, #f59e0b) 40%, transparent);\r
}\r
\r
.me-todo-item--done .me-todo-text {\r
  opacity: 0.55;\r
  text-decoration: line-through;\r
}\r
\r
.me-todo-text {\r
  margin: 4px 0 0;\r
  font-size: 13px;\r
  line-height: 1.5;\r
  white-space: pre-wrap;\r
  word-break: break-word;\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-todo-edit {\r
  margin-top: 6px;\r
  display: flex;\r
  flex-direction: column;\r
  gap: 6px;\r
}\r
\r
.me-todo-edit-row {\r
  display: flex;\r
  gap: 8px;\r
  align-items: center;\r
  flex-wrap: wrap;\r
}\r
\r
.me-todo-edit-row select,\r
.me-todo-edit-row input {\r
  border: 1px solid var(--dsw-alias-border-l, rgba(128, 128, 128, 0.3));\r
  border-radius: 6px;\r
  padding: 4px 8px;\r
  font-size: 12px;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-badge-quad {\r
  border: 1px solid transparent;\r
}\r
\r
.me-badge-quad-q1 {\r
  color: var(--dsw-static-red-5, #e5484d);\r
  background: color-mix(in srgb, var(--dsw-static-red-5, #e5484d) 14%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-red-5, #e5484d) 40%, transparent);\r
}\r
\r
.me-badge-quad-q2 {\r
  color: var(--dsw-static-blue-5, #3b82f6);\r
  background: color-mix(in srgb, var(--dsw-static-blue-5, #3b82f6) 14%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-blue-5, #3b82f6) 40%, transparent);\r
}\r
\r
.me-badge-quad-q3 {\r
  color: var(--dsw-static-amber-5, #f59e0b);\r
  background: color-mix(in srgb, var(--dsw-static-amber-5, #f59e0b) 14%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-amber-5, #f59e0b) 40%, transparent);\r
}\r
\r
.me-badge-quad-q4 {\r
  color: var(--dsw-static-neutral-5, #8b8d98);\r
  background: color-mix(in srgb, var(--dsw-static-neutral-5, #8b8d98) 14%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-neutral-5, #8b8d98) 40%, transparent);\r
}\r
\r
.me-badge-quad-none {\r
  color: var(--dsw-alias-label-tertiary);\r
  background: transparent;\r
  border-color: var(--dsw-alias-border-l, rgba(128, 128, 128, 0.3));\r
}\r
\r
.me-badge-overdue {\r
  color: var(--dsw-static-red-5, #e5484d);\r
  background: color-mix(in srgb, var(--dsw-static-red-5, #e5484d) 12%, transparent);\r
}\r
\r
.me-badge-due {\r
  color: var(--dsw-static-amber-5, #f59e0b);\r
  background: color-mix(in srgb, var(--dsw-static-amber-5, #f59e0b) 12%, transparent);\r
}\r
\r
.me-todo-help {\r
  font-size: 11px;\r
  line-height: 1.6;\r
  color: var(--dsw-alias-label-tertiary);\r
  margin: 0;\r
}\r
\r
/* ---------- \u5F85\u529E\uFF1A\u5217\u8868 / \u770B\u677F \u89C6\u56FE\u5207\u6362\uFF08\u5206\u6BB5\u63A7\u4EF6\uFF09 ---------- */\r
\r
.me-todo-view-switch {\r
  display: inline-flex;\r
  margin-left: auto;\r
  border: 1px solid var(--dsw-alias-border-l, rgba(128, 128, 128, 0.3));\r
  border-radius: 8px;\r
  overflow: hidden;\r
  flex: none;\r
}\r
\r
.me-todo-view-btn {\r
  appearance: none;\r
  border: none;\r
  background: transparent;\r
  color: var(--dsw-alias-label-secondary);\r
  font-size: 12px;\r
  padding: 4px 12px;\r
  cursor: pointer;\r
  line-height: 1.4;\r
}\r
\r
.me-todo-view-btn:hover {\r
  background: var(--dsw-alias-interactive-bg-hover);\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-todo-view-btn-active {\r
  color: var(--dsw-alias-label-primary);\r
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);\r
  font-weight: 600;\r
}\r
\r
/* ---------- \u5F85\u529E\uFF1A\u56DB\u8C61\u9650\u770B\u677F ----------\r
 * 2\xD72 \u5BAB\u683C\uFF1B\u6BCF\u4E2A\u8C61\u9650\u7528\u4E0D\u540C\u8272\u76F8\u63CF\u8FB9/\u6807\u9898\u70B9\u7F00\uFF0C\u989C\u8272\u5168\u90E8\u8D70\r
 * --dsw-static-* / --dsw-alias-* token\uFF0C\u6DF1\u6D45\u8272\u81EA\u9002\u5E94\u3002\r
 */\r
\r
.me-todo-board {\r
  display: grid;\r
  grid-template-columns: 1fr 1fr;\r
  grid-template-rows: minmax(160px, 1fr) minmax(160px, 1fr);\r
  gap: 10px;\r
  flex: none;\r
  min-height: 320px;\r
  max-height: 52vh;\r
}\r
\r
/* \u7A84\u5C4F\uFF1A\u56DB\u8C61\u9650\u6539\u4E3A\u5355\u5217\u5806\u53E0\uFF0C\u907F\u514D\u5361\u7247\u88AB\u6324\u6241 */\r
@media (max-width: 720px) {\r
  .me-todo-board {\r
    grid-template-columns: 1fr;\r
    grid-template-rows: none;\r
    max-height: none;\r
  }\r
}\r
\r
.me-todo-quad {\r
  display: flex;\r
  flex-direction: column;\r
  min-height: 0;\r
  border-radius: 12px;\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  background: var(--dsw-alias-bg-layer-1);\r
  overflow: hidden;\r
}\r
\r
/* \u8C61\u9650\u8272\u5E26\uFF1A\u9876\u90E8\u7EC6\u7EBF + \u6807\u9898\u8272\uFF0C\u4E0E\u5217\u8868\u5FBD\u6807\u914D\u8272\u4E00\u81F4 */\r
.me-todo-quad-q1 {\r
  border-color: color-mix(in srgb, var(--dsw-static-red-5, #e5484d) 45%, var(--dsw-alias-border-l2));\r
  box-shadow: inset 0 3px 0 0 color-mix(in srgb, var(--dsw-static-red-5, #e5484d) 70%, transparent);\r
}\r
.me-todo-quad-q2 {\r
  border-color: color-mix(in srgb, var(--dsw-static-blue-5, #3b82f6) 45%, var(--dsw-alias-border-l2));\r
  box-shadow: inset 0 3px 0 0 color-mix(in srgb, var(--dsw-static-blue-5, #3b82f6) 70%, transparent);\r
}\r
.me-todo-quad-q3 {\r
  border-color: color-mix(in srgb, var(--dsw-static-amber-5, #f59e0b) 45%, var(--dsw-alias-border-l2));\r
  box-shadow: inset 0 3px 0 0 color-mix(in srgb, var(--dsw-static-amber-5, #f59e0b) 70%, transparent);\r
}\r
.me-todo-quad-q4 {\r
  border-color: color-mix(in srgb, var(--dsw-static-neutral-5, #8b8d98) 45%, var(--dsw-alias-border-l2));\r
  box-shadow: inset 0 3px 0 0 color-mix(in srgb, var(--dsw-static-neutral-5, #8b8d98) 55%, transparent);\r
}\r
\r
.me-todo-quad-head {\r
  flex: none;\r
  display: flex;\r
  align-items: center;\r
  justify-content: space-between;\r
  gap: 8px;\r
  padding: 8px 10px 6px;\r
}\r
\r
.me-todo-quad-title {\r
  font-size: 12px;\r
  font-weight: 600;\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.me-todo-quad-q1 .me-todo-quad-title { color: var(--dsw-static-red-5, #e5484d); }\r
.me-todo-quad-q2 .me-todo-quad-title { color: var(--dsw-static-blue-5, #3b82f6); }\r
.me-todo-quad-q3 .me-todo-quad-title { color: var(--dsw-static-amber-6, #d97706); }\r
.me-todo-quad-q4 .me-todo-quad-title { color: var(--dsw-static-neutral-5, #8b8d98); }\r
\r
.me-todo-quad-count {\r
  flex: none;\r
  min-width: 18px;\r
  box-sizing: border-box;\r
  padding: 1px 6px;\r
  border-radius: 9px;\r
  font-size: 11px;\r
  line-height: 16px;\r
  text-align: center;\r
  color: var(--dsw-alias-label-secondary);\r
  background: color-mix(in srgb, var(--dsw-alias-label-secondary) 12%, transparent);\r
}\r
\r
.me-todo-quad-body {\r
  flex: 1;\r
  min-height: 0;\r
  overflow-y: auto;\r
  display: flex;\r
  flex-direction: column;\r
  gap: 8px;\r
  padding: 4px 8px 10px;\r
}\r
\r
.me-todo-quad-empty {\r
  margin: 12px 4px;\r
  padding: 16px 8px;\r
  text-align: center;\r
  font-size: 12px;\r
  line-height: 1.5;\r
  color: var(--dsw-alias-label-tertiary);\r
  border: 1px dashed var(--dsw-alias-border-l, rgba(128, 128, 128, 0.3));\r
  border-radius: 8px;\r
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 60%, transparent);\r
}\r
\r
/* \u770B\u677F\u5361\u7247 */\r
.me-todo-card {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 6px;\r
  padding: 8px 10px;\r
  border-radius: 10px;\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  background: var(--dsw-alias-bg-base);\r
  transition: border-color 120ms ease, box-shadow 120ms ease;\r
}\r
\r
.me-todo-card:hover {\r
  border-color: var(--dsw-alias-border-l3);\r
  box-shadow: 0 1px 4px color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);\r
}\r
\r
.me-todo-card--done {\r
  opacity: 0.72;\r
}\r
\r
.me-todo-card--done .me-todo-card-title {\r
  text-decoration: line-through;\r
}\r
\r
.me-todo-card-meta {\r
  display: flex;\r
  flex-wrap: wrap;\r
  align-items: center;\r
  gap: 4px;\r
  min-width: 0;\r
}\r
\r
.me-todo-card-title {\r
  margin: 0;\r
  font-size: 13px;\r
  font-weight: 500;\r
  line-height: 1.4;\r
  color: var(--dsw-alias-label-primary);\r
  word-break: break-word;\r
  display: -webkit-box;\r
  -webkit-line-clamp: 2;\r
  -webkit-box-orient: vertical;\r
  overflow: hidden;\r
}\r
\r
.me-todo-card-body {\r
  margin: 0;\r
  font-size: 11px;\r
  line-height: 1.45;\r
  color: var(--dsw-alias-label-tertiary);\r
  white-space: pre-wrap;\r
  word-break: break-word;\r
  display: -webkit-box;\r
  -webkit-line-clamp: 3;\r
  -webkit-box-orient: vertical;\r
  overflow: hidden;\r
}\r
\r
.me-todo-card-foot {\r
  display: flex;\r
  flex-wrap: wrap;\r
  align-items: center;\r
  justify-content: space-between;\r
  gap: 6px;\r
  margin-top: 2px;\r
}\r
\r
.me-todo-card-foot .me-item-actions {\r
  display: inline-flex;\r
  flex-wrap: wrap;\r
  gap: 4px;\r
}\r
\r
.me-todo-card-foot .me-btn {\r
  font-size: 11px;\r
  padding: 2px 8px;\r
}\r
\r
/* \u72B6\u6001\u5FBD\u6807\uFF08\u5217\u8868 + \u770B\u677F\u5171\u7528\uFF09\uFF1B\u53EF\u70B9\u51FB\u5207\u6362\u72B6\u6001 */\r
.me-badge-status {\r
  appearance: none;\r
  cursor: pointer;\r
  border: 1px solid transparent;\r
  font-family: inherit;\r
}\r
\r
.me-badge-status:disabled {\r
  cursor: not-allowed;\r
  opacity: 0.6;\r
}\r
\r
.me-badge-status:hover:not(:disabled) {\r
  filter: brightness(1.05);\r
}\r
\r
.me-badge-status-pending {\r
  color: var(--dsw-alias-label-secondary);\r
  background: color-mix(in srgb, var(--dsw-alias-label-secondary) 12%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-alias-label-secondary) 30%, transparent);\r
}\r
\r
.me-badge-status-doing {\r
  color: var(--dsw-static-blue-5, #3b82f6);\r
  background: color-mix(in srgb, var(--dsw-static-blue-5, #3b82f6) 14%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-blue-5, #3b82f6) 40%, transparent);\r
}\r
\r
.me-badge-status-done {\r
  color: var(--dsw-static-green-5, #16a34a);\r
  background: color-mix(in srgb, var(--dsw-static-green-5, #16a34a) 14%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-green-5, #16a34a) 40%, transparent);\r
}\r
\r
.me-badge-status-blocked {\r
  color: var(--dsw-static-red-5, #e5484d);\r
  background: color-mix(in srgb, var(--dsw-static-red-5, #e5484d) 14%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-red-5, #e5484d) 40%, transparent);\r
}\r
\r
.me-badge-status-cancelled {\r
  color: var(--dsw-static-neutral-5, #8b8d98);\r
  background: color-mix(in srgb, var(--dsw-static-neutral-5, #8b8d98) 14%, transparent);\r
  border-color: color-mix(in srgb, var(--dsw-static-neutral-5, #8b8d98) 35%, transparent);\r
  text-decoration: line-through;\r
}\r
\r
/* \u4F1A\u8BDD\u5934\u90E8\u300C\u590D\u5236\u4F1A\u8BDD ID\u300D\u6309\u94AE\uFF08conversation.session.header.actions \u63D2\u69FD\uFF09\u3002\r
   \u5C0F\u5C3A\u5BF8\u5E7D\u7075\u6309\u94AE\uFF1A\u8DDF\u968F DSH \u4E3B\u9898 token\uFF0C\u9F20\u6807\u60AC\u505C\u52A0\u6DF1\u3002 */\r
.me-copy-session-id {\r
  appearance: none;\r
  border: 1px solid var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.35));\r
  border-radius: 6px;\r
  background: transparent;\r
  color: var(--dsw-alias-label-secondary, inherit);\r
  font-size: 12px;\r
  line-height: 1;\r
  padding: 4px 8px;\r
  cursor: pointer;\r
  white-space: nowrap;\r
}\r
.me-copy-session-id:hover {\r
  border-color: var(--dsw-alias-interactive-bg-active, rgba(128, 128, 128, 0.6));\r
  color: var(--dsw-alias-label-primary, inherit);\r
}\r
\r
/* \u4F1A\u8BDD\u522B\u540D\u6309\u94AE\uFF08header actions\uFF0C\u590D\u5236\u4F1A\u8BDD ID \u6309\u94AE\u65C1\uFF09\uFF1A\u5185\u8054\u7F16\u8F91\u533A */\r
.me-alias-wrap {\r
  display: inline-flex;\r
  align-items: center;\r
  gap: 4px;\r
}\r
\r
.me-alias-editor {\r
  display: inline-flex;\r
  align-items: center;\r
  gap: 4px;\r
}\r
\r
.me-alias-input {\r
  width: 110px;\r
  appearance: none;\r
  border: 1px solid var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.35));\r
  border-radius: 6px;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
  font-size: 12px;\r
  padding: 3px 6px;\r
  outline: none;\r
}\r
\r
.me-alias-input:focus {\r
  border-color: var(--dsw-alias-state-accent-primary, #4c8dff);\r
}\r
\r
.me-alias-notice {\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* ---- \u6A21\u578B\u8BBE\u7F6E Tab\uFF08models-hub\uFF09----\r
 * mt-models-* \u524D\u7F00\uFF0Ctoken \u4E0E\u98CE\u683C\u4E0E\u73B0\u6709 mt- \u7C7B\u4E00\u81F4\uFF08\u4E0D\u81EA\u5EFA\u6837\u5F0F\u4F53\u7CFB\uFF09\u3002\r
 * \u8868\u683C + \u884C\u5185\u914D\u7F6E\uFF08\u542F\u7528\u5F00\u5173 / \u601D\u8003\u7B49\u7EA7\u6807\u7B7E\u4E0E\u7F16\u8F91\u5668 / \u5907\u6CE8\u8F93\u5165\uFF09\u3002 */\r
\r
/* \u8868\u683C\u6EDA\u52A8\u5BB9\u5668\uFF08\u8868\u683C\u53EF\u80FD\u8D85\u51FA\u9762\u677F\u9AD8\u5EA6\uFF09\u3002 */\r
.mt-models-scroll {\r
  flex: 1;\r
  min-height: 0;\r
  overflow: auto;\r
  border: 1px solid var(--dsw-alias-border-l2);\r
  border-radius: 10px;\r
  background: var(--dsw-alias-bg-base);\r
}\r
\r
.mt-models-table {\r
  width: 100%;\r
  border-collapse: collapse;\r
  font-size: 12px;\r
}\r
\r
.mt-models-cell {\r
  padding: 6px 10px;\r
  border-bottom: 1px solid var(--dsw-alias-interactive-bg-hover);\r
  vertical-align: top;\r
  text-align: left;\r
  color: var(--dsw-alias-label-primary);\r
}\r
\r
.mt-models-table thead .mt-models-cell {\r
  position: sticky;\r
  top: 0;\r
  z-index: 1;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-secondary);\r
  font-size: 11px;\r
  font-weight: 600;\r
  white-space: nowrap;\r
}\r
\r
.mt-models-table tbody .mt-models-row:last-child .mt-models-cell {\r
  border-bottom: none;\r
}\r
\r
/* \u7981\u7528\u884C\uFF1A\u6574\u884C\u964D\u900F\u660E + \u540D\u79F0\u5212\u7EBF\u5F31\u5316\u3002 */\r
.mt-models-row-muted .mt-models-cell {\r
  opacity: 0.55;\r
}\r
\r
.mt-models-col-enable {\r
  width: 44px;\r
}\r
\r
.mt-models-col-capacity {\r
  width: 96px;\r
  white-space: nowrap;\r
}\r
\r
.mt-models-col-reasoning {\r
  min-width: 180px;\r
}\r
\r
.mt-models-provider {\r
  font-weight: 600;\r
}\r
\r
.mt-models-tag {\r
  display: inline-block;\r
  margin: 1px 4px 1px 0;\r
  padding: 0 7px;\r
  border-radius: 9px;\r
  font-size: 10px;\r
  line-height: 17px;\r
  white-space: nowrap;\r
  color: var(--dsw-alias-label-secondary);\r
  background: var(--dsw-alias-interactive-bg-active);\r
}\r
\r
.mt-models-tag-rec {\r
  color: var(--dsw-alias-state-business-primary);\r
  background: var(--dsw-alias-state-business-tertiary);\r
}\r
\r
.mt-models-tag-dormant {\r
  margin-left: 4px;\r
  color: var(--dsw-alias-state-warning-primary);\r
  background: var(--dsw-alias-state-warning-tertiary);\r
}\r
\r
.mt-models-model {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 1px;\r
  min-width: 0;\r
}\r
\r
.mt-models-model-name {\r
  font-weight: 600;\r
}\r
\r
.mt-models-model-id {\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-tertiary);\r
  word-break: break-all;\r
}\r
\r
.mt-models-capacity {\r
  font-variant-numeric: tabular-nums;\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.mt-models-muted-cell {\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
.mt-models-levels {\r
  display: flex;\r
  flex-wrap: wrap;\r
  align-items: center;\r
  gap: 2px;\r
  margin-bottom: 2px;\r
}\r
\r
.mt-models-level-none {\r
  font-size: 11px;\r
  color: var(--dsw-alias-state-error-primary);\r
}\r
\r
.mt-models-level-more {\r
  font-size: 10px;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
.mt-models-link {\r
  appearance: none;\r
  padding: 0;\r
  border: none;\r
  background: transparent;\r
  color: var(--dsw-alias-state-accent-primary, #4c8dff);\r
  font: inherit;\r
  font-size: 11px;\r
  cursor: pointer;\r
}\r
\r
.mt-models-link:hover {\r
  text-decoration: underline;\r
}\r
\r
.mt-models-link-danger {\r
  color: var(--dsw-alias-state-error-primary);\r
}\r
\r
.mt-models-note {\r
  width: 100%;\r
  min-width: 140px;\r
  box-sizing: border-box;\r
  padding: 3px 8px;\r
  border: 1px solid transparent;\r
  border-radius: 6px;\r
  outline: none;\r
  background: transparent;\r
  color: var(--dsw-alias-label-primary);\r
  font: inherit;\r
  font-size: 12px;\r
  transition: border-color 120ms ease, background-color 120ms ease;\r
}\r
\r
.mt-models-note:hover {\r
  border-color: var(--dsw-alias-border-l3);\r
}\r
\r
.mt-models-note:focus {\r
  border-color: var(--dsw-alias-state-accent-primary, #4c8dff);\r
  background: var(--dsw-alias-bg-base);\r
}\r
\r
.mt-models-note::placeholder {\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* \u5C55\u5F00\u7684\u601D\u8003\u7B49\u7EA7\u7F16\u8F91\u5668\uFF08\u5360\u6574\u884C\uFF09\u3002 */\r
.mt-models-expanded {\r
  padding: 10px 12px;\r
  background: var(--dsw-alias-interactive-bg-hover);\r
}\r
\r
.mt-models-editor {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 8px;\r
}\r
\r
.mt-models-editor-title {\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.mt-models-editor-levels {\r
  display: flex;\r
  flex-direction: column;\r
  gap: 4px;\r
}\r
\r
.mt-models-editor-level {\r
  display: flex;\r
  align-items: center;\r
  gap: 8px;\r
  font-size: 12px;\r
  cursor: pointer;\r
}\r
\r
.mt-models-editor-level-name {\r
  font-weight: 600;\r
}\r
\r
.mt-models-editor-level-id {\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
.mt-models-editor-add {\r
  display: flex;\r
  flex-wrap: wrap;\r
  align-items: center;\r
  gap: 8px;\r
}\r
\r
.mt-models-editor-add .mt-search {\r
  flex: 0 1 180px;\r
}\r
\r
.mt-models-editor-actions {\r
  display: flex;\r
  gap: 8px;\r
}\r
\r
.mt-models-toggle-label {\r
  display: inline-flex;\r
  align-items: center;\r
  gap: 4px;\r
  font-size: 12px;\r
  color: var(--dsw-alias-label-secondary);\r
  cursor: pointer;\r
  white-space: nowrap;\r
}\r
\r
/* \u601D\u8003\u5173\u95ED\u6807\u8BB0\uFF08\u6A21\u578B\u8BBE\u7F6E\u8868\u683C\u884C\u5185\uFF09\u3002 */\r
.mt-models-tag-off {\r
  color: var(--dsw-alias-state-error-primary);\r
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);\r
}\r
\r
/* \u63A8\u8350\u7B49\u7EA7\u4E0B\u62C9\uFF08\u601D\u8003\u7B49\u7EA7\u7F16\u8F91\u5668\u5185\uFF09\u3002 */\r
.mt-models-select {\r
  appearance: none;\r
  max-width: 260px;\r
  padding: 3px 24px 3px 8px;\r
  border: 1px solid var(--dsw-alias-border-l3);\r
  border-radius: 6px;\r
  outline: none;\r
  background: var(--dsw-alias-bg-base);\r
  color: var(--dsw-alias-label-primary);\r
  font: inherit;\r
  font-size: 12px;\r
  cursor: pointer;\r
}\r
\r
.mt-models-select:disabled {\r
  opacity: 0.5;\r
  cursor: default;\r
}\r
\r
.mt-models-editor-label {\r
  flex: none;\r
  font-size: 12px;\r
  color: var(--dsw-alias-label-secondary);\r
}\r
\r
.mt-models-editor-hint {\r
  font-size: 11px;\r
  color: var(--dsw-alias-label-tertiary);\r
}\r
\r
/* \u7248\u672C\u68C0\u6D4B\u300C\u53D1\u5E03\u8BF4\u660E\u300D\uFF1A\u4FDD\u7559\u6362\u884C\uFF08tag \u9644\u6CE8\u591A\u884C\u5C55\u793A\uFF0CCodeX \u590D\u5BA1 P1-8\uFF09\u3002 */\r
.me-notes-pre {\r
  white-space: pre-wrap;\r
  word-break: break-word;\r
}\r
`;

// src/client/index.ts
var NS = "memory-evolve";
var zh = {
  "tab.label": "\u6280\u80FD\u7BA1\u7406\u5668",
  "tab.label.alt": "\u6280\u80FD\u7BA1\u7406\u5668",
  "header.title": "\u6280\u80FD\u7BA1\u7406\u5668",
  "header.subtitle": "\u7BA1\u7406\u5168\u90E8\u6280\u80FD \xB7 \u81EA\u5B9A\u4E49\u76EE\u5F55 \xB7 \u7981\u7528/\u542F\u7528 \xB7 \u67E5\u770B\u4E0E\u7F16\u8F91",
  "search.placeholder": "\u641C\u7D22\u6280\u80FD\u540D\u79F0\u3001\u63CF\u8FF0\u6216\u9002\u7528\u573A\u666F\u2026",
  "search.empty": "\u6CA1\u6709\u5339\u914D\u7684\u6280\u80FD",
  "filter.all": "\u5168\u90E8",
  "status.enabled": "\u53EF\u7528",
  "disable": "\u7981\u7528",
  "enable": "\u542F\u7528",
  "disabled.badge": "\u5DF2\u7981\u7528",
  "disabled.hint": "\u5DF2\u7981\u7528\uFF1A\u4E0D\u4F1A\u51FA\u73B0\u5728\u6A21\u578B\u7684\u6280\u80FD\u76EE\u5F55\u4E2D",
  "protected.badge": "\u7CFB\u7EDF",
  "protected.hint": "\u7CFB\u7EDF\u6280\u80FD\uFF08project \u6765\u6E90\uFF09\uFF0C\u4E0D\u53EF\u7981\u7528",
  "toggle.failed": "\u64CD\u4F5C\u5931\u8D25\uFF1A{message}",
  "manage.dirs": "\u7BA1\u7406\u81EA\u5B9A\u4E49\u6280\u80FD\u76EE\u5F55",
  "dirs.title": "\u81EA\u5B9A\u4E49\u6280\u80FD\u76EE\u5F55",
  "dirs.help": "\u6DFB\u52A0\u5305\u542B\u6280\u80FD\u7684\u76EE\u5F55\uFF08\u652F\u6301 <\u76EE\u5F55>/<\u6280\u80FD>/SKILL.md \u6216 <\u76EE\u5F55>/<\u6280\u80FD>.md \u5E03\u5C40\uFF09\u3002\u76EE\u5F55\u6C38\u4E45\u4FDD\u5B58\u5728\u63D2\u4EF6 state.json\uFF0C\u91CD\u542F\u540E\u81EA\u52A8\u52A0\u8F7D\uFF1B\u4E0E\u5DF2\u6709\u6280\u80FD\u6839\u76EE\u5F55\u91CD\u53E0\u7684\u8DEF\u5F84\u4F1A\u88AB\u62D2\u7EDD\u3002",
  "dirs.placeholder": "\u8F93\u5165\u7EDD\u5BF9\u8DEF\u5F84\uFF0C\u5982 ~/.hermes/skills/\u2026",
  "dirs.add": "\u6DFB\u52A0",
  "dirs.remove": "\u79FB\u9664",
  "dirs.empty": "\u8FD8\u6CA1\u6709\u81EA\u5B9A\u4E49\u76EE\u5F55",
  "dirs.missing": "\u76EE\u5F55\u4E0D\u5B58\u5728",
  "pager.prev": "\u4E0A\u4E00\u9875",
  "pager.next": "\u4E0B\u4E00\u9875",
  "pager.page": "{page} / {total} \u9875",
  "skills.count": "{count} \u4E2A\u6280\u80FD",
  "roots.count": "{count} \u4E2A\u76EE\u5F55",
  "pane.skills": "\u6280\u80FD",
  "pane.files": "\u6587\u4EF6",
  "pane.editor": "\u7F16\u8F91",
  "no.skill.selected": "\u4ECE\u5DE6\u4FA7\u9009\u62E9\u4E00\u4E2A\u6280\u80FD\u5F00\u59CB\u6D4F\u89C8",
  "no.root": "\u8BE5\u6280\u80FD\u6CA1\u6709\u53EF\u6D4F\u89C8\u7684\u672C\u5730\u76EE\u5F55",
  "no.entries": "\u7A7A\u76EE\u5F55",
  "no.file": "\u9009\u62E9\u4E00\u4E2A\u6587\u672C\u6587\u4EF6\u67E5\u770B\u6216\u7F16\u8F91",
  "not.text": "\u4E0D\u662F\u6587\u672C\u6587\u4EF6\uFF0C\u65E0\u6CD5\u9884\u89C8",
  "too.large": "\u6587\u4EF6\u8D85\u8FC7\u8BFB\u53D6\u4E0A\u9650\uFF08512 KiB\uFF09",
  "read.failed": "\u8BFB\u53D6\u5931\u8D25\uFF1A{message}",
  "write.failed": "\u4FDD\u5B58\u5931\u8D25\uFF1A{message}",
  "save": "\u4FDD\u5B58",
  "saving": "\u4FDD\u5B58\u4E2D\u2026",
  "saved": "\u5DF2\u4FDD\u5B58",
  "edit": "\u7F16\u8F91",
  "cancel": "\u53D6\u6D88",
  "discard": "\u653E\u5F03",
  "dirty.hint": "\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539",
  "readonly": "\u53EA\u8BFB",
  "bytes": "{size} B",
  "kib": "{size} KiB",
  "mib": "{size} MiB",
  "dir.up": "\u4E0A\u7EA7\u76EE\u5F55",
  "open.folder": "\u6253\u5F00\u76EE\u5F55",
  "source.badge": "{source}",
  "invocable": "\u53EF\u8C03\u7528",
  "when.to.use": "\u9002\u7528\u573A\u666F",
  "description": "\u63CF\u8FF0",
  "resource.directory": "\u76EE\u5F55",
  "resource.url": "\u94FE\u63A5",
  "resource.opaque": "\u8D44\u6E90",
  "refresh": "\u5237\u65B0",
  "loading.skills": "\u6B63\u5728\u52A0\u8F7D\u6280\u80FD\u2026",
  "loading.dir": "\u52A0\u8F7D\u4E2D\u2026",
  "tree.collapse": "\u6298\u53E0",
  "tree.expand": "\u5C55\u5F00",
  "path": "\u8DEF\u5F84",
  "root.label": "\u76EE\u5F55",
  "editor.placeholder": "\u5728\u5DE6\u4FA7\u6587\u4EF6\u6811\u4E2D\u9009\u62E9\u4E00\u4E2A\u6587\u672C\u6587\u4EF6\u5F00\u59CB\u7F16\u8F91\u3002",
  "status.ready": "\u5C31\u7EEA",
  "status.skill": "\u6280\u80FD",
  "status.file": "\u6587\u4EF6",
  "status.unsaved": "\u672A\u4FDD\u5B58",
  "status.saved": "\u5DF2\u4FDD\u5B58",
  "confirm.discard.title": "\u653E\u5F03\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\uFF1F",
  "confirm.discard.body": "\u4F60\u5BF9 {name} \u7684\u4FEE\u6539\u5C1A\u672A\u4FDD\u5B58\uFF0C\u5207\u6362\u6587\u4EF6\u5C06\u4E22\u5931\u8FD9\u4E9B\u4FEE\u6539\u3002",
  "confirm.discard.ok": "\u653E\u5F03\u4FEE\u6539",
  "mtime.label": "\u4FEE\u6539\u4E8E {time}",
  "open.in.new.tab": "\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00",
  "preview": "\u9884\u89C8",
  "memoryTab.label": "\u8BB0\u5FC6",
  "memoryTab.label.pending": "\u{1F534} \u8BB0\u5FC6 ({count})",
  "skillsTab.label": "\u6280\u80FD",
  "skillsTab.label.pending": "\u{1F534} \u6280\u80FD ({count})",
  "todosTab.label": "\u5F85\u529E",
  "todosTab.label.pending": "\u{1F534} \u5F85\u529E ({count})",
  "coiTab.label": "COI\u8C03\u5EA6",
  "coiTab.label.pending": "\u{1F534} COI\u8C03\u5EA6 ({count})",
  "broadcastTab.label": "\u4F1A\u8BDD\u5E7F\u64AD",
  "broadcast.tab.guide": "\u6307\u5357",
  "broadcast.tab.messages": "\u6D88\u606F",
  "broadcast.tab.rooms": "\u623F\u95F4",
  "broadcast.tab.settings": "\u8BBE\u7F6E",
  "broadcast.settings.wsCoord.title": "\u5DE5\u4F5C\u533A\u534F\u8C03\uFF08ws-coord\uFF09",
  "broadcast.settings.wsCoord.desc": '\u540C\u5DE5\u4F5C\u533A\u591A\u4F1A\u8BDD\u5E76\u884C\u65F6\u7684\u8D44\u6E90\u5360\u7528\u534F\u8C03\u2014\u2014\u58F0\u660E\u8981\u6539\u7684\u6587\u4EF6\uFF08de_ws_declare\uFF09\u3001\u5199\u540E\u81EA\u52A8\u767B\u8BB0\u5360\u7528\u3001\u5199\u524D\u51B2\u7A81\u68C0\u6D4B\uFF08\u8F6F\u6A21\u5F0F\u8B66\u544A / \u786C\u62E6\u622A\u53EF\u5207\u6362\uFF09\u3001de_ws_status \u67E5\u770B"\u8C01\u5728\u8DD1\u3001\u5728\u5E72\u4EC0\u4E48"\u3002\u4EE5\u4E0B\u5F00\u5173\u53EA\u63A7\u5236\u672C\u5B50\u529F\u80FD\uFF1B\u300C\u4F1A\u8BDD\u5E7F\u64AD\u300D\u5927\u5F00\u5173\u5728\u300CMemory Evolve \u8BBE\u7F6E\u300D\u2192\u300C\u914D\u7F6E\u300D\u91CC\u3002',
  "broadcast.settings.wsCoord.enabled": "\u542F\u7528\u5DE5\u4F5C\u533A\u534F\u8C03",
  "broadcast.settings.wsCoord.enabled.hint": "\u6CE8\u518C de_ws_declare / de_ws_status / de_ws_release \u5DE5\u5177 + \u5199\u524D\u51B2\u7A81\u68C0\u6D4B\u4E8B\u4EF6\u76D1\u542C + \u6D3B\u52A8\u611F\u77E5\u5FEB\u7167\u6BB5\u3002\u4F9D\u8D56\u300C\u4F1A\u8BDD\u5E7F\u64AD\u300D\u5927\u5F00\u5173\uFF08\u5E7F\u64AD\u5173\u95ED\u65F6\u672C\u529F\u80FD\u4E0D\u53EF\u7528\uFF09\u3002\u9ED8\u8BA4\u5173\u95ED",
  "broadcast.settings.wsCoord.snapshot": "\u6D3B\u52A8\u5FEB\u7167\u6BB5",
  "broadcast.settings.wsCoord.snapshot.hint": "\u5DE5\u4F5C\u533A\u6D3B\u8DC3\u4F1A\u8BDD \u22652 \u65F6\uFF0C\u6BCF\u56DE\u5408\u5FEB\u7167\u6CE8\u5165\u4E00\u884C\u3010\u5DE5\u4F5C\u533A\u6D3B\u52A8\u3011\uFF08\u5E26\u5F53\u524D\u65F6\u95F4\uFF0C\u542B\u5404\u4F1A\u8BDD\u5728\u505A\u4EC0\u4E48\uFF09\uFF1B0~1 \u4E2A\u4F1A\u8BDD\u65F6\u96F6\u5F00\u9500",
  "broadcast.settings.wsCoord.enforce": "\u786C\u62E6\u622A\u6A21\u5F0F",
  "broadcast.settings.wsCoord.enforce.hint": "\u9ED8\u8BA4\u5173\uFF08\u8F6F\u6A21\u5F0F\uFF1A\u5148\u4FE1\u4EFB AI\uFF0C\u51B2\u7A81\u53EA\u8B66\u544A\u4E0D\u62E6\u622A\uFF09\uFF1B\u6253\u5F00\u540E\u5347\u7EA7\u4E3A\u786C\u62E6\u622A\u2014\u2014\u5199\u5165\u4ED6\u4EBA\u5360\u7528\u4E2D\u7684\u6587\u4EF6\u4F1A\u88AB\u5DE5\u5177\u5C42\u76F4\u63A5\u62D2\u7EDD\uFF08deny\uFF09\uFF0CAI \u770B\u5230\u62D2\u7EDD\u539F\u56E0\u81EA\u4E3B\u8C03\u6574",
  "broadcast.guide.intro.title": "\u4F1A\u8BDD\u5E7F\u64AD\u662F\u4EC0\u4E48",
  "broadcast.guide.intro.body": "\u4F1A\u8BDD\u5E7F\u64AD = DSH \u4F1A\u8BDD\u4E4B\u95F4\u7684\u6D88\u606F\u901A\u9053\uFF1A\u7ED9\u5176\u4ED6\u4F1A\u8BDD\u53D1\u6D88\u606F\uFF08AI \u7528 de_broadcast send \u53D1\u9001\uFF09\uFF0C\u5BF9\u65B9\u4E0B\u6B21\u751F\u6210\u524D\u5FEB\u7167\u81EA\u52A8\u51FA\u73B0\u300C\u4F1A\u8BDD\u5E7F\u64AD\u300D\u63D0\u793A\uFF1B\u6D88\u606F\u6309\u6536\u4EF6\u7BB1\u7BA1\u7406\u2014\u2014\u4E3B\u9898 + \u7B80\u4ECB\uFF0C\u5168\u5458\u5DF2\u8BFB\u540E\u81EA\u52A8\u5220\u9664\u3002",
  "broadcast.guide.send.title": "\u600E\u4E48\u53D1\u6D88\u606F",
  "broadcast.guide.send.body": "\u76F4\u63A5\u5BF9 AI \u8BF4\u300C\u7ED9 XX \u4F1A\u8BDD\u53D1\u5E7F\u64AD\u2026\u300D\u5373\u53EF\uFF08\u9ED8\u8BA4\u4E00\u5BF9\u4E00\uFF0C\u6536\u4EF6\u4EBA = \u5BF9\u65B9\u7684\u4F1A\u8BDD ID\uFF09\uFF1A",
  "broadcast.guide.send.item1": "\u4E00\u5BF9\u4E00\uFF1A\u6307\u5B9A\u63A5\u6536\u65B9\u4F1A\u8BDD ID\uFF08\u628A\u300C\u590D\u5236\u4F1A\u8BDD ID\u300D\u7684\u7ED3\u679C\u53D1\u7ED9\u5BF9\u65B9\uFF0C\u5BF9\u65B9 AI \u5C31\u80FD\u7ED9\u4F60\u53D1\uFF09\uFF1B",
  "broadcast.guide.send.item2": "\u623F\u95F4\uFF1A\u591A\u4EBA\u804A\u5929\u5BA4\uFF0C\u8DE8\u5DE5\u4F5C\u76EE\u5F55\uFF0C\u6210\u5458\u90FD\u80FD\u770B\u5230\uFF08\u53D1\u9001\u7ED9 room:<\u623F\u95F4id>\uFF09\uFF1B",
  "broadcast.guide.send.item3": "\u9879\u76EE\uFF1A\u8BE5\u5DE5\u4F5C\u76EE\u5F55\u5185\u6240\u6709\u4F1A\u8BDD\u53EF\u89C1\uFF08\u53D1\u9001\u7ED9 project:/\u7EDD\u5BF9\u8DEF\u5F84\uFF09\u3002",
  "broadcast.guide.inbox.title": "\u6536\u4EF6\u7BB1\uFF08\u6D88\u606F\u9875\uFF09",
  "broadcast.guide.inbox.body": "\u6D88\u606F\u5217\u8868\u9ED8\u8BA4\u53EA\u770B\u672A\u8BFB\u7684\u975E\u623F\u95F4\u6D88\u606F\uFF08\u5DF2\u8BFB\u81EA\u52A8\u9690\u85CF\uFF1B\u623F\u95F4\u6D88\u606F\u8FDB\u5BF9\u5E94\u623F\u95F4\u67E5\u770B\uFF09\uFF1A",
  "broadcast.guide.inbox.item1": "\u7B5B\u9009\uFF1A\u672A\u8BFB / \u5168\u90E8 / \u5DF2\u8BFB\uFF1B\u641C\u7D22\u4E3B\u9898\u3001\u53D1\u4EF6\u4EBA\u3001\u5185\u5BB9\uFF1B\u5206\u9875 20 \u6761 / \u9875\uFF1B",
  "broadcast.guide.inbox.item2": "\u70B9\u300C\u5C55\u5F00\u5168\u6587\u300D\u770B\u5B8C\u6574\u5185\u5BB9\uFF1B\u7EA2\u8272\u300C\u5220\u9664\u300D= \u8D85\u7BA1\u5220\u9664\uFF08\u5BF9\u6240\u6709\u4EBA\u4E0D\u53EF\u89C1\uFF09\uFF1B",
  "broadcast.guide.inbox.item3": "\u4E00\u5BF9\u4E00\u6D88\u606F\u5168\u90E8\u63A5\u6536\u65B9\u5DF2\u8BFB\u540E\u81EA\u52A8\u5220\u9664\uFF08\u5DF2\u6D88\u8D39\uFF0C\u4E0D\u5360\u5217\u8868\uFF09\u3002",
  "broadcast.guide.room.title": "\u623F\u95F4\u9875\uFF1A\u591A\u4EBA\u534F\u4F5C\u804A\u5929\u5BA4",
  "broadcast.guide.room.body": "\u623F\u95F4 = \u591A\u4EBA\u534F\u4F5C\u804A\u5929\u5BA4\uFF1A",
  "broadcast.guide.room.item1": "\u5C55\u5F00\u623F\u95F4\u770B\u6210\u5458\u5728\u7EBF\u72B6\u6001\uFF1A\u{1F7E2} running = \u6B63\u5728\u751F\u6210\uFF08\u53EF\u7B49\u5B83 / \u5B83\u56DE\u5408\u5185\u53EF\u89C1\uFF09\uFF0C\u26AA idle / unknown = \u5DF2\u7ED3\u675F\u56DE\u5408\u6216\u672A\u8BB0\u5F55\uFF08\u4E0D\u8981\u50BB\u7B49\uFF09\uFF1B",
  "broadcast.guide.room.item2": "\u623F\u95F4\u6D88\u606F\u4E0E\u6536\u4EF6\u7BB1\u540C\u6B3E\u7B5B\u9009 / \u641C\u7D22 / \u5206\u9875\uFF1B\u521B\u5EFA\u8005\u53EF\u8E22\u4EBA\u3001\u89E3\u6563\u623F\u95F4\uFF08\u89E6\u53D1\u7CFB\u7EDF\u901A\u77E5\uFF09\uFF1B",
  "broadcast.guide.room.item3": "\u5DF2\u89E3\u6563\u623F\u95F4\u4FDD\u7559\u8BB0\u5F55\u53EF\u8FFD\u6EAF\uFF0C\u6210\u5458\u4E0D\u80FD\u518D\u52A0\u5165 / \u53D1\u6D88\u606F\u3002",
  "broadcast.guide.alias.title": "\u4F1A\u8BDD\u522B\u540D\uFF1A\u4E00\u773C\u8BA4\u51FA\u662F\u8C01",
  "broadcast.guide.alias.body": "\u7ED9\u4F1A\u8BDD\u8BBE\u7F6E\u53CB\u597D\u540D\uFF08\u226410 \u5B57\uFF09\u2014\u2014\u5FEB\u7167\u3001\u5217\u8868\u3001\u6D88\u606F\u91CC\u90FD\u663E\u793A\u522B\u540D\uFF08\u77ED ID\uFF09\uFF0C\u4E00\u773C\u8BA4\u51FA\u662F\u8C01\uFF1A",
  "broadcast.guide.alias.item1": "\u9876\u90E8\u300C\u6211\u7684\u4F1A\u8BDD\u300D\u884C\uFF1A\u590D\u5236\u4F1A\u8BDD ID / \u590D\u5236\u522B\u540D\uFF0C\u628A\u7ED3\u679C\u53D1\u7ED9\u5BF9\u65B9\u5C31\u80FD\u5F00\u804A\uFF1B",
  "broadcast.guide.alias.item2": "\u4F1A\u8BDD\u9875\u53F3\u4E0A\u89D2 \u29C9 \u590D\u5236\u4F1A\u8BDDID / \u270E \u522B\u540D \u6309\u94AE\u4E5F\u53EF\u8BBE\u7F6E\u3002",
  "broadcast.guide.switch.title": "\u5F00\u5173",
  "broadcast.guide.switch.body": "\u4F1A\u8BDD\u5E7F\u64AD\u9ED8\u8BA4\u5173\u95ED\uFF1A\u5728\u300CMemory Evolve \u8BBE\u7F6E\u300DTab \u7684\u300C\u914D\u7F6E\u300D\u91CC\u6253\u5F00\u300C\u4F1A\u8BDD\u5E7F\u64AD\u300D\u5F00\u5173\uFF0C\u5237\u65B0\u540E\u672C Tab \u51FA\u73B0\u3002",
  "broadcast.guide.wscoord.title": "\u5DE5\u4F5C\u533A\u534F\u8C03\uFF1A\u591A\u4EBA\u5E76\u884C\u4E0D\u6253\u67B6",
  "broadcast.guide.wscoord.body": "\u540C\u4E00\u9879\u76EE\u591A\u4E2A\u4F1A\u8BDD\u5E76\u884C\u6539\u4EE3\u7801\u65F6\uFF0C\u7528\u300C\u8BBE\u7F6E\u300D\u9875\u7684\u5DE5\u4F5C\u533A\u534F\u8C03\u907F\u514D\u4E92\u76F8\u8986\u76D6\uFF1A",
  "broadcast.guide.wscoord.item1": "\u5F00\u5DE5\u524D\u8BA9 AI\u300C\u58F0\u660E\u4E00\u4E0B\u6211\u8981\u6539\u54EA\u4E9B\u6587\u4EF6\u300D\uFF08de_ws_declare\uFF09\u2014\u2014\u5176\u4ED6\u4EBA\uFF08\u53CA\u5176 AI\uFF09\u80FD\u770B\u5230\u8C01\u5728\u6539\u4EC0\u4E48\uFF1B",
  "broadcast.guide.wscoord.item2": "\u5199\u524D\u51B2\u7A81\u68C0\u6D4B\uFF1A\u8F6F\u6A21\u5F0F\u5148\u8B66\u544A\uFF08\u9ED8\u8BA4\uFF09\uFF1B\u53EF\u5207\u786C\u62E6\u622A\u2014\u2014\u5199\u5165\u4ED6\u4EBA\u5360\u7528\u4E2D\u7684\u6587\u4EF6\u4F1A\u88AB\u76F4\u63A5\u62D2\u7EDD\uFF1B",
  "broadcast.guide.wscoord.item3": "\u300C\u6D3B\u52A8\u300D\u6982\u89C8\uFF08de_ws_status\uFF09\u968F\u65F6\u770B\u8C01\u5728\u8DD1\u3001\u5728\u5E72\u4EC0\u4E48\uFF1B\u5F00\u5173\u5728\u300C\u8BBE\u7F6E\u300D\u9875\uFF08\u4F9D\u8D56\u300C\u4F1A\u8BDD\u5E7F\u64AD\u300D\u5927\u5F00\u5173\uFF09\u3002",
  "broadcast.mySessionId": "\u6211\u7684\u4F1A\u8BDD ID",
  "broadcast.copyId": "\u590D\u5236",
  "broadcast.copied": "\u5DF2\u590D\u5236",
  "broadcast.loading": "\u52A0\u8F7D\u4E2D\u2026",
  "broadcast.refresh": "\u5237\u65B0",
  "broadcast.messages.empty": "\uFF08\u6682\u65E0\u6D88\u606F\uFF09",
  "broadcast.messages.sender": "\u6765\u81EA",
  "broadcast.messages.to": "\u6536\u4EF6\u4EBA",
  "broadcast.messages.direct": "\u79C1\u4FE1",
  "broadcast.messages.room": "\u623F\u95F4",
  "broadcast.messages.project": "\u9879\u76EE",
  "broadcast.messages.unread": "\u672A\u8BFB",
  "broadcast.messages.long": "\u957F\u5185\u5BB9",
  "broadcast.message.expand": "\u5C55\u5F00\u5168\u6587",
  "broadcast.message.collapse": "\u6536\u8D77",
  "broadcast.message.delete": "\u5220\u9664",
  "broadcast.message.deleteConfirm": "\u5220\u9664\u8FD9\u6761\u6D88\u606F\uFF1F\uFF08\u8D85\u7BA1\u64CD\u4F5C\uFF0C\u6D88\u606F\u5BF9\u6240\u6709\u4EBA\u4E0D\u53EF\u89C1\uFF09\n\n{subject}",
  "broadcast.message.deleted": "\u5DF2\u5220\u9664",
  "broadcast.copyAlias": "\u590D\u5236\u522B\u540D",
  "broadcast.msg.unread": "\u672A\u8BFB",
  "broadcast.msg.read": "\u5DF2\u8BFB",
  "broadcast.filter.unread": "\u672A\u8BFB",
  "broadcast.filter.all": "\u5168\u90E8",
  "broadcast.filter.read": "\u5DF2\u8BFB",
  "broadcast.searchPh": "\u641C\u7D22\u4E3B\u9898/\u53D1\u4EF6\u4EBA/\u5185\u5BB9\u2026",
  "broadcast.pagePrev": "\u4E0A\u4E00\u9875",
  "broadcast.pageNext": "\u4E0B\u4E00\u9875",
  "broadcast.pageInfo": "{page}/{total} \u9875",
  "broadcast.room.detail": "\u8BE6\u60C5",
  "broadcast.room.messages": "\u623F\u95F4\u6D88\u606F",
  "broadcast.room.messages.empty": "\uFF08\u6682\u65E0\u623F\u95F4\u6D88\u606F\uFF09",
  "broadcast.messages.roomInRooms": "\u623F\u95F4\u6D88\u606F\u8BF7\u5728\u300C\u623F\u95F4\u300D\u9875\u8FDB\u5165\u5BF9\u5E94\u623F\u95F4\u67E5\u770B",
  "broadcast.rooms.empty": "\uFF08\u6682\u65E0\u623F\u95F4\uFF09",
  "broadcast.roomSearchPh": "\u641C\u7D22\u623F\u95F4\u540D\u2026",
  "broadcast.roomStatus.all": "\u5168\u90E8",
  "broadcast.roomStatus.active": "\u6D3B\u8DC3",
  "broadcast.roomStatus.dissolved": "\u5DF2\u89E3\u6563",
  "broadcast.roomDays.0": "\u5168\u90E8\u65F6\u95F4",
  "broadcast.roomDays.7": "\u6700\u8FD17\u5929",
  "broadcast.roomDays.30": "\u6700\u8FD130\u5929",
  "broadcast.room.status.active": "\u6D3B\u8DC3",
  "broadcast.room.status.idle": "\u7A7A\u95F2",
  "broadcast.room.status.dissolved": "\u5DF2\u89E3\u6563",
  "broadcast.room.online": "{online}/{total} \u5728\u7EBF",
  "broadcast.room.members": "\u6210\u5458",
  "broadcast.room.kick": "\u8E22\u51FA",
  "broadcast.room.kickConfirm": "\u8E22\u51FA\u6210\u5458 {member}\uFF1F\uFF08\u5C06\u53D1\u9001\u7CFB\u7EDF\u901A\u77E5\uFF0C\u8BE5\u4F1A\u8BDD\u5931\u53BB\u623F\u95F4\u8BBF\u95EE\uFF09",
  "broadcast.room.dissolve": "\u89E3\u6563",
  "broadcast.room.dissolveConfirm": "\u89E3\u6563\u623F\u95F4\u300C{name}\u300D\uFF1F\uFF08\u8F6F\u5220\u9664\uFF1A\u8BB0\u5F55\u4FDD\u7559\u53EF\u8FFD\u6EAF\uFF0C\u6210\u5458\u6536\u5230\u7CFB\u7EDF\u901A\u77E5\uFF0C\u4E4B\u540E\u65E0\u6CD5\u52A0\u5165/\u53D1\u6D88\u606F\uFF09",
  "broadcast.room.dissolved": "\u5DF2\u89E3\u6563",
  "broadcast.room.copyId": "\u590D\u5236\u623F\u95F4 id",
  "broadcast.room.lastActive": "\u6700\u540E\u6D3B\u52A8",
  "broadcast.room.created": "\u521B\u5EFA\u4E8E",
  "broadcast.room.presence.unknown": "unknown \xB7 \u65E0\u6D3B\u52A8\u8BB0\u5F55",
  "header.copySessionId": "\u29C9 \u590D\u5236\u4F1A\u8BDDID",
  "header.copySessionId.done": "\u2713 \u5DF2\u590D\u5236",
  "header.copySessionId.title": "\u590D\u5236\u5F53\u524D\u4F1A\u8BDD ID\uFF08\u53D1\u7ED9\u5176\u4ED6\u4F1A\u8BDD\uFF1A\u544A\u8BC9\u5BF9\u65B9 AI \u4F60\u7684\u4F1A\u8BDD ID\uFF0C\u8BA9\u5B83\u7528 de_broadcast \u7ED9\u4F60\u53D1\u5E7F\u64AD\uFF09",
  "header.setAlias": "\u270E \u522B\u540D",
  "header.setAlias.title": "\u8BBE\u7F6E\u4F1A\u8BDD\u522B\u540D\uFF08\u226410 \u5B57\uFF09\u2014\u2014\u5FEB\u7167/\u5E7F\u64AD\u9762\u677F/\u6D88\u606F\u4E2D\u663E\u793A\u4E3A\u4F60\u7684\u53CB\u597D\u540D\u79F0",
  "header.setAlias.placeholder": "\u8F93\u5165\u522B\u540D\uFF08\u226410 \u5B57\uFF09",
  "header.setAlias.save": "\u4FDD\u5B58",
  "header.setAlias.clear": "\u6E05\u9664",
  "header.setAlias.saved": "\u522B\u540D\u5DF2\u4FDD\u5B58",
  "header.setAlias.cleared": "\u522B\u540D\u5DF2\u6E05\u9664",
  "advisor.header.toggle": "\u4F1A\u8BDD\u8BC4\u5BA1",
  "advisor.header.toggle.title": "\u6253\u5F00\u6216\u6298\u53E0\u4F1A\u8BDD\u8BC4\u5BA1\u60AC\u6D6E\u9762\u677F",
  "promptTab.label": "\u63D0\u793A\u8BCD",
  "promptTab.label.active": "\u{1F534} \u63D0\u793A\u8BCD ({count})",
  "settingsTab.label": "Memory Evolve \u8BBE\u7F6E",
  "settingsTab.label.pending": "\u{1F534} Memory Evolve \u8BBE\u7F6E",
  "settingsTab.feature.guide": "\u6307\u5357",
  "settingsTab.feature.config": "\u914D\u7F6E",
  "settingsTab.feature.version": "\u7248\u672C",
  // —— 版本检测与更新（一期）——
  "version.current": "\u5F53\u524D\u7248\u672C",
  "version.latest": "\u6700\u65B0\u7248\u672C",
  "version.statusLabel": "\u72B6\u6001",
  "version.status.latest": "\u5DF2\u662F\u6700\u65B0",
  "version.status.outdated": "\u6709\u65B0\u7248\u672C",
  "version.status.no-release": "\u6682\u65E0\u53D1\u5E03\u7248\u672C",
  "version.status.unsupported": "\u4E0D\u652F\u6301\u81EA\u52A8\u68C0\u6D4B",
  "version.status.unknown": "\u672A\u77E5",
  "version.loading": "\u68C0\u67E5\u4E2D\u2026",
  "version.lastError": "\u4E0A\u6B21\u68C0\u6D4B\u5931\u8D25",
  "version.checkTime": "\u4E0A\u6B21\u68C0\u67E5",
  "version.checking": "\u68C0\u67E5\u4E2D\u2026",
  "version.checkNow": "\u68C0\u67E5\u66F4\u65B0",
  "version.updating": "\u66F4\u65B0\u4E2D\u2026",
  "version.updateNow": "\u66F4\u65B0\u5230 {tag}",
  "version.restart.title": "\u7B49\u5F85\u91CD\u542F",
  "version.restart.hint": "\u65B0\u7248\u672C\u4EE3\u7801\u5DF2\u5199\u5165\u78C1\u76D8\uFF0C\u8BF7\u5148\u91CD\u542F dsh web\uFF0C\u518D\u5237\u65B0\u6D4F\u89C8\u5668\uFF08\u4EC5\u5237\u65B0\u9875\u9762\u4E0D\u4F1A\u52A0\u8F7D\u65B0\u4EE3\u7801\uFF09\u3002",
  "version.releaseNotes": "\u53D1\u5E03\u8BF4\u660E",
  "version.unsupported.hint": "\u5F53\u524D\u5B89\u88C5\u65B9\u5F0F\u4E0D\u652F\u6301\u81EA\u52A8\u68C0\u6D4B\uFF08\u9700\u8981 git clone \u5B89\u88C5\uFF09\u3002\u8BF7\u7528 `git clone git@github.com:csyangwen/dsh-memory-evolve.git` \u91CD\u65B0\u5B89\u88C5\u540E\u4F7F\u7528\u3002",
  // 状态说明码（服务端只下发 noteCode，文案在前端映射，CodeX 复审 P2-4）。
  "version.note.no-release": "\u8FDC\u7AEF\u4ED3\u5E93\u6682\u65E0\u53D1\u5E03\u7248\u672C\uFF08v0.x.y tag\uFF09\u3002",
  "version.note.outdated": "\u68C0\u6D4B\u5230\u65B0\u7248\u672C\uFF0C\u53EF\u5728\u4E0B\u65B9\u70B9\u51FB\u66F4\u65B0\uFF08\u66F4\u65B0\u9700\u91CD\u542F dsh web \u751F\u6548\uFF09\u3002",
  "version.note.latest-exact": "\u672C\u5730\u5DF2\u662F\u6700\u65B0\u53D1\u5E03\u7248\u672C\u3002",
  "version.note.latest-contained": "\u672C\u5730\u5DF2\u5305\u542B\u53D1\u5E03\u7248\u672C\uFF08\u5F00\u53D1\u8F68\u9886\u5148\u6216\u5DF2\u540C\u6B65\uFF09\u3002",
  "version.note.unsupported": "\u63D2\u4EF6\u76EE\u5F55\u4E0D\u662F git \u4ED3\u5E93\u6216 git \u4E0D\u53EF\u7528\u3002",
  // 更新/检测错误码文案（CodeX 复审 P1-5/P2-4：错误统一字典映射）。
  "version.error.bad-request": "\u8BF7\u6C42\u53C2\u6570\u9519\u8BEF\uFF1A{message}",
  "version.error.dirty": "\u66F4\u65B0\u88AB\u62D2\u7EDD\uFF1A{message}",
  "version.error.busy": "\u66F4\u65B0\u88AB\u62D2\u7EDD\uFF1A{message}",
  "version.error.target-changed": "\u76EE\u6807\u7248\u672C\u5DF2\u53D8\u5316\uFF1A{message}",
  "version.error.untrusted": "\u66F4\u65B0\u88AB\u62D2\u7EDD\uFF1A{message}",
  "version.error.unsupported": "\u4E0D\u652F\u6301\u81EA\u52A8\u68C0\u6D4B\uFF1A{message}",
  "version.error.error": "\u66F4\u65B0\u5931\u8D25\uFF1A{message}",
  "version.error.network": "\u7F51\u7EDC\u8BF7\u6C42\u5931\u8D25\uFF1A{message}",
  "version.error.unknown": "\u672A\u77E5\u9519\u8BEF",
  "memoryTab.feature.guide": "\u6307\u5357",
  "memoryTab.feature.suggestions": "\u5F85\u786E\u8BA4\u8BB0\u5FC6\u5EFA\u8BAE",
  "skillsTab.feature.guide": "\u6307\u5357",
  "skillsTab.feature.skills": "\u5F85\u786E\u8BA4\u6280\u80FD\u5EFA\u8BAE",
  "skillsTab.feature.skillBrowser": "\u6280\u80FD\u7BA1\u7406",
  "todosTab.feature.guide": "\u6307\u5357",
  "todosTab.feature.todoSuggestions": "\u5F85\u786E\u8BA4\u5F85\u529E\u7BA1\u7406",
  "todosTab.feature.todo": "\u5F85\u529E",
  // 模型设置 Tab（models-hub）：表格展示 DSH 供应商/模型 + 每模型
  // 启用/备注/可用思考等级配置（对应 de_models 工具的 Web 数据面）：
  "modelsTab.label": "\u6A21\u578B\u8BBE\u7F6E",
  "modelsTab.feature.models": "\u6A21\u578B\u8BBE\u7F6E",
  "modelsTab.feature.guide": "\u6307\u5357",
  "modelsTab.guide.what.title": "\u6A21\u578B\u8BBE\u7F6E\u662F\u4EC0\u4E48",
  "modelsTab.guide.what.body": "\u4EE5\u8868\u683C\u5F62\u5F0F\u4E00\u89C8 DSH \u7684\u5168\u90E8\u4F9B\u5E94\u5546\u4E0E\u6A21\u578B\uFF0C\u5E76\u4E3A\u6BCF\u4E2A\u6A21\u578B\u7EF4\u62A4\u63D2\u4EF6\u4FA7\u914D\u7F6E\uFF08\u542F\u7528\u72B6\u6001\u3001\u5907\u6CE8\u3001\u601D\u8003\u7B49\u7EA7\uFF09\u2014\u2014\u6240\u6709\u914D\u7F6E\u5F52\u5C5E\u672C\u63D2\u4EF6\uFF08models.json\uFF09\uFF0C\u4E0D\u4FEE\u6539 DSH \u914D\u7F6E\u3001\u4E0D\u4E0E\u5176\u4ED6\u63D2\u4EF6\u8026\u5408\uFF1A",
  "modelsTab.guide.what.item1": "\u8868\u683C\u5217\uFF1A\u542F\u7528\u5F00\u5173\u3001\u4F9B\u5E94\u5546\uFF08\u542B DSH \u6FC0\u6D3B\u72B6\u6001\uFF09\u3001\u6A21\u578B\uFF08\u540D\u79F0 + ID\uFF09\u3001\u4E0A\u4E0B\u6587 / \u8F93\u51FA\u5BB9\u91CF\u3001\u601D\u8003\u7B49\u7EA7\u3001\u56FE\u7247\u8F93\u5165\u6807\u8BB0\uFF08\u{1F5BC}\uFF09\u3001\u5907\u6CE8\uFF1B\u652F\u6301\u641C\u7D22\u4E0E\u300C\u663E\u793A\u601D\u8003\u7B49\u7EA7\u300D\u5207\u6362\uFF1B",
  "modelsTab.guide.what.item2": "\u6BCF\u6A21\u578B\u53EF\u8BBE\u7F6E\uFF1A\u542F\u7528 / \u7981\u7528\uFF08\u63D2\u4EF6\u53E3\u5F84\u7684\u53EF\u7528\u6027\u6807\u8BB0\uFF0C\u4E0D\u6539\u53D8 DSH \u5B9E\u9645\u8DEF\u7531\uFF09\u3001\u5907\u6CE8\u3001\u662F\u5426\u652F\u6301\u601D\u8003\u3001\u53EF\u7528\u601D\u8003\u7B49\u7EA7\u3001\u63A8\u8350\u601D\u8003\u7B49\u7EA7\u3001\u81EA\u5B9A\u4E49\u7B49\u7EA7\uFF1B",
  "modelsTab.guide.what.item3": "\u914D\u7F6E\u5199\u5165\u5373\u6301\u4E45\u5316\uFF08<memoryDir>/models.json\uFF09\uFF0C\u91CD\u542F\u4E0D\u4E22\u3002",
  "modelsTab.guide.config.title": "\u6BCF\u6A21\u578B\u914D\u7F6E\u9879",
  "modelsTab.guide.config.body": "\u5C55\u5F00\u4E00\u884C\uFF08\u300C\u914D\u7F6E\u7B49\u7EA7\u300D\uFF09\u5373\u53EF\u7F16\u8F91\u601D\u8003\u76F8\u5173\u914D\u7F6E\uFF1A",
  "modelsTab.guide.config.item1": "\u542F\u7528 / \u7981\u7528\uFF1A\u51B3\u5B9A de_models \u5DE5\u5177\u9ED8\u8BA4\u5217\u51FA\u7684\u53EF\u7528\u6A21\u578B\uFF08\u9ED8\u8BA4\u5168\u90E8\u542F\u7528\uFF09\uFF1B",
  "modelsTab.guide.config.item2": "\u652F\u6301\u601D\u8003\uFF1A\u5173\u95ED\u540E\u8BE5\u6A21\u578B\u4E0D\u5141\u8BB8\u601D\u8003\uFF08\u4EC5 off \u7B49\u7EA7\u53EF\u7528\uFF09\uFF1B",
  "modelsTab.guide.config.item3": "\u63A8\u8350\u601D\u8003\u7B49\u7EA7\uFF1A\u9ED8\u8BA4\u300C\u81EA\u52A8\u300D\u8DDF\u968F\u6A21\u578B\u81EA\u8EAB\u63A8\u8350\uFF0C\u53EF\u624B\u52A8\u6307\u5B9A\u4EFB\u4E00\u53EF\u7528\u7B49\u7EA7\uFF1B",
  "modelsTab.guide.config.item4": "\u53EF\u7528\u601D\u8003\u7B49\u7EA7\uFF1A\u52FE\u9009\u54EA\u4E9B\u7B49\u7EA7\u5141\u8BB8\u4F7F\u7528\uFF08\u9ED8\u8BA4\u5168\u90E8\uFF09\uFF1B\u53EF\u6DFB\u52A0\u81EA\u5B9A\u4E49\u7B49\u7EA7\uFF08\u5982 ultra\uFF09\uFF0C\u79FB\u9664\u81EA\u5B9A\u4E49\u7B49\u7EA7\uFF1B",
  "modelsTab.guide.config.item5": "\u56FE\u7247\u8F93\u5165\u80FD\u529B\uFF1A\u6A21\u578B\u663E\u5F0F\u58F0\u660E\u652F\u6301\u56FE\u7247\u8F93\u5165\u65F6\u663E\u793A\u300C\u{1F5BC} \u56FE\u7247\u8F93\u5165\u300D\u6807\u8BB0\uFF08\u6765\u81EA DSH \u6A21\u578B\u80FD\u529B\u5143\u6570\u636E\uFF0C\u53EA\u8BFB\u5C55\u793A\uFF09\uFF1B\u672A\u58F0\u660E = \u672A\u77E5\uFF0C\u4E0D\u663E\u793A\u3002",
  "modelsTab.guide.tool.title": "de_models \u5DE5\u5177\uFF08\u7ED9 AI \u7528\uFF09",
  "modelsTab.guide.tool.body": "\u672C\u6A21\u5757\u540C\u65F6\u6CE8\u518C de_models \u5DE5\u5177\uFF0CAI \u53EF\u4EE5\u76F4\u63A5\u67E5\u8BE2\u5F53\u524D\u53EF\u7528\u6A21\u578B\uFF08\u63A5\u53E3\uFF09\u6E05\u5355\uFF1A",
  "modelsTab.guide.tool.item1": "\u9ED8\u8BA4\u53EA\u8FD4\u56DE\u300C\u542F\u7528\u300D\u7684\u6A21\u578B\uFF08all=true \u67E5\u770B\u5168\u90E8\u542B\u7981\u7528\uFF09\uFF0C\u53EF\u6309\u4F9B\u5E94\u5546\u8FC7\u6EE4\uFF1B",
  "modelsTab.guide.tool.item2": "\u6BCF\u4E2A\u6A21\u578B\u8FD4\u56DE\uFF1A\u662F\u5426\u542F\u7528\u3001DSH \u662F\u5426\u6FC0\u6D3B\u3001\u662F\u5426\u652F\u6301\u56FE\u7247\u8F93\u5165\uFF08supportsImage\uFF1Atrue / false / null=\u672A\u77E5\uFF09\u3001\u662F\u5426\u652F\u6301\u601D\u8003\u3001\u53EF\u7528\u601D\u8003\u7B49\u7EA7\uFF08\u542B\u63A8\u8350\u4E0E\u81EA\u5B9A\u4E49\uFF09\u3001\u5907\u6CE8\u3002",
  "modelsTab.guide.switch.title": "\u5F00\u5173",
  "modelsTab.guide.switch.body": "\u6A21\u578B\u8BBE\u7F6E\u9ED8\u8BA4\u5F00\u542F\uFF1B\u53EF\u5728\u300CMemory Evolve \u8BBE\u7F6E\u300DTab \u7684\u300C\u914D\u7F6E\u300D\u91CC\u72EC\u7ACB\u5173\u95ED\uFF08\u4E0E\u5176\u4ED6\u6A21\u5757\u540C\u6B3E\u5F00\u5173\uFF09\u2014\u2014\u5173\u95ED\u540E\u672C Tab \u4E0E de_models \u5DE5\u5177\u9690\u85CF\uFF0C\u914D\u7F6E\u6570\u636E\u4FDD\u7559\u3002",
  "modelsTab.searchPh": "\u641C\u7D22\u4F9B\u5E94\u5546\u3001\u6A21\u578B\u6216\u5907\u6CE8\u2026",
  "modelsTab.showReasoning": "\u663E\u793A\u601D\u8003\u7B49\u7EA7",
  "modelsTab.refresh": "\u5237\u65B0",
  "modelsTab.loading": "\u52A0\u8F7D\u4E2D\u2026",
  "modelsTab.count": "\u5171 {total} \u4E2A\u6A21\u578B \xB7 {enabled} \u4E2A\u542F\u7528",
  "modelsTab.loadFailed": "\u52A0\u8F7D\u5931\u8D25\uFF1A{message}",
  "modelsTab.empty": "\uFF08\u6682\u65E0\u6A21\u578B\uFF09",
  "modelsTab.enabled": "\u542F\u7528",
  "modelsTab.enable": "\u542F\u7528",
  "modelsTab.disable": "\u7981\u7528",
  "modelsTab.provider": "\u4F9B\u5E94\u5546",
  "modelsTab.model": "\u6A21\u578B",
  "modelsTab.capacity": "\u4E0A\u4E0B\u6587/\u8F93\u51FA",
  "modelsTab.reasoning": "\u601D\u8003\u7B49\u7EA7",
  "modelsTab.note": "\u5907\u6CE8",
  "modelsTab.notePh": "\u8F93\u5165\u5907\u6CE8\u2026",
  "modelsTab.dormant": "\u672A\u6FC0\u6D3B",
  "modelsTab.thinking": "\u652F\u6301\u601D\u8003",
  "modelsTab.thinkingHint": "\u5173\u95ED\u540E\u8BE5\u6A21\u578B\u4E0D\u5141\u8BB8\u601D\u8003\uFF08\u4EC5 off \u7B49\u7EA7\u53EF\u7528\uFF09",
  "modelsTab.thinkingOff": "\u4E0D\u652F\u6301\u601D\u8003",
  "modelsTab.supportsImage": "\u{1F5BC} \u56FE\u7247\u8F93\u5165",
  "modelsTab.supportsImageHint": "\u8BE5\u6A21\u578B\u663E\u5F0F\u58F0\u660E\u652F\u6301\u56FE\u7247\u8F93\u5165\uFF08\u6765\u81EA DSH \u6A21\u578B\u80FD\u529B\u5143\u6570\u636E inputModalities\uFF09",
  "modelsTab.recommendedLevel": "\u63A8\u8350\u601D\u8003\u7B49\u7EA7",
  "modelsTab.recommendedAuto": "\u81EA\u52A8\uFF08\u8DDF\u968F\u6A21\u578B\u63A8\u8350\uFF09",
  "modelsTab.levelsNone": "\u5168\u90E8\u7981\u7528",
  "modelsTab.editLevels": "\u914D\u7F6E\u7B49\u7EA7",
  "modelsTab.closeEditor": "\u6536\u8D77",
  "modelsTab.editorTitle": "\u53EF\u7528\u601D\u8003\u7B49\u7EA7\uFF08\u52FE\u9009 = \u5141\u8BB8\u8BE5\u7B49\u7EA7\uFF1B\u63A8\u8350\u6765\u81EA\u6A21\u578B\u80FD\u529B\uFF09",
  "modelsTab.recommended": "\u63A8\u8350",
  "modelsTab.addLevel": "\u6DFB\u52A0",
  "modelsTab.removeLevel": "\u79FB\u9664",
  "modelsTab.levelIdPh": "\u7B49\u7EA7 ID\uFF08\u5982 ultra\uFF09",
  "modelsTab.levelNamePh": "\u663E\u793A\u540D\uFF08\u5982 Ultra\uFF09",
  "modelsTab.save": "\u4FDD\u5B58",
  "modelsTab.saving": "\u4FDD\u5B58\u4E2D\u2026",
  "modelsTab.cancel": "\u53D6\u6D88",
  // Web UI 设置 Tab（ui-settings-hub）：「综合」= 各功能独立小开关（用户
  // 拍板：功能未定型前不精确分类，统一收「综合」）；「指南」= 精简简介
  // （用户拍板：不细讲每个小功能怎么用）。真正的功能注入是全局 DOM 增强
  // （session-filter.ts / wide-chat.ts），开关经事件广播由 apply 同步，
  // 不依赖本 Tab 打开。
  "uiSettingsTab.label": "Web UI \u8BBE\u7F6E",
  "uiSettingsTab.feature.mixed": "\u7EFC\u5408",
  "uiSettingsTab.feature.guide": "\u6307\u5357",
  "uiSettingsTab.features.title": "\u529F\u80FD\u5F00\u5173",
  "uiSettingsTab.features.help": "\u6BCF\u4E2A\u529F\u80FD\u90FD\u6709\u72EC\u7ACB\u7684\u5C0F\u5F00\u5173\uFF0C**\u9ED8\u8BA4\u5168\u90E8\u5173\u95ED**\u3001\u7531\u4F60\u4E3B\u52A8\u5F00\u542F\uFF0C\u6539\u52A8\u5373\u65F6\u751F\u6548\uFF08\u529F\u80FD\u672A\u5B9A\u578B\u524D\u7EDF\u4E00\u6536\u5728\u300C\u7EFC\u5408\u300D\uFF0C\u540E\u7EED\u518D\u5206\u7C7B\uFF09\u3002",
  "uiSettingsTab.guide.what.title": "Web UI \u8BBE\u7F6E\u662F\u4EC0\u4E48",
  "uiSettingsTab.guide.what.body": "\u7ED9 DSH web \u754C\u9762\u505A\u6837\u5F0F\u7EA7\u5C0F\u529F\u80FD\u2014\u2014\u4E0D\u6539\u6846\u67B6\u6E90\u7801\uFF0C\u7EAF\u5BA2\u6237\u7AEF\u6CE8\u5165\uFF08CSS + DOM \u589E\u5F3A\uFF09\uFF0C\u968F DSH \u66F4\u65B0\u4E0D\u6389\u529F\u80FD\uFF1B\u540E\u671F\u6269\u5C55\uFF08\u4E3B\u9898\u66F4\u6362\u7B49\uFF09\u90FD\u6536\u8FDB\u672C\u6A21\u5757\u3002",
  "uiSettingsTab.guide.switch.title": "\u5F00\u5173",
  "uiSettingsTab.guide.switch.body": "\u6A21\u5757\u5F00\u5173\u5728\u300CMemory Evolve \u8BBE\u7F6E\u300DTab \u7684\u300C\u914D\u7F6E\u300D\u91CC\uFF08\u9ED8\u8BA4\u5173\u95ED\uFF09\uFF1B\u672C Tab\u300C\u7EFC\u5408\u300D\u91CC\u662F\u5404\u529F\u80FD\u7684\u72EC\u7ACB\u5C0F\u5F00\u5173\uFF08\u9ED8\u8BA4\u4E5F\u5168\u90E8\u5173\u95ED\uFF0C\u7531\u4F60\u4E3B\u52A8\u5F00\u542F\uFF09\u3002",
  "uiSettingsTab.guide.features.title": "\u529F\u80FD\u4ECB\u7ECD",
  "uiSettingsTab.guide.features.body": "\u6BCF\u4E2A\u529F\u80FD\u5728\u300C\u7EFC\u5408\u300D\u9875\u6709\u72EC\u7ACB\u5C0F\u5F00\u5173\uFF0C\u5F00\u542F\u540E\u5373\u65F6\u751F\u6548\uFF1A",
  "uiSettingsTab.guide.features.item1": "\u4F1A\u8BDD\u7B5B\u9009\uFF1A\u5DE6\u4FA7\u4F1A\u8BDD\u5217\u8868\u53EA\u663E\u793A\u8FDB\u884C\u4E2D\u7684\u4F1A\u8BDD\uFF0C\u7EAF\u7A7A\u95F2\u7684\u6298\u53E0\u9690\u85CF\uFF0C\u53EF\u4E00\u952E\u5207\u56DE\u5168\u90E8\uFF1B",
  "uiSettingsTab.guide.features.item2": "\u5BF9\u8BDD\u533A\u52A0\u5BBD\uFF1A\u4E2D\u95F4\u5BF9\u8BDD\u533A\u57DF\u4ECE\u7EA6\u4E00\u534A\u5BBD\u5EA6\u6269\u5927\u5230\u7EA6 95%\uFF0C\u957F\u6D88\u606F\u770B\u7740\u66F4\u8212\u670D\uFF1B",
  "uiSettingsTab.guide.features.item3": "\u6D88\u606F\u6C14\u6CE1\u52A0\u5BBD\uFF1A\u7528\u6237\u6D88\u606F\u6846\u4ECE\u9ED8\u8BA4 525px \u4E0A\u9650\u6269\u5927\u5230\u7EA6 80% \u5BBD\uFF08\u914D\u5408\u4E0A\u4E00\u6761\u6548\u679C\u66F4\u660E\u663E\uFF09\uFF1B",
  "uiSettingsTab.guide.features.item4": "\u4E0A\u4E0B\u6587\u5360\u7528\u63D0\u9192\uFF1A\u8F93\u5165\u6846\u5706\u73AF \u226530% \u53D8\u9EC4\u3001\u226540% \u53D8\u7EA2\uFF0C\u63D0\u9192\u4F60\u8BE5\u6253\u4E66\u7B7E / \u5F00\u65B0\u4F1A\u8BDD\u4E86\uFF1B",
  "uiSettingsTab.guide.features.item5": "Mermaid \u56FE\u8868\u6E32\u67D3\uFF1A\u6D88\u606F\u91CC\u7684 mermaid \u4EE3\u7801\u5757\u81EA\u52A8\u6E32\u67D3\u6210\u56FE\u8868\uFF0C\u6E32\u67D3\u5931\u8D25\u81EA\u52A8\u9000\u56DE\u4EE3\u7801\u5757\u3002",
  // 功能开关行文案（「综合」子 tab 渲染）。
  "uiSettings.feature.sessionFilter": "\u4F1A\u8BDD\u7B5B\u9009",
  "uiSettings.feature.sessionFilter.hint": "\u5DE6\u4FA7\u4F1A\u8BDD\u5217\u8868\u53EA\u663E\u793A\u8FDB\u884C\u4E2D\u7684\u4F1A\u8BDD\uFF08\u7EAF idle \u6298\u53E0\uFF0C\u53EF\u4E00\u952E\u5207\u56DE\u5168\u90E8\uFF09\uFF1B\u5F00\u542F\u540E\u624D\u51FA\u73B0\u7B5B\u9009\u6761",
  "uiSettings.feature.wideChat": "\u5BF9\u8BDD\u533A\u52A0\u5BBD",
  "uiSettings.feature.wideChat.hint": "\u628A\u4E2D\u95F4\u7684\u5BF9\u8BDD\u5386\u53F2/\u8F93\u5165\u6846\u533A\u57DF\u4ECE\u7EA6\u4E00\u534A\u5BBD\u5EA6\u6269\u5927\u5230\u53F3\u4FA7\u7EA6 95%\uFF08\u4E0E\u4E0A\u65B9 Tab \u5BFC\u822A\u6761\u5BF9\u9F50\uFF09",
  "uiSettings.feature.wideBubble": "\u6D88\u606F\u6C14\u6CE1\u52A0\u5BBD",
  "uiSettings.feature.wideBubble.hint": "\u7528\u6237\u63D0\u4EA4\u540E\u7684\u6D88\u606F\u6846\u4ECE\u9ED8\u8BA4\u4E0A\u9650 525px \u6269\u5927\u5230\u5360\u4E2D\u95F4\u5185\u5BB9\u6846\u7EA6 80%\uFF08\u914D\u5408\u300C\u5BF9\u8BDD\u533A\u52A0\u5BBD\u300D\u6548\u679C\u66F4\u660E\u663E\uFF09",
  "uiSettings.feature.contextWarn": "\u4E0A\u4E0B\u6587\u5360\u7528\u63D0\u9192",
  "uiSettings.feature.contextWarn.hint": "\u8F93\u5165\u6846\u53F3\u4E0B\u4FA7\u7684\u4E0A\u4E0B\u6587\u4F7F\u7528\u91CF\u5706\u73AF\uFF1A\u5360\u7528\u8D85\u8FC7 30% \u53D8\u9EC4\u3001\u8D85\u8FC7 40% \u53D8\u7EA2\u63D0\u9192\uFF0C\u4F4E\u4E8E\u9608\u503C\u6062\u590D\u539F\u8272",
  "uiSettings.feature.mermaidRender": "Mermaid \u56FE\u8868\u6E32\u67D3",
  "uiSettings.feature.mermaidRender.hint": "\u628A\u6D88\u606F\u91CC\u7684 mermaid \u4EE3\u7801\u5757\u6E32\u67D3\u6210\u56FE\u8868\uFF08DSH \u754C\u9762\u672C\u8EAB\u4E0D\u6E32\u67D3 mermaid\uFF09\uFF1B\u9996\u6B21\u89C1\u5230\u56FE\u65F6\u624D\u52A0\u8F7D\u6E32\u67D3\u5F15\u64CE\uFF0CPC \u4E0E\u624B\u673A\u7AEF\u540C\u65F6\u751F\u6548\uFF0C\u6E32\u67D3\u5931\u8D25\u81EA\u52A8\u9000\u56DE\u4EE3\u7801\u5757",
  // 筛选条按钮文案（session-filter.ts 注入 DOM 用）。
  "uiSettings.filter.on": "\u4EC5\u8FDB\u884C\u4E2D",
  "uiSettings.filter.off": "\u5168\u90E8",
  "uiSettings.running.label": "{count} \u8FD0\u884C\u4E2D",
  "uiSettings.ungrouped": "\u672A\u5206\u7EC4",
  // 会话书签（独立子模块，bookmarkEnabled 默认关）：
  "syncTab.label": "\u8BB0\u5FC6\u540C\u6B65",
  "syncTab.loading": "\u52A0\u8F7D\u4E2D\u2026",
  "syncTab.loadFailed": "\u72B6\u6001\u52A0\u8F7D\u5931\u8D25\uFF1A{message}",
  "syncTab.tab.project": "\u672C\u9879\u76EE",
  "syncTab.tab.global": "\u5168\u5C40\u8BB0\u5FC6",
  "syncTab.tab.remote": "\u5171\u4EAB\u8BB0\u5FC6\u5E93",
  "syncTab.section.project": "\u672C\u9879\u76EE\u8BB0\u5FC6\uFF08KEY + \u9879\u76EE\u65E5\u5FD7 + \u5F52\u6863 + \u9879\u76EE\u5F85\u529E\uFF09",
  "syncTab.section.global": "\u5168\u5C40\u8BB0\u5FC6\uFF08\u8BBE\u5907\u7EA7\uFF0C\u4E0E\u9879\u76EE\u65E0\u5173\uFF09",
  "syncTab.section.remote": "\u5171\u4EAB\u8BB0\u5FC6\u5E93\uFF08\u8BBE\u5907\u7EA7\u914D\u7F6E\uFF09",
  "syncTab.project.mode.off": "\u4E0D\u542F\u7528\uFF08\u7EAF\u672C\u5730\uFF09",
  "syncTab.project.mode.off.desc": "\u9879\u76EE\u8BB0\u5FC6\u53EA\u7559\u5728\u672C\u673A\uFF0C\u4E0D\u5EFA\u4ED3\u5E93\u3001\u4E0D\u751F\u6210\u8EAB\u4EFD\u8BC1\uFF0C\u4E5F\u4E0D\u4E0E\u4EFB\u4F55\u8FDC\u7AEF\u5BF9\u8D26",
  "syncTab.project.mode.main": "A \u6A21\u5F0F\uFF1A\u4E3B\u4EE3\u7801\u4ED3\u5E93\uFF08\u96F6\u914D\u7F6E\uFF09",
  "syncTab.project.mode.main.desc": "\u9879\u76EE\u8BB0\u5FC6\u653E\u8FDB\u4EE3\u7801\u4ED3\u5E93\u7684\u4E13\u5C5E\u5206\u652F\uFF08\u4E0D\u6C61\u67D3\u4EE3\u7801\uFF09\u3002**\u4EE3\u7801\u4ED3\u5E93\u516C\u5F00 = \u8BB0\u5FC6\u4E5F\u516C\u5F00**",
  "syncTab.project.mode.shared": "B \u6A21\u5F0F\uFF1A\u5171\u4EAB\u8BB0\u5FC6\u4ED3\u5E93",
  "syncTab.project.mode.shared.desc": "\u9879\u76EE\u8BB0\u5FC6\u653E\u8FDB\u5171\u4EAB\u8BB0\u5FC6\u4ED3\u5E93\u7684\u4E13\u5C5E\u5206\u652F\uFF0C\u8BB0\u5FC6\u4E0E\u4EE3\u7801\u5F7B\u5E95\u9694\u79BB",
  "syncTab.project.mode.shared.needRemote": "\u5171\u4EAB\u8BB0\u5FC6\u5E93\u672A\u542F\u7528\u2014\u2014\u5DF2\u5207\u6362\u5230\u300C\u5171\u4EAB\u8BB0\u5FC6\u5E93\u300D\uFF0C\u8BF7\u5148\u542F\u7528\u5E76\u4FDD\u5B58\u4ED3\u5E93\u5730\u5740",
  "syncTab.status.title": "\u5F53\u524D\u8BB0\u5FC6\u8FDC\u7AEF",
  "syncTab.status.disabled": "\u672A\u542F\u7528\u2014\u2014\u6253\u5F00\u4E0A\u65B9\u300C\u672C\u9879\u76EE\u540C\u6B65\u300D\u5F00\u5173\u5F00\u59CB",
  "syncTab.status.notInit": "\u5DF2\u542F\u7528\uFF0C\u4F46\u5F53\u524D\u9879\u76EE\u5C1A\u672A\u521D\u59CB\u5316\u2014\u2014\u70B9\u4E0A\u65B9 A/B \u6A21\u5F0F\u5B8C\u6210\u521D\u59CB\u5316",
  "syncTab.status.remoteKind": "\u8BB0\u5FC6\u8FDC\u7AEF\uFF1A{kind}",
  "syncTab.status.remoteKindMain": "\u4E3B\u4EE3\u7801\u4ED3\u5E93",
  "syncTab.status.remoteKindShared": "\u5171\u4EAB\u8BB0\u5FC6\u4ED3\u5E93",
  "syncTab.status.remoteKindNone": "\u672A\u6302\u8F7D",
  "syncTab.status.originUrl": "\u8FDC\u7AEF\u5730\u5740\uFF1A{url}",
  "syncTab.status.branch": "\u8FDC\u7AEF\u5206\u652F\uFF1A{branch}",
  "syncTab.status.counts": "\u672A\u63A8\u9001 {pending} \u6761 \xB7 \u843D\u540E\u8FDC\u7AEF {behind} \u4E2A\u63D0\u4EA4 \xB7 \u51B2\u7A81 {conflicts} \u6761",
  "syncTab.status.migrate": "\u53D1\u73B0\u65E7\u8BB0\u5FC6\u76EE\u5F55\uFF1A{dir}\u2014\u2014\u70B9\u300C\u5F00\u59CB\u540C\u6B65\u300D\u4F1A\u81EA\u52A8\u8FC1\u79FB",
  "syncTab.global.title": "\u5168\u5C40\u8BB0\u5FC6",
  "syncTab.global.uncommitted": "\u672A\u63A8\u9001 {n} \u4E2A\u8F68\uFF08\u5DE5\u4F5C\u6811\u53D8\u66F4 + \u5DF2\u63D0\u4EA4\u672A\u63A8\u9001\uFF09",
  "syncTab.global.trackMemory": "\u5168\u5C40\u8BB0\u5FC6\uFF08MEMORY.md\uFF09",
  "syncTab.global.trackUser": "\u7528\u6237\u6863\u6848\uFF08USER.md\uFF09",
  "syncTab.global.trackDaily": "\u6BCF\u65E5\u65E5\u5FD7\uFF08daily/*.md\uFF09",
  "syncTab.global.trackTodo": "\u5F85\u529E\uFF1A\u751F\u6D3B/\u5DE5\u4F5C/\u6BCF\u65E5\uFF08TODOS-*.md\uFF09",
  "syncTab.global.hint": "\u5168\u5C40\u8BB0\u5FC6\uFF08\u7528\u6237\u6863\u6848/\u6BCF\u65E5\u65E5\u5FD7/\u5F85\u529E\uFF09\u4E0D\u5C5E\u4E8E\u4EFB\u4F55\u9879\u76EE\uFF0C\u6240\u6709\u9879\u76EE\u5171\u7528\u8FD9\u4E00\u5957\u5F00\u5173\uFF1B\u63A8\u9001\u6C38\u8FDC\u9700\u4F60\u663E\u5F0F\u70B9\u51FB",
  "syncTab.global.sync": "\u62C9\u53D6\u5408\u5E76",
  "syncTab.global.push": "\u63A8\u9001",
  "syncTab.global.notInit": "\u5171\u4EAB\u8BB0\u5FC6\u5E93\u672A\u542F\u7528\u2014\u2014\u5168\u5C40\u8BB0\u5FC6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u5230\u300C\u5171\u4EAB\u8BB0\u5FC6\u5E93\u300D\u9875\u542F\u7528\u5E76\u4FDD\u5B58\u5730\u5740",
  "syncTab.remote.desc": "\u8FD9\u662F\u5168\u8BBE\u5907\u7684\u7EDF\u4E00\u8BB0\u5FC6\u5E93\uFF1A\u9879\u76EE B \u6A21\u5F0F\u4E0E\u5168\u5C40\u8BB0\u5FC6\uFF08\u7528\u6237\u6863\u6848/\u6BCF\u65E5\u65E5\u5FD7/\u5F85\u529E\uFF09\u90FD\u5F15\u7528\u5B83\uFF0C\u542F\u7528\u5E76\u4FDD\u5B58\u5730\u5740\u4E00\u6B21\u5373\u53EF\u3002",
  "syncTab.remote.mode.off": "\u4E0D\u542F\u7528",
  "syncTab.remote.mode.off.desc": "\u9879\u76EE B \u6A21\u5F0F\u4E0E\u5168\u5C40\u8BB0\u5FC6\u5747\u4E0D\u53EF\u7528\uFF1B\u5DF2\u540C\u6B65\u7684\u6570\u636E\u4E0E\u5730\u5740\u4FDD\u7559",
  "syncTab.remote.mode.on": "\u542F\u7528",
  "syncTab.remote.mode.on.desc": "\u9879\u76EE B \u6A21\u5F0F\u4E0E\u5168\u5C40\u8BB0\u5FC6\u53EF\u7528\uFF1B\u5148\u4FDD\u5B58\u4ED3\u5E93\u5730\u5740",
  "syncTab.remote.disable": "\u505C\u7528\u5171\u4EAB\u8BB0\u5FC6\u5E93",
  "syncTab.remote.current": "\u5F53\u524D\u5171\u4EAB\u8BB0\u5FC6\u5E93\uFF1A{url}",
  "syncTab.remote.placeholder": "\u7C98\u8D34\u5171\u4EAB\u8BB0\u5FC6\u4ED3\u5E93\u5730\u5740\uFF08\u5982 ssh://git@.../dsh-memories.git\uFF09",
  "syncTab.remote.save": "\u542F\u7528\u5E76\u4FDD\u5B58",
  "syncTab.remote.modify": "\u4FEE\u6539\u5E76\u4FDD\u5B58",
  "syncTab.remote.switchHint": "\u505C\u7528\u53EA\u5173\u6389\u5171\u4EAB\u8BB0\u5FC6\u5E93\uFF08\u9879\u76EE B \u4E0E\u5168\u5C40\u8BB0\u5FC6\u4E0D\u53EF\u7528\uFF09\uFF0C\u5DF2\u540C\u6B65\u6570\u636E\u4E0E\u5730\u5740\u4FDD\u7559\uFF0C\u53EF\u968F\u65F6\u91CD\u65B0\u542F\u7528\u3002",
  "syncTab.actions.sync": "\u62C9\u53D6\u5408\u5E76",
  "syncTab.actions.push": "\u63A8\u9001",
  "syncTab.actions.nothingToSync": "\u6CA1\u6709\u53EF\u540C\u6B65\u7684\u5185\u5BB9\u2014\u2014\u5148\u542F\u7528\u672C\u9879\u76EE\u6216\u5168\u5C40\u8F68",
  "syncTab.conflicts.title": "\u5F85\u5904\u7406\u51B2\u7A81\uFF08{count} \u6761\u2014\u2014\u4E24\u53F0\u8BBE\u5907\u6539\u4E86\u540C\u4E00\u6761\u8BB0\u5FC6\uFF09",
  "syncTab.conflicts.titleGlobal": "\u5168\u5C40{track}\uFF1A\u5F85\u5904\u7406\u51B2\u7A81\uFF08{count} \u6761\u2014\u2014\u4E24\u53F0\u8BBE\u5907\u6539\u4E86\u540C\u4E00\u6761\u8BB0\u5FC6\uFF09",
  "syncTab.conflicts.base": "\u5171\u540C\u7248\u672C",
  "syncTab.conflicts.ours": "\u672C\u673A\u7248\u672C",
  "syncTab.conflicts.theirs": "\u8FDC\u7AEF\u7248\u672C",
  "syncTab.conflicts.oursBtn": "\u91C7\u7528\u672C\u673A",
  "syncTab.conflicts.theirsBtn": "\u91C7\u7528\u8FDC\u7AEF",
  "syncTab.conflicts.bothBtn": "\u4E24\u8005\u90FD\u8981",
  "syncTab.footnote": "\u5199\u8BB0\u5FC6\u7167\u5E38\u5B9E\u65F6\u843D\u76D8\uFF08\u5B8C\u5168\u4E0D\u78B0 Git\uFF09\uFF1B\u540C\u6B65\u662F\u6512\u4E00\u6279\u5408\u4E00\u6B21\u3002\u51B2\u7A81\u6807\u8BB0\u6C38\u4E0D\u843D\u76D8\uFF0C\u89E3\u51B3\u540E\u81EA\u52A8\u63D0\u4EA4\u3002",
  "bookmarkTab.label": "\u4E66\u7B7E",
  "bookmark.tab.list": "\u5217\u8868",
  "bookmark.tab.guide": "\u6307\u5357",
  "bookmark.list.title": "\u672C\u4F1A\u8BDD\u4E66\u7B7E",
  "bookmark.list.help": "\u70B9\u51FB\u4E66\u7B7E\u8DF3\u8F6C\u5230\u5BF9\u5E94\u8F6E\u6B21\uFF1B\u8F6E\u5C3E \u2606 \u6253\u661F\u3001\u2605 \u5DF2\u6253\u661F\uFF08\u53EF\u6539\u540D/\u5220\u9664\uFF09\uFF1B\u5217\u8868\u53EF\u641C\u7D22\u3001\u53EF\u4ECE\u6B64\u8F6E\u521B\u5EFA\u5206\u652F\uFF08\u4E2D\u95F4\u8F6E\u7684\u5B98\u65B9\u5206\u652F\u6309\u94AE\u540C\u6837\u5DF2\u88AB Memory Evolve \u63A5\u7BA1\uFF09\u3002",
  "bookmark.refresh": "\u5237\u65B0",
  "bookmark.loading": "\u52A0\u8F7D\u4E2D\u2026",
  "bookmark.empty": "\uFF08\u6682\u65E0\u4E66\u7B7E\u2014\u2014\u5728\u5BF9\u8BDD\u8F6E\u5C3E\u70B9 \u2606 \u6253\u661F\uFF09",
  "bookmark.defaultLabel": "\u8F6E\u6B21 {n}",
  "bookmark.turn": "\u8F6E\u6B21 {n}",
  "bookmark.prompt.create": "\u4E66\u7B7E\u540D\u79F0\uFF08\u53EF\u6539\uFF09\uFF1A",
  "bookmark.prompt.rename": "\u65B0\u540D\u79F0\uFF1A",
  "bookmark.confirm.delete": "\u5220\u9664\u4E66\u7B7E\u300C{label}\u300D\uFF1F",
  "bookmark.noSession": "\u65E0\u6CD5\u786E\u5B9A\u5F53\u524D\u4F1A\u8BDD\uFF08\u8BF7\u5237\u65B0\u9875\u9762\u540E\u91CD\u8BD5\uFF09",
  "bookmark.search.placeholder": "\u641C\u7D22\u4E66\u7B7E\u2026",
  "bookmark.search.empty": "\uFF08\u6CA1\u6709\u5339\u914D\u7684\u4E66\u7B7E\uFF09",
  "bookmark.star.title.off": "\u2606 \u6253\u4E66\u7B7E\uFF08Memory Evolve \u4F1A\u8BDD\u4E66\u7B7E\uFF09",
  "bookmark.star.title.on": "\u2605 \u5DF2\u6253\u4E66\u7B7E\uFF1A{label}\uFF08Memory Evolve\uFF0C\u70B9\u51FB\u6539\u540D/\u5220\u9664\uFF09",
  "bookmark.menu.rename": "\u6539\u540D",
  "bookmark.menu.delete": "\u5220\u9664",
  "bookmark.action.jump": "\u8DF3\u8F6C",
  "bookmark.action.fork": "\u5206\u652F",
  "bookmark.action.rename": "\u6539\u540D",
  "bookmark.action.delete": "\u5220\u9664",
  "bookmark.fork.title": "\u7531\u6B64\u8F6E\u521B\u5EFA\u5206\u652F\uFF08Memory Evolve \u589E\u5F3A\uFF09",
  "bookmark.fork.confirm": "\u5B98\u65B9\u4EC5\u652F\u6301\u4ECE\u6700\u540E\u4E00\u6761\u6D88\u606F\u521B\u5EFA\u5206\u652F\u3002\u662F\u5426\u4ECD\u8981\u4ECE\u8FD9\u4E00\u8F6E\uFF08{n}\uFF09\u521B\u5EFA\u5206\u652F\uFF1F\uFF08Memory Evolve \u589E\u5F3A\uFF09",
  "bookmark.fork.working": "\u6B63\u5728\u521B\u5EFA\u5206\u652F\u4F1A\u8BDD\u2026",
  "bookmark.fork.ok": "\u5DF2\u521B\u5EFA\u65B0\u4F1A\u8BDD {id}\uFF08\u53EF\u5728\u5DE6\u4FA7\u4F1A\u8BDD\u5217\u8868\u67E5\u770B\uFF09",
  "bookmark.jump.hint": "\u70B9\u51FB\u8DF3\u8F6C\u5230\u8BE5\u8F6E",
  "bookmark.jumping": "\u6B63\u5728\u5B9A\u4F4D\u2026",
  "bookmark.jump.ok": "\u5DF2\u5B9A\u4F4D\u5230\u300C{label}\u300D",
  "bookmark.jump.notFound": "\u672A\u627E\u5230\u300C{label}\u300D\u5BF9\u5E94\u6D88\u606F\uFF08\u53EF\u80FD\u5DF2\u88AB\u538B\u7F29/\u4E0D\u5728\u5F53\u524D\u5386\u53F2\u7A97\u53E3\uFF09",
  "bookmark.jump.noChat": "\u627E\u4E0D\u5230\u300C\u5BF9\u8BDD\u300DTab\uFF0C\u65E0\u6CD5\u8DF3\u8F6C",
  "bookmark.renamed": "\u5DF2\u6539\u540D",
  "bookmark.deleted": "\u5DF2\u5220\u9664",
  "bookmark.error": "\u5931\u8D25\uFF1A{message}",
  "bookmark.guide.what.title": "\u4F1A\u8BDD\u4E66\u7B7E\u662F\u4EC0\u4E48",
  "bookmark.guide.what.body": "\u7ED9\u5BF9\u8BDD\u7684\u6BCF\u4E00\u8F6E\u6253\u4E0A\u661F\u6807\uFF0C\u4E4B\u540E\u4ECE\u5217\u8868\u4E00\u952E\u8DF3\u56DE\u90A3\u4E00\u8F6E\uFF1B\u4E5F\u80FD\u4ECE\u4EFB\u610F\u4E00\u8F6E\u76F4\u63A5\u521B\u5EFA\u5B98\u65B9\u5206\u652F\u4F1A\u8BDD\u2014\u2014\u4ECE\u4E2D\u95F4\u67D0\u4E2A\u51B3\u7B56\u70B9\u300C\u53E6\u8D77\u4E00\u6761\u7EBF\u300D\u3002\u6570\u636E\u5B58\u5728\u63D2\u4EF6\u4FA7\u8FB9\u6587\u4EF6\uFF08\u4E0D\u78B0\u5B98\u65B9\u4F1A\u8BDD\u65E5\u5FD7\uFF09\uFF1B\u4E2D\u95F4\u8F6E\u7684\u5B98\u65B9\u5206\u652F\u6309\u94AE\u5DF2\u88AB\u672C\u63D2\u4EF6\u63A5\u7BA1\uFF08\u70B9\u51FB\u5F39\u786E\u8BA4\u540E\u8D70\u5B98\u65B9 fork \u901A\u9053\uFF09\u3002",
  "bookmark.guide.star.title": "\u600E\u4E48\u6253\u661F",
  "bookmark.guide.star.body": "\u6BCF\u4E2A\u5DF2\u5B8C\u6210\u8F6E\u5C3E\u6709 \u2606 \u6309\u94AE\uFF1A\u70B9\u4E00\u4E0B\u53D6\u540D\uFF08\u9ED8\u8BA4\u300C\u8F6E\u6B21 N\u300D\uFF09\u5373\u6253\u661F\uFF1B\u2605 \u8868\u793A\u5DF2\u6253\u661F\uFF0C\u518D\u70B9\u53EF\u6539\u540D\u6216\u5220\u9664\u3002\u5C0F\u56FE\u6807\u4E0D\u5E72\u6270 Copy / Branch\u3002",
  "bookmark.guide.list.title": "\u5217\u8868\u4E0E\u8DF3\u8F6C",
  "bookmark.guide.list.body": "\u672C Tab \u5217\u51FA\u5F53\u524D\u4F1A\u8BDD\u5168\u90E8\u4E66\u7B7E\uFF08\u6807\u7B7E\u3001\u8F6E\u6B21\u3001\u65F6\u95F4\u3001\u6458\u8981\uFF09\u3002\u70B9\u51FB\u8DF3\u8F6C\uFF1A\u81EA\u52A8\u5207\u56DE\u300C\u5BF9\u8BDD\u300DTab \u5B9A\u4F4D\u5230\u90A3\u4E00\u8F6E\uFF1B\u82E5\u76EE\u6807\u5728\u672A\u52A0\u8F7D\u7684\u5386\u53F2\u7A97\u53E3\uFF0C\u4F1A\u5148\u62C9\u66F4\u65E9\u6D88\u606F\u518D\u5B9A\u4F4D\u3002",
  "bookmark.guide.switch.title": "\u5F00\u5173",
  "bookmark.guide.switch.body": "\u9ED8\u8BA4\u5173\u95ED\uFF1B\u5728\u300CMemory Evolve \u8BBE\u7F6E\u300D\u2192\u300C\u914D\u7F6E\u300D\u6253\u5F00\u300C\u4F1A\u8BDD\u4E66\u7B7E\u300D\u3002\u5173\u95ED\u540E\u661F\u6807\u4E0E\u672C Tab \u9690\u85CF\uFF0C\u5DF2\u5B58\u4E66\u7B7E\u6587\u4EF6\u4FDD\u7559\u3002",
  "panel.guide.bookmark.title": "\u4F1A\u8BDD\u4E66\u7B7E",
  "panel.guide.bookmark.desc": "\u7ED9\u6BCF\u8F6E\u6253\u661F\u6807\u8BB0\uFF0C\u5217\u8868\u4E00\u952E\u8DF3\u56DE\uFF0C\u5E76\u652F\u6301\u4ECE\u4EFB\u610F\u8F6E\u521B\u5EFA\u5B98\u65B9\u5206\u652F\uFF08\u542B\u63A5\u7BA1\u5B98\u65B9\u4E2D\u95F4\u8F6E\u5206\u652F\u6309\u94AE\uFF09\u3002\u72EC\u7ACB\u5F00\u5173\uFF0C\u9ED8\u8BA4\u5173\u3002",
  "panel.config.bookmarkEnabled": "\u4F1A\u8BDD\u4E66\u7B7E",
  "panel.config.bookmarkEnabled.hint": "\u542F\u7528\u4F1A\u8BDD\u4E66\u7B7E\uFF1A\u6BCF\u4E2A\u5DF2\u5B8C\u6210\u8F6E\u5C3E\u51FA\u73B0 \u2606 \u661F\u6807\u6309\u94AE + \u300C\u4E66\u7B7E\u300DTab \u5217\u8868\u4E0E\u8DF3\u8F6C\uFF1B\u652F\u6301\u4ECE\u4EFB\u610F\u8F6E\u521B\u5EFA\u5B98\u65B9\u5206\u652F\uFF08\u5217\u8868\u300C\u5206\u652F\u300D\u6309\u94AE\uFF0C\u6216\u76F4\u63A5\u70B9\u5B98\u65B9\u5206\u652F\u6309\u94AE\u2014\u2014\u4E2D\u95F4\u8F6E\u4F1A\u88AB\u63A5\u7BA1\u5E76\u5F39\u786E\u8BA4\uFF09\u3002\u6570\u636E\u5B58\u5728 <memoryDir>/session-bookmarks.json\uFF08\u6309\u4F1A\u8BDD\u9694\u79BB\uFF0C\u6309\u8F6E seq \u5B9A\u4F4D\uFF09\u3002**\u72EC\u7ACB\u5B50\u6A21\u5757**\uFF08\u9ED8\u8BA4\u5173\u95ED\uFF0C\u7EAF UI + \u5BBF\u4E3B API\uFF0C\u4E0D\u6CE8\u518C AI \u5DE5\u5177\uFF09\uFF1B\u5173\u95ED\u65F6\u661F\u6807\u4E0E Tab \u9690\u85CF\uFF0C\u6570\u636E\u6587\u4EF6\u4FDD\u7559\u3002",
  "panel.config.todoEnabled": "\u5F85\u529E\u529F\u80FD",
  "panel.config.todoEnabled.hint": "\u542F\u7528 dtodo \u5DE5\u5177\u3001\u5F85\u529E Tab \u548C\u5230\u671F\u63D0\u9192\u3002\u5173\u95ED\u540E\u7ACB\u5373\u9690\u85CF Tab\u3001\u505C\u6B62\u5F85\u529E\u5199\u5165\uFF1B\u73B0\u6709\u5F85\u529E\u6570\u636E\u548C\u540C\u6B65\u8F68\u4FDD\u6301\u4E0D\u53D8\u3002",
  // 以下键保留兼容（旧 memory tab 合并布局的遗留，新 UI 不再引用）：
  "memoryTab.feature.config": "\u914D\u7F6E",
  "memoryTab.feature.todoSuggestions": "\u5F85\u786E\u8BA4\u5F85\u529E\u5EFA\u8BAE",
  "memoryTab.feature.skills": "\u5F85\u786E\u8BA4\u6280\u80FD\u5EFA\u8BAE",
  "memoryTab.feature.skillBrowser": "\u6280\u80FD\u7BA1\u7406",
  "memoryTab.feature.todo": "\u5F85\u529E",
  // 记忆 Tab 专属指南（「指南」子 Tab，详细介绍记忆功能本身）：
  "memoryTab.guide.tracks.title": "\u4E94\u8F68\u8BB0\u5FC6\uFF1AAI \u7684\u957F\u671F\u5DE5\u4F5C\u8BB0\u5FC6",
  "memoryTab.guide.tracks.body": "\u8BB0\u5FC6\u6309\u300C\u8BE5\u7ED9\u8C01\u770B\u300D\u5206\u6210\u4E94\u5C42\uFF0C\u6CE8\u5165\u8303\u56F4\u968F\u5C42\u7EA7\u6536\u7A84\u3001\u4E92\u4E0D\u6C61\u67D3\u2014\u2014\u8BE5\u6CE8\u5165\u7684\u81EA\u52A8\u6CE8\u5165\uFF0C\u4E0D\u8BE5\u5360\u4E0A\u4E0B\u6587\u7684\u6309\u9700\u8BFB\u53D6\uFF1A",
  "memoryTab.guide.tracks.item1": "\u7528\u6237\u6863\u6848\uFF08user\uFF09\uFF1A\u4F60\u662F\u8C01\u2014\u2014\u504F\u597D\u3001\u4E60\u60EF\u3001\u6C9F\u901A\u65B9\u5F0F\u3002\u6BCF\u4E2A\u4F1A\u8BDD\u90FD\u6CE8\u5165\uFF0C\u4E0D\u7528\u91CD\u590D\u4ECB\u7ECD\uFF1B",
  "memoryTab.guide.tracks.item2": "\u957F\u671F\u8BB0\u5FC6\uFF08memory\uFF09\uFF1A\u5168\u5C40\u4E8B\u5B9E\u2014\u2014\u73AF\u5883\u3001\u5DE5\u5177\u3001\u901A\u7528\u60EF\u4F8B\u3002\u6BCF\u4E2A\u4F1A\u8BDD\u90FD\u6CE8\u5165\uFF1B",
  "memoryTab.guide.tracks.item3": "\u9879\u76EE\u5173\u952E\u8BB0\u5FC6\uFF08key\uFF09\uFF1A\u5F53\u524D\u9879\u76EE\u7684\u7EA6\u5B9A\u3001\u51B3\u7B56\u3001\u67B6\u6784\u3001\u8E29\u5751\u3002\u53EA\u6CE8\u5165\u5F53\u524D\u9879\u76EE\u4F1A\u8BDD\uFF0C\u5E76\u6309 git \u5206\u652F\u8FC7\u6EE4\u2014\u2014\u4E0D\u540C\u5206\u652F\u5404\u7528\u5404\u7684\u7EA6\u5B9A\uFF1B",
  "memoryTab.guide.tracks.item4": "\u9879\u76EE\u65E5\u5FD7\uFF08project\uFF09\uFF1A\u5F53\u524D\u9879\u76EE\u7684\u8FDB\u5C55\u6D41\u6C34\u3002\u4E0D\u6CE8\u5165\uFF0CAI \u9700\u8981\u65F6\u6309\u9700\u8BFB\u53D6\uFF0C\u5386\u53F2\u53EF\u8FFD\u6EAF\uFF1B",
  "memoryTab.guide.tracks.item5": "\u4ECA\u65E5\u65E5\u5FD7\uFF08daily\uFF09\uFF1A\u6309\u5929\u8BB0\u5F55\u7684\u5F53\u5929\u8FDB\u5C55\u3002\u4E0D\u6CE8\u5165\uFF0CAI \u9700\u8981\u65F6\u8BFB\u53D6\u2014\u2014\u76F8\u5F53\u4E8E\u6BCF\u5929\u7684\u300C\u5DE5\u4F5C\u65E5\u62A5\u300D\u3002",
  "memoryTab.guide.files.title": "\u6587\u4EF6\u9875\u7B7E\uFF1A\u76F4\u63A5\u770B\u8BB0\u5FC6\u539F\u6587",
  "memoryTab.guide.files.body": "\u672C Tab \u76F4\u63A5\u9884\u89C8 AGENTS.md\uFF08\u5168\u5C40\u89C4\u5219\uFF09\u4E0E\u5168\u90E8\u8BB0\u5FC6\u6587\u4EF6\u3002\u6587\u4EF6\u9875\u7B7E\u662F\u53EA\u8BFB\u7684\u2014\u2014\u4FEE\u6539\u8BF7\u8BA9 AI \u7528 memory \u5DE5\u5177\u3001\u6216\u5728\u672C\u9875\u64CD\u4F5C\uFF0C\u907F\u514D\u624B\u52A8\u7834\u574F \xA7 \u5206\u9694\u683C\u5F0F\u5BFC\u81F4\u8BB0\u5FC6\u89E3\u6790\u9519\u4E71\uFF1A",
  "memoryTab.guide.files.item1": "\u7F8E\u89C2\u89C6\u56FE\uFF1A\u6BCF\u6761\u8BB0\u5FC6\u4EE5\u5361\u7247\u5C55\u793A\uFF08\u65F6\u95F4 / \u5206\u652F / \u6807\u7B7E\u5FBD\u6807 + \u6B63\u6587\uFF09\uFF0C\u53EF\u641C\u7D22\u8FC7\u6EE4\uFF0C\u4E5F\u53EF\u5207\u6362\u7EAF\u6587\u672C\u89C6\u56FE\u770B\u539F\u6587\uFF1B",
  "memoryTab.guide.files.item2": "KEY \u9875\u7B7E\u53EF\u624B\u52A8\u6DFB\u52A0\u957F\u671F\u9879\u76EE\u4E8B\u5B9E\uFF08\u53EF\u540C\u65F6\u6307\u5B9A\u5BF9\u54EA\u4E9B git \u5206\u652F\u751F\u6548\uFF09\uFF0C\u4FDD\u5B58\u540E\u4E0B\u4E00\u8F6E\u81EA\u52A8\u6CE8\u5165\uFF1B",
  "memoryTab.guide.files.item3": "\u6BCF\u6761\u8BB0\u5FC6\u53EF\u7F16\u8F91\uFF08\u5199\u5165\u9700\u786E\u8BA4\uFF09\u3001\u5220\u9664\uFF08\u6309\u5B8C\u6574\u6761\u76EE\u7CBE\u786E\u5339\u914D\uFF0C\u675C\u7EDD\u8BEF\u5220\uFF09\u3001\u5F52\u6863 / \u79FB\u56DE\u4E3B\u8BB0\u5FC6\u3002",
  "memoryTab.guide.branch.title": "git \u5206\u652F\u611F\u77E5\uFF1A\u4E0D\u540C\u5206\u652F\uFF0C\u4E0D\u540C\u7EA6\u5B9A",
  "memoryTab.guide.branch.body": "\u540C\u4E00\u9879\u76EE\u4E0D\u540C\u5206\u652F\u7684\u7EA6\u5B9A\u53EF\u80FD\u5B8C\u5168\u4E0D\u540C\uFF08\u5982 main \u7528\u4E00\u5957\u89C4\u8303\u3001dev \u7528\u53E6\u4E00\u5957\uFF09\uFF0C\u9879\u76EE\u7EA7\u8BB0\u5FC6\u5168\u7A0B\u611F\u77E5\u5F53\u524D\u5206\u652F\uFF1A",
  "memoryTab.guide.branch.item1": "key \u6761\u76EE\u53EF\u5E26\u5206\u652F\u8303\u56F4\u6807\u8BB0\uFF08\u65E0\u6807\u8BB0 = \u5168\u90E8\u5206\u652F\u53EF\u89C1\uFF09\uFF1B\u6CE8\u5165\u65F6\u53EA\u6CE8\u5165\u300C\u65E0\u6807\u8BB0\u300D+\u300C\u8986\u76D6\u5F53\u524D\u5206\u652F\u300D\u7684\u6761\u76EE\uFF1B",
  "memoryTab.guide.branch.item2": "\u65E5\u5FD7\u6761\u76EE\u81EA\u52A8\u5E26\u6765\u6E90\u5206\u652F\u6807\u8BB0\uFF08[git \u5206\u652F\u540D]\uFF09\uFF0C\u8DE8\u5206\u652F\u56DE\u987E\u4E0D\u4F1A\u5F20\u51A0\u674E\u6234\u3002",
  "memoryTab.guide.maintain.title": "\u7F16\u8F91\u4E0E\u7EF4\u62A4\uFF1A\u8BB0\u5FC6\u7684\u65E5\u5E38\u6253\u7406",
  "memoryTab.guide.maintain.body": "\u8BB0\u5FC6\u7684\u7EF4\u62A4\u64CD\u4F5C\u90FD\u5728\u672C Tab \u5B8C\u6210\uFF1A",
  "memoryTab.guide.maintain.item1": "\u7F16\u8F91\u6B63\u6587\uFF1A\u53EA\u6539\u5185\u5BB9\uFF0C\u65F6\u95F4\u6233 / \u5206\u652F / \u6807\u7B7E\u7531\u7A0B\u5E8F\u7EF4\u62A4\uFF1B",
  "memoryTab.guide.maintain.item2": "\u5220\u9664\uFF1A\u6309\u5B8C\u6574\u6761\u76EE\u7CBE\u786E\u5339\u914D\uFF08\u4E0D\u4F1A\u8BEF\u5220\u5305\u542B\u5173\u7CFB\u7684\u957F\u6761\u76EE\uFF09\uFF0C\u5220\u9664\u4E0D\u53EF\u6062\u590D\uFF1B",
  "memoryTab.guide.maintain.item3": "\u5F52\u6863 / \u79FB\u56DE\uFF1A\u4F4E\u9891\u8BB0\u5FC6\u79FB\u51FA\u4E3B\u8F68\u4E0D\u518D\u6CE8\u5165\u3001\u4FDD\u7559\u5907\u67E5\uFF0C\u9700\u8981\u65F6\u53EF\u968F\u65F6\u79FB\u56DE\u3002",
  "memoryTab.guide.suggestions.title": "\u5F85\u786E\u8BA4\u8BB0\u5FC6\u5EFA\u8BAE\uFF1AAI \u53EA\u63D0\u8BAE\uFF0C\u4F60\u62CD\u677F",
  "memoryTab.guide.suggestions.body": "\u540E\u53F0\u5BA1\u67E5\u81EA\u52A8\u63D0\u70BC\u300C\u503C\u5F97\u8BB0\u4F4F\u7684\u4FE1\u606F\u300D\uFF0C\u5148\u8FDB\u5F85\u786E\u8BA4\u961F\u5217\u2014\u2014AI \u4E0D\u4F1A\u64C5\u81EA\u5F80\u8BB0\u5FC6\u91CC\u5199\u4E1C\u897F\uFF1A",
  "memoryTab.guide.suggestions.item1": "\u91C7\u7EB3\uFF1A\u53EF\u5148\u4FEE\u6539\u6587\u672C\u3001\u53EF\u9009\u76EE\u6807\u8F68\uFF08\u957F\u671F\u8BB0\u5FC6 / \u7528\u6237\u6863\u6848 / \u9879\u76EE\u5173\u952E\u8BB0\u5FC6\uFF09\uFF0C\u5199\u5165\u540E\u968F\u5FEB\u7167\u6CE8\u5165\uFF1B",
  "memoryTab.guide.suggestions.item2": "\u5F52\u6863\uFF1A\u4E0D\u6CE8\u5165\u3001\u4EC5\u4FDD\u7559\u5907\u67E5\uFF0C\u9700\u8981\u65F6\u53EF\u79FB\u56DE\u4E3B\u8BB0\u5FC6\uFF1B\u62D2\u7EDD\uFF1A\u76F4\u63A5\u4E22\u5F03\u3002",
  "memoryTab.guide.confirm.title": "\u786E\u8BA4\u5236\uFF1A\u4E3A\u4EC0\u4E48\u5FC5\u987B\u4F60\u70B9\u5934",
  "memoryTab.guide.confirm.body": "\u8BB0\u5FC6\u5199\u5165\u4F1A\u771F\u5B9E\u6539\u53D8 AI \u7684\u884C\u4E3A\u2014\u2014\u5199\u8FDB\u53BB\u5C31\u8FDB\u5165\u4E0A\u4E0B\u6587\u3001\u5F71\u54CD\u540E\u7EED\u6240\u6709\u56DE\u590D\u3002\u6240\u4EE5\u4E00\u5F8B\u5148\u7ECF\u4F60\u786E\u8BA4\uFF0C\u8FD9\u662F\u8BB0\u5FC6\u8FDB\u5316\u7684\u628A\u5173\u73AF\u8282\uFF1A\u4F60\u8BF4\u4E86\u7B97\u3002",
  // 技能 Tab 专属指南（「指南」子 Tab，详细介绍技能功能本身）：
  "skillsTab.guide.what.title": "\u6280\u80FD\u662F\u4EC0\u4E48\uFF1A\u7ED9 AI \u7684\u65B9\u6CD5\u8BBA\u624B\u518C",
  "skillsTab.guide.what.body": "\u6280\u80FD = \u4E00\u4EFD\u7ED9 AI \u770B\u7684\u65B9\u6CD5\u8BBA\u6587\u6863\uFF08SKILL.md\uFF1Aname + description + \u64CD\u4F5C\u6B65\u9AA4\uFF09\u3002\u5B83\u4F1A\u6CE8\u5165\u6BCF\u4E2A\u4F1A\u8BDD\u7684\u7CFB\u7EDF\u63D0\u793A\u8BCD\u2014\u2014AI \u9047\u5230\u540C\u7C7B\u4EFB\u52A1\uFF0C\u76F4\u63A5\u6309\u4F60\u7684\u6D41\u7A0B\u6267\u884C\uFF0C\u4E0D\u7528\u91CD\u65B0\u6478\u7D22\uFF1A",
  "skillsTab.guide.what.item1": "\u6280\u80FD\u5E93\u9ED8\u8BA4\u5728 ~/.agents/skills\uFF08\u6BCF\u4E2A\u6280\u80FD\u4E00\u4E2A\u76EE\u5F55\uFF09\uFF1B",
  "skillsTab.guide.what.item2": "DSH \u8FD8\u4F1A\u626B\u63CF\u9879\u76EE\u6280\u80FD\u3001\u5185\u7F6E\u6280\u80FD\u4E0E\u81EA\u5B9A\u4E49\u76EE\u5F55\u2014\u2014\u5168\u90E8\u5728\u672C Tab \u53EF\u89C1\u3001\u53EF\u7BA1\u7406\u3002",
  "skillsTab.guide.how.title": "\u6280\u80FD\u600E\u4E48\u6C89\u6DC0",
  "skillsTab.guide.how.body": "\u628A\u300C\u8E29\u8FC7\u7684\u5751\u3001\u597D\u7528\u7684\u6D41\u7A0B\u300D\u56FA\u5316\u6210\u6280\u80FD\uFF0C\u4E3B\u8981\u6709\u4E24\u6761\u8DEF\uFF1A",
  "skillsTab.guide.how.item1": "\u540E\u53F0\u5BA1\u67E5\u81EA\u52A8\u521B\u5EFA\uFF1AAI \u53D1\u73B0\u53CD\u590D\u51FA\u73B0\u7684\u7ECF\u9A8C\u4F1A\u521B\u5EFA\u65B0\u6280\u80FD\uFF0C\u5148\u8FDB\u300C\u5F85\u786E\u8BA4\u6280\u80FD\u5EFA\u8BAE\u300D\uFF0C\u4F60\u91C7\u7EB3\u540E\u79FB\u5165\u6280\u80FD\u5E93\uFF1B",
  "skillsTab.guide.how.item2": "skill_manage \u5DE5\u5177\uFF1A\u76F4\u63A5\u5BF9 AI \u8BF4\u300C\u628A\u8FD9\u4E2A\u6D41\u7A0B\u5B58\u6210\u6280\u80FD\u300D\uFF0C\u5B83\u521B\u5EFA / \u66F4\u65B0\u6280\u80FD\uFF1B",
  "skillsTab.guide.how.item3": "\u521B\u5EFA\u4FDD\u6301\u514B\u5236\uFF1A\u53EA\u5EFA\u300C\u591A\u6B21\u8E29\u5751\u3001\u96BE\u5EA6\u5927\u3001\u540E\u7EED\u590D\u7528\u300D\u7684\u6280\u80FD\u2014\u2014\u6280\u80FD\u4F1A\u6CE8\u5165\u6BCF\u4E2A\u4F1A\u8BDD\uFF0C\u5F71\u54CD\u4E0A\u4E0B\u6587\u3002",
  "skillsTab.guide.pending.title": "\u5F85\u786E\u8BA4\u6280\u80FD\u5EFA\u8BAE",
  "skillsTab.guide.pending.body": "\u5BA1\u67E5\u81EA\u52A8\u521B\u5EFA\u7684\u65B0\u6280\u80FD\u5728\u8FD9\u91CC\u7B49\u4F60\u786E\u8BA4\uFF1A",
  "skillsTab.guide.pending.item1": "\u91C7\u7EB3\uFF1A\u79FB\u5165\u6280\u80FD\u5E93\uFF08~/.agents/skills\uFF09\uFF0C\u968F\u7CFB\u7EDF\u63D0\u793A\u8BCD\u6CE8\u5165\uFF0C\u6240\u6709\u4F1A\u8BDD\u7ACB\u5373\u53EF\u7528\uFF1B",
  "skillsTab.guide.pending.item2": "\u62D2\u7EDD\uFF1A\u4E22\u5F03\u8BE5\u6280\u80FD\u3002",
  "skillsTab.guide.manager.title": "\u6280\u80FD\u7BA1\u7406\uFF1A\u6D4F\u89C8\u3001\u7F16\u8F91\u3001\u81EA\u5B9A\u4E49\u76EE\u5F55",
  "skillsTab.guide.manager.body": "\u5B8C\u6574\u6280\u80FD\u7BA1\u7406\u5668\uFF08\u4E09\u680F\uFF1A\u6280\u80FD\u5217\u8868 / \u76EE\u5F55\u6811 / \u6587\u4EF6\u67E5\u770B\u7F16\u8F91\uFF09\uFF1A",
  "skillsTab.guide.manager.item1": "\u5168\u90E8\u6280\u80FD\u6309\u6765\u6E90\u5206\u5C42\u5C55\u793A\uFF08\u7528\u6237 user-* / \u81EA\u5B9A\u4E49 custom / \u5185\u7F6E bundled / \u9879\u76EE project-*\uFF09\uFF0C\u53EF\u641C\u7D22\u4E0E\u7B5B\u9009\uFF1B",
  "skillsTab.guide.manager.item2": "\u81EA\u5B9A\u4E49\u6280\u80FD\u76EE\u5F55\uFF1A\u6DFB\u52A0 / \u79FB\u9664\u4EFB\u610F\u6280\u80FD\u76EE\u5F55\uFF08<\u76EE\u5F55>/<\u6280\u80FD>/SKILL.md \u6216 <\u76EE\u5F55>/<\u6280\u80FD>.md \u5E03\u5C40\uFF09\uFF1B",
  "skillsTab.guide.manager.item3": "\u6587\u4EF6\u6D4F\u89C8\u4E0E\u7F16\u8F91\uFF1A\u76EE\u5F55\u6811 + \u6587\u672C\u67E5\u770B / \u7F16\u8F91\uFF08\u9650\u6280\u80FD\u76EE\u5F55\u8303\u56F4\u5185\uFF0C\u8D8A\u754C / \u4E8C\u8FDB\u5236 / \u8D85\u5927\u6587\u4EF6\u4F1A\u88AB\u62D2\u7EDD\uFF09\uFF1B",
  "skillsTab.guide.manager.item4": "\u7981\u7528\u5217\u8868\u4E0E\u81EA\u5B9A\u4E49\u76EE\u5F55\u6301\u4E45\u4FDD\u5B58\uFF0C\u91CD\u542F\u540E\u81EA\u52A8\u6062\u590D\u3002",
  "skillsTab.guide.disable.title": "\u7981\u7528 / \u542F\u7528\uFF1A\u628A\u4E0D\u60F3\u8981\u7684\u6280\u80FD\u85CF\u8D77\u6765",
  "skillsTab.guide.disable.body": "\u4E00\u952E\u7981\u7528\u53EF\u4EE5\u628A\u6280\u80FD\u4ECE\u6A21\u578B\u7684\u6280\u80FD\u76EE\u5F55\u4E2D\u79FB\u9664\uFF08\u6A21\u578B\u4E0D\u518D\u770B\u5230\u3001skill \u5DE5\u5177\u62D2\u7EDD\u52A0\u8F7D\uFF09\uFF1A",
  "skillsTab.guide.disable.item1": "\u53EF\u968F\u65F6\u91CD\u65B0\u542F\u7528\uFF0C\u9009\u62E9\u6301\u4E45\u4FDD\u5B58\uFF1B",
  "skillsTab.guide.disable.item2": "\u7CFB\u7EDF\u6280\u80FD\uFF08project \u6765\u6E90\uFF09\u7ED3\u6784\u6027\u4E0D\u53EF\u7981\u7528\u3002",
  "skillsTab.guide.dirs.title": "\u81EA\u5B9A\u4E49\u6280\u80FD\u76EE\u5F55",
  "skillsTab.guide.dirs.body": "\u5728\u300C\u6280\u80FD\u7BA1\u7406\u300D\u91CC\u76F4\u63A5\u6DFB\u52A0 / \u79FB\u9664\u4F60\u81EA\u5DF1\u7684\u6280\u80FD\u76EE\u5F55\uFF08\u5982 ~/.hermes/skills\uFF09\uFF0C\u4E0E\u5DF2\u6709\u6280\u80FD\u6839\u91CD\u53E0\u7684\u8DEF\u5F84\u4F1A\u88AB\u62D2\u7EDD\uFF1B\u6C38\u4E45\u4FDD\u5B58\u3001\u91CD\u542F\u540E\u81EA\u52A8\u52A0\u8F7D\u3002",
  "skillsTab.guide.restraint.title": "\u521B\u5EFA\u7EAA\u5F8B\uFF1A\u514B\u5236\u624D\u6709\u6548",
  "skillsTab.guide.restraint.body": "\u6280\u80FD\u4F1A\u6CE8\u5165\u6BCF\u4E2A\u4F1A\u8BDD\u7684\u7CFB\u7EDF\u63D0\u793A\u8BCD\u3001\u5F71\u54CD\u4E0A\u4E0B\u6587\u4E0E\u7F13\u5B58\u2014\u2014\u521B\u5EFA\u5FC5\u987B\u514B\u5236\uFF1A",
  "skillsTab.guide.restraint.item1": "\u53EA\u521B\u5EFA\u300C\u591A\u6B21\u5C1D\u8BD5\u4ECD\u96BE\u89E3\u51B3\u3001\u96BE\u5EA6\u5927\u3001\u540E\u7EED\u53EF\u80FD\u591A\u6B21\u590D\u7528\u300D\u7684\u6280\u80FD\uFF1B",
  "skillsTab.guide.restraint.item2": "\u4E00\u6B21\u6027\u3001\u7B80\u5355\u4EFB\u52A1\u4E0D\u521B\u5EFA\u6280\u80FD\u3002",
  // 待办 Tab 专属指南（「指南」子 Tab，详细介绍待办功能本身）：
  "todosTab.guide.tracks.title": "\u56DB\u8F68\u5F85\u529E\uFF1A\u4E8B\u60C5\u5404\u5F52\u5176\u4F4D",
  "todosTab.guide.tracks.body": "\u5F85\u529E\u6309\u76EE\u6807\u5206\u56DB\u8F68\uFF0C\u4E0E\u8BB0\u5FC6\u7CFB\u7EDF\u540C\u6784\uFF1A",
  "todosTab.guide.tracks.item1": "\u751F\u6D3B\uFF08life\uFF09\uFF1A\u4E2A\u4EBA\u7410\u4E8B\uFF1B",
  "todosTab.guide.tracks.item2": "\u5DE5\u4F5C\uFF08work\uFF09\uFF1A\u8DE8\u9879\u76EE\u7684\u6B63\u4E8B\uFF1B",
  "todosTab.guide.tracks.item3": "\u672C\u9879\u76EE\uFF08project\uFF09\uFF1A\u5F53\u524D\u5DE5\u4F5C\u76EE\u5F55\u7684\u5F85\u529E\u2014\u2014\u6362\u4E2A\u76EE\u5F55\u5C31\u770B\u4E0D\u5230\uFF0C\u6309 cwd \u9694\u79BB\uFF1B",
  "todosTab.guide.tracks.item4": "\u4ECA\u65E5\uFF08daily\uFF09\uFF1A\u6309\u5929\u5206\u6587\u4EF6\u7684\u6BCF\u65E5\u5F85\u529E\uFF0C\u53EF\u56DE\u770B\u8FC7\u5F80\uFF08\u6309\u65E5\u671F\u5206\u7EC4\uFF09\u3002",
  "todosTab.guide.add.title": "\u600E\u4E48\u6DFB\u52A0\u5F85\u529E",
  "todosTab.guide.add.body": "\u4E24\u79CD\u65B9\u5F0F\uFF0C\u4EFB\u9009\u5176\u4E00\uFF1A",
  "todosTab.guide.add.item1": "\u76F4\u63A5\u5BF9 AI \u8BF4\u300C\u8BB0\u4F4F / \u6211\u8981\u505A X\u300D\uFF08\u53EF\u6307\u660E \u5DE5\u4F5C / \u751F\u6D3B / \u8FD9\u4E2A\u9879\u76EE / \u4ECA\u5929\uFF09\uFF0CAI \u81EA\u52A8\u5F52\u5165\u5BF9\u5E94\u8F68\uFF1B",
  "todosTab.guide.add.item2": "\u5728\u672C Tab \u8F93\u5165\u6846\u624B\u52A8\u6DFB\u52A0\uFF08\u53EF\u9009\u56DB\u8C61\u9650\u4E0E\u622A\u6B62\u65E5\u671F\uFF09\u3002",
  "todosTab.guide.pending.title": "\u5F85\u786E\u8BA4\u5F85\u529E\uFF1AAI \u4E0D\u80FD\u64C5\u81EA\u7ED9\u4F60\u6D3E\u6D3B",
  "todosTab.guide.pending.body": "AI \u81EA\u5EFA\u7684\u5F85\u529E\u5148\u8FDB\u5F85\u786E\u8BA4\u961F\u5217\uFF0C\u4F60\u786E\u8BA4\u540E\u624D\u751F\u6548\uFF1A",
  "todosTab.guide.pending.item1": "\u91C7\u7EB3\uFF1A\u5199\u5165\u5BF9\u5E94\u5F85\u529E\u8F68\uFF08\u5F85\u529E\u6C38\u8FDC\u662F\u5F85\u529E\uFF0C\u4E0D\u4F1A\u53D8\u6210\u8BB0\u5FC6\uFF09\uFF1B",
  "todosTab.guide.pending.item2": "\u5F52\u6863\uFF1A\u4FDD\u7559\u5907\u67E5\uFF1B\u62D2\u7EDD\uFF1A\u4E22\u5F03\u3002",
  "todosTab.guide.attrs.title": "\u72B6\u6001\u4E0E\u5C5E\u6027",
  "todosTab.guide.attrs.body": "\u6BCF\u6761\u5F85\u529E\u5E26\u5B8C\u6574\u5143\u6570\u636E\uFF0C\u65B9\u4FBF\u8DDF\u8E2A\uFF1A",
  "todosTab.guide.attrs.item1": "\u56DB\u8C61\u9650\uFF08\u91CD\u8981 \xD7 \u7D27\u6025\uFF09\u3001\u622A\u6B62\u65E5\u671F\u3001\u53EF\u9009\u5206\u7C7B\uFF1B",
  "todosTab.guide.attrs.item2": "\u72B6\u6001\uFF1A\u5F85\u529E / \u8FDB\u884C\u4E2D / \u5DF2\u5B8C\u6210\uFF08\u81EA\u52A8\u76D6\u5B8C\u6210\u65F6\u95F4\uFF09/ \u53D7\u963B / \u5DF2\u53D6\u6D88\uFF1B",
  "todosTab.guide.attrs.item3": "\u5217\u8868 / \u770B\u677F\u4E24\u79CD\u89C6\u56FE\uFF1A\u5217\u8868\u6309\u8F68\u5206\u9875\u7B7E + \u72B6\u6001 / \u8C61\u9650\u7B5B\u9009\uFF1B\u770B\u677F\u6309\u56DB\u8C61\u9650\u56DB\u5BAB\u683C\u5C55\u793A\uFF1B\u6BCF\u6761\u53EF\u5B8C\u6210 / \u6062\u590D\u3001\u884C\u5185\u7F16\u8F91\u3001\u5220\u9664\uFF08\u786E\u8BA4\uFF09\u3002",
  "todosTab.guide.view.title": "\u667A\u80FD\u89C6\u56FE\uFF1A\u53EA\u770B\u9700\u8981\u5173\u6CE8\u7684",
  "todosTab.guide.view.body": "\u9ED8\u8BA4\u53EA\u663E\u793A\u9700\u8981\u5173\u6CE8\u7684\uFF08\u903E\u671F / \u4ECA\u65E5\u5230\u671F / \u5F53\u524D\u9879\u76EE / \u91CD\u8981\u7D27\u6025\uFF0C\u6700\u591A 8 \u6761\uFF09\uFF0C\u907F\u514D\u5237\u5C4F\uFF1A",
  "todosTab.guide.view.item1": "\u8FC7\u5F80\u6BCF\u65E5\u5F85\u529E\u6309\u9700\u8BFB\u53D6\u2014\u2014\u70B9\u300C\u8FC7\u5F80\u300D\u9875\u7B7E\u624D\u67E5\u8BE2\u5386\u53F2\uFF1B",
  "todosTab.guide.view.item2": "\u300C\u663E\u793A\u5DF2\u8FC7\u671F\u300D\u52FE\u9009\u540E\u624D\u5C55\u793A\u8FC7\u671F\u7684\u9057\u7559\uFF08\u9ED8\u8BA4\u9690\u85CF\uFF0C\u4E0D\u589E\u52A0\u8D1F\u62C5\uFF09\u3002",
  "todosTab.guide.remind.title": "\u5230\u671F\u63D0\u9192\uFF1AAI \u66FF\u4F60\u76EF\u7740",
  "todosTab.guide.remind.body": "AI \u6BCF\u8F6E\u6536\u5C3E\u81EA\u52A8\u68C0\u67E5\u5F85\u529E\u5230\u671F\u60C5\u51B5\uFF0C\u6709\u5230\u671F\u672A\u5B8C\u6210\u9879\u5C31\u5728\u56DE\u590D\u672B\u5C3E\u63D0\u9192\u4F60\u2014\u2014\u4E0D\u7528\u81EA\u5DF1\u8BB0\u7740\u76EF\u3002",
  "todo.track.life": "\u751F\u6D3B",
  "todo.track.all": "\u5168\u90E8",
  "todo.track": "\u5F85\u529E\u8F68",
  "todo.track.work": "\u5DE5\u4F5C",
  "todo.track.project": "\u672C\u9879\u76EE",
  "todo.track.daily": "\u4ECA\u65E5",
  "todo.track.past": "\u8FC7\u5F80",
  "todo.projectHint": "\u5F53\u524D\u4F1A\u8BDD\u65E0\u5DE5\u4F5C\u76EE\u5F55\uFF0C\u9879\u76EE\u5F85\u529E\u4E0D\u53EF\u7528\uFF08\u53EA\u6709 \u751F\u6D3B/\u5DE5\u4F5C/\u4ECA\u65E5\uFF09\u3002",
  "todo.help": "\u56DB\u8F68\u5F85\u529E\uFF1A\u751F\u6D3B=\u4E2A\u4EBA\u7410\u4E8B\uFF1B\u5DE5\u4F5C=\u8DE8\u9879\u76EE\u7684\u6B63\u4E8B\uFF1B\u672C\u9879\u76EE=\u5F53\u524D\u5DE5\u4F5C\u76EE\u5F55\u7684\u5F85\u529E\uFF08\u6362\u4E2A\u76EE\u5F55\u770B\u4E0D\u5230\uFF09\uFF1B\u4ECA\u65E5=\u4ECA\u5929\u8981\u505A\u7684\uFF08\u6309\u5929\u5206\u6587\u4EF6\uFF09\u3002\u6BCF\u65E5\u7684\u8FC7\u5F80\u5F85\u529E\uFF08\u4ECA\u5929\u4E4B\u524D\uFF09\u9ED8\u8BA4\u4E0D\u8BFB\u53D6\u2014\u2014\u70B9\u300C\u8FC7\u5F80\u300D\u9875\u7B7E\u6216\u52FE\u9009\u300C\u663E\u793A\u5DF2\u8FC7\u671F\u300D\u624D\u4F1A\u67E5\u8BE2\u5386\u53F2\uFF08\u5DF2\u8FC7\u671F\u7684\u9057\u7559\u9ED8\u8BA4\u9690\u85CF\uFF0C\u52FE\u9009\u540E\u5168\u90E8\u663E\u793A\uFF09\u3002\u6DFB\u52A0\uFF1A\u8F93\u5165\u5185\u5BB9\uFF0C\u53EF\u9009\u56DB\u8C61\u9650\uFF08\u91CD\u8981\xD7\u7D27\u6025\uFF09\u4E0E\u622A\u6B62\u65E5\u671F\uFF0C\u70B9\u300C\u6DFB\u52A0\u300D\uFF1B\u6216\u76F4\u63A5\u5BF9\u6211\u8BF4\u201C\u5E2E\u6211\u52A0\u4E2A\u5F85\u529E\uFF0C\u662F\u5DE5\u4F5C\u4E0A\u7684/\u751F\u6D3B\u4E2D\u7684/\u8FD9\u4E2A\u9879\u76EE\u7684/\u4ECA\u5929\u8981\u7684\u201D\u2014\u2014\u6211\u4F1A\u6309\u7C7B\u522B\u5199\u5165\u5BF9\u5E94\u8F68\u3002",
  "todo.showExpired": "\u663E\u793A\u5DF2\u8FC7\u671F",
  "todo.pastHint": "\u8FC7\u5F80\u5F85\u529E\u5927\u591A\u662F\u5DF2\u8FC7\u671F\u7684\u9057\u7559\uFF0C\u9ED8\u8BA4\u5DF2\u9690\u85CF\uFF1B\u52FE\u9009\u300C\u663E\u793A\u5DF2\u8FC7\u671F\u300D\u5373\u53EF\u67E5\u770B\u3002",
  "todo.addPlaceholder": "\u8F93\u5165\u5F85\u529E\u5185\u5BB9\uFF08\u53EF\u591A\u884C\uFF09\uFF0C\u9009\u62E9\u8C61\u9650/\u622A\u6B62\u540E\u6DFB\u52A0\u2026",
  "todo.add": "\u6DFB\u52A0",
  "todo.added": "\u5DF2\u6DFB\u52A0\u5F85\u529E",
  "todo.done": "\u5B8C\u6210",
  "todo.undone": "\u6062\u590D",
  "todo.edit": "\u7F16\u8F91",
  "todo.save": "\u4FDD\u5B58",
  "todo.cancel": "\u53D6\u6D88",
  "todo.updated": "\u5DF2\u66F4\u65B0",
  "todo.deleted": "\u5DF2\u5220\u9664",
  "todo.deleteConfirm": "\u786E\u5B9A\u5220\u9664\u8FD9\u6761\u5F85\u529E\uFF1F\u5220\u9664\u540E\u4E0D\u53EF\u6062\u590D\u3002\n\n{snippet}",
  "todo.due": "\u622A\u6B62",
  "todo.overdue": "\u903E\u671F",
  "todo.all": "\u5168\u90E8",
  "todo.filterStatus": "\u72B6\u6001",
  "todo.filterQuadrant": "\u8C61\u9650",
  "todo.status.active": "\u672A\u5B8C\u6210",
  "todo.status.pending": "\u5F85\u529E",
  "todo.status.doing": "\u8FDB\u884C\u4E2D",
  "todo.status.done": "\u5DF2\u5B8C\u6210",
  "todo.status.blocked": "\u53D7\u963B",
  "todo.status.cancelled": "\u5DF2\u53D6\u6D88",
  "todo.quadrant": "\u56DB\u8C61\u9650",
  "todo.quadrant.none": "\u672A\u5206\u7C7B",
  "todo.quadrant.q1": "\u91CD\u8981\u7D27\u6025",
  "todo.quadrant.q2": "\u91CD\u8981\u4E0D\u7D27\u6025",
  "todo.quadrant.q3": "\u7D27\u6025\u4E0D\u91CD\u8981",
  "todo.quadrant.q4": "\u4E0D\u91CD\u8981\u4E0D\u7D27\u6025",
  "todo.empty": "\uFF08\u6682\u65E0\u5F85\u529E\uFF0C\u6DFB\u52A0\u4E00\u6761\u5427\uFF09",
  // 列表 / 四象限看板视图切换
  "todo.view.mode": "\u89C6\u56FE",
  "todo.view.list": "\u5217\u8868",
  "todo.view.board": "\u770B\u677F",
  "todo.board.empty": "\u6B64\u8C61\u9650\u6682\u65E0\u5F85\u529E",
  "todo.board.cycleStatus": "\u70B9\u51FB\u5207\u6362\u72B6\u6001",
  "memoryTab.cwd": "\u5F53\u524D\u4F1A\u8BDD\u5DE5\u4F5C\u76EE\u5F55",
  "memoryTab.loading": "\u52A0\u8F7D\u4E2D\u2026",
  "memoryTab.warning": "\u4EE5\u4E0B\u6587\u4EF6\u4E3A \xA7 \u5206\u9694\u7684\u7ED3\u6784\u5316\u8BB0\u5FC6\uFF0C\u7528\u7CFB\u7EDF\u5DE5\u5177\u6253\u5F00\u540E\u8BF7\u8C28\u614E\u7F16\u8F91\uFF0C\u968F\u610F\u4FEE\u6539\u53EF\u80FD\u7834\u574F\u683C\u5F0F\u3001\u5BFC\u81F4\u8BB0\u5FC6\u8BFB\u53D6\u9519\u4E71\u3002",
  "memoryTab.readonly": "\u53EA\u8BFB",
  "memoryTab.open": "\u6253\u5F00\u6587\u4EF6",
  "memoryTab.opened": "\u5DF2\u7528\u7CFB\u7EDF\u5DE5\u5177\u6253\u5F00",
  "memoryTab.empty": "\uFF08\u6587\u4EF6\u4E0D\u5B58\u5728\u6216\u4E3A\u7A7A\uFF09",
  "memoryTab.noCwd": "\uFF08\u5F53\u524D\u4F1A\u8BDD\u65E0\u5DE5\u4F5C\u76EE\u5F55\uFF0C\u65E0\u6CD5\u5B9A\u4F4D\u9879\u76EE\u8BB0\u5FC6\uFF09",
  "memoryTab.truncated": "\uFF08\u5185\u5BB9\u8FC7\u957F\uFF0C\u5DF2\u622A\u65AD\u663E\u793A\uFF09",
  "memoryTab.pagePrev": "\u4E0A\u4E00\u9875",
  "memoryTab.pageNext": "\u4E0B\u4E00\u9875",
  "memoryTab.pageInfo": "\u7B2C {page}/{total} \u9875 \xB7 \u5171 {count} \u6761",
  "memoryTab.viewPretty": "\u7F8E\u89C2\u89C6\u56FE",
  "memoryTab.viewRaw": "\u7EAF\u6587\u672C\u89C6\u56FE",
  "memoryTab.searchPlaceholder": "\u641C\u7D22\u5185\u5BB9\u3001\u65F6\u95F4\u6216\u6807\u7B7E\u2026",
  "memoryTab.noResults": "\u6CA1\u6709\u5339\u914D\u7684\u6761\u76EE\uFF0C\u6362\u4E2A\u5173\u952E\u8BCD\u8BD5\u8BD5\u3002",
  "memoryTab.projectTag": "\u9879\u76EE\u6807\u7B7E",
  "memoryTab.entryCount": "{count} \u6761",
  "memoryTab.keyAddHelp": "\u624B\u52A8\u6DFB\u52A0\u4E00\u6761\u957F\u671F\u6709\u6548\u7684\u9879\u76EE\u4E8B\u5B9E\uFF08\u7EA6\u5B9A/\u51B3\u7B56/\u67B6\u6784/\u8E29\u5751\uFF09\uFF0C\u4FDD\u5B58\u540E\u5199\u5165 KEY.md\uFF0C\u4E0B\u4E00\u8F6E\u81EA\u52A8\u6CE8\u5165\u4E0A\u4E0B\u6587\u3002",
  "memoryTab.keyAddPlaceholder": "\u8F93\u5165\u4E00\u6761\u9879\u76EE\u91CD\u8981\u8BB0\u5FC6\uFF0C\u4F8B\u5982\uFF1A\u672C\u9879\u76EE\u7EA6\u5B9A\u4F7F\u7528 pnpm workspaces\u2026",
  "memoryTab.keyAdd": "\u4FDD\u5B58",
  "memoryTab.keyAdded": "\u5DF2\u5199\u5165\u9879\u76EE\u5173\u952E\u8BB0\u5FC6\uFF0C\u4E0B\u4E00\u8F6E\u5C06\u6CE8\u5165\u4E0A\u4E0B\u6587",
  "memoryTab.memoryAddPlaceholder": "\u8F93\u5165\u4E00\u6761\u60F3\u957F\u671F\u8BB0\u4F4F\u7684\u5168\u5C40\u4E8B\u5B9E/\u60EF\u4F8B/\u73AF\u5883\uFF0C\u4F8B\u5982\uFF1A\u516C\u53F8\u5185\u90E8 Nexus \u4ED3\u5E93\u5730\u5740\u2026",
  "memoryTab.userAddPlaceholder": "\u8F93\u5165\u4E00\u6761\u7528\u6237\u504F\u597D/\u4E60\u60EF/\u6C9F\u901A\u65B9\u5F0F\uFF0C\u4F8B\u5982\uFF1A\u56DE\u590D\u9ED8\u8BA4\u7528\u4E2D\u6587\u2026",
  "memoryTab.memoryUserAddHelp": "\u624B\u52A8\u5199\u5165\u975E\u9879\u76EE\u7EA7\u957F\u671F\u8BB0\u5FC6\uFF08\u5168\u5C40\u4E8B\u5B9E / \u7528\u6237\u6863\u6848\uFF09\uFF0C\u65E5\u671F\u81EA\u52A8\u76D6\u6233\uFF0C\u4E0B\u4E00\u8F6E\u5168\u5C40\u6CE8\u5165\u751F\u6548\u3002",
  "memoryTab.memoryAdd": "\u4FDD\u5B58",
  "memoryTab.memoryUserAdded": "\u5DF2\u5199\u5165\uFF0C\u4E0B\u4E00\u8F6E\u8D77\u5168\u5C40\u6CE8\u5165\u751F\u6548",
  "memoryTab.delete": "\u5220\u9664",
  "memoryTab.deleteConfirm": "\u786E\u5B9A\u5220\u9664\u8FD9\u6761\u8BB0\u5FC6\uFF1F\u5220\u9664\u540E\u4E0D\u53EF\u6062\u590D\u3002\n\n{snippet}",
  "memoryTab.deleted": "\u5DF2\u5220\u9664\u8BE5\u6761\u76EE",
  "memoryTab.edit": "\u7F16\u8F91",
  "memoryTab.save": "\u4FDD\u5B58",
  "memoryTab.cancel": "\u53D6\u6D88",
  "memoryTab.updated": "\u5DF2\u66F4\u65B0\u8BE5\u6761\u76EE",
  "memoryTab.editHint": "\u53EA\u80FD\u4FEE\u6539\u5185\u5BB9\uFF1A\u65F6\u95F4\u6233\u4E0E\u5206\u652F\u7B49\u6807\u8BB0\u7531\u7A0B\u5E8F\u7EF4\u62A4\uFF0C\u4E0D\u80FD\u6539\u52A8\uFF1B\u5206\u9694\u7B26 \xA7 \u4E0D\u53EF\u8F93\u5165\u3002",
  "memoryTab.editConfirm": "\u8FD9\u6761\u8BB0\u5FC6\u4FDD\u5B58\u540E\u4F1A\u7ACB\u5373\u6CE8\u5165\u4F1A\u8BDD\u4E0A\u4E0B\u6587\uFF08\u8FDB\u5165\u540E\u7EED\u6A21\u578B\u7684\u63D0\u793A\u8BCD\uFF09\uFF0C\u786E\u5B9A\u4FDD\u5B58\uFF1F\n\n{snippet}",
  "memoryTab.archive": "\u5F52\u6863",
  "memoryTab.archiveConfirm": "\u5F52\u6863\u8FD9\u6761\u8BB0\u5FC6\uFF1F\u5C06\u4ECE\u4E3B\u8BB0\u5FC6\u79FB\u5165\u5F52\u6863\u6587\u4EF6\uFF0C\u4E0D\u518D\u6CE8\u5165\u4F1A\u8BDD\uFF1B\u9700\u8981\u65F6\u53EF\u968F\u65F6\u79FB\u56DE\u3002\n\n{snippet}",
  "memoryTab.archived": "\u5DF2\u5F52\u6863\uFF08\u4E0D\u518D\u6CE8\u5165\uFF0C\u53EF\u968F\u65F6\u79FB\u56DE\uFF09",
  "memoryTab.promote": "\u79FB\u56DE\u4E3B\u8BB0\u5FC6",
  "memoryTab.promoted": "\u5DF2\u79FB\u56DE\u4E3B\u8BB0\u5FC6\uFF08\u91CD\u65B0\u6CE8\u5165\u4F1A\u8BDD\uFF09",
  "memoryTab.keyScope": "\u5206\u652F\u8303\u56F4",
  "memoryTab.keyScopeLabel": "\u5206\u652F",
  "memoryTab.keyScopeAll": "\u5168\u90E8",
  "memoryTab.keyScopeAllHint": "\u5168\u90E8 = \u6240\u6709\u5206\u652F\u53EF\u89C1",
  "memoryTab.keyScopeAllWeight": "\uFF08\u52FE\u9009\u540E\u6E05\u7A7A\u5206\u652F\u9009\u62E9\uFF09",
  "memoryTab.keyScopeHint": "\u70B9\u51FB\u4FEE\u6539\u5206\u652F\u8303\u56F4",
  "memoryTab.keyScopeSaved": "\u5206\u652F\u8303\u56F4\u5DF2\u66F4\u65B0",
  "memoryTab.keyScopeSave": "\u4FDD\u5B58",
  "memoryTab.keyScopeCancel": "\u53D6\u6D88",
  "memoryTab.keyBranchInfo": "\u5F53\u524D\u5206\u652F\uFF1A{branch}\uFF0C\u4EC5\u6CE8\u5165\u65E0\u6807\u8BB0\u6216\u542B\u8BE5\u5206\u652F\u7684\u6761\u76EE",
  "memoryTab.gitBranch": "\u8BE5\u6761\u8BB0\u5F55\u6240\u5C5E\u7684 git \u5206\u652F",
  "memoryTab.dshOnly": "\u4EC5DSH",
  "memoryTab.dshOnlyHint": "\u8BE5\u6761\u76EE\u53EA\u6CE8\u5165 DSH \u81EA\u8EAB\u4F1A\u8BDD\uFF1B\u6CE8\u5165\u5916\u90E8\u6267\u884C\u5668\uFF08COI \u4EFB\u52A1\uFF09\u65F6\u81EA\u52A8\u8DF3\u8FC7\u2014\u2014\u7528\u4E8E\u5B58\u653E\u53EA\u5BF9 DSH \u6709\u610F\u4E49\u7684\u7EAA\u5F8B/\u89C4\u5219/\u67B6\u6784\u7C7B\u4E8B\u5B9E",
  "memoryTab.dshOnlyOn": "\u4EC5DSH",
  "memoryTab.dshOnlyOff": "\u53D6\u6D88\u4EC5DSH",
  "memoryTab.dshOnlySet": "\u5DF2\u6807\u8BB0\u4E3A\u4EC5 DSH \u9002\u7528\uFF08\u5916\u90E8\u6267\u884C\u5668\u6CE8\u5165\u65F6\u8DF3\u8FC7\uFF09",
  "memoryTab.dshOnlyRemoved": "\u5DF2\u53D6\u6D88\u4EC5 DSH \u6807\u8BB0\uFF08\u5916\u90E8\u6267\u884C\u5668\u53EF\u89C1\uFF09",
  "memoryTab.dshOnlyToggleHint": "\u5207\u6362\u300C\u4EC5 DSH\u300D\u6807\u8BB0\uFF1A\u8BE5\u6761\u76EE\u53EA\u6CE8\u5165 DSH \u81EA\u8EAB\uFF0C\u4E0D\u6CE8\u5165\u5916\u90E8\u6267\u884C\u5668\uFF08COI\uFF09",
  "memoryTab.dshOnlyAdd": "\u4EC5 DSH \u9002\u7528\uFF08\u4E0D\u6CE8\u5165\u5916\u90E8\u6267\u884C\u5668\uFF09",
  "memoryTab.desc.project": "\u9879\u76EE\u65E5\u5FD7\uFF1A\u6BCF\u56DE\u5408\u6536\u5C3E\u81EA\u52A8\u8BB0\u5F55\u672C\u56DE\u5408\u8FDB\u5C55\uFF1B\u4E0D\u6CE8\u5165\u4E0A\u4E0B\u6587\uFF0C\u6A21\u578B\u6309\u9700\u8BFB\u53D6\u3002",
  "memoryTab.desc.key": "\u9879\u76EE\u5173\u952E\u8BB0\u5FC6\uFF1A\u957F\u671F\u7EA6\u5B9A/\u51B3\u7B56/\u8E29\u5751\uFF0C\u81EA\u52A8\u6CE8\u5165\u5F53\u524D\u9879\u76EE\u4F1A\u8BDD\uFF1B\u6309\u91CD\u8981\u6027\u5199\u5165\uFF0C\u53EF\u624B\u52A8\u6DFB\u52A0\u6216\u5220\u9664\u3002",
  "memoryTab.desc.daily": "\u4ECA\u65E5\u65E5\u5FD7\uFF1A\u6309\u5929\u5206\u6587\u4EF6\u7684\u6D41\u6C34\u8BB0\u5F55\uFF0C\u7A0B\u5E8F\u81EA\u52A8\u6807\u6CE8\u9879\u76EE\u6807\u7B7E\uFF1B\u4E0D\u6CE8\u5165\u4E0A\u4E0B\u6587\uFF0C\u6A21\u578B\u6309\u9700\u8BFB\u53D6\u3002",
  "memoryTab.desc.user": "\u7528\u6237\u6863\u6848\uFF1A\u7528\u6237\u504F\u597D\u4E0E\u4E60\u60EF\uFF0C\u6CE8\u5165\u6240\u6709\u4F1A\u8BDD\uFF1B\u5199\u5165\u9700\u5BA1\u67E5\u5EFA\u8BAE\u5E76\u7ECF\u786E\u8BA4\u3002",
  "memoryTab.desc.memory": "\u957F\u671F\u8BB0\u5FC6\uFF1A\u5168\u5C40\u73AF\u5883\u4E0E\u9879\u76EE\u4E8B\u5B9E\uFF0C\u6CE8\u5165\u6240\u6709\u4F1A\u8BDD\uFF1B\u5199\u5165\u9700\u5BA1\u67E5\u5EFA\u8BAE\u5E76\u7ECF\u786E\u8BA4\u3002",
  "memoryTab.desc.archive-user": "\u5F52\u6863\u7528\u6237\uFF1A\u4E0D\u591F\u683C\u8FDB\u4E3B\u8BB0\u5FC6\u7684\u7528\u6237\u4E8B\u5B9E\uFF0C\u4E0D\u6CE8\u5165\u4EFB\u4F55\u4F1A\u8BDD\uFF1B\u53EF\u79FB\u56DE\u4E3B\u8BB0\u5FC6\u6216\u5220\u9664\u3002",
  "memoryTab.desc.archive-memory": "\u5F52\u6863\u8BB0\u5FC6\uFF1A\u4E0D\u591F\u683C\u8FDB\u4E3B\u8BB0\u5FC6\u7684\u5168\u5C40\u4E8B\u5B9E\uFF0C\u4E0D\u6CE8\u5165\u4EFB\u4F55\u4F1A\u8BDD\uFF1B\u53EF\u79FB\u56DE\u4E3B\u8BB0\u5FC6\u6216\u5220\u9664\u3002",
  "memoryTab.desc.archive-key": "\u9879\u76EE\u5173\u952E\u8BB0\u5FC6\u5F52\u6863\uFF1A\u4E0D\u591F\u683C\u8FDB\u4E3B\u8BB0\u5FC6\uFF08\u6216\u9700\u6682\u505C\u6CE8\u5165\uFF09\u7684\u9879\u76EE\u4E8B\u5B9E\uFF0C\u4E0D\u6CE8\u5165\u4EFB\u4F55\u4F1A\u8BDD\uFF1B\u53EF\u79FB\u56DE\u4E3B\u8BB0\u5FC6\u6216\u5220\u9664\u3002",
  "memoryTab.desc.agents": "\u5168\u5C40\u89C4\u5219\uFF1A\u8DE8\u4F1A\u8BDD\u751F\u6548\u7684\u7528\u6237\u89C4\u5219\uFF08AGENTS.md\uFF09\uFF0C\u968F\u7CFB\u7EDF\u63D0\u793A\u8BCD\u6CE8\u5165\u3002",
  "panel.suggestions.title": "\u5F85\u786E\u8BA4\u8BB0\u5FC6\u5EFA\u8BAE",
  "panel.suggestions.empty": "\u6CA1\u6709\u5F85\u786E\u8BA4\u7684\u5EFA\u8BAE\u3002",
  "panel.suggestions.help": "\u540E\u53F0\u5BA1\u67E5\u4EA7\u51FA\u7684\u5168\u5C40\u8BB0\u5FC6\u5EFA\u8BAE\uFF1A\u91C7\u7EB3\u540E\u5199\u5165\u8BB0\u5FC6\u6587\u4EF6\u5E76\u968F\u5FEB\u7167\u6CE8\u5165\uFF1B\u5F52\u6863\u4FDD\u7559\u5907\u67E5\uFF08\u4E0D\u6CE8\u5165\uFF09\uFF1B\u62D2\u7EDD\u4E22\u5F03\u3002",
  "panel.todoSuggestions.title": "\u5F85\u786E\u8BA4\u5F85\u529E\u5EFA\u8BAE",
  "panel.todoSuggestions.empty": "\u6CA1\u6709\u5F85\u786E\u8BA4\u7684\u5F85\u529E\u5EFA\u8BAE\u3002",
  "panel.todoSuggestions.help": "\u540E\u53F0\u5BA1\u67E5\u4EA7\u51FA\u7684\u5F85\u529E\u5EFA\u8BAE\uFF1A\u91C7\u7EB3\u540E\u5199\u5165\u5BF9\u5E94\u5F85\u529E\u8F68\uFF08\u5F85\u529E\u4E0D\u80FD\u53D8\u6210\u8BB0\u5FC6\uFF09\uFF1B\u5F52\u6863\u4FDD\u7559\u5907\u67E5\uFF1B\u62D2\u7EDD\u4E22\u5F03\u3002",
  "panel.guide.title": "\u4F7F\u7528\u6307\u5357",
  "panel.guide.intro": "memory-evolve \u662F\u300C\u8BB0\u5FC6\u4E0E\u81EA\u6211\u8FDB\u5316\u300D\u80FD\u529B\u96C6\u5408\uFF1A\u8BA9 AI \u628A\u5BF9\u8BDD\u6C89\u6DC0\u4E3A\u957F\u671F\u8BB0\u5FC6\u3001\u5F85\u529E\u548C\u6280\u80FD\u2014\u2014\u8D8A\u7528\u8D8A\u61C2\u4F60\uFF0C\u8DE8\u4F1A\u8BDD\u4E0D\u4E22\u4E0A\u4E0B\u6587\u3002\u4E0B\u9762\u6309\u6A21\u5757\u4ECB\u7ECD\u80FD\u505A\u4EC0\u4E48\u3001\u600E\u4E48\u7528\u3002",
  "panel.guide.memory.title": "\u8BB0\u5FC6\u8BFB\u5199\uFF08memory \u5DE5\u5177\uFF09",
  "panel.guide.memory.desc": "\u4E94\u8F68\u8BB0\u5FC6\uFF1A\u957F\u671F\u8BB0\u5FC6\uFF08\u5168\u5C40\uFF09\u3001\u7528\u6237\u6863\u6848\u3001\u9879\u76EE\u5173\u952E\u8BB0\u5FC6\uFF08\u81EA\u52A8\u6CE8\u5165\uFF0C\u4E14\u6309 git \u5206\u652F\u8FC7\u6EE4\u2014\u2014\u53EA\u6709\u5F53\u524D\u5206\u652F\u76F8\u5173\u7684\u5173\u952E\u8BB0\u5FC6\u8FDB\u5165 AI \u4E0A\u4E0B\u6587\uFF09\u3001\u9879\u76EE\u65E5\u5FD7\u3001\u4ECA\u65E5\u65E5\u5FD7\u3002\u600E\u4E48\u7528\uFF1A\u6B63\u5E38\u5BF9\u8BDD\u5373\u53EF\u2014\u2014AI \u6BCF\u56DE\u5408\u81EA\u52A8\u628A\u8FDB\u5C55\u5199\u8FDB\u65E5\u5FD7\uFF1B\u53D1\u73B0\u91CD\u8981\u4E8B\u5B9E\u5C31\u8BF4\u300C\u8BB0\u4E00\u4E0B\uFF1A\u8FD9\u4E2A\u9879\u76EE\u7684\u90E8\u7F72\u7AEF\u53E3\u662F 8080\u300D\uFF1B\u6362\u9879\u76EE / \u9694\u5929\u7EE7\u7EED\u65F6\u76F4\u63A5\u95EE AI\u300C\u67E5\u4E00\u4E0B\u8BB0\u5FC6\u300D\uFF0C\u5B83\u65E0\u7F1D\u8854\u63A5\uFF0C\u4E0D\u7528\u4F60\u590D\u8FF0\u3002",
  "panel.guide.review.title": "\u8BB0\u5FC6\u5BA1\u67E5\uFF08\u81EA\u52A8\u8FDB\u5316\uFF09",
  "panel.guide.review.desc": "\u6BCF\u9694 N \u8F6E\uFF08\u9ED8\u8BA4 10 \u8F6E\uFF0C\u914D\u7F6E\u91CC\u53EF\u6539\uFF09AI \u81EA\u52A8\u56DE\u987E\u4F1A\u8BDD\u3001\u63D0\u70BC\u503C\u5F97\u8BB0\u4F4F\u7684\u4FE1\u606F\uFF0C\u63D0\u4EA4\u5230\u300C\u5F85\u786E\u8BA4\u8BB0\u5FC6\u5EFA\u8BAE\u300D\u7531\u4F60\u786E\u8BA4\u540E\u751F\u6548\u2014\u2014AI \u4E0D\u4F1A\u64C5\u81EA\u5F80\u8BB0\u5FC6\u91CC\u5199\u4E1C\u897F\u3002\u5076\u5C14\u53BB\u300C\u8BB0\u5FC6\u300DTab \u7684\u5F85\u786E\u8BA4\u961F\u5217\u91CC\u91C7\u7EB3\u6216\u62D2\u7EDD\u5373\u53EF\u3002",
  "panel.guide.todo.title": "\u5F85\u529E\u7BA1\u7406\uFF08dtodo\uFF09",
  "panel.guide.todo.desc": "\u5BF9 AI \u8BF4\u300C\u8BB0\u4F4F / \u6211\u8981\u505A X\u300D\u5373\u843D\u6210\u7ED3\u6784\u5316\u5F85\u529E\uFF08\u81EA\u52A8\u5206 \u751F\u6D3B / \u5DE5\u4F5C / \u9879\u76EE / \u6BCF\u65E5\uFF0C\u53EF\u8BBE\u91CD\u8981\u7D27\u6025\u4E0E\u622A\u6B62\u65E5\u671F\uFF09\uFF0C\u5230\u671F AI \u4F1A\u5728\u56DE\u590D\u672B\u5C3E\u63D0\u9192\u4F60\uFF1BAI \u81EA\u5EFA\u7684\u5F85\u529E\u5148\u8FDB\u300C\u5F85\u786E\u8BA4\u5F85\u529E\u5EFA\u8BAE\u300D\u7B49\u4F60\u786E\u8BA4\u3002\u7BA1\u7406\u754C\u9762\u5728\u300C\u5F85\u529E\u300DTab\u3002",
  "panel.guide.skill.title": "\u6280\u80FD\u6C89\u6DC0\uFF08skill_manage\uFF09",
  "panel.guide.skill.desc": "\u53CD\u590D\u8E29\u5751\u7684\u65B9\u6CD5\u8BBA\u53EF\u56FA\u5316\u4E3A\u6280\u80FD\uFF0C\u540C\u7C7B\u4EFB\u52A1\u4E0B\u6B21\u76F4\u63A5\u6309\u6D41\u7A0B\u6267\u884C\u3002\u5BF9 AI \u8BF4\u300C\u628A\u8FD9\u4E2A\u6D41\u7A0B\u5B58\u6210\u6280\u80FD\u300D\u5373\u53EF\uFF1B\u521B\u5EFA\u4FDD\u6301\u514B\u5236\uFF0C\u53EA\u5EFA\u9AD8\u590D\u7528\u4EF7\u503C\u7684\u3002\u6280\u80FD\u5E93\u53EF\u5728\u300C\u6280\u80FD\u300DTab \u91CC\u6D4F\u89C8\u3001\u641C\u7D22\u5E76\u4E00\u952E\u542F\u7528 / \u7981\u7528\u3002",
  "panel.guide.search.title": "\u672C\u5730\u641C\u7D22\uFF08memory_evolve_search_local_files\uFF09",
  "panel.guide.search.desc": "\u8BB0\u5FC6\u91CC\u6CA1\u6709\u3001\u8981\u627E\u672C\u5730\u8D44\u6599\u65F6\uFF0C\u5BF9 AI \u8BF4\u300C\u641C\u4E00\u4E0B\u672C\u673A\u6709\u6CA1\u6709 XX\u300D\u2014\u2014\u6309\u6587\u4EF6\u540D\u627E\uFF08\u9ED8\u8BA4\u53EA\u641C\u6587\u6863\u6269\u5C55\u540D\uFF0C\u53EF\u663E\u5F0F\u5168\u7C7B\u578B\uFF09\uFF1B\u300C\u54EA\u4E2A\u6587\u6863\u91CC\u63D0\u8FC7 XX\u300D\u5219\u662F\u6309\u5185\u5BB9\u641C\uFF0C\u76F4\u63A5\u8FD4\u56DE\u547D\u4E2D\u6587\u4EF6\u548C\u7247\u6BB5\u3002\u56DB\u6863\u6A21\u5F0F\u5728\u300C\u914D\u7F6E\u300D\u91CC\u9009\uFF1A\u6587\u4EF6\u540D + \u5185\u5BB9 / \u4EC5\u6587\u4EF6\u540D / \u4EC5\u5185\u5BB9 / \u5173\u95ED\u3002\u9ED8\u8BA4\u5173\u95ED\uFF1A\u5DE5\u5177\u5BF9\u6A21\u578B\u5B8C\u5168\u4E0D\u53EF\u89C1\uFF0C\u6253\u5F00\u624D\u751F\u6548\u3002",
  "panel.guide.coi.title": "COI \u8C03\u5EA6\uFF08de_coi\uFF09",
  "panel.guide.coi.desc": "\u628A\u4EFB\u52A1\u6D3E\u7ED9\u5916\u90E8 CLI \u4EE3\u7406\uFF08kimi / codex / grok / hermes \u7B49\uFF09\uFF1A\u7EDF\u4E00\u8C03\u5EA6\u4E0D\u5361\u4E3B\u8FDB\u7A0B\u3001\u5B9E\u65F6\u770B\u8FDB\u5EA6\u3001\u4F1A\u8BDD\u81EA\u52A8\u5206\u5C42\u7BA1\u7406\u53EF\u4E00\u952E\u6062\u590D\u3001\u8DE8 COI \u63A5\u529B\u3001\u4EFB\u52A1\u7ED3\u679C\u7559\u6863\u5E76\u6C89\u6DC0\u5230\u8BB0\u5FC6\u3002\u8BF4\u300C\u6D3E\u7ED9 kimi / codex \u505A XX\u300D\u5373\u53EF\uFF0C\u6216\u6253\u5F00\u300CCOI \u8C03\u5EA6\u300DTab \u624B\u52A8\u53D1\u8D77\u3002\u9ED8\u8BA4\u7981\u7528\uFF1A\u5728\u300C\u914D\u7F6E\u300D\u91CC\u6253\u5F00\u300CCOI \u8C03\u5EA6\u300D\u5F00\u5173\uFF08\u5DE5\u5177\u5373\u65F6\u751F\u6548\uFF0CTab \u5237\u65B0\u540E\u51FA\u73B0\uFF09\u3002",
  "panel.guide.prompt.title": "\u63D0\u793A\u8BCD\u7BA1\u7406\u5668\uFF08Prompt Manager\uFF09",
  "panel.guide.prompt.desc": "\u628A\u5E38\u7528\u7684\u5DE5\u4F5C\u8303\u5F0F\u56FA\u5316\u6210\u63D0\u793A\u8BCD\u8D44\u4EA7\uFF1A\u9009\u4E2D\u4E00\u6761\u5373\u53EF\u6CE8\u5165\u2014\u2014\u5199\u5165\u540E\u6A21\u578B\u4E0B\u4E00\u8F6E\u81EA\u52A8\u770B\u5230\u3001\u4E0D\u6253\u65AD\u56DE\u590D\uFF1B\u652F\u6301\u4E00\u6B21\u6027\u3001\u6301\u7EED N \u8F6E\u3001\u6BCF M \u56DE\u5408\u63D0\u9192\u4E00\u6B21\uFF08\u6B21\u6570 / \u95F4\u9694\u53EF\u8F93\u5165\u4EFB\u610F\u6570\u5B57\uFF0C\u6309\u5BF9\u8BDD\u56DE\u5408\u8BA1\u6570\u81EA\u52A8\u8FC7\u671F\uFF09\uFF0C\u300C\u6CE8\u5165\u4E2D\u300D\u53EF\u968F\u65F6\u505C\u6B62\uFF1B\u4E5F\u652F\u6301\u4E34\u65F6\u6CE8\u5165\uFF1A\u4E0D\u5EFA\u63D0\u793A\u8BCD\u76F4\u63A5\u8F93\u5165\u5185\u5BB9\u6CE8\u5165\uFF0C\u81EA\u52A8\u5B58\u5165\u5E93\u4E2D\u3002\u9ED8\u8BA4\u7981\u7528\uFF1A\u5728\u300C\u914D\u7F6E\u300D\u91CC\u6253\u5F00\u300C\u63D0\u793A\u8BCD\u7BA1\u7406\u5668\u300D\u5F00\u5173\uFF0CTab \u5237\u65B0\u540E\u51FA\u73B0\u3002",
  "panel.guide.models.title": "\u6A21\u578B\u8BBE\u7F6E\uFF08de_models\uFF09",
  "panel.guide.models.desc": "\u300C\u6A21\u578B\u8BBE\u7F6E\u300DTab + de_models \u5DE5\u5177\uFF1A\u8868\u683C\u4E00\u89C8 DSH \u73B0\u6709\u4F9B\u5E94\u5546\u4E0E\u6A21\u578B\uFF0C\u7ED9\u6BCF\u4E2A\u6A21\u578B\u8BBE\u7F6E\u300C\u63D2\u4EF6\u4FA7\u300D\u7684\u542F\u7528\u72B6\u6001\u3001\u5907\u6CE8\u3001\u662F\u5426\u652F\u6301\u601D\u8003\u4E0E\u53EF\u7528 / \u63A8\u8350\u601D\u8003\u7B49\u7EA7\uFF08\u53EF\u52FE\u9009\u7B49\u7EA7\u767D\u540D\u5355\u3001\u6DFB\u52A0\u81EA\u5B9A\u4E49\u7B49\u7EA7\uFF09\u2014\u2014\u8FD9\u4E9B\u914D\u7F6E\u53EA\u5BF9\u672C\u63D2\u4EF6\u6709\u7528\uFF08\u51B3\u5B9A de_models \u67E5\u8BE2\u53E3\u5F84\u4E0E Tab \u5C55\u793A\uFF09\uFF0C\u4E0D\u4FEE\u6539\u3001\u4E5F\u4E0D\u5F71\u54CD DSH \u81EA\u8EAB\u7684\u6A21\u578B\u8BBE\u7F6E\uFF08DSH \u7684\u6A21\u578B\u914D\u7F6E\u4ECD\u4EE5\u5B98\u65B9\u300C\u8BBE\u7F6E \u2192 \u6A21\u578B\u300D\u4E3A\u51C6\uFF09\u3002\u9ED8\u8BA4\u7981\u7528\uFF1A\u5728\u300C\u914D\u7F6E\u300D\u91CC\u6253\u5F00\u300C\u6A21\u578B\u8BBE\u7F6E\u300D\u5F00\u5173\u540E\uFF0CTab \u5237\u65B0\u51FA\u73B0\u3001de_models \u5DE5\u5177\u751F\u6548\u3002",
  "panel.guide.advisor.title": "\u4F1A\u8BDD\u8BC4\u5BA1\uFF08Advisor\uFF09",
  "panel.guide.advisor.desc": "\u7ED9\u6BCF\u4E2A\u4F1A\u8BDD\u6302\u4E00\u4E2A\u72EC\u7ACB\u8BC4\u5BA1\u5458\u2014\u2014\u5B83\u53EA\u89C2\u5BDF\u4F60\u5728\u754C\u9762\u4E0A\u770B\u5230\u7684\u5BF9\u8BDD\uFF08\u4E0D\u542B\u601D\u8003 / \u5DE5\u5177\u8C03\u7528\uFF09\uFF0C\u6BCF\u8F6E\u5B9E\u65F6\u8BC4\u5BA1\uFF0C\u9700\u8981\u65F6\u4EE5\u300C\u7528\u6237\u6307\u4EE4\u300D\u7684\u5F62\u5F0F\u63D0\u9192\u4F60\uFF08info / nit / concern / blocker \u56DB\u7EA7\uFF1Binfo \u9ED8\u8BA4\u4EC5\u8BB0\u5F55\uFF1B\u5BF9\u8BDD\u6D41\u4E2D\u4EE5\u6298\u53E0\u884C [severity] \u663E\u793A\uFF0C\u65B9\u4FBF\u4F60\u8BA4\u51FA\u54EA\u4E9B\u8BDD\u662F\u8BC4\u5BA1\u5458\u8BF4\u7684\uFF09\u3002\u8BC4\u5BA1\u5458\u662F\u6301\u7EED\u4F1A\u8BDD\u2014\u2014\u8BB0\u4F4F\u5168\u90E8\u5386\u53F2\u3001\u6C38\u4E0D\u622A\u65AD\uFF1B\u9762\u677F\u91CC\u53EF\u65B0\u5EFA\u8BC4\u5BA1\u4F1A\u8BDD\uFF08\u91CD\u5934\u5F00\u59CB\uFF09\u3001\u76F4\u63A5\u63D0\u95EE\u3001\u8BBE\u7F6E\u56DB\u5C42\u7EA7\u7EA6\u675F\uFF08\u7CFB\u7EDF\u63D0\u793A\u8BCD / \u9879\u76EE\u7EA6\u675F / \u4F1A\u8BDD\u7EA6\u675F / \u672C\u6B21\u8BC4\u5BA1\u4F1A\u8BDD\u7EA6\u675F\uFF0C\u8D8A\u5C40\u90E8\u8D8A\u4F18\u5148\uFF09\u3002\u9ED8\u8BA4\u5173\u95ED\uFF1A\u5148\u5728\u300C\u914D\u7F6E\u300D\u6253\u5F00\u603B\u95F8\uFF0C\u518D\u5728\u4F1A\u8BDD\u9875\u60AC\u6D6E\u9762\u677F\u91CC\u4E3A\u672C\u4F1A\u8BDD\u624B\u52A8\u542F\u7528\uFF1B\u8BC4\u5BA1\u6A21\u578B\u7F3A\u7701\u7EE7\u627F\u5F53\u524D\u4F1A\u8BDD\u6A21\u578B\uFF0C\u53EF\u5355\u72EC\u914D\u7F6E\u3002",
  "panel.guide.broadcast.title": "\u4F1A\u8BDD\u5E7F\u64AD\uFF08de_broadcast\uFF09",
  "panel.guide.broadcast.desc": "DSH \u4F1A\u8BDD\u4E4B\u95F4\u4F20\u9012\u6D88\u606F\uFF1A\u590D\u5236\u672C\u4F1A\u8BDD ID\uFF08\u4F1A\u8BDD\u5934\u90E8\u300C\u29C9 \u590D\u5236\u4F1A\u8BDDID\u300D\u6309\u94AE\uFF09\u53D1\u7ED9\u53E6\u4E00\u4E2A\u4F1A\u8BDD\uFF0C\u8BA9\u5B83\u7684 AI \u7528 de_broadcast send \u628A\u5185\u5BB9\u53D1\u7ED9\u4F60\u2014\u2014\u63A5\u6536\u65B9\u5FEB\u7167\u5B9A\u70B9\u6CE8\u5165\u672A\u8BFB\u63D0\u793A\uFF08\u53EA\u6709\u63A5\u6536\u8005\u770B\u5F97\u5230\uFF0C\u5176\u4ED6\u4F1A\u8BDD\u65E0\u611F\u77E5\uFF09\uFF0CAI \u7528 list / read \u67E5\u770B\u5168\u6587\u5904\u7406\uFF08\u5168\u5458\u5DF2\u8BFB\u81EA\u52A8\u5220\u9664\uFF09\uFF1B\u8D85\u957F\u5185\u5BB9\u81EA\u52A8\u843D\u6587\u4EF6\u3002\u623F\u95F4\uFF08\u804A\u5929\u5BA4\uFF09\u652F\u6301\u591A\u4EBA\u534F\u4F5C\u3001\u53EF\u8DE8\u5DE5\u4F5C\u76EE\u5F55\uFF1B\u9879\u76EE\u7FA4\u53EF\u53D1\u7ED9\u6574\u4E2A\u76EE\u5F55\u3002\u9ED8\u8BA4\u5173\u95ED\uFF1A\u5728\u300C\u914D\u7F6E\u300D\u91CC\u6253\u5F00\u300C\u4F1A\u8BDD\u5E7F\u64AD\u300D\u5F00\u5173\u3002",
  "panel.guide.session.title": "\u4F1A\u8BDD\u641C\u7D22\uFF08de_session_search\uFF09",
  "panel.guide.session.desc": "\u8BA9 AI \u641C\u7D22\u300C\u5176\u4ED6 AI \u5DE5\u5177\u7684\u5386\u53F2\u4F1A\u8BDD\u300D\uFF08\u5F53\u524D\u652F\u6301 Codex\uFF09\u2014\u2014\u300C\u4E4B\u524D Codex \u91CC\u505A\u8FC7 XX\u300D\u76F4\u63A5\u95EE AI\uFF0C\u5B83\u6309\u5173\u952E\u8BCD\u641C\u51FA\u547D\u4E2D\u4F1A\u8BDD + \u6D88\u606F\u6458\u8981\uFF08snippet\uFF09+ \u4E0A\u4E0B\u6587\u7A97\u53E3\uFF1B\u53EF\u7528 cwd \u9650\u5B9A\u9879\u76EE\u3001sort / limit / window \u63A7\u5236\u7ED3\u679C\u89C4\u6A21\uFF1B\u96F6\u5E38\u9A7B\u72B6\u6001\u2014\u2014\u65E0\u7D22\u5F15\u3001\u65E0\u7F13\u5B58\uFF0C\u6BCF\u6B21\u8C03\u7528\u5B9E\u65F6\u53EA\u8BFB\u626B\u63CF\u3002\u9ED8\u8BA4\u5173\u95ED\uFF1A\u5728\u300C\u914D\u7F6E\u300D\u91CC\u6253\u5F00\u300C\u4F1A\u8BDD\u641C\u7D22\u300D\u5F00\u5173\u3002",
  "panel.guide.sessionOrch.title": "\u4F1A\u8BDD\u7F16\u6392\uFF08de_session\uFF09",
  "panel.guide.sessionOrch.desc": "\u8BA9 AI \u7A0B\u5E8F\u5316\u521B\u5EFA / \u5524\u9192 DSH \u4F1A\u8BDD\u2014\u2014spawn \u65B0\u5EFA\u6807\u51C6\u4F1A\u8BDD\uFF08\u4E0E\u624B\u52A8\u6253\u5F00\u5B8C\u5168\u540C\u6784\uFF1A\u7CFB\u7EDF\u63D0\u793A\u8BCD / \u5DE5\u5177 / \u8BB0\u5FC6\u5FEB\u7167 / \u6301\u4E45\u5316\uFF0C\u51FA\u73B0\u5728\u5DE6\u4FA7\u4F1A\u8BDD\u5217\u8868\u53EF\u63A5\u7BA1\uFF09\uFF0C\u521B\u5EFA\u540E\u7ACB\u5373\u81EA\u52A8\u5F00\u8DD1\uFF1Bwake \u5524\u9192\u5DF2\u6709\u4F1A\u8BDD\u6D3E\u6D3B\uFF08\u5FD9\u5219\u6392\u961F\uFF09\uFF1Bstatus / list \u67E5\u72B6\u6001\u3002\u534F\u4F5C\u7EAA\u5F8B\uFF1AAI \u4E0D\u4F1A\u81EA\u52A8\u5524\u9192\u4EFB\u4F55\u4F1A\u8BDD\u2014\u2014\u7531\u4F60\u6709\u610F\u8BC6\u5730\u6307\u6325\u3002\u9ED8\u8BA4\u5173\u95ED\uFF1A\u5728\u300C\u914D\u7F6E\u300D\u91CC\u6253\u5F00\u300C\u4F1A\u8BDD\u7F16\u6392\u300D\u5F00\u5173\uFF1B\u5EFA\u8BAE\u914D\u5408\u300C\u4F1A\u8BDD\u5E7F\u64AD\u300D\u623F\u95F4\u4F7F\u7528\u3002",
  "panel.guide.uiSettings.title": "Web UI \u8BBE\u7F6E",
  "panel.guide.uiSettings.desc": "\u7ED9 DSH web \u754C\u9762\u52A0\u6837\u5F0F\u7EA7\u5C0F\u529F\u80FD\uFF08\u7EAF\u5BA2\u6237\u7AEF\u6CE8\u5165\uFF0C\u4E0D\u6539\u6846\u67B6\uFF09\uFF1A\u5404\u529F\u80FD\u7684\u72EC\u7ACB\u5C0F\u5F00\u5173\u5728\u300CWeb UI \u8BBE\u7F6E\u300DTab \u7684\u300C\u7EFC\u5408\u300D\u91CC\u2014\u2014\u4F1A\u8BDD\u7B5B\u9009\uFF08\u5DE6\u4FA7\u5217\u8868\u53EA\u663E\u793A\u8FDB\u884C\u4E2D\uFF09\u3001\u5BF9\u8BDD\u533A\u52A0\u5BBD\u3001\u6D88\u606F\u6C14\u6CE1\u52A0\u5BBD\u3001\u4E0A\u4E0B\u6587\u5360\u7528\u63D0\u9192\u3001Mermaid \u56FE\u8868\u6E32\u67D3\u3002\u9ED8\u8BA4\u5173\u95ED\u3002",
  "panel.guide.canvas.title": "\u65E0\u9650\u753B\u677F",
  "panel.guide.canvas.desc": "\u628A\u6563\u843D\u5728\u5404\u5904\u7684\u6587\u4EF6 / \u56FE\u7247 / \u97F3\u9891\u96C6\u4E2D\u5230\u4E00\u5757\u65E0\u9650\u753B\u5E03\u4E0A\uFF08\u5BF9\u8BDD\u9875\u300C\u753B\u677F\u300DTab\uFF09\u2014\u2014\u8DEF\u5F84 / \u4FBF\u7B7E / \u641C\u7D22\u4E00\u952E\u4E0A\u677F\uFF08\u672C\u5730\u8DEF\u5F84\u5F15\u7528\uFF0C\u4E0D\u62F7\u8D1D\uFF09\u3001\u5361\u7247\u5185\u76F4\u63A5\u9884\u89C8\u3001\u53EF\u590D\u5236\u5F15\u7528\u4E32\u4E22\u7ED9 AI \u8BA9\u5B83\u6309 id \u53D6\u7D20\u6750\uFF1BAI \u4E5F\u80FD\u7528 de_canvas \u5F80\u753B\u677F\u653E\u4FBF\u7B7E\uFF08\u4E0D\u6CE8\u5165\u4E0A\u4E0B\u6587\uFF0C\u9700\u8981\u65F6\u4E3B\u52A8\u67E5\uFF09\u3002\u9ED8\u8BA4\u5173\u95ED\uFF1A\u5728\u300C\u914D\u7F6E\u300D\u91CC\u6253\u5F00\u300C\u65E0\u9650\u753B\u677F\u300D\u5F00\u5173\u3002",
  "panel.guide.sync.title": "\u8BB0\u5FC6\u540C\u6B65\uFF08\u8DE8\u8BBE\u5907\uFF09",
  "panel.guide.sync.desc": "\u8BA9\u9879\u76EE\u8BB0\u5FC6\u8DE8\u8BBE\u5907\u4E00\u81F4\u2014\u2014\u529E\u516C\u5BA4\u548C\u5BB6\u91CC\u7684\u7535\u8111\u5171\u4EAB\u540C\u4E00\u4EFD\u9879\u76EE\u5173\u952E\u8BB0\u5FC6 / \u65E5\u5FD7 / \u5F52\u6863 / \u9879\u76EE\u5F85\u529E\u3002\u5728\u300C\u8BB0\u5FC6\u540C\u6B65\u300DTab \u6253\u5F00\u300C\u672C\u9879\u76EE\u540C\u6B65\u300D\u5E76\u70B9\u300C\u5F00\u59CB\u540C\u6B65\u300D\uFF1A\u9ED8\u8BA4\u7528\u4F60\u7684\u4EE3\u7801\u4ED3\u5E93\u7684\u4E13\u5C5E\u5206\u652F\uFF0C\u96F6\u914D\u7F6E\uFF1B\u4E5F\u53EF\u586B\u4E00\u4E2A\u5171\u4EAB\u8BB0\u5FC6\u4ED3\u5E93\u5730\u5740\uFF0C\u4E00\u4E2A\u4ED3\u5E93\u88C5\u6240\u6709\u9879\u76EE\u7684\u8BB0\u5FC6\uFF08\u5168\u5C40\u8BB0\u5FC6\u4E5F\u80FD\u540C\u6B65\uFF09\u3002\u53E6\u4E00\u53F0\u7535\u8111\u6253\u5F00\u9879\u76EE\u81EA\u52A8\u8BA4\u4EB2\u3001\u62C9\u53D6\u5373\u53EF\u7EE7\u7EED\u7528\u3002\u6A21\u5757\u5F00\u5173\u5728\u300C\u914D\u7F6E\u300D\u91CC\uFF1B\u540C\u6B65\u6C38\u8FDC\u7531\u4F60\u624B\u52A8\u89E6\u53D1\uFF0C\u6CA1\u5F00\u540C\u6B65\u7684\u9879\u76EE\u4E0D\u53D7\u5F71\u54CD\u3002",
  "panel.guide.confirm.title": "\u786E\u8BA4\u5236\uFF08\u4E3A\u4EC0\u4E48 AI \u4E0D\u80FD\u76F4\u63A5\u5199\uFF09",
  "panel.guide.confirm.desc": "AI \u81EA\u5EFA\u7684\u8BB0\u5FC6\u3001\u5F85\u529E\u3001\u6280\u80FD\u90FD\u5148\u8FDB\u5F85\u786E\u8BA4\u961F\u5217\uFF0C\u7B49\u4F60\u786E\u8BA4\u624D\u751F\u6548\u3002\u56E0\u4E3A\u8FD9\u4E9B\u5199\u5165\u4F1A\u771F\u5B9E\u6539\u53D8 AI \u7684\u884C\u4E3A\uFF1A\u8BB0\u5FC6\u4F1A\u8FDB\u5165\u4E0A\u4E0B\u6587\u3001\u5F85\u529E\u662F\u7ED9\u4F60\u6D3E\u7684\u6D3B\u3001\u6280\u80FD\u4F1A\u6539\u53D8 AI \u7684\u80FD\u529B\u5E93\u2014\u2014\u5982\u679C AI \u64C5\u81EA\u5199\u5165\uFF0C\u53EF\u80FD\u628A\u5B83\u7684\u8BEF\u5224\u5F53\u4E8B\u5B9E\u6C89\u6DC0\u3001\u6216\u81EA\u4F5C\u4E3B\u5F20\u7ED9\u4F60\u6D3E\u6D3B\u3002\u4F60\u662F\u6700\u7EC8\u628A\u5173\u8005\uFF1AAI \u53EA\u63D0\u8BAE\uFF0C\u4F60\u51B3\u5B9A\u3002",
  "panel.guide.best.title": "\u600E\u4E48\u7528\u5F97\u6700\u597D",
  "panel.guide.best.1": "\u8DE8\u4F1A\u8BDD\u8854\u63A5\uFF1A\u9879\u76EE\u7EA6\u5B9A / \u8FDB\u5C55\u76F4\u63A5\u8BF4\u300C\u67E5\u4E00\u4E0B\u8BB0\u5FC6\u300D\uFF0CAI \u4ECE\u9879\u76EE\u65E5\u5FD7\u4E0E\u5173\u952E\u8BB0\u5FC6\u91CC\u63A5\u7EED\uFF0C\u4E0D\u91CD\u590D\u4EA4\u4EE3\u3002",
  "panel.guide.best.2": "\u53E3\u5934\u5373\u8BB0\uFF1A\u60F3\u5230\u4EC0\u4E48\u5C31\u8BF4\u300C\u8BB0\u4F4F\u8FD9\u4E2A / \u8FD9\u4E2A\u8981\u8DDF\u8FDB\u300D\uFF0CAI \u81EA\u52A8\u5206\u7C7B\u6C89\u6DC0\uFF1B\u9694\u51E0\u5929\u56DE\u6765\u8BF4\u4E00\u53E5\u5C31\u80FD\u63A5\u4E0A\u3002",
  "panel.guide.best.3": "\u5B9A\u671F\u786E\u8BA4\uFF1A\u5076\u5C14\u770B\u770B\u300C\u5F85\u786E\u8BA4\u8BB0\u5FC6\u5EFA\u8BAE\u300D\u300C\u5F85\u786E\u8BA4\u5F85\u529E\u5EFA\u8BAE\u300D\uFF0C\u91C7\u7EB3\u6216\u62D2\u7EDD\u2014\u2014\u8FD9\u662F\u8BB0\u5FC6\u8FDB\u5316\u7684\u786E\u8BA4\u73AF\u8282\u3002",
  "panel.guide.best.4": "\u591A\u8BBE\u5907\u540C\u6B65\uFF1A\u529E\u516C\u5BA4\u548C\u5BB6\u91CC\u90FD\u5E72\u6D3B\uFF1F\u6253\u5F00\u300C\u8BB0\u5FC6\u540C\u6B65\u300D\uFF0C\u4E24\u53F0\u7535\u8111\u5171\u4EAB\u540C\u4E00\u4EFD\u9879\u76EE\u8BB0\u5FC6\uFF0C\u91CD\u8981\u7ED3\u8BBA\u4E0D\u7528\u8BB2\u4E24\u904D\u3002",
  "panel.guide.loop": "\u95ED\u73AF\uFF1A\u804A \u2192 \u8BB0 \u2192 \u5BA1\u67E5 \u2192 \u6C89\u6DC0 \u2192 \u6267\u884C\u3002\u8FD9\u5957\u673A\u5236\u5C31\u662F AI \u7684\u957F\u671F\u5DE5\u4F5C\u8BB0\u5FC6\u3002",
  "panel.suggestions.approve": "\u91C7\u7EB3",
  "panel.suggestions.archive": "\u5F52\u6863",
  "panel.suggestions.archiveHint": "\u5F52\u6863\uFF1A\u4E0D\u6CE8\u5165\u4F1A\u8BDD\uFF0C\u4EC5\u4FDD\u7559\u5907\u67E5\uFF0C\u9700\u8981\u65F6\u53EF\u79FB\u56DE\u4E3B\u8BB0\u5FC6",
  "panel.suggestions.editHint": "\u91C7\u7EB3\u524D\u53EF\u4FEE\u6539\u6587\u672C\uFF0C\u4FEE\u6539\u540E\u7684\u5185\u5BB9\u5C06\u5199\u5165\u8BB0\u5FC6\u3002",
  "panel.suggestions.reject": "\u62D2\u7EDD",
  "panel.suggestions.approveAll": "\u5168\u90E8\u91C7\u7EB3",
  "panel.suggestions.rejectAll": "\u5168\u90E8\u62D2\u7EDD",
  "panel.suggestions.hits": "\u5DF2\u5EFA\u8BAE {count} \u6B21",
  "panel.suggestions.hitsHint": "\u8BE5\u5185\u5BB9\u5728\u591A\u8F6E\u5BA1\u67E5\u4E2D\u53CD\u590D\u51FA\u73B0\uFF0C\u503C\u5F97\u8BA4\u771F\u786E\u8BA4",
  "panel.suggestions.target.memory": "\u957F\u671F\u8BB0\u5FC6",
  "panel.suggestions.target.user": "\u7528\u6237\u6863\u6848",
  "panel.suggestions.target.key": "\u9879\u76EE\u5173\u952E\u8BB0\u5FC6",
  "panel.suggestions.targetHint": "\u91C7\u7EB3\u65F6\u5199\u5165\u7684\u8F68\uFF1A\u9ED8\u8BA4=AI \u63A8\u8350\u7684\u5206\u7C7B\uFF1B\u53EF\u6539\u4E3A\u66F4\u5408\u9002\u7684\uFF08\u8BB0\u5FC6/\u7528\u6237\u6863\u6848/\u9879\u76EE\u5173\u952E\u8BB0\u5FC6\u90FD\u4F1A\u7ACB\u5373\u6CE8\u5165\u4E0A\u4E0B\u6587\uFF09",
  "panel.suggestions.projectHint": "\u8FD9\u6761\u5EFA\u8BAE\u6765\u81EA\u8BE5\u9879\u76EE\u7684\u5DE5\u4F5C\u76EE\u5F55\uFF1A{path}",
  "panel.suggestions.done": "\u64CD\u4F5C\u5B8C\u6210\uFF1A{text}",
  "panel.archive.title": "\u5DF2\u5F52\u6863\u8BB0\u5FC6",
  "panel.archive.empty": "\u6682\u65E0\u5F52\u6863\u6761\u76EE",
  "panel.archive.help": "\u5F52\u6863\u7684\u5EFA\u8BAE\u4E0D\u4F1A\u6CE8\u5165\u4F1A\u8BDD\uFF0C\u4EC5\u5728\u6B64\u4FDD\u7559\u5907\u67E5\u2014\u2014\u9700\u8981\u65F6\u53EF\u300C\u79FB\u56DE\u4E3B\u8BB0\u5FC6\u300D\uFF08\u5199\u5165\u5BF9\u5E94\u8BB0\u5FC6\u6587\u4EF6\uFF09\u6216\u300C\u5220\u9664\u300D\u3002",
  "panel.archive.promote": "\u79FB\u56DE\u4E3B\u8BB0\u5FC6",
  "panel.archive.delete": "\u5220\u9664",
  "panel.archive.promoted": "\u5DF2\u79FB\u56DE\u4E3B\u8BB0\u5FC6",
  "panel.archive.deleted": "\u5DF2\u5220\u9664\u5F52\u6863\u6761\u76EE",
  "panel.skills.title": "\u5F85\u786E\u8BA4\u6280\u80FD\u5EFA\u8BAE",
  "panel.skills.help": "\u540E\u53F0\u5BA1\u67E5\u4EA7\u51FA\u7684\u65B0\u6280\u80FD\uFF0C\u91C7\u7EB3\u540E\u79FB\u5165\u6280\u80FD\u5E93\uFF08~/.agents/skills\uFF09\u5E76\u968F\u7CFB\u7EDF\u63D0\u793A\u8BCD\u6CE8\u5165\u3002",
  "panel.skills.empty": "\u6CA1\u6709\u5F85\u786E\u8BA4\u7684\u6280\u80FD\u5EFA\u8BAE\u3002",
  "panel.skills.pending": "\u5F85\u91C7\u7EB3",
  "panel.skills.approve": "\u91C7\u7EB3",
  "panel.skills.reject": "\u62D2\u7EDD",
  "panel.skills.done": "\u5DF2{op}\u6280\u80FD",
  "panel.config.title": "\u914D\u7F6E",
  "panel.config.help": "\u4FEE\u6539\u7ACB\u5373\u751F\u6548\u5E76\u6301\u4E45\u5316\uFF08\u8986\u76D6 config.yaml \u7684\u5BF9\u5E94\u9879\uFF09\u3002",
  "panel.config.reviewEnabled": "\u540E\u53F0\u5BA1\u67E5",
  "panel.config.reviewEnabled.hint": "\u81EA\u52A8\u56DE\u987E\u4F1A\u8BDD\u5E76\u6C89\u6DC0\u7ECF\u9A8C\uFF1B\u5173\u95ED\u540E memory/skill \u5DE5\u5177\u4E0E\u8BB0\u5FC6\u5FEB\u7167\u4ECD\u53EF\u7528\uFF0C\u53EA\u662F\u4E0D\u518D\u81EA\u52A8\u5BA1\u67E5",
  "panel.config.reviewInterval": "\u5BA1\u67E5\u95F4\u9694\uFF08\u56DE\u5408\uFF09",
  "panel.config.reviewInterval.hint": "\u6BCF N \u4E2A\u7528\u6237\u56DE\u5408\u81EA\u52A8\u5BA1\u67E5\u4E00\u6B21",
  "panel.config.skillReviewEnabled": "\u6280\u80FD\u81EA\u52A8\u6C89\u6DC0",
  "panel.config.skillReviewEnabled.hint": "\u5173\uFF08\u9ED8\u8BA4\uFF09\uFF1A\u5BA1\u67E5\u521B\u5EFA\u7684\u65B0\u6280\u80FD\u8FDB\u5165\u5F85\u786E\u8BA4\u961F\u5217\uFF0C\u91C7\u7EB3\u540E\u624D\u8FDB\u5165\u6280\u80FD\u5E93\uFF1B\u5F00\uFF1A\u5BA1\u67E5\u76F4\u63A5\u521B\u5EFA\u6280\u80FD\uFF0C\u65E0\u9700\u786E\u8BA4\uFF08\u6280\u80FD\u6CE8\u5165\u6240\u6709\u4F1A\u8BDD\uFF0C\u8BF7\u8C28\u614E\u5F00\u542F\uFF09",
  "panel.config.perTurnWriteGuard": "\u8BB0\u5FC6\u5199\u5165\u770B\u95E8\u72D7",
  "panel.config.perTurnWriteGuard.hint": "\u5173\uFF08\u9ED8\u8BA4\uFF09\uFF1A\u6839\u6E90\u662F\u6A21\u578B\u7684\u6307\u4EE4\u9075\u5FAA\u80FD\u529B\uFF0C\u5F3A\u6A21\u578B\u7528\u4E0D\u4E0A\uFF1B\u5F00\uFF1A\u8FDE\u7EED\u591A\u8F6E\u672A\u5199 daily/project \u8BB0\u5FC6\u65F6\u5FEB\u7167\u7F6E\u9876\u63D0\u9192\uFF08\u5199\u5165\u5373\u6D88\uFF09\uFF0C\u76EF\u4F4F\u957F\u4F1A\u8BDD\u662F\u5426\u6F0F\u505A\u6BCF\u8F6E\u6536\u5C3E\u5199\u8BB0\u5FC6",
  "panel.config.writeGuardThreshold": "\u770B\u95E8\u72D7\u89E6\u53D1\u9608\u503C\uFF08\u8F6E\uFF09",
  "panel.config.writeGuardThreshold.hint": "\u8FDE\u7EED N \u8F6E\u672A\u5199\u5165\u4EFB\u4F55 daily/project \u8BB0\u5FC6\u5373\u63D0\u9192\uFF08>=1\uFF1B2 = \u5BB9\u5FCD\u6F0F 1 \u8F6E\u3001\u7B2C 2 \u8F6E\u8D77\u63D0\u9192\uFF09",
  "panel.config.perTurnProjectWrites": "\u6BCF\u56DE\u5408\u5199\u5165\u9879\u76EE\u8BB0\u5FC6",
  "panel.config.perTurnProjectWrites.hint": "\u8981\u6C42\u6A21\u578B\u6BCF\u4E2A\u56DE\u5408\u7ED3\u675F\u524D\u4E3B\u52A8\u68C0\u67E5\u5E76\u8BB0\u5F55\u9879\u76EE\u76F8\u5173\u65B0\u4E8B\u5B9E\uFF08\u5173\u952E\u51B3\u7B56/\u8FDB\u5C55/\u8E29\u5751\uFF09\uFF1B\u5173\u95ED\u540E\u9879\u76EE\u8BB0\u5FC6\u4EC5\u6309\u9700\u8BFB\u53D6\u3002\u26A0\uFE0F \u4F9D\u8D56 LLM \u6307\u4EE4\u9075\u5FAA\uFF0C\u5F31\u9075\u5FAA\u7684\u6A21\u578B\u4E0D\u4E00\u5B9A\u4F1A\u6267\u884C",
  "panel.config.perTurnDailyWrites": "\u6BCF\u56DE\u5408\u5199\u5165\u6BCF\u65E5\u65E5\u5FD7",
  "panel.config.perTurnDailyWrites.hint": "\u8981\u6C42\u6A21\u578B\u6BCF\u4E2A\u56DE\u5408\u7ED3\u675F\u524D\u4E3B\u52A8\u68C0\u67E5\u5E76\u8BB0\u5F55\u5F53\u5929\u8FDB\u5C55\uFF1B\u5173\u95ED\u540E\u6BCF\u65E5\u65E5\u5FD7\u4EC5\u6309\u9700\u8BFB\u53D6\u3002\u26A0\uFE0F \u4F9D\u8D56 LLM \u6307\u4EE4\u9075\u5FAA\uFF0C\u5F31\u9075\u5FAA\u7684\u6A21\u578B\u4E0D\u4E00\u5B9A\u4F1A\u6267\u884C",
  "panel.config.perTurnKeyWrites": "\u6BCF\u56DE\u5408\u68C0\u67E5\u9879\u76EE\u5173\u952E\u8BB0\u5FC6",
  "panel.config.perTurnKeyWrites.hint": "\u8981\u6C42\u6A21\u578B\u6BCF\u4E2A\u56DE\u5408\u7ED3\u675F\u524D\u5224\u65AD\u662F\u5426\u51FA\u73B0\u91CD\u8981\u9879\u76EE\u4E8B\u5B9E\uFF08\u957F\u671F\u7EA6\u5B9A/\u51B3\u7B56/\u67B6\u6784/\u8E29\u5751\uFF09\uFF0C\u6709\u5219\u5199\u5165 target=key\uFF08\u81EA\u52A8\u6CE8\u5165\u4E0A\u4E0B\u6587\uFF09\uFF0C\u6CA1\u6709\u5C31\u8DF3\u8FC7\uFF1B\u5173\u95ED\u540E key \u4EC5\u4FDD\u7559\u624B\u52A8\u6DFB\u52A0\u4E0E\u8BFB\u53D6\u3002\u26A0\uFE0F \u4F9D\u8D56 LLM \u6307\u4EE4\u9075\u5FAA",
  "panel.config.keyProgressiveDisclosure": "key \u8F68\u6E10\u8FDB\u5F0F\u62AB\u9732",
  "panel.config.keyProgressiveDisclosure.hint": "\u63A7\u5236 key \u8F68\u8BB0\u5FC6\u7684\u6CE8\u5165\u65B9\u5F0F\uFF1Aauto = \u5C0F\u6570\u636E\u91CF\u5168\u91CF\u6CE8\u5165\u3001\u5927\u6570\u636E\u91CF\u6458\u8981\u6CE8\u5165\uFF1Boff = \u59CB\u7EC8\u5168\u91CF\u6CE8\u5165\uFF08\u9ED8\u8BA4\uFF09\uFF1Bon = \u59CB\u7EC8\u6458\u8981\u6CE8\u5165\uFF08\u8282\u7701 token\uFF09",
  "panel.config.keyProgressiveDisclosure.auto": "\u81EA\u52A8",
  "panel.config.keyProgressiveDisclosure.off": "\u5173\u95ED\uFF08\u59CB\u7EC8\u5168\u91CF\uFF0C\u9ED8\u8BA4\uFF09",
  "panel.config.keyProgressiveDisclosure.on": "\u5F00\u542F\uFF08\u59CB\u7EC8\u6458\u8981\uFF09",
  "panel.config.keyFullInjectThreshold": "\u5168\u91CF\u6CE8\u5165\u6761\u76EE\u6570\u9608\u503C",
  "panel.config.keyFullInjectThreshold.hint": "auto \u6A21\u5F0F\u4E0B\uFF0C\u6761\u76EE\u6570 \u2264 \u6B64\u503C\u65F6\u5168\u91CF\u6CE8\u5165\uFF08\u9ED8\u8BA4 3\uFF09",
  "panel.config.keyFullInjectCharLimit": "\u5168\u91CF\u6CE8\u5165\u5B57\u7B26\u6570\u9608\u503C",
  "panel.config.keyFullInjectCharLimit.hint": "auto \u6A21\u5F0F\u4E0B\uFF0C\u603B\u5B57\u7B26\u6570 \u2264 \u6B64\u503C\u65F6\u5168\u91CF\u6CE8\u5165\uFF08\u9ED8\u8BA4 1500\uFF09",
  "panel.config.coiEnabled": "COI \u8C03\u5EA6",
  "panel.config.coiEnabled.hint": "\u542F\u7528 de_coi_* \u5DE5\u5177\u4E0E\u300CCOI \u8C03\u5EA6\u300DTab\uFF1A\u7EDF\u4E00\u8C03\u5EA6 kimi/codex/grok/hermes \u7B49 CLI \u4EE3\u7406\uFF08\u9ED8\u8BA4\u7981\u7528\u2014\u2014\u672C\u63D2\u4EF6\u7684\u672C\u804C\u662F\u8BB0\u5FC6/\u5F85\u529E/\u6280\u80FD\uFF0C\u8C03\u5EA6\u662F\u6309\u9700\u589E\u5F3A\uFF1B\u5173\u95ED\u65F6\u5DE5\u5177\u4E0E Tab \u5B8C\u5168\u4E0D\u53EF\u89C1\uFF09",
  "panel.config.searchDocsEnabled": "\u672C\u5730\u6587\u4EF6\u641C\u7D22\u5DE5\u5177",
  "panel.config.searchDocsEnabled.hint": '\u8BA9\u6A21\u578B\u5728\u672C\u673A\u6240\u6709\u78C1\u76D8/\u76EE\u5F55\u4E2D\u641C\u7D22\u6587\u4EF6\u3002**\u56DB\u6863\u6A21\u5F0F**\uFF1A\u90FD\u542F\u7528 = \u6587\u4EF6\u540D + \u5185\u5BB9\u68C0\u7D22\u90FD\u53EF\u7528\uFF1B\u4EC5\u6587\u4EF6\u540D = content/contentQuery \u53C2\u6570\u88AB\u5FFD\u7565\uFF08\u4E0D\u8BFB\u4EFB\u4F55\u6587\u4EF6\u5185\u5BB9\uFF0C\u9002\u5408\u5185\u5BB9\u68C0\u7D22\u7528\u522B\u7684\u5B9E\u73B0\u7684\u4EBA\uFF09\uFF1B\u4EC5\u5185\u5BB9 = \u6BCF\u6B21\u8C03\u7528\u90FD\u505A\u5185\u5BB9\u5339\u914D\uFF08query \u89C6\u4E3A\u5185\u5BB9\u5173\u952E\u8BCD\uFF09\uFF1B\u5173\u95ED = \u5DE5\u5177\u5BF9\u6A21\u578B\u5B8C\u5168\u4E0D\u53EF\u89C1\u3002\u5185\u5BB9\u68C0\u7D22\uFF1AcontentQuery="\u5173\u952E\u8BCD" \u5373\u641C"\u54EA\u4E2A\u6587\u6863\u91CC\u63D0\u8FC7 XX"\uFF08rg \u5168\u6587\u5339\u914D\uFF0C\u8FD4\u56DE\u547D\u4E2D\u7247\u6BB5\uFF09\u3002\u9ED8\u8BA4\u5173\u95ED',
  "panel.config.searchDocsMode.all": "\u90FD\u542F\u7528\uFF08\u6587\u4EF6\u540D + \u5185\u5BB9\uFF09",
  "panel.config.searchDocsMode.filename": "\u4EC5\u6587\u4EF6\u540D\u641C\u7D22",
  "panel.config.searchDocsMode.content": "\u4EC5\u5185\u5BB9\u641C\u7D22",
  "panel.config.searchDocsMode.off": "\u5173\u95ED\uFF08\u5DE5\u5177\u4E0D\u53EF\u89C1\uFF09",
  "panel.config.advisorEnabled": "\u4F1A\u8BDD\u8BC4\u5BA1\uFF08Advisor\uFF09",
  "panel.config.advisorEnabled.hint": "\u4F1A\u8BDD\u8BC4\u5BA1\u6A21\u5757\u603B\u95F8\uFF1A\u5F00\u542F\u540E**\u6BCF\u4E2A\u4F1A\u8BDD\u4ECD\u9ED8\u8BA4\u5173\u95ED**\u2014\u2014\u9700\u5728\u60AC\u6D6E\u9762\u677F\u91CC\u7528\u72B6\u6001\u6761\u5F00\u5173\u4E3A\u672C\u4F1A\u8BDD\u624B\u52A8\u542F\u7528\uFF08\u8BC4\u5BA1\u6D88\u8017\u989D\u5916\u6A21\u578B\u8C03\u7528\uFF0C\u6309\u9700\u5F00\u542F\uFF1B\u624B\u52A8\u5F00\u8FC7\u7684\u4F1A\u8BDD\u5237\u65B0/\u91CD\u542F\u540E\u4FDD\u6301\uFF09\u3002\u603B\u95F8\u5173\u95ED\u65F6\u8BC4\u5BA1\u505C\u6B62\u3001\u4F1A\u8BDD\u8BC4\u5BA1\u5165\u53E3\uFF08\u4F1A\u8BDD\u5934\u90E8\u6309\u94AE/\u60AC\u6D6E\u9762\u677F\uFF09\u5168\u90E8\u9690\u85CF\uFF0C\u6A21\u5757\u6574\u4F53\u4E0D\u53EF\u7528\uFF1B\u91CD\u65B0\u5F00\u542F\u540E\u7ACB\u5373\u6062\u590D",
  "panel.config.broadcastEnabled": "\u4F1A\u8BDD\u5E7F\u64AD",
  "panel.config.broadcastEnabled.hint": "\u542F\u7528\u4F1A\u8BDD\u5E7F\u64AD\uFF08de_broadcast\uFF09\uFF1ADSH \u4F1A\u8BDD\u95F4\u6D88\u606F\u4F20\u9012\u2014\u2014\u5FEB\u7167\u300C\u4F1A\u8BDD\u5E7F\u64AD\u300D\u672A\u8BFB\u63D0\u793A\uFF08\u6536\u4EF6\u7BB1\u5F0F\u5217\u51FA id+\u4E3B\u9898+\u53D1\u9001\u8005+\u65F6\u95F4\uFF09+ de_broadcast \u5DE5\u5177\uFF08send/list/read\uFF0Cread \u5373\u6D88\u8D39\u3001\u5168\u8BFB\u540E\u81EA\u52A8\u5220\u9664\u30018KB \u843D\u6587\u4EF6\u300130 \u5929\u6E05\u7406\uFF09+ \u4F1A\u8BDD\u5E7F\u64AD\u7BA1\u7406\u9762\u677F Tab\u3002**\u72EC\u7ACB\u4E8E COI \u8C03\u5EA6**\uFF08\u9ED8\u8BA4\u5173\u95ED\uFF0C\u53EF\u5355\u72EC\u5F00\u542F\uFF09\uFF1B\u5173\u95ED\u65F6\u4EE5\u4E0A\u5168\u90E8\u4E0D\u53EF\u89C1\uFF1B\u300C\u4F60\u7684\u4F1A\u8BDD ID\u300D\u5E38\u9A7B\u5FEB\u7167\u6BB5\u4E0D\u53D7\u5F71\u54CD\uFF1B\u4F1A\u8BDD\u5934\u90E8\u300C\u29C9 \u590D\u5236\u4F1A\u8BDDID\u300D\u300C\u270E \u522B\u540D\u300D\u6309\u94AE\u5C5E\u300C\u4F1A\u8BDD\u7F16\u6392\u300D\u6A21\u5757\uFF08\u9762\u677F\u9876\u90E8\u53E6\u6709\u590D\u5236\u5165\u53E3\uFF09",
  "panel.config.notifyEnabled": "\u901A\u77E5\u6A21\u5757",
  "panel.config.notifyEnabled.hint": "\u542F\u7528\u901A\u77E5\u6A21\u5757\uFF08de_notify\uFF09\uFF1AAI \u5B8C\u6210\u4EFB\u52A1\u540E\u4E3B\u52A8\u53D1\u901A\u77E5\u7ED9\u4F60\u2014\u2014de_notify \u624B\u52A8\u5DE5\u5177\uFF08\u968F\u65F6\u53EF\u53D1\u3001\u65E0\u9891\u7387\u9650\u5236\uFF0Cchannels \u542B feishu/qq/weixin/wecom/web\uFF09+ COI \u4EFB\u52A1\u5B8C\u6210\u81EA\u52A8\u901A\u77E5\uFF08coiNotifyChannels \u9009\u6E20\u9053\uFF09\u3002web \u6E20\u9053=\u53D1\u5230\u672C\u7F51\u9875\u53F3\u4E0A\u89D2\u7AD9\u5185\u901A\u77E5\u94C3\u94DB\uFF1A\u843D\u76D8 + \u672A\u8BFB\u6570\u5B57\u5FBD\u6807 + \u5F39\u7A97\u67E5\u770B\u300C\u54EA\u4E2A\u4F1A\u8BDD\u53D1\u6765\u4EC0\u4E48\u901A\u77E5\u300D+ \u70B9\u51FB\u8DF3\u8F6C\u5230\u8BE5\u4F1A\u8BDD\u3002\u72EC\u7ACB\u6A21\u5757\uFF0C\u9ED8\u8BA4\u5173\u95ED\uFF1BIM \u6E20\u9053\u4F9D\u8D56\u5BF9\u5E94\u6E20\u9053\u63D2\u4EF6\uFF08dsh-feishu \u7B49\uFF0C\u672A\u88C5\u5982\u5B9E\u62A5\u6E20\u9053\u4E0D\u53EF\u7528\uFF09\uFF0Cweb \u6E20\u9053\u7531\u672C\u63D2\u4EF6\u5185\u7F6E\u96F6\u4F9D\u8D56\uFF1B\u5173\u95ED\u65F6\u5DE5\u5177\u4E0D\u6CE8\u518C\u3001\u94C3\u94DB\u6D88\u5931\u3001COI \u81EA\u52A8\u901A\u77E5\u9759\u9ED8\u8DF3\u8FC7",
  "notify.title": "\u901A\u77E5",
  "notify.bellAria": "\u7AD9\u5185\u901A\u77E5",
  "notify.empty": "\u6682\u65E0\u672A\u8BFB\u901A\u77E5",
  "notify.loading": "\u52A0\u8F7D\u4E2D\u2026",
  "notify.readAll": "\u5168\u90E8\u5DF2\u8BFB",
  "notify.system": "\u7CFB\u7EDF",
  "notify.jump": "\u8DF3\u8F6C\u5230\u4F1A\u8BDD",
  "notify.delete": "\u5220\u9664",
  "notify.viewDetail": "\u67E5\u770B\u8BE6\u60C5",
  "notify.close": "\u5173\u95ED",
  "notify.markRead": "\u5DF2\u8BFB",
  "panel.config.syncEnabled": "\u8BB0\u5FC6\u540C\u6B65",
  "panel.config.syncEnabled.hint": "**\u6A21\u5757\u5F00\u5173**\uFF1A\u542F\u7528\u300C\u8BB0\u5FC6\u540C\u6B65\u300D\u6A21\u5757\u2014\u2014\u5BF9\u8BDD\u9875\u51FA\u73B0\u300C\u8BB0\u5FC6\u540C\u6B65\u300DTab\u3001/memory_sync \u547D\u4EE4\u53EF\u7528\u3002**\u6CE8\u610F\uFF1A\u8FD9\u53EA\u662F\u6A21\u5757\u542F\u7528\uFF0C\u4E0D\u7B49\u4E8E\u4EFB\u4F55\u9879\u76EE\u5F00\u59CB\u540C\u6B65**\u2014\u2014\u6BCF\u4E2A\u9879\u76EE\u7531\u300C\u8BB0\u5FC6\u540C\u6B65\u300DTab \u91CC\u7684\u300C\u672C\u9879\u76EE\u540C\u6B65\u300D\u5F00\u5173\u5355\u72EC\u542F\u7528\uFF08\u9ED8\u8BA4\u5173\uFF1B\u672A\u542F\u7528\u7684\u9879\u76EE\u4FDD\u6301\u7EAF\u672C\u5730\u72B6\u6001\uFF0C\u4E0D\u5EFA Git \u4ED3\u5E93\u3001\u4E0D\u751F\u6210\u8EAB\u4EFD\u8BC1\uFF09\u3002\u540C\u6B65\u673A\u5236\uFF1A\u9879\u76EE\u8BB0\u5FC6\uFF08KEY + \u9879\u76EE\u65E5\u5FD7 + \u5F52\u6863 + \u9879\u76EE\u5F85\u529E\uFF09\u7ECF Git \u5BF9\u8D26\u5230\u8BB0\u5FC6\u8FDC\u7AEF\u2014\u2014\u4E0D\u586B\u5730\u5740\u9ED8\u8BA4\u7528\u4F60\u7684\u4E3B\u4EE3\u7801\u4ED3\u5E93\uFF08\u4E13\u5C5E\u5206\u652F\uFF0C\u96F6\u914D\u7F6E\uFF09\uFF1B\u586B\u5171\u4EAB\u8BB0\u5FC6\u4ED3\u5E93\u5730\u5740 = \u4E00\u4E2A\u79C1\u6709\u4ED3\u5E93\u88C5\u6240\u6709\u9879\u76EE\u7684\u8BB0\u5FC6\uFF08\u5168\u5C40\u8BB0\u5FC6\u4E8C\u671F\u4E5F\u53EA\u80FD\u7528\u5B83\u540C\u6B65\uFF09\u3002push \u6C38\u8FDC\u9700\u4F60\u663E\u5F0F\u89E6\u53D1",
  "panel.config.sessionSearchEnabled": "\u4F1A\u8BDD\u641C\u7D22",
  "panel.config.sessionSearchEnabled.hint": "\u542F\u7528 de_session_search\uFF1A\u8BA9\u6A21\u578B\u641C\u7D22\u672C\u673A\u5176\u4ED6 AI \u5DE5\u5177\u7684\u5386\u53F2\u4F1A\u8BDD\uFF08\u5F53\u524D\u652F\u6301 Codex\uFF1A~/.codex/sessions \u4E0E archived_sessions \u7684\u660E\u6587 JSONL\u2014\u2014rg \u9884\u7B5B\u540E\u6BEB\u79D2\u7EA7\uFF1BDSH \u4F1A\u8BDD\u6682\u4E0D\u652F\u6301\uFF09\u3002\u5927\u5C0F\u5199\u4E0D\u654F\u611F\u7684\u5B57\u9762\u5339\u914D\uFF0C\u53EA\u641C\u7528\u6237/\u52A9\u624B\u6D88\u606F\uFF1B\u652F\u6301 cwd \u9879\u76EE\u8FC7\u6EE4\u3001relevance/newest/oldest \u6392\u5E8F\u3001limit/window \u63A7\u5236\u89C4\u6A21\u3002**\u72EC\u7ACB\u5B50\u6A21\u5757**\uFF08\u9ED8\u8BA4\u5173\u95ED\uFF0C\u53EF\u5355\u72EC\u5F00\u542F\uFF0C\u4E0E COI \u8C03\u5EA6/\u5E7F\u64AD\u65E0\u5173\uFF09\uFF1B\u96F6\u5E38\u9A7B\u72B6\u6001\uFF1A\u65E0\u7D22\u5F15\u3001\u65E0\u7F13\u5B58\uFF0C\u6BCF\u6B21\u8C03\u7528\u5B9E\u65F6\u53EA\u8BFB\u626B\u63CF\uFF0C\u4E0D\u4FEE\u6539\u4EFB\u4F55\u4F1A\u8BDD\u6587\u4EF6\uFF1B\u5173\u95ED\u65F6\u5DE5\u5177\u5BF9\u6A21\u578B\u5B8C\u5168\u4E0D\u53EF\u89C1",
  "panel.config.canvasEnabled": "\u65E0\u9650\u753B\u677F",
  "panel.config.canvasEnabled.hint": "**\u6A21\u5757\u5F00\u5173**\uFF1A\u542F\u7528\u300C\u65E0\u9650\u753B\u677F\u300D\u2014\u2014\u5BF9\u8BDD\u9875\u51FA\u73B0\u300C\u753B\u677F\u300DTab + de_canvas \u5DE5\u5177\uFF08AI \u53EF\u67E5\u753B\u677F\u3001\u6309 id \u8BFB\u5185\u5BB9\u3001\u5F80\u753B\u677F\u4E2D\u592E\u533A\u653E\u4FBF\u7B7E\uFF09\u3002\u672C\u5730\u8DEF\u5F84\u5F15\u7528\u3001\u5355\u677F+\u89C6\u89D2\u7B5B\u9009\uFF08\u4F1A\u8BDD/\u9879\u76EE/\u5168\u5C40 + \u5F52\u5C5E\u5FBD\u6807\uFF09\u3001AI \u53CC\u5411\u62C9\u53D6\u5F0F\uFF08\u753B\u677F\u5185\u5BB9\u4E0D\u6CE8\u5165\u4E0A\u4E0B\u6587\uFF0C\u9700\u8981\u65F6\u4E3B\u52A8\u67E5\uFF09\u3002**\u72EC\u7ACB\u5B50\u6A21\u5757**\uFF08\u9ED8\u8BA4\u5173\u95ED\uFF09\uFF1A\u5B58\u50A8 <memoryDir>/canvas/boards.json\uFF08\u6574\u677F\u539F\u5B50\u5199 + rev \u4E50\u89C2\u9501\u9632\u591A\u4F1A\u8BDD\u8986\u76D6\uFF09\uFF1B\u5173\u95ED\u65F6 Tab \u4E0E\u5DE5\u5177\u5B8C\u5168\u4E0D\u53EF\u89C1\uFF0C\u6570\u636E\u6587\u4EF6\u4FDD\u7559",
  "panel.config.sessionEnabled": "\u4F1A\u8BDD\u7F16\u6392",
  "panel.config.sessionEnabled.hint": "\u542F\u7528\u4F1A\u8BDD\u7F16\u6392\uFF08de_session\uFF09\uFF1A\u8BA9 AI **\u7A0B\u5E8F\u5316\u521B\u5EFA/\u5524\u9192 DSH \u4F1A\u8BDD**\u2014\u2014spawn \u65B0\u5EFA\u6807\u51C6\u4F1A\u8BDD\uFF08\u4E0E\u624B\u52A8\u6253\u5F00\u5B8C\u5168\u540C\u6784\uFF1A\u7CFB\u7EDF\u63D0\u793A\u8BCD/\u5DE5\u5177/\u8BB0\u5FC6\u5FEB\u7167/\u6301\u4E45\u5316\uFF0C\u51FA\u73B0\u5728\u5DE6\u4FA7\u4F1A\u8BDD\u5217\u8868\u53EF\u63A5\u7BA1\uFF09\uFF0Cprompt=\u5B8C\u6574\u63D0\u793A\u8BCD\uFF08\u89D2\u8272/\u4EFB\u52A1\u81EA\u7531\u7EC4\u5408\u7684\u957F\u6587\u672C\uFF09\uFF0C\u521B\u5EFA\u540E\u7ACB\u5373\u81EA\u52A8\u5F00\u8DD1\uFF0C\u53EF\u9009 cwd/\u52A0\u5165\u5E7F\u64AD\u623F\u95F4/\u8986\u76D6\u6A21\u578B\uFF1Bwake \u5524\u9192\u5DF2\u6709\u4F1A\u8BDD\uFF08\u7B49\u4EF7\u66FF\u7528\u6237\u53D1\u6D88\u606F\uFF0C\u5BF9\u65B9 AI \u81EA\u52A8\u9192\u6765\u5904\u7406\uFF0C\u8FDB\u7A0B\u91CD\u542F\u540E\u81EA\u52A8\u6062\u590D\uFF09\uFF1Bstatus/list \u67E5\u72B6\u6001\uFF1B**\u4F1A\u8BDD\u5934\u90E8\u300C\u29C9 \u590D\u5236\u4F1A\u8BDDID\u300D\u300C\u270E \u522B\u540D\u300D\u6309\u94AE\u968F\u672C\u5F00\u5173**\uFF08\u4F1A\u8BDD\u8EAB\u4EFD\u529F\u80FD\uFF0C\u66FE\u8BEF\u6302\u5728\u5E7F\u64AD\u4E0B\uFF09\u3002**\u72EC\u7ACB\u5B50\u6A21\u5757**\uFF08\u9ED8\u8BA4\u5173\u95ED\uFF1B\u4F9D\u8D56 DSH agents \u670D\u52A1\uFF0C\u4EC5\u540C\u8FDB\u7A0B\u4F1A\u8BDD\u53EF\u5524\u9192\uFF1B\u5173\u95ED\u65F6\u5DE5\u5177\u5BF9\u6A21\u578B\u4E0D\u53EF\u89C1\uFF09",
  "panel.config.promptsEnabled": "\u63D0\u793A\u8BCD\u7BA1\u7406\u5668",
  "panel.config.promptsEnabled.hint": "\u542F\u7528\u300C\u63D0\u793A\u8BCD\u300DTab\uFF1A\u63D0\u793A\u8BCD\u5E93\uFF08\u7528\u6237\u81EA\u5199\u8303\u5F0F + \u5185\u7F6E\u793A\u4F8B\uFF09+ \u6CE8\u5165\u8F68\uFF08\u4E00\u6B21\u6027/\u6301\u7EED N \u8F6E/\u6BCF M \u56DE\u5408\u4E00\u6B21\uFF0C\u6B21\u6570\u4E0E\u95F4\u9694\u53EF\u8F93\u5165\u4EFB\u610F\u6570\u5B57\u2014\u2014\u5199\u5165\u540E\u6A21\u578B\u4E0B\u4E00\u8F6E\u81EA\u52A8\u770B\u5230\uFF0C\u56DE\u5408\u9012\u51CF\u81EA\u52A8\u8FC7\u671F\uFF0C\u53EF\u968F\u65F6\u505C\u6B62\uFF1B\u4E0D\u5EFA\u63D0\u793A\u8BCD\u4E5F\u80FD\u4E34\u65F6\u6CE8\u5165\uFF0C\u81EA\u52A8\u5165\u5E93\u5F52\u5165\u300C\u4E34\u65F6\u300D\u5206\u7C7B\uFF09\u3002\u9ED8\u8BA4\u5173\u95ED\uFF1B\u5173\u95ED\u65F6\u5FEB\u7167\u6BB5/\u4E8B\u4EF6\u76D1\u542C/API \u5168\u90E8\u5378\u8F7D\uFF0CTab \u5237\u65B0\u540E\u9690\u85CF",
  "panel.config.modelsEnabled": "\u6A21\u578B\u8BBE\u7F6E",
  "panel.config.modelsEnabled.hint": "\u542F\u7528\u300C\u6A21\u578B\u8BBE\u7F6E\u300DTab + de_models \u5DE5\u5177\uFF1A\u8868\u683C\u5C55\u793A DSH \u4F9B\u5E94\u5546/\u6A21\u578B\uFF0C\u7ED9\u6BCF\u4E2A\u6A21\u578B\u8BBE\u7F6E\u542F\u7528\u72B6\u6001\u3001\u5907\u6CE8\u3001\u662F\u5426\u652F\u6301\u601D\u8003\u3001\u53EF\u7528/\u63A8\u8350\u601D\u8003\u7B49\u7EA7\uFF08\u53EF\u52A0\u81EA\u5B9A\u4E49\u7B49\u7EA7\uFF09\uFF1Bde_models \u4F9B AI \u67E5\u8BE2\u53EF\u7528\u6A21\u578B\u6E05\u5355\u3002**\u9ED8\u8BA4\u5173\u95ED**\uFF08\u6CE8\u518C\u5373\u5360\u6A21\u578B\u5DE5\u5177\u5217\u8868\uFF0C\u9700\u8981\u65F6\u518D\u5F00\uFF09\uFF1B\u26A0\uFE0F \u672C\u6A21\u5757\u7684\u914D\u7F6E**\u53EA\u5BF9\u63D2\u4EF6\u81EA\u8EAB\u6709\u7528\uFF0C\u4E0D\u4FEE\u6539\u4E5F\u4E0D\u5F71\u54CD DSH \u7684\u6A21\u578B\u8BBE\u7F6E**\uFF08DSH \u4FA7\u4ECD\u4EE5\u5B98\u65B9\u300C\u8BBE\u7F6E \u2192 \u6A21\u578B\u300D\u4E3A\u51C6\uFF09\u3002\u5173\u95ED\u65F6 Tab \u4E0E\u5DE5\u5177\u9690\u85CF\u3001API \u62D2\u7EDD\u8BBF\u95EE\uFF0C\u914D\u7F6E\u6570\u636E\u4FDD\u7559",
  "panel.config.uiSettingsEnabled": "Web UI \u8BBE\u7F6E",
  "panel.config.uiSettingsEnabled.hint": "\u542F\u7528\u300CWeb UI \u8BBE\u7F6E\u300D\u6A21\u5757\uFF1A\u5DE6\u4FA7\u4F1A\u8BDD\u5217\u8868\u9876\u90E8\u51FA\u73B0\u7B5B\u9009\u6761\uFF0C\u9ED8\u8BA4\u53EA\u663E\u793A\u8FDB\u884C\u4E2D\u7684\u4F1A\u8BDD\uFF08\u6B63\u5728\u751F\u6210/\u7B49\u5BA1\u6279/\u7B49\u56DE\u7B54/\u6709\u5B50\u4EE3\u7406\u5728\u8DD1/\u51FA\u9519/\u5DF2\u5B8C\u6210\u672A\u67E5\u770B\u2014\u2014\u7EAF idle \u7684\u6298\u53E0\u9690\u85CF\uFF09\uFF0C\u53EF\u4E00\u952E\u5207\u56DE\u5168\u90E8\uFF1B\u7EAF\u5BA2\u6237\u7AEF\u6837\u5F0F\u589E\u5F3A\uFF08CSS + DOM \u6CE8\u5165\uFF0C\u4E0D\u6539 DSH \u6846\u67B6\uFF09\uFF1B\u7B5B\u9009\u504F\u597D\u8BB0\u5728\u6D4F\u89C8\u5668\u672C\u5730\u3002**\u9ED8\u8BA4\u5173\u95ED**\uFF1B\u5173\u95ED\u65F6\u7B5B\u9009\u6761\u4E0E\u6CE8\u5165\u6837\u5F0F\u5168\u90E8\u79FB\u9664",
  "panel.config.save": "\u4FDD\u5B58\u914D\u7F6E",
  "panel.reveal.title": "\u6253\u5F00\u6587\u4EF6",
  "panel.reveal.help": "\u7528\u7CFB\u7EDF\u5DE5\u5177\u6253\u5F00\u8BB0\u5FC6\u76EE\u5F55\u4E0E\u8BB0\u5FC6\u6587\u4EF6\u3002\u26A0\uFE0F \u968F\u610F\u7F16\u8F91\u53EF\u80FD\u7834\u574F \xA7 \u5206\u9694\u683C\u5F0F\u3001\u5BFC\u81F4\u8BB0\u5FC6\u8BFB\u53D6\u9519\u4E71\uFF0C\u8BF7\u8C28\u614E\u4FEE\u6539\u3002",
  "panel.reveal.memoryDir": "\u8BB0\u5FC6\u76EE\u5F55",
  "panel.reveal.memoryFile": "\u5168\u5C40\u8BB0\u5FC6",
  "panel.reveal.userFile": "\u7528\u6237\u6863\u6848",
  "panel.reveal.archiveMemoryFile": "\u5F52\u6863\u8BB0\u5FC6",
  "panel.reveal.archiveUserFile": "\u5F52\u6863\u7528\u6237",
  "panel.reveal.dailyDir": "\u6BCF\u65E5\u65E5\u5FD7\u76EE\u5F55",
  "panel.reveal.dailyFile": "\u4ECA\u65E5\u65E5\u5FD7",
  "panel.reveal.projectsDir": "\u9879\u76EE\u8BB0\u5FC6\u76EE\u5F55",
  "panel.reveal.skillDir": "\u6280\u80FD\u76EE\u5F55",
  "panel.reveal.agentsFile": "\u5168\u5C40\u89C4\u5219 (AGENTS.md)",
  "panel.config.saved": "\u914D\u7F6E\u5DF2\u4FDD\u5B58\u3002\u65B0\u542F\u7528/\u5173\u95ED\u7684\u6A21\u5757\u9700\u5237\u65B0\u9875\u9762\u540E\u751F\u6548",
  "panel.config.failed": "\u64CD\u4F5C\u5931\u8D25\uFF1A{message}",
  "panel.loading": "\u52A0\u8F7D\u4E2D\u2026"
};
var en = {
  "tab.label": "Skill Manager",
  "tab.label.alt": "Skill Manager",
  "header.title": "Skill Manager",
  "header.subtitle": "Manage every skill \xB7 custom dirs \xB7 enable/disable \xB7 view & edit",
  "search.placeholder": "Search skills by name, description, or when-to-use\u2026",
  "search.empty": "No matching skills",
  "filter.all": "All",
  "status.enabled": "Enabled",
  "disable": "Disable",
  "enable": "Enable",
  "disabled.badge": "Disabled",
  "disabled.hint": "Disabled: excluded from the model skill catalog",
  "protected.badge": "System",
  "protected.hint": "System skill (project source) \u2014 cannot be disabled",
  "toggle.failed": "Toggle failed: {message}",
  "manage.dirs": "Manage custom skill directories",
  "dirs.title": "Custom Skill Directories",
  "dirs.help": "Add directories containing skills (<dir>/<skill>/SKILL.md or <dir>/<skill>.md layouts). Directories persist in the plugin state.json and reload automatically after restart; paths overlapping an existing skill root are rejected.",
  "dirs.placeholder": "Absolute path, e.g. ~/.hermes/skills/\u2026",
  "dirs.add": "Add",
  "dirs.remove": "Remove",
  "dirs.empty": "No custom directories yet",
  "dirs.missing": "Directory missing",
  "pager.prev": "Prev",
  "pager.next": "Next",
  "pager.page": "Page {page} / {total}",
  "skills.count": "{count} skills",
  "roots.count": "{count} roots",
  "pane.skills": "Skills",
  "pane.files": "Files",
  "pane.editor": "Editor",
  "no.skill.selected": "Select a skill on the left to start browsing",
  "no.root": "This skill has no browsable local directory",
  "no.entries": "Empty directory",
  "no.file": "Select a text file to view or edit",
  "not.text": "Not a text file \u2014 cannot preview",
  "too.large": "File exceeds the 512 KiB read cap",
  "read.failed": "Read failed: {message}",
  "write.failed": "Save failed: {message}",
  "save": "Save",
  "saving": "Saving\u2026",
  "saved": "Saved",
  "edit": "Edit",
  "cancel": "Cancel",
  "discard": "Discard",
  "dirty.hint": "Unsaved changes",
  "readonly": "Read-only",
  "bytes": "{size} B",
  "kib": "{size} KiB",
  "mib": "{size} MiB",
  "dir.up": "Parent directory",
  "open.folder": "Open directory",
  "source.badge": "{source}",
  "invocable": "Invocable",
  "when.to.use": "When to use",
  "description": "Description",
  "resource.directory": "Directory",
  "resource.url": "Link",
  "resource.opaque": "Resource",
  "refresh": "Refresh",
  "loading.skills": "Loading skills\u2026",
  "loading.dir": "Loading\u2026",
  "tree.collapse": "Collapse",
  "tree.expand": "Expand",
  "path": "Path",
  "root.label": "Root",
  "editor.placeholder": "Select a text file in the tree on the left to start editing.",
  "status.ready": "Ready",
  "status.skill": "Skill",
  "status.file": "File",
  "status.unsaved": "Unsaved",
  "status.saved": "Saved",
  "confirm.discard.title": "Discard unsaved changes?",
  "confirm.discard.body": "Your changes to {name} are not saved. Switching files will lose them.",
  "confirm.discard.ok": "Discard changes",
  "mtime.label": "Modified {time}",
  "open.in.new.tab": "Open in new tab",
  "preview": "Preview",
  "memoryTab.label": "Memory",
  "memoryTab.label.pending": "\u{1F534} Memory ({count})",
  "skillsTab.label": "Skills",
  "skillsTab.label.pending": "\u{1F534} Skills ({count})",
  "todosTab.label": "Todos",
  "todosTab.label.pending": "\u{1F534} Todos ({count})",
  "coiTab.label": "COI Dispatch",
  "coiTab.label.pending": "\u{1F534} COI Dispatch ({count})",
  "broadcastTab.label": "Broadcast",
  "broadcast.tab.guide": "Guide",
  "broadcast.tab.messages": "Messages",
  "broadcast.tab.rooms": "Rooms",
  "broadcast.tab.settings": "Settings",
  "broadcast.settings.wsCoord.title": "Workspace coordination (ws-coord)",
  "broadcast.settings.wsCoord.desc": 'Resource-occupancy coordination for parallel sessions in one workspace \u2014 declare files you will modify (de_ws_declare), auto-register writes, write-conflict detection (soft warning / hard block switchable), and de_ws_status to see "who is running and what they are doing". These switches only control this sub-feature; the "Session broadcast" master switch lives under Memory Evolve Settings \u2192 Config.',
  "broadcast.settings.wsCoord.enabled": "Enable workspace coordination",
  "broadcast.settings.wsCoord.enabled.hint": 'Registers de_ws_declare / de_ws_status / de_ws_release tools + write-conflict detection listeners + the activity snapshot section. Depends on the "Session broadcast" master switch (unavailable while broadcast is off). Off by default',
  "broadcast.settings.wsCoord.snapshot": "Activity snapshot section",
  "broadcast.settings.wsCoord.snapshot.hint": "When \u22652 sessions are active in the workspace, inject one \u3010Workspace activity\u3011 line into the per-turn snapshot (with the current time and what each session is doing); zero cost with 0-1 active sessions",
  "broadcast.settings.wsCoord.enforce": "Hard-block mode",
  "broadcast.settings.wsCoord.enforce.hint": "Off by default (soft mode: trust the AI \u2014 conflicts warn but never block); when on, writes to files occupied by other sessions are denied at the tool layer (deny), and the AI sees the reason and adjusts on its own",
  "broadcast.guide.intro.title": "What is Session Broadcast",
  "broadcast.guide.intro.body": 'Session broadcast = a message channel between DSH sessions: send messages to other sessions (the AI sends them via the de_broadcast send tool) and the receiver sees a "Session broadcast" notice in its next snapshot. Messages are managed like an inbox \u2014 subject + summary, auto-deleted once every recipient has read them.',
  "broadcast.guide.send.title": "How to send",
  "broadcast.guide.send.body": 'Just tell the AI "broadcast to session XX\u2026" (default is one-to-one; the recipient is the other session ID):',
  "broadcast.guide.send.item1": 'One-to-one: give the recipient session ID (send them your "copy session ID" result and their AI can reply to you);',
  "broadcast.guide.send.item2": "Rooms: multi-member chat rooms that work across working directories \u2014 everyone in the room sees the message (send to room:<room-id>);",
  "broadcast.guide.send.item3": "Project: visible to every session under that working directory (send to project:/absolute-path).",
  "broadcast.guide.inbox.title": "Inbox (Messages tab)",
  "broadcast.guide.inbox.body": "The list shows only unread non-room messages by default (read ones are hidden; room messages live inside the room):",
  "broadcast.guide.inbox.item1": "Filter: unread / all / read; search subject, sender, content; paged 20 per page;",
  "broadcast.guide.inbox.item2": 'Click "expand" for the full text; the red "delete" is an admin delete (hidden from everyone);',
  "broadcast.guide.inbox.item3": "One-to-one messages are auto-deleted once every recipient has read them (consumed, out of the list).",
  "broadcast.guide.room.title": "Rooms tab: multi-member chat rooms",
  "broadcast.guide.room.body": "Rooms = multi-member collaboration chat rooms:",
  "broadcast.guide.room.item1": "Expand a room to see member presence: \u{1F7E2} running = generating right now (you can wait; it sees messages within its turn), \u26AA idle / unknown = turn over or unknown (do not just wait);",
  "broadcast.guide.room.item2": "Room messages share the inbox filters / search / paging; the creator can kick members and dissolve the room (system notices are sent);",
  "broadcast.guide.room.item3": "Dissolved rooms keep their records for traceability; members can no longer join or post.",
  "broadcast.guide.alias.title": "Session aliases: recognize a session at a glance",
  "broadcast.guide.alias.body": "Give a session a friendly name (\u226410 chars) \u2014 shown in snapshots, lists and messages as an alias (short ID):",
  "broadcast.guide.alias.item1": 'The "My session" row on top: copy session ID / copy alias, then send it to the other side to start chatting;',
  "broadcast.guide.alias.item2": "The \u29C9 copy-session-ID / \u270E alias buttons at the top right of a session also work.",
  "broadcast.guide.switch.title": "Switch",
  "broadcast.guide.switch.body": 'Session broadcast is off by default: enable "Session broadcast" under "Config" in the "Memory Evolve Settings" tab, then refresh to reveal this tab.',
  "broadcast.guide.wscoord.title": "Workspace coordination: parallel work without collisions",
  "broadcast.guide.wscoord.body": 'When several sessions edit the same project in parallel, use the workspace coordination in the "Settings" page to avoid overwriting each other:',
  "broadcast.guide.wscoord.item1": 'Before starting, have the AI "declare which files you will change" (de_ws_declare) \u2014 others (and their AIs) can see who is editing what;',
  "broadcast.guide.wscoord.item2": "Write-time conflict detection: soft mode warns first (default); hard mode can be enabled \u2014 writes into files claimed by others are rejected outright;",
  "broadcast.guide.wscoord.item3": 'The "activity" overview (de_ws_status) shows who is running and what they are doing; the switch lives in the Settings page (requires the Session broadcast master switch).',
  "broadcast.mySessionId": "My session ID",
  "broadcast.copyId": "Copy",
  "broadcast.copied": "Copied",
  "broadcast.loading": "Loading\u2026",
  "broadcast.refresh": "Refresh",
  "broadcast.messages.empty": "(no messages)",
  "broadcast.messages.sender": "From",
  "broadcast.messages.to": "To",
  "broadcast.messages.direct": "direct",
  "broadcast.messages.room": "room",
  "broadcast.messages.project": "project",
  "broadcast.messages.unread": "unread",
  "broadcast.messages.long": "long",
  "broadcast.message.expand": "Expand",
  "broadcast.message.collapse": "Collapse",
  "broadcast.message.delete": "Delete",
  "broadcast.message.deleteConfirm": "Delete this message? (admin action, invisible to everyone)\n\n{subject}",
  "broadcast.message.deleted": "Deleted",
  "broadcast.copyAlias": "Copy alias",
  "broadcast.msg.unread": "unread",
  "broadcast.msg.read": "read",
  "broadcast.filter.unread": "Unread",
  "broadcast.filter.all": "All",
  "broadcast.filter.read": "Read",
  "broadcast.searchPh": "Search subject/sender/content\u2026",
  "broadcast.pagePrev": "Prev",
  "broadcast.pageNext": "Next",
  "broadcast.pageInfo": "Page {page}/{total}",
  "broadcast.room.detail": "Details",
  "broadcast.room.messages": "Room messages",
  "broadcast.room.messages.empty": "(no room messages)",
  "broadcast.messages.roomInRooms": "Room messages live inside their room \u2014 open it from the Rooms view",
  "broadcast.rooms.empty": "(no rooms)",
  "broadcast.roomSearchPh": "Search room name\u2026",
  "broadcast.roomStatus.all": "All",
  "broadcast.roomStatus.active": "Active",
  "broadcast.roomStatus.dissolved": "Dissolved",
  "broadcast.roomDays.0": "Any time",
  "broadcast.roomDays.7": "Last 7 days",
  "broadcast.roomDays.30": "Last 30 days",
  "broadcast.room.status.active": "active",
  "broadcast.room.status.idle": "idle",
  "broadcast.room.status.dissolved": "dissolved",
  "broadcast.room.online": "{online}/{total} online",
  "broadcast.room.members": "Members",
  "broadcast.room.kick": "Kick",
  "broadcast.room.kickConfirm": "Kick member {member}? (a system notice is sent; the session loses room access)",
  "broadcast.room.dissolve": "Dissolve",
  "broadcast.room.dissolveConfirm": 'Dissolve room "{name}"? (soft delete: record kept for traceability, members get a system notice, no further joins/messages)',
  "broadcast.room.dissolved": "dissolved",
  "broadcast.room.copyId": "Copy room id",
  "broadcast.room.lastActive": "Last active",
  "broadcast.room.created": "Created",
  "broadcast.room.presence.unknown": "unknown \xB7 no activity recorded",
  "header.copySessionId": "\u29C9 Copy session ID",
  "header.copySessionId.done": "\u2713 Copied",
  "header.copySessionId.title": "Copy this session's ID (send it to another session: tell its AI your session ID so it can broadcast to you via de_broadcast)",
  "header.setAlias": "\u270E Alias",
  "header.setAlias.title": "Set a session alias (\u226410 chars) \u2014 shown as your friendly name in the snapshot / broadcast panel / messages",
  "header.setAlias.placeholder": "alias (\u226410 chars)",
  "header.setAlias.save": "Save",
  "header.setAlias.clear": "Clear",
  "header.setAlias.saved": "Alias saved",
  "header.setAlias.cleared": "Alias cleared",
  "advisor.header.toggle": "Session Review",
  "advisor.header.toggle.title": "Open or collapse the Advisor review panel",
  "promptTab.label": "Prompts",
  "promptTab.label.active": "\u{1F534} Prompts ({count})",
  "settingsTab.label": "Memory Evolve Settings",
  "settingsTab.label.pending": "\u{1F534} Memory Evolve Settings",
  "settingsTab.feature.guide": "Guide",
  "settingsTab.feature.config": "Config",
  "settingsTab.feature.version": "Version",
  // —— version check & update (phase 1) ——
  "version.current": "Current version",
  "version.latest": "Latest version",
  "version.statusLabel": "Status",
  "version.status.latest": "Up to date",
  "version.status.outdated": "Update available",
  "version.status.no-release": "No releases yet",
  "version.status.unsupported": "Auto-check unsupported",
  "version.status.unknown": "Unknown",
  "version.loading": "Checking\u2026",
  "version.lastError": "Last check failed",
  "version.checkTime": "Last checked",
  "version.checking": "Checking\u2026",
  "version.checkNow": "Check for updates",
  "version.updating": "Updating\u2026",
  "version.updateNow": "Update to {tag}",
  "version.restart.title": "Restart required",
  "version.restart.hint": "New code is on disk. Restart dsh web first, then refresh the browser (a page refresh alone will not load the new code).",
  "version.releaseNotes": "Release notes",
  "version.unsupported.hint": "Auto-check requires a git clone install. Reinstall with `git clone git@github.com:csyangwen/dsh-memory-evolve.git` to enable it.",
  // status note codes (server sends codes only; text lives here).
  "version.note.no-release": "No release tags (v0.x.y) on the remote yet.",
  "version.note.outdated": "A new version is available \u2014 update below (restart dsh web afterwards).",
  "version.note.latest-exact": "You are on the latest release.",
  "version.note.latest-contained": "Your checkout already contains the latest release (dev-track ahead or synced).",
  "version.note.unsupported": "Plugin dir is not a git repository or git is unavailable.",
  // error codes (P1-5 / P2-4: dictionary-mapped errors).
  "version.error.bad-request": "Bad request: {message}",
  "version.error.dirty": "Update rejected: {message}",
  "version.error.busy": "Update rejected: {message}",
  "version.error.target-changed": "Target version changed: {message}",
  "version.error.untrusted": "Update rejected: {message}",
  "version.error.unsupported": "Auto-check unsupported: {message}",
  "version.error.error": "Update failed: {message}",
  "version.error.network": "Network request failed: {message}",
  "version.error.unknown": "Unknown error",
  "memoryTab.feature.guide": "Guide",
  "memoryTab.feature.suggestions": "Memory suggestions",
  "skillsTab.feature.guide": "Guide",
  "skillsTab.feature.skills": "Skill suggestions",
  "skillsTab.feature.skillBrowser": "Skill manager",
  "todosTab.feature.guide": "Guide",
  "todosTab.feature.todoSuggestions": "Todo suggestions",
  "todosTab.feature.todo": "Todos",
  "modelsTab.label": "Model Settings",
  "modelsTab.feature.models": "Model Settings",
  "modelsTab.feature.guide": "Guide",
  "modelsTab.guide.what.title": "What is Model Settings",
  "modelsTab.guide.what.body": "A table view of every DSH provider and model, with per-model plugin-side settings (enabled state, note, reasoning levels). All settings belong to this plugin (models.json) \u2014 DSH configuration is never touched and nothing couples to other plugins:",
  "modelsTab.guide.what.item1": 'Columns: enabled switch, provider (with DSH activation state), model (name + ID), context / output capacity, reasoning levels, image-input marker (\u{1F5BC}), note; search and a "show reasoning levels" toggle;',
  "modelsTab.guide.what.item2": "Per model: enable / disable (a plugin-side availability flag \u2014 DSH routing is untouched), note, thinking support, allowed reasoning levels, recommended level, custom levels;",
  "modelsTab.guide.what.item3": "Settings persist immediately (<memoryDir>/models.json) across restarts.",
  "modelsTab.guide.config.title": "Per-model settings",
  "modelsTab.guide.config.body": 'Expand a row ("configure levels") to edit reasoning settings:',
  "modelsTab.guide.config.item1": "Enable / disable: decides which models the de_models tool lists by default (all enabled by default);",
  "modelsTab.guide.config.item2": "Thinking support: when off the model cannot reason (only the off level remains);",
  "modelsTab.guide.config.item3": 'Recommended level: "auto" follows the model own recommendation by default; you can pin any available level;',
  "modelsTab.guide.config.item4": "Allowed levels: tick which levels may be used (all by default); custom levels (e.g. ultra) can be added / removed;",
  "modelsTab.guide.config.item5": 'Image input: models explicitly declaring image support show the "\u{1F5BC} image input" marker (from DSH model capability metadata, read-only); undeclared = unknown, no marker.',
  "modelsTab.guide.tool.title": "de_models tool (for the AI)",
  "modelsTab.guide.tool.body": "This module also registers the de_models tool so the AI can query the available model (endpoint) list:",
  "modelsTab.guide.tool.item1": 'Only "enabled" models are returned by default (all=true shows everything incl. disabled), filterable by provider;',
  "modelsTab.guide.tool.item2": "Each model reports: enabled, DSH-activated, image input support (supportsImage: true / false / null=unknown), thinking support, allowed reasoning levels (incl. recommended and custom), note.",
  "modelsTab.guide.switch.title": "Switch",
  "modelsTab.guide.switch.body": 'Model Settings are on by default; they can be turned off independently under "Config" in the "Memory Evolve Settings" tab like other modules \u2014 the tab and the de_models tool hide, settings data is kept.',
  "modelsTab.searchPh": "Search provider, model, or note\u2026",
  "modelsTab.showReasoning": "Show reasoning levels",
  "modelsTab.refresh": "Refresh",
  "modelsTab.loading": "Loading\u2026",
  "modelsTab.count": "{total} models \xB7 {enabled} enabled",
  "modelsTab.loadFailed": "Load failed: {message}",
  "modelsTab.empty": "(No models)",
  "modelsTab.enabled": "Enabled",
  "modelsTab.enable": "Enable",
  "modelsTab.disable": "Disable",
  "modelsTab.provider": "Provider",
  "modelsTab.model": "Model",
  "modelsTab.capacity": "Context/Output",
  "modelsTab.reasoning": "Reasoning",
  "modelsTab.note": "Note",
  "modelsTab.notePh": "Add a note\u2026",
  "modelsTab.dormant": "Inactive",
  "modelsTab.thinking": "Support thinking",
  "modelsTab.thinkingHint": "When off, this model cannot reason (only the off level stays available)",
  "modelsTab.thinkingOff": "Thinking off",
  "modelsTab.supportsImage": "\u{1F5BC} Image input",
  "modelsTab.supportsImageHint": "This model explicitly declares image input support (from DSH model capability metadata inputModalities)",
  "modelsTab.recommendedLevel": "Recommended level",
  "modelsTab.recommendedAuto": "Auto (follow model recommendation)",
  "modelsTab.levelsNone": "All disabled",
  "modelsTab.editLevels": "Configure levels",
  "modelsTab.closeEditor": "Collapse",
  "modelsTab.editorTitle": "Available reasoning levels (check = allowed; recommended comes from the model)",
  "modelsTab.recommended": "Recommended",
  "modelsTab.addLevel": "Add",
  "modelsTab.removeLevel": "Remove",
  "modelsTab.levelIdPh": "Level ID (e.g. ultra)",
  "modelsTab.levelNamePh": "Display name (e.g. Ultra)",
  "modelsTab.save": "Save",
  "modelsTab.saving": "Saving\u2026",
  "modelsTab.cancel": "Cancel",
  // DSH UI Settings tab (ui-settings-hub): module intro (guide sub-tab) +
  // future extension seat (themes etc.). The real feature (session filter)
  // is a global DOM enhancement independent of this tab; the feature
  // switches (uiSettings.feature.*) are consumed by the "General" sub-tab
  // and broadcast via event for apply() to sync DOM injection.
  "uiSettingsTab.label": "Web UI Settings",
  "uiSettingsTab.feature.mixed": "General",
  "uiSettingsTab.feature.guide": "Guide",
  "uiSettingsTab.features.title": "Feature switches",
  "uiSettingsTab.features.help": 'Every feature has its own small switch, **all off by default** \u2014 you turn them on deliberately; changes apply immediately (features stay under "General" until they mature and get their own categories).',
  "uiSettingsTab.guide.what.title": "What is Web UI Settings",
  "uiSettingsTab.guide.what.body": "Style-level tweaks for the DSH web GUI \u2014 no framework source changes, pure client-side injection (CSS + DOM enhancement) that survives DSH updates; future extensions (themes etc.) all land in this module.",
  "uiSettingsTab.guide.switch.title": "Switches",
  "uiSettingsTab.guide.switch.body": 'The module switch lives under "Config" in the "Memory Evolve Settings" tab (off by default); the per-feature switches live in the "General" sub-tab \u2014 also all off by default, turned on deliberately.',
  "uiSettingsTab.guide.features.title": "Features",
  "uiSettingsTab.guide.features.body": 'Each feature has an independent switch in the "General" page; it takes effect immediately:',
  "uiSettingsTab.guide.features.item1": "Session filter: the left session list shows only active sessions; purely idle ones collapse, one click switches back to all;",
  "uiSettingsTab.guide.features.item2": "Wide conversation: the middle transcript area widens from about half to about 95%, more comfortable for long messages;",
  "uiSettingsTab.guide.features.item3": "Wide bubbles: the user message bubble grows from its 525px cap to about 80% width (pairs best with the wide conversation);",
  "uiSettingsTab.guide.features.item4": "Context warning: the context ring turns yellow above 30% and red above 40% \u2014 a nudge to bookmark or start a fresh session;",
  "uiSettingsTab.guide.features.item5": "Mermaid rendering: mermaid code blocks in messages render into diagrams; on failure they fall back to plain code blocks.",
  // Feature-switch row labels (rendered by the "General" sub-tab).
  "uiSettings.feature.sessionFilter": "Session filter",
  "uiSettings.feature.sessionFilter.hint": "The left session list shows only active sessions (purely idle ones collapse; one click switches back to all); the filter bar appears only while this is on",
  "uiSettings.feature.wideChat": "Wide conversation area",
  "uiSettings.feature.wideChat.hint": "Widen the conversation transcript/input area from roughly half to about 95% of the right pane (aligned with the tabs bar above)",
  "uiSettings.feature.wideBubble": "Wide message bubble",
  "uiSettings.feature.wideBubble.hint": 'Widen the user message bubble from its 525px cap to about 80% of the content column (pairs well with "Wide conversation area")',
  "uiSettings.feature.contextWarn": "Context usage warning",
  "uiSettings.feature.contextWarn.hint": "The context-usage ring beside the input box turns yellow above 30% occupancy and red above 40%; back to its default color below the threshold",
  "uiSettings.feature.mermaidRender": "Mermaid diagram rendering",
  "uiSettings.feature.mermaidRender.hint": "Render mermaid code blocks in messages as diagrams (DSH itself does not render mermaid); the engine loads lazily on first diagram, works on PC and mobile alike, and falls back to the code block on failure",
  // Filter-bar button labels (consumed by session-filter.ts injected DOM).
  "uiSettings.filter.on": "Running only",
  "uiSettings.filter.off": "All",
  "uiSettings.running.label": "{count} running",
  "uiSettings.ungrouped": "Ungrouped",
  // Session bookmarks (independent submodule, bookmarkEnabled off by default):
  "syncTab.label": "Memory Sync",
  "syncTab.loading": "Loading\u2026",
  "syncTab.loadFailed": "Failed to load status: {message}",
  "syncTab.tab.project": "This project",
  "syncTab.tab.global": "Global memory",
  "syncTab.tab.remote": "Shared memory repo",
  "syncTab.section.project": "Project memory (KEY + project log + archive + project todos)",
  "syncTab.section.global": "Global memory (device-level, project-independent)",
  "syncTab.section.remote": "Shared memory repo (device-level config)",
  "syncTab.project.mode.off": "Disabled (local only)",
  "syncTab.project.mode.off.desc": "Project memory stays on this machine: no repo, no entry IDs, no reconciliation with any remote",
  "syncTab.project.mode.main": "Mode A: main code repo (zero config)",
  "syncTab.project.mode.main.desc": "Project memory lives in a dedicated branch of your code repo (never touches your code). **A public code repo means public memory**",
  "syncTab.project.mode.shared": "Mode B: shared memory repo",
  "syncTab.project.mode.shared.desc": "Project memory lives in a dedicated branch of the shared memory repo, fully isolated from your code",
  "syncTab.project.mode.shared.needRemote": 'Shared memory repo is not enabled \u2014 switched to "Shared memory repo", please enable and save the URL first',
  "syncTab.status.title": "Current memory remote",
  "syncTab.status.disabled": "Disabled \u2014 enable sync for this project above to begin",
  "syncTab.status.notInit": "Enabled, but this project is not initialized yet \u2014 pick Mode A or B above to initialize",
  "syncTab.status.remoteKind": "Memory remote: {kind}",
  "syncTab.status.remoteKindMain": "main code repo",
  "syncTab.status.remoteKindShared": "shared memory repo",
  "syncTab.status.remoteKindNone": "not mounted",
  "syncTab.status.originUrl": "Remote URL: {url}",
  "syncTab.status.branch": "Remote branch: {branch}",
  "syncTab.status.counts": "{pending} not pushed \xB7 {behind} behind \xB7 {conflicts} conflicts",
  "syncTab.status.migrate": 'Legacy memory dir found: {dir} \u2014 "Start sync" will migrate it',
  "syncTab.global.title": "Global memory",
  "syncTab.global.uncommitted": "{n} tracks not pushed (uncommitted + unpushed commits)",
  "syncTab.global.trackMemory": "Global memory (MEMORY.md)",
  "syncTab.global.trackUser": "User profile (USER.md)",
  "syncTab.global.trackDaily": "Daily logs (daily/*.md)",
  "syncTab.global.trackTodo": "Todos: life/work/daily (TODOS-*.md)",
  "syncTab.global.hint": "Global memory (user profile / daily logs / todos) belongs to no single project \u2014 all projects share this one set of switches; push always requires your explicit click",
  "syncTab.global.sync": "Fetch & merge",
  "syncTab.global.push": "Push",
  "syncTab.global.notInit": 'Shared memory repo is not enabled \u2014 global memory is unavailable; enable and save the URL on the "Shared memory repo" page first',
  "syncTab.remote.desc": "One shared memory repo for the whole device: project Mode B and global memory (user profile / daily logs / todos) both reference it \u2014 enable and save the URL once.",
  "syncTab.remote.placeholder": "Paste a shared memory repo URL (e.g. ssh://git@.../dsh-memories.git)",
  "syncTab.remote.save": "Enable & save",
  "syncTab.remote.modify": "Modify & save",
  "syncTab.remote.current": "Current shared memory repo: {url}",
  "syncTab.remote.mode.off": "Disabled",
  "syncTab.remote.mode.off.desc": "Project Mode B and global memory unavailable; synced data and the URL are kept",
  "syncTab.remote.mode.on": "Enabled",
  "syncTab.remote.mode.on.desc": "Project Mode B and global memory available; save the repo URL first",
  "syncTab.remote.disable": "Disable shared memory repo",
  "syncTab.remote.switchHint": "Disabling turns off the shared memory repo (project Mode B and global memory become unavailable); synced data and the URL are kept, re-enable anytime.",
  "syncTab.actions.sync": "Fetch & merge",
  "syncTab.actions.push": "Push",
  "syncTab.actions.nothingToSync": "Nothing to sync \u2014 enable this project or a global track first",
  "syncTab.conflicts.title": "Conflicts ({count} \u2014 both devices edited the same entry)",
  "syncTab.conflicts.titleGlobal": "Global {track}: {count} pending conflicts (both devices edited the same entry)",
  "syncTab.conflicts.base": "Base",
  "syncTab.conflicts.ours": "Ours",
  "syncTab.conflicts.theirs": "Theirs",
  "syncTab.conflicts.oursBtn": "Use ours",
  "syncTab.conflicts.theirsBtn": "Use theirs",
  "syncTab.conflicts.bothBtn": "Keep both",
  "syncTab.footnote": "Writing memory stays real-time local (no Git touched); sync batches up. Conflict markers never hit disk; resolving auto-commits.",
  "bookmarkTab.label": "Bookmarks",
  "bookmark.tab.list": "List",
  "bookmark.tab.guide": "Guide",
  "bookmark.list.title": "Session bookmarks",
  "bookmark.list.help": "Click a bookmark to jump to that turn; star \u2606 at each turn tail to bookmark, \u2605 when bookmarked (rename/delete); searchable list; fork from any turn (official mid-turn branch buttons are taken over by Memory Evolve).",
  "bookmark.refresh": "Refresh",
  "bookmark.loading": "Loading\u2026",
  "bookmark.empty": "(No bookmarks yet \u2014 click \u2606 at a turn tail)",
  "bookmark.defaultLabel": "Turn {n}",
  "bookmark.turn": "Turn {n}",
  "bookmark.prompt.create": "Bookmark name (editable):",
  "bookmark.prompt.rename": "New name:",
  "bookmark.confirm.delete": 'Delete bookmark "{label}"?',
  "bookmark.noSession": "Cannot determine the current session (refresh the page and retry)",
  "bookmark.search.placeholder": "Search bookmarks\u2026",
  "bookmark.search.empty": "(No matching bookmarks)",
  "bookmark.star.title.off": "\u2606 Bookmark this turn (Memory Evolve session bookmarks)",
  "bookmark.star.title.on": "\u2605 Bookmarked: {label} (Memory Evolve \u2014 click to rename/delete)",
  "bookmark.menu.rename": "Rename",
  "bookmark.menu.delete": "Delete",
  "bookmark.action.jump": "Jump",
  "bookmark.action.fork": "Fork",
  "bookmark.action.rename": "Rename",
  "bookmark.action.delete": "Delete",
  "bookmark.fork.title": "Fork from this turn (Memory Evolve enhancement)",
  "bookmark.fork.confirm": "Officially you can only fork from the last message. Fork from this turn ({n}) anyway? (Memory Evolve enhancement)",
  "bookmark.fork.working": "Creating fork session\u2026",
  "bookmark.fork.ok": "New session created: {id} (see the session list on the left)",
  "bookmark.jump.hint": "Click to jump to this turn",
  "bookmark.jumping": "Locating\u2026",
  "bookmark.jump.ok": 'Jumped to "{label}"',
  "bookmark.jump.notFound": 'Could not find the message for "{label}" (may be compacted or outside the loaded window)',
  "bookmark.jump.noChat": "Chat tab not found \u2014 cannot jump",
  "bookmark.renamed": "Renamed",
  "bookmark.deleted": "Deleted",
  "bookmark.error": "Failed: {message}",
  "bookmark.guide.what.title": "What are session bookmarks",
  "bookmark.guide.what.body": "Star any completed turn, then jump back to it from the list in one click; you can also fork an official branch session from any turn \u2014 start a new line from a mid-way decision point. Data lives in a plugin sidecar (official session logs are never touched); the official mid-turn branch buttons are taken over by this plugin (a confirm dialog, then the official fork path).",
  "bookmark.guide.star.title": "How to star",
  "bookmark.guide.star.body": 'Every completed turn has a \u2606 button at its tail: click it, name it (default "Turn N") and it is bookmarked; \u2605 means bookmarked \u2014 click again to rename or delete. The small icon does not crowd Copy / Branch.',
  "bookmark.guide.list.title": "List and jump",
  "bookmark.guide.list.body": "This tab lists every bookmark of the current session (label, turn, time, summary). Click to jump: it switches back to the Chat tab and scrolls to that turn; if the target lies outside the loaded history window it fetches older messages first.",
  "bookmark.guide.switch.title": "Switch",
  "bookmark.guide.switch.body": 'Off by default; enable "Session bookmarks" under Memory Evolve Settings \u2192 Config. When off, stars and this tab hide; the sidecar file is kept.',
  "panel.guide.bookmark.title": "Session bookmarks",
  "panel.guide.bookmark.desc": "Star any turn and jump back from the list; fork official branch sessions from any turn (including taking over official mid-turn branch buttons). Independent switch, off by default.",
  "panel.config.bookmarkEnabled": "Session bookmarks",
  "panel.config.bookmarkEnabled.hint": 'Enable session bookmarks: a \u2606 star on each completed turn tail + a Bookmarks tab for the list and jump; fork official branch sessions from any turn (list "Fork" button, or click the official branch button \u2014 mid-turn buttons are taken over with a confirm dialog). Data lives in <memoryDir>/session-bookmarks.json (per-session, keyed by turn seq). **Independent submodule** (off by default; pure UI + host API, no AI tools); when off, stars and the tab hide, the data file is kept.',
  "panel.config.todoEnabled": "Todos",
  "panel.config.todoEnabled.hint": "Enable the dtodo tool, Todos tab, and due reminders. When off, the tab hides immediately and todo writes stop; existing data and the sync track stay intact.",
  // Legacy keys kept for compatibility (old merged memory-tab layout).
  "memoryTab.feature.config": "Config",
  "memoryTab.feature.todoSuggestions": "Todo suggestions",
  "memoryTab.feature.skills": "Skill suggestions",
  "memoryTab.feature.skillBrowser": "Skill manager",
  "memoryTab.feature.todo": "Todos",
  // Memory-tab guide (the "Guide" sub-tab: detailed intro of the memory feature itself).
  "memoryTab.guide.tracks.title": "Five memory tracks: the AI long-term working memory",
  "memoryTab.guide.tracks.body": 'Memory is organized in five tiers by "who should see it"; injection scope narrows by tier and tiers never pollute each other \u2014 what should be injected is auto-injected, the rest is read on demand:',
  "memoryTab.guide.tracks.item1": "User profile (user): who you are \u2014 preferences, habits, communication style. Injected into every session, so you never re-introduce yourself;",
  "memoryTab.guide.tracks.item2": "Long-term memory (memory): global facts \u2014 environment, tools, general conventions. Injected into every session;",
  "memoryTab.guide.tracks.item3": "Key project facts (key): conventions, decisions, architecture, pitfalls of the current project. Injected only into this project sessions, filtered by git branch \u2014 each branch keeps its own conventions;",
  "memoryTab.guide.tracks.item4": "Project log (project): the running record of this project. Never injected; the AI reads it on demand, history is traceable;",
  "memoryTab.guide.tracks.item5": "Daily log (daily): per-day progress notes. Never injected; read on demand \u2014 like a daily work report.",
  "memoryTab.guide.files.title": "File tabs: read the memory files directly",
  "memoryTab.guide.files.body": "This tab previews AGENTS.md (global rules) and every memory file. File tabs are read-only \u2014 edit through the memory tool or via the actions in this tab, to avoid breaking the \xA7-delimited format:",
  "memoryTab.guide.files.item1": "Beauty view: each entry is a card (time / branch / tag badges + content), searchable and filterable; a plain-text view shows the raw text;",
  "memoryTab.guide.files.item2": "The KEY tab lets you manually add long-term project facts (optionally scoped to certain git branches); they are injected next turn after saving;",
  "memoryTab.guide.files.item3": "Every entry can be edited (writes need confirmation), deleted (exact full-entry match, no accidental deletions), archived / restored to the main track.",
  "memoryTab.guide.branch.title": "Git branch awareness: different branches, different conventions",
  "memoryTab.guide.branch.body": "Different branches of the same project can carry completely different conventions; project-level memory tracks the current branch end to end:",
  "memoryTab.guide.branch.item1": 'Key entries can carry a branch-scope marker (no marker = visible on all branches); injection only includes "no marker" + "covers the current branch";',
  "memoryTab.guide.branch.item2": "Log entries are automatically tagged with their source branch ([git branch name]), so cross-branch reviews never mix things up.",
  "memoryTab.guide.maintain.title": "Edit & maintain: day-to-day care of the memory",
  "memoryTab.guide.maintain.body": "All memory maintenance happens right here:",
  "memoryTab.guide.maintain.item1": "Edit the body only \u2014 timestamps / branch / tags are maintained by the program;",
  "memoryTab.guide.maintain.item2": "Delete: exact full-entry matching (long entries that contain others are never accidentally removed); deletion is irreversible;",
  "memoryTab.guide.maintain.item3": "Archive / restore: move low-frequency entries out of the main track (kept for reference, no injection), restore them anytime.",
  "memoryTab.guide.suggestions.title": "Memory suggestions: the AI proposes, you decide",
  "memoryTab.guide.suggestions.body": 'The background review distills "what is worth remembering" into a pending queue \u2014 the AI never writes into the memory on its own:',
  "memoryTab.guide.suggestions.item1": "Approve: optionally edit the text first and pick the target track (long-term memory / user profile / key project facts); it is injected with the next snapshot;",
  "memoryTab.guide.suggestions.item2": "Archive: no injection, kept for reference, restorable; Reject: discard.",
  "memoryTab.guide.confirm.title": "The confirmation system: why your approval is required",
  "memoryTab.guide.confirm.body": "Memory writes genuinely change the AI behavior \u2014 once written they enter the context and affect every later reply. So everything goes through your confirmation first: that is the gate of memory evolution. You are in charge.",
  // Skills-tab guide (the "Guide" sub-tab: detailed intro of the skill feature itself).
  "skillsTab.guide.what.title": "What a skill is: a methodology manual for the AI",
  "skillsTab.guide.what.body": "A skill = a methodology document for the AI (SKILL.md: name + description + steps). It is injected into every session system prompt \u2014 next time the AI meets the same kind of task it follows your process instead of re-inventing it:",
  "skillsTab.guide.what.item1": "The skill library lives at ~/.agents/skills by default (one directory per skill);",
  "skillsTab.guide.what.item2": "DSH also scans project skills, bundled skills and custom directories \u2014 all visible and manageable in this tab.",
  "skillsTab.guide.how.title": "How skills form",
  "skillsTab.guide.how.body": "Methodologies learned the hard way are solidified into skills through two main paths:",
  "skillsTab.guide.how.item1": 'Background review: when the AI notices a recurring pattern it creates a skill, which lands in "skill suggestions" \u2014 after your approval it moves into the library;',
  "skillsTab.guide.how.item2": 'The skill_manage tool: just tell the AI "save this process as a skill" and it creates / updates one;',
  "skillsTab.guide.how.item3": 'Create sparingly: only "recurring, hard-won, reusable" skills \u2014 every skill is injected into every session and affects the context.',
  "skillsTab.guide.pending.title": "Skill suggestions",
  "skillsTab.guide.pending.body": "Review-created skills wait for your confirmation here:",
  "skillsTab.guide.pending.item1": "Approve: moved into the skill library (~/.agents/skills), injected with the system prompt, immediately usable in every session;",
  "skillsTab.guide.pending.item2": "Reject: discard the skill.",
  "skillsTab.guide.manager.title": "Skill manager: browse, edit, custom directories",
  "skillsTab.guide.manager.body": "The full skill manager (three panes: skill list / directory tree / file view-edit):",
  "skillsTab.guide.manager.item1": "All skills are grouped by source (user user-* / custom / bundled / project project-*), searchable and filterable;",
  "skillsTab.guide.manager.item2": "Custom skill directories: add / remove any skill directory (<dir>/<skill>/SKILL.md or <dir>/<skill>.md layout);",
  "skillsTab.guide.manager.item3": "File browsing & editing: directory tree + text view / edit (scoped to skill directories; out-of-bounds, binary and oversized files are rejected);",
  "skillsTab.guide.manager.item4": "Disabled-list and custom directories persist across restarts.",
  "skillsTab.guide.disable.title": "Disable / enable: hide skills you do not want",
  "skillsTab.guide.disable.body": "One click removes a skill from the model skill catalog (the model no longer sees it and the skill tool refuses to load it):",
  "skillsTab.guide.disable.item1": "Re-enable anytime; the choice persists;",
  "skillsTab.guide.disable.item2": "System skills (project source) cannot be disabled by design.",
  "skillsTab.guide.dirs.title": "Custom skill directories",
  "skillsTab.guide.dirs.body": 'Add / remove your own skill directories in "Skill manager" (e.g. ~/.hermes/skills); paths overlapping an existing skill root are rejected; persisted and reloaded after restart.',
  "skillsTab.guide.restraint.title": "Creation discipline: restraint is what makes skills effective",
  "skillsTab.guide.restraint.body": "Skills are injected into every session system prompt and affect context and cache \u2014 create sparingly:",
  "skillsTab.guide.restraint.item1": 'Only create skills for "hard, recurring problems you will meet again";',
  "skillsTab.guide.restraint.item2": "Never create a skill for a one-off or trivial task.",
  // Todos-tab guide (the "Guide" sub-tab: detailed intro of the todo feature itself).
  "todosTab.guide.tracks.title": "Four todo tracks: everything in its place",
  "todosTab.guide.tracks.body": "Todos are filed by target, isomorphic to the memory system:",
  "todosTab.guide.tracks.item1": "Life (life): personal errands;",
  "todosTab.guide.tracks.item2": "Work (work): cross-project business;",
  "todosTab.guide.tracks.item3": "This project (project): todos of the current working directory \u2014 invisible from other directories, isolated by cwd;",
  "todosTab.guide.tracks.item4": "Today (daily): per-day todo files, with past days reviewable (grouped by date).",
  "todosTab.guide.add.title": "How to add",
  "todosTab.guide.add.body": "Two ways, pick either:",
  "todosTab.guide.add.item1": 'Tell the AI "remember / I need to do X" (optionally say work / life / this project / today) and it files the todo into the right track;',
  "todosTab.guide.add.item2": "Add manually in this tab input (quadrant and due date optional).",
  "todosTab.guide.pending.title": "Todo suggestions: the AI cannot assign you work on its own",
  "todosTab.guide.pending.body": "AI-proposed todos enter a pending queue first, effective only after your confirmation:",
  "todosTab.guide.pending.item1": "Approve: written into the target track (a todo stays a todo, never becomes memory);",
  "todosTab.guide.pending.item2": "Archive: kept for reference; Reject: discard.",
  "todosTab.guide.attrs.title": "Status & attributes",
  "todosTab.guide.attrs.body": "Every todo carries full metadata to track:",
  "todosTab.guide.attrs.item1": "Quadrant (important \xD7 urgent), due date, optional category;",
  "todosTab.guide.attrs.item2": "Status: pending / doing / done (completion time stamped) / blocked / cancelled;",
  "todosTab.guide.attrs.item3": "List / board views: list tabs by track with status / quadrant filters; board shows a 2\xD72 quadrant grid; each item can be done / restored, inline-edited, deleted (with confirm).",
  "todosTab.guide.view.title": "Smart view: only what needs attention",
  "todosTab.guide.view.body": "By default only items needing attention are shown (overdue / due today / current project / important-urgent, max 8) to avoid noise:",
  "todosTab.guide.view.item1": 'Past daily todos are read on demand \u2014 open the "past" tab to query history;',
  "todosTab.guide.view.item2": 'Check "show expired" to reveal overdue leftovers (hidden by default).',
  "todosTab.guide.remind.title": "Due reminders: the AI keeps watch for you",
  "todosTab.guide.remind.body": "The AI checks todos at the end of every turn and reminds you of overdue / due items in its reply \u2014 you never have to keep track yourself.",
  "todo.track.life": "Life",
  "todo.track.all": "All",
  "todo.track": "Track",
  "todo.track.work": "Work",
  "todo.track.project": "This project",
  "todo.track.daily": "Today",
  "todo.track.past": "Past",
  "todo.projectHint": "No working directory for this session \u2014 project todos unavailable (life/work/today only).",
  "todo.help": "Four tracks: Life=personal errands; Work=cross-project tasks; This project=the current working directory's todos (invisible from other dirs); Today=today's tasks (one file per day). Past daily todos (earlier days) are not loaded by default \u2014 open the \u201CPast\u201D tab or tick \u201CShow expired\u201D to query history (expired leftovers stay hidden until then). To add: type content, optionally pick a quadrant (important \xD7 urgent) and a due date, then hit Add \u2014 or just tell me \u201Cadd a todo, it's for work/life/this project/today\u201D and I will file it in the right track.",
  "todo.showExpired": "Show expired",
  "todo.pastHint": "Past daily todos are mostly expired leftovers and are hidden by default; tick \u201CShow expired\u201D to view them.",
  "todo.addPlaceholder": "Type a todo (multi-line ok), pick quadrant/due, add\u2026",
  "todo.add": "Add",
  "todo.added": "Todo added",
  "todo.done": "Done",
  "todo.undone": "Restore",
  "todo.edit": "Edit",
  "todo.save": "Save",
  "todo.cancel": "Cancel",
  "todo.updated": "Updated",
  "todo.deleted": "Deleted",
  "todo.deleteConfirm": "Delete this todo? This cannot be undone.\n\n{snippet}",
  "todo.due": "Due",
  "todo.overdue": "Overdue",
  "todo.all": "All",
  "todo.filterStatus": "Status",
  "todo.filterQuadrant": "Quadrant",
  "todo.status.active": "Active",
  "todo.status.pending": "Pending",
  "todo.status.doing": "Doing",
  "todo.status.done": "Done",
  "todo.status.blocked": "Blocked",
  "todo.status.cancelled": "Cancelled",
  "todo.quadrant": "Quadrant",
  "todo.quadrant.none": "Unclassified",
  "todo.quadrant.q1": "Important & urgent",
  "todo.quadrant.q2": "Important, not urgent",
  "todo.quadrant.q3": "Urgent, not important",
  "todo.quadrant.q4": "Neither",
  "todo.empty": "(No todos yet \u2014 add one)",
  // List / Eisenhower board view switch
  "todo.view.mode": "View",
  "todo.view.list": "List",
  "todo.view.board": "Board",
  "todo.board.empty": "No todos in this quadrant",
  "todo.board.cycleStatus": "Click to cycle status",
  "memoryTab.cwd": "Session working directory",
  "memoryTab.loading": "Loading\u2026",
  "memoryTab.warning": "These files are \xA7-delimited structured memory. If you open them with a system tool, edit with caution \u2014 careless changes can break the format and corrupt memory reads.",
  "memoryTab.readonly": "Read-only",
  "memoryTab.open": "Open file",
  "memoryTab.opened": "Opened with the system tool",
  "memoryTab.empty": "(missing or empty)",
  "memoryTab.noCwd": "(no working directory for this session \u2014 project memory unavailable)",
  "memoryTab.truncated": "(content truncated for display)",
  "memoryTab.pagePrev": "Previous",
  "memoryTab.pageNext": "Next",
  "memoryTab.pageInfo": "Page {page}/{total} \xB7 {count} entries",
  "memoryTab.viewPretty": "Pretty view",
  "memoryTab.viewRaw": "Raw text",
  "memoryTab.searchPlaceholder": "Search content, time or tag\u2026",
  "memoryTab.noResults": "No matching entries \u2014 try another keyword.",
  "memoryTab.projectTag": "Project tag",
  "memoryTab.entryCount": "{count} entries",
  "memoryTab.keyAddHelp": "Manually add a durable project fact (convention/decision/architecture/pitfall); it is written to KEY.md and injected into the context from the next turn on.",
  "memoryTab.keyAddPlaceholder": "Type a key project fact, e.g. this project uses pnpm workspaces\u2026",
  "memoryTab.keyAdd": "Save",
  "memoryTab.keyAdded": "Key fact saved \u2014 it will be injected from the next turn",
  "memoryTab.memoryAddPlaceholder": "Type a durable global fact/convention/environment note, e.g. internal Nexus registry\u2026",
  "memoryTab.userAddPlaceholder": "Type a user preference/habit/communication note, e.g. Chinese replies by default\u2026",
  "memoryTab.memoryUserAddHelp": "Manual non-project long-term memory write (global fact / user profile); the date is stamped automatically and it injects globally from the next turn.",
  "memoryTab.memoryAdd": "Save",
  "memoryTab.memoryUserAdded": "Saved \u2014 it will inject globally from the next turn",
  "memoryTab.delete": "Delete",
  "memoryTab.deleteConfirm": "Delete this memory entry? This cannot be undone.\n\n{snippet}",
  "memoryTab.deleted": "Entry deleted",
  "memoryTab.edit": "Edit",
  "memoryTab.save": "Save",
  "memoryTab.cancel": "Cancel",
  "memoryTab.updated": "Entry updated",
  "memoryTab.editHint": "Content only: timestamps and branch tags are program-maintained and cannot be changed; the \xA7 delimiter cannot be typed.",
  "memoryTab.editConfirm": "This entry is injected into the session context (the model's prompt) right after saving. Save anyway?\n\n{snippet}",
  "memoryTab.archive": "Archive",
  "memoryTab.archiveConfirm": "Archive this entry? It leaves the main memory (no longer injected) and can be promoted back any time.\n\n{snippet}",
  "memoryTab.archived": "Archived (no longer injected; can be promoted back)",
  "memoryTab.promote": "Promote to memory",
  "memoryTab.promoted": "Promoted back into the main memory",
  "memoryTab.keyScope": "Branch scope",
  "memoryTab.keyScopeLabel": "Branch",
  "memoryTab.keyScopeAll": "All branches",
  "memoryTab.keyScopeAllHint": "All branches = visible everywhere",
  "memoryTab.keyScopeAllWeight": "(checking it clears branch picks)",
  "memoryTab.keyScopeHint": "Click to change the branch scope",
  "memoryTab.keyScopeSaved": "Branch scope updated",
  "memoryTab.keyScopeSave": "Save",
  "memoryTab.keyScopeCancel": "Cancel",
  "memoryTab.keyBranchInfo": "current branch: {branch} \u2014 only untagged entries or entries covering this branch are injected",
  "memoryTab.gitBranch": "The git branch this record belongs to",
  "memoryTab.dshOnly": "DSH-only",
  "memoryTab.dshOnlyHint": "This entry is injected into DSH sessions only; external executors (COI tasks) skip it \u2014 for DSH-specific discipline/rules/architecture facts",
  "memoryTab.dshOnlyOn": "DSH-only",
  "memoryTab.dshOnlyOff": "Unmark DSH-only",
  "memoryTab.dshOnlySet": "Marked DSH-only (skipped when injecting into external executors)",
  "memoryTab.dshOnlyRemoved": "DSH-only mark removed (visible to external executors)",
  "memoryTab.dshOnlyToggleHint": "Toggle the DSH-only mark: the entry reaches DSH sessions only, external executors (COI) skip it",
  "memoryTab.dshOnlyAdd": "DSH-only (do not inject into external executors)",
  "memoryTab.desc.project": "Project log: auto-recorded per turn; never injected, read on demand by the model.",
  "memoryTab.desc.key": "Key project facts: conventions/decisions/pitfalls, injected into this project's sessions; written when important, addable/deletable manually.",
  "memoryTab.desc.daily": "Daily log: per-day progress records with program-tagged project labels; never injected, read on demand.",
  "memoryTab.desc.user": "User profile: preferences and habits, injected into every session; writes need review + confirmation.",
  "memoryTab.desc.memory": "Long-term memory: global environment/project facts, injected into every session; writes need review + confirmation.",
  "memoryTab.desc.archive-user": "Archived user facts: not good enough for the main track, never injected; can be promoted back or deleted.",
  "memoryTab.desc.archive-memory": "Archived memory facts: not good enough for the main track, never injected; can be promoted back or deleted.",
  "memoryTab.desc.archive-key": "Archived key project facts: not good enough for the main track (or paused from injection), never injected; can be promoted back or deleted.",
  "memoryTab.desc.agents": "Global rules: cross-session user rules (AGENTS.md), injected with the system prompt.",
  "panel.suggestions.title": "Pending memory suggestions",
  "panel.suggestions.empty": "No pending suggestions.",
  "panel.suggestions.help": "Global-track suggestions produced by the background review: approve writes them into the memory files (injected with the snapshot); archive keeps them aside (never injected); reject drops them.",
  "panel.todoSuggestions.title": "Pending todo suggestions",
  "panel.todoSuggestions.empty": "No pending todo suggestions.",
  "panel.todoSuggestions.help": "Todo suggestions from the background review: approve writes into the matching todo track (a todo stays a todo); archive keeps aside; reject drops.",
  "panel.guide.title": "Guide",
  "panel.guide.intro": 'memory-evolve is a "memory & self-evolution" toolkit: it turns conversations into durable memory, todos and skills \u2014 the AI gets to know you better over time and never loses context across sessions. Here is what each module does and how to use it.',
  "panel.guide.memory.title": "Memory read/write (memory tool)",
  "panel.guide.memory.desc": 'Five tracks: global memory, user profile, key project facts (auto-injected and git-branch aware \u2014 only facts relevant to the current branch reach the context), project log, daily log. How to use: just chat \u2014 the AI logs progress every turn; for important facts say "remember: the deploy port is 8080"; when resuming days later ask "check the memory" and it picks up seamlessly.',
  "panel.guide.review.title": "Memory review (self-evolution)",
  "panel.guide.review.desc": "Every N turns (10 by default, configurable) the AI reviews the conversation and distills what is worth remembering into suggestions for your confirmation \u2014 it never writes into the memory on its own. Just approve or reject in the Memory tab queue from time to time.",
  "panel.guide.todo.title": "Todo management (dtodo)",
  "panel.guide.todo.desc": 'Say "remember / I need to do X" and it becomes a structured todo (auto-filed into life / work / project / daily, with important-urgent flags and due dates); the AI reminds you of due items at the end of its replies. AI-proposed todos land in a pending queue first. Manage everything in the Todos tab.',
  "panel.guide.skill.title": "Skill accumulation (skill_manage)",
  "panel.guide.skill.desc": 'Methodologies learned the hard way can be solidified into skills; next time the same kind of task follows the process. Just say "save this process as a skill"; keep creation restrained and high-value. Browse, search and enable / disable skills in the Skills tab.',
  "panel.guide.search.title": "Local file search (memory_evolve_search_local_files)",
  "panel.guide.search.desc": 'When the memory has no answer and you need local material, tell the AI "search the machine for XX" \u2014 by filename (documents only by default, all types on request); "which document mentioned XX" searches file content and returns hits with snippets. Four modes under "Config": filename + content / filename only / content only / off. Off by default \u2014 the tool is invisible to the model until enabled.',
  "panel.guide.coi.title": "COI dispatch (de_coi)",
  "panel.guide.coi.desc": 'Dispatch tasks to external CLI agents (kimi / codex / grok / hermes\u2026): unified scheduling without blocking, live progress, layered sessions with one-click resume, cross-COI chaining, results archived and distilled into memory. Say "dispatch XX to kimi / codex" or use the COI Dispatch tab. Off by default: enable "COI dispatch" under Config.',
  "panel.guide.prompt.title": "Prompt manager",
  "panel.guide.prompt.desc": 'Turn recurring working patterns into prompt assets: pick one and inject \u2014 the model sees it next turn without interrupting the reply; supports one-shot, N turns, or every-M-turns reminders (numbers freely editable, auto-expiring by turn count), stoppable anytime; ad-hoc injection works without creating a prompt first. Off by default: enable "Prompt manager" under Config.',
  "panel.guide.models.title": "Model settings (de_models)",
  "panel.guide.models.desc": 'The "Model settings" tab + de_models tool: a table of DSH providers and models with plugin-side per-model settings (enabled, note, thinking support, allowed / recommended reasoning levels incl. custom levels) \u2014 these settings only affect this plugin (de_models queries and tab display); DSH own model settings stay untouched. Off by default: enable "Model settings" under Config.',
  "panel.guide.advisor.title": "Session review (Advisor)",
  "panel.guide.advisor.desc": `Attach an independent reviewer to every session \u2014 it only observes what you see in the UI (no thinking / tool calls), reviews each turn in real time and nudges you as "user instructions" when needed (info / nit / concern / blocker; info is record-only by default; in the chat flow these appear as collapsed [severity] lines so you can tell them apart). It works as a persistent session \u2014 full context, never truncated; the panel supports starting a fresh reviewer, asking it directly, and four levels of constraints (system prompt / project / session / reviewer-session, most-local wins). Off by default: open the master switch under Config, then enable per session in the floating panel; the reviewer model inherits the session model by default and can be set separately.`,
  "panel.guide.broadcast.title": "Session broadcast (de_broadcast)",
  "panel.guide.broadcast.desc": 'Message passing between DSH sessions: copy your session ID (\u29C9 button in the session header), send it to another session and let its AI use de_broadcast send to reach you \u2014 the receiver snapshot gets a targeted unread notice (visible only to the receiver), the AI reads the full text via list / read, auto-deleted once everyone has read it; very long content is stored to a file. Rooms support multi-member collaboration across working directories; project groups reach a whole directory. Off by default: enable "Session broadcast" under Config.',
  "panel.guide.session.title": "Session search (de_session_search)",
  "panel.guide.session.desc": 'Let the AI search the history of other AI tools (Codex currently) \u2014 "when did we do XX in Codex" just works: keyword hits with message snippets and context windows; scope by cwd, control scale with sort / limit / window; zero resident state \u2014 no index, no cache, read-only live scans. Off by default: enable "Session search" under Config.',
  "panel.guide.sessionOrch.title": "Session orchestration (de_session)",
  "panel.guide.sessionOrch.desc": 'Let the AI create / wake DSH sessions programmatically \u2014 spawn builds a standard session (fully isomorphic to a manual one: system prompt / tools / memory snapshot / persistence, listed on the left and adoptable) that starts running immediately; wake resumes an existing session with a task (queued if busy); status / list report state. Discipline: the AI never bulk-wakes sessions \u2014 you stay in command. Off by default: enable "Session orchestration" under Config; pairs well with broadcast rooms.',
  "panel.guide.uiSettings.title": "Web UI Settings",
  "panel.guide.uiSettings.desc": 'Style-level tweaks for the DSH web GUI (pure client-side injection): independent switches in the "Web UI Settings" tab "General" page \u2014 session filter (left list shows only active), wide conversation area, wide message bubbles, context-usage warning, Mermaid rendering. Off by default.',
  "panel.guide.canvas.title": "Infinite canvas",
  "panel.guide.canvas.desc": 'Collect scattered files / images / audio onto one infinite canvas (the "Canvas" tab) \u2014 board by path / note / search (local path references, no copying), preview in-card, copy a reference string and give it to the AI to fetch by id; the AI can also drop notes via de_canvas (nothing is injected \u2014 it queries on demand). Off by default: enable "Infinite canvas" under Config.',
  "panel.guide.sync.title": "Memory sync (cross-device)",
  "panel.guide.sync.desc": 'Keep project memory consistent across devices \u2014 share the same key facts / logs / archives / project todos between office and home machines. In the "Memory sync" tab enable "sync this project" and click start: by default it uses a dedicated branch of your code repo (zero config); or fill in a shared memory repo \u2014 one repo for all projects (global tracks too). Another machine recognizes the project automatically and pulls to continue. The module switch lives under Config; sync is always triggered by you, and projects with sync off are unaffected.',
  "panel.guide.confirm.title": "The confirmation system (why the AI cannot write directly)",
  "panel.guide.confirm.desc": "AI-proposed memory, todos and skills all enter a pending queue and take effect only after your confirmation. These writes genuinely change AI behavior: memory enters the context, todos are work assigned to you, skills alter the AI capability set \u2014 unchecked writes could canonize mistakes or assign you work unprompted. You are the final gate: the AI proposes, you decide.",
  "panel.guide.best.title": "Tips for the best experience",
  "panel.guide.best.1": 'Session continuity: say "check the memory" and the AI picks up project conventions and progress from the logs \u2014 no need to repeat yourself.',
  "panel.guide.best.2": 'Capture on the fly: say "remember this / follow up on this" and the AI files it automatically; a word days later resumes the thread.',
  "panel.guide.best.3": "Review periodically: glance at the memory / todo suggestion queues and approve or reject \u2014 that is the confirmation loop of memory evolution.",
  "panel.guide.best.4": 'Multi-device sync: work from office and home? Enable "Memory sync" and both machines share the same project memory \u2014 important conclusions never need repeating.',
  "panel.guide.loop": "The loop: chat \u2192 record \u2192 review \u2192 distill \u2192 execute. This mechanism is the AI long-term working memory.",
  "panel.suggestions.approve": "Approve",
  "panel.suggestions.archive": "Archive",
  "panel.suggestions.archiveHint": "Archive: kept out of the injected memory, can be promoted back later",
  "panel.suggestions.editHint": "You may edit the text before approving; the edited text is what gets written.",
  "panel.suggestions.reject": "Reject",
  "panel.suggestions.approveAll": "Approve all",
  "panel.suggestions.rejectAll": "Reject all",
  "panel.suggestions.hits": "Suggested {count}\xD7",
  "panel.suggestions.hitsHint": "This fact resurfaced across several reviews \u2014 worth a careful look",
  "panel.suggestions.target.memory": "Memory",
  "panel.suggestions.target.user": "User profile",
  "panel.suggestions.target.key": "Project key facts",
  "panel.suggestions.targetHint": "Track to write on approve: defaults to the AI-recommended one; re-classify if it fits better (memory/user/key are injected into the prompt immediately)",
  "panel.suggestions.projectHint": "This suggestion comes from the working directory: {path}",
  "panel.suggestions.done": "Done: {text}",
  "panel.archive.title": "Archived memory",
  "panel.archive.empty": "No archived entries.",
  "panel.archive.help": "Archived suggestions are never injected; they stay here for later \u2014 promote them back into the memory files when they matter, or delete them.",
  "panel.archive.promote": "Promote to memory",
  "panel.archive.delete": "Delete",
  "panel.archive.promoted": "Promoted to memory",
  "panel.archive.deleted": "Archived entry deleted",
  "panel.skills.title": "Pending skill suggestions",
  "panel.skills.help": "New skills produced by background review; approving moves them into the skill library (~/.agents/skills) where they are injected into system prompts.",
  "panel.skills.empty": "No pending skill suggestions.",
  "panel.skills.pending": "Pending",
  "panel.skills.approve": "Approve",
  "panel.skills.reject": "Reject",
  "panel.skills.done": "Skill {op}",
  "panel.config.title": "Config",
  "panel.config.help": "Changes apply immediately and persist (overriding the config.yaml entries).",
  "panel.config.reviewEnabled": "Background review",
  "panel.config.reviewEnabled.hint": "Automatically review sessions and harvest experience; when off, the memory/skill tools and the snapshot still work \u2014 only the automatic review stops",
  "panel.config.reviewInterval": "Review interval (turns)",
  "panel.config.reviewInterval.hint": "One automatic review per N user turns",
  "panel.config.skillReviewEnabled": "Skill auto-harvest",
  "panel.config.skillReviewEnabled.hint": "Off (default): new skills from review go to the pending queue and only install when approved; On: review creates skills directly without confirmation (skills are injected into every session \u2014 enable with care)",
  "panel.config.perTurnWriteGuard": "Memory write watchdog",
  "panel.config.perTurnWriteGuard.hint": "Off (default): the root cause is model instruction-following \u2014 strong models do not need it. On: after consecutive turns without a daily/project write, the snapshot pins a catch-up warning (clears once written)",
  "panel.config.writeGuardThreshold": "Watchdog threshold (turns)",
  "panel.config.writeGuardThreshold.hint": "Warn after N consecutive turns without ANY daily/project write (>=1; 2 = tolerates 1 missed turn, warns from the 2nd)",
  "panel.config.perTurnProjectWrites": "Per-turn project writes",
  "panel.config.perTurnProjectWrites.hint": "Require the model to check at the end of every turn and record project-related facts (decisions/progress/pitfalls); when off, project memory is read on demand only. \u26A0\uFE0F Relies on LLM instruction following \u2014 weaker models may not comply",
  "panel.config.perTurnDailyWrites": "Per-turn daily writes",
  "panel.config.perTurnDailyWrites.hint": "Require the model to check at the end of every turn and record the day's progress; when off, the daily log is read on demand only. \u26A0\uFE0F Relies on LLM instruction following \u2014 weaker models may not comply",
  "panel.config.perTurnKeyWrites": "Per-turn key-fact check",
  "panel.config.perTurnKeyWrites.hint": "Require the model to judge at the end of every turn whether an important project fact emerged (long-lived convention/decision/architecture/pitfall); if so, write it to target=key (injected into the context), otherwise skip. When off, key facts are only added manually or read. \u26A0\uFE0F Relies on LLM instruction following",
  "panel.config.keyProgressiveDisclosure": "Key-track progressive disclosure",
  "panel.config.keyProgressiveDisclosure.hint": "Control how key-track memories are injected: auto = full injection for small data, summary injection for large data; off = always full injection (default); on = always summary injection (saves tokens)",
  "panel.config.keyProgressiveDisclosure.auto": "Auto",
  "panel.config.keyProgressiveDisclosure.off": "Off (always full, default)",
  "panel.config.keyProgressiveDisclosure.on": "On (always summary)",
  "panel.config.keyFullInjectThreshold": "Full-injection entry-count threshold",
  "panel.config.keyFullInjectThreshold.hint": "In auto mode, full injection when entry count \u2264 this value (default 3)",
  "panel.config.keyFullInjectCharLimit": "Full-injection character limit",
  "panel.config.keyFullInjectCharLimit.hint": "In auto mode, full injection when total characters \u2264 this value (default 1500)",
  "panel.config.coiEnabled": "COI dispatch",
  "panel.config.coiEnabled.hint": "Enable the de_coi_* tools and the CLI Dispatch tab: unified dispatch of CLI agents (kimi/codex/grok/hermes\u2026). Off by default \u2014 this plugin's core is memory/todos/skills, dispatch is an on-demand add-on; when off, the tools and the tab are completely invisible",
  "panel.config.searchDocsEnabled": "Local file search tool",
  "panel.config.searchDocsEnabled.hint": 'Lets the model search files across all local disks/directories. **Four modes**: all = name + content search; filename only = content/contentQuery parameters are ignored (never reads file contents \u2014 for people who use their own content-search implementation); content only = every call does content matching (query acts as the content keyword); off = the tool is completely invisible to the model. Content search: contentQuery="keyword" answers "which document mentions XX" (rg full-text match, returns hit snippets). Off by default',
  "panel.config.searchDocsMode.all": "All (name + content)",
  "panel.config.searchDocsMode.filename": "Filename only",
  "panel.config.searchDocsMode.content": "Content only",
  "panel.config.searchDocsMode.off": "Off (tool invisible)",
  "panel.config.advisorEnabled": "Session review (Advisor)",
  "panel.config.advisorEnabled.hint": "Master switch for the session-review module. With the switch on, every session still starts OFF \u2014 enable reviewing per session from the panel's session switch (reviews consume extra model calls, turn them on only where needed; enabled sessions keep their choice across refreshes/restarts). With the switch off, reviewing stops and all review UI (header toggle / floating panel) is hidden; turn it back on to restore the module instantly",
  "panel.config.broadcastEnabled": "Session broadcast",
  "panel.config.broadcastEnabled.hint": 'Enable session broadcast (de_broadcast): inter-session messaging \u2014 the "Session broadcast" unread hint in the snapshot (inbox-style rows: id+subject+sender+time) + the de_broadcast tool (send/list/read; read consumes and auto-deletes once all recipients read; >8KB spills to a file; 30-day cleanup) + the broadcast management panel tab. **Independent of COI dispatch** (off by default, can be enabled alone); when off, all of the above are invisible; the persistent "Your session ID" snapshot section is unaffected; the header "\u29C9 Copy session ID" / "\u270E alias" buttons belong to "Session orchestration" (the panel top also has a copy entry)',
  "panel.config.notifyEnabled": "Notifications",
  "panel.config.notifyEnabled.hint": 'Enable the notification module (de_notify): the AI proactively notifies you when a task is done \u2014 the de_notify manual tool (send anytime, no frequency limit; channels include feishu/qq/weixin/wecom/web) + automatic COI completion notify (pick channels via coiNotifyChannels). The web channel delivers to an in-app notification bell at the top-right: persisted + unread badge + a popover showing "which session sent what" + click to jump to that session. Independent module, off by default; IM channels require the matching channel plugin (dsh-feishu etc., missing ones reported honestly), the web channel is built in with zero deps; when off, the tool is not registered, the bell disappears, and COI auto-notify silently skips',
  "notify.title": "Notifications",
  "notify.bellAria": "In-app notifications",
  "notify.empty": "No unread notifications",
  "notify.loading": "Loading\u2026",
  "notify.readAll": "Mark all read",
  "notify.system": "System",
  "notify.jump": "Jump to session",
  "notify.delete": "Delete",
  "notify.viewDetail": "View details",
  "notify.close": "Close",
  "notify.markRead": "Mark read",
  "panel.config.syncEnabled": "Memory sync",
  "panel.config.syncEnabled.hint": '**Module switch**: enables the Memory Sync module \u2014 the Memory Sync tab appears in conversations and /memory_sync works. **Note: this does NOT start syncing any project** \u2014 each project is opted in separately via the "Sync this project" switch in the Memory Sync tab (off by default; never-opted-in projects keep their pure-local state: no Git repo, no entry IDs). Sync moves project memory (KEY + project log + archive + project todos) over Git to one memory remote \u2014 leave the URL empty to use your main code repo by default (dedicated branch, zero config); paste a shared memory repo URL to use one private repo for all projects (global memory, phase 2, can only sync through it). Push always requires your explicit trigger',
  "panel.config.sessionSearchEnabled": "Session search",
  "panel.config.sessionSearchEnabled.hint": "Enable de_session_search: lets the model search historical sessions of other local AI tools (Codex for now: plain JSONL under ~/.codex/sessions and archived_sessions \u2014 rg prefilter keeps it millisecond-fast; DSH sessions not supported yet). Case-insensitive literal matching over user/assistant messages only; supports cwd project filter, relevance/newest/oldest sorting, and limit/window result control. **Independent submodule** (off by default, can be enabled alone \u2014 unrelated to COI dispatch/broadcast); zero resident state: no index, no cache, every call scans read-only in real time and never modifies session files; when off the tool is completely invisible to the model",
  "panel.config.canvasEnabled": "Infinite canvas",
  "panel.config.canvasEnabled.hint": "**Module switch**: enables the Infinite Canvas \u2014 a Canvas tab in conversations + the de_canvas tool (the model can list the board, read nodes by id, and drop notes into the board's center zone). Local path references, single-board with perspective filters (session/project/global + ownership badges), pull-based AI access (board content is never injected into context; query it on demand). **Independent submodule** (off by default): stored at <memoryDir>/canvas/boards.json (whole-board atomic writes + rev optimistic lock to prevent cross-session overwrites); when off the tab and tool are completely invisible, data files are kept",
  "panel.config.sessionEnabled": "Session orchestration",
  "panel.config.sessionEnabled.hint": 'Enable session orchestration (de_session): lets AI **programmatically create/wake DSH sessions** \u2014 spawn creates a standard session (identical to one opened manually: system prompt/tools/memory snapshot/persistence, appears in the left session list and can be taken over), prompt = the full instruction text (role/task freely composed), it starts running immediately; optional cwd / join a broadcast room / model override; wake wakes an existing session (equivalent to sending a message on its behalf \u2014 its AI wakes up and processes it, auto-resumed after process restart); status/list inspect state; the header **"\u29C9 Copy session ID" / "\u270E alias" buttons follow this switch** (session-identity features, previously mis-housed under broadcast). **Independent submodule** (off by default; depends on the DSH agents service, only same-process sessions can be woken; when off the tool is invisible to the model)',
  "panel.config.promptsEnabled": "Prompt manager",
  "panel.config.promptsEnabled.hint": "Enable the Prompts tab: a prompt library (user-written paradigms + built-in examples) plus an injection track (once / N consecutive turns / every M turns \u2014 count and cadence accept any integers; injected content is visible to the model next turn, expires automatically by turn counting, and can be stopped anytime; quick inject works without saving a prompt first, auto-saved to the Temp category). Off by default; when off the snapshot section, event listener and API are fully uninstalled and the tab hides after refresh",
  "panel.config.modelsEnabled": "Model Settings",
  "panel.config.modelsEnabled.hint": `Enable the "Model Settings" tab + de_models tool: a table of DSH providers/models with per-model settings (enabled, note, thinking support, allowed/recommended reasoning levels, custom levels); de_models lets the AI query the available model list. **Off by default** (registering takes a slot in the model tool list; turn it on when needed). \u26A0\uFE0F These settings **only affect this plugin and never modify or affect DSH's own model settings** (DSH side stays as the official "Settings \u2192 Models" says). When off the tab and tool hide and the API refuses access, settings data is kept`,
  "panel.config.uiSettingsEnabled": "Web UI Settings",
  "panel.config.uiSettingsEnabled.hint": 'Enable the "Web UI Settings" module: a filter bar appears above the left session list, showing only active sessions by default (generating / awaiting approval / awaiting answer / subagents running / error / finished-but-unviewed \u2014 purely idle ones collapse away), one click switches back to all; pure client-side styling (CSS + DOM injection, no DSH framework changes); the filter preference is remembered in the browser. **Off by default**; when off, the filter bar and injected styles are fully removed',
  "panel.config.save": "Save config",
  "panel.reveal.title": "Open files",
  "panel.reveal.help": "Open the memory directories and files with your system tools. \u26A0\uFE0F Careless edits can break the \xA7-delimited format and corrupt memory reads \u2014 edit with caution.",
  "panel.reveal.memoryDir": "Memory dir",
  "panel.reveal.memoryFile": "Global memory",
  "panel.reveal.userFile": "User profile",
  "panel.reveal.archiveMemoryFile": "Archived memory",
  "panel.reveal.archiveUserFile": "Archived user",
  "panel.reveal.dailyDir": "Daily log dir",
  "panel.reveal.dailyFile": "Today log",
  "panel.reveal.projectsDir": "Project memory dir",
  "panel.reveal.skillDir": "Skills dir",
  "panel.reveal.agentsFile": "Global rules (AGENTS.md)",
  "panel.config.saved": "Config saved. Refresh the page for newly enabled/disabled modules to take effect",
  "panel.config.failed": "Failed: {message}",
  "panel.loading": "Loading\u2026"
};
var BADGE_POLL_MS = 3e4;
var inject = ["slots", "locale", "conversation", "sessions"];
function apply(ctx) {
  const t = ctx.locale.bind(NS);
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), "memory-evolve: dictionaries");
  ctx.effect(() => {
    if (typeof document === "undefined") return () => {
    };
    const existing = document.querySelector("style[data-memory-evolve-css]");
    if (existing !== null) return () => {
    };
    const tag = document.createElement("style");
    tag.dataset.memoryEvolveCss = "1";
    tag.textContent = styles_default;
    document.head.appendChild(tag);
    return () => {
      tag.remove();
    };
  }, "memory-evolve: stylesheet");
  let tabCancelled = false;
  let memoryBadgeCount = 0;
  let updateBadgeCount = 0;
  let disposeMemoryTab;
  let disposeSettingsTab;
  let disposeSyncTab;
  const registerMemoryTab = () => {
    disposeMemoryTab?.();
    disposeMemoryTab = ctx.slots.inject("conversation.view", () => ctx.slots.register({
      name: "conversation.view",
      id: "memory-files",
      order: 10,
      label: () => memoryBadgeCount > 0 ? t("memoryTab.label.pending", { count: memoryBadgeCount }) : t("memoryTab.label")
    }, (props) => MemoryTabView({ ...props, t })));
  };
  const registerSyncTab = () => {
    disposeSyncTab?.();
    disposeSyncTab = ctx.slots.inject("conversation.view", () => ctx.slots.register({
      name: "conversation.view",
      id: "memory-sync-hub",
      order: 80,
      label: () => t("syncTab.label")
    }, (props) => SyncView({ ...props, t })));
  };
  const registerSettingsTab = () => {
    disposeSettingsTab?.();
    disposeSettingsTab = ctx.slots.inject("conversation.view", () => ctx.slots.register({
      name: "conversation.view",
      id: "settings-hub",
      order: 120,
      label: () => updateBadgeCount > 0 ? t("settingsTab.label.pending") : t("settingsTab.label")
    }, (props) => SettingsTabView({ ...props, t })));
  };
  const pollBadge = () => {
    if (tabCancelled || disposeMemoryTab === void 0) return;
    void fetch("/memory-evolve/api/badge").then((res) => res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))).then((data) => {
      const suggestions = data.suggestions ?? 0;
      const update = data.update ?? 0;
      if (update !== updateBadgeCount) {
        updateBadgeCount = update;
        registerSettingsTab();
      }
      if (suggestions !== memoryBadgeCount) {
        memoryBadgeCount = suggestions;
        registerMemoryTab();
      }
    }).catch(() => {
    });
  };
  void fetch("/memory-evolve/api/config").then((res) => res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))).then((data) => {
    if (!tabCancelled && data.config?.syncEnabled === true && disposeSyncTab === void 0) {
      registerSyncTab();
    }
    if (tabCancelled || data.config?.memoryTabEnabled !== true) return;
    registerMemoryTab();
    registerSettingsTab();
    pollBadge();
    const timer = setInterval(pollBadge, BADGE_POLL_MS);
    ctx.effect(() => () => clearInterval(timer), "memory-evolve: memory tab badge poller");
    const onTabChanged = () => pollBadge();
    window.addEventListener("dsh-memory-evolve:badge-change", onTabChanged);
    ctx.effect(() => () => window.removeEventListener("dsh-memory-evolve:badge-change", onTabChanged), "memory-evolve: memory tab badge listener");
  }).catch(() => {
  });
  ctx.effect(() => () => {
    tabCancelled = true;
    disposeMemoryTab?.();
    disposeSettingsTab?.();
    disposeSyncTab?.();
  }, "memory-evolve: memory tabs");
}
return module.exports; } });
