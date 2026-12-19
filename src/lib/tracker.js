const ACTIVE = new Set(['working', 'waiting'])
const MAX_SESSIONS = 30

// Follows the sessions sent from here and reports when one needs the user.
class SessionTracker {
  constructor({ sessions, list, save, onChange, onAttention, interval = 10000 }) {
    Object.assign(this, { sessions, list, save, onChange, onAttention, interval })
    this.timer = null
    this.schedule()
  }

  add(session) {
    this.update([{ ...session, state: 'working', startedAt: Date.now() }, ...this.sessions])
    this.schedule()
  }

  remove(id) {
    this.update(this.sessions.filter((session) => session.id !== id))
  }

  update(sessions) {
    this.sessions = sessions.slice(0, MAX_SESSIONS)
    this.save(this.sessions)
    this.onChange(this.sessions)
  }

  async refresh() {
    if (!this.sessions.length) return
    const asked = new Set(this.sessions.map((session) => session.id))
    const current = await this.list()
    const attention = []
    const next = []
    for (const session of this.sessions) {
      const found = current.get(session.id)
      // Sessions added while Claude was answering aren't in the answer yet.
      if (!found && asked.has(session.id)) continue
      const state = found?.state ?? session.state
      const changed = { ...session, state }
      next.push(changed)
      if (state !== session.state && ['waiting', 'done', 'failed'].includes(state)) attention.push(changed)
    }
    if (JSON.stringify(next) !== JSON.stringify(this.sessions)) this.update(next)
    attention.forEach(this.onAttention)
    this.schedule()
  }

  schedule() {
    clearTimeout(this.timer)
    if (!this.sessions.some((session) => ACTIVE.has(session.state))) return
    this.timer = setTimeout(async () => {
      try {
        await this.refresh()
      } catch (error) {
        console.error('sessions', error)
        this.schedule()
      }
    }, this.interval)
  }

  stop() {
    clearTimeout(this.timer)
  }
}

module.exports = { SessionTracker }
