function asPoint(point) {
  if (Array.isArray(point) && point.length >= 2) {
    return { lat: Number(point[0]), lng: Number(point[1]) }
  }
  if (point && typeof point === 'object') {
    return { lat: Number(point.lat), lng: Number(point.lng) }
  }
  return null
}

/** Haversine miles, rounded to 2 decimals so a short walk is not stored as 0. */
export function distanceMiles(points) {
  if (!Array.isArray(points) || points.length < 2) return 0
  const radius = 3958.7613
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const start = asPoint(points[i - 1])
    const end = asPoint(points[i])
    if (!start || !end) continue
    if (![start.lat, start.lng, end.lat, end.lng].every(Number.isFinite)) continue
    const dLat = (end.lat - start.lat) * Math.PI / 180
    const dLng = (end.lng - start.lng) * Math.PI / 180
    const a = Math.sin(dLat / 2) ** 2
      + Math.cos(start.lat * Math.PI / 180) * Math.cos(end.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
    total += radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  }
  return Math.round(total * 100) / 100
}
