import assert from 'node:assert/strict'
import test from 'node:test'

import {
  apply,
  parseProjectionState,
  parseProjectionView,
  projectionDefinition,
  resolveThinkingEnabled,
  viewOf,
} from '../index.js'

const initial = () => projectionDefinition.init({}, 0)

function run(commandId, args, kind = 'success') {
  return [
    {
      type: 'command/run',
      data: { commandId, name: 'zh-thinking', args },
    },
    {
      type: 'command/done',
      data: { commandId, kind },
    },
  ]
}

function applyAll(state, events) {
  return events.reduce((current, event) => projectionDefinition.apply(current, event), state)
}

test('new conversations start unconfigured and off', () => {
  assert.deepEqual(initial(), { enabled: false, configured: false, pending: null })
  assert.deepEqual(viewOf(initial()), { enabled: false, pending: null })
})

test('successful /zh-thinking on commits enabled and configured', () => {
  const pending = projectionDefinition.apply(initial(), {
    type: 'command/run',
    data: { commandId: 'c1', name: 'zh-thinking', args: ' on' },
  })
  assert.deepEqual(pending, {
    enabled: false,
    configured: false,
    pending: { commandId: 'c1', wanted: true },
  })
  assert.deepEqual(viewOf(pending), { enabled: false, pending: true })

  const done = projectionDefinition.apply(pending, {
    type: 'command/done',
    data: { commandId: 'c1', kind: 'success' },
  })
  assert.deepEqual(done, { enabled: true, configured: true, pending: null })
  assert.deepEqual(viewOf(done), { enabled: true, pending: null })
})

test('failed, aborted, status, and unknown commands do not flip the state', () => {
  for (const events of [
    run('c2', ' off', 'error'),
    [
      { type: 'command/run', data: { commandId: 'c3', name: 'zh-thinking', args: ' status' } },
      { type: 'command/done', data: { commandId: 'c3', kind: 'success' } },
    ],
    [
      { type: 'command/run', data: { commandId: 'c4', name: 'zh-thinking', args: ' maybe' } },
      { type: 'command/done', data: { commandId: 'c4', kind: 'error' } },
    ],
  ]) {
    assert.deepEqual(applyAll(initial(), events), initial())
  }
})

test('unrelated commands are ignored and return the same state reference', () => {
  const state = initial()
  const next = projectionDefinition.apply(state, {
    type: 'command/run',
    data: { commandId: 'x', name: 'plan', args: ' off' },
  })
  assert.equal(next, state)
})

test('explicit off after on is remembered', () => {
  let state = applyAll(initial(), run('c1', ' on'))
  assert.equal(state.enabled, true)
  state = applyAll(state, run('c2', ' off'))
  assert.deepEqual(state, { enabled: false, configured: true, pending: null })
  assert.deepEqual(viewOf(state), { enabled: false, pending: null })
})

test('view objects are stable for unchanged state', () => {
  const state = initial()
  assert.equal(viewOf(state), viewOf(state))
})

test('plain schemas accept valid state and reject malformed values', () => {
  assert.deepEqual(parseProjectionState({ enabled: true, configured: true, pending: null }), {
    enabled: true,
    configured: true,
    pending: null,
  })
  assert.throws(() => parseProjectionState({ enabled: 'yes', configured: false, pending: null }), /booleans/)
  assert.throws(() => parseProjectionState({ enabled: true, configured: true, pending: { commandId: '', wanted: true } }), /pending/)
  assert.deepEqual(parseProjectionView({ enabled: true, pending: null }), { enabled: true, pending: null })
  assert.throws(() => parseProjectionView({ enabled: true, pending: 'yes' }), /pending/)
})

test('root session is off until explicitly configured', () => {
  const root = { id: 'root' }
  const states = new Map()
  const stateOf = session => states.get(session.id)
  assert.equal(resolveThinkingEnabled(stateOf, { get: id => id === 'root' ? root : undefined }, root), false)
})

test('subagent inherits nearest enabled ancestor unless it has its own explicit choice', () => {
  const parent = { id: 'parent', header: {} }
  const child = { id: 'child', header: { parentSession: 'parent' } }
  const grandchild = { id: 'grandchild', header: { parentSession: 'child' } }
  const sessions = new Map([[parent.id, parent], [child.id, child], [grandchild.id, grandchild]])
  const states = new Map([
    ['parent', { enabled: true, configured: true, pending: null }],
  ])
  const stateOf = session => states.get(session.id)
  assert.equal(resolveThinkingEnabled(stateOf, sessions, child), true)
  assert.equal(resolveThinkingEnabled(stateOf, sessions, grandchild), true)

  states.set('child', { enabled: false, configured: true, pending: null })
  assert.equal(resolveThinkingEnabled(stateOf, sessions, child), false)
  assert.equal(resolveThinkingEnabled(stateOf, sessions, grandchild), false)
})

test('apply wires two prompt sections, a required runtime context, the command, and per-session gating', async () => {
  const sections = []
  const contexts = []
  const commands = []
  const live = new Map()
  const states = new Map()
  const root = { id: 'root', header: {} }
  const other = { id: 'other', header: {} }
  const child = { id: 'child', header: { parentSession: 'root' } }
  for (const session of [root, other, child]) {
    live.set(session.id, session)
    states.set(session.id, initial())
  }

  const handle = {
    stateOf: session => states.get(session.id),
  }
  const ctx = {
    logger: { info() {}, warn() {} },
    sessionProjections: {
      async register(definition) {
        assert.equal(definition.key, 'zh-thinking-toggle')
        assert.equal(definition.stateVersion, 1)
        return handle
      },
    },
    systemPrompt: {
      section(definition) {
        sections.push(definition)
        return () => {}
      },
      context(definition) {
        contexts.push(definition)
        return () => {}
      },
    },
    get(service) {
      return service === 'sessions' ? live : undefined
    },
    inject(services, callback) {
      assert.deepEqual(services, ['commands'])
      callback({
        commands: {
          register(definition) {
            commands.push(definition)
            return () => {}
          },
        },
      })
    },
  }

  await apply(ctx)
  assert.equal(sections.length, 2)
  assert.equal(contexts.length, 1)
  assert.equal(commands.length, 1)
  const prime = sections.find(section => section.name === 'zh-thinking-toggle:reasoning-language-prime')
  const full = sections.find(section => section.name === 'zh-thinking-toggle:reasoning-language')
  assert.ok(prime)
  assert.ok(full)
  assert.equal(prime.order, -900)
  assert.equal(full.order, 10400)
  assert.equal(full.interpolate, false)
  const runtime = contexts[0]
  assert.equal(runtime.name, 'zh-thinking-toggle:runtime-rule')
  assert.equal(runtime.order, 400)
  assert.equal(runtime.required, true)
  assert.equal(runtime.interpolate, false)
  assert.equal(commands[0].name, 'zh-thinking')
  assert.deepEqual(commands[0].input, { hint: 'on | off | status' })

  const context = session => ({ agent: { session } })
  assert.equal(full.text(context(root)), '')
  assert.equal(prime.text(context(root)), '')
  assert.equal(runtime.text(context(root)), '')
  assert.equal(full.text(context(other)), '')
  assert.equal(runtime.text(context(other)), '')

  const handler = commands[0].handler
  assert.equal(handler({ agent: { session: root }, rawInput: ' status' }).kind, 'success')
  assert.equal(handler({ agent: { session: root }, rawInput: ' maybe' }).kind, 'error')

  assert.equal(handler({ agent: { session: root }, rawInput: ' on' }).kind, 'success')
  let state = projectionDefinition.apply(states.get('root'), {
    type: 'command/run',
    data: { commandId: 'cmd-1', name: 'zh-thinking', args: ' on' },
  })
  states.set('root', state)
  assert.equal(full.text(context(root)), '', 'pending command must not flip the prompt yet')
  state = projectionDefinition.apply(state, {
    type: 'command/done',
    data: { commandId: 'cmd-1', kind: 'success' },
  })
  states.set('root', state)
  assert.match(full.text(context(root)), /中文思考/)
  assert.match(prime.text(context(root)), /中文思考/)
  assert.match(runtime.text(context(root)), /中文思考/)
  assert.equal(full.text(context(other)), '', 'another conversation stays off')
  assert.equal(runtime.text(context(other)), '')
  assert.match(full.text(context(child)), /中文思考/, 'subagent inherits the parent conversation')
  assert.equal(handler({ agent: { session: root }, rawInput: '' }).text.includes('已开启'), true)

  assert.equal(handler({ agent: { session: root }, rawInput: ' off' }).kind, 'success')
  state = projectionDefinition.apply(state, {
    type: 'command/run',
    data: { commandId: 'cmd-2', name: 'zh-thinking', args: ' off' },
  })
  state = projectionDefinition.apply(state, {
    type: 'command/done',
    data: { commandId: 'cmd-2', kind: 'success' },
  })
  states.set('root', state)
  assert.equal(full.text(context(root)), '')
  assert.equal(prime.text(context(root)), '')
  assert.equal(runtime.text(context(root)), '')
  assert.equal(full.text(context(child)), '', 'inherited state follows the parent off again')
  assert.equal(handler({ agent: { session: root }, rawInput: ' status' }).text.includes('已关闭'), true)
})
