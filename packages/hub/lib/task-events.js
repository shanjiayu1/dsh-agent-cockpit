/**
 * 跨插件任务语音播报事件总线（同一 Host 进程内）。
 *
 * Hub 在任务真正开始运行 / 提交报告时 emit；dsh-plugin-tts 用同一个
 * Symbol.for('dsh.superHubTaskEvents') 订阅并转成语音播报队列。
 * 事件结构：
 *   { kind: 'task-start', taskId, title, assignmentId, at }
 *   { kind: 'task-report', taskId, title, report, summary, reasonText, reportId, assignmentId, at }
 *
 * 使用 Symbol 全局总线而不是 cordis 事件名，避免跨插件事件名未登记时
 * 被忽略；订阅端不存在时 emit 为空操作，不影响任务命令本身。
 */
const HUB_TASK_EVENTS_KEY = Symbol.for('dsh.superHubTaskEvents')

function taskEventBus() {
  let bus = globalThis[HUB_TASK_EVENTS_KEY]
  if (!bus) {
    const listeners = new Set()
    bus = {
      listeners,
      subscribe(fn) {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
      emit(event) {
        for (const fn of Array.from(listeners)) {
          try { fn(event) } catch { /* 单个订阅者出错不影响其它订阅者 */ }
        }
      }
    }
    globalThis[HUB_TASK_EVENTS_KEY] = bus
  }
  return bus
}

export function emitTaskEvent(event) {
  try {
    taskEventBus().emit(event)
  } catch { /* 播报失败绝不影响任务流程 */ }
}
