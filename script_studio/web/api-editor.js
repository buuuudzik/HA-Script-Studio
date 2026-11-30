import {t} from './locale.js'
import {syntaxTree} from '@codemirror/language'
import {javascriptLanguage} from '@codemirror/lang-javascript'
import {Decoration, ViewPlugin} from '@codemirror/view'

const globals = {
  object: ['variable', 'Obiekty Home Assistant dostępne przez alias i tagi'],
  history: ['variable', 'Historia stanów obiektów'],
  lifecycle: ['variable', 'Przyczyna onInit i czas od ostatniej aktywności skryptu'],
  notify: ['variable', 'Powiadomienia aplikacji Home Assistant Companion'],
  event: ['variable', 'Dane zdarzenia w onEvent i onCommand lub null'],
  ctx: ['variable', 'Trwały stan bieżącego skryptu'],
  context: ['variable', 'Starsza nazwa ctx'],
  storage: ['variable', 'Trwały stan współdzielony przez skrypty'],
  error: ['variable', 'Dane błędu w onError lub null'],
  log: ['function', '(...wartości) · Dodaje wpis do dziennika'],
  alert: ['function', '(...wartości) · Dodaje alert do dziennika'],
  fetch: ['function', '(url, opcje) · Wysyła zapytanie HTTP ze skryptu'],
  pause: ['function', '(ms) · Czeka przez podany czas w milisekundach'],
}
const members = {
  object: {
    get: '(alias) · Pobiera obiekt po aliasie',
    setValue: '(alias, value) · Zapisuje wartość do aliasu',
    getByTags: '(tagLubLista, {match}) · Wyszukuje obiekty po tagach',
    getTriggerAliases: '() · Zwraca aliasy wyzwalające onEvent',
  },
  history: {get: '(aliasLubLista, {from, to}) · Pobiera historię stanów'},
  entity: {
    getAlias: '() · Zwraca alias obiektu',
    getEntityId: '() · Zwraca ID przypisanej encji Home Assistant',
    toJSON: '() · Zwraca alias, encję, wartość i status',
    getValue: '() · Zwraca bieżącą wartość',
    getLightCapabilities: '() · Zwraca dostępne funkcje lampy RGB',
    getValueConstraints: '() · Zwraca min, max, step i dostępne opcje encji',
    getValueStatus: '() · Wyjaśnia dostępność i poprawność bieżącego stanu',
    isValueValid: '() · Sprawdza, czy bieżąca wartość jest poprawna',
    getPreviousValue: '() · Zwraca poprzednią wartość',
    getLastUpdated: '() · Zwraca czas ostatniej aktualizacji',
    getLastChanged: '() · Zwraca czas ostatniej zmiany wartości',
    setValue: '(wartość) · Ustawia wartość w Home Assistant',
    inverseValue: '() · Przełącza bieżący stan obiektu',
  },
  event: {
    getValue: '() · Zwraca wartość zdarzenia',
    getValueStatus: '() · Zwraca status wartości zdarzenia',
    isValueValid: '() · Sprawdza, czy wartość zdarzenia jest poprawna',
    getPreviousValue: '() · Zwraca wartość sprzed zdarzenia',
    getAlias: '() · Zwraca alias obiektu',
    getTag: '() · Zwraca pierwszy pasujący tag',
    getTags: '() · Zwraca wszystkie tagi obiektu',
    getTimestamp: '() · Zwraca czas zdarzenia',
    setObjectValue: '(value) · Zapisuje wartość do obiektu zdarzenia',
    inverseObjectValue: '() · Przełącza bieżący stan obiektu zdarzenia',
    getCommand: '() · Zwraca nazwę komendy w onCommand',
    getPayload: '() · Zwraca dane przekazane z komendą',
    toJSON: '() · Zwraca dane zdarzenia jako obiekt',
  },
  lifecycle: {
    getReason: '() · Zwraca przyczynę onInit',
    getLastActiveAt: '() · Zwraca czas ostatniej aktywności',
    getInactiveMs: '() · Zwraca czas od ostatniej aktywności w ms',
    getLastRunAt: '() · Zwraca czas ostatniego wykonania',
    getLastRunAgeMs: '() · Zwraca czas od ostatniego wykonania w ms',
    getHomeAssistantStartedAt: '() · Zwraca znany czas uruchomienia Home Assistant',
    getInfo: '() · Zwraca komplet informacji o aktywności',
  },
  notify: {mobile: '(telefon, {title, message, vibration, channel, ttl, priority}) · Wysyła powiadomienie'},
  error: {message: 'Treść błędu', hook: 'Nazwa podskryptu, w którym wystąpił błąd'},
}

function declarationTypes(state, before = state.doc.length) {
  const types = new Map()
  syntaxTree(state).iterate({
    to: before,
    enter(node) {
      if (node.name !== 'VariableDeclaration') return
      for (let name = node.node.firstChild; name; name = name.nextSibling) {
        const expression = name.nextSibling?.name === 'Equals' ? name.nextSibling.nextSibling : null
        if (name.name !== 'VariableDefinition' || !expression || expression.to > before) continue
        const kind = receiverType(state.sliceDoc(expression.from, expression.to), types)
        if (kind) types.set(state.sliceDoc(name.from, name.to), kind)
      }
    },
  })
  return types
}

function receiverType(source, types) {
  const text = source.trim()
  if (types.has(text)) return types.get(text)
  if (Object.hasOwn(members, text) && text !== 'entity') return text
  if (/^object\s*\.\s*get\s*\([\s\S]*?\)$/.test(text)) return 'entity'
  if (/^object\s*\.\s*getByTags\s*\([\s\S]*?\)$/.test(text)) return 'collection'
  const item = /^(.+?)(?:\.[\p{L}\p{N}_$]+|\[['"][^'"]+['"]\])$/u.exec(text)
  if (item && receiverType(item[1], types) === 'collection') return 'entity'
}

function signature(node, state) {
  if (node?.name !== 'CallExpression' || node.firstChild?.name !== 'MemberExpression') return null
  const {from, to} = node.firstChild
  return state.sliceDoc(from, to).replace(/\s/g, '')
}

function referenceKind(node, state) {
  const parent = node.parent
  if (!parent) return null
  if (parent.name === 'ImportDeclaration') return 'libraries'
  if (parent.name === 'BinaryExpression') {
    const compare = node.prevSibling?.name === 'CompareOp' ? node.prevSibling : node.nextSibling
    if (!compare || !/^(!==|===|!=|==)$/.test(state.sliceDoc(compare.from, compare.to))) return null
    const method = signature(compare.prevSibling?.from === node.from ? compare.nextSibling : compare.prevSibling, state)
    if (method === 'event.getAlias') return 'aliases'
    if (method === 'event.getTag') return 'tags'
    return null
  }
  const array = parent.name === 'ArrayExpression'
  const args = array ? parent.parent : parent
  if (args?.name !== 'ArgList') return null
  const argument = array ? parent : node
  if (args.firstChild?.nextSibling?.from !== argument.from) return null
  const method = signature(args.parent, state)
  if ((method === 'object.get' || method === 'object.setValue') && !array) return 'aliases'
  if (method === 'history.get') return 'aliases'
  if (method === 'notify.mobile' && !array) return 'mobileTargets'
  if (method === 'object.getByTags') return 'tags'
  if (args.parent?.firstChild?.name === 'import' && !array) return 'libraries'
  return null
}

function quotedReference(context) {
  const {state, pos} = context
  let node = syntaxTree(state).resolveInner(pos, -1)
  while (node && node.name !== 'String' && node.name !== 'TemplateString') node = node.parent
  if (!node || pos <= node.from) return null
  const quote = state.sliceDoc(node.from, node.from + 1)
  if (!/['"`]/.test(quote)) return null
  const text = state.sliceDoc(node.from + 1, pos)
  if (text.includes(quote) || (quote === '`' && text.includes('${'))) return null
  const kind = referenceKind(node, state)
  return kind ? {kind, from: node.from + 1, quote} : null
}

function literalOptions(context, catalog) {
  const reference = quotedReference(context)
  if (reference) {
    const {kind, from, quote} = reference
    return {
      from,
      validFor: text => !text.includes(quote) && !text.includes('\n'),
      options: (catalog[kind] ?? []).map(label => ({
        label,
        type: 'constant',
        apply(view, _completion, start, end) {
          const {state} = view
          const token = syntaxTree(state).resolveInner(start, 1)
          const suffix = token.name === 'String' || token.name === 'TemplateString' ? token.to : end
          const escaped = label.replaceAll('\\', '\\\\').replaceAll(quote, '\\' + quote)
          const insert = (quote === '`' ? escaped.replaceAll('${', '\\${') : escaped) + quote
          view.dispatch({changes: {from: start, to: Math.max(end, suffix), insert},
            selection: {anchor: start + insert.length}})
        },
      })),
    }
  }
  return null
}

export function apiCompletion(catalog) {
  return context => {
    const line = context.state.sliceDoc(context.state.doc.lineAt(context.pos).from, context.pos)
    const node = syntaxTree(context.state).resolveInner(context.pos, -1)
    if (node.name.includes('Comment')) return null
    const literals = literalOptions(context, catalog)
    if (literals) return literals
    if (node.name === 'String' || node.name === 'TemplateString') return null

    const field = /[\p{L}\p{N}_$]*$/u.exec(line)[0]
    const beforeField = line.slice(0, line.length - field.length)
    const receiver = /([\p{L}_$][\p{L}\p{N}_$.]*(?:\s*\([^;]*\)|\[['"][^'"]+['"]\])?(?:\.[\p{L}\p{N}_$]+)?)\s*\??\.\s*$/u.exec(beforeField)
    if (receiver) {
      const kind = receiverType(receiver[1], declarationTypes(context.state, context.pos))
      const options = kind === 'collection' ?
        catalog.aliases.filter(label => /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(label))
          .map(label => ({label, type: 'property'})) :
        Object.entries(members[kind] ?? {}).map(([label, detail]) => ({
          label, detail: t(detail), type: kind === 'error' ? 'property' : 'method',
        }))
      return options.length ? {from: context.pos - field.length, options, validFor: /^[\p{L}\p{N}_$]*$/u} : null
    }
    if (!field && !context.explicit) return null

    return {
      from: context.pos - field.length,
      options: Object.entries(globals).map(([label, [type, detail]]) => ({label, detail: t(detail), type})),
      validFor: /^[\p{L}\p{N}_$]*$/u,
    }
  }
}

const apiMark = Decoration.mark({class: 'cm-studio-api'})
function highlightAPI(view, catalog) {
  const types = declarationTypes(view.state)
  const ranges = []
  for (const {from, to} of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from, to,
      enter(node) {
        if (node.name === 'String' || node.name === 'TemplateString') {
          const kind = referenceKind(node.node, view.state)
          if (kind !== 'aliases' && kind !== 'tags') return
          const text = view.state.sliceDoc(node.from, node.to)
          const value = text.slice(1, -1)
          if (text.length >= 2 && text[0] === text.at(-1) && !value.includes('\\') &&
            !(text[0] === '`' && value.includes('${')) && !catalog[kind].includes(value)) {
            const title = (kind === 'aliases' ? t('Niedostępny alias: ') : t('Niedostępny tag: ')) + value
            ranges.push(Decoration.mark({class: 'cm-unknown-reference', attributes: {title}}).range(node.from, node.to))
          }
          return
        }
        if (node.name !== 'VariableName' && node.name !== 'PropertyName') return
        const text = view.state.sliceDoc(node.from, node.to)
        if (node.name === 'VariableName' && Object.hasOwn(globals, text)) {
          ranges.push(apiMark.range(node.from, node.to))
        }
        if (node.name === 'PropertyName' && node.node.parent?.name === 'MemberExpression') {
          const receiver = node.node.parent.firstChild
          const kind = receiverType(view.state.sliceDoc(receiver.from, receiver.to), types)
          if (Object.hasOwn(members[kind] ?? {}, text)) ranges.push(apiMark.range(node.from, node.to))
        }
      },
    })
  }
  return Decoration.set(ranges, true)
}

export function studioAPI(catalog) {
  const apiHighlight = ViewPlugin.fromClass(class {
    constructor(view) {
      this.decorations = highlightAPI(view, catalog)
    }

    update(update) {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.state) !== syntaxTree(update.startState)) {
        this.decorations = highlightAPI(update.view, catalog)
      }
    }
  }, {decorations: plugin => plugin.decorations})
  return [javascriptLanguage.data.of({autocomplete: apiCompletion(catalog)}), apiHighlight]
}
