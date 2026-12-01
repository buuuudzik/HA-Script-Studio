import {expectedCommandValue, lightAttributes, lightCapabilities, lightValue, resolveLightToggle} from './light-value.mjs'
import {readFileSync, writeFileSync, renameSync} from 'node:fs'
import {join} from 'node:path'
import {invertBoolean, request, subscribe, valueConstraints, valueOf, valueStatus, writableType, writeAction} from './ha.mjs'
import {eventTriggerAliases, eventTriggerTag, hooks} from './event-triggers.mjs'

import {calendarOccurrence, validSchedule} from './calendar.mjs'
import {renameAliasInCode} from './references.mjs'
import {createInvocationStats} from './invocation-stats.mjs'
import {createEngine, defaultEngineSettings, validEngineSettings} from './engine.mjs'
import {createCommandQueue, defaultCommandPolicy, defaultCommandSettings, validCommandSettings} from './command-queue.mjs'
import {createTrafficLimits, defaultTrafficLimits} from './traffic-limits.mjs'
import {createLifecycle, defaultLifecycleSettings} from './lifecycle.mjs'
import {mobileNotification} from './mobile-notify.mjs'
import {fetchForScript, maxFetchCalls} from './script-fetch.mjs'
import {backupFormat, backupVersion} from './backup-format.mjs'

export {hooks}
const namePattern = /^[\p{L}_][\p{L}\p{N}_.-]{0,79}$/u
const entityPattern = /^[a-z0-9_]+\.[a-z0-9_]+$/
const recordObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const named = (items, key, value = item => item) =>
  Object.fromEntries(items.map(item => [item[key], value(item)]))
const validCategory = value => typeof value === 'string' && value.length > 0 && value.length <= 80 && value.trim() === value
const validTagNotes = value => typeof value === 'string' && value.length <= 8000
const categoryNames = workspace => [...new Set([...(workspace.categories ?? []),
  ...workspace.scripts.map(script => script.category).filter(Boolean)])]

function validLifecycleSettings(settings) {
  return settings && Number.isInteger(settings.graceSeconds) && settings.graceSeconds >= 0 &&
    settings.graceSeconds <= 300 && typeof settings.uptimeEntity === 'string' &&
    (!settings.uptimeEntity || entityPattern.test(settings.uptimeEntity))
}

function inverseValue(state, type, inverted) {
  const current = valueOf(state, type, inverted)
  const on = type === 'rgb' ? current?.on : current
  if (typeof on !== 'boolean') throw new Error('Odwrócenie wymaga poprawnej wartości logicznej.')
  return !on
}

export function validate(workspace) {
  function require(check, message) {
    if (!check) throw new Error(message)
  }
  function list(items, key, valid) {
    require(Array.isArray(items) && items.length <= 200, 'Każda sekcja mieści do 200 pozycji.')
    const seen = new Set()
    for (const item of items) {
      require(item && typeof item[key] === 'string' && namePattern.test(item[key]), 'Nieprawidłowa nazwa lub alias.')
      require(!seen.has(item[key]), 'Powtórzona nazwa: ' + item[key])
      seen.add(item[key])
      valid(item)
    }
  }
  const strings = items => Array.isArray(items) && items.length <= 50 &&
    items.every(item => typeof item === 'string' && item.trim() === item && item.length > 0 && item.length <= 80)
  const code = value => typeof value === 'string' && value.length <= 100000
  const optionalInt = (value, max) => value === null || (Number.isInteger(value) && value > 0 && value <= max)

  list(workspace.objects, 'alias', item => {
    require(typeof item.entity === 'string' && entityPattern.test(item.entity), 'Podaj ID encji, np. sensor.kuchnia.')
    require(strings(item.tags), 'Nieprawidłowe tagi obiektu.')
    require(item.description === undefined || (typeof item.description === 'string' && item.description.length <= 240),
      'Opis aliasu może mieć do 240 znaków.')
    require(item.notes === undefined || (typeof item.notes === 'string' && item.notes.length <= 8000),
      'Notatki obiektu mogą mieć do 8000 znaków.')
    require(item.locked === undefined || typeof item.locked === 'boolean', 'Nieprawidłowy stan blokady obiektu.')
    require(item.readOnly === undefined || typeof item.readOnly === 'boolean', 'Nieprawidłowy tryb dostępu obiektu.')
    require(['auto', 'boolean', 'number', 'text', 'rgb'].includes(item.type), 'Nieprawidłowy typ wartości.')
    require(item.type !== 'rgb' || item.entity.startsWith('light.'), 'Typ RGB wymaga encji light.')
    require(item.invert === undefined || (typeof item.invert === 'boolean' &&
      (!item.invert || item.type === 'boolean' || item.type === 'auto')), 'Inwersja wymaga typu logicznego lub automatycznego.')
  })
  list(workspace.libraries, 'name', item => {
    require(code(item.code), 'Nieprawidłowy kod biblioteki.')
    require(item.description === undefined || (typeof item.description === 'string' && item.description.length <= 8000),
      'Opis biblioteki może mieć do 8000 znaków.')
    require(item.version === undefined || (typeof item.version === 'string' && item.version.trim() &&
      item.version.length <= 40), 'Wersja biblioteki musi mieć od 1 do 40 znaków.')
  })
  list(workspace.scripts, 'id', script => {
    require(typeof script.name === 'string' && script.name.trim() && script.name.length <= 100, 'Podaj nazwę skryptu.')
    require(typeof script.enabled === 'boolean', 'Nieprawidłowy status skryptu.')
    require(script.category == null || validCategory(script.category), 'Kategoria może mieć do 80 znaków.')
    require(strings(script.aliases) && strings(script.tags), 'Nieprawidłowe wyzwalacze.')
    require(optionalInt(script.interval, 604800), 'Interwał musi wynosić od 1 do 604800 sekund.')
    require(validSchedule(script.schedule), 'Sprawdź datę, godzinę, dni tygodnia i strefę czasową harmonogramu.')
    if (script.schedules !== undefined) {
      list(script.schedules, 'id', rule =>
        require(validSchedule(rule), 'Sprawdź datę, godzinę, dni tygodnia i strefę czasową reguły.'))
      require(script.schedules.length <= 24, 'Skrypt może mieć do 24 reguł czasu.')
    }
    require(script.timeout === 0 || optionalInt(script.timeout, 300), 'Ustaw 0 (bez limitu) lub od 1 do 300 sekund.')
    require(['queue', 'skip', 'latest'].includes(script.strategy), 'Nieprawidłowa strategia wywołań.')
    require(script.maxCommands === undefined ||
      (Number.isInteger(script.maxCommands) && script.maxCommands >= 0 && script.maxCommands <= 200),
    'Limit komend musi wynosić od 0 do 200 na wywołanie.')
    for (const [field, minimum, maximum] of [
      ['eventThrottleMs', 0, 60000], ['commandThrottleMs', 0, 60000], ['maxCommandsPerMinute', 1, 600],
    ]) {
      const value = script[field]
      require(value === undefined || (Number.isInteger(value) && value >= minimum && value <= maximum),
        'Nieprawidłowy limit ' + field + '.')
    }
    require(script.commandOverflow === undefined || ['reject', 'skip'].includes(script.commandOverflow),
      'Nieprawidłowa strategia limitu komend.')
    require(script.validEventsOnly === undefined || typeof script.validEventsOnly === 'boolean',
      'Nieprawidłowy filtr wartości onEvent.')
    require(script.hooks && hooks.every(hook => code(script.hooks[hook]) || ((hook === 'onCommand' || hook === 'onCyclical') && script.hooks[hook] === undefined)), 'Nieprawidłowy kod podskryptu.')
  })
  require(workspace.categories === undefined || (Array.isArray(workspace.categories) &&
    workspace.categories.every(validCategory)), 'Nieprawidłowa lista kategorii.')
  require(categoryNames(workspace).length <= 500, 'Możesz zapisać maksymalnie 500 kategorii.')
  require(workspace.tagNotes === undefined || (recordObject(workspace.tagNotes) &&
    Object.entries(workspace.tagNotes).every(([tag, notes]) => validCategory(tag) && validTagNotes(notes))),
  'Nieprawidłowe notatki tagów.')
}

function migrateSchedule(script) {
  const {schedule, ...normalized} = script
  const rules = script.schedules ?? (schedule ? [{...schedule, id: 'legacy'}] : [])
  const schedules = rules.map(({id, time, date, timeZone, weekdays}) => ({
    id, time, date, timeZone, weekdays: [...new Set(weekdays)].sort((a, b) => a - b),
  }))
  const hooks = {...script.hooks}
  if (hooks.onCyclical === undefined) {
    hooks.onCyclical = ''
    if (script.interval && !schedules.length) {
      hooks.onCyclical = hooks.onSchedule
      hooks.onSchedule = ''
    }
  }
  return {...normalized, schedules, hooks}
}

function calendarMarks(mark) {
  return typeof mark === 'string' ? {legacy: mark} : mark ?? {}
}

export function createRuntime(directory, ha = {request, subscribe}) {
  const file = join(directory, 'script-studio.json')
  const readingsFile = join(directory, 'object-readings.json')
  function load(path, fallback) {
    try { return JSON.parse(readFileSync(path, 'utf8')) } catch (error) {
      if (error.code !== 'ENOENT') throw error
      return fallback
    }
  }
  let data = load(file, {revision: 0, workspace: {objects: [], libraries: [], scripts: []},
    contexts: {}, storage: {}, logs: []})
  data.workspace.scripts = data.workspace.scripts.map(migrateSchedule)
  let readings = load(readingsFile, {})
  const invocations = createInvocationStats(join(directory, 'invocation-stats.json'))
  invocations.retain(new Set(data.workspace.scripts.map(script => script.id)))
  const engine = createEngine()
  const commandSettings = () => ({...defaultCommandSettings, ...data.commandSettings})
  const commands = createCommandQueue(commandSettings())
  const expectedCommands = new Map()
  let expectedTimer
  const traffic = createTrafficLimits()
  const lifecycle = createLifecycle(join(directory, 'script-lifecycle.json'))
  const initReasons = new Map()
  const initFailures = new Map()
  let activeHeartbeat
  let seenConnection = false
  let recovery = lifecycle.haStopped() ?
    {reason: 'home_assistant_restart', at: null, fromSaved: true} : null
  let lifecycleEpoch = 0
  let lastSyncStart = null
  let startupSyncFailed = false
  let runningAutomatic = false
  let mobileTargets = []
  let mobileTargetsUntil = 0
  let mobileDiscovery
  let pendingTriggers = 0
  let engineConfiguration
  let entityCatalog
  let readingsSync
  let readingsReady = !data.workspace.objects.length
  let readingsTimer
  let readingsError = null
  let readingsUpdatedAt = null
  let changedDuringSync
  let catalogChangesDuringSync
  let calendarTimer
  let connected = false
  let eventConnectionError = null
  let stopping = false
  let tail = Promise.resolve()
  let stopEvents
  let currentController
  let resettingEngine = false
  const timers = new Map()
  const triggers = new Map()
  const statuses = new Map()
  const active = new Set()
  const liveListeners = new Set()

  function publish(kind, entities) {
    for (const listener of liveListeners) listener(kind, entities)
  }

  function writeJSON(path, value) {
    writeFileSync(path + '.tmp', JSON.stringify(value), {mode: 0o600})
    renameSync(path + '.tmp', path)
  }

  function persist(next) {
    writeJSON(file, next)
    data = next
  }

  function persistReadings(next, changed) {
    readings = next
    try {
      writeJSON(readingsFile, next)
    } catch (error) {
      console.error('Zapis monitorowanych encji: ' + error.message)
    }
    if (changed?.length) {
      for (const entity of changed) {
        if (expectedCommands.has(entity)) engine.updateState(entity, scriptReading(entity))
      }
      publish('objects', changed)
    }
  }

  function serial(operation) {
    const result = tail.then(operation)
    tail = result.catch(error => console.error(error.message))
    return result
  }

  function record(script, hook, level, text, entries) {
    const entry = {script: script.name, hook, level, text, timestamp: new Date().toISOString()}
    if (entries.length === 200) entries.shift()
    entries.push(entry)
    console.log(JSON.stringify(entry))
  }

  async function requestHistory(objects, aliases, from, to, signal) {
    const entities = new Set(aliases.map(alias => {
      if (!Object.hasOwn(objects, alias)) throw new Error('Nieznany alias: ' + alias)
      return objects[alias].entity
    }))
    const colorEntities = new Set(aliases.filter(alias => objects[alias].type === 'rgb').map(alias => objects[alias].entity))
    const prefix = 'history/period/' + encodeURIComponent(from) + '?'
    const groups = {}
    let filter = ''
    let encodedLength = 0
    async function fetchBatch(ids) {
      const query = new URLSearchParams({filter_entity_id: ids, end_time: to})
      if (!ids.split(',').some(entity => colorEntities.has(entity))) query.set('no_attributes', '1')
      const rows = await ha.request(prefix + query, undefined, signal)
      for (const entries of rows) {
        const entity = entries[0]?.entity_id
        if (entities.has(entity)) groups[entity] = entries
      }
    }

    for (const entity of entities) {
      // Keep the query below the HTTP request-line limit, including encoded commas.
      if (filter && encodedLength + entity.length + 3 > 7000) {
        await fetchBatch(filter)
        filter = ''
        encodedLength = 0
      }
      encodedLength += entity.length + (filter ? 3 : 0)
      filter = filter ? filter + ',' + entity : entity
    }
    if (filter) await fetchBatch(filter)
    return groups
  }

  function requireUnlocked(entity) {
    if (data.workspace.objects.some(object => object.entity === entity && object.locked)) {
      throw new Error('Zapis do tej encji jest zablokowany.')
    }
  }

  function expectedCommand(entity) {
    const command = expectedCommands.get(entity)
    return command?.expiresAt > Date.now() ? command : undefined
  }

  function scriptReading(entity, includeExpected = true) {
    const reading = readings[entity]
    const command = includeExpected ? expectedCommand(entity) : undefined
    return {
      state: reading?.state, previous_state: reading?.previousState,
      last_updated: reading?.lastUpdated, last_changed: reading?.lastChanged,
      constraints: reading?.constraints, light: reading?.light, previousLight: reading?.previousLight,
      expected: command && {...command.value, expiresAt: command.expiresAt},
    }
  }

  function publishExpected(entity) {
    engine.updateState(entity, scriptReading(entity))
    publish('objects', [entity])
  }

  function scheduleExpectedExpiry() {
    clearTimeout(expectedTimer)
    if (!expectedCommands.size || stopping) return
    const next = Math.min(...[...expectedCommands.values()].map(({expiresAt}) => expiresAt))
    expectedTimer = setTimeout(() => {
      const now = Date.now()
      for (const [entity, command] of expectedCommands) {
        if (command.expiresAt > now) continue
        expectedCommands.delete(entity)
        publishExpected(entity)
      }
      scheduleExpectedExpiry()
    }, Math.max(0, next - Date.now()))
    expectedTimer.unref()
  }

  async function writeEntity(entity, action, body, onDispatch) {
    requireUnlocked(entity)
    const previous = expectedCommand(entity)
    const before = previous?.value ?? readings[entity]
    const [service, options] = resolveLightToggle(action, body, before?.state)
    const value = expectedCommandValue(service, options, before?.state, before?.light)
    let payload = options
    if (previous && service === 'light/turn_on' && value?.light?.brightness !== undefined &&
        (Object.hasOwn(options, 'brightness_step') || Object.hasOwn(options, 'brightness_step_pct'))) {
      // Home Assistant may still have the brightness before the preceding command.
      const {brightness_step, brightness_step_pct, ...absolute} = options
      payload = {...absolute, brightness: value.light.brightness}
    }
    const duration = commandSettings().expectedValueMs
    const sentAt = Date.now()
    const command = !stopping && duration && value ?
      {action: service, body: payload, value, sentAt, expiresAt: sentAt + duration} : null
    if (command) {
      expectedCommands.set(entity, command)
      scheduleExpectedExpiry()
      publishExpected(entity)
    }

    let response
    try {
      onDispatch?.()
      response = await ha.request('services/' + service, payload)
    } catch (error) {
      if (command && expectedCommands.get(entity) === command) {
        if (previous?.expiresAt > Date.now()) expectedCommands.set(entity, previous)
        else expectedCommands.delete(entity)
        scheduleExpectedExpiry()
        publishExpected(entity)
      }
      throw error
    }
    const result = response.find(state => state.entity_id === entity) ??
      await ha.request('states/' + entity)
    changedDuringSync?.add(entity)
    const next = {...readings}
    if (updateReading(next, entity, result)) {
      persistReadings(next, [entity])
      if (expectedCommands.has(entity)) return
    }
    engine.updateState(entity, scriptReading(entity))
  }

  async function run(script, hook, {event, failure, testState, entries, initReason = null, source = script.hooks[hook]} = {}) {
    if (!source.trim()) return null
    const test = Boolean(testState)
    const commandPolicy = {
      maxCommands: script.maxCommands ?? defaultCommandPolicy.maxCommands,
      commandOverflow: script.commandOverflow ?? defaultCommandPolicy.commandOverflow,
    }
    let requestedCommands = 0
    let dispatchedCommands = 0
    const countDispatch = () => { dispatchedCommands++ }
    let fetchCalls = 0
    const track = !test && hook !== 'console'
    const startedAt = track ? performance.now() : 0
    runningAutomatic = track
    let timedOut = false
    entries ??= []
    const objects = named(data.workspace.objects, 'alias')
    let result
    const controller = new AbortController()
    currentController = controller
    const configuredTimeout = script.timeout ?? 30
    const timeout = stopping ? Math.min(configuredTimeout || 8, 8) : configuredTimeout
    const deadline = timeout ? setTimeout(() => {
      timedOut = true
      controller.abort(new Error('Przekroczono limit ' + timeout + ' s.'))
    }, timeout * 1000) : undefined
    const log = (level, text) => record(script, hook, level, text, entries)
    try {
      const snapshot = Object.fromEntries([...new Set(Object.values(objects).map(({entity}) => entity))]
        .map(entity => [entity, scriptReading(entity, !test)]))
      if (engineConfiguration?.revision !== data.revision) {
        engineConfiguration = {revision: data.revision, workspace: {
          objects, libraries: named(data.workspace.libraries, 'name', item => item.code),
        }}
      }
      result = await engine.run({
        settings: data.engineSettings ?? defaultEngineSettings,
        configuration: engineConfiguration,
        liveStates: !test,
        signal: controller.signal,
        payload: {source, hook, commandPolicy, lifecycleInfo: lifecycle.info(script.id, initReason), states: snapshot,
          context: testState?.context ?? (Object.hasOwn(data.contexts, script.id) ? data.contexts[script.id] : {}),
          storage: testState?.storage ?? data.storage, trigger: event, failure,
          triggerAliases: eventTriggerAliases(script, data.workspace.objects)},
        async onMessage(message) {
          if (message.level) return log(message.level, message.text)
          const {method, args: [target, ...args]} = message
          if (method === 'set' || method === 'invert' || method === 'notify-mobile') {
            let notification
            let entity
            let action
            let body
            let valueType
            let inverted
            let previewValue
            if (method === 'notify-mobile') notification = mobileNotification(target, args[0])
            else {
              if (!Object.hasOwn(objects, target)) throw new Error('Nieznany alias: ' + target)
              const object = objects[target]
              if (object.readOnly) throw new Error('Obiekt tylko do odczytu: ' + target)
              entity = object.entity
              requireUnlocked(entity)
              valueType = object.type
              inverted = object.invert
              if (method === 'set' || test) {
                previewValue = method === 'invert' ? inverseValue(args[0], valueType, inverted) : args[0]
                const rawValue = invertBoolean(previewValue, inverted)
                const service = writeAction(entity, rawValue, valueType)
                action = service[0]
                body = service[1]
              }
            }
            if (requestedCommands >= commandPolicy.maxCommands) {
              if (commandPolicy.commandOverflow === 'skip') return false
              throw new Error('Przekroczono limit setValue() i notify.mobile() na wywołanie: ' + commandPolicy.maxCommands)
            }
            requestedCommands++
            if (test) {
              if (notification) {
                log('preview', 'Powiadomienie → ' + target + ' · ' + notification.body.message)
                return true
              }
              log('preview', target + ' → ' + JSON.stringify(previewValue))
              return {action, body}
            }
            const minuteLimit = script.maxCommandsPerMinute ?? defaultTrafficLimits.maxCommandsPerMinute
            if (!traffic.allowWrite(script.id, minuteLimit)) {
              if (commandPolicy.commandOverflow === 'skip') return false
              throw new Error('Przekroczono limit setValue() i notify.mobile() na minutę: ' + minuteLimit)
            }
            return commands.enqueue(async () => {
              if (method === 'invert') {
                requireUnlocked(entity)
                const value = inverseValue((expectedCommand(entity)?.value ?? readings[entity])?.state, valueType, inverted)
                const raw = invertBoolean(value, inverted)
                const [service, payload] = writeAction(entity, raw, valueType)
                await writeEntity(entity, service, payload, countDispatch)
                return true
              }
              if (!notification) await writeEntity(entity, action, body, countDispatch)
              else {
                countDispatch()
                await ha.request('services/' + notification.service, notification.body)
              }
              return true
            }, controller.signal)
          }
          if (method === 'fetch') {
            if (++fetchCalls > maxFetchCalls) throw new Error('Limit fetch() na wywołanie: ' + maxFetchCalls)
            return fetchForScript(target, controller.signal, test ? label => log('preview', 'fetch() → ' + label) : undefined)
          }
          if (method === 'history') {
            const [from, to] = args
            return requestHistory(objects, target, from, to, controller.signal)
          }
          throw new Error('Nieznana operacja.')
        },
      })
    } catch (error) {
      result = {error: error.message}
    } finally {
      controller.abort()
      clearTimeout(deadline)
      currentController = undefined
      runningAutomatic = false
    }
    if (track) lifecycle.finished(script.id, Date.now())
    if (result.error) log('error', result.error)
    const state = result.state && JSON.parse(result.state)
    if (test) {
      if (state) Object.assign(testState, state)
      return result.error ?? null
    }
    const next = {...data, logs: [...data.logs, ...entries].slice(-200)}
    if (state) {
      next.contexts = {...data.contexts, [script.id]: state.context}
      next.storage = state.storage
    }
    try {
      if (state || entries.length) persist(next)
    } catch (error) {
      if (track) invocations.record(script.id, hook, performance.now() - startedAt, 'error', undefined, event?.entityId, dispatchedCommands)
      throw error
    }
    if (track) invocations.record(script.id, hook, performance.now() - startedAt,
      timedOut ? 'timeout' : result.error ? 'error' : 'ok', undefined, event?.entityId, dispatchedCommands)
    if (hook !== 'console' && (hook !== 'onError' || result.error)) {
      statuses.set(script.id, {hook, error: result.error ?? null, timestamp: new Date().toISOString()})
    }
    publish('activity')
    return result.error ?? null
  }

  async function invoke(script, hook, options = {}) {
    const error = await run(script, hook, options)
    if (error && hook !== 'onError' && !resettingEngine && (!recovery || options.testState)) {
      await run(script, 'onError', {...options, failure: {message: error, hook}})
    }
    return error
  }

  function enqueue(script, task) {
    if (stopping || !active.has(script.id)) return
    let queue = triggers.get(script.id)
    if (queue) {
      if (script.strategy === 'skip') return
      if (script.strategy === 'latest') {
        pendingTriggers -= queue.length
        queue.length = 0
      } else if (task.hook === 'onEvent' && (script.eventThrottleMs ?? defaultTrafficLimits.eventThrottleMs)) {
        const pending = queue.findIndex(entry => entry.hook === 'onEvent')
        if (pending >= 0) {
          queue[pending] = task
          return
        }
      }
      if (queue.length >= 100 || pendingTriggers >= 512) return
      queue.push(task)
      pendingTriggers++
      return
    }
    if (pendingTriggers >= 512) return
    queue = [task]
    pendingTriggers++
    triggers.set(script.id, queue)
    function next() {
      serial(async () => {
        if (triggers.get(script.id) !== queue || stopping || !active.has(script.id)) return
        const {hook, event} = queue.shift()
        pendingTriggers--
        if (hook === 'onEvent') traffic.eventStarted(script.id, script.eventThrottleMs ?? defaultTrafficLimits.eventThrottleMs)
        try {
          await invoke(script, hook, {event})
        } finally {
          if (triggers.get(script.id) === queue) {
            if (queue.length) next()
            else triggers.delete(script.id)
          }
        }
      })
    }
    next()
  }

  function detachScript(id) {
    clearInterval(timers.get(id))
    timers.delete(id)
    pendingTriggers -= triggers.get(id)?.length ?? 0
    triggers.delete(id)
    traffic.cancelTriggers(id)
    active.delete(id)
  }

  function deactivate(script) {
    lifecycle.heartbeat([script.id], Date.now())
    detachScript(script.id)
    return invoke(script, 'onExit')
  }

  async function activate(script, reason) {
    if (active.has(script.id) || stopping) return
    const epoch = lifecycleEpoch
    const error = await invoke(script, 'onInit', {initReason: reason})
    if (stopping || epoch !== lifecycleEpoch) return
    if (error) {
      initFailures.set(script.id, error)
      return
    }
    lifecycle.activated(script.id, Date.now())
    initReasons.delete(script.id)
    active.add(script.id)
    if (script.interval && script.hooks.onCyclical.trim()) {
      timers.set(script.id, setInterval(() => enqueue(script, {hook: 'onCyclical'}), script.interval * 1000))
    }
  }

  function lifecycleSettings() {
    return data.lifecycleSettings ?? defaultLifecycleSettings
  }

  function recoveryDeadline() {
    return recovery?.at == null ? null : recovery.at + lifecycleSettings().graceSeconds * 1000
  }

  function pauseForHomeAssistant(reason, at = null) {
    const restart = reason === 'home_assistant_restart' || recovery?.reason === 'home_assistant_restart'
    recovery = {reason: restart ? 'home_assistant_restart' : reason, at}
    readingsReady = false
    lifecycleEpoch++
    lifecycle.heartbeat(active, Date.now())
    for (const id of active) detachScript(id)
    if (runningAutomatic) currentController?.abort(new Error('Home Assistant synchronizuje się po przerwie.'))
    publish('connection')
  }

  function observeUptime(states) {
    const entity = lifecycleSettings().uptimeEntity
    const at = Date.parse(states[entity]?.state)
    if (!Number.isFinite(at)) return
    const previous = lifecycle.boot()
    if (previous?.entity === entity && previous.at === at) return
    if ((previous?.entity === entity && previous.at !== at) ||
      (!previous && at + lifecycleSettings().graceSeconds * 1000 > Date.now())) {
      if (!recovery || recovery.reason !== 'home_assistant_restart') pauseForHomeAssistant('home_assistant_restart', at)
    }
    lifecycle.observeBoot(entity, at)
  }

  function homeAssistantLifecycle(phase, event) {
    if (stopping) return
    if (phase === 'stop') {
      lifecycle.observeStop()
      pauseForHomeAssistant('home_assistant_restart')
    } else {
      const at = Date.parse(event?.time_fired)
      const startedAt = Number.isFinite(at) ? at : Date.now()
      lifecycle.observeStarted(startedAt)
      pauseForHomeAssistant('home_assistant_restart', startedAt)
      refreshInBackground().catch(error => console.error('Synchronizacja stanów: ' + error.message))
    }
  }

  function checkCalendar() {
    if (stopping) return
    const now = new Date()
    const calendarRuns = {...data.calendarRuns}
    const due = data.workspace.scripts.filter(script => {
      if (!active.has(script.id) || !script.schedules.length || !script.hooks.onSchedule.trim()) return false
      const previous = calendarMarks(Object.hasOwn(calendarRuns, script.id) ? calendarRuns[script.id] : undefined)
      const marks = []
      for (const rule of script.schedules) {
        const key = calendarOccurrence(rule, now)
        if (key && previous[rule.id] !== key) marks.push([rule.id, key])
      }
      if (!marks.length) return false
      Object.defineProperty(calendarRuns, script.id, {
        value: {...previous, ...Object.fromEntries(marks)}, enumerable: true, configurable: true, writable: true,
      })
      return true
    })
    if (!due.length) return
    try {
      persist({...data, calendarRuns})
      for (const script of due) enqueue(script, {hook: 'onSchedule'})
    } catch (error) {
      console.error('Harmonogram skryptów: ' + error.message)
    }
  }

  function updateReading(readings, entity, state, timestamp, oldState) {
    const previous = readings[entity]
    const fromEvent = timestamp !== undefined
    const lastUpdated = state?.last_updated ?? timestamp ?? null
    if (previous?.lastUpdated && lastUpdated) {
      const age = Date.parse(lastUpdated) - Date.parse(previous.lastUpdated)
      if (age < 0 || (!fromEvent && age === 0 && ((previous.constraints && (!entity.startsWith('light.') || previous.light)) || previous.state !== state?.state))) return false
    }

    const value = state?.state ?? null
    let lastChanged = previous?.lastChanged ?? state?.last_changed ?? lastUpdated
    let previousState = previous?.previousState ?? null
    if (oldState !== undefined && oldState !== value) {
      previousState = oldState
      lastChanged = state?.last_changed ?? lastUpdated
    } else if (previous && previous.state !== value) {
      previousState = previous.state
      lastChanged = state?.last_changed ?? lastUpdated
    } else if (!fromEvent && state?.last_changed &&
      (!lastChanged || Date.parse(state.last_changed) > Date.parse(lastChanged))) {
      lastChanged = state.last_changed
      if (previous) previousState = null
    }
    const metadata = state?.attributes ? valueConstraints(state.attributes) : previous?.constraints ?? valueConstraints()
    const constraints = previous?.constraints &&
      previous.constraints.min === metadata.min && previous.constraints.max === metadata.max &&
      previous.constraints.step === metadata.step && previous.constraints.options.length === metadata.options.length &&
      previous.constraints.options.every((option, index) => option === metadata.options[index]) ? previous.constraints : metadata
    const next = {state: value, previousState, lastUpdated, lastChanged, constraints,
      friendlyName: state?.attributes?.friendly_name ?? previous?.friendlyName ?? null}
    if (entity.startsWith('light.')) {
      const light = state?.attributes ? lightAttributes(state.attributes) : previous?.light
      next.light = JSON.stringify(light) === JSON.stringify(previous?.light) ? previous?.light : light
      const oldLight = lightValue(previous?.state, previous?.light)
      const newLight = lightValue(value, next.light)
      next.previousLight = previous && JSON.stringify(oldLight) !== JSON.stringify(newLight) ?
        oldLight : previous?.previousLight ?? null
    }
    if (previous && Object.keys(next).every(key => next[key] === previous[key])) return false
    readings[entity] = next
    return true
  }

  function syncReadings(forceCatalog = false) {
    if (stopping) return Promise.resolve()
    if (!forceCatalog && !entityCatalog && !data.workspace.objects.length && (!lifecycleSettings().uptimeEntity || !ha.request)) {
      if (recovery?.fromSaved && recovery.at == null && !seenConnection) recovery.at = Date.now()
      readingsReady = true
      readingsError = null
      lastSyncStart = Date.now()
      return Promise.resolve()
    }
    if (readingsSync) return readingsSync
    const changed = new Set()
    const changedCatalog = new Map()
    changedDuringSync = changed
    catalogChangesDuringSync = changedCatalog
    const requestedAt = new Date().toISOString()
    const requestStarted = Date.now()
    const epoch = lifecycleEpoch
    readingsSync = (async () => {
      const states = named(await ha.request('states'), 'entity_id')
      if (stopping) return
      // A lifecycle event during this request requires a fresh snapshot.
      if (epoch !== lifecycleEpoch) return
      entityCatalog = new Map(Object.values(states).filter(state => entityPattern.test(state.entity_id))
        .map(state => [state.entity_id, state.attributes?.friendly_name ?? null]))
      for (const [entity, name] of changedCatalog) {
        if (name === undefined) entityCatalog.delete(entity)
        else entityCatalog.set(entity, name)
      }
      observeUptime(states)
      if (recovery?.fromSaved && recovery.at == null && !seenConnection) recovery.at = Date.now()
      if (startupSyncFailed && !recovery) pauseForHomeAssistant('home_assistant_reconnect', Date.now())
      startupSyncFailed = false
      const next = {...readings}
      const updated = []
      for (const entity of new Set(data.workspace.objects.map(item => item.entity))) {
        if (changed.has(entity)) continue
        if (Object.hasOwn(states, entity)) {
          if (updateReading(next, entity, states[entity])) updated.push(entity)
        } else if (!next[entity] || next[entity].state !== null) {
          const lastUpdated = next[entity]?.lastUpdated
          const absentAt = Date.parse(lastUpdated) > Date.parse(requestedAt) ? lastUpdated : requestedAt
          if (updateReading(next, entity, null, absentAt)) updated.push(entity)
        }
      }
      if (updated.length) persistReadings(next, updated)
      readingsReady = true
      readingsError = null
      readingsUpdatedAt = new Date().toISOString()
      lastSyncStart = requestStarted
    })().catch(error => {
      if (readingsError !== error.message) console.error('Odczyt monitorowanych encji: ' + error.message)
      readingsError = error.message
      if (lastSyncStart === null) startupSyncFailed = true
      throw error
    }).finally(() => {
      readingsSync = undefined
      changedDuringSync = undefined
      catalogChangesDuringSync = undefined
    })
    return readingsSync
  }

  async function activateReadyScripts() {
    if (!readingsReady || stopping) return
    const deadline = recoveryDeadline()
    if (recovery && (deadline === null || lastSyncStart == null || lastSyncStart < deadline)) return
    const resumed = recovery?.reason
    const epoch = lifecycleEpoch
    if (recovery) {
      recovery = null
      initFailures.clear()
      lifecycle.observeRecovery()
      publish('connection')
    }
    for (const script of data.workspace.scripts) {
      if (stopping || epoch !== lifecycleEpoch) break
      if (!script.enabled || active.has(script.id) || initFailures.has(script.id)) continue
      const reason = initReasons.get(script.id) ?? resumed ??
        (lifecycle.hasActivated(script.id) ? 'app_restart' : 'first_start')
      await activate(script, reason)
    }
    lifecycle.flush()
  }

  async function refreshReadings() {
    try {
      await syncReadings()
    } catch {
      // The last cache remains usable while the background worker retries.
    } finally {
      clearTimeout(readingsTimer)
      if (!stopping) {
        const deadline = recoveryDeadline()
        let delay = connected && !readingsError ? 60000 : 5000
        if (deadline !== null && !readingsError && (lastSyncStart === null || lastSyncStart < deadline)) {
          delay = Math.min(delay, Math.max(20, deadline - Date.now()))
        }
        readingsTimer = setTimeout(() => {
          refreshInBackground().catch(error => console.error('Synchronizacja stanów: ' + error.message))
        }, delay)
        readingsTimer.unref()
      }
    }
  }

  async function refreshInBackground() {
    await refreshReadings()
    if (readingsReady && !stopping && (recovery || data.workspace.scripts.some(script =>
      script.enabled && !active.has(script.id) && !initFailures.has(script.id)))) {
      await serial(activateReadyScripts)
    }
  }

  function stateChanged(event) {
    const {entity_id, new_state} = event.data
    if (stopping) return
    if (entityPattern.test(entity_id)) {
      const name = new_state ? new_state.attributes?.friendly_name ?? null : undefined
      catalogChangesDuringSync?.set(entity_id, name)
      if (name === undefined) entityCatalog?.delete(entity_id)
      else entityCatalog?.set(entity_id, name)
    }
    const objects = data.workspace.objects.filter(object => object.entity === entity_id)
    if (!objects.length || stopping) return
    changedDuringSync?.add(entity_id)
    const next = {...readings}
    const previousState = Object.hasOwn(event.data, 'old_state') ?
      event.data.old_state?.state ?? null : readings[entity_id]?.state
    const timestamp = event.time_fired ?? new Date().toISOString()
    if (updateReading(next, entity_id, new_state, timestamp, previousState)) persistReadings(next, [entity_id])
    for (const object of objects) {
      for (const script of data.workspace.scripts) {
        if (!active.has(script.id) || !script.hooks.onEvent.trim()) continue
        const tag = eventTriggerTag(script, object)
        if (tag === undefined) continue
        if (script.validEventsOnly && valueStatus(new_state?.state, object.type) !== 'valid') continue
        const task = {hook: 'onEvent', event: {entityId: entity_id, alias: object.alias, tag, tags: object.tags,
          timestamp, state: new_state?.state, previousState, type: object.type, invert: object.invert,
          ...(object.type === 'rgb' ? {light: next[entity_id]?.light,
            previousLight: event.data.old_state ? lightValue(previousState, lightAttributes(event.data.old_state.attributes)) :
              next[entity_id]?.previousLight} : {})}}
        traffic.throttleEvent(script.id, script.eventThrottleMs ?? defaultTrafficLimits.eventThrottleMs,
          task, next => {
            if (active.has(script.id) && data.workspace.objects.some(item =>
              item.alias === next.event.alias && item.entity === next.event.entityId)) enqueue(script, next)
          })
      }
    }
  }

  function commandEvent(command, payload, timestamp) {
    if (typeof command !== 'string' || !command.trim() || command.length > 120) return null
    return {command: command.trim(), payload: payload ?? null, timestamp}
  }

  function receiveCommand(event) {
    if (stopping || typeof event?.data?.script_id !== 'string') return
    const {script_id: id, command, payload} = event.data
    const script = data.workspace.scripts.find(script => script.id === id)
    if (!script || !active.has(id) || !script.hooks.onCommand?.trim()) return
    const input = commandEvent(command, payload, event.time_fired ?? new Date().toISOString())
    if (input && traffic.allowCommand(id, script.commandThrottleMs ?? defaultTrafficLimits.commandThrottleMs)) {
      enqueue(script, {hook: 'onCommand', event: input})
    }
  }

  function getScript(id) {
    const script = data.workspace.scripts.find(script => script.id === id)
    if (!script) throw new Error('Wybierz istniejący skrypt.')
    return script
  }

  function memory(id) {
    if (id !== null) getScript(id)
    return {
      context: id !== null && Object.hasOwn(data.contexts, id) ? data.contexts[id] : {},
      storage: data.storage,
    }
  }

  return {
    start() {
      invocations.start()
      if (data.workspace.scripts.some(script => script.enabled)) engine.prewarm(data.engineSettings ?? defaultEngineSettings)
      stopEvents = ha.subscribe(stateChanged, (status, error = null) => {
        if (stopping) return
        connected = status
        eventConnectionError = error
        if (!status && seenConnection) pauseForHomeAssistant('home_assistant_reconnect')
        if (status) {
          seenConnection = true
          if (recovery && recovery.at == null) {
            recovery.at = Date.now()
            lifecycleEpoch++
            readingsReady = false
          }
        }
        mobileTargetsUntil = 0
        publish('connection')
        refreshInBackground().catch(error => console.error('Synchronizacja stanów: ' + error.message))
      }, receiveCommand, homeAssistantLifecycle)
      activeHeartbeat = setInterval(() => lifecycle.heartbeat(active, Date.now()), 10000)
      activeHeartbeat.unref()
      calendarTimer = setInterval(checkCalendar, 1000)
      return serial(async () => {
        await refreshReadings()
        await activateReadyScripts()
      })
    },
    lifecycleStatus() {
      const deadline = recoveryDeadline()
      return {settings: lifecycleSettings(), reason: recovery?.reason ?? null,
        readyAfter: deadline == null ? null : new Date(deadline).toISOString()}
    },
    configureLifecycle(settings) {
      if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
      if (!validLifecycleSettings(settings)) {
        throw new Error('Podaj czas od 0 do 300 sekund i poprawne ID encji Uptime.')
      }
      persist({...data, lifecycleSettings: {graceSeconds: settings.graceSeconds, uptimeEntity: settings.uptimeEntity}})
      refreshInBackground().catch(error => console.error('Synchronizacja stanów: ' + error.message))
      return this.lifecycleStatus()
    },
    restartScript(id) {
      return serial(async () => {
        if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
        const script = getScript(id)
        if (!script.enabled) throw new Error('Włącz skrypt przed restartem.')
        if (active.has(id)) await deactivate(script)
        initFailures.delete(id)
        initReasons.set(id, 'script_restart')
        await activateReadyScripts()
        return {active: active.has(id), error: initFailures.get(id) ?? null}
      })
    },
    mobileTargets() {
      if (Date.now() < mobileTargetsUntil) return Promise.resolve(mobileTargets)
      if (mobileDiscovery) return mobileDiscovery
      mobileDiscovery = (async () => {
        const services = await ha.request('services')
        const notify = services.find(domain => domain.domain === 'notify')
        mobileTargets = Object.keys(notify?.services ?? {}).filter(name => /^mobile_app_[a-z0-9_]+$/.test(name))
          .map(name => 'notify.' + name).sort()
        mobileTargetsUntil = Date.now() + 60000
        return mobileTargets
      })().finally(() => { mobileDiscovery = undefined })
      return mobileDiscovery
    },
    subscribeLive(listener) {
      liveListeners.add(listener)
      return () => liveListeners.delete(listener)
    },
    connectionStatus() {
      return {connected, eventConnectionError, stabilizing: Boolean(recovery)}
    },
    workspaceRevision() {
      return data.revision
    },
    scriptStatuses() {
      return Object.fromEntries(statuses)
    },
    activity() {
      return {...this.connectionStatus(), logs: data.logs, statuses: this.scriptStatuses()}
    },
    snapshot() {
      return {workspace: data.workspace, revision: data.revision, ...this.activity()}
    },
    invocationStats(hours, entity) {
      const result = invocations.query(hours, entity)
      const labels = new Map(result.entities.map(entity => [entity, []]))
      for (const object of data.workspace.objects) {
        if (!labels.has(object.entity)) labels.set(object.entity, [])
        labels.get(object.entity).push(object.alias)
      }
      return {...result, entities: [...labels].map(([id, aliases]) => ({id, aliases})),
        ...this.connectionStatus(), scripts: data.workspace.scripts.map(({id, name}) => ({id, name}))}
    },
    async resetInvocationStats({id, entity}) {
      if (id != null) getScript(id)
      if (entity != null && (typeof entity !== 'string' || !entityPattern.test(entity))) {
        throw new Error('Nieprawidłowy identyfikator encji.')
      }
      if (id == null && entity == null) throw new Error('Wybierz skrypt lub encję.')
      await invocations.reset({id, entity})
    },
    clearLogs() {
      persist({...data, logs: []})
      publish('activity')
      return this.activity()
    },
    engineStatus() {
      return {settings: data.engineSettings ?? defaultEngineSettings, ...engine.status(),
        stateCache: {ready: readingsReady && !recovery, connected, updatedAt: readingsUpdatedAt, error: readingsError}}
    },
    configureEngine(settings) {
      if (!validEngineSettings(settings)) throw new Error('Ustaw stertę od 32 do 512 MiB i cache od 0 do 32 MiB.')
      return serial(async () => {
        if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
        const {heapMb, cacheMb} = settings
        const old = data.engineSettings ?? defaultEngineSettings
        if (old.heapMb !== heapMb || old.cacheMb !== cacheMb) {
          persist({...data, engineSettings: {heapMb, cacheMb}})
          await engine.reset()
          engine.prewarm(data.engineSettings)
        }
        return this.engineStatus()
      })
    },
    resetEngine(action) {
      if (!['worker', 'cache', 'states'].includes(action)) throw new Error('Nieznana operacja silnika.')
      if (action === 'worker') {
        resettingEngine = true
        currentController?.abort(new Error('Silnik został zresetowany.'))
      }
      return serial(async () => {
        if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
        if (action === 'worker') {
          try {
            await engine.reset()
            engine.prewarm(data.engineSettings ?? defaultEngineSettings)
          } finally {
            resettingEngine = false
          }
        } else if (action === 'cache') {
          engine.clearCache()
        } else {
          await syncReadings()
          await activateReadyScripts()
        }
        return this.engineStatus()
      })
    },
    aliasCatalog() {
      return {aliases: new Set(data.workspace.objects.map(object => object.alias)),
        tags: new Set(data.workspace.objects.flatMap(object => object.tags))}
    },
    tagMembers(tag) {
      if (typeof tag !== 'string' || !tag.trim() || tag.length > 80 || tag.trim() !== tag) {
        throw new Error('Podaj poprawną nazwę tagu.')
      }
      const aliases = []
      const available = []
      for (const object of data.workspace.objects) {
        (object.tags.includes(tag) ? aliases : available).push(object.alias)
      }
      const notes = data.workspace.tagNotes ?? {}
      return {aliases, available, notes: Object.hasOwn(notes, tag) ? notes[tag] : '', revision: data.revision}
    },
    async addTagMembers({tag, aliases, revision, notes}) {
      const members = this.tagMembers(tag)
      if (revision !== members.revision) throw new Error('Konfiguracja została zmieniona. Odśwież panel.')
      const known = new Set([...members.aliases, ...members.available])
      if (notes !== undefined && !validTagNotes(notes)) throw new Error('Notatka tagu może mieć do 8000 znaków.')
      if (!Array.isArray(aliases) || (!aliases.length && notes === undefined) || aliases.length > 200 || !aliases.every(alias => known.has(alias))) {
        throw new Error('Wybierz istniejące aliasy.')
      }
      const added = [...new Set(aliases)].filter(alias => !members.aliases.includes(alias))
      if (!added.length && (notes === undefined || notes === members.notes)) return {revision, added}
      const targets = new Set(added)
      const objects = data.workspace.objects.map(object =>
        targets.has(object.alias) ? {...object, tags: [...object.tags, tag]} : object)
      const workspace = {...data.workspace, objects}
      if (notes !== undefined) {
        const tagNotes = new Map(Object.entries(workspace.tagNotes ?? {}))
        if (notes) tagNotes.set(tag, notes)
        else tagNotes.delete(tag)
        workspace.tagNotes = Object.fromEntries(tagNotes)
      }
      return {revision: await this.update(workspace, revision), added}
    },
    async entities() {
      if (!entityCatalog) await syncReadings(true)
      return [...(entityCatalog ?? [])].map(([id, name]) => ({id, name}))
        .sort((a, b) => a.id.localeCompare(b.id))
    },
    objectValues(entities) {
      const objects = entities ? data.workspace.objects.filter(object => entities.has(object.entity)) : data.workspace.objects
      const lockedEntities = new Set(data.workspace.objects.filter(object => object.locked).map(object => object.entity))
      return named(objects, 'alias', ({entity, type, readOnly, invert}) => {
        const reading = readings[entity]
        const command = expectedCommand(entity)
        const expected = command?.value
        const current = expected ?? reading
        const locked = lockedEntities.has(entity)
        const writeType = readOnly || locked ? null : type === 'rgb' ? 'rgb' : writableType(entity)
        return {entity, writeType, locked, constraints: reading?.constraints ?? valueConstraints(), writeValue: valueOf(current?.state, writeType === 'select' ? 'text' : writeType, invert, current?.light),
          expectedValue: expected ? valueOf(expected.state, type, invert, expected.light) : null,
          expectedCommand: command ? {action: command.action, body: command.body, sentAt: command.sentAt, expiresAt: command.expiresAt} : null,
          value: valueOf(reading?.state, type, invert, reading?.light),
          previousValue: type === 'rgb' ? reading?.previousLight ?? null : valueOf(reading?.previousState, type, invert),
          ...(type === 'rgb' ? {light: lightCapabilities(reading?.light)} : {}),
          lastUpdated: reading?.lastUpdated ?? null,
          lastChanged: reading?.lastChanged ?? null, friendlyName: reading?.friendlyName ?? null}
      })
    },
    commandQueueStatus() {
      return commands.status()
    },
    configureCommands(settings) {
      if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
      if (!validCommandSettings(settings)) throw new Error('Ustaw odstęp od 25 do 60000 ms, kolejkę od 1 do 200 komend i czas wartości spodziewanej od 0 do 60000 ms.')
      const next = {...commandSettings(), gapMs: settings.gapMs, maxPending: settings.maxPending,
        expectedValueMs: settings.expectedValueMs ?? commandSettings().expectedValueMs}
      persist({...data, commandSettings: next})
      commands.configure(next)
      return commands.status()
    },
    setObjectValue({alias, entity, value}) {
      if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
      return commands.enqueue(async () => {
        const object = data.workspace.objects.find(item => item.alias === alias && item.entity === entity)
        if (!object) throw new Error('Powiązanie obiektu zmieniło się. Odśwież tabelę.')
        requireUnlocked(entity)
        if (object.readOnly) throw new Error('Obiekt tylko do odczytu: ' + alias)
        const [action, body] = writeAction(entity, invertBoolean(value, object.invert), object.type)
        await writeEntity(entity, action, body)
        const current = expectedCommand(entity)?.value ?? readings[entity]
        return {value: valueOf(current?.state, object.type, object.invert, current?.light)}
      })
    },
    setScriptEnabled({id, enabled, revision}) {
      if (typeof id !== 'string' || typeof enabled !== 'boolean') throw new Error('Nieprawidłowy stan skryptu.')
      if (!data.workspace.scripts.some(script => script.id === id)) throw new Error('Nie znaleziono skryptu.')
      const scripts = data.workspace.scripts.map(script => script.id === id ? {...script, enabled} : script)
      return this.update({...data.workspace, scripts}, revision)
    },
    scriptCategories() {
      const categories = new Map(categoryNames(data.workspace).map(name => [name, 0]))
      for (const {category} of data.workspace.scripts) {
        if (category) categories.set(category, categories.get(category) + 1)
      }
      return {revision: data.revision, categories: [...categories].map(([name, count]) => ({name, count}))}
    },
    async changeScriptCategory({action, name, nextName, revision}) {
      if (revision !== data.revision) throw new Error('Konfiguracja została zmieniona. Odśwież panel.')
      if (!['add', 'rename', 'remove'].includes(action) || !validCategory(name) ||
          (action === 'rename' && !validCategory(nextName))) throw new Error('Nieprawidłowa kategoria.')
      const categories = new Set(categoryNames(data.workspace))
      if (action !== 'add' && !categories.has(name)) throw new Error('Nie znaleziono kategorii.')
      const target = action === 'rename' ? nextName : name
      if (action === 'rename' && target === name) return this.scriptCategories()
      if (action !== 'remove' && categories.has(target)) throw new Error('Kategoria o tej nazwie już istnieje.')
      if (action !== 'add') categories.delete(name)
      if (action !== 'remove') categories.add(target)
      const scripts = action === 'add' ? data.workspace.scripts :
        data.workspace.scripts.map(script => script.category === name ?
          {...script, category: action === 'rename' ? target : null} : script)
      await this.update({...data.workspace, scripts, categories: [...categories]}, revision)
      return this.scriptCategories()
    },
    exportBackup() {
      return {
        format: backupFormat, version: backupVersion, createdAt: new Date().toISOString(),
        workspace: data.workspace, contexts: data.contexts, storage: data.storage,
        settings: {engine: data.engineSettings ?? defaultEngineSettings,
          commands: commandSettings(), lifecycle: lifecycleSettings()},
      }
    },
    restoreBackup({backup, revision, enableScripts = false}) {
      if (backup?.format !== backupFormat || backup.version !== backupVersion || !recordObject(backup.workspace) ||
          !recordObject(backup.contexts) || !Object.values(backup.contexts).every(recordObject) ||
          !recordObject(backup.storage) || typeof enableScripts !== 'boolean') {
        throw new Error('Nieprawidłowy format kopii Script Studio.')
      }
      const {engine: savedEngine, commands: savedCommands, lifecycle: savedLifecycle} = backup.settings ?? {}
      if (!recordObject(savedEngine) || !validEngineSettings(savedEngine) ||
          !validCommandSettings(savedCommands) || !validLifecycleSettings(savedLifecycle)) {
        throw new Error('Kopia zawiera nieprawidłowe ustawienia aplikacji.')
      }
      validate(backup.workspace)
      const workspace = {
        objects: backup.workspace.objects,
        libraries: backup.workspace.libraries,
        scripts: backup.workspace.scripts.map(script => ({...script, enabled: enableScripts && script.enabled})),
        categories: backup.workspace.categories,
        ...(backup.workspace.tagNotes === undefined ? {} : {tagNotes: backup.workspace.tagNotes}),
      }
      const restore = {
        contexts: backup.contexts, storage: backup.storage,
        engineSettings: {heapMb: savedEngine.heapMb, cacheMb: savedEngine.cacheMb},
        commandSettings: {gapMs: savedCommands.gapMs, maxPending: savedCommands.maxPending,
          expectedValueMs: savedCommands.expectedValueMs ?? defaultCommandSettings.expectedValueMs},
        lifecycleSettings: {graceSeconds: savedLifecycle.graceSeconds, uptimeEntity: savedLifecycle.uptimeEntity},
      }
      return this.update(workspace, revision, undefined, restore)
    },
    update(workspace, revision, rename, restore) {
      validate(workspace)
      workspace = {...workspace, categories: categoryNames(workspace), scripts: workspace.scripts.map(migrateSchedule)}
      return serial(async () => {
        if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
        if (revision !== data.revision) throw new Error('Konfiguracja została zmieniona. Odśwież panel.')
        if (rename !== undefined) {
          const {from, to} = rename ?? {}
          if (typeof from !== 'string' || typeof to !== 'string' || from === to ||
            !data.workspace.objects.some(object => object.alias === from) ||
            data.workspace.objects.some(object => object.alias === to) ||
            workspace.objects.some(object => object.alias === from) ||
            !workspace.objects.some(object => object.alias === to)) {
            throw new Error('Nieprawidłowa zmiana aliasu.')
          }
          workspace = {...workspace,
            scripts: workspace.scripts.map(script => ({...script,
              aliases: [...new Set(script.aliases.map(alias => alias === from ? to : alias))],
              hooks: Object.fromEntries(Object.entries(script.hooks).map(([name, code]) =>
                [name, renameAliasInCode(code, from, to)])),
            })),
            libraries: workspace.libraries.map(library => ({...library, code: renameAliasInCode(library.code, from, to)})),
          }
          validate(workspace)
        }
        const old = data.workspace.scripts
        const before = named(old, 'id')
        const after = named(workspace.scripts, 'id')
        function executionConfig(items, id) {
          if (!Object.hasOwn(items, id)) return null
          const {category, ...config} = items[id]
          return config
        }
        const changed = id => JSON.stringify(executionConfig(before, id)) !== JSON.stringify(executionConfig(after, id))
        if (!restore) {
          for (const script of old.filter(script => active.has(script.id) && changed(script.id))) {
            await deactivate(script)
          }
        }
        const monitored = new Set(workspace.objects.map(({entity}) => entity))
        const nextReadings = Object.fromEntries(Object.entries(readings).filter(([entity]) => monitored.has(entity)))
        const previousEntities = new Set(data.workspace.objects.map(object => object.entity))
        const newEntity = [...monitored].some(entity => !previousEntities.has(entity))
        const contexts = Object.fromEntries(Object.entries(restore?.contexts ?? data.contexts)
          .filter(([id]) => Object.hasOwn(after, id)))
        const previousLibraries = named(data.workspace.libraries, 'name')
        const now = new Date().toISOString()
        const libraries = workspace.libraries.map(({name, code, version, description = '', lastUpdated: savedDate}) => {
          const old = Object.hasOwn(previousLibraries, name) ? previousLibraries[name] : null
          const lastUpdated = restore && typeof savedDate === 'string' && Number.isFinite(Date.parse(savedDate)) ? savedDate :
            old && old.code === code && old.version === version &&
            (old.description ?? '') === description ? old.lastUpdated : now
          return {name, code, version, description, lastUpdated}
        })
        const calendarRuns = Object.fromEntries(Object.entries(restore ? {} : data.calendarRuns ?? {}).flatMap(([id, mark]) => {
          if (!Object.hasOwn(after, id)) return []
          const ids = new Set(after[id].schedules.map(rule => rule.id))
          const kept = Object.fromEntries(Object.entries(calendarMarks(mark)).filter(([ruleId]) => ids.has(ruleId)))
          return Object.keys(kept).length ? [[id, kept]] : []
        }))
        const previousEngine = data.engineSettings ?? defaultEngineSettings
        persist({...data, ...restore, workspace: {...workspace, libraries}, contexts, calendarRuns, revision: data.revision + 1})
        if (restore) {
          for (const id of active) detachScript(id)
          statuses.clear()
          initReasons.clear()
          initFailures.clear()
          commands.cancelPending()
          commands.configure(commandSettings())
          if (previousEngine.heapMb !== data.engineSettings.heapMb || previousEngine.cacheMb !== data.engineSettings.cacheMb) {
            await engine.reset()
          }
        }
        for (const script of workspace.scripts) {
          if (!script.enabled || (!restore && !changed(script.id))) continue
          initFailures.delete(script.id)
          const previous = Object.hasOwn(before, script.id) ? before[script.id] : null
          const reason = restore ? 'backup_restored' : previous?.enabled ? 'script_updated' :
            lifecycle.hasActivated(script.id) ? 'script_enabled' : 'first_start'
          initReasons.set(script.id, reason)
        }
        const scriptIds = new Set(workspace.scripts.map(script => script.id))
        invocations.retain(scriptIds)
        traffic.retain(scriptIds)
        lifecycle.retain(scriptIds)
        for (const id of initReasons.keys()) if (!scriptIds.has(id) || !after[id].enabled) initReasons.delete(id)
        for (const id of initFailures.keys()) if (!scriptIds.has(id) || !after[id].enabled) initFailures.delete(id)
        for (const entity of expectedCommands.keys()) {
          if (!monitored.has(entity)) expectedCommands.delete(entity)
        }
        scheduleExpectedExpiry()
        if (Object.keys(nextReadings).length !== Object.keys(readings).length) persistReadings(nextReadings)
        if (!monitored.size) readingsReady = true
        else if (newEntity) {
          readingsReady = false
          await refreshReadings()
        }
        publish('workspace')
        await activateReadyScripts()
        return data.revision
      })
    },
    memory,
    clearMemory({scope, id}) {
      return serial(() => {
        if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
        if (scope !== 'context' && scope !== 'storage') throw new Error('Nieznany zakres pamięci.')
        if (scope === 'context' || id !== null) getScript(id)
        const next = {...data}
        if (scope === 'context') {
          next.contexts = {...data.contexts}
          delete next.contexts[id]
        } else {
          next.storage = {}
        }
        persist(next)
        return memory(id)
      })
    },
    runConsole({id, source}) {
      return serial(async () => {
        if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
        const script = getScript(id)
        if (typeof source !== 'string' || !source.trim() || source.length > 100000) {
          throw new Error('Wpisz kod JavaScript (do 100 000 znaków).')
        }
        const entries = []
        const error = await run({...script, timeout: 30}, 'console', {source, entries})
        return {error, logs: entries, ...memory(id)}
      })
    },
    test({id, hook, alias, state, previousState, command, payload}) {
      return serial(async () => {
        if (stopping) throw new Error('Aplikacja jest zatrzymywana.')
        const script = data.workspace.scripts.find(script => script.id === id)
        if (!script || !hooks.includes(hook) || !script.hooks[hook]?.trim()) throw new Error('Zapisz kod wybranego podskryptu.')
        let event
        if (hook === 'onEvent') {
          const object = data.workspace.objects.find(item => item.alias === alias)
          if (!object || (state !== null && typeof state !== 'string')) {
            throw new Error('Wybierz alias obiektu testowego i podaj jego stan.')
          }
          if (previousState != null && typeof previousState !== 'string') throw new Error('Nieprawidłowy poprzedni stan.')
          event = {alias, state, previousState: previousState ?? readings[object.entity]?.state,
            tags: object.tags, type: object.type, invert: object.invert,
            ...(object.type === 'rgb' ? {light: readings[object.entity]?.light} : {}),
            tag: eventTriggerTag(script, object), timestamp: new Date().toISOString()}
        }
        if (hook === 'onCommand') {
          event = commandEvent(command, payload, new Date().toISOString())
          if (!event) throw new Error('Podaj nazwę komendy (do 120 znaków).')
        }
        const entries = []
        // Initialize isolated test memory before running a different hook.
        const testState = {}
        if (hook !== 'onInit') {
          const error = await invoke(script, 'onInit', {testState, entries, initReason: 'manual_test'})
          if (error) return {error, logs: entries}
        }
        const error = await invoke(script, hook, {testState, entries, event,
          initReason: hook === 'onInit' ? 'manual_test' : null,
          failure: hook === 'onError' ? {message: 'Błąd testowy', hook: 'onSchedule'} : undefined})
        return {error, logs: entries}
      })
    },
    stop() {
      stopping = true
      currentController?.abort(new Error('Zatrzymywanie aplikacji.'))
      commands.cancelPending()
      stopEvents?.()
      clearInterval(calendarTimer)
      clearTimeout(readingsTimer)
      clearInterval(activeHeartbeat)
      clearTimeout(expectedTimer)
      expectedCommands.clear()
      for (const interval of timers.values()) clearInterval(interval)
      triggers.clear()
      pendingTriggers = 0
      traffic.stop()
      return serial(async () => {
        try {
          for (const script of data.workspace.scripts.filter(script => active.has(script.id))) await deactivate(script)
        } finally {
          lifecycle.flush()
          await engine.reset()
          await commands.stop()
          await invocations.stop()
        }
      })
    },
  }
}
