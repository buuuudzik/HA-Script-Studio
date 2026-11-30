const radians = Math.PI / 180
const earthRadiusMeters = 6371008.8

export function coordinates(point) {
  const latitude = point?.latitude ?? point?.lat
  const longitude = point?.longitude ?? point?.lon ?? point?.lng
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw new RangeError('Expected latitude from -90 to 90 and longitude from -180 to 180.')
  }
  return {latitude, longitude}
}

export function distanceMeters(from, to) {
  const a = coordinates(from)
  const b = coordinates(to)
  if (a.latitude === b.latitude && Math.abs(a.latitude) === 90) return 0
  const deltaLat = (b.latitude - a.latitude) * radians
  const deltaLon = ((b.longitude - a.longitude + 540) % 360 - 180) * radians
  const haversine = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(deltaLon / 2) ** 2
  return 2 * earthRadiusMeters * Math.asin(Math.sqrt(Math.min(1, haversine)))
}

export function initialBearing(from, to) {
  const a = coordinates(from)
  const b = coordinates(to)
  if (Math.abs(a.latitude) === 90) return null
  const lat1 = a.latitude * radians
  const lat2 = b.latitude * radians
  const deltaLon = ((b.longitude - a.longitude + 540) % 360 - 180) * radians
  const east = Math.sin(deltaLon) * Math.cos(lat2)
  const north = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon)
  if (Math.hypot(east, north) < 1e-14) return null
  return (Math.atan2(east, north) / radians + 360) % 360
}

export function withinRadius(point, center, radiusMeters) {
  if (!Number.isFinite(radiusMeters) || radiusMeters < 0) throw new RangeError('Expected a non-negative radius in meters.')
  return distanceMeters(point, center) <= radiusMeters
}
