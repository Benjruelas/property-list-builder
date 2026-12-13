/**
 * MapLibre's getLayer reads `this.style`. After a page switch the map can
 * still be referenced while style is already gone, which throws
 * "Cannot read properties of undefined (reading 'getLayer')".
 */
export function safeGetLayer(map, id) {
  if (!map || map.style == null || typeof map.getLayer !== 'function') return undefined
  try {
    return map.getLayer(id)
  } catch {
    return undefined
  }
}
