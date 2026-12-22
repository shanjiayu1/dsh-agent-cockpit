/** 命令接口统一错误；HTTP 层按 status 映射，details 只携带调用方需要的当前状态。 */
export class HubError extends Error {
  /**
   * @param {string} code 稳定错误码，供看板与适配器分支处理。
   * @param {number} status HTTP 状态码。
   * @param {string} message 面向人的说明。
   * @param {Record<string, unknown>} [details] 当前 revision / state / 租约持有者等。
   */
  constructor(code, status, message, details = {}) {
    super(message)
    this.name = 'HubError'
    this.code = code
    this.status = status
    this.details = details
  }
}
