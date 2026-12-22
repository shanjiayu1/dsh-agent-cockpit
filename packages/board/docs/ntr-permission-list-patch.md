# dsh-ntr 本地补丁：permission/list 只读端点

## 为什么要改

工作台（dsh-my-taskboard）的「待处理」页签原来读不到 **ACP（NTR 模式）** 的待确认。

根因不是工作台漏读，而是 dsh-ntr 把这类请求存在**自己的前端 state** 里，靠
`permission/request` 事件维护：

- 宿主只把原生提问 / 权限登记进 `uiSessionSvc.sessionStatus`，工作台读的是那里；
- dsh-ntr 那批 ask 不在其中，工作台是另一个插件，收不到 ntr 的事件帧；
- ntr 的 RPC 只有「作答」（`permission/respond`），**没有任何「列出待确认」的接口**；
- 更麻烦的是 `/acp`-RPC 那类请求**没有 `dshSessionId`**。ntr 源码原话：

  > an `/acp`-RPC ask has no conversation, so its card lives on the settings page

  所以用户看到的现象是「只在 DSH 设置 → NTR 页面能看到」。

好消息：宿主侧一直有一本 `PermissionLedger` 账本（`src/impl/pending-request.ts`），
里面 `pendingViews()` 就能列出全部待确认，只是没暴露成 RPC。

## 改了什么

四处，`src/` 与 `lib/` 都改（`lib/` 是运行时实际加载的）：

| 文件 | 改动 |
|---|---|
| `src/impl/pending-request.ts` | 无需改（`pendingViews()` 本来就有） |
| `src/bridge/agent-bridge.ts` | 加 `pendingPermissionViews()` / `pendingElicitationViews()`，读自己那本账本 |
| `src/bridge/bridge-registry-service.ts` | 加同名方法，遍历所有 bridge 并附上 `agentId` |
| `src/bridge/manager.ts` | 转发到 registry |
| `src/impl/dispatch.ts` | 加 `case 'permission/list'`，并给 `AcpManager` 接口补两个可选方法声明 |

端点契约：

```
POST /acp/permission/list  {}
→ { ok: true, value: {
      permissions: [{ requestId, sessionId, agentId, dshSessionId?, toolName,
                      reason?, options, timeoutMode, deadlineAt?, askKind?, questions? }],
      elicitations: [{ requestId, sessionId, agentId, dshSessionId?, title?, message?, ... }]
  } }
```

`agentId` 必须带：单看一条 ask 不知道它挂在哪个子进程上，作答要路由回同一个。

## 工作台侧

`client.js` 里 `fetchAcpPending()` 每 8 秒拉一次（只在工作台开着时），结果并进
「待处理」页签的计数与列表。没绑对话（`dshSessionId` 为空）的条目会明确提示
「只能在 DSH 设置 → NTR 页面作答」，不假装能点进去。

老版本 ntr 没有这个端点时静默跳过，不报错。

## 升级 dsh-ntr 会丢

`node_modules` 里的改动会被 `dsh plugin add/install` 覆盖。升级后如果工作台的
ACP 待确认又变回 0，照上表重打一遍即可（`lib/` 是编译产物，改的时候注意：

- `agent-bridge.js` 里 `elicitations` 字段在 `isAnswering` 之后声明，
  新方法必须放在 `elicitations` **之后**，否则引用未初始化的字段；
- `lib/` 是去掉类型注解的 JS，不用写 `: Type`。

改完 `node --check` 四个文件，再用 `dispatchRpc(fakeManager, 'permission/list', {})`
跑一遍确认返回结构。

## 上游建议

这个端点本身对任何「第二个客户端要展示待确认」的场景都有用，值得提给 dsh-ntr 上游。
