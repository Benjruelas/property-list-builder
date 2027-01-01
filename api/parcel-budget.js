/**
 * Admin read and seed of Landstats meter usage. Does not call the provider.
 *
 * GET returns tile, details, and query counters for the provider window
 * (resets at 00:05 UTC on the 1st).
 * POST { meter: 'tile'|'details'|'query', count } sets that meter's stored
 * month counter so it can be seeded from the Landstats dashboard. The env
 * PARCEL_*_MONTH_OFFSET is added on top of the stored count only while the
 * provider month equals PARCEL_OFFSET_MONTH. Set one or the other for the
 * same usage, not both.
 *
 * Production requires MIGRATE_ADMIN_UIDS or ADMIN_UIDS (uid or email).
 * Outside production an authenticated caller can use it when no allowlist
 * is set, matching migrate-infra.
 */

import { authenticate } from './_lib/auth.js'
import { readUpstreamUsage, seedMeterCount } from './_lib/parcelUpstreamBudget.js'

function sendJson(res, status, body) {
  return res.status(status).json(body)
}

function replyIfInvalidJsonBody(res, err) {
  if (!err || typeof err !== 'object') return false
  const status = Number(err.statusCode ?? err.status)
  const message = String(err.message || '')
  const invalid = (status === 400 && /json/i.test(message))
    || (err.name === 'SyntaxError' && /json/i.test(message))
  if (!invalid) return false
  sendJson(res, 400, { error: 'Invalid JSON body' })
  return true
}

function adminAllowlist() {
  return String(process.env.MIGRATE_ADMIN_UIDS || process.env.ADMIN_UIDS || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'GET' && req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' })
  }

  try {
    const { user } = await authenticate(req)
    if (!user) return sendJson(res, 401, { error: 'Unauthorized' })

    const allow = adminAllowlist()
    const uid = String(user.uid || '').toLowerCase()
    const email = String(user.email || '').toLowerCase()
    const production = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production'
    if (allow.length === 0) {
      if (production) return sendJson(res, 403, { error: 'Admin allowlist not configured' })
    } else if (!allow.includes(uid) && !allow.includes(email)) {
      return sendJson(res, 403, { error: 'Forbidden' })
    }

    if (req.method === 'POST') {
      const body = req.body || {}
      return sendJson(res, 200, await seedMeterCount(body.meter, body.count))
    }
    return sendJson(res, 200, await readUpstreamUsage())
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    if (err?.statusCode === 400) return sendJson(res, 400, { error: err.message })
    console.error('parcel-budget', err)
    return sendJson(res, 500, { error: 'Could not read parcel usage' })
  }
}
