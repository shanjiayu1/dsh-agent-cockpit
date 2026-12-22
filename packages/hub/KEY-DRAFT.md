[2026-11-17] [summary:任务状态机 11 态；done 只由 verify(pass) 或 settleTask 产生，看板「完成」列多数是 cancelled]
任务状态机 11 态（lib/ledger.js TASK_STATES）：blocked/todo/queued/running/idle/review/waiting/failed/done/dropped/cancelled。进入 done 只有两条路：① verifyTask(decision='pass')，review 直接过、running/idle 需 fromActive:true；② settleTask 的 force_done。
拖进看板「完成」列时 moveToColumn 分流：review/running/idle → verify(pass)；todo/queued/blocked/failed/waiting → settleTask（只写 force_done，不产生 verify 事件）。
⚠️ 三列看板（legacy3）把 done/cancelled/dropped 都投影到「完成」列——「卡在完成列」≠「验收通过」；点 × 删除产生的是 cancelled。
§
[2026-11-17] [summary:自动提炼需四条件全满足；去重键是 (task_id, requirement_version)，done 后点「重试」不重跑]
自动提炼（lib/experience.js collect）需同时满足：① task_events 有 kind='verify' 且 payload.decision='pass'；② 任务 state='done'；③ meta.experience_auto=1；④ 工作区已在 workspace_nodes 登记 → enqueue(trigger='accepted-task')。
去重键 (task_id, requirement_version)：enqueue 命中旧记录时只有 state='failed' 且 trigger='manual' 才重置为 queued，state='done' 直接原样返回、不重跑——此时点「重试提炼」界面毫无变化，容易误判按钮失效。
产出还要过三关：来源摘录可核实、目标工作区在 ancestors 链内、与目标 KEY 去重。
§
[2026-11-17] [summary:模型调用失败以 finish(kind=error) 收尾不抛异常，漏检会把线路故障误报成 EMPTY_OUTPUT]
llm.call.stream() 失败时不抛异常，而是以 {type:'finish',reason:{kind:'error',failure:{code,message}}} 收尾。不检查这个 chunk 就会把 MISSING_CREDENTIAL / ACCOUNT_QUOTA 等全部误报成 EMPTY_OUTPUT。
本机线路实测：trae/deepseek-v4.1-flash 唯一可用；deepseek-official 无 key；deepseek-account 余额不足；doubao 无该模型名。
诊断：POST /dsh-super-hub/api/v1/diagnostics/llm-probe {text,provider,model}。
§
[2026-11-17] [summary:提炼校验两条硬约束——分段符必须替换不能吞、摘录超长先核实再截断]
① 分段符（U+00A7）是 KEY.md 的条目分隔符，正文含它必截断记忆。校验分两条路且不能合并：模型生成走 cleanGenerated 把它替换成「分段符」三字；用户手改走 clean 直接抛 VALIDATION 400（防注入安全闸，有单测守护，不能吞）。
② 摘录超长不应失败（模型实测 346/312 字 vs 300 上限）：先 flat 归一化核实、再截断，不要先截断后核实。
§
[2026-11-17] [summary:openHubDb() 缺省是 :memory: 会静默拿空库；output 空串的 JSON 聚合必须加 json_valid 守卫]
中枢库在 ~/.dsh/dsh-super-hub/hub.sqlite（WAL，node:sqlite DatabaseSync 同步 API）。lib/db.js 导出 openHubDb(file)，**缺省参数是 ':memory:'**——漏传路径会静默拿到空内存库，表现为「查询正常但永远 0 行」。
experience_jobs.output 是 TEXT NOT NULL DEFAULT ''，空串不是合法 JSON：所有 json_array_length / json_extract 必须包在 CASE WHEN json_valid(j.output) THEN ... ELSE 0 END 里。
直接请求中枢 API 会 401（desktop carrier 鉴权），验路由要用离线 fake webServer.register + fake req/res 跑 installApi。
§
[2026-11-17] [summary:相似度判定是 2-gram 字符重合率 ≥0.32，中文短文本严重虚高，是「发现相近条目」误报源]
comparison(content,text) 把目标 KEY.md 按分段符切条，用 2-gram 字符对重合率 common/min(a,b) ≥ 0.32 判定「相近」，最多取 5 条。命中则提案卡显示「发现相近条目，请核对是否存在冲突」，review 时抛 POSSIBLE_CONFLICT 409 拦截，除非显式传 confirmRelated=true。
缺陷：纯字符统计无语义，短文本虚高严重（「完全不相干甲」vs「完全不相干乙」= 80%）。中文 2-gram 只认字符对，共享「的/用/文」等高频字即可越线——实测「读 DSH 会话记录」vs「用户名含中文导致 Python 失败」= 31.5%，属误报。
判定时机：list() 每次调用重算，review() 保存时再算一次，不信任前端结果。
§
[2026-11-17] [summary:project/daily 轨故意不注入上下文（保前缀缓存），只有 KEY 轨自动注入；目录由中枢 workspaces.json 单一权威投影]
注入策略（dsh-personal-memory renderSnapshot）：memory / user / key 三轨每次注入；project（MEMORY.md）与 daily **故意不注入**——每轮都变会追加 tail 快照、破坏 LLM 前缀缓存。代价：项目日志只在主动调 memory list 时可见，「每轮写入」是硬职责、「读取」是软约束；长期结论只写 MEMORY.md 下次会话不会知道，必须进 KEY.md 才自动注入。
目录映射：~/.dsh/memories/projects/<12位hex>/{MEMORY.md,KEY.md}，hex 来自 ~/.dsh/dsh-super-hub/workspaces.json 的 memoryDirName（中枢唯一权威），dsh-personal-memory 只读投影（注释明写 never write a second hierarchy）。未同步项目回退 sha1(cwd).slice(0,12)，故存在接管前遗留孤儿目录。目录惰性创建：15 个注册节点只有 5 个有 MEMORY.md、1 个有 KEY.md。
提炼面板「保存到」下拉 = 来源工作区 + parent_id 祖先链（祖先标「（母级）」，顶层工作区无此选项）；证据只含 requirement/assignment_reports/MEMORY.md/handoff，母级 KEY 仅用于对比、不能当证据。