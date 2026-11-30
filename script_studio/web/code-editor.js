import {t} from './locale.js'
import {basicSetup, EditorView} from 'codemirror'
import {EditorState} from '@codemirror/state'
import {javascript} from '@codemirror/lang-javascript'
import {forceLinting, linter, lintGutter, openLintPanel} from '@codemirror/lint'
import {oneDark} from '@codemirror/theme-one-dark'
import {studioAPI} from './api-editor.js'

function position(doc, line = 1, column = 1) {
  const row = doc.line(Math.min(doc.lines, Math.max(1, line)))
  return Math.min(row.to, row.from + Math.max(0, column - 1))
}

export function showLintIssues(view) {
  forceLinting(view)
  openLintPanel(view)
}

export function mountEditor(parent, field, api, lintStatus, catalog, onChange) {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  return new EditorView({
    parent,
    doc: field.value,
    extensions: [
      basicSetup,
      javascript(),
      studioAPI(catalog),
      lintGutter(),
      EditorState.phrases.of({
        Diagnostics: t('Diagnostyka'),
        close: t('Zamknij'),
        'No diagnostics': t('Brak uwag'),
      }),
      linter(async view => {
        const {doc} = view.state
        const source = doc.toString()
        if (!source.trim()) {
          lintStatus.textContent = ''
          return []
        }
        try {
          const {issues} = await api('code/lint', 'POST', {source, allowReturn: field.name !== 'code'})
          if (view.state.doc !== doc) return []
          const errors = issues.filter(issue => issue.severity === 'error').length
          lintStatus.textContent = issues.length ?
            `ESLint · ${t('Błędy')}: ${errors} · ${t('Ostrzeżenia')}: ${issues.length - errors}` : t('ESLint · Brak uwag')
          return issues.map(issue => {
            const from = position(doc, issue.line, issue.column)
            const to = issue.endLine == null ? Math.min(doc.length, from + 1) :
              Math.max(from, position(doc, issue.endLine, issue.endColumn))
            const explanation = issue.rule == null && /return.*outside of function/i.test(issue.message) ?
              ' ' + t('Biblioteka jest modułem. Użyj return wewnątrz funkcji.') : ''
            const location = issue.line == null ? '' :
              t('Wiersz') + ' ' + issue.line + ':' + (issue.column ?? 1) + ' · '
            return {from, to, severity: issue.severity, message: location + issue.message + explanation,
              source: issue.rule ?? 'ESLint'}
          })
        } catch {
          if (view.state.doc === doc) lintStatus.textContent = t('ESLint · Sprawdzanie niedostępne')
          return []
        }
      }, {delay: 650}),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({'aria-label': field.getAttribute('aria-label')}),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          field.value = update.state.doc.toString()
          onChange?.(field.value)
        }
      }),
      ...(dark ? [oneDark] : []),
    ],
  })
}
