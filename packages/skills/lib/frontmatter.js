/**
 * 极简 YAML frontmatter 解析：只认技能真正用到的几个字段。
 *
 * 支持：
 *   name: foo
 *   description: "带引号的值"
 *   description: >            ← 折叠块，后续缩进行拼成一行
 *   disable-model-invocation: true
 *
 * 不引第三方 YAML 库，避免插件依赖链和宿主版本冲突。
 */

const FENCE = /^---\r?\n/

/** 把 "true"/"false"/"yes"/"no"/1/0 解析成布尔；无法识别返回 undefined。 */
function toBool(value) {
  if (typeof value === 'boolean') return value
  if (value === 1 || value === '1') return true
  if (value === 0 || value === '0') return false
  if (typeof value !== 'string') return undefined
  switch (value.trim().toLowerCase()) {
    case 'true':
    case 'yes':
    case 'on':
      return true
    case 'false':
    case 'no':
    case 'off':
      return false
    default:
      return undefined
  }
}

function unquote(value) {
  const text = String(value).trim()
  if (text.length >= 2) {
    const first = text[0]
    const last = text[text.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return text.slice(1, -1)
    }
  }
  return text
}

/**
 * 解析 SKILL.md。
 * @param {string} raw 文件全文
 * @returns {{name: string, description: string, whenToUse?: string, invocation: {modelInvocable: boolean, userInvocable: boolean}, body: string} | undefined}
 */
export function parseSkillMarkdown(raw) {
  if (typeof raw !== 'string') return undefined

  // 去掉 BOM
  let text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
  if (!FENCE.test(text)) return undefined

  const afterFence = text.indexOf('\n')
  if (afterFence < 0) return undefined

  // 找结束围栏
  const rest = text.slice(afterFence + 1)
  const lines = rest.split(/\r?\n/)
  let endIndex = -1
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].replace(/\r$/, '') === '---') {
      endIndex = index
      break
    }
  }
  if (endIndex < 0) return undefined

  const headerLines = lines.slice(0, endIndex)
  const body = lines.slice(endIndex + 1).join('\n').trim()

  const data = Object.create(null)
  for (let index = 0; index < headerLines.length; index += 1) {
    const line = headerLines[index]
    const matched = /^([A-Za-z_-]+):\s*(.*)$/.exec(line)
    if (!matched) continue
    const key = matched[1]
    let value = matched[2].trim()

    // 折叠 / 字面块：把后续缩进行接起来
    if (value === '>' || value === '|' || value === '>-' || value === '|-') {
      const block = []
      while (index + 1 < headerLines.length && /^\s+\S/.test(headerLines[index + 1])) {
        index += 1
        block.push(headerLines[index].trim())
      }
      value = block.join(' ').trim()
    } else {
      value = unquote(value)
    }
    data[key] = value
  }

  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const description = typeof data.description === 'string' ? data.description.trim() : ''
  if (name === '' || description === '') return undefined

  const disableModelInvocation = toBool(data['disable-model-invocation'])
  const userInvocable = toBool(data['user-invocable'])

  const whenToUseRaw = typeof data.whenToUse === 'string' ? data.whenToUse.trim() : ''

  return {
    name,
    description,
    ...(whenToUseRaw !== '' ? { whenToUse: whenToUseRaw } : {}),
    invocation: {
      modelInvocable: disableModelInvocation !== true,
      userInvocable: userInvocable !== false,
    },
    body,
  }
}
