function time(value) {
  if (value == null) return NaN
  return typeof value === 'number' ? value : Date.parse(value)
}

export function evaluatePresence(sensors, {holdMs = 0, now = Date.now()} = {}) {
  now = time(now)
  if (!Number.isFinite(now) || !Number.isFinite(holdMs) || holdMs < 0) throw new RangeError('Invalid presence time or hold duration.')
  const entries = Array.isArray(sensors) ? sensors.map((sensor, index) => [sensor?.getAlias?.() ?? String(index), sensor]) :
    Object.entries(sensors)
  const active = []
  const unknown = []
  let holdingUntil = null
  for (const [alias, sensor] of entries) {
    const state = sensor?.isValueValid?.() === false ? null : sensor?.getValue?.()
    if (state === true) {
      active.push(alias)
    } else if (state !== false) {
      unknown.push(alias)
    } else if (holdMs > 0 && sensor.getPreviousValue?.() === true) {
      const changed = time(sensor.getLastChanged?.())
      if (!Number.isFinite(changed) || changed > now) unknown.push(alias)
      else if (changed + holdMs > now) holdingUntil = Math.max(holdingUntil ?? -Infinity, changed + holdMs)
    }
  }
  const occupied = active.length || holdingUntil !== null ? true : unknown.length || !entries.length ? null : false
  return {occupied, active, unknown, holdingUntil}
}

export function summarizeMotion(samples, {from, to}) {
  from = time(from)
  to = time(to)
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) throw new RangeError('Expected a valid from/to range.')
  const points = new Map()
  for (const {timestamp, value} of samples) {
    const at = time(timestamp)
    if (Number.isFinite(at) && at < to) points.set(at, typeof value === 'boolean' ? value : null)
  }
  let state = null
  let cursor = from
  let activeMs = 0
  let inactiveMs = 0
  let activations = 0
  function account(until) {
    if (state === true) activeMs += until - cursor
    if (state === false) inactiveMs += until - cursor
    cursor = until
  }
  for (const [at, next] of [...points].sort(([a], [b]) => a - b)) {
    if (at >= from) {
      account(at)
      if (next === true && state === false) activations++
    }
    state = next
  }
  account(to)
  return {activeMs, inactiveMs, unknownMs: to - from - activeMs - inactiveMs, activations}
}
