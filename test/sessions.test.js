const assert = require('node:assert/strict')
const { test } = require('node:test')
const { claudeError, parseSessions, sessionName } = require('../src/lib/sessions')
const { SessionTracker } = require('../src/lib/tracker')

test('session states are read from the claude command, whatever is printed first', () => {
  const list = [
    { kind: 'interactive', sessionId: 'x', status: 'busy' },
    { id: 'a', kind: 'background', sessionId: 'a-1', pid: 1, status: 'waiting', state: 'blocked', waitingFor: 'permission prompt' },
    { id: 'b', kind: 'background', sessionId: 'b-1', pid: 2, status: 'idle', state: 'done' },
    { id: 'c', kind: 'background', sessionId: 'c-1', state: 'stopped' }
  ]
  const sessions = parseSessions(`Welcome [user]\n${JSON.stringify(list, null, 2)}\n`)
  assert.deepEqual(Object.fromEntries(sessions), {
    a: { state: 'waiting', sessionId: 'a-1', live: true },
    b: { state: 'done', sessionId: 'b-1', live: true },
    c: { state: 'stopped', sessionId: 'c-1', live: false }
  })
  assert.equal(parseSessions('[]').size, 0)
})

test('problems from the claude command are explained', () => {
  assert.equal(claudeError('Workspace not trusted. Run `claude` in C:\\x once').needsTrust, true)
  assert.match(claudeError('Not logged in · Please run /login').message, /claude auth login/)
  assert.equal(claudeError('\n  Something else\nmore').message, 'Claude: Something else')
})

test('a session is named after the first line of its prompt', () => {
  assert.equal(sessionName('  Tee katsaus \nlisää'), 'Tee katsaus')
  assert.equal(sessionName('x'.repeat(80)).length, 60)
})

test('the tracker reports each change that needs the user once', async (t) => {
  let current = new Map()
  const attention = []
  let saved
  const tracker = new SessionTracker({
    sessions: [],
    list: async () => current,
    save: (sessions) => (saved = sessions),
    onChange: () => {},
    onAttention: (session) => attention.push(`${session.id} ${session.state}`),
    interval: 1e6,
    grace: 0
  })
  t.after(() => tracker.stop())
  tracker.add({ id: 'a', name: 'A', workspace: 'w' })
  tracker.add({ id: 'b', name: 'B', workspace: 'w' })
  current = new Map([['a', { state: 'working' }], ['b', { state: 'waiting' }]])
  await tracker.refresh()
  await tracker.refresh()
  assert.deepEqual(attention, ['b waiting'])
  current = new Map([['a', { state: 'done' }], ['b', { state: 'working' }]])
  await tracker.refresh()
  assert.deepEqual(attention, ['b waiting', 'a done'])
  current = new Map([['a', { state: 'done' }]])
  await tracker.refresh()
  assert.deepEqual(saved.map((session) => session.id), ['a'])
})

test('a session sent during a refresh is kept', async (t) => {
  let answer
  const tracker = new SessionTracker({
    sessions: [{ id: 'a', state: 'working' }],
    list: () => new Promise((resolve) => (answer = resolve)),
    save: () => {},
    onChange: () => {},
    onAttention: () => {},
    interval: 1e6
  })
  t.after(() => tracker.stop())
  const refresh = tracker.refresh()
  tracker.add({ id: 'b' })
  answer(new Map([['a', { state: 'working' }]]))
  await refresh
  assert.deepEqual(tracker.sessions.map((session) => session.id), ['b', 'a'])
})

test('a session that was just sent stays until the claude command lists it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const tracker = new SessionTracker({
    sessions: [],
    list: async () => new Map(),
    save: () => {},
    onChange: () => {},
    onAttention: () => {},
    interval: 1e6
  })
  t.after(() => tracker.stop())
  tracker.add({ id: 'a' })
  await tracker.refresh()
  assert.equal(tracker.sessions.length, 1)
  t.mock.timers.tick(30000)
  await tracker.refresh()
  assert.equal(tracker.sessions.length, 0)
})

test('sessions that only wait for the user are checked less often', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const checksIn = (state, time) => {
    let checks = 0
    const tracker = new SessionTracker({
      sessions: [{ id: 'a', state }],
      list: () => {
        checks++
        return new Promise(() => {})
      },
      save: () => {},
      onChange: () => {},
      onAttention: () => {}
    })
    t.mock.timers.tick(time)
    tracker.stop()
    return checks
  }
  assert.equal(checksIn('working', 10000), 1)
  assert.equal(checksIn('waiting', 59000), 0)
  assert.equal(checksIn('waiting', 60000), 1)
  assert.equal(checksIn('done', 60000), 0)
})
