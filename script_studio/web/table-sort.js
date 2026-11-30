const collator = new Intl.Collator('pl', {numeric: true, sensitivity: 'base'})

export function nextSort(order, column, additive) {
  const current = order.find(item => item.column === column)
  const direction = current?.direction === 'asc' ? 'desc' : current?.direction === 'desc' ? null : 'asc'
  if (!additive) return direction ? [{column, direction}] : []
  if (!current) return [...order, {column, direction}]
  if (!direction) return order.filter(item => item !== current)
  return order.map(item => item === current ? {column, direction} : item)
}

export function sortedRows(rows, order) {
  if (!order.length) return rows
  return [...rows].sort((left, right) => {
    for (const {column, direction} of order) {
      const a = left.sortValues[column]
      const b = right.sortValues[column]
      if (a == null || b == null) {
        if ((a == null) !== (b == null)) return a == null ? 1 : -1
        continue
      }
      const aText = typeof a === 'string'
      const bText = typeof b === 'string'
      const result = aText && bText ? collator.compare(a, b) :
        aText !== bText ? (aText ? 1 : -1) : Number(a) - Number(b)
      if (result) return direction === 'asc' ? result : -result
    }
    return 0
  })
}

export function timeValue(timestamp) {
  const value = Date.parse(timestamp)
  return Number.isFinite(value) ? value : null
}
