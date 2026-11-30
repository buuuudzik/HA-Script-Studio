import {createHash} from 'node:crypto'

export function mobileNotification(target, options) {
  if (typeof target !== 'string' || !/^(?:notify\.)?mobile_app_[a-z0-9_]+$/.test(target)) {
    throw new Error('Podaj usługę telefonu, np. notify.mobile_app_moj_telefon.')
  }
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new Error('Podaj treść powiadomienia w message.')
  }
  const {title, message, vibration, ttl, priority, channel} = options
  if (typeof message !== 'string' || !message.trim() || message.length > 4000) {
    throw new Error('Treść powiadomienia musi mieć od 1 do 4000 znaków.')
  }
  if (title !== undefined && (typeof title !== 'string' || title.length > 250)) {
    throw new Error('Tytuł powiadomienia może mieć do 250 znaków.')
  }
  if (ttl !== undefined && (!Number.isInteger(ttl) || ttl < 0 || ttl > 2419200)) {
    throw new Error('TTL musi wynosić od 0 do 2419200 sekund.')
  }
  if (priority !== undefined && !['normal', 'high'].includes(priority)) {
    throw new Error('Priorytet powiadomienia to normal lub high.')
  }
  if (channel !== undefined && (typeof channel !== 'string' || !channel.trim() || channel.length > 80)) {
    throw new Error('Nazwa kanału musi mieć od 1 do 80 znaków.')
  }
  const data = {}
  if (ttl !== undefined) data.ttl = ttl
  if (priority !== undefined) data.priority = priority
  if (channel !== undefined) data.channel = channel.trim()
  if (vibration !== undefined) {
    const presets = {none: [0], short: [0, 180], double: [0, 160, 130, 160], long: [0, 650]}
    const pattern = typeof vibration === 'string' && Object.hasOwn(presets, vibration) ? presets[vibration] : vibration
    if (!Array.isArray(pattern) || !pattern.length || pattern.length > 16 ||
      !pattern.every(value => Number.isInteger(value) && value >= 0 && value <= 5000) ||
      pattern.reduce((sum, value) => sum + value, 0) > 15000) {
      throw new Error('Wibracja to none, short, double, long lub tablica czasów w ms.')
    }
    data.vibrationPattern = pattern.join(', ')
    data.channel ??= 'Script Studio ' + (typeof vibration === 'string' ? vibration :
      createHash('sha256').update(data.vibrationPattern).digest('hex').slice(0, 10))
  }
  return {service: 'notify/' + target.replace(/^notify\./, ''), body: {title, message, data}}
}
