import {Worker} from 'node:worker_threads'

export const defaultEngineSettings = {heapMb: 64, cacheMb: 4}

export function validEngineSettings({heapMb, cacheMb} = {}) {
  return Number.isInteger(heapMb) && heapMb >= 32 && heapMb <= 512 &&
    Number.isInteger(cacheMb) && cacheMb >= 0 && cacheMb <= 32
}

export function createEngine() {
  let worker
  let revision
  let sequence = 0
  let stats = null
  let lastRun = null
  let busy = false
  let sendState

  function prewarm(settings) {
    if (worker) return worker
    const current = new Worker(new URL('./worker.mjs', import.meta.url), {
      env: {},
      resourceLimits: {maxOldGenerationSizeMb: settings.heapMb},
      workerData: {cacheMb: settings.cacheMb},
    })
    worker = current
    revision = undefined
    current.on('error', error => {
      if (worker === current) console.error('Silnik skryptów: ' + error.message)
    })
    current.on('message', message => {
      if (message.stats && worker === current) stats = message.stats
    })
    current.once('exit', () => {
      if (worker === current) {
        worker = undefined
        stats = null
      }
    })
    current.unref()
    return current
  }

  async function reset() {
    const old = worker
    worker = undefined
    stats = null
    lastRun = null
    if (old) await old.terminate()
  }

  return {
    prewarm,
    updateState(entity, state) {
      sendState?.(entity, state)
    },
    reset,
    clearCache() {
      if (stats) stats = {...stats, entries: 0, bytes: 0, hits: 0}
      worker?.postMessage({type: 'clear-cache'})
    },
    status() {
      return {running: Boolean(worker), stats, lastRun}
    },
    async run({settings, configuration, payload, signal, onMessage, liveStates}) {
      signal.throwIfAborted()
      if (busy) throw new Error('Silnik już wykonuje skrypt.')
      const current = prewarm(settings)
      const runId = ++sequence
      const started = performance.now()
      current.ref()
      busy = true
      let onError, onExit, onAbort, onReply
      try {
        const result = await new Promise((resolve, reject) => {
          onError = reject
          onExit = code => reject(new Error('Zakończono worker (' + code + ').'))
          onAbort = () => reject(signal.reason)
          onReply = async message => {
            if (message.runId !== runId || signal.aborted) return
            if (message.done) {
              resolve(message)
              return
            }
            const respond = reply => {
              if (!signal.aborted) current.postMessage({runId, id: message.id, ...reply})
            }
            try {
              const result = await onMessage(message)
              if (message.id !== undefined) respond({result})
            } catch (error) {
              if (message.id !== undefined) respond({error: error.message})
              else reject(error)
            }
          }
          current.once('error', onError)
          current.once('exit', onExit)
          current.on('message', onReply)
          signal.addEventListener('abort', onAbort, {once: true})
          const update = revision !== configuration.revision
          current.postMessage({type: 'run', runId, ...payload, workspace: update ? configuration.workspace : undefined})
          if (liveStates) sendState = (entity, state) => {
            if (!signal.aborted && Object.hasOwn(payload.states, entity)) {
              current.postMessage({type: 'object-state', runId, entity, state})
            }
          }
          if (update) revision = configuration.revision
        })
        lastRun = {hook: payload.hook, workerMs: result.elapsed ?? null, dispatchMs: performance.now() - started}
        return result
      } catch (error) {
        // Invalidate a failed worker before another invocation can reuse it.
        if (worker === current) await reset()
        throw error
      } finally {
        busy = false
        sendState = undefined
        signal.removeEventListener('abort', onAbort)
        current.off('error', onError)
        current.off('exit', onExit)
        current.off('message', onReply)
        current.unref()
      }
    },
  }
}
