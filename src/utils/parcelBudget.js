/** Shown once while parcel tiles or occupancy are capped. The basemap stays up. */
export const PARCEL_UNAVAILABLE_MESSAGE = 'Parcel outlines are temporarily unavailable. The map still works.'

const MAX_PAUSE_SEC = 40 * 86400
let blockedUntil = 0
let notified = false

export function parcelBudgetActive(now = Date.now()) {
  if (now >= blockedUntil) {
    notified = false
    return false
  }
  return true
}

/** Remember a provider-cap response so occupancy does not refetch in a loop. */
export function noteParcelBudget({ retryAfter } = {}, now = Date.now()) {
  const seconds = Math.min(MAX_PAUSE_SEC, Math.max(30, Number(retryAfter) || 3600))
  const until = now + seconds * 1000
  if (until > blockedUntil) blockedUntil = until
}

/** First call during a pause returns the quiet message. Later calls stay quiet. */
export function takeParcelBudgetNotice(now = Date.now()) {
  if (!parcelBudgetActive(now)) return null
  if (notified) return null
  notified = true
  return PARCEL_UNAVAILABLE_MESSAGE
}

/**
 * MapLibre reports a failed parcel tile as an error event and does not retry
 * an errored tile on its own. Recognize our cap responses so the UI can say
 * so once instead of treating each tile as a crash.
 */
export function handleParcelTileBudgetError(error, now = Date.now()) {
  const status = Number(error?.status)
  if (status !== 429 && status !== 503) return null
  const url = String(error?.url || error?.message || '')
  if (!url.includes('/api/tiles') && !url.includes('/api/parcel-bbox')) return null
  noteParcelBudget({ retryAfter: 3600 }, now)
  return takeParcelBudgetNotice(now)
}

export function resetParcelBudgetClient() {
  blockedUntil = 0
  notified = false
}
