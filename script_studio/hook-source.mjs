import {parse} from 'espree'

export function parseHookSource(source, options = {}) {
  return parse(source, {ecmaVersion: 'latest', sourceType: 'module', range: true, loc: true,
    ...options, ecmaFeatures: {globalReturn: true}})
}

export function hasEarlyReturn(node) {
  if (!node?.type || /Function/.test(node.type)) return false
  if (node.type === 'ReturnStatement') return true
  return Object.values(node).some(child => Array.isArray(child) ? child.some(hasEarlyReturn) : hasEarlyReturn(child))
}

export function prepareHookSource(source) {
  if (!/\breturn\b/.test(source)) return source
  const ast = parseHookSource(source)
  if (!hasEarlyReturn(ast)) return source
  if (ast.body.some(node => node.type.startsWith('Export'))) {
    throw new SyntaxError('Top-level return and export cannot be combined in a hook.')
  }
  const imports = []
  let body = source
  for (const node of ast.body.filter(node => node.type === 'ImportDeclaration').reverse()) {
    const [start, end] = node.range
    const declaration = source.slice(start, end)
    imports.unshift(declaration)
    body = body.slice(0, start) + declaration.replace(/[^\r\n\u2028\u2029]/g, ' ') + body.slice(end)
  }
  const shebang = body.startsWith('#!') ? body.match(/^[^\r\n\u2028\u2029]*/)[0] : ''
  return (shebang ? shebang + '\n' : '') + 'await (async () => {' + body.slice(shebang.length) + '\n})();\n' + imports.join('\n')
}
