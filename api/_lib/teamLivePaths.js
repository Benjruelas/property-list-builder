/**
 * Ephemeral live path sessions while team members are actively recording.
 * KV keys expire via TTL — no cron cleanup required.
 */

import { kv, kvAvailable } from './kvBootstrap.js'
import { isTeamAdmin, getTeamMemberRole } from './access.js'

export const LIVE_PATH_TTL_SEC = 45
export const LIVE_PATH_MAX_POINTS = 800

export function livePathSessionKey(teamId, uid) {
  return `live_path:${String(teamId || '')}:${String(uid || '')}`
}

export function livePathKeyPrefix(teamId) {
  return `live_path:${String(teamId || '')}:`
}

function isNativeRedis(client) {
  return client && typeof client.connect === 'function' && typeof client.hIncrBy === 'function'
}

export async function kvSetJsonEx(key, value, exSec) {
  if (!kvAvailable || !kv) return false
  const payload = typeof value === 'string' ? value : JSON.stringify(value)
  try {
    if (isNativeRedis(kv)) {
      await kv.set(key, payload, { EX: exSec })
    } else {
      await kv.set(key, payload, { ex: exSec })
    }
    return true
  } catch (err) {
    console.error('[teamLivePaths] kv set failed', err?.message || err)
    return false
  }
}

export async function kvGetJson(key) {
  if (!kvAvailable || !kv) return null
  try {
    const raw = await kv.get(key)
    if (raw == null) return null
    if (typeof raw === 'object') return raw
    return JSON.parse(String(raw))
  } catch {
    return null
  }
}

export async function kvDelKey(key) {
  if (!kvAvailable || !kv) return
  try {
    await kv.del(key)
  } catch {
    /* ignore */
  }
}

export async function kvKeys(pattern) {
  if (!kvAvailable || !kv) return []
  try {
    const keys = await kv.keys(pattern)
    return Array.isArray(keys) ? keys : []
  } catch (err) {
    console.error('[teamLivePaths] kv keys failed', err?.message || err)
    return []
  }
}

/** Normalize GPS points; drop invalid; cap length by decimating older half. */
export function normalizeLivePoints(input, maxPoints = LIVE_PATH_MAX_POINTS) {
  if (!Array.isArray(input)) return []
  const out = []
  for (const p of input) {
    const lat = Number(p?.lat ?? p?.[0])
    const lng = Number(p?.lng ?? p?.[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue
    const point = { lat, lng }
    const t = p?.timestamp ?? p?.t
    if (t != null && Number.isFinite(Number(t))) point.timestamp = Number(t)
    out.push(point)
  }
  if (out.length <= maxPoints) return out
  const keepTail = Math.floor(maxPoints / 2)
  const older = out.slice(0, out.length - keepTail)
  const tail = out.slice(out.length - keepTail)
  const step = Math.ceil(older.length / (maxPoints - keepTail))
  const kept = []
  for (let i = 0; i < older.length; i += step) kept.push(older[i])
  return [...kept.slice(0, maxPoints - keepTail), ...tail]
}

export function normalizeLiveSession(raw, { teamId, uid, email } = {}) {
  if (!raw || typeof raw !== 'object') return null
  const lat = Number(raw.lat)
  const lng = Number(raw.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const sessionUid = String(raw.uid || uid || '')
  const sessionTeamId = String(raw.teamId || teamId || '')
  if (!sessionUid || !sessionTeamId) return null
  const now = new Date().toISOString()
  return {
    uid: sessionUid,
    teamId: sessionTeamId,
    email: String(raw.email || email || '').slice(0, 320),
    name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '',
    lat,
    lng,
    accuracy: Number.isFinite(Number(raw.accuracy)) ? Number(raw.accuracy) : null,
    points: normalizeLivePoints(raw.points),
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : now,
    updatedAt: now,
  }
}

export function isTeamMember(team, uid) {
  return getTeamMemberRole(team, uid) != null
}

export function adminTeamsForUser(allTeams, uid) {
  if (!uid || !Array.isArray(allTeams)) return []
  return allTeams.filter((t) => isTeamAdmin(t, uid))
}

export async function upsertLivePathSession(teamId, uid, payload) {
  const session = normalizeLiveSession(payload, { teamId, uid, email: payload?.email })
  if (!session) return null
  const key = livePathSessionKey(session.teamId, session.uid)
  const ok = await kvSetJsonEx(key, session, LIVE_PATH_TTL_SEC)
  return ok ? session : null
}

export async function clearLivePathSession(teamId, uid) {
  await kvDelKey(livePathSessionKey(teamId, uid))
}

export async function listLivePathSessionsForTeam(teamId) {
  const prefix = livePathKeyPrefix(teamId)
  const keys = await kvKeys(`${prefix}*`)
  if (!keys.length) return []
  const sessions = []
  for (const key of keys) {
    const session = await kvGetJson(key)
    const normalized = normalizeLiveSession(session)
    if (normalized) sessions.push(normalized)
  }
  return sessions
}

export async function listLivePathSessionsForAdmin(allTeams, uid) {
  const teams = adminTeamsForUser(allTeams, uid)
  const out = []
  for (const team of teams) {
    const sessions = await listLivePathSessionsForTeam(team.id)
    out.push(...sessions)
  }
  return out
}
