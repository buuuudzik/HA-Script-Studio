import {coordinates} from 'studio:geo'

const rad = Math.PI / 180
const day = 86_400_000
const minute = 60_000

function timestamp(value) {
  const result = typeof value === 'number' ? value :
    typeof value?.getTime === 'function' ? value.getTime() :
      typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? Date.parse(value) : NaN
  if (!Number.isFinite(result) || !Number.isFinite(new Date(result).getTime())) {
    throw new RangeError('Expected a Date, epoch milliseconds, or an ISO timestamp with a timezone.')
  }
  return result
}

function midnight(year, month, date) {
  const value = new Date(0)
  value.setUTCFullYear(year, month, date)
  return value.getTime()
}

// NOAA General Solar Position Calculations, fractional-year approximation.
function solarTerms(at) {
  const year = new Date(at).getUTCFullYear()
  const first = midnight(year, 0, 1)
  const next = midnight(year + 1, 0, 1)
  const angle = 2 * Math.PI * (at - first - day / 2) / (next - first)
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)
  const sin2 = Math.sin(2 * angle)
  const cos2 = Math.cos(2 * angle)
  return {
    equation: 229.18 * (0.000075 + 0.001868 * cos - 0.032077 * sin - 0.014615 * cos2 - 0.040849 * sin2),
    declination: 0.006918 - 0.399912 * cos + 0.070257 * sin - 0.006758 * cos2 +
      0.000907 * sin2 - 0.002697 * Math.cos(3 * angle) + 0.00148 * Math.sin(3 * angle),
  }
}

function components(latitude, longitude, at) {
  const {equation, declination} = solarTerms(at)
  const utcMinutes = ((at % day + day) % day) / minute
  const hourAngle = (utcMinutes / 4 + equation / 4 + longitude - 180) * rad
  const lat = latitude * rad
  const sinLat = Math.sin(lat)
  const cosLat = Math.cos(lat)
  const sinDec = Math.sin(declination)
  const cosDec = Math.cos(declination)
  const meridian = cosDec * Math.cos(hourAngle)
  return {
    up: sinLat * sinDec + cosLat * meridian,
    east: -cosDec * Math.sin(hourAngle),
    north: cosLat * sinDec - sinLat * meridian,
  }
}

export function solarPosition(point, at = Date.now()) {
  const {latitude, longitude} = coordinates(point)
  const {up, east, north} = components(latitude, longitude, timestamp(at))
  return {
    elevation: Math.asin(Math.max(-1, Math.min(1, up))) / rad,
    azimuth: Math.hypot(east, north) < 1e-12 ? null : (Math.atan2(east, north) / rad + 360) % 360,
  }
}

export function solarEvents(point, date) {
  const {latitude, longitude} = coordinates(point)
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RangeError('Expected a YYYY-MM-DD date.')
  const start = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== date) throw new RangeError('Invalid calendar date.')
  const meanNoon = start + day / 2 - longitude * 4 * minute
  function transit(mean) {
    let at = mean
    for (let i = 0; i < 3; i++) at = mean - solarTerms(at).equation * minute
    return at
  }
  const noon = transit(meanNoon)
  const midnightBefore = transit(meanNoon - day / 2)
  const midnightAfter = transit(meanNoon + day / 2)
  const altitude = at => components(latitude, longitude, at).up
  const iso = at => at === null ? null : new Date(Math.round(at / 1000) * 1000).toISOString()
  function events(elevation) {
    const horizon = Math.sin(elevation * rad)
    const above = at => altitude(at) >= horizon
    function cross(low, high) {
      const first = above(low)
      if (first === above(high)) return null
      while (high - low > 1000) {
        const mid = (low + high) / 2
        if (above(mid) === first) low = mid
        else high = mid
      }
      return {at: (low + high) / 2, rising: !first}
    }
    const crossings = [cross(midnightBefore, noon), cross(noon, midnightAfter)]
    return {rise: crossings.find(item => item?.rising)?.at ?? null,
      set: crossings.find(item => item?.rising === false)?.at ?? null, aboveAtNoon: above(noon)}
  }
  function twilight(elevation) {
    const {rise, set} = events(elevation)
    return {dawn: iso(rise), dusk: iso(set)}
  }
  const {rise, set, aboveAtNoon} = events(-0.833)
  return {
    sunrise: iso(rise), solarNoon: iso(noon), sunset: iso(set),
    daylight: rise !== null || set !== null ? 'crosses_horizon' : aboveAtNoon ? 'polar_day' : 'polar_night',
    civil: twilight(-6), nautical: twilight(-12), astronomical: twilight(-18),
  }
}

export function sunIncidence(position, {azimuth = 180, tilt = 90} = {}) {
  const {elevation, azimuth: sunAzimuth} = position
  if (!Number.isFinite(elevation) || Math.abs(elevation) > 90 ||
      (sunAzimuth !== null && !Number.isFinite(sunAzimuth)) ||
      !Number.isFinite(azimuth) || !Number.isFinite(tilt) || tilt < 0 || tilt > 180 ||
      (sunAzimuth === null && Math.abs(elevation) !== 90)) {
    throw new RangeError('Invalid solar position or surface orientation.')
  }
  if (elevation <= 0) return 0
  const projection = Math.sin(elevation * rad) * Math.cos(tilt * rad) +
    (sunAzimuth === null ? 0 : Math.cos(elevation * rad) * Math.sin(tilt * rad) * Math.cos((sunAzimuth - azimuth) * rad))
  return Math.max(0, Math.min(1, projection))
}
