export const hooks = ['onInit', 'onEvent', 'onCommand', 'onSchedule', 'onCyclical', 'onExit', 'onError']
export const COMMAND_EVENT = 'script_studio_command'

// undefined means no match; null means a direct alias match without a matching tag.
export function eventTriggerTag(script, object) {
  const tag = object.tags.find(tag => script.tags.includes(tag))
  return tag ?? (script.aliases.includes(object.alias) ? null : undefined)
}

export function eventTriggerAliases(script, objects) {
  return objects.filter(object => eventTriggerTag(script, object) !== undefined)
    .map(object => object.alias)
}
