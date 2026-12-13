/**
 * Admin read of month-to-date LandRecords usage, including point/lrid
 * lookups. Does not call the provider and does not increment the counters.
 *
 * Production requires MIGRATE_ADMIN_UIDS or ADMIN_UIDS (uid or email).
 * Outside production an authenticated caller can read it when no allowlist
 * is set, matching migrate-infra.
 */

import { authenticate } from './_lib/auth.js'
import { readUpstreamUsage } from './_lib/parcelUpstreamBudget.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

function adminAllowlist() {
  return String(process.env.MIGRATE_ADMIN_UIDS || process.env.ADMIN_UIDS || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })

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

    return sendJson(res, 200, await readUpstreamUsage())
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('parcel-budget', err)
    return sendJson(res, 500, { error: 'Could not read parcel usage' })
  }
}
