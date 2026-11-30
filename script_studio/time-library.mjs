const units = {days: 86_400_000, hours: 3_600_000, minutes: 60_000, seconds: 1000, milliseconds: 1}
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const formatters = new Map()

export function epochMs(value) {
  let result = NaN
  if (typeof value === 'number') result = value
  else if (value instanceof Date) result = value.getTime()
  else if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    const date = value.slice(0, 10)
    const midnight = new Date(date + 'T00:00:00Z')
    if (Number.isFinite(midnight.getTime()) && midnight.toISOString().slice(0, 10) === date) result = Date.parse(value)
  }
  const normalized = new Date(result).getTime()
  if (!Number.isFinite(normalized)) throw new RangeError('Expected a Date, epoch milliseconds, or an ISO timestamp with an offset.')
  return normalized
}

export function durationMs(duration = {}) {
  if (duration === null || typeof duration !== 'object' || Array.isArray(duration)) {
    throw new TypeError('Expected an object containing duration units.')
  }
  let milliseconds = 0
  for (const [unit, amount] of Object.entries(duration)) {
    if (!Object.hasOwn(units, unit) || !Number.isFinite(amount)) throw new RangeError('Invalid duration unit or amount.')
    milliseconds += amount * units[unit]
  }
  if (!Number.isFinite(milliseconds)) throw new RangeError('Duration is outside the numeric range.')
  return milliseconds
}

export function elapsedMs(since, now = Date.now()) {
  return since == null ? null : epochMs(now) - epochMs(since)
}

export function addTime(at, duration) {
  return new Date(epochMs(epochMs(at) + durationMs(duration))).toISOString()
}

export function localTime(at = Date.now(), timeZone = 'UTC') {
  if (!formatters.has(timeZone)) {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    })
    if (formatters.size >= 16) formatters.delete(formatters.keys().next().value)
    formatters.set(timeZone, formatter)
  }
  const parts = Object.fromEntries(formatters.get(timeZone).formatToParts(epochMs(at))
    .map(part => [part.type, part.value]))
  return {date: parts.year.padStart(4, '0') + '-' + parts.month + '-' + parts.day,
    time: parts.hour + ':' + parts.minute + ':' + parts.second, weekday: weekdays.indexOf(parts.weekday) + 1}
}

export function inTimeWindow(start, end, {at = Date.now(), timeZone = 'UTC', weekdays: days = []} = {}) {
  const validClock = time => typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
  if (!validClock(start) || !validClock(end)) throw new RangeError('Expected start and end in HH:mm format.')
  if (!Array.isArray(days) || !days.every(day => Number.isInteger(day) && day >= 1 && day <= 7)) {
    throw new RangeError('Expected ISO weekdays from 1 to 7.')
  }
  const {time, weekday} = localTime(at, timeZone)
  const clock = time.slice(0, 5)
  const overnight = start > end
  const inside = overnight ? clock >= start || clock < end : clock >= start && clock < end
  const startDay = overnight && clock < end ? (weekday === 1 ? 7 : weekday - 1) : weekday
  return inside && (!days.length || days.includes(startDay))
}
