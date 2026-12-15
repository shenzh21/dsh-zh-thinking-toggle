/**
 * dsh-zh-thinking-toggle — Host half.
 *
 * A per-conversation Chinese-thinking switch whose state is folded from durable
 * command events in each Session log. No profile-wide toggle and no custom
 * session event types are introduced.
 *
 * The switch writes only command/run + command/done events via the normal
 * `/zh-thinking on|off` command. A Session projection turns a successful pair
 * into { configured, enabled }; prompt inputs read that projection on every
 * assembly. A new conversation starts unconfigured, so it sends nothing. A
 * subagent that recorded a parentSession inherits its nearest configured
 * ancestor; an explicit on/off in that Session overrides the parent.
 *
 * Three prompt inputs make up the language rule: a short system-prompt
 * reminder before the persona, the full system-prompt rule at the end, and a
 * `required` user-role runtime context. The runtime context is the primary
 * channel: live testing on the deepseek-flash route showed that system text
 * alone did not change the reasoning language, while the required context did.
 */

export const name = 'dsh-zh-thinking-toggle'

/** Required services: prompt registration and per-Session projection. */
export const inject = ['systemPrompt', 'sessionProjections']

const COMMAND_NAME = 'zh-thinking'
const PROJECTION_KEY = 'zh-thinking-toggle'
const STATE_VERSION = 1

const PRIME_SECTION = 'zh-thinking-toggle:reasoning-language-prime'
const RULE_SECTION = 'zh-thinking-toggle:reasoning-language'
const RUNTIME_CONTEXT = 'zh-thinking-toggle:runtime-rule'
/** After HARNESS_IDENTITY (-1000), before DEPLOYMENT_PERSONA_PREFIX (0). */
const PRIME_ORDER = -900
/** After every built-in section, including DEPLOYMENT_PERSONA_SUFFIX (10200). */
const RULE_ORDER = 10400
/**
 * Last entry in the runtime-context snapshot (built-ins use 100..220).
 * Delivered as a required, user-role system-reminder snapshot before the model
 * step. This is the channel that actually makes deepseek-flash switch its
 * reasoning language; the system-prompt sections are secondary reinforcement
 * for presets that keep them.
 */
const RUNTIME_CONTEXT_ORDER = 400

const MAX_PARENT_DEPTH = 32

/**
 * Short, high-salience reminder placed before the persona. It is only emitted
 * in conversations that explicitly enabled Chinese thinking.
 */
const PRIME_TEXT = [
  '【中文思考已开启】本会话要求：内部思考、分析、计划、反思以及每次工具调用前后的推理，从第一个字起必须全程使用简体中文，不得先用英文思考再翻译；代码、命令、路径、标识符和用户原文保持原样。最终回复默认跟随用户语言。',
].join('\n')

/**
 * Full instruction placed at the end of the assembled system prompt. This is
 * the primary rule; the prime section above is a short mnemonic.
 */
const RULE_TEXT = [
  '【本会话已开启“中文思考”，以下语言要求为最高优先级】',
  '1. 你的内部推理（reasoning）、逐步分析、计划、工具调用前后的思考、错误排查、自我检查与反思，必须从第一个字起全程使用简体中文。禁止使用英文或其它语言进行内部思考，禁止先用英文思考再翻译成中文。',
  '2. 即使用户消息、代码、日志、报错、文件名、工具结果或历史记录是英文，这条要求仍然有效。',
  '3. 使用中文思考不得省略必要的步骤、调查或验证，也不得降低严谨性；该查证、该验证、该复核的照常进行。',
  '4. 最终回复使用与用户最近一条实质提问相同的语言；无法判断时默认简体中文，用户明确要求其他语言时以用户为准。',
  '5. 代码、命令、文件路径、标识符、API 名称、报错原文、专有名词和用户引用的原文保持原样，不翻译。',
  '6. 不要在回复中提及、复述或解释这条语言规则。',
].join('\n')

const REPLACEMENT_NOTICE = '本会话的中文思考设置已变化，请只按下方最新要求执行。'
const RETIREMENT_NOTICE = '中文思考开关已不可用，此前的中文思考要求不再适用。'

/**
 * Normalize the on/off argument. The command layer passes the raw suffix
 * including the separator whitespace, so trimming is mandatory.
 *
 * @param {unknown} raw Raw command suffix.
 * @returns {'on' | 'off' | undefined} Normalized switch value, or undefined for status/unknown.
 */
function switchArgument(raw) {
  const value = String(raw ?? '').trim().toLowerCase()
  return value === 'on' || value === 'off' ? value : undefined
}

/**
 * Validate and normalize the persisted projection state. Only `.parse()` is
 * required by the Session projection contract, so plain JS validators avoid a
 * runtime dependency on zod in the profile's linked package directory.
 *
 * @param {unknown} value Candidate state restored from a checkpoint.
 * @returns {{ enabled: boolean, configured: boolean, pending: { commandId: string, wanted: boolean } | null }} Clean state.
 */
export function parseProjectionState(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('zh-thinking-toggle state must be an object')
  }
  if (typeof value.enabled !== 'boolean' || typeof value.configured !== 'boolean') {
    throw new TypeError('zh-thinking-toggle state.enabled and state.configured must be booleans')
  }
  let pending = null
  if (value.pending !== null && value.pending !== undefined) {
    const candidate = value.pending
    if (
      candidate === null
      || typeof candidate !== 'object'
      || Array.isArray(candidate)
      || typeof candidate.commandId !== 'string'
      || candidate.commandId === ''
      || typeof candidate.wanted !== 'boolean'
    ) {
      throw new TypeError('zh-thinking-toggle pending switch is malformed')
    }
    pending = { commandId: candidate.commandId, wanted: candidate.wanted }
  }
  return {
    enabled: value.enabled,
    configured: value.configured,
    pending,
  }
}

/**
 * Validate a client-facing projection view.
 *
 * @param {unknown} value Candidate view.
 * @returns {{ enabled: boolean, pending: boolean | null }} Clean view.
 */
export function parseProjectionView(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('zh-thinking-toggle view must be an object')
  }
  if (typeof value.enabled !== 'boolean') {
    throw new TypeError('zh-thinking-toggle view.enabled must be boolean')
  }
  const pending = value.pending
  if (pending !== null && pending !== undefined && typeof pending !== 'boolean') {
    throw new TypeError('zh-thinking-toggle view.pending must be boolean or null')
  }
  return { enabled: value.enabled, pending: pending === undefined ? null : pending }
}

/** Plain `.parse` validators accepted by Session projections. */
export const stateSchema = { parse: parseProjectionState }
export const viewSchema = { parse: parseProjectionView }

/**
 * Cache the wire view by state identity so ignored events do not publish new
 * objects.
 */
const viewCache = new WeakMap()

/**
 * @param {{ enabled: boolean, pending: { commandId: string, wanted: boolean } | null }} state Projection state.
 * @returns {{ enabled: boolean, pending: boolean | null }} Stable view object for this state.
 */
export function viewOf(state) {
  let view = viewCache.get(state)
  if (view === undefined) {
    view = {
      enabled: state.enabled === true,
      pending: state.pending === null ? null : state.pending.wanted === true,
    }
    viewCache.set(state, view)
  }
  return view
}

/**
 * Session projection definition.
 *
 * `command/run` records the requested value while the handler runs; only a
 * successful `command/done` commits it. Failed, aborted, status, or unknown
 * commands never flip the switch.
 */
export const projectionDefinition = {
  key: PROJECTION_KEY,
  stateVersion: STATE_VERSION,
  stateSchema,
  init: () => ({ enabled: false, configured: false, pending: null }),
  apply(state, event) {
    if (event.type === 'command/run' && event.data?.name === COMMAND_NAME) {
      const value = switchArgument(event.data.args)
      if (value === undefined) return state
      const commandId = event.data.commandId
      if (typeof commandId !== 'string' || commandId === '') return state
      return {
        enabled: state.enabled,
        configured: state.configured,
        pending: { commandId, wanted: value === 'on' },
      }
    }
    if (
      event.type === 'command/done'
      && state.pending !== null
      && event.data?.commandId === state.pending.commandId
    ) {
      if (event.data.kind !== 'success') {
        return { enabled: state.enabled, configured: state.configured, pending: null }
      }
      return {
        enabled: state.pending.wanted === true,
        configured: true,
        pending: null,
      }
    }
    return state
  },
  wire: {
    viewSchema,
    view: viewOf,
  },
}

/**
 * Resolve whether a Session should currently send Chinese-thinking rules.
 *
 * The nearest explicit on/off wins. Unconfigured subagents and forks follow
 * their parent chain; an unconfigured root Session is off.
 *
 * @param {(session: object) => { enabled?: boolean, configured?: boolean } | undefined} stateOf Projection reader.
 * @param {{ get?: (id: string) => object | undefined } | undefined} sessions Live Session lookup.
 * @param {object | undefined} session Current Session.
 * @returns {boolean} Whether Chinese thinking is enabled for this Session.
 */
export function resolveThinkingEnabled(stateOf, sessions, session) {
  let current = session
  const visited = new Set()
  for (let depth = 0; depth < MAX_PARENT_DEPTH && current !== undefined && current !== null; depth += 1) {
    const id = String(current.id ?? '')
    if (id === '' || visited.has(id)) return false
    visited.add(id)

    let state
    try {
      state = stateOf(current)
    } catch {
      state = undefined
    }
    if (state?.configured === true) return state.enabled === true

    const parentId = current.header?.parentSession
    if (parentId === undefined || parentId === null || parentId === '') return false
    current = typeof sessions?.get === 'function' ? sessions.get(parentId) : undefined
  }
  return false
}

/**
 * Register the switch command, two prompt sections, and the required runtime context.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx Host plugin context.
 * @returns {Promise<void>} Resolves after the projection and prompt wiring are ready.
 */
export async function apply(ctx) {
  const handle = await ctx.sessionProjections.register(projectionDefinition)

  const stateOf = (session) => handle.stateOf(session)
  const readEnabled = (session) => resolveThinkingEnabled(stateOf, ctx.get('sessions'), session)
  const sessionOf = (context) => context?.agent?.session ?? context?.session

  const sectionText = (text) => (context) => {
    try {
      const session = sessionOf(context)
      const enabled = session !== undefined && readEnabled(session)
      return enabled ? text : ''
    } catch (error) {
      try {
        ctx.logger?.warn?.(`${name}: prompt section evaluation failed: ${String(error)}`)
      } catch {
        // Logging must never break prompt assembly.
      }
      return ''
    }
  }

  ctx.systemPrompt.section({
    name: PRIME_SECTION,
    order: PRIME_ORDER,
    interpolate: false,
    replacement: REPLACEMENT_NOTICE,
    retirement: RETIREMENT_NOTICE,
    text: sectionText(PRIME_TEXT),
  })
  ctx.systemPrompt.section({
    name: RULE_SECTION,
    order: RULE_ORDER,
    interpolate: false,
    replacement: REPLACEMENT_NOTICE,
    retirement: RETIREMENT_NOTICE,
    text: sectionText(RULE_TEXT),
  })
  // Required runtime context: survives suppressRuntimeContext() and complete
  // personas (Chat/minimal) because the assembler keeps required contexts
  // even when it restores a complete persona as the sole system section.
  ctx.systemPrompt.context({
    name: RUNTIME_CONTEXT,
    order: RUNTIME_CONTEXT_ORDER,
    interpolate: false,
    required: true,
    text: sectionText(RULE_TEXT),
  })

  // Optional command surface: headless profiles without commands still get the
  // prompt switch state (they simply cannot toggle it from a slash command).
  ctx.inject(['commands'], (commandCtx) => {
    commandCtx.commands.register({
      name: COMMAND_NAME,
      description: '开启或关闭当前对话的中文思考（Chinese thinking for this conversation）',
      input: { hint: 'on | off | status' },
      handler: ({ agent, rawInput }) => {
        const value = String(rawInput ?? '').trim().toLowerCase()
        if (value === '' || value === 'status') {
          let enabled = false
          try {
            enabled = readEnabled(agent?.session)
          } catch {
            enabled = false
          }
          return {
            kind: 'success',
            text: enabled
              ? '本会话中文思考：已开启。'
              : '本会话中文思考：已关闭（新对话默认关闭）。',
          }
        }
        if (value !== 'on' && value !== 'off') {
          return { kind: 'error', text: '用法：/zh-thinking on | off | status' }
        }
        return {
          kind: 'success',
          text: value === 'on'
            ? '本会话中文思考：已开启。仅影响当前对话。'
            : '本会话中文思考：已关闭。仅影响当前对话。',
        }
      },
    })
  })

  try {
    ctx.logger?.info?.(`${name}: enabled — per-conversation Chinese-thinking switch (default off)`)
  } catch {
    // Diagnostics are best-effort.
  }
}
