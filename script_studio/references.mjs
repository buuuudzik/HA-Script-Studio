import {parse} from 'espree'

const equality = new Set(['===', '!==', '==', '!='])

function method(node, namespace, name) {
  const callee = node?.type === 'ChainExpression' ? node.expression.callee : node?.callee
  return callee?.type === 'MemberExpression' && callee.object.name === namespace &&
    (callee.computed ? callee.property.value : callee.property.name) === name
}

function stringValue(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value
  if (node?.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0].value.cooked
}

function walk(node, visit) {
  if (!node?.type) return
  visit(node)
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach(item => walk(item, visit))
    else if (child?.type) walk(child, visit)
  }
}

export function studioReferences(source) {
  let ast
  try {
    ast = parse(source, {ecmaVersion: 'latest', sourceType: 'module', range: true, loc: true})
  } catch {
    return []
  }
  const references = []
  function record(kind, node, value = stringValue(node), replacement) {
    if (value !== undefined) references.push({kind, node, value, replacement})
  }
  function list(kind, node) {
    if (node?.type === 'ArrayExpression') {
      for (const item of node.elements) record(kind, item)
    } else record(kind, node)
  }
  const collections = new Set()
  function isCollection(node) {
    const call = node?.type === 'AwaitExpression' ? node.argument : node
    return collections.has(call?.name) || method(call, 'object', 'getByTags') ||
      (method(call, 'history', 'get') && call.arguments[0]?.type === 'ArrayExpression')
  }

  walk(ast, node => {
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && isCollection(node.init)) {
      collections.add(node.id.name)
    }
    if (node.type === 'CallExpression') {
      if (method(node, 'object', 'get') || method(node, 'object', 'setValue')) record('alias', node.arguments[0])
      if (method(node, 'history', 'get')) list('alias', node.arguments[0])
      if (method(node, 'object', 'getByTags')) list('tag', node.arguments[0])
    }
    if (node.type === 'BinaryExpression' && equality.has(node.operator)) {
      if (method(node.left, 'event', 'getAlias')) record('alias', node.right)
      if (method(node.right, 'event', 'getAlias')) record('alias', node.left)
      if (method(node.left, 'event', 'getTag')) record('tag', node.right)
      if (method(node.right, 'event', 'getTag')) record('tag', node.left)
    }
    if (node.type === 'SwitchStatement') {
      const kind = method(node.discriminant, 'event', 'getAlias') ? 'alias' :
        method(node.discriminant, 'event', 'getTag') ? 'tag' : null
      if (kind) for (const clause of node.cases) record(kind, clause.test)
    }
    if (node.type === 'MemberExpression' && isCollection(node.object)) {
      if (node.computed) record('alias', node.property)
      else if (node.property.type === 'Identifier') {
        const [start, end] = node.property.range
        record('alias', node.property, node.property.name, name => {
          if (/^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u.test(name)) return [start, end, name]
          return [node.optional ? start : node.object.range[1], end, '[' + JSON.stringify(name) + ']']
        })
      }
    }
  })
  return references
}

export function renameAliasInCode(source, from, to) {
  if (typeof source !== 'string' || !source.trim()) return source
  const edits = studioReferences(source).filter(ref => ref.kind === 'alias' && ref.value === from)
    .map(({node, replacement}) => replacement ? replacement(to) : [...node.range,
      source[node.range[0]] === "'" ? "'" + to + "'" : JSON.stringify(to)])
    .sort((left, right) => right[0] - left[0])
  for (const [start, end, text] of edits) source = source.slice(0, start) + text + source.slice(end)
  return source
}
