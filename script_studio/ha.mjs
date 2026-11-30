import {lightAction, lightValue} from './light-value.mjs'
import {COMMAND_EVENT} from './event-triggers.mjs'

const token = process.env.SUPERVISOR_TOKEN
const booleanDomains = new Set(['input_boolean', 'switch', 'light', 'fan', 'automation', 'humidifier'])
const numberDomains = new Set(['number', 'input_number'])
const textDomains = new Set(['text', 'input_text'])
const selectDomains = new Set(['select', 'input_select'])

export async function request(path, body, signal) {
  if (!token) throw new Error('Brak połączenia z Home Assistant (SUPERVISOR_TOKEN).')
  const timeout = AbortSignal.timeout(8000)
  const response = await fetch('http://supervisor/core/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    redirect: 'error',
  })
  if (!response.ok) throw new Error('Home Assistant zwrócił HTTP ' + response.status)
  return response.json()
}

export function invertBoolean(value, invert) {
  return invert && typeof value === 'boolean' ? !value : value
}

export function valueOf(state, type, invert = false, attributes) {
  if (type === 'rgb') return lightValue(state, attributes)
  if (typeof state !== 'string' || state === 'unknown' || state === 'unavailable') return null
  if (type === 'text') return state
  if (type !== 'number' && (state === 'on' || state === 'off')) return invertBoolean(state === 'on', invert)
  if (type === 'boolean') return null
  const number = Number(state)
  if (state.trim() && Number.isFinite(number)) return number
  return type === 'number' ? null : state
}

export function valueStatus(state, type) {
  if (state == null) return 'uninitialized'
  if (state === 'unavailable' || state === 'unknown') return state
  return valueOf(state, type) !== null ? 'valid' : 'invalid'
}

export function valueConstraints(attributes) {
  const {min, max, step, options} = attributes ?? {}
  return {
    min: Number.isFinite(min) ? min : null,
    max: Number.isFinite(max) ? max : null,
    step: Number.isFinite(step) && step > 0 ? step : null,
    options: Array.isArray(options) ?
      [...new Set(options.filter(value => typeof value === 'string' || Number.isFinite(value)))] : [],
  }
}

export function writableType(entity) {
  const domain = entity.split('.')[0]
  if (booleanDomains.has(domain)) return 'boolean'
  if (numberDomains.has(domain)) return 'number'
  if (textDomains.has(domain)) return 'text'
  if (selectDomains.has(domain)) return 'select'
  return null
}

export function writeAction(entity, value, valueType) {
  if (valueType === 'rgb' && entity.startsWith('light.')) return lightAction(entity, value)
  const domain = entity.split('.')[0]
  const data = {entity_id: entity}
  const type = writableType(entity)
  if (type === 'boolean' && typeof value === 'boolean') {
    return [domain + (value ? '/turn_on' : '/turn_off'), data]
  }
  if (type === 'number' && typeof value === 'number' && Number.isFinite(value)) {
    return [domain + '/set_value', {...data, value}]
  }
  if (type === 'text' && typeof value === 'string') {
    return [domain + '/set_value', {...data, value}]
  }
  if (type === 'select' && typeof value === 'string') {
    return [domain + '/select_option', {...data, option: value}]
  }
  throw new Error('Brak obsługi setValue dla ' + entity + ' i typu ' + typeof value)
}

export function subscribe(onChange, onStatus, onCommand, onLifecycle) {
  let socket
  let reconnect
  let stopped = false
  if (token) connect()
  else onStatus(false, 'Brak SUPERVISOR_TOKEN')
  return () => {
    stopped = true
    clearTimeout(reconnect)
    socket?.close()
  }

  function connect() {
    socket = new WebSocket('ws://supervisor/core/websocket')
    const handlers = new Map([[1, {eventType: 'state_changed', handle: onChange}]])
    if (onCommand) handlers.set(2, {eventType: COMMAND_EVENT, handle: onCommand})
    if (onLifecycle) {
      handlers.set(3, {eventType: 'homeassistant_stop', handle: event => onLifecycle('stop', event)})
      handlers.set(4, {eventType: 'homeassistant_started', handle: event => onLifecycle('started', event)})
    }
    const subscriptions = new Set()
    let problem = 'Połączenie WebSocket zostało zamknięte'
    const fail = message => {
      problem = message
      socket.close()
    }
    const handshake = setTimeout(() => fail('Brak odpowiedzi na subskrypcję zdarzeń'), 10000)
    socket.binaryType = 'arraybuffer'
    socket.addEventListener('message', ({data}) => {
      let message
      try {
        message = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
      } catch {
        fail('Nieprawidłowa odpowiedź WebSocket')
        return
      }
      if (message.type === 'auth_required') {
        socket.send(JSON.stringify({type: 'auth', access_token: token}))
      } else if (message.type === 'auth_ok') {
        for (const [id, {eventType}] of handlers) {
          socket.send(JSON.stringify({id, type: 'subscribe_events', event_type: eventType}))
        }
      } else if (message.type === 'auth_invalid') {
        fail('Home Assistant odrzucił uwierzytelnienie')
      } else if (message.type === 'result' && handlers.has(message.id)) {
        if (!message.success) {
          fail('Home Assistant odrzucił subskrypcję ' + handlers.get(message.id).eventType)
          return
        }
        subscriptions.add(message.id)
        if (subscriptions.size === handlers.size) {
          clearTimeout(handshake)
          onStatus(true)
        }
      } else if (message.type === 'event' && subscriptions.has(message.id)) {
        handlers.get(message.id).handle(message.event)
      }
    })
    socket.addEventListener('close', () => {
      clearTimeout(handshake)
      if (stopped) return
      onStatus(false, problem)
      reconnect = setTimeout(connect, 3000)
    })
    socket.addEventListener('error', () => fail('Nie udało się połączyć z WebSocket Home Assistant'))
  }
}
