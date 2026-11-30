function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function step({setpoint, measurement, kp, ki = 0, kd = 0, dt, state = null,
  min = -Infinity, max = Infinity, bias = 0}) {
  if (![setpoint, measurement, kp, ki, kd, bias].every(Number.isFinite) ||
      ![min, max].every(value => typeof value === 'number' && !Number.isNaN(value)) ||
      min > max || min === Infinity || max === -Infinity) {
    throw new RangeError('Expected finite inputs and ordered output limits.')
  }
  if ((ki !== 0 || kd !== 0) && (!Number.isFinite(dt) || dt <= 0)) {
    throw new RangeError('dt must be a positive number of seconds.')
  }
  const integral = ki === 0 ? 0 : (state?.integral ?? 0)
  const previous = state?.measurement ?? measurement
  if (![integral, previous].every(Number.isFinite)) throw new RangeError('Invalid controller state.')
  const error = setpoint - measurement
  const derivative = kd === 0 ? 0 : -kd * (measurement - previous) / dt
  const base = bias + kp * error + derivative
  const delta = ki === 0 ? 0 : ki * error * dt
  const candidate = base + integral + delta
  if (![base, delta, candidate].every(Number.isFinite)) throw new RangeError('Controller output is outside the numeric range.')
  // Integrate freely inside the limits, or only as far as a limit in the direction of integration.
  const accepted = delta > 0 ? clamp(max - (base + integral), 0, delta) :
    delta < 0 ? clamp(min - (base + integral), delta, 0) : 0
  const nextIntegral = integral + accepted
  return {output: clamp(base + nextIntegral, min, max), state: {integral: nextIntegral, measurement}}
}

export function p(options) {
  return step({...options, ki: 0, kd: 0})
}

export function pi(options) {
  return step({...options, kd: 0})
}

export function pid(options) {
  return step(options)
}
