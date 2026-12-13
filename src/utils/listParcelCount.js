/**
 * Parcel membership already stored on a list document.
 * No extra list, parcel, or provider request.
 */

function finiteCount(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.round(value)
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    if (Number.isFinite(n) && n >= 0) return Math.round(n)
  }
  return null
}

function countMembership(value) {
  if (Array.isArray(value)) return value.length
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return 0
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) return parsed.length
      } catch {
        /* not a JSON array */
      }
    }
    if (trimmed.includes(',')) {
      return trimmed.split(',').map((part) => part.trim()).filter(Boolean).length
    }
    return 0
  }
  if (value && typeof value === 'object') return Object.keys(value).length
  return null
}

/** Prefer a real membership list, then an explicit count, then parcel ids. */
export function listParcelCount(list) {
  if (!list || typeof list !== 'object') return 0
  const counts = [
    countMembership(list.parcels),
    finiteCount(list.parcelCount),
    countMembership(list.parcelIds),
  ].filter((n) => n != null)
  return counts.length ? Math.max(...counts) : 0
}

export function parcelCountLabel(count) {
  const n = listParcelCount({ parcelCount: count })
  return `${n} ${n === 1 ? 'parcel' : 'parcels'}`
}
