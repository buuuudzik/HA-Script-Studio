export const defaultTrafficLimits = Object.freeze({
  eventThrottleMs: 250,
  commandThrottleMs: 250,
  maxCommandsPerMinute: 60,
})

export function createTrafficLimits(now = () => performance.now()) {
  const events = new Map()
  const commands = new Map()
  const writes = new Map()

  function throttleEvent(id, gap, task, send) {
    if (!gap) {
      send(task)
      return
    }
    let state = events.get(id)
    if (!state) {
      state = {next: -Infinity, timer: undefined, latest: undefined}
      events.set(id, state)
    }
    if (state.timer === undefined && now() >= state.next) {
      state.next = now() + gap
      send(task)
      return
    }
    state.latest = task
    if (state.timer !== undefined) return
    function deliver() {
      const remaining = state.next - now()
      if (remaining > 0) {
        state.timer = setTimeout(deliver, Math.ceil(remaining))
        return
      }
      state.timer = undefined
      const latest = state.latest
      state.latest = undefined
      state.next = now() + gap
      send(latest)
    }
    state.timer = setTimeout(deliver, Math.max(1, Math.ceil(state.next - now())))
  }

  return {
    throttleEvent,
    eventStarted(id, gap) {
      const state = events.get(id)
      if (state) state.next = Math.max(state.next, now() + gap)
    },
    allowCommand(id, gap) {
      const time = now()
      if (time < (commands.get(id) ?? -Infinity) + gap) return false
      commands.set(id, time)
      return true
    },
    allowWrite(id, limit) {
      const time = now()
      const cutoff = time - 60000
      let window = writes.get(id)
      if (!window) writes.set(id, window = {times: [], start: 0})
      while (window.start < window.times.length && window.times[window.start] <= cutoff) window.start++
      if (window.times.length - window.start >= limit) return false
      if (window.start >= 600 || window.start === window.times.length) {
        window.times = window.times.slice(window.start)
        window.start = 0
      }
      window.times.push(time)
      return true
    },
    cancelTriggers(id) {
      clearTimeout(events.get(id)?.timer)
      events.delete(id)
      commands.delete(id)
    },
    retain(ids) {
      for (const id of writes.keys()) if (!ids.has(id)) writes.delete(id)
    },
    stop() {
      for (const state of events.values()) clearTimeout(state.timer)
      events.clear()
      commands.clear()
    },
  }
}
