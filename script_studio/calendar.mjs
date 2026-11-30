const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const formatters = new Map()

function formatter(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-GB', {
      timeZone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }))
  }
  return formatters.get(timeZone)
}

export function validSchedule(schedule) {
  if (schedule == null) return true
  if (typeof schedule.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time) ||
    typeof schedule.timeZone !== 'string' || !schedule.timeZone || schedule.timeZone.length > 80 ||
    !Array.isArray(schedule.weekdays) || schedule.weekdays.length > 7 ||
    !schedule.weekdays.every(day => Number.isInteger(day) && day >= 1 && day <= 7)) return false
  if (schedule.date !== null) {
    if (typeof schedule.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(schedule.date)) return false
    const date = new Date(schedule.date + 'T00:00:00Z')
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== schedule.date) return false
  }
  try {
    formatter(schedule.timeZone)
    return true
  } catch {
    return false
  }
}

export function calendarOccurrence(schedule, date) {
  const parts = Object.fromEntries(formatter(schedule.timeZone).formatToParts(date)
    .map(part => [part.type, part.value]))
  if (schedule.time !== parts.hour + ':' + parts.minute) return null
  const localDate = parts.year + '-' + parts.month + '-' + parts.day
  if (schedule.date) {
    if (schedule.date !== localDate) return null
  } else if (schedule.weekdays.length && !schedule.weekdays.includes(weekdays.indexOf(parts.weekday) + 1)) {
    return null
  }
  return localDate + 'T' + schedule.time + '[' + schedule.timeZone + ']'
}
