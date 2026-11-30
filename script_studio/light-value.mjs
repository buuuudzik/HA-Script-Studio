export const colorFields = {
  rgb_color: [255, 255, 255], rgbw_color: [255, 255, 255, 255],
  rgbww_color: [255, 255, 255, 255, 255], hs_color: [360, 100], xy_color: [1, 1],
}
const numericFields = {
  brightness: [0, 255], brightness_pct: [0, 100], brightness_step: [-255, 255],
  brightness_step_pct: [-100, 100], color_temp_kelvin: [1, Infinity], white: [0, 255],
  transition: [0, 6553],
}
const stateFields = ['brightness', 'color_mode', 'color_temp_kelvin', 'effect', ...Object.keys(colorFields)]

export function lightAttributes(attributes = {}) {
  return Object.fromEntries([...stateFields, 'supported_color_modes', 'supported_features',
    'effect_list', 'min_color_temp_kelvin', 'max_color_temp_kelvin']
    .filter(key => attributes[key] != null).map(key => [key, attributes[key]]))
}

export function lightValue(state, attributes = {}) {
  if (state !== 'on' && state !== 'off') return null
  return {on: state === 'on', ...Object.fromEntries(stateFields.filter(key => attributes[key] != null)
    .map(key => [key, Array.isArray(attributes[key]) ? [...attributes[key]] : attributes[key]]))}
}

export function lightCapabilities(attributes = {}) {
  const modes = attributes.supported_color_modes ?? []
  const flags = attributes.supported_features ?? 0
  return {modes: [...modes], brightness: modes.some(mode => !['onoff', 'unknown'].includes(mode)),
    effects: [...(attributes.effect_list ?? [])], flash: Boolean(flags & 8), transition: Boolean(flags & 32),
    minKelvin: attributes.min_color_temp_kelvin ?? null, maxKelvin: attributes.max_color_temp_kelvin ?? null}
}

export function lightAction(entity, value) {
  if (typeof value === 'boolean') value = {on: value}
  if (Array.isArray(value)) value = {rgb_color: value}
  if (typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)) {
    value = {rgb_color: [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16))}
  }
  const invalid = () => { throw new Error('Nieprawidłowa komenda RGB.') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  const {on, toggle, ...options} = value
  if ((on !== undefined && typeof on !== 'boolean') ||
      (toggle !== undefined && (toggle !== true || on !== undefined))) invalid()
  const colorKeys = [...Object.keys(colorFields), 'color_name', 'color_temp_kelvin', 'white']
  if (colorKeys.filter(key => Object.hasOwn(options, key)).length > 1 ||
      ['brightness', 'brightness_pct', 'brightness_step', 'brightness_step_pct']
        .filter(key => Object.hasOwn(options, key)).length > 1) invalid()
  for (const [key, setting] of Object.entries(options)) {
    if (on === false && key !== 'transition' && key !== 'flash') invalid()
    if (Object.hasOwn(colorFields, key)) {
      const ranges = colorFields[key]
      if (!Array.isArray(setting) || setting.length !== ranges.length ||
          !ranges.every((max, index) => Number.isFinite(setting[index]) && setting[index] >= 0 &&
            setting[index] <= max && (!key.startsWith('rgb') || Number.isInteger(setting[index])))) invalid()
    } else if (Object.hasOwn(numericFields, key)) {
      const [min, max] = numericFields[key]
      if (!Number.isFinite(setting) || setting < min || setting > max ||
          (key !== 'transition' && !Number.isInteger(setting))) invalid()
    } else if (['effect', 'profile', 'color_name'].includes(key)) {
      if (typeof setting !== 'string' || !setting.trim() || setting.length > 255) invalid()
    } else if (key !== 'flash' || !['short', 'long'].includes(setting)) invalid()
  }
  return ['light/' + (toggle ? 'toggle' : on === false ? 'turn_off' : 'turn_on'), {entity_id: entity, ...options}]
}
