/**
 * Client API for ephemeral live path sessions (team admins see active pathers).
 */

import { getApiBase } from './apiBase'
import { colorAtIndex } from './pathColors'

export async function upsertLivePath(getToken, { teamId, lat, lng, accuracy, points, name }) {
  const token = await getToken?.()
  if (!token || !teamId) return null
  try {
    const res = await fetch(`${getApiBase()}/team-live-paths`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ teamId, lat, lng, accuracy, points, name }),
    })
    if (!res.ok) return null
    const data = await res.json()
    return data.session || null
  } catch {
    return null
  }
}

export async function clearLivePath(getToken, teamId) {
  const token = await getToken?.()
  if (!token || !teamId) return false
  try {
    const res = await fetch(`${getApiBase()}/team-live-paths`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ teamId }),
    })
    return res.ok
  } catch {
    return false
  }
}

export async function fetchTeamLivePaths(getToken) {
  const token = await getToken?.()
  if (!token) return []
  try {
    const res = await fetch(`${getApiBase()}/team-live-paths`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return []
    const data = await res.json()
    return Array.isArray(data.sessions) ? data.sessions : []
  } catch {
    return []
  }
}

/** Stable color for a teammate uid (distinct from saved-path palette slot 0). */
export function colorForLiveUid(uid) {
  const s = String(uid || '')
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return colorAtIndex((h % 40) + 5)
}

export function liveSessionLabel(session) {
  const name = String(session?.name || '').trim()
  if (name) return name.split(/\s+/)[0]
  const email = String(session?.email || '').trim()
  if (email.includes('@')) return email.split('@')[0]
  return 'Teammate'
}

/** Haversine distance in meters. */
export function metersBetween(a, b) {
  if (!a || !b) return Infinity
  const toRad = (d) => (d * Math.PI) / 180
  const R = 6371000
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)))
}
