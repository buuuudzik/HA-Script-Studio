export const defaultCommandSettings = Object.freeze({gapMs: 250, maxPending: 64, expectedValueMs: 2000})
export const defaultCommandPolicy = Object.freeze({maxCommands: 20, commandOverflow: 'reject'})

export function validCommandSettings(settings) {
  return settings && Number.isInteger(settings.gapMs) && settings.gapMs >= 25 && settings.gapMs <= 60000 &&
    Number.isInteger(settings.maxPending) && settings.maxPending >= 1 && settings.maxPending <= 200 &&
    (settings.expectedValueMs === undefined || (Number.isInteger(settings.expectedValueMs) &&
      settings.expectedValueMs >= 0 && settings.expectedValueMs <= 60000))
}

export function createCommandQueue(settings) {
  const pending = []
  let current
  let timer
  let completedAt = -Infinity
  let closed = false

  function pump() {
    clearTimeout(timer)
    timer = undefined
    if (closed || current || !pending.length) return
    const wait = completedAt + settings.gapMs - performance.now()
    if (wait > 0) {
      timer = setTimeout(pump, Math.ceil(wait))
      return
    }
    const item = pending.shift()
    item.signal?.removeEventListener('abort', item.abort)
    current = Promise.resolve().then(item.operation).then(item.resolve, item.reject).finally(() => {
      completedAt = performance.now()
      current = undefined
      pump()
    })
  }

  function cancelPending() {
    for (const item of pending.splice(0)) {
      item.signal?.removeEventListener('abort', item.abort)
      item.reject(new Error('Kolejka komend została zatrzymana.'))
    }
    clearTimeout(timer)
  }

  return {
    status() {
      return {settings, pending: pending.length, busy: Boolean(current)}
    },
    configure(next) {
      settings = next
      pump()
    },
    enqueue(operation, signal) {
      if (closed) return Promise.reject(new Error('Kolejka komend jest zamknięta.'))
      if (signal?.aborted) return Promise.reject(signal.reason)
      if (pending.length >= settings.maxPending) {
        return Promise.reject(new Error('Kolejka komend Home Assistant jest pełna.'))
      }
      return new Promise((resolve, reject) => {
        const item = {operation, resolve, reject, signal, abort() {
          const index = pending.indexOf(item)
          if (index < 0) return
          pending.splice(index, 1)
          reject(signal.reason)
          pump()
        }}
        signal?.addEventListener('abort', item.abort, {once: true})
        pending.push(item)
        pump()
      })
    },
    cancelPending,
    async stop() {
      closed = true
      cancelPending()
      await current
    },
  }
}
