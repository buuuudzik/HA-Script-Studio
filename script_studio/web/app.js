import {colorFields} from '../light-value.mjs'
import {helpText, hookHelp} from './hook-help.js'
import {builtinLibraries} from '../builtin-libraries.mjs'
import {backupFormat, backupMaxBytes, backupVersion} from '../backup-format.mjs'
import {language, languagePreference, languages, setLanguagePreference, t} from './locale.js'
import {duplicateScript} from './script-copy.js'
import {createLiveClient} from './live-client.js'
import {nextSort, sortedRows, timeValue} from './table-sort.js'
import {mountEditor, showLintIssues} from './code-editor.js'
import {eventTriggerAliases, hooks} from '../event-triggers.mjs'

let aboutVersion = '—'
void fetch('./api/version').then(async response => {
  if (!response.ok) return
  const {version} = await response.json()
  if (typeof version !== 'string' || !version) return
  aboutVersion = version
  for (const field of document.querySelectorAll('[data-app-version]')) field.textContent = version
}).catch(() => {})

const keys = {objects: 'alias', libraries: 'name', scripts: 'id'}
const panel = document.querySelector('#panel')
const message = document.querySelector('#message')
const tabLabels = {objects: 'Obiekty', libraries: 'Biblioteki', scripts: 'Skrypty', console: 'Konsola',
  invocations: 'Wywołania', logs: 'Logi', guide: 'Instrukcja', settings: 'Ustawienia'}
let tab = 'objects'
let selected = -1
let scriptQuery = ''
let scriptCategory = ''
let groupScripts = false
let objectQuery = ''
let showObjectEntities = false
try {
  showObjectEntities = localStorage.getItem('script-studio:show-object-entities') === 'true'
} catch {
  // The preference still works for this session when browser storage is unavailable.
}
let logQuery = ''
let logLevel = ''
let editorOpen = false
let scriptDraft
let hookLayout = 'single'
let visibleHooks
let consoleScriptId = ''
let consoleSource = ''
const openMemory = {context: true, storage: true}
let snapshot
let refreshView
let polling = false
let consumeObjects
let consumeActivity
let liveObjects = Object.create(null)
let liveRevision = -1
let publishedRevision = -1
let syncingWorkspace = false
let changingScriptState = false
let scriptStateListeners = new Map()
const codeEditors = []
const mobileTargets = []
let mobileTargetsUntil = 0

function refreshMobileTargets() {
  if (Date.now() < mobileTargetsUntil) return
  mobileTargetsUntil = Date.now() + 60000
  api('mobile-targets').then(({targets}) => {
    mobileTargets.splice(0, mobileTargets.length, ...targets)
  }).catch(() => { mobileTargetsUntil = Date.now() + 5000 })
}

function el(tag, text, attrs = {}) {
  const element = document.createElement(tag)
  if (text != null) element.textContent = text
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value)
  return element
}

function button(text, action) {
  const result = el('button', text, {type: 'button'})
  result.addEventListener('click', action)
  return result
}

function notice(text) {
  const target = panel.querySelector('dialog[open] .modal-message') ?? message
  target.hidden = !text
  target.textContent = text
}

async function api(path, method = 'GET', body) {
  const response = await fetch('api/' + path, {
    method,
    headers: body ? {'Content-Type': 'application/json'} : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(t(result.error))
  return result
}

async function refresh() {
  snapshot = await api('workspace')
  showConnection(snapshot)
}

function showConnection({connected, eventConnectionError, stabilizing}) {
  document.querySelector('#connection').textContent = stabilizing ? t('Oczekiwanie na stabilizację Home Assistant…') :
    connected ? t('Odbiór zdarzeń HA aktywny') :
    (eventConnectionError ? t(eventConnectionError) : t('Łączenie ze strumieniem zdarzeń HA…'))
}

async function refreshSharedWorkspace() {
  if (!snapshot || syncingWorkspace || changingScriptState || editorOpen || publishedRevision < 0 || publishedRevision === snapshot.revision ||
    !['objects', 'scripts', 'libraries'].includes(tab)) return
  syncingWorkspace = true
  try {
    const data = await api('workspace')
    if (!editorOpen && !changingScriptState && data.revision !== snapshot.revision) {
      snapshot = data
      if (['objects', 'scripts', 'libraries'].includes(tab)) render()
    }
  } catch (error) {
    notice(error.message)
  } finally {
    syncingWorkspace = false
  }
}

const live = createLiveClient(api, frame => {
  if (Number.isInteger(frame.revision)) {
    publishedRevision = frame.type === 'connection' ? frame.revision : Math.max(publishedRevision, frame.revision)
    refreshSharedWorkspace()
  }
  if (frame.type === 'connection') showConnection(frame)
  if (frame.type === 'activity') {
    showConnection(frame.activity)
    consumeActivity?.(frame.activity)
  }
  if (frame.type === 'objects') {
    if (frame.full) {
      liveRevision = frame.revision
      liveObjects = Object.assign(Object.create(null), frame.values)
    } else if (frame.revision === liveRevision) {
      Object.assign(liveObjects, frame.values)
    } else return
    if (frame.revision === snapshot?.revision) consumeObjects?.(frame.full ? liveObjects : frame.values)
  }
}, () => {
  document.querySelector('#connection').textContent = t('Ponowne łączenie z Script Studio…')
})

function input(labelText, name, value, attrs = {}) {
  const field = el('input', null, {name, ...attrs})
  if (attrs.type === 'checkbox') field.checked = Boolean(value)
  else field.value = value ?? ''
  const label = el('label', labelText)
  label.append(field)
  return label
}

function select(labelText, name, value, options) {
  const field = el('select', null, {name})
  for (const [id, title] of options) field.append(el('option', title, {value: id}))
  field.value = value
  const label = el('label', labelText)
  label.append(field)
  return label
}

function editor(name, value, onChange) {
  const field = el('textarea', null, {name, hidden: '', 'aria-label': name === 'code' ? t('Kod biblioteki') : name === 'consoleSource' ? t('Kod konsoli') : name})
  field.value = value ?? ''
  const block = el('div', null, {class: 'code-block'})
  const area = el('div', null, {class: 'code-editor'})
  const lintStatus = el('span', null, {class: 'lint-status', role: 'status'})
  const toolbar = el('div', null, {class: 'code-toolbar'})
  const fullscreenTitle = t('Pełny ekran')
  const fullscreen = el('dialog', null, {
    class: 'code-fullscreen', 'aria-label': fullscreenTitle + ' · ' + field.getAttribute('aria-label'),
  })
  const feedback = el('p', null, {class: 'modal-message', role: 'status', hidden: ''})
  const {objects, libraries} = snapshot.workspace
  const catalog = {
    aliases: objects.map(object => object.alias),
    tags: [...new Set(objects.flatMap(object => object.tags))],
    libraries: [...builtinLibraries, ...libraries].map(library => library.name),
    mobileTargets,
  }
  refreshMobileTargets()
  const view = mountEditor(area, field, api, lintStatus, catalog, onChange)
  codeEditors.push(view)
  field.value = view.state.doc.toString()
  const format = button(t('Formatuj kod'), async () => {
    const doc = view.state.doc
    format.disabled = true
    try {
      const result = await api('code/format', 'POST', {source: doc.toString()})
      if (view.dom.isConnected && view.state.doc === doc && result.source !== doc.toString()) {
        view.dispatch({changes: {from: 0, to: doc.length, insert: result.source}})
      }
    } catch (error) {
      if (fullscreen.open) {
        feedback.textContent = error.message
        feedback.hidden = false
      } else if (view.dom.isConnected) notice(error.message)
    } finally {
      format.disabled = false
    }
  })
  const toggleFullscreen = button(fullscreenTitle, () => {
    if (fullscreen.open) {
      fullscreen.close()
      return
    }
    fullscreen.append(toolbar, feedback, content)
    fullscreen.showModal()
    toggleFullscreen.textContent = t('Wyjdź z pełnego ekranu')
    view.focus()
    view.requestMeasure()
  })
  toggleFullscreen.setAttribute('aria-haspopup', 'dialog')
  fullscreen.addEventListener('close', () => {
    if (!block.isConnected || fullscreen.open) return
    block.prepend(toolbar, content)
    feedback.hidden = true
    toggleFullscreen.textContent = fullscreenTitle
    toggleFullscreen.focus({preventScroll: true})
    view.requestMeasure()
  })
  toolbar.append(format, lintStatus, button(t('Pokaż diagnostykę'), () => showLintIssues(view)), toggleFullscreen)
  const help = Object.hasOwn(hookHelp, name) ? hookHelp[name] : null
  const content = help ? el('div', null, {class: 'code-with-help'}) : area
  if (help) {
    const panel = el('aside', null, {class: 'hook-help', id: 'hook-help-' + name, hidden: ''})
    const label = t('Pomoc podskryptu') + ' · ' + name
    panel.setAttribute('aria-label', label)
    const toggle = button('?', () => {
      panel.hidden = !panel.hidden
      toggle.setAttribute('aria-expanded', String(!panel.hidden))
    })
    toggle.className = 'hook-help-toggle'
    toggle.title = label
    toggle.setAttribute('aria-label', label)
    toggle.setAttribute('aria-controls', panel.id)
    toggle.setAttribute('aria-expanded', 'false')
    const pre = el('pre')
    pre.append(el('code', help.example))
    panel.append(el('h4', name), el('p', helpText(help, language)),
      el('p', t('Przykład')), pre)
    toolbar.append(toggle)
    content.append(area, panel)
  }
  block.append(toolbar, content, field, fullscreen)
  return block
}

function destroyEditors() {
  for (const view of codeEditors.splice(0)) view.destroy()
}

function logList(entries, list) {
  list.replaceChildren()
  if (!entries.length) list.append(el('p', t('Brak wpisów.')))
  for (const {timestamp, script, hook, level, text} of [...entries].reverse()) {
    const row = el('div', null, {class: 'log', 'data-level': level})
    row.append(el('strong', [new Date(timestamp).toLocaleString(language), script, hook, level].join(' · ')), document.createTextNode(text))
    list.append(row)
  }
}

const csv = value => (value ?? []).join(', ')
const randomId = () => 's_' + Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2, '0')).join('')

function read(form, item) {
  const fields = new FormData(form)
  const get = name => fields.get(name)
  if (tab === 'objects') return {alias: get('alias').trim(), entity: get('entity').trim(),
    tags: fields.getAll('tags'), type: get('type'), readOnly: get('access') === 'readOnly',
    invert: fields.has('invert'), locked: fields.has('locked'), notes: get('notes'), description: get('description').trim()}
  if (tab === 'libraries') return {name: get('name').trim(), version: get('version').trim(),
    description: get('description').trim(), code: get('code')}
  return {
    id: item.id ?? randomId(), name: get('name').trim(), category: get('category').trim() || null, enabled: fields.has('enabled'),
    aliases: fields.getAll('aliases'), tags: fields.getAll('tags'),
    interval: get('interval') ? Number(get('interval')) : null,
    schedules: Array.from(form.querySelectorAll('[data-schedule-rule]'), rule => ({
      id: rule.dataset.scheduleRule,
      time: rule.querySelector('[name="scheduleTime"]').value,
      date: rule.querySelector('[name="scheduleDate"]').value || null,
      timeZone: rule.querySelector('[name="scheduleZone"]').value.trim(),
      weekdays: Array.from(rule.querySelectorAll('[name="scheduleDay"]:enabled'), field => Number(field.value)),
    })),
    timeout: get('timeout') ? Number(get('timeout')) : null,
    eventThrottleMs: Number(get('eventThrottleMs')),
    commandThrottleMs: Number(get('commandThrottleMs')),
    maxCommands: Number(get('maxCommands')),
    maxCommandsPerMinute: Number(get('maxCommandsPerMinute')),
    commandOverflow: get('commandOverflow'),
    strategy: get('strategy'), validEventsOnly: fields.has('validEventsOnly'), hooks: Object.fromEntries(hooks.map(hook => [hook, get(hook)])),
  }
}

function openTagEditor(initialTag) {
  const dialog = el('dialog', null, {class: 'tag-dialog tag-manager', 'aria-label': t('Zarządzaj tagami')})
  const body = el('div', null, {class: 'tag-dialog-body'})
  const header = el('div', null, {class: 'modal-heading'})
  const close = button('×', () => dialog.close())
  close.className = 'modal-close'
  close.setAttribute('aria-label', t('Zamknij'))
  header.append(el('h2', initialTag ?? t('Zarządzaj tagami')), close)
  const content = el('div')
  const feedback = el('p', null, {role: 'status'})
  let sequence = 0
  let busy = false
  let changedWorkspace = false
  const tags = [...new Set([...snapshot.workspace.objects.flatMap(object => object.tags),
    ...Object.keys(snapshot.workspace.tagNotes ?? {})])]
    .sort((a, b) => a.localeCompare(b, language))
  const tagPicker = initialTag === undefined ? searchablePicker(t('Tagi'), () =>
    tags.map(value => ({value, label: value})), {placeholder: t('Szukaj tagu…'), onPick: load}) : null

  async function load(tag, selected = [], draftNotes) {
    const request = ++sequence
    content.replaceChildren(el('p', t('Pobieranie aliasów…')))
    try {
      const {aliases, available, revision, notes = ''} = await api('tag-aliases?' + new URLSearchParams({tag}))
      if (!dialog.open || request !== sequence) return
      const list = aliases.length ? el('ul', null, {class: 'tag-members'}) : el('p', t('Brak aliasów z tym tagiem.'))
      for (const alias of [...aliases].sort((a, b) => a.localeCompare(b, language))) list.append(el('li', alias))
      content.replaceChildren(el('h3', t('Przypisane aliasy')), list)
      const form = el('form')
      const noteLabel = el('label', t('Notatka tagu'))
      const noteField = el('textarea', null, {rows: 3, maxlength: 8000, name: 'tagNotes'})
      noteField.value = draftNotes ?? notes
      noteLabel.append(noteField)
      form.append(noteLabel)
      if (available.length) {
        form.append(referencePicker(t('Dodaj aliasy do tagu'), 'member',
          selected.filter(alias => available.includes(alias)), available))
      } else form.append(el('p', t('Brak kolejnych aliasów do przypisania.')))
      const save = el('button', t('Zapisz'), {type: 'submit'})
      let queued = []
      const selection = () => {
        queued = new FormData(form).getAll('member')
        save.disabled = busy || (!queued.length && noteField.value.trim() === notes)
        save.textContent = noteField.value.trim() === notes && queued.length ? t('Przypisz wybrane aliasy') : t('Zapisz')
      }
      form.append(save)
      form.addEventListener('input', selection)
      selection()
      form.addEventListener('submit', async event => {
        event.preventDefault()
        if (save.disabled) return
        busy = true
        close.disabled = true
        if (tagPicker) tagPicker.field.disabled = true
        selection()
        const requested = queued
        const updatedNotes = noteField.value.trim()
        feedback.textContent = ''
        try {
          const result = await api('tag-aliases', 'PUT', {tag, aliases: requested, revision, notes: updatedNotes})
          changedWorkspace ||= result.revision !== revision
          if (result.revision !== revision && snapshot.revision === revision) {
            const tagNotes = new Map(Object.entries(snapshot.workspace.tagNotes ?? {}))
            if (updatedNotes) tagNotes.set(tag, updatedNotes)
            else tagNotes.delete(tag)
            snapshot.workspace.tagNotes = Object.fromEntries(tagNotes)
            const added = new Set(result.added)
            for (const object of snapshot.workspace.objects) if (added.has(object.alias)) object.tags.push(tag)
            snapshot.revision = result.revision
            panel.querySelector('.script-form')?.dispatchEvent(new Event('studio:object-tags'))
          }
          feedback.textContent = t('Zapisano.')
          await load(tag)
        } catch (error) {
          feedback.textContent = error.message
          if (error.message === t('Konfiguracja została zmieniona. Odśwież panel.')) await load(tag, requested, updatedNotes)
        } finally {
          busy = false
          close.disabled = false
          if (tagPicker) tagPicker.field.disabled = false
          content.querySelector('form')?.dispatchEvent(new Event('input'))
        }
      })
      content.append(form)
    } catch (error) {
      if (dialog.open && request === sequence) content.replaceChildren(el('p', error.message))
    }
  }

  body.append(header)
  if (tagPicker && tags.length) body.append(tagPicker.wrapper)
  else if (tagPicker) content.append(el('p', t('Brak tagów. Dodaj pierwszy tag w edytorze obiektu.')))
  body.append(content, feedback)
  dialog.append(body)
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault() })
  dialog.addEventListener('close', async () => {
    dialog.remove()
    if (changedWorkspace && !editorOpen && ['objects', 'scripts'].includes(tab)) {
      try { await refresh(); if (!editorOpen) render() } catch (error) { notice(error.message) }
    }
  })
  document.body.append(dialog)
  dialog.showModal()
  if (initialTag !== undefined) load(initialTag)
}

function tagButton(tag) {
  const control = button(tag, () => openTagEditor(tag))
  control.className = 'tag tag-button'
  control.setAttribute('aria-label', t('Pokaż aliasy tagu ') + tag)
  control.setAttribute('aria-haspopup', 'dialog')
  return control
}

let pickerSequence = 0

function searchablePicker(title, options, {
  name, value = '', onPick, acceptText = false, resetOnPick = false, createOption,
  placeholder = t('Szukaj i wybierz…'), showLabel = true, inputAttrs = {}, maxOptions = Infinity,
} = {}) {
  const wrapper = el('div', null, {class: 'search-picker'})
  const list = el('div', null, {class: 'search-picker-list', id: 'picker-list-' + ++pickerSequence,
    role: 'listbox', 'aria-label': title, hidden: ''})
  const field = el('input', null, {type: 'text', role: 'combobox', 'aria-label': title,
    'aria-autocomplete': 'list', 'aria-controls': list.id, 'aria-expanded': 'false',
    autocomplete: 'off', placeholder, ...inputAttrs})
  if (name) field.name = name
  if (acceptText && !Object.hasOwn(inputAttrs, 'maxlength')) field.maxLength = 80
  field.value = value
  let committed = value
  let active = -1
  let matching = []
  const normalize = text => text.toLocaleLowerCase('pl').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ł', 'l')

  function close() {
    list.hidden = true
    field.setAttribute('aria-expanded', 'false')
    field.removeAttribute('aria-activedescendant')
    if (!acceptText) field.value = committed
  }

  function choose(option) {
    if (!option || option.disabled) return
    committed = resetOnPick || !option.value ? '' : option.inputValue ?? option.label
    field.value = committed
    onPick?.(option.value)
    close()
  }

  function mark() {
    for (const [index, node] of Array.from(list.querySelectorAll('[role="option"]')).entries()) {
      node.setAttribute('aria-selected', String(index === active))
      if (index === active) {
        field.setAttribute('aria-activedescendant', node.id)
        node.scrollIntoView({block: 'nearest'})
      }
    }
    if (active < 0) field.removeAttribute('aria-activedescendant')
  }

  function show(query) {
    const terms = normalize(query.trim()).split(/\s+/).filter(Boolean)
    matching = options().filter(option => {
      if (!terms.length) return true
      const label = normalize(option.label)
      return terms.every(term => label.includes(term))
    }).slice(0, maxOptions)
    const created = createOption?.(query.trim())
    if (created) matching.push(created)
    active = -1
    list.replaceChildren(...matching.map((option, index) => {
      const node = el('div', option.label, {class: 'search-picker-option', role: 'option',
        id: list.id + '-' + index, 'aria-selected': 'false'})
      node.addEventListener('mousedown', event => event.preventDefault())
      node.addEventListener('click', () => choose(option))
      return node
    }))
    if (!matching.length) list.append(el('div', t('Brak pasujących wartości.'), {class: 'search-picker-empty'}))
    list.hidden = false
    field.setAttribute('aria-expanded', 'true')
    field.removeAttribute('aria-activedescendant')
  }

  field.addEventListener('focus', () => show(''))
  field.addEventListener('click', () => { if (list.hidden) show(field.value === committed ? '' : field.value) })
  field.addEventListener('input', () => show(field.value))
  field.addEventListener('blur', close)
  field.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (list.hidden) show(field.value === committed ? '' : field.value)
      if (!matching.length) return
      if (active < 0) active = event.key === 'ArrowDown' ? 0 : matching.length - 1
      else active = (active + (event.key === 'ArrowDown' ? 1 : -1) + matching.length) % matching.length
      mark()
    } else if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Enter' && !list.hidden) {
      event.preventDefault()
      const exact = matching.find(option => normalize(option.inputValue ?? option.label) === normalize(field.value))
      if (active >= 0 || exact || !acceptText) choose(matching[active] ?? exact ?? matching[0])
      else close()
    }
  })
  if (showLabel) {
    const label = el('label', title)
    label.append(field)
    wrapper.append(label)
  } else wrapper.append(field)
  wrapper.append(list)
  return {wrapper, field, refreshOptions() {
    if (!list.hidden) show(field.value === committed ? '' : field.value)
  }}
}

function objectIdentity(fields, item) {
  let entities = []
  const options = () => entities.map(({id, name}) => ({
    inputValue: id, value: id, label: name && name !== id ? name + ' · ' + id : id,
  }))
  const source = searchablePicker(t('ID encji'), options, {
    name: 'entity', value: item.entity ?? '', acceptText: true, maxOptions: 80,
    inputAttrs: {required: '', maxlength: 255}, placeholder: t('Nazwa lub ID encji…'),
    onPick() { alias.refreshOptions() },
  })
  const occupied = new Set(snapshot.workspace.objects.filter(object => object.alias !== item.alias).map(object => object.alias))

  function aliasName(text) {
    if (!text) return ''
    const value = text.trim().replace(/[^\p{L}\p{N}_.-]+/gu, '_').replace(/^_+|_+$/g, '')
    return value && (/^[\p{L}_]/u.test(value) ? value : '_' + value).slice(0, 80)
  }

  function proposeAliases() {
    const entity = source.field.value.trim()
    const named = entities.find(item => item.id === entity)
    const slug = entity.split('.').at(-1)
    const candidates = [item.alias, aliasName(named?.name), aliasName(slug), aliasName(entity.replaceAll('.', '_'))]
    return [...new Set(candidates.filter(value => value && !occupied.has(value)))].map(value => ({value, label: value}))
  }

  const alias = searchablePicker('Alias', proposeAliases, {
    name: 'alias', value: item.alias ?? '', acceptText: true,
    inputAttrs: {required: '', maxlength: 80}, placeholder: t('Wpisz lub wybierz alias…'),
    createOption(query) {
      const normalized = aliasName(query)
      return normalized && normalized !== query && !occupied.has(normalized) &&
        !proposeAliases().some(option => option.value === normalized) ? {value: normalized, label: normalized} : null
    },
  })
  fields.append(alias.wrapper, source.wrapper)
  api('entities').then(result => {
    entities = result.entities
    source.refreshOptions()
    alias.refreshOptions()
  }).catch(error => {
    if (source.field.isConnected) notice(error.message)
  })
}

function referencePicker(title, name, values, options, allowCreate = false) {
  const group = el('fieldset', null, {class: 'reference-picker'})
  const chips = el('div', null, {class: 'reference-chips'})
  const chosen = new Set(values ?? [])
  const available = new Set(options)
  const warning = el('p', null, {class: 'reference-warning', role: 'status'})
  function draw() {
    chips.replaceChildren()
    const missing = []
    for (const value of chosen) {
      const exists = available.has(value)
      if (!exists) missing.push(value)
      const chip = el('span', null, {class: 'reference-chip', 'data-missing': String(!exists)})
      const remove = button('×', () => {
        chosen.delete(value)
        changed()
        picker.field.focus()
      })
      remove.setAttribute('aria-label', t('Usuń z listy: ') + value)
      chip.append(el('span', value), remove, el('input', null, {type: 'hidden', name, value}))
      chips.append(chip)
    }
    warning.hidden = !missing.length
    warning.textContent = missing.length ? t('Niedostępne: ') + missing.join(', ') : ''
  }
  function changed() {
    draw()
    group.dispatchEvent(new Event('input', {bubbles: true}))
  }
  const picker = searchablePicker(title,
    () => [...available].filter(value => !chosen.has(value)).sort((a, b) => a.localeCompare(b, language))
      .map(value => ({value, label: value})), {
      resetOnPick: true, showLabel: false, placeholder: t('Wpisz, aby wyszukać…'),
      onPick(value) {
        available.add(value)
        chosen.add(value)
        changed()
      },
      createOption: allowCreate ? query => query && query.length <= 80 && !available.has(query) && !chosen.has(query) ?
        {value: query, label: t('Dodaj tag „') + query + '”'} : null : undefined,
    })
  group.append(el('legend', title), chips, warning, picker.wrapper)
  draw()
  return group
}

function scriptFields(form, fields, item) {
  form.classList.add('script-form')
  fields.classList.add('script-identity')
  fields.append(
    input(t('Nazwa'), 'name', item.name, {required: '', maxlength: 100}),
    searchablePicker(t('Kategoria'), () => scriptCategories(snapshot.workspace)
      .map(value => ({value, label: value})),
    {name: 'category', value: item.category ?? '', acceptText: true, placeholder: t('Wpisz lub wybierz…')}).wrapper,
    input(t('Aktywny'), 'enabled', item.enabled, {type: 'checkbox', role: 'switch', class: 'active-switch'}),
  )

  const settings = el('details', null, {class: 'script-settings'})
  const summary = el('summary')
  const caption = el('span', null, {class: 'script-settings-caption'})
  caption.append(el('span', '◷', {class: 'settings-icon', 'aria-hidden': 'true'}),
    document.createTextNode(t('Wyzwalacze i wykonanie')))
  const settingsWarning = el('span', t('Niedostępne wyzwalacze'), {class: 'reference-warning', hidden: ''})
  summary.append(caption, settingsWarning)
  const config = el('div', null, {class: 'script-settings-body'})
  const triggers = el('div', null, {class: 'fields'})
  triggers.append(
    referencePicker(t('Aliasy onEvent'), 'aliases', item.aliases, snapshot.workspace.objects.map(object => object.alias)),
    referencePicker(t('Tagi onEvent'), 'tags', item.tags, snapshot.workspace.objects.flatMap(object => object.tags)),
    input(t('Interwał onCyclical (s)'), 'interval', item.interval, {type: 'number', min: 1, max: 604800}),
    input(t('Throttle onEvent (ms)'), 'eventThrottleMs', item.eventThrottleMs ?? 250,
      {type: 'number', required: '', min: 0, max: 60000, title: t('0 wyłącza throttle')}),
    input(t('Throttle onCommand (ms)'), 'commandThrottleMs', item.commandThrottleMs ?? 250,
      {type: 'number', required: '', min: 0, max: 60000, title: t('0 wyłącza throttle')}),
    input(t('Maks. komend na minutę'), 'maxCommandsPerMinute', item.maxCommandsPerMinute ?? 60,
      {type: 'number', required: '', min: 1, max: 600}),
    input(t('Maks. komend na wywołanie'), 'maxCommands', item.maxCommands ?? 20,
      {type: 'number', min: 0, max: 200, required: ''}),
    select(t('Po przekroczeniu limitu komend'), 'commandOverflow', item.commandOverflow ?? 'reject',
      [['reject', t('Zgłoś błąd')], ['skip', t('Pomiń nadmiar')]]),
    input(t('Limit czasu (s)'), 'timeout', item.timeout, {type: 'number', min: 0, max: 300, placeholder: t('30 · 0 bez limitu')}),
    select(t('Nakładające się wywołania'), 'strategy', item.strategy ?? 'queue',
      [['queue', t('Kolejkuj')], ['skip', t('Pomiń nowe')], ['latest', t('Zachowaj najnowsze oczekujące')]]),
  )
  if (item.id) triggers.append(input(t('ID skryptu do onCommand'), 'commandScriptId', item.id, {readonly: ''}))
  const validOnly = input(t('onEvent tylko dla poprawnych wartości'), 'validEventsOnly',
    item.validEventsOnly, {type: 'checkbox'})
  const triggerList = el('p', null, {class: 'trigger-aliases'})
  const tagLinks = el('div', null, {class: 'trigger-tag-links'})
  const updateTriggers = () => {
    const aliases = Array.from(triggers.querySelectorAll('[name="aliases"]'), field => field.value)
    const tags = Array.from(triggers.querySelectorAll('[name="tags"]'), field => field.value)
    settingsWarning.hidden = !triggers.querySelector('.reference-warning:not([hidden])')
    const matches = eventTriggerAliases({aliases, tags}, snapshot.workspace.objects)
    triggerList.textContent = t('Pasujące aliasy: ') + (matches.join(', ') || 'brak')
    tagLinks.replaceChildren(...tags.map(tagButton))
  }
  updateTriggers()
  triggers.addEventListener('input', updateTriggers)
  form.addEventListener('studio:object-tags', updateTriggers)

  const calendar = scheduleRules(item.schedules ?? [])
  config.append(triggers, validOnly, triggerList, tagLinks, calendar)
  form.addEventListener('invalid', event => {
    if (config.contains(event.target)) settings.open = true
  }, true)
  settings.append(summary, config)
  form.append(settings, hookEditors(item))
}

function scheduleRules(rules) {
  const calendar = el('fieldset', null, {class: 'schedule-fields'})
  const list = el('div', null, {class: 'schedule-rules'})
  const empty = el('p', t('Brak reguł czasu.'), {class: 'schedule-empty'})
  const add = button(t('Dodaj regułę czasu'), () => {
    const entry = appendRule({id: randomId()})
    entry.querySelector('[name="scheduleTime"]').focus()
  })

  function updateList() {
    empty.hidden = list.childElementCount > 0
    add.disabled = list.childElementCount >= 24
  }

  function appendRule(rule) {
    const entry = el('div', null, {class: 'schedule-rule', 'data-schedule-rule': rule.id})
    const timing = el('div', null, {class: 'fields'})
    timing.append(
      input(t('Godzina'), 'scheduleTime', rule.time, {type: 'time', required: ''}),
      input(t('Data jednorazowa'), 'scheduleDate', rule.date, {type: 'date'}),
      input(t('Strefa czasowa'), 'scheduleZone', rule.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        {placeholder: 'Europe/Warsaw', maxlength: 80, required: ''}),
    )
    const actions = el('div', null, {class: 'actions schedule-rule-actions'})
    const days = el('div', null, {class: 'actions schedule-days', role: 'group', 'aria-label': t('Dni tygodnia')})
    for (const [index, label] of [t('Pon'), t('Wt'), t('Śr'), t('Czw'), t('Pt'), t('Sob'), t('Ndz')].entries()) {
      const day = index + 1
      const field = el('input', null, {type: 'hidden', name: 'scheduleDay', value: day})
      field.disabled = !rule.weekdays?.includes(day)
      const toggle = button(label, () => {
        field.disabled = !field.disabled
        toggle.setAttribute('aria-pressed', String(!field.disabled))
      })
      toggle.setAttribute('aria-pressed', String(!field.disabled))
      days.append(toggle, field)
    }
    const remove = button(t('Usuń regułę'), () => {
      entry.remove()
      updateList()
      add.focus()
    })
    remove.className = 'delete-item'
    actions.append(days, remove)
    entry.append(timing, actions)
    list.append(entry)
    updateList()
    return entry
  }

  calendar.append(el('legend', t('Harmonogram onSchedule')), empty, list, add,
    el('small', t('Z datą: jeden raz. Bez daty: wybrane dni lub codziennie.')))
  for (const rule of rules) appendRule(rule)
  updateList()
  return calendar
}

function hookEditors(item) {
  visibleHooks ??= new Set([hooks.find(hook => item.hooks?.[hook]?.trim()) ?? 'onInit'])
  const container = el('div', null, {class: 'hook-editors'})
  const layout = select(t('Układ edytorów'), 'hookLayout', hookLayout,
    [['single', t('Jeden edytor')], ['side', t('Obok siebie')], ['stack', t('Pionowo')]])
  const toolbar = el('div', null, {class: 'hook-toolbar'})
  const buttons = el('div', null, {class: 'actions hook-buttons', role: 'group', 'aria-label': t('Podskrypty')})
  const panels = el('div', null, {class: 'hook-panels'})
  const sections = hooks.map(hook => {
    const pane = el('details', null, {class: 'hook-pane'})
    pane.id = 'hook-pane-' + hook
    const toggle = button(hook, () => {
      if (hookLayout === 'single') visibleHooks = new Set([hook])
      else if (visibleHooks.has(hook)) visibleHooks.delete(hook)
      else visibleHooks.add(hook)
      updateLayout()
    })
    toggle.setAttribute('aria-controls', pane.id)
    const title = el('h3', hook, {class: 'hook-pane-title'})
    const summary = el('summary', hook)
    const updateCodeMarker = source => {
      const hasCode = Boolean(source?.trim())
      for (const label of [toggle, title, summary]) label.dataset.hasCode = String(hasCode)
      toggle.title = summary.title = hasCode ? t('Zawiera kod') : t('Pusty podskrypt')
    }
    updateCodeMarker(item.hooks?.[hook])
    pane.append(summary, title, editor(hook, item.hooks?.[hook], updateCodeMarker))
    pane.addEventListener('toggle', () => {
      if (hookLayout !== 'stack' || !pane.isConnected) return
      if (pane.open) visibleHooks.add(hook)
      else visibleHooks.delete(hook)
    })
    buttons.append(toggle)
    panels.append(pane)
    return {hook, pane, toggle}
  })

  function updateLayout() {
    container.dataset.layout = hookLayout
    buttons.hidden = hookLayout === 'stack'
    for (const {hook, pane, toggle} of sections) {
      const shown = visibleHooks.has(hook)
      toggle.setAttribute('aria-pressed', String(shown))
      pane.hidden = hookLayout !== 'stack' && !shown
      pane.open = shown
    }
  }

  layout.addEventListener('change', ({target}) => {
    if (hookLayout === 'stack') {
      visibleHooks = new Set(sections.filter(({pane}) => pane.open).map(({hook}) => hook))
    }
    hookLayout = target.value
    if (hookLayout === 'single') visibleHooks = new Set([visibleHooks.values().next().value ?? 'onInit'])
    updateLayout()
  })
  toolbar.append(layout, buttons)
  container.append(toolbar, panels)
  updateLayout()
  return container
}

function manualTest(form, item) {
  const area = el('div')
  const fields = el('div', null, {class: 'fields'})
  const output = el('div', null, {'aria-live': 'polite'})
  const hook = select(t('Podskrypt'), 'testHook', hooks.find(name => item.hooks[name]?.trim()) ?? 'onSchedule',
    hooks.map(name => [name, name]))
  const alias = select(t('Alias zdarzenia'), 'testAlias', '',
    [['', t('Wybierz obiekt')], ...snapshot.workspace.objects.map(obj => [obj.alias, obj.alias])])
  const state = input(t('Stan zdarzenia w formacie HA'), 'testState', '', {placeholder: t('np. on lub 21.5')})
  const missing = input(t('Brak stanu encji'), 'testMissing', false, {type: 'checkbox'})
  missing.addEventListener('change', () => { state.lastChild.disabled = missing.lastChild.checked })
  const previous = input(t('Poprzedni stan zdarzenia (opcjonalnie)'), 'testPreviousState', '', {placeholder: t('Domyślnie bieżący stan encji')})
  const command = input(t('Nazwa komendy'), 'testCommand', '', {placeholder: t('np. odswiez'), maxlength: 120})
  const payload = input(t('Dane komendy (JSON)'), 'testPayload', '', {placeholder: '{"tryb":"szybki"}'})
  function toggleEvent() {
    const selected = hook.lastChild.value
    alias.hidden = state.hidden = previous.hidden = missing.hidden = selected !== 'onEvent'
    command.hidden = payload.hidden = selected !== 'onCommand'
  }
  hook.addEventListener('change', toggleEvent)
  toggleEvent()
  fields.append(hook, alias, state, missing, previous, command, payload)
  const run = button(t('Uruchom test'), async () => {
    run.disabled = true
    output.replaceChildren()
    try {
      const saved = {...item, hooks: Object.fromEntries(hooks.map(name => [name, (item.hooks[name] ?? '').replace(/\r\n?/g, '\n')]))}
      const draft = read(form, item)
      saved.validEventsOnly ??= false
      saved.category ??= null
      saved.eventThrottleMs ??= 250
      saved.commandThrottleMs ??= 250
      saved.maxCommandsPerMinute ??= 60
      saved.maxCommands ??= 20
      saved.commandOverflow ??= 'reject'
      saved.schedules ??= []
      if (Object.keys(draft).some(key => JSON.stringify(draft[key]) !== JSON.stringify(saved[key]))) {
        throw new Error(t('Zapisz zmiany w skrypcie przed testem.'))
      }
      const selected = hook.lastChild.value
      const data = {id: item.id, hook: selected}
      if (selected === 'onEvent') {
        Object.assign(data, {alias: alias.lastChild.value, state: missing.lastChild.checked ? null : state.lastChild.value,
          previousState: previous.lastChild.value || null})
      } else if (selected === 'onCommand') {
        data.command = command.lastChild.value
        try {
          data.payload = JSON.parse(payload.lastChild.value.trim() || 'null')
        } catch {
          throw new Error(t('Dane komendy muszą być poprawnym JSON.'))
        }
      }
      const result = await api('test', 'POST', data)
      logList(result.logs, output)
      notice(result.error ? t('Test zakończony błędem: ') + result.error : t('Test zakończony.'))
    } catch (error) {
      notice(error.message)
    } finally {
      run.disabled = false
    }
  })
  area.append(el('hr'), el('h3', t('Test ręczny')), fields, run, output)
  return area
}

function editLight(item, reading, saveValue) {
  const dialog = el('dialog', null, {class: 'light-dialog', 'aria-label': t('Sterowanie RGB') + ' · ' + item.alias})
  const form = el('form')
  const header = el('div', null, {class: 'modal-heading'})
  const close = button('×', () => dialog.close())
  close.className = 'modal-close'
  close.setAttribute('aria-label', t('Zamknij'))
  header.append(el('h2', item.alias), close)
  const {modes, brightness, effects, flash, transition, minKelvin, maxKelvin} = reading.light
  const current = reading.expectedValue ?? reading.value
  const action = select(t('Zasilanie'), 'power', 'on', [['on', t('Włącz')], ['off', t('Wyłącz')], ['toggle', t('Przełącz wartość')]])
  const attributes = el('div', null, {class: 'fields'})
  const extras = el('div', null, {class: 'fields'})
  const modeOptions = [['', t('Bez zmiany')]]
  if (modes.some(mode => ['rgb', 'rgbw', 'rgbww', 'hs', 'xy'].includes(mode))) {
    modeOptions.push(['rgb_color', 'RGB'], ['color_name', t('Nazwa koloru')])
  }
  for (const mode of modes) {
    if (mode !== 'rgb' && Object.hasOwn(colorFields, mode + '_color')) modeOptions.push([mode + '_color', mode.toUpperCase()])
  }
  if (modes.includes('color_temp')) modeOptions.push(['color_temp_kelvin', t('Temperatura barwowa (K)')])
  if (modes.includes('white')) modeOptions.push(['white', t('Biały kanał')])
  const mode = select(t('Tryb koloru'), 'colorMode', '', modeOptions)
  const fields = el('div', null, {class: 'fields'})
  function colorInputs() {
    const key = mode.lastChild.value
    const rgba = current?.rgb_color ?? [255, 255, 255]
    const ranges = colorFields[key]
    fields.replaceChildren()
    if (key === 'rgb_color') {
      fields.append(input(t('Kolor'), 'color', '#' + rgba.map(value => Math.round(value).toString(16).padStart(2, '0')).join(''), {type: 'color'}))
    } else if (ranges) {
      const labels = {rgbw_color: ['R', 'G', 'B', 'W'], rgbww_color: ['R', 'G', 'B', 'CW', 'WW'],
        hs_color: ['H', 'S'], xy_color: ['X', 'Y']}
      ranges.forEach((max, index) => fields.append(input(labels[key][index], 'channel', current?.[key]?.[index] ?? 0,
        {type: 'number', min: 0, max, step: key.startsWith('rgb') ? 1 : 'any', required: ''})))
    } else if (key === 'color_temp_kelvin' || key === 'white') {
      fields.append(input(mode.lastChild.selectedOptions[0].textContent, 'color', current?.[key] ?? (key === 'white' ? 255 : minKelvin ?? 3000),
        {type: 'number', min: key === 'white' ? 0 : minKelvin ?? 1, ...(key === 'white' || maxKelvin ? {max: key === 'white' ? 255 : maxKelvin} : {}), required: ''}))
    } else if (key === 'color_name') fields.append(input(t('Nazwa koloru'), 'color', '', {required: '', maxlength: 255}))
  }
  mode.addEventListener('change', colorInputs)
  if (modeOptions.length > 1) attributes.append(mode)
  if (brightness) {
    const slider = input(t('Jasność (%)'), 'brightness_pct', Math.round((current?.brightness ?? 255) / 255 * 100), {type: 'range', min: 0, max: 100})
    const output = el('output', slider.lastChild.value + '%')
    slider.append(output)
    const brightnessMode = select(t('Zmiana jasności'), 'brightnessMode', '',
      [['', t('Bez zmiany')], ['brightness_pct', t('Jasność (%)')], ['brightness_step_pct', t('Krok jasności (%)')]])
    const step = input(t('Krok jasności (%)'), 'brightness_step_pct', 0, {type: 'number', min: -100, max: 100, required: ''})
    function showBrightnessFields() {
      slider.hidden = brightnessMode.lastChild.value !== 'brightness_pct'
      step.hidden = brightnessMode.lastChild.value !== 'brightness_step_pct'
      slider.querySelector('input').disabled = attributes.hidden || slider.hidden
      step.lastChild.disabled = attributes.hidden || step.hidden
    }
    slider.addEventListener('input', () => { output.textContent = slider.querySelector('input').value + '%' })
    brightnessMode.addEventListener('change', showBrightnessFields)
    attributes.append(brightnessMode, slider, step)
    showBrightnessFields()
  }
  if (effects.length) attributes.append(select(t('Efekt'), 'effect', '', [['', t('Bez zmiany')], ...effects.map(effect => [effect, effect])]))
  attributes.append(input(t('Profil światła'), 'profile', '', {maxlength: 255}))
  if (transition) extras.append(input(t('Przejście (s)'), 'transition', '', {type: 'number', min: 0, max: 6553, step: 'any'}))
  if (flash) extras.append(select(t('Błysk'), 'flash', '', [['', '—'], ['short', t('Krótki')], ['long', t('Długi')]]))
  function changeAction() {
    const power = action.lastChild.value
    const off = power === 'off' || (power === 'toggle' && current?.on === true)
    attributes.hidden = fields.hidden = off
    for (const input of [...attributes.querySelectorAll('input,select'), ...fields.querySelectorAll('input')]) {
      input.disabled = off || Boolean(input.closest('label[hidden]'))
    }
  }
  action.addEventListener('change', changeAction)
  const error = el('p', null, {role: 'status'})
  const save = el('button', t('Zastosuj'), {type: 'submit'})
  const footer = el('div', null, {class: 'actions modal-actions'})
  footer.append(save)
  form.append(header, action, attributes, fields, extras, error, footer)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (save.disabled) return
    const data = new FormData(form)
    const power = data.get('power')
    const value = power === 'toggle' ? {toggle: true} : {on: power === 'on'}
    const key = data.get('colorMode')
    if (key === 'rgb_color') value[key] = data.get('color').slice(1).match(/../g).map(channel => parseInt(channel, 16))
    else if (Object.hasOwn(colorFields, key)) value[key] = data.getAll('channel').map(Number)
    else if (key) value[key] = key === 'color_name' ? data.get('color').trim() : Number(data.get('color'))
    for (const field of ['effect', 'flash', 'profile']) {
      if (data.get(field)) value[field] = data.get(field)
    }
    for (const field of ['transition', 'brightness_pct', 'brightness_step_pct']) {
      const setting = data.get(field)
      if (setting !== null && setting !== '') value[field] = Number(setting)
    }
    save.disabled = true
    try { await saveValue(value); dialog.close() }
    catch (problem) { error.textContent = problem.message }
    finally { save.disabled = false }
  })
  dialog.append(form)
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}

function objectValue(cell, value, empty) {
  if (value && typeof value === 'object' && typeof value.on === 'boolean') {
    const label = value.on ? t('Włączone') : t('Wyłączone')
    const level = value.on && value.brightness != null ? ' · ' + Math.round(value.brightness / 255 * 100) + '%' : ''
    const rgb = value.rgb_color ?? value.rgbw_color?.slice(0, 3) ?? value.rgbww_color?.slice(0, 3)
    const color = rgb ? 'rgb(' + rgb.join(',') + ')' :
      value.hs_color ? 'hsl(' + value.hs_color[0] + ' ' + value.hs_color[1] + '% 50%)' : value.color_name
    const detail = value.color_temp_kelvin ? value.color_temp_kelvin + ' K' :
      !color && value.xy_color ? 'XY ' + value.xy_color.join(', ') : value.color_name
    cell.textContent = [label + level, value.on && detail, value.on && value.effect].filter(Boolean).join(' · ')
    if (value.on && color) {
      const swatch = el('span', null, {class: 'light-swatch', 'aria-hidden': 'true'})
      swatch.style.backgroundColor = color
      cell.prepend(swatch)
    }
    cell.dataset.valueState = value.on ? 'normal' : 'muted'
    return
  }
  const text = value == null ? empty : value === '' ? '""' : String(value)
  if (value === true) cell.replaceChildren(el('span', text, {class: 'object-true'}))
  else cell.textContent = text
  cell.dataset.valueState = value === false || value === 0 || value == null ? 'muted' : 'normal'
}

function editObjectValue(item, reading, saveValue) {
  const dialog = el('dialog', null, {class: 'tag-dialog', 'aria-label': t('Zmień wartość ') + item.alias})
  const form = el('form')
  const header = el('div', null, {class: 'modal-heading'})
  const close = button('×', () => dialog.close())
  close.className = 'modal-close'
  close.setAttribute('aria-label', t('Zamknij'))
  header.append(el('h2', item.alias), close)
  const numeric = reading.writeType === 'number'
  const {min, max, step, options} = reading.constraints
  const choices = options.filter(option => !numeric ||
    (String(option).trim() && Number.isFinite(Number(option))))
  let field
  let limits = []
  if (choices.length) {
    const values = [...new Set(choices.map(String))]
    field = select(t('Nowa wartość'), 'value', reading.writeValue == null ? '' : String(reading.writeValue),
      values.map(value => [value, value === '' ? t('Pusty tekst') : value]))
    field.lastChild.required = !values.includes('')
    if (field.lastChild.selectedIndex < 0) field.lastChild.selectedIndex = 0
  } else if (numeric) {
    const attrs = {type: 'number', step: step ?? 'any', required: ''}
    if (min !== null) attrs.min = min
    if (max !== null) attrs.max = max
    field = input(t('Nowa wartość'), 'value', reading.writeValue, attrs)
    limits = [min === null ? null : 'Min: ' + min, max === null ? null : 'Max: ' + max,
      step === null ? null : t('Krok: ') + step]
  } else {
    const attrs = {type: 'text'}
    if (Number.isInteger(min) && min >= 0) {
      attrs.minlength = min
      if (min > 0) attrs.required = ''
    }
    if (Number.isInteger(max) && max >= 0) attrs.maxlength = max
    field = input(reading.writeType === 'select' ? t('Nazwa opcji') : t('Nowa wartość'), 'value', reading.writeValue, attrs)
    limits = [attrs.minlength == null ? null : t('Min. znaków: ') + min,
      attrs.maxlength == null ? null : t('Maks. znaków: ') + max]
  }
  const hint = limits.filter(Boolean).join(' · ')
  const error = el('p', null, {role: 'status', hidden: ''})
  const save = el('button', t('Zapisz'), {type: 'submit'})
  const footer = el('div', null, {class: 'actions modal-actions'})
  footer.append(save)
  form.append(header, field)
  if (hint) form.append(el('p', hint, {class: 'value-constraints'}))
  form.append(error, footer)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (save.disabled) return
    save.disabled = true
    error.hidden = true
    try {
      const value = field.lastChild.value
      await saveValue(numeric ? Number(value) : value)
      dialog.close()
    } catch (problem) {
      error.textContent = problem.message
      error.hidden = false
    } finally {
      save.disabled = false
    }
  })
  dialog.append(form)
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}

const tableSort = {
  objects: {order: [], multi: false},
  scripts: {order: [], multi: false},
  libraries: {order: [], multi: false},
  invocationTotals: {order: [{column: 1, direction: 'desc'}], multi: false},
  invocationRecent: {order: [{column: 0, direction: 'desc'}], multi: false},
}

function sortableHeaders(key, labels, onSort, toolbar) {
  const state = tableSort[key]
  const head = el('thead')
  const row = el('tr')
  const multi = button(t('Sortowanie wielokolumnowe'), () => {
    state.multi = !state.multi
    multi.setAttribute('aria-pressed', String(state.multi))
  })
  multi.className = 'sort-multi'
  multi.setAttribute('aria-pressed', String(state.multi))
  toolbar.append(multi)
  const headings = labels.map((label, column) => {
    const th = el('th', null, {scope: 'col'})
    const sort = button(label, event => {
      state.order = nextSort(state.order, column, state.multi || event.shiftKey)
      mark()
      onSort()
    })
    sort.className = 'sort-heading'
    const indicator = el('span', null, {class: 'sort-indicator', 'aria-hidden': 'true'})
    sort.append(indicator)
    th.append(sort)
    row.append(th)
    return {th, sort, indicator, label}
  })
  function mark() {
    headings.forEach(({th, sort, indicator, label}, column) => {
      const rank = state.order.findIndex(item => item.column === column)
      const direction = state.order[rank]?.direction
      const description = direction === 'asc' ? t('rosnąco') : t('malejąco')
      indicator.textContent = direction ? (direction === 'asc' ? '↑' : '↓') +
        (state.order.length > 1 ? String(rank + 1) : '') : ''
      if (rank === 0) th.setAttribute('aria-sort', direction === 'asc' ? 'ascending' : 'descending')
      else th.removeAttribute('aria-sort')
      sort.setAttribute('aria-label', direction ? label + ', ' + description + ', priorytet ' + (rank + 1) : t('Sortuj: ') + label)
    })
  }
  mark()
  head.append(row)
  return head
}

function setRows(body, nodes) {
  if (body.children.length === nodes.length && nodes.every((node, index) => body.children[index] === node)) return
  const focus = body.contains(document.activeElement) ? document.activeElement : null
  body.replaceChildren(...nodes)
  if (focus?.isConnected) focus.focus({preventScroll: true})
}

function objectTable(items) {
  const container = el('div', null, {class: 'objects'})
  const table = el('table', null, {'aria-label': t('Obiekty')})
  const body = el('tbody')
  const lockedEntities = new Set(items.filter(item => item.locked).map(item => item.entity))
  const rows = items.map((item, index) => {
    const row = el('tr')
    const link = button(item.alias, () => openEditor(index))
    link.title = item.alias
    link.dataset.editorIndex = index
    if (index === selected) link.setAttribute('aria-current', 'true')
    const alias = el('th', null, {scope: 'row'})
    alias.append(link)
    if (item.description) alias.append(el('small', item.description, {class: 'alias-description'}))
    if (lockedEntities.has(item.entity)) {
      alias.append(el('span', t('Zapis zablokowany'), {class: 'object-lock'}))
    }
    const value = el('td', '…')
    const tags = el('td')
    for (const tag of item.tags) tags.append(tagButton(tag))
    if (!item.tags.length) tags.textContent = '—'
    const entity = el('td', null, {class: 'object-entity'})
    const identity = el('div', null, {class: 'object-entity-id'})
    const copy = button(null, async () => {
      const copied = await copyText(item.entity)
      notice(copied ? t('Skopiowano ID encji: ') + item.entity : t('Skopiuj ręcznie ID encji: ') + item.entity)
    })
    copy.className = 'entity-copy'
    copy.title = t('Kopiuj ID encji ') + item.entity
    copy.setAttribute('aria-label', copy.title)
    copy.append(el('span', null, {class: 'copy-icon', 'aria-hidden': 'true'}))
    identity.append(el('code', item.entity), copy)
    const friendly = el('small', null, {class: 'entity-name'})
    entity.append(identity, friendly)
    const previous = el('td', '—')
    const expected = el('td', '—', {class: 'object-expected'})
    const updated = el('td', '—', {class: 'object-time'})
    const changed = el('td', '—', {class: 'object-time'})
    row.append(alias, entity, value, expected, previous, updated, changed, tags)
    const entry = {row, value, expected, previous, friendly, updated, changed, alias: item.alias,
      sortValues: [item.alias, item.entity, null, null, null, null, null, csv(item.tags)]}
    entry.control = button('', async () => {
      const reading = entry.reading
      if (entry.busy || !reading?.writeType) return
      if (reading.writeType === 'rgb') {
        editLight(item, reading, next => saveValue(item, entry, next))
        return
      }
      if (reading.writeType !== 'boolean') {
        editObjectValue(item, reading, next => saveValue(item, entry, next))
        return
      }
      if (typeof reading.writeValue !== 'boolean') return
      try {
        await saveValue(item, entry, !reading.writeValue)
        if (entry.control.isConnected) notice('')
      } catch (error) {
        if (entry.control.isConnected) notice(error.message)
      }
    })
    entry.control.className = 'object-value-control'
    return entry
  })
  const empty = el('tr')
  const emptyCell = el('td', items.length ? t('Brak pasujących obiektów.') : t('Brak obiektów.'))
  empty.append(emptyCell)
  function filter() {
    const query = objectQuery.trim().toLocaleLowerCase('pl')
    let matches = 0
    for (const [index, item] of items.entries()) {
      const {row, friendly} = rows[index]
      row.hidden = ![item.alias, item.entity, item.description ?? '', friendly.textContent].some(text =>
        text.toLocaleLowerCase('pl').includes(query))
      if (!row.hidden) matches++
    }
    empty.hidden = matches > 0
    setRows(body, [...sortedRows(rows, tableSort.objects.order).map(({row}) => row), empty])
  }
  const scroll = el('div', null, {class: 'table-scroll'})
  scroll.append(table)
  const toolbar = el('div', null, {class: 'list-toolbar'})
  const search = input(t('Szukaj obiektów'), 'objectQuery', objectQuery,
    {type: 'search', placeholder: t('Alias, opis lub nazwa encji')})
  search.addEventListener('input', event => {
    objectQuery = event.target.value
    filter()
  })
  const add = button(t('Dodaj obiekt'), () => openEditor(-1))
  add.dataset.addItem = ''
  const toggleEntities = button(t('Pokaż encje'), () => {
    showObjectEntities = !showObjectEntities
    try {
      localStorage.setItem('script-studio:show-object-entities', String(showObjectEntities))
    } catch {
      // Keep the in-memory preference.
    }
    updateEntityVisibility()
  })
  toggleEntities.className = 'sort-multi'
  const manageTags = button(t('Zarządzaj tagami'), () => openTagEditor())
  manageTags.setAttribute('aria-haspopup', 'dialog')
  toolbar.append(search, add, manageTags, toggleEntities)
  const head = sortableHeaders('objects',
    ['Alias', t('Encja'), t('Bieżąca wartość'), t('Wartość spodziewana'), t('Poprzednia wartość'), t('Last updated'), t('Last changed'), t('Tagi')],
    filter, toolbar)
  function updateEntityVisibility() {
    toggleEntities.setAttribute('aria-pressed', String(showObjectEntities))
    table.classList.toggle('show-object-entities', showObjectEntities)
    head.rows[0].cells[1].hidden = !showObjectEntities
    for (const {row} of rows) row.cells[1].hidden = !showObjectEntities
    emptyCell.colSpan = showObjectEntities ? 8 : 7
  }
  updateEntityVisibility()
  table.append(head, body)
  container.append(toolbar, scroll)
  filter()
  function displayValue(entry, current) {
    entry.reading = current
    const {control, value} = entry
    const toggle = current?.writeType === 'boolean' && typeof current.writeValue === 'boolean'
    if (current?.writeType && !current.locked && (current.writeType !== 'boolean' || toggle)) {
      control.disabled = Boolean(entry.busy)
      control.title = toggle ? t('Przełącz wartość') : t('Zmień wartość')
      control.setAttribute('aria-label', control.title + ': ' + entry.alias + ' · ' + (current.writeType === 'rgb' ? t('Sterowanie RGB') : current.value ?? t('Niedostępna')))
      if (toggle) {
        control.setAttribute('role', 'switch')
        control.setAttribute('aria-checked', String(current.writeValue))
      } else {
        control.removeAttribute('role')
        control.removeAttribute('aria-checked')
      }
      objectValue(control, current.value, t('Ustaw wartość'))
      if (value.firstChild !== control) value.replaceChildren(control)
    } else objectValue(value, current?.value, t('Niedostępna'))
  }

  async function saveValue(item, entry, value) {
    entry.busy = true
    entry.control.disabled = true
    try {
      await api('object-values', 'POST', {alias: item.alias, entity: item.entity, value})
      if (!live.connected) await refreshValues()
    } finally {
      entry.busy = false
      entry.control.disabled = false
    }
  }

  const indexed = new Map(items.map((item, index) => [item.alias, {item, entry: rows[index]}]))
  function applyValues(values) {
    for (const [alias, reading] of Object.entries(values)) {
      const match = indexed.get(alias)
      if (!match) continue
      const {item, entry} = match
      const {expected, previous, friendly, updated, changed} = entry
      const current = reading?.entity === item.entity ? reading : null
      displayValue(entry, current)
      const sortLight = light => light ? (light.on ? 1 + (light.brightness ?? 0) : 0) : null
      entry.sortValues.splice(2, 5,
        item.type === 'rgb' ? sortLight(current?.value) : current?.value,
        item.type === 'rgb' ? sortLight(current?.expectedValue) : current?.expectedValue,
        item.type === 'rgb' ? sortLight(current?.previousValue) : current?.previousValue,
        timeValue(current?.lastUpdated), timeValue(current?.lastChanged))
      objectValue(expected, current?.expectedValue, '—')
      expected.classList.toggle('has-expected-value', current?.expectedValue != null)
      const command = current?.expectedCommand
      expected.title = command ? command.action + ' · ' + new Date(command.sentAt).toLocaleTimeString(language) : ''
      objectValue(previous, current?.previousValue, '—')
      updated.textContent = current?.lastUpdated ? new Date(current.lastUpdated).toLocaleString(language) : '—'
      changed.textContent = current?.lastChanged ? new Date(current.lastChanged).toLocaleString(language) : '—'
      friendly.textContent = typeof current?.friendlyName === 'string' ? current.friendlyName : ''
    }
    filter()
  }

  async function refreshValues() {
    if (!items.length) return
    const values = await api('object-values')
    if (container.isConnected && !live.connected) applyValues(values)
  }
  consumeObjects = applyValues
  refreshView = refreshValues
  if (snapshot.revision === liveRevision) applyValues(liveObjects)
  return container
}

function apiGuide() {
  const article = el('article', null, {class: 'journal api-guide'})
  article.append(el('p', t('Wczytywanie instrukcji…')))
  async function load() {
    try {
      const guideLanguage = language === 'pl' ? 'pl' : 'en'
      const response = await fetch('api/guide?language=' + guideLanguage)
      if (!response.ok) throw new Error(t('Nie udało się wczytać instrukcji API.'))
      const markdown = await response.text()
      article.replaceChildren(el('h2', t('Instrukcja')))
      if (guideLanguage !== language) article.append(el('p', t('Instrukcja jest dostępna po angielsku lub polsku.')))
      const search = input(t('Szukaj w instrukcji'), 'guideQuery', '',
        {type: 'search', class: 'guide-search'})
      const noResults = el('p', t('Brak wyników w instrukcji.'), {role: 'status', hidden: ''})
      const sections = []
      const indexNav = el('nav', null, {class: 'guide-index', 'aria-label': t('Spis treści instrukcji')})
      indexNav.lang = guideLanguage
      article.append(search, indexNav, noResults)
      let target = article
      for (const [index, block] of markdown.split(/```/).entries()) {
        if (index % 2) {
          const pre = el('pre')
          pre.append(el('code', block.slice(block.indexOf('\n') + 1).trimEnd()))
          target.append(pre)
          continue
        }
        for (const section of block.trim().split(/\n\n+/).filter(Boolean)) {
          const heading = /^(#{1,3}) (.+)$/.exec(section)
          if (heading?.[1] === '#') continue
          if (heading?.[1] === '##') {
            const details = el('details', null, {class: 'guide-section'})
            details.lang = guideLanguage
            const summary = el('summary', heading[2])
            target = el('div', null, {class: 'guide-section-body'})
            details.append(summary, target)
            article.append(details)
            details.open = !indexNav.childElementCount
            const link = button(heading[2], () => {
              details.open = true
              const header = document.querySelector('.app-header').getBoundingClientRect()
              const top = details.getBoundingClientRect().top + window.scrollY - header.height - 12
              window.scrollTo({top})
              summary.focus({preventScroll: true})
            })
            indexNav.append(link)
            sections.push({details, link})
          } else if (heading) target.append(el('h3', heading[2]))
          else if (section.startsWith('- ')) {
            const list = el('ul')
            for (const line of section.split('\n')) list.append(guideText('li', line.slice(2)))
            target.append(list)
          } else target.append(guideText('p', section))
        }
      }
      const normalize = text => text.toLocaleLowerCase(guideLanguage).replace(/\s+/g, ' ')
      for (const section of sections) {
        const parts = section.details.querySelectorAll('summary, h3, p, li, pre')
        section.text = normalize(Array.from(parts, part => part.textContent).join(' '))
      }
      let searching = false
      search.lastChild.addEventListener('input', event => {
        const query = normalize(event.target.value.trim())
        let visible = 0
        for (const section of sections) {
          const {details, link, text} = section
          if (!searching && query) section.wasOpen = details.open
          const matches = text.includes(query)
          details.hidden = link.hidden = !matches
          if (query && matches) details.open = true
          else if (!query && searching) details.open = section.wasOpen
          if (matches) visible++
        }
        searching = Boolean(query)
        noResults.hidden = !searching || visible > 0
      })
    } catch (error) {
      article.replaceChildren(el('p', error.message))
    }
  }
  load()
  return article
}

function guideText(tag, source) {
  const node = el(tag)
  for (const part of source.split(/(`[^`]+`|\*\*[^*]+\*\*)/)) {
    if (part.startsWith('`')) node.append(el('code', part.slice(1, -1)))
    else if (part.startsWith('**')) node.append(el('strong', part.slice(2, -2)))
    else node.append(document.createTextNode(part))
  }
  return node
}

function scriptCategories(workspace) {
  return [...new Set([...(workspace.categories ?? []), ...workspace.scripts.map(item => item.category).filter(Boolean)])]
    .sort((a, b) => a.localeCompare(b, language, {numeric: true}))
}

function openCategoryManager() {
  const title = t('Zarządzaj kategoriami')
  const dialog = el('dialog', null, {class: 'tag-dialog category-manager', 'aria-label': title})
  const body = el('div', null, {class: 'tag-dialog-body'})
  const header = el('div', null, {class: 'modal-heading'})
  const close = button('×', () => dialog.close())
  close.className = 'modal-close'
  close.setAttribute('aria-label', t('Zamknij'))
  header.append(el('h2', title), close)
  const addForm = el('form', null, {class: 'category-add'})
  const newName = input(t('Nowa kategoria'), 'categoryName', '', {required: '', maxlength: 80})
  const add = el('button', t('Dodaj kategorię'), {type: 'submit', disabled: ''})
  addForm.append(newName, add)
  addForm.addEventListener('submit', event => {
    event.preventDefault()
    change('add', newName.lastChild.value.trim())
  })
  const list = el('div', null, {class: 'category-list'})
  const status = el('p', null, {role: 'status'})
  let revision
  let busy = false
  let changed = false

  function draw(result) {
    revision = result.revision
    add.disabled = false
    const categories = [...result.categories].sort((a, b) => a.name.localeCompare(b.name, language, {numeric: true}))
    list.replaceChildren()
    if (!categories.length) list.append(el('p', t('Brak kategorii.')))
    for (const {name, count} of categories) {
      const form = el('form', null, {class: 'category-row'})
      const label = el('label', null)
      const field = el('input', null, {maxlength: 80, required: '', 'aria-label': t('Nazwa') + ' · ' + name})
      field.value = name
      label.append(field, el('small', t('Liczba skryptów') + ' · ' + count))
      const save = el('button', t('Zmień nazwę'), {type: 'submit', disabled: ''})
      field.addEventListener('input', () => { save.disabled = !field.value.trim() || field.value.trim() === name })
      form.addEventListener('submit', event => {
        event.preventDefault()
        if (!save.disabled) change('rename', name, field.value.trim())
      })
      const remove = button(t('Usuń kategorię'), () => {
        if (!busy && confirm(t('Usunąć kategorię? Przypisane skrypty pozostaną bez kategorii.') + '\n' + name)) change('remove', name)
      })
      remove.className = 'delete-item'
      form.append(label, save, remove)
      list.append(form)
    }
  }

  async function change(action, name, nextName) {
    if (busy || !name || revision === undefined) return
    busy = true
    close.disabled = true
    add.disabled = true
    try {
      const result = await api('script-categories', 'PUT', {action, name, nextName, revision})
      changed = true
      if (scriptCategory === 'category:' + name) {
        scriptCategory = action === 'rename' ? 'category:' + nextName : action === 'remove' ? '' : scriptCategory
      }
      if (action === 'add') newName.lastChild.value = ''
      draw(result)
      status.textContent = t('Zapisano.')
    } catch (error) {
      status.textContent = error.message
      if (error.message === t('Konfiguracja została zmieniona. Odśwież panel.')) {
        try { draw(await api('script-categories')) } catch (error) { status.textContent = error.message }
      }
    } finally {
      add.disabled = false
      close.disabled = false
      busy = false
    }
  }

  body.append(header, addForm, list, status)
  dialog.append(body)
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault() })
  dialog.addEventListener('close', async () => {
    dialog.remove()
    if (changed && tab === 'scripts' && !editorOpen) {
      try {
        await refresh()
        if (tab === 'scripts' && !editorOpen) {
          render()
          panel.querySelector('.manage-categories')?.focus()
        }
      } catch (error) { notice(error.message) }
    }
  })
  document.body.append(dialog)
  dialog.showModal()
  api('script-categories').then(result => { if (dialog.open) draw(result) })
    .catch(error => { if (dialog.open) status.textContent = error.message })
}

function bindScriptState(field, item, listeners, updateView) {
  const updates = listeners.get(item.id) ?? []
  listeners.set(item.id, updates)
  updates.push(() => {
    field.checked = item.enabled
    field.disabled = changingScriptState
    updateView?.()
  })
  field.disabled = changingScriptState
  field.addEventListener('change', async () => {
    const enabled = field.checked
    const {revision} = snapshot
    changingScriptState = true
    const update = () => listeners.forEach(group => group.forEach(sync => sync()))
    update()
    try {
      const result = await api('scripts/enabled', 'PUT', {id: item.id, enabled, revision})
      item.enabled = enabled
      if (snapshot.revision === revision) {
        const current = snapshot.workspace.scripts.find(script => script.id === item.id)
        if (current) current.enabled = enabled
        snapshot.revision = result.revision
      }
      notice(enabled ? t('Włączono skrypt.') : t('Wyłączono skrypt.'))
    } catch (error) {
      notice(error.message)
    } finally {
      changingScriptState = false
      update()
      if (scriptStateListeners !== listeners) scriptStateListeners.forEach(group => group.forEach(sync => sync()))
      refreshSharedWorkspace()
    }
  })
}

function scriptsTable(items, stateListeners) {
  const table = el('table', null, {'aria-label': t('Skrypty')})
  const body = el('tbody')
  const categories = scriptCategories(snapshot.workspace)
  const categoryChoices = [['', t('Wszystkie kategorie')], ['none', t('Bez kategorii')],
    ...categories.map(name => ['category:' + name, name])]
  if (!categoryChoices.some(([key]) => key === scriptCategory)) scriptCategory = ''
  const categoryFilter = searchablePicker(t('Kategoria'), () => categoryChoices.map(([value, label]) => ({value, label})), {
    value: scriptCategory ? categoryChoices.find(([key]) => key === scriptCategory)[1] : '',
    placeholder: t('Szukaj kategorii…'),
    onPick(value) {
      scriptCategory = value
      filter()
    },
  })
  const group = button(t('Grupuj według kategorii'), () => {
    groupScripts = !groupScripts
    group.setAttribute('aria-pressed', String(groupScripts))
    filter()
  })
  group.className = 'sort-multi'
  group.setAttribute('aria-pressed', String(groupScripts))
  const headings = new Map()
  const rows = items.map((item, index) => {
    const row = el('tr')
    const name = el('th', null, {scope: 'row'})
    const open = button(item.name, () => openEditor(index))
    open.dataset.editorIndex = index
    name.append(open)
    const tags = el('td')
    for (const tag of item.tags) tags.append(tagButton(tag))
    if (!item.tags.length) tags.textContent = '—'
    const category = item.category ?? null
    const status = el('td')
    const label = el('label', null, {class: 'script-state'})
    const toggle = el('input', null, {type: 'checkbox', role: 'switch', class: 'active-switch',
      'aria-label': t('Aktywny skrypt ') + item.name})
    toggle.checked = item.enabled
    const caption = el('span', item.enabled ? t('Aktywny') : t('Wyłączony'))
    label.append(toggle, caption)
    status.append(label)
    const sortValues = [item.name, category, csv(item.aliases), csv(item.tags), item.enabled]
    bindScriptState(toggle, item, stateListeners, () => {
      caption.textContent = item.enabled ? t('Aktywny') : t('Wyłączony')
      if (sortValues[4] !== item.enabled) {
        sortValues[4] = item.enabled
        filter()
      }
    })
    row.append(name, el('td', category ?? '—'), el('td', csv(item.aliases) || '—'), tags, status)
    return {row, category, values: [item.name, ...(category ? [category] : []), ...item.aliases, ...item.tags]
      .map(value => value.toLocaleLowerCase('pl')),
      sortValues}
  })
  const empty = el('tr')
  empty.append(el('td', items.length ? t('Brak pasujących skryptów.') : t('Brak skryptów.'), {colspan: 5}))
  function filter() {
    const terms = scriptQuery.trim().toLocaleLowerCase('pl').split(/\s+/).filter(Boolean)
    const matching = rows.filter(({values, category}) =>
      (!scriptCategory || scriptCategory === (category ? 'category:' + category : 'none')) &&
      terms.every(term => values.some(value => value.includes(term))))
    const order = tableSort.scripts.order
    const sort = groupScripts ? [order.find(rule => rule.column === 1) ?? {column: 1, direction: 'asc'},
      ...order.filter(rule => rule.column !== 1)] : order
    const nodes = []
    const grouped = new Map()
    for (const {row, category} of sortedRows(matching, sort)) {
      if (groupScripts) {
        if (!grouped.has(category)) grouped.set(category, [])
        grouped.get(category).push(row)
      } else nodes.push(row)
    }
    for (const [category, members] of grouped) {
      if (!headings.has(category)) {
        const header = el('tr', null, {class: 'script-category-row'})
        header.append(el('td', category ?? t('Bez kategorii'), {colspan: 5}))
        headings.set(category, header)
      }
      nodes.push(headings.get(category), ...members)
    }
    setRows(body, nodes.length ? nodes : [empty])
  }
  const search = input(t('Szukaj skryptów'), 'scriptQuery', scriptQuery,
    {type: 'search', placeholder: t('Nazwa, kategoria, alias lub tag')})
  search.addEventListener('input', event => {
    scriptQuery = event.target.value
    filter()
  })
  const toolbar = el('div', null, {class: 'list-toolbar script-list-toolbar'})
  const add = button(t('Dodaj skrypt'), () => openEditor(-1))
  add.dataset.addItem = ''
  const manage = button(t('Zarządzaj kategoriami'), openCategoryManager)
  manage.className = 'manage-categories'
  manage.setAttribute('aria-haspopup', 'dialog')
  toolbar.append(search, categoryFilter.wrapper, add, manage, group)
  table.append(sortableHeaders('scripts', [t('Nazwa'), t('Kategoria'), t('Aliasy wyzwalaczy'), t('Tagi wyzwalaczy'), t('Status')],
    filter, toolbar), body)
  filter()
  const scroll = el('div', null, {class: 'table-scroll'})
  scroll.append(table)
  const container = el('div', null, {class: 'scripts'})
  container.append(toolbar, scroll)
  return container
}

function libraryTable(items) {
  const container = el('div', null, {class: 'libraries'})
  const toolbar = el('div', null, {class: 'list-toolbar'})
  const add = button(t('Dodaj bibliotekę'), () => openEditor(-1))
  add.dataset.addItem = ''
  toolbar.append(add)
  const table = el('table', null, {'aria-label': t('Biblioteki')})
  const body = el('tbody')
  const rows = items.map((item, index) => {
    const row = el('tr')
    const name = el('th', null, {scope: 'row'})
    const edit = button(item.name, () => openEditor(index))
    edit.dataset.editorIndex = index
    name.append(edit)
    if (item.description) {
      const description = el('small', item.description.split('\n')[0], {class: 'library-description'})
      name.append(description)
    }
    row.append(name, el('td', item.version ?? '1.0.0'),
      el('td', item.lastUpdated ? new Date(item.lastUpdated).toLocaleString(language) : '—'))
    return {row, sortValues: [item.name, item.version ?? '1.0.0', timeValue(item.lastUpdated)]}
  })
  const empty = el('tr')
  empty.append(el('td', t('Brak bibliotek.'), {colspan: 3}))
  const draw = () => setRows(body, rows.length ? sortedRows(rows, tableSort.libraries.order).map(({row}) => row) : [empty])
  table.append(sortableHeaders('libraries', [t('Nazwa'), t('Wersja'), t('Last updated')], draw, toolbar), body)
  draw()
  const scroll = el('div', null, {class: 'table-scroll'})
  scroll.append(table)
  const builtins = el('section', null, {class: 'journal builtin-libraries'})
  builtins.append(el('h2', t('Wbudowane biblioteki')))
  for (const {name, version, description, instructions, example, exports} of builtinLibraries) {
    const library = el('details')
    library.append(el('summary', name + ' · ' + version + ' · ' + t(description)), el('p', t(instructions)))
    const pre = el('pre')
    pre.append(el('code', example))
    const importLine = 'import { ' + exports.join(', ') + ' } from "' + name + '";'
    library.append(pre, button(t('Kopiuj import'), async () => {
      const copied = await copyText(importLine)
      notice(copied ? t('Skopiowano import.') : importLine)
    }))
    builtins.append(library)
  }
  container.append(toolbar, scroll, builtins)
  return container
}

function openEditor(index) {
  scriptDraft = undefined
  visibleHooks = undefined
  selected = index
  editorOpen = true
  notice('')
  render()
}

function enginePanel() {
  const panel = el('details', null, {class: 'engine-panel'})
  const form = el('form')
  const state = el('p', null, {role: 'status'})
  const stateCache = el('p')
  const limits = el('div', null, {class: 'fields'})
  const heap = input(t('Limit sterty workera (MiB)'), 'heapMb', '', {type: 'number', required: '', min: 32, max: 512})
  const cache = input(t('Limit cache kompilacji (MiB)'), 'cacheMb', '', {type: 'number', required: '', min: 0, max: 32})
  const controls = el('div', null, {class: 'actions'})
  const save = el('button', t('Zapisz limity'), {type: 'submit'})
  const format = new Intl.NumberFormat(language, {maximumFractionDigits: 2})
  let loaded = false
  let busy = false

  function show(result, settings = false) {
    if (settings) {
      heap.lastChild.value = result.settings.heapMb
      cache.lastChild.value = result.settings.cacheMb
    }
    const {stats, lastRun} = result
    const usage = stats ? t('Sterta: ') + format.format(stats.heapUsed / 1048576) +
      ' MiB · Cache: ' + stats.entries + t(' pozycji, ') + stats.hits + t(' trafień') :
      (result.running ? t('Worker gotowy do wywołania') : t('Worker jeszcze nieuruchomiony'))
    const duration = lastRun ? t(' · Ostatni podskrypt: ') + lastRun.hook + ' · Worker: ' +
      (lastRun.workerMs == null ? '—' : format.format(lastRun.workerMs) + ' ms') +
      t(' · Od wysłania do workera: ') + format.format(lastRun.dispatchMs) + ' ms' : ''
    state.textContent = usage + duration
    const sync = result.stateCache
    stateCache.textContent = sync.error ? t('Synchronizacja stanów: ') + sync.error :
      !sync.ready ? t('Synchronizacja stanów: oczekiwanie na pierwszą migawkę') :
      t('Cache stanów: ') + (sync.connected ? t('nasłuch aktywny') : t('brak nasłuchu, odczyt okresowy')) +
        (sync.updatedAt ? t(' · Ostatnie uzgodnienie: ') + new Date(sync.updatedAt).toLocaleString(language) : '')
  }

  async function act(operation, updateSettings = false) {
    if (busy) return
    busy = true
    for (const control of controls.children) control.disabled = true
    try {
      show(await operation(), updateSettings)
      loaded = true
    } catch (error) {
      state.textContent = error.message
    } finally {
      busy = false
      for (const control of controls.children) control.disabled = false
      save.disabled = !loaded
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault()
    act(() => api('engine', 'PUT', {heapMb: Number(heap.lastChild.value), cacheMb: Number(cache.lastChild.value)}), true)
  })
  panel.addEventListener('toggle', () => {
    if (panel.open && !loaded) act(() => api('engine'), true)
  })
  limits.append(heap, cache)
  controls.append(save, button(t('Odśwież statystyki'), () => act(() => api('engine'), !loaded)))
  for (const [action, label] of [['cache', t('Wyczyść cache kodu')], ['states', t('Odśwież stany HA')], ['worker', t('Zresetuj worker')]]) {
    controls.append(button(label, () => {
      if (action === 'worker' && !confirm(t('Zresetować worker? Trwające wykonanie zostanie przerwane.'))) return
      act(() => api('engine/reset', 'POST', {action}), !loaded)
    }))
  }
  form.append(limits, controls, state, stateCache)
  panel.append(el('summary', t('Silnik JavaScript')), form)
  return panel
}

function lifecyclePanel() {
  const panel = el('details', null, {class: 'engine-panel'})
  const form = el('form')
  const fields = el('div', null, {class: 'fields'})
  const status = el('p', null, {role: 'status'})
  const grace = input(t('Czas stabilizacji HA (s)'), 'graceSeconds', '', {
    type: 'number', min: 0, max: 300, required: '',
  })
  const uptime = input(t('Encja Uptime (opcjonalnie)'), 'uptimeEntity', '', {placeholder: 'sensor.uptime'})
  const save = el('button', t('Zapisz ustawienia restartu'), {type: 'submit'})
  let loaded = false

  async function load(method = 'GET') {
    if (save.disabled) return
    save.disabled = true
    try {
      const body = method === 'PUT' ? {
        graceSeconds: Number(grace.lastChild.value), uptimeEntity: uptime.lastChild.value.trim(),
      } : undefined
      const result = await api('lifecycle', method, body)
      grace.lastChild.value = result.settings.graceSeconds
      uptime.lastChild.value = result.settings.uptimeEntity
      status.textContent = result.readyAfter ? t('Stabilizacja do: ') + new Date(result.readyAfter).toLocaleString(language) :
        result.reason ? t('Oczekiwanie na Home Assistant.') : method === 'PUT' ? t('Zapisano.') : ''
      loaded = true
    } catch (error) {
      status.textContent = error.message
    } finally {
      save.disabled = false
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); load('PUT') })
  panel.addEventListener('toggle', () => { if (panel.open && !loaded) load() })
  fields.append(grace, uptime)
  form.append(fields, save, status)
  panel.append(el('summary', t('Restart i stabilizacja Home Assistant')), form)
  return panel
}

function commandQueuePanel() {
  const panel = el('details', null, {class: 'engine-panel'})
  const form = el('form')
  const status = el('p', null, {role: 'status'})
  const fields = el('div', null, {class: 'fields'})
  const gap = input(t('Odstęp między komendami (ms)'), 'gapMs', '', {type: 'number', min: 25, max: 60000, required: ''})
  const pending = input(t('Maks. oczekujących komend'), 'maxPending', '', {type: 'number', min: 1, max: 200, required: ''})
  const expected = input(t('Czas wartości spodziewanej (ms)'), 'expectedValueMs', '',
    {type: 'number', min: 0, max: 60000, required: ''})
  expected.append(el('small', t('0 wyłącza wartość spodziewaną.')))
  const expectedField = expected.querySelector('input')
  const controls = el('div', null, {class: 'actions'})
  const save = el('button', t('Zapisz ustawienia komend'), {type: 'submit'})
  let loaded = false

  async function requestSettings(method = 'GET') {
    if (controls.querySelector('button:disabled')) return
    for (const button of controls.children) button.disabled = true
    try {
      const body = method === 'PUT' ? {
        gapMs: Number(gap.lastChild.value), maxPending: Number(pending.lastChild.value),
        expectedValueMs: Number(expectedField.value),
      } : undefined
      const state = await api('command-queue', method, body)
      gap.lastChild.value = state.settings.gapMs
      pending.lastChild.value = state.settings.maxPending
      expectedField.value = state.settings.expectedValueMs
      status.textContent = t('Oczekujące: ') + state.pending + t(' · W trakcie: ') + (state.busy ? 1 : 0)
      loaded = true
    } catch (error) {
      status.textContent = error.message
    } finally {
      for (const button of controls.children) button.disabled = false
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); requestSettings('PUT') })
  panel.addEventListener('toggle', () => {
    if (panel.open && !loaded) requestSettings()
  })
  fields.append(gap, pending, expected)
  controls.append(save, button(t('Odśwież stan kolejki'), () => requestSettings()))
  form.append(fields, controls, status)
  panel.append(el('summary', t('Kolejka komend Home Assistant')), form)
  return panel
}

function consoleView() {
  const scripts = snapshot.workspace.scripts
  if (!scripts.some(script => script.id === consoleScriptId)) consoleScriptId = scripts[0]?.id ?? ''
  const section = el('div', null, {class: 'journal'})
  const picker = select(t('Zakres skryptu'), 'consoleScript', consoleScriptId,
    scripts.length ? scripts.map(script => [script.id, script.name]) : [['', t('Brak skryptów')]])
  const status = el('p', null, {role: 'status', hidden: ''})
  const source = editor('consoleSource', consoleSource)
  const field = source.querySelector('textarea')
  const output = el('div', null, {'aria-live': 'polite'})
  const context = el('pre', '—', {'aria-label': t('Zawartość ctx')})
  const storage = el('pre', '—', {'aria-label': t('Zawartość storage')})
  let busy = false

  function showStatus(text) {
    status.hidden = !text
    status.textContent = text
  }

  function showMemory(result) {
    context.textContent = consoleScriptId ? JSON.stringify(result.context, null, 2) : '—'
    storage.textContent = JSON.stringify(result.storage, null, 2)
  }

  async function withMemory(action) {
    if (busy) return
    busy = true
    showStatus('')
    picker.lastChild.disabled = true
    for (const control of controls) control.disabled = true
    try {
      await action(consoleScriptId || null)
    } catch (error) {
      showStatus(error.message)
    } finally {
      busy = false
      picker.lastChild.disabled = !scripts.length
      for (const control of controls) control.disabled = false
      clearContext.disabled = run.disabled = !consoleScriptId
    }
  }

  const inspect = () => withMemory(async id => {
    const query = id ? '?' + new URLSearchParams({id}) : ''
    showMemory(await api('memory' + query))
  })
  const reload = button(t('Odśwież pamięć'), inspect)
  const run = button(t('Uruchom kod'), () => withMemory(async id => {
    consoleSource = field.value
    const result = await api('console/run', 'POST', {id, source: consoleSource})
    logList(result.logs, output)
    showMemory(result)
    showStatus(result.error ? t('Błąd wykonania: ') + result.error : t('Kod wykonany.'))
  }))
  function clear(scope) {
    if (!confirm(scope === 'context' ? t('Wyczyścić ctx wybranego skryptu?') :
      t('Wyczyścić storage współdzielony przez wszystkie skrypty?'))) return
    return withMemory(async id => {
      showMemory(await api('memory/clear', 'POST', {id, scope}))
      showStatus((scope === 'context' ? 'ctx' : scope) + t(' wyczyszczono.'))
    })
  }
  const clearContext = button(t('Wyczyść ctx'), () => clear('context'))
  const clearStorage = button(t('Wyczyść storage'), () => clear('storage'))
  const controls = [reload, run, clearContext, clearStorage]
  picker.addEventListener('change', event => {
    consoleScriptId = event.target.value
    context.textContent = '…'
    output.replaceChildren()
    inspect()
  })
  const panes = el('div', null, {class: 'memory-panes'})
  for (const [scope, title, display, clearButton] of [
    ['context', t('ctx · wybrany skrypt'), context, clearContext],
    ['storage', t('storage · wszystkie skrypty'), storage, clearStorage],
  ]) {
    const pane = el('details', null, {class: 'memory-pane'})
    pane.open = openMemory[scope]
    pane.addEventListener('toggle', () => { openMemory[scope] = pane.open })
    pane.append(el('summary', title), display, clearButton)
    panes.append(pane)
  }
  const toolbar = el('div', null, {class: 'list-toolbar'})
  toolbar.append(picker, reload)
  section.append(el('h2', t('Konsola')), toolbar, panes, enginePanel(), lifecyclePanel(), commandQueuePanel(), el('hr'), el('h3', t('Kod JavaScript')),
    el('p', scripts.length ? t('Kod działa z bieżącą pamięcią skryptu. setValue() wysyła zmiany do Home Assistant.') :
      t('Utwórz skrypt, aby uruchamiać kod w jego zakresie.')),
    source, run, status, output)
  inspect()
  return section
}

function invocationView() {
  const section = el('section', null, {class: 'journal invocation-view'})
  const controls = el('div', null, {class: 'invocation-controls'})
  const filters = el('div', null, {class: 'invocation-filters'})
  const actions = el('div', null, {class: 'actions invocation-actions'})
  const period = select(t('Zakres'), 'invocationHours', '1', [['1', t('Ostatnia godzina')], ['24', t('Ostatnie 24 godziny')]])
  const picker = select(t('Skrypt'), 'invocationScript', '', [['', t('Wszystkie skrypty')]])
  const entity = select(t('Encja wyzwalająca'), 'invocationEntity', '', [['', t('Wszystkie encje')]])
  const status = el('p', null, {role: 'status', hidden: ''})
  let resetting = false
  let payload
  let requestId = 0
  let renderedHours
  const number = new Intl.NumberFormat(language, {maximumFractionDigits: 1})
  const ms = duration => duration == null ? '—' : number.format(duration) + ' ms'

  function invocationTable(key, labels, title, emptyText) {
    const group = el('section', null, {class: 'invocation-table ' + (key === 'invocationTotals' ? 'invocation-totals' : 'invocation-recent')})
    const toolbar = el('div', null, {class: 'list-toolbar'})
    const table = el('table', null, {'aria-label': title})
    const body = el('tbody')
    let entries = []
    function draw() {
      const rows = sortedRows(entries, tableSort[key].order).map(({display, resultStatus}) => {
        const row = el('tr')
        display.forEach((value, index) => {
          const cell = el('td')
          if (resultStatus && index === display.length - 1) {
            cell.append(el('span', String(value), {class: 'invocation-result', 'data-status': resultStatus}))
          } else cell.textContent = String(value)
          row.append(cell)
        })
        return row
      })
      if (!rows.length) {
        const row = el('tr')
        row.append(el('td', emptyText, {colspan: labels.length}))
        rows.push(row)
      }
      body.replaceChildren(...rows)
    }
    toolbar.append(el('h3', title))
    table.append(sortableHeaders(key, labels, draw, toolbar), body)
    const scroll = el('div', null, {class: 'table-scroll'})
    scroll.append(table)
    group.append(toolbar, scroll)
    draw()
    return {group, update(rows) { entries = rows; draw() }}
  }

  const totals = invocationTable('invocationTotals',
    [t('Skrypt'), t('Liczba'), t('Na godzinę'), t('Średni czas'), t('Najdłuższe'), t('Błędy'), t('Timeouty'), t('Z komendami')],
    t('Statystyki skryptów'), t('Brak skryptów.'))
  const recent = invocationTable('invocationRecent',
    [t('Czas'), t('Skrypt'), t('Podskrypt'), t('Encja'), t('Czas trwania'), t('Wysłane komendy'), t('Wynik')],
    t('Ostatnie wywołania'), t('Brak wywołań w tym zakresie.'))

  function show() {
    if (!payload) return
    const hours = Number(period.lastChild.value)
    const id = picker.lastChild.value
    const names = new Map(payload.scripts.map(script => [script.id, script.name]))
    const stats = new Map(payload.totals.map(item => [item.id, item]))
    totals.update(payload.scripts.filter(script => !id || script.id === id).map(({id, name}) => {
      const {count, avg, max, errors, timeouts, withCommands, trackedCommands} = stats.get(id) ??
        {count: 0, errors: 0, timeouts: 0, withCommands: 0, trackedCommands: 0}
      const commandRuns = !count || trackedCommands === count ? withCommands : trackedCommands ? '≥' + withCommands : '—'
      return {sortValues: [name, count, count / hours, avg, max, errors, timeouts, trackedCommands || !count ? withCommands : null],
        display: [name, count, number.format(count / hours), ms(avg), ms(max), errors, timeouts, commandRuns]}
    }))
    const labels = {ok: 'OK', error: t('Błąd'), timeout: t('Przekroczono limit')}
    recent.update(payload.recent.filter(entry => !id || entry.id === id).map(entry => {
      const {at, hook, duration, commands} = entry
      const name = names.get(entry.id) ?? entry.id
      const result = labels[entry.status]
      return {resultStatus: entry.status, sortValues: [at, name, hook, entry.entity, duration, commands, result],
        display: [new Date(at).toLocaleString(language), name, hook, entry.entity ?? '—', ms(duration), commands ?? '—', result]}
    }))
  }

  async function load() {
    const id = ++requestId
    try {
      const hours = period.lastChild.value
      const params = new URLSearchParams({hours})
      if (entity.lastChild.value) params.set('entity', entity.lastChild.value)
      const result = await api('invocations?' + params)
      if (id !== requestId || !section.isConnected) return
      if (JSON.stringify(result.scripts) !== JSON.stringify(payload?.scripts)) {
        const field = picker.lastChild
        const selected = field.value
        field.replaceChildren(el('option', t('Wszystkie skrypty'), {value: ''}),
          ...result.scripts.map(script => el('option', script.name, {value: script.id})))
        if (result.scripts.some(script => script.id === selected)) field.value = selected
      }
      if (JSON.stringify(result.entities) !== JSON.stringify(payload?.entities)) {
        const field = entity.lastChild
        const selected = field.value
        const options = result.entities.map(({id, aliases}) =>
          el('option', aliases.length ? aliases.join(', ') + ' · ' + id : id, {value: id}))
        if (selected && !result.entities.some(item => item.id === selected)) options.push(el('option', selected, {value: selected}))
        field.replaceChildren(el('option', t('Wszystkie encje'), {value: ''}), ...options)
        field.value = selected
      }
      updateResetButtons()
      status.hidden = true
      showConnection(result)
      const same = payload && renderedHours === hours &&
        JSON.stringify([payload.scripts, payload.totals, payload.recent]) ===
          JSON.stringify([result.scripts, result.totals, result.recent])
      payload = result
      renderedHours = hours
      if (!same) show()
    } catch (error) {
      if (id !== requestId) return
      status.textContent = error.message
      status.hidden = false
    }
  }
  function updateResetButtons() {
    resetScript.disabled = resetting || !picker.lastChild.value
    resetEntity.disabled = resetting || !entity.lastChild.value
  }

  async function reset(scope) {
    if (resetting) return
    const id = picker.lastChild.value || null
    const entityId = entity.lastChild.value || null
    const filter = scope === 'script' ? {id} : {id, entity: entityId}
    const question = scope === 'script' ? t('Wyczyścić wszystkie statystyki wybranego skryptu?') :
      t('Wyczyścić statystyki wybranej encji') + (id ? t(' dla wybranego skryptu?') : '?')
    if (!confirm(question)) return
    resetting = true
    status.hidden = true
    updateResetButtons()
    try {
      await api('invocations/reset', 'POST', filter)
      await load()
      status.textContent = t('Statystyki wyczyszczone.')
      status.hidden = false
    } catch (error) {
      status.textContent = error.message
      status.hidden = false
    } finally {
      resetting = false
      updateResetButtons()
    }
  }
  const resetScript = button(t('Resetuj statystyki skryptu'), () => reset('script'))
  const resetEntity = button(t('Resetuj statystyki encji'), () => reset('entity'))
  period.addEventListener('change', load)
  entity.addEventListener('change', () => { updateResetButtons(); load() })
  picker.addEventListener('change', () => { updateResetButtons(); show() })
  resetScript.className = resetEntity.className = 'delete-item'
  filters.append(period, picker, entity)
  const refreshButton = button(t('Odśwież'), load)
  refreshButton.prepend(el('span', '↻ ', {'aria-hidden': 'true'}))
  actions.append(refreshButton, resetScript, resetEntity)
  controls.append(filters, actions)
  updateResetButtons()
  section.append(el('h2', t('Wywołania')), controls, status, totals.group, recent.group)
  refreshView = load
  load()
  return section
}

async function copyText(text) {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Ingress can run over HTTP, where the asynchronous clipboard may be unavailable.
    }
  }
  const active = document.activeElement
  const field = el('textarea', null, {class: 'clipboard-buffer', readonly: ''})
  const container = active?.closest('dialog[open]') ?? document.body
  container.append(field)
  field.value = text
  field.focus({preventScroll: true})
  field.select()
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
    active?.focus({preventScroll: true})
  }
}

async function copyScriptJSON(form, item, actions) {
  const text = JSON.stringify(read(form, item), null, 2)
  if (await copyText(text)) {
    form.querySelector('.script-json-copy')?.remove()
    notice(t('Skopiowano definicję skryptu.'))
    return
  }
  let field = form.querySelector('.script-json-copy')
  if (!field) {
    field = el('textarea', null, {class: 'script-json-copy', readonly: '', rows: 8,
      'aria-label': t('Definicja skryptu JSON')})
    actions.before(field)
  }
  field.value = text
  field.focus()
  field.select()
  notice(t('Definicja JSON jest zaznaczona. Skopiuj ją skrótem klawiaturowym.'))
}

function renderLanguage() {
  document.documentElement.lang = language
  document.querySelector('.app-header nav').setAttribute('aria-label', t('Sekcje'))
  panel.setAttribute('aria-label', t('Edytor'))
  for (const button of document.querySelectorAll('[data-tab]')) {
    button.querySelector('.tab-label').textContent = t(tabLabels[button.dataset.tab])
  }
}

function languageSettings() {
  const section = el('section', null, {class: 'journal language-settings'})
  const field = select(t('Język interfejsu'), 'language', languagePreference,
    [['auto', t('Jak w Home Assistant')], ...Object.entries(languages)])
  field.lastChild.addEventListener('change', event => {
    setLanguagePreference(event.target.value)
    renderLanguage()
    if (snapshot) showConnection(snapshot)
    render()
    panel.querySelector('[name="language"]').focus()
  })
  section.append(el('h2', t('Ustawienia')), field, el('p', t('Język jest zapamiętywany w tej przeglądarce.')))
  return section
}

function aboutSettings() {
  const section = el('section',null,{class:'journal about-panel'})
  const version = el('p',t('Wersja') + ' ')
  version.append(el('span',aboutVersion,{'data-app-version':''}))
  section.append(el('h2',t('O aplikacji Script Studio')),version,
    el('p',t('Edytuj, testuj i monitoruj automatyzacje JavaScript dla Home Assistanta.')),
    el('p',t('Jeśli aplikacja Ci się przydaje, możesz wesprzeć jej rozwój.')),
    el('a','Buy me a coffee',{class:'coffee-link',href:'https://buymeacoffee.com/buuuudzik',target:'_blank',rel:'noopener noreferrer'}))
  return section
}

function backupSettings() {
  const section = el('section', null, {class: 'journal backup-settings'})
  const feedback = el('p', null, {role: 'status'})
  const file = input(t('Plik kopii JSON'), 'backupFile', '', {type: 'file', accept: '.json,application/json'})
  const enable = input(t('Włącz skrypty oznaczone w kopii jako aktywne'), 'backupEnable', false, {type: 'checkbox'})
  let busy = false
  let backup
  const download = button(t('Pobierz kopię'), async () => {
    if (busy) return
    busy = true
    updateControls()
    feedback.textContent = ''
    try {
      const response = await fetch('api/backup')
      if (!response.ok) throw new Error(t((await response.json()).error))
      const url = URL.createObjectURL(await response.blob())
      const link = el('a', null, {href: url, download: 'script-studio-' + new Date().toISOString().replaceAll(':', '-') + '.json'})
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      feedback.textContent = t('Kopia gotowa do pobrania.')
    } catch (error) {
      feedback.textContent = error.message
    } finally {
      busy = false
      updateControls()
    }
  })
  const restore = button(t('Przywróć kopię'), async () => {
    if (busy || !backup) return
    busy = true
    updateControls()
    try {
      const {revision} = await api('workspace')
      if (!confirm(t('Zastąpić bieżącą konfigurację i pamięć zawartością tej kopii?'))) return
      await api('backup/restore', 'POST', {backup, revision, enableScripts: enable.lastChild.checked})
      await refresh()
      backup = undefined
      file.lastChild.value = ''
      enable.lastChild.checked = false
      feedback.textContent = t('Przywrócono kopię.')
    } catch (error) {
      feedback.textContent = error.message
    } finally {
      busy = false
      updateControls()
    }
  })
  function updateControls() {
    download.disabled = file.lastChild.disabled = busy
    restore.disabled = enable.lastChild.disabled = busy || !backup
  }
  file.lastChild.addEventListener('change', async () => {
    backup = undefined
    feedback.textContent = ''
    updateControls()
    const selected = file.lastChild.files[0]
    if (!selected) return
    try {
      if (selected.size > backupMaxBytes) throw new Error(t('Kopia przekracza limit 32 MiB.'))
      const candidate = JSON.parse(await selected.text())
      if (file.lastChild.files[0] !== selected) return
      if (candidate?.format !== backupFormat || candidate.version !== backupVersion ||
          !['objects', 'libraries', 'scripts'].every(key => Array.isArray(candidate.workspace?.[key]))) {
        throw new Error(t('Nieprawidłowy format kopii Script Studio.'))
      }
      backup = candidate
      feedback.textContent = [t('Obiekty') + ' · ' + backup.workspace.objects.length,
        t('Biblioteki') + ' · ' + backup.workspace.libraries.length, t('Skrypty') + ' · ' + backup.workspace.scripts.length].join('  |  ')
    } catch (error) {
      if (file.lastChild.files[0] === selected) {
        feedback.textContent = error instanceof SyntaxError ? t('Nieprawidłowy format kopii Script Studio.') : error.message
      }
    } finally {
      updateControls()
    }
  })
  updateControls()
  section.append(el('h2', t('Kopia zapasowa')), el('p', t('Kopia obejmuje konfigurację, kod, opisy bibliotek oraz ctx i storage.')),
    download, el('h3', t('Przywracanie')), file, enable, restore, feedback)
  return section
}

function render() {
  destroyEditors()
  refreshView = undefined
  consumeObjects = consumeActivity = undefined
  live.watch(tab === 'objects' ? 'objects' : tab === 'logs' ? 'activity' :
    tab === 'scripts' && editorOpen ? 'statuses' : 'none')
  for (const button of document.querySelectorAll('[data-tab]')) {
    button.setAttribute('aria-current', String(button.dataset.tab === tab))
  }
  if (tab === 'settings') {
    const settings = el('div', null, {class: 'settings-view'})
    settings.append(languageSettings(), commandQueuePanel(), backupSettings(), aboutSettings())
    panel.replaceChildren(settings)
    return
  }
  if (tab === 'invocations') {
    panel.replaceChildren(invocationView())
    return
  }
  if (tab === 'console') {
    panel.replaceChildren(consoleView())
    return
  }
  if (tab === 'guide') {
    panel.replaceChildren(apiGuide())
    return
  }
  if (tab === 'logs') {
    const journal = el('div', null, {class: 'journal'})
    const list = el('div')
    const filter = select(t('Poziom'), 'filter', logLevel, [['', t('Wszystkie')], ['alert', t('Alerty')], ['error', t('Błędy')], ['log', t('Logi')]])
    const search = input(t('Szukaj w dzienniku'), 'logQuery', logQuery,
      {type: 'search', placeholder: t('Treść, skrypt lub podskrypt')})
    const show = () => {
      const query = logQuery.trim().toLocaleLowerCase('pl')
      const entries = snapshot.logs.filter(entry =>
        (!logLevel || entry.level === logLevel) &&
        [entry.text, entry.script, entry.hook].some(text => text.toLocaleLowerCase('pl').includes(query)))
      logList(entries, list)
      if (!entries.length && snapshot.logs.length) list.firstChild.textContent = t('Brak pasujących wpisów.')
    }
    filter.addEventListener('change', event => {
      logLevel = event.target.value
      show()
    })
    search.addEventListener('input', event => {
      logQuery = event.target.value
      show()
    })
    let activityRequest = 0
    const display = activity => {
      snapshot.logs = activity.logs
      showConnection(activity)
      show()
    }
    consumeActivity = activity => {
      activityRequest++
      display(activity)
    }
    refreshView = async () => {
      const id = ++activityRequest
      const activity = await api('activity')
      if (id === activityRequest) display(activity)
    }
    const toolbar = el('div', null, {class: 'list-toolbar log-toolbar'})
    const clear = button(t('Wyczyść dziennik'), async () => {
      if (!confirm(t('Usunąć wszystkie zapisane logi, błędy i alerty?'))) return
      clear.disabled = true
      try {
        const activity = await api('logs/clear', 'POST', {})
        activityRequest++
        display(activity)
        notice(t('Wyczyszczono dziennik.'))
      } catch (error) {
        notice(error.message)
      } finally {
        clear.disabled = false
      }
    })
    toolbar.append(search, filter, button(t('Odśwież'), async () => {
      try { await refreshView?.() } catch (error) { notice(error.message) }
    }), clear)
    journal.append(el('h2', t('Logi')), toolbar, list)
    show()
    panel.replaceChildren(journal)
    return
  }
  const items = snapshot.workspace[tab]
  const savedItem = items[selected]
  const item = savedItem ?? (tab === 'scripts' ? scriptDraft : undefined) ?? {}
  const stateListeners = scriptStateListeners = new Map()
  const listView = tab === 'scripts' ? scriptsTable(items, stateListeners) : tab === 'objects' ? objectTable(items) : libraryTable(items)
  const refreshList = refreshView
  if (!editorOpen) {
    panel.replaceChildren(listView)
    return
  }
  const form = el('form')
  const fields = el('div', null, {class: 'fields'})
  const heading = el('h2', item.name ?? item.alias ??
    (tab === 'scripts' ? t('Nowy skrypt') : tab === 'objects' ? t('Nowy obiekt') : t('Nowa biblioteka')))
  form.append(heading, fields)
  if (tab === 'objects') {
    objectIdentity(fields, item)
    fields.append(input(t('Opis aliasu'), 'description', item.description, {maxlength: 240}))
    const valueType = select(t('Typ wartości'), 'type', item.type ?? 'auto',
      [['auto', t('Automatyczny')], ['boolean', t('Logiczny')], ['number', t('Liczba (typ)')], ['text', t('Tekst')], ['rgb', 'RGB (light)']])
    const invert = input(t('Odwróć wartość logiczną'), 'invert', item.invert, {type: 'checkbox', role: 'switch', class: 'active-switch'})
    const syncInvert = () => {
      const supported = ['auto', 'boolean'].includes(valueType.lastChild.value)
      invert.lastChild.disabled = !supported
      invert.hidden = !supported
    }
    valueType.addEventListener('change', syncInvert)
    syncInvert()
    fields.append(referencePicker(t('Tagi'), 'tags', item.tags, snapshot.workspace.objects.flatMap(object => object.tags), true),
      valueType,
      select(t('Dostęp'), 'access', item.readOnly ? 'readOnly' : 'writable',
        [['writable', t('Odczyt i zapis')], ['readOnly', t('Tylko odczyt')]]), invert)
    const locked = input(t('Zablokuj zapis do encji'), 'locked', item.locked,
      {type: 'checkbox', role: 'switch', class: 'active-switch', 'aria-describedby': 'object-lock-hint'})
    const protection = el('div')
    protection.append(locked, el('small', t('Blokuje sterowanie z tabeli i skryptów, także przez inne aliasy tej encji.'),
      {id: 'object-lock-hint'}))
    fields.append(protection)
    const notesLabel = el('label', t('Notatki'))
    const notes = el('textarea', null, {name: 'notes', rows: 4, maxlength: 8000})
    notes.value = item.notes ?? ''
    notesLabel.append(notes)
    form.append(notesLabel)
  } else if (tab === 'libraries') {
    fields.append(input(t('Nazwa używana w import'), 'name', item.name, {required: ''}),
      input(t('Wersja'), 'version', item.version ?? '1.0.0', {required: '', maxlength: 40}))
    const description = el('label', t('Opis lub instrukcja biblioteki'))
    const notes = el('textarea', null, {name: 'description', rows: 4, maxlength: 8000})
    notes.value = item.description ?? ''
    description.append(notes)
    form.append(description, editor('code', item.code))
  } else {
    scriptFields(form, fields, item)
    const statusLine = el('p')
    const showStatus = statuses => {
      const status = statuses[item.id]
      statusLine.hidden = !status
      statusLine.textContent = status ? t('Ostatnie wykonanie: ') + status.hook + ' · ' +
        (status.error ?? new Date(status.timestamp).toLocaleString(language)) : ''
    }
    showStatus(snapshot.statuses)
    form.append(statusLine)
    consumeActivity = activity => showStatus(activity.statuses)
    refreshView = async () => {
      const activity = await api('activity')
      showConnection(activity)
      showStatus(activity.statuses)
    }
  }
  const actions = el('div', null, {class: 'actions modal-actions'})
  const save = el('button', t('Zapisz'), {type: 'submit'})
  const section = tab
  async function persist(remove = false) {
    if (changingScriptState || save.disabled) return
    const workspace = structuredClone(snapshot.workspace)
    let index = selected
    let rename
    if (remove) workspace[section].splice(index, 1)
    else {
      const updated = read(form, item)
      if (section === 'objects' && item.alias && item.alias !== updated.alias) {
        rename = {from: item.alias, to: updated.alias}
      }
      if (index < 0) index = workspace[section].length
      workspace[section][index] = updated
    }
    save.disabled = true
    if (section === 'scripts') form.elements.enabled.disabled = true
    try {
      await api('workspace', 'PUT', {workspace, revision: snapshot.revision, rename})
      await refresh()
      if (tab === section) {
        const closeAfterSave = form.isConnected && section === 'objects' && !remove
        if (form.isConnected) {
          selected = remove || closeAfterSave ? -1 : index
          scriptDraft = undefined
          if (remove || closeAfterSave) editorOpen = false
        }
        render()
        if (closeAfterSave) {
          const target = panel.querySelector(`[data-editor-index="${index}"]:not([hidden] *)`) ??
            panel.querySelector('[data-add-item]')
          target?.focus()
        }
      }
      notice(remove ? t('Usunięto.') : t('Zapisano.'))
    } catch (error) {
      notice(error.message)
    } finally {
      save.disabled = false
      if (section === 'scripts') form.elements.enabled.disabled = false
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); persist() })
  if (savedItem) {
    const label = {objects: t('Usuń obiekt'), scripts: t('Usuń skrypt'), libraries: t('Usuń bibliotekę')}[section]
    const deleteButton = button(label, () => {
      const memory = section === 'scripts' ? t(' Jego ctx również zostanie usunięty.') : ''
      if (confirm(t('Usunąć ') + (item.name ?? item[keys[section]]) + '?' + memory)) persist(true)
    })
    deleteButton.className = 'delete-item'
    actions.append(deleteButton)
  }
  if (section === 'scripts') {
    actions.append(button(t('Utwórz kopię'), () => {
      scriptDraft = duplicateScript(read(form, item), items, randomId(), {fallbackName: t('Skrypt'), copyLabel: t('kopia')})
      selected = -1
      render()
      notice(t('Kopia robocza jest wyłączona. Kliknij Zapisz, aby ją dodać.'))
    }), button(t('Kopiuj JSON'), () => copyScriptJSON(form, item, actions)))
    if (savedItem) {
      const restart = button(t('Restartuj skrypt'), async () => {
        if (restart.disabled) return
        restart.disabled = true
        try {
          const {active, error} = await api('scripts/restart', 'POST', {id: savedItem.id})
          notice(error ? 'onInit · ' + error :
            active ? t('Skrypt uruchomiono ponownie.') : t('Skrypt zostanie uruchomiony po synchronizacji Home Assistant.'))
        } catch (error) {
          notice(error.message)
        } finally {
          restart.disabled = false
        }
      })
      restart.hidden = !savedItem.enabled
      bindScriptState(form.elements.enabled, savedItem, stateListeners, () => {
        restart.hidden = !savedItem.enabled
      })
      actions.append(restart)
    }
    if (savedItem) form.append(manualTest(form, item))
  }
  actions.append(save)
  form.append(actions)
  heading.id = 'editor-title'
  const dialog = el('dialog', null, {'aria-labelledby': heading.id})
  const close = button('×', () => dialog.close())
  close.className = 'modal-close'
  close.setAttribute('aria-label', t('Zamknij'))
  const modalHeader = el('div', null, {class: 'modal-heading'})
  modalHeader.append(heading, close)
  const feedback = el('p', null, {class: 'modal-message', role: 'status', hidden: ''})
  form.prepend(modalHeader, feedback)
  dialog.append(form)
  dialog.addEventListener('close', () => {
    if (!dialog.isConnected) return
    destroyEditors()
    const opener = listView.querySelector(`[data-editor-index="${selected}"]:not([hidden] *)`) ??
      listView.querySelector('[data-add-item]')
    dialog.remove()
    editorOpen = false
    scriptDraft = undefined
    selected = -1
    refreshView = refreshList
    if (tab === 'scripts') {
      consumeActivity = undefined
      live.watch('none')
    }
    opener?.focus()
    refreshSharedWorkspace()
  })
  panel.replaceChildren(listView, dialog)
  dialog.showModal()
}

for (const link of document.querySelectorAll('[data-tab]')) {
  link.addEventListener('click', async () => {
    tab = link.dataset.tab
    selected = -1
    editorOpen = false
    scriptDraft = undefined
    notice('')
    if (tab === 'logs' || tab === 'console' || !snapshot || (publishedRevision >= 0 && publishedRevision !== snapshot.revision)) {
      try { await refresh() } catch (error) { notice(error.message); return }
    }
    render()
  })
}

renderLanguage()
try { await refresh(); render() } catch (error) { notice(error.message) }
live.start()
window.addEventListener('pagehide', () => live.stop())
window.addEventListener('pageshow', () => live.start())

async function fallback() {
  if (polling || document.hidden || live.connected || tab === 'invocations') return
  polling = true
  try {
    if (tab === 'objects' || !refreshView) showConnection(await api('activity'))
    await refreshView?.()
  } catch {
    document.querySelector('#connection').textContent = t('Brak połączenia z Script Studio')
  } finally {
    polling = false
  }
}

setTimeout(fallback, 5000)
setInterval(fallback, 30000)
setInterval(() => {
  if (tab === 'invocations' && !document.hidden) refreshView?.()
}, 10000)
