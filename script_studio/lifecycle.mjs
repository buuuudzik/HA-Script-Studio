import {readFileSync, writeFileSync, renameSync} from 'node:fs'

export const defaultLifecycleSettings = Object.freeze({graceSeconds: 20, uptimeEntity: 'sensor.uptime'})

export function createLifecycle(file) {
  let saved = {}
  try { saved = JSON.parse(readFileSync(file, 'utf8')) } catch (error) {
    if (error.code !== 'ENOENT') console.error('Stan aktywności: ' + error.message)
  }
  const scripts = new Map(Object.entries(saved.scripts ?? {}))
  let boot = saved.boot ?? null
  let startedAt = saved.startedAt ?? null
  let haStopped = Boolean(saved.haStopped)
  let dirty = false

  function update(id, fields) {
    scripts.set(id, {...scripts.get(id), ...fields})
    dirty = true
  }

  function flush() {
    if (!dirty) return
    try {
      writeFileSync(file + '.tmp', JSON.stringify({scripts: Object.fromEntries(scripts), boot, startedAt, haStopped}), {mode: 0o600})
      renameSync(file + '.tmp', file)
      dirty = false
    } catch (error) {
      console.error('Zapis aktywności skryptów: ' + error.message)
    }
  }

  return {
    flush,
    hasActivated: id => Boolean(scripts.get(id)?.lastInitAt),
    boot: () => boot,
    haStopped: () => haStopped,
    observeBoot(entity, at) {
      boot = {entity, at}
      haStopped = false
      dirty = true
      flush()
    },
    observeStarted(at) {
      startedAt = at
      haStopped = false
      dirty = true
      flush()
    },
    observeStop() {
      haStopped = true
      dirty = true
      flush()
    },
    observeRecovery() {
      if (!haStopped) return
      haStopped = false
      dirty = true
      flush()
    },
    activated(id, at) {
      update(id, {lastInitAt: at, lastActiveAt: at})
    },
    finished(id, at) {
      update(id, {lastRunAt: at, lastActiveAt: at})
    },
    heartbeat(ids, at) {
      for (const id of ids) update(id, {lastActiveAt: at})
      flush()
    },
    retain(ids) {
      for (const id of scripts.keys()) {
        if (!ids.has(id)) {
          scripts.delete(id)
          dirty = true
        }
      }
    },
    info(id, reason, now = Date.now()) {
      const saved = scripts.get(id) ?? {}
      const age = at => at == null ? null : Math.max(0, now - at)
      const iso = at => at == null ? null : new Date(at).toISOString()
      return {reason, lastActiveAt: iso(saved.lastActiveAt), inactiveMs: age(saved.lastActiveAt),
        lastRunAt: iso(saved.lastRunAt), lastRunAgeMs: age(saved.lastRunAt),
        homeAssistantStartedAt: iso(Math.max(boot?.at ?? 0, startedAt ?? 0) || null)}
    },
  }
}
