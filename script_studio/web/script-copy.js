export function duplicateScript(source, scripts, id, {fallbackName = 'Skrypt', copyLabel = 'kopia'} = {}) {
  const original = source.name || fallbackName
  const names = new Set(scripts.map(script => script.name))
  let index = 1
  let name
  do {
    const suffix = ' – ' + copyLabel + (index === 1 ? '' : ' ' + index)
    name = original.slice(0, 100 - suffix.length).trimEnd() + suffix
    index++
  } while (names.has(name))
  return {...structuredClone(source), id, name, enabled: false}
}
