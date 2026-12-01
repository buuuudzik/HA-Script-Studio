import {readFileSync} from 'node:fs'
import {writeFile, rename} from 'node:fs/promises'

const bucketMs = 5 * 60 * 1000
const dayMs = 24 * 60 * 60 * 1000
const bucketLimit = 60000
const recentLimit = 200

export function createInvocationStats(file, {now = Date.now} = {}) {
  const buckets = new Map()
  const recent = new Array(recentLimit)
  let cursor = 0
  let size = 0
  let dirty = false
  let pending
  let timer

  function bucketKey(index, id, entity) {
    return index + '\0' + id + '\0' + (entity ?? '')
  }

  function push(entry) {
    recent[cursor] = entry
    cursor = (cursor + 1) % recentLimit
    size = Math.min(size + 1, recentLimit)
  }

  function entries(cutoff) {
    const result = []
    for (let offset = size - 1; offset >= 0; offset--) {
      const item = recent[(cursor + recentLimit - 1 - offset) % recentLimit]
      if (item.at >= cutoff) result.push(item)
    }
    return result
  }

  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    const oldest = Math.floor((now() - dayMs) / bucketMs)
    const loaded = saved.buckets ?? saved.scripts.flatMap(([id, series]) =>
      series.map(([index, ...totals]) => [index, id, null, ...totals]))
    for (const item of loaded.filter(bucket => bucket[0] >= oldest).sort((a, b) => a[0] - b[0]).slice(-bucketLimit)) {
      buckets.set(bucketKey(item[0], item[1], item[2]), item)
    }
    for (const entry of saved.recent.slice(-recentLimit)) {
      if (entry.at >= now() - dayMs) push(entry)
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Statystyki wywołań: ' + error.message)
  }

  function flush() {
    if (pending || !dirty) return pending
    dirty = false
    const cutoff = now() - dayMs
    const oldest = Math.floor(cutoff / bucketMs)
    for (const [key, bucket] of buckets) if (bucket[0] < oldest) buckets.delete(key)
    pending = writeFile(file + '.tmp', JSON.stringify({buckets: [...buckets.values()], recent: entries(cutoff)}), {mode: 0o600})
      .then(() => rename(file + '.tmp', file))
      .catch(error => {
        dirty = true
        throw error
      })
      .finally(() => { pending = undefined })
    return pending
  }

  const report = error => console.error('Zapis statystyk wywołań: ' + error.message)

  function remove(matches) {
    for (const [key, [, id, entity]] of buckets) {
      if (matches(id, entity)) {
        buckets.delete(key)
        dirty = true
      }
    }
    const kept = entries(now() - dayMs).filter(entry => !matches(entry.id, entry.entity))
    if (kept.length !== size) {
      cursor = size = 0
      for (const entry of kept) push(entry)
      dirty = true
    }
  }

  return {
    start() {
      timer ??= setInterval(() => { flush()?.catch(report) }, 10000)
      timer.unref()
    },
    retain(ids) {
      remove(id => !ids.has(id))
    },
    record(id, hook, duration, status, at = now(), entity = null, commands = 0) {
      const index = Math.floor(at / bucketMs)
      const key = bucketKey(index, id, entity)
      let bucket = buckets.get(key)
      // Bucket layout: time index, script, entity, runs, elapsed, maximum, errors, timeouts, runs with commands, runs tracked for commands.
      if (!bucket) {
        if (buckets.size >= bucketLimit) buckets.delete(buckets.keys().next().value)
        buckets.set(key, bucket = [index, id, entity, 0, 0, 0, 0, 0])
      }
      bucket[3]++
      bucket[4] += duration
      bucket[5] = Math.max(bucket[5], duration)
      if (status === 'error') bucket[6]++
      if (status === 'timeout') bucket[7]++
      bucket[8] = (bucket[8] ?? 0) + Number(commands > 0)
      bucket[9] = (bucket[9] ?? 0) + 1
      push({id, hook, duration, status, at, entity, commands})
      dirty = true
    },
    async reset({id, entity}) {
      remove((scriptId, entityId) => (!id || scriptId === id) && (!entity || entityId === entity))
      await pending?.catch(report)
      await flush()
    },
    query(hours, entityFilter) {
      const cutoff = now() - hours * 60 * 60 * 1000
      const oldest = Math.floor(cutoff / bucketMs)
      const totals = new Map()
      const entities = new Set()
      for (const [index, id, entity, count, elapsed, max, errors, timeouts, withCommands = 0, trackedCommands = 0] of buckets.values()) {
        if (index < oldest) continue
        if (entity) entities.add(entity)
        if (entityFilter && entityFilter !== entity) continue
        let total = totals.get(id)
        if (!total) totals.set(id, total = {id, count: 0, elapsed: 0, max: 0, errors: 0, timeouts: 0, withCommands: 0, trackedCommands: 0})
        total.count += count
        total.elapsed += elapsed
        total.max = Math.max(total.max, max)
        total.errors += errors
        total.timeouts += timeouts
        total.withCommands += withCommands
        total.trackedCommands += trackedCommands
      }
      return {totals: [...totals.values()].map(({elapsed, ...total}) => ({...total, avg: elapsed / total.count})),
        entities: [...entities],
        recent: entries(cutoff).filter(entry => !entityFilter || entry.entity === entityFilter).reverse()}
    },
    async stop() {
      clearInterval(timer)
      timer = undefined
      await pending?.catch(report)
      await flush()?.catch(report)
    },
  }
}
