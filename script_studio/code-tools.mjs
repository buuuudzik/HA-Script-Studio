import {Linter} from 'eslint'
import {format} from 'prettier'
import {studioReferences} from './references.mjs'

const linter = new Linter()
const config = {
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    globals: Object.fromEntries(
      ['ctx', 'context', 'storage', 'object', 'history', 'event', 'lifecycle', 'notify', 'error', 'log', 'alert', 'pause']
        .map(name => [name, 'readonly']),
    ),
  },
  linterOptions: {noInlineConfig: true},
  rules: {
    'no-undef': 'error',
    'no-unused-vars': ['warn', {args: 'none', caughtErrors: 'none'}],
    'no-unreachable': 'warn',
    eqeqeq: ['warn', 'always', {null: 'ignore'}],
  },
}

export function lintCode(source, catalog) {
  const issues = linter.verify(source, config).map(
    ({line, column, endLine, endColumn, message, severity, ruleId}) => ({
      line, column, endLine, endColumn, message, severity: severity === 2 ? 'error' : 'warning',
      rule: ruleId,
    }),
  )
  if (catalog && !issues.some(issue => issue.rule == null && issue.severity === 'error')) {
    for (const {kind, node, value} of studioReferences(source)) {
      if ((kind === 'alias' ? catalog.aliases : catalog.tags).has(value)) continue
      issues.push({line: node.loc.start.line, column: node.loc.start.column + 1,
        endLine: node.loc.end.line, endColumn: node.loc.end.column + 1, severity: 'warning',
        rule: 'Script Studio', message: (kind === 'alias' ? 'Niedostępny alias: ' : 'Niedostępny tag: ') + value})
    }
  }
  return issues
}

export function formatCode(source) {
  return format(source, {parser: 'babel', singleQuote: true, semi: true, trailingComma: 'all'})
}
