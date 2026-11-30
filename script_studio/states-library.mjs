function list(sources) {
  if (Array.isArray(sources)) return sources
  if (sources !== null && typeof sources === 'object') return Object.values(sources)
  throw new TypeError('Expected an array of values or a map of objects.')
}

function value(source) {
  if (typeof source?.getValue !== 'function') return source
  return source.isValueValid?.() === false ? null : source.getValue()
}

export function summarize(sources) {
  let on = 0
  let off = 0
  let unknown = 0
  for (const source of list(sources)) {
    const state = value(source)
    if (state === true) on++
    else if (state === false) off++
    else unknown++
  }
  return {on, off, unknown, total: on + off + unknown}
}

export function atLeast(sources, minimum) {
  if (!Number.isSafeInteger(minimum) || minimum < 0) throw new RangeError('Expected a non-negative integer threshold.')
  const {on, unknown} = summarize(sources)
  if (on >= minimum) return true
  return on + unknown >= minimum ? null : false
}

export function anyOn(sources) {
  return atLeast(sources, 1)
}

export function allOn(sources) {
  const {off, unknown, total} = summarize(sources)
  if (off) return false
  return unknown || !total ? null : true
}

export function compare(previous, current) {
  previous = value(previous)
  current = value(current)
  const valid = item => typeof item === 'boolean' || Number.isFinite(item) ||
    (typeof item === 'string' && item !== 'unknown' && item !== 'unavailable')
  if (!valid(previous) || !valid(current) || typeof previous !== typeof current) return 'unknown'
  if (previous === current) return 'unchanged'
  if (typeof current === 'boolean') return current ? 'turned_on' : 'turned_off'
  if (typeof current === 'number') return current > previous ? 'increased' : 'decreased'
  return 'changed'
}
