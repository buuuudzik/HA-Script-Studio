import {prepareHookSource} from './hook-source.mjs'
import {expectedCommandValue, lightAttributes, lightCapabilities, lightValue, resolveLightToggle} from './light-value.mjs'
import {readFileSync} from 'node:fs'
import {builtinLibraries} from './builtin-libraries.mjs'
import {parentPort, workerData} from 'node:worker_threads'
import {Script, SourceTextModule, createContext} from 'node:vm'
import {valueConstraints, valueOf, valueStatus, writeAction} from './ha.mjs'
import {mobileNotification} from './mobile-notify.mjs'

const cacheLimit = workerData.cacheMb * 1024 * 1024
const codeCache = new Map()
const initializeMemory = new Script('JSON.parse(serializedMemory)')
let cacheBytes = 0
let cacheHits = 0
let workspace
let reply
let executing = false

const builtinSources = new Map(builtinLibraries.map(({name, file}) =>
  [name, readFileSync(new URL(file, import.meta.url), 'utf8')]))

function cacheStats() {
  return {entries: codeCache.size, bytes: cacheBytes, hits: cacheHits, heapUsed: process.memoryUsage().heapUsed}
}

function dropCache(key) {
  cacheBytes -= codeCache.get(key).bytes
  codeCache.delete(key)
}

function compiledModule(code, options, isHook) {
  const prepare = () => isHook ? prepareHookSource(code) : code
  if (!cacheLimit) return new SourceTextModule(prepare(), options)
  const key = options.identifier + '\0' + code
  const cached = codeCache.get(key)
  if (cached) {
    try {
      const module = new SourceTextModule(cached.source ?? code, {...options, cachedData: cached.data})
      codeCache.delete(key)
      codeCache.set(key, cached)
      cacheHits++
      return module
    } catch (error) {
      if (error.code !== 'ERR_VM_MODULE_CACHED_DATA_REJECTED') throw error
      dropCache(key)
    }
  }
  const prepared = prepare()
  const source = prepared === code ? undefined : prepared
  const module = new SourceTextModule(prepared, options)
  const data = module.createCachedData()
  const bytes = (key.length + (source?.length ?? 0)) * 2 + data.byteLength
  if (bytes <= cacheLimit) {
    while (codeCache.size >= 256 || cacheBytes + bytes > cacheLimit) {
      dropCache(codeCache.keys().next().value)
    }
    codeCache.set(key, {data, bytes, source})
    cacheBytes += bytes
  }
  return module
}

parentPort.on('message', message => {
  if (message.type === 'clear-cache') {
    codeCache.clear()
    cacheBytes = cacheHits = 0
    parentPort.postMessage({type: 'cache', stats: cacheStats()})
  } else if (message.type === 'run') {
    if (executing) {
      parentPort.postMessage({runId: message.runId, done: true, error: 'Silnik już wykonuje skrypt.'})
      return
    }
    executing = true
    if (message.workspace) workspace = message.workspace
    execute(message).catch(error => {
      reply = undefined
      parentPort.postMessage({runId: message.runId, done: true, error: String(error.message), stats: cacheStats()})
    }).finally(() => { executing = false })
  } else {
    reply?.(message)
  }
})

async function execute(job) {
  const {source, states, context: savedContext, storage: savedStorage, trigger, failure, triggerAliases, runId, hook, commandPolicy, lifecycleInfo} = job
  const {libraries, objects} = workspace
  const started = performance.now()
  const baseline = JSON.stringify({context: savedContext, storage: savedStorage})
  const sandbox = createContext({serializedMemory: baseline})
  const {context, storage} = initializeMemory.runInContext(sandbox)
  delete sandbox.serializedMemory
  const pending = new Map()
  const operations = []
  const pauses = new Set()
  let sequence = 0
  let finished = false
  let generatedCommands = 0

  reply = ({type, runId: idForRun, id, result, error, entity, state}) => {
    if (runId !== idForRun) return
    if (type === 'object-state') {
      states[entity] = state
      return
    }
    const task = pending.get(id)
    if (!task) return
    pending.delete(id)
    if (error) task.reject(new Error(error))
    else task.resolve(result)
  }

  function call(method, ...args) {
    if (finished) throw new Error('Wywołanie zostało zakończone.')
    const id = ++sequence
    const operation = new Promise((resolve, reject) => {
      pending.set(id, {resolve, reject})
      parentPort.postMessage({runId, id, method, args})
    })
    // Also wait for writes launched without await before committing state.
    operation.catch(() => {})
    operations.push(operation)
    return operation
  }

  function reserveCommand() {
    if (generatedCommands < commandPolicy.maxCommands) {
      generatedCommands++
      return true
    }
    if (commandPolicy.commandOverflow === 'skip') return false
    throw new Error('Przekroczono limit setValue() i notify.mobile() na wywołanie: ' + commandPolicy.maxCommands)
  }

  const lifecycle = Object.freeze({
    getReason: () => lifecycleInfo.reason,
    getLastActiveAt: () => lifecycleInfo.lastActiveAt,
    getInactiveMs: () => lifecycleInfo.inactiveMs,
    getLastRunAt: () => lifecycleInfo.lastRunAt,
    getLastRunAgeMs: () => lifecycleInfo.lastRunAgeMs,
    getHomeAssistantStartedAt: () => lifecycleInfo.homeAssistantStartedAt,
    getInfo: () => ({...lifecycleInfo}),
  })

  const notify = Object.freeze({
    mobile(target, options) {
      const operation = (async () => {
        mobileNotification(target, options)
        if (!reserveCommand()) return false
        return call('notify-mobile', target, options)
      })()
      operation.catch(() => {})
      return operation
    },
  })

  function binding(alias) {
    if (typeof alias !== 'string' || !Object.hasOwn(objects, alias)) throw new Error('Nieznany alias: ' + alias)
    return objects[alias]
  }

  function writeObject(alias, method, value) {
    const {entity, type, readOnly} = binding(alias)
    const command = (async () => {
      if (readOnly) throw new Error('Obiekt tylko do odczytu: ' + alias)
      if (method === 'set') writeAction(entity, value, type)
      if (!reserveCommand()) return false
      const result = await call(method, alias, value)
      if (result === false) return false
      if (result?.action) {
        const before = states[entity]
        const [action, body] = resolveLightToggle(result.action, result.body, before?.state)
        const value = expectedCommandValue(action, body, before?.state, before?.light)
        if (!value) return
        const light = value.light ?? before?.light
        const changed = value.state !== before?.state
        const previousLight = JSON.stringify(lightValue(before?.state, before?.light)) !==
          JSON.stringify(lightValue(value.state, light)) ? lightValue(before?.state, before?.light) : before?.previousLight
        const now = new Date().toISOString()
        states[entity] = {...before, ...value, light, previousLight, last_updated: now,
          previous_state: changed ? before?.state : before?.previous_state,
          last_changed: changed ? now : before?.last_changed}
      }
    })()
    command.catch(() => {})
    return command
  }

  function getObject(alias) {
    const {entity, type, invert} = binding(alias)
    const current = () => {
      const reading = states[entity]
      return reading?.expected?.expiresAt > Date.now() ? reading.expected : reading
    }
    const getValue = () => {
      const reading = current()
      return valueOf(reading?.state, type, invert, reading?.light)
    }
    const getValueStatus = () => valueStatus(current()?.state, type)
    return Object.freeze({
      getAlias: () => alias,
      getEntityId: () => entity,
      getValue,
      getValueConstraints: () => valueConstraints(states[entity]?.attributes ?? states[entity]?.constraints),
      getValueStatus,
      isValueValid: () => getValueStatus() === 'valid',
      getPreviousValue: () => type === 'rgb' ? states[entity]?.previousLight ?? null : valueOf(states[entity]?.previous_state, type, invert),
      ...(type === 'rgb' ? {getLightCapabilities: () => lightCapabilities(states[entity]?.light)} : {}),
      getLastChanged: () => states[entity]?.last_changed ?? null,
      getLastUpdated: () => states[entity]?.last_updated ?? null,
      toJSON: () => ({
        alias, entityId: entity, value: getValue(),
        valueStatus: getValueStatus(),
      }),
      setValue: value => writeObject(alias, 'set', value),
      inverseValue: () => writeObject(alias, 'invert', current()?.state),
    })
  }

  const object = Object.freeze({
    get: getObject,
    setValue: (alias, value) => getObject(alias).setValue(value),
    getTriggerAliases: () => [...triggerAliases],
    getByTags(tagOrList, {match = 'all'} = {}) {
      const tags = Array.isArray(tagOrList) ? tagOrList : [tagOrList]
      if (!tags.every(tag => typeof tag === 'string' && tag.trim())) {
        throw new Error('Tagi muszą być niepustym tekstem.')
      }
      if (match !== 'all' && match !== 'any') throw new Error('Tryb dopasowania to all lub any.')
      if (!tags.length) return {}
      const aliases = Object.entries(objects).filter(([, object]) => {
        const hasTag = tag => object.tags.includes(tag.trim())
        return match === 'all' ? tags.every(hasTag) : tags.some(hasTag)
      })
      return Object.fromEntries(aliases.map(([alias]) => [alias, getObject(alias)]))
    },
  })

  const history = Object.freeze({
    async get(aliasOrList, range = {}) {
      const multiple = Array.isArray(aliasOrList)
      const aliases = multiple ? [...new Set(aliasOrList)] : [aliasOrList]
      const bindings = aliases.map(binding)
      const now = Date.now()
      const from = new Date(range.from ?? now - 86400000).toISOString()
      const to = new Date(range.to ?? now).toISOString()
      if (from >= to) throw new Error('Zakres historii wymaga from wcześniejszego niż to.')
      if (!aliases.length) return {}
      const series = await call('history', aliases, from, to)
      const entries = bindings.map(({entity, type, invert}) => (series[entity] ?? []).map(entry => ({
        value: valueOf(entry.state, type, invert, type === 'rgb' ? lightAttributes(entry.attributes) : undefined),
        timestamp: entry.last_changed ?? entry.last_updated,
        lastUpdated: entry.last_updated ?? entry.last_changed,
      })))
      return multiple ? Object.fromEntries(aliases.map((alias, index) => [alias, entries[index]])) : entries[0]
    },
  })

  const eventData = trigger ? {
    value: valueOf(trigger.state, trigger.type, trigger.invert, trigger.light),
    valueStatus: trigger.command === undefined ? valueStatus(trigger.state, trigger.type) : null,
    previousValue: trigger.type === 'rgb' && Object.hasOwn(trigger, 'previousLight') ? trigger.previousLight :
      valueOf(trigger.previousState, trigger.type, trigger.invert, trigger.light),
    alias: trigger.alias ?? null,
    tag: trigger.tag ?? null,
    tags: trigger.tags ?? [],
    timestamp: trigger.timestamp,
    ...(trigger.command !== undefined ? {command: trigger.command, payload: trigger.payload} : {}),
  } : null

  function eventAlias() {
    if (eventData.alias === null) throw new Error('Zdarzenie nie ma aliasu obiektu.')
    return eventData.alias
  }

  const event = eventData ? Object.freeze({
    getValue: () => eventData.value,
    getValueStatus: () => eventData.valueStatus,
    isValueValid: () => eventData.valueStatus === 'valid',
    getPreviousValue: () => eventData.previousValue,
    getAlias: () => eventData.alias,
    async setObjectValue(value) {
      return object.setValue(eventAlias(), value)
    },
    async inverseObjectValue() {
      return getObject(eventAlias()).inverseValue()
    },
    getTag: () => eventData.tag,
    getTags: () => [...eventData.tags],
    getTimestamp: () => eventData.timestamp,
    getCommand: () => eventData.command ?? null,
    getPayload: () => eventData.command === undefined ? null : structuredClone(eventData.payload),
    toJSON: () => structuredClone(eventData),
  }) : null

  function emit(level, args) {
    const text = args.map(value => {
      if (typeof value === 'string') return value
      try { return JSON.stringify(value) ?? String(value) } catch { return String(value) }
    }).join(' ')
    if (!finished) parentPort.postMessage({runId, level, text: text.slice(0, 4000)})
  }

  function scriptFetch(url, options = {}) {
    const operation = (async () => {
      if (typeof url !== 'string' || (options.body != null && typeof options.body !== 'string')) {
        throw new TypeError('fetch() przyjmuje adres i opcjonalną treść jako tekst.')
      }
      const {body, method, headers, redirect} = options
      const request = new Request(url, {body, method, headers, redirect})
      const reply = await call('fetch', {
        url: request.url, method: request.method, headers: Array.from(request.headers),
        body: body ?? undefined, redirect: request.redirect,
      })
      const response = new Response(reply.body, reply)
      Object.defineProperties(response, {
        url: {value: reply.url},
        redirected: {value: reply.redirected},
      })
      return response
    })()
    operation.catch(() => {})
    return operation
  }

  Object.assign(sandbox, {
    ctx: context, context, storage, object, history, event, lifecycle, notify, fetch: scriptFetch,
    error: failure ? Object.freeze(failure) : null,
    log: (...args) => emit('log', args),
    alert: (...args) => emit('alert', args),
    pause(ms) {
      if (!Number.isFinite(ms) || ms < 0 || ms > 2147483647) {
        throw new RangeError('pause(ms) wymaga od 0 do 2147483647 ms.')
      }
      if (finished) throw new Error('Wywołanie zostało zakończone.')
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          pauses.delete(timer)
          resolve()
        }, ms)
        pauses.add(timer)
      })
    },
  })
  const modules = new Map()
  function library(name) {
    if (!modules.has(name)) {
      const code = builtinSources.get(name) ?? (Object.hasOwn(libraries, name) ? libraries[name] : undefined)
      if (code === undefined) throw new Error('Nieznana biblioteka: ' + name)
      modules.set(name, compile(code, name))
    }
    return modules.get(name)
  }
  function compile(code, identifier, isHook = false) {
    return compiledModule(code, {
      context: sandbox, identifier,
      async importModuleDynamically(name) {
        const module = library(name)
        if (module.status === 'unlinked') await module.link(library)
        if (module.status === 'linked') await module.evaluate()
        return module
      },
    }, isHook)
  }

  let failureMessage
  try {
    const module = compile(source, 'hook:' + hook, true)
    await module.link(library)
    await module.evaluate()
  } catch (error) {
    failureMessage = String(error?.message ?? error)
  }
  await Promise.allSettled(operations)
  finished = true
  for (const timer of pauses) clearTimeout(timer)
  reply = undefined
  try {
    const state = JSON.stringify({context, storage}, (_key, value) => {
      if (['undefined', 'function', 'symbol', 'bigint'].includes(typeof value)
          || (typeof value === 'number' && !Number.isFinite(value))) {
        throw new Error('ctx i storage wymagają wartości zgodnych z JSON.')
      }
      return value
    })
    if (Buffer.byteLength(state) > 1024 * 1024) throw new Error('Limit ctx i storage wynosi 1 MiB.')
    parentPort.postMessage({runId, done: true, state: state === baseline ? undefined : state,
        error: failureMessage, elapsed: performance.now() - started, stats: cacheStats()})
  } catch (error) {
    parentPort.postMessage({runId, done: true, error: String(error.message),
        elapsed: performance.now() - started, stats: cacheStats()})
  }
}
