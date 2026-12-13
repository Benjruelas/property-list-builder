/**
 * Permanently delete the authenticated user's account and primary personal data.
 * Required for App Store Guideline 5.1.1(v).
 *
 * DELETE Authorization: Bearer <Firebase id token>
 * Body (optional): { confirm: "DELETE" }
 */

import { authenticate } from './_lib/auth.js'
import { kv, kvAvailable } from './_lib/kvBootstrap.js'
import { getAllTeams, saveAllTeams } from './_lib/teams.js'
import { getFirebaseAdminAuth } from './_lib/firebaseAdmin.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

async function clearPushForUser(uid, email) {
  if (!kvAvailable || !kv) return
  try {
    const normalized = email ? String(email).toLowerCase() : ''
    await kv.del(`push_subs:${uid}`)
    await kv.del(`push_sub:${uid}`)
    await kv.del(`push_uid:${uid}`)
    if (normalized) await kv.del(`push_by_email:${normalized}`)
    try {
      if (typeof kv.sRem === 'function') await kv.sRem('push_subscribers', uid)
      else if (typeof kv.srem === 'function') await kv.srem('push_subscribers', uid)
    } catch { /* ignore */ }
  } catch (e) {
    console.warn('[account-delete] push cleanup failed', e?.message || e)
  }
}

async function removeUserFromTeams(uid) {
  const all = await getAllTeams()
  if (!Array.isArray(all) || all.length === 0) return { removedFrom: 0, teamsDeleted: 0 }

  let removedFrom = 0
  let teamsDeleted = 0
  const next = []

  for (const team of all) {
    if (!team || typeof team !== 'object') continue
    const members = Array.isArray(team.members) ? team.members : []
    const isMember = members.some((m) => m?.uid === uid) || team.ownerId === uid
    if (!isMember) {
      next.push(team)
      continue
    }

    removedFrom += 1
    const remaining = members.filter((m) => m?.uid !== uid)

    // Solo / owner-only team: drop the team record.
    if (team.ownerId === uid && remaining.length === 0) {
      teamsDeleted += 1
      continue
    }

    // Owner leaving with other members: transfer to first remaining admin/member.
    let ownerId = team.ownerId
    let nextMembers = remaining
    if (team.ownerId === uid) {
      const transfer =
        remaining.find((m) => m.role === 'admin' || m.role === 'owner')
        || remaining[0]
      if (!transfer) {
        teamsDeleted += 1
        continue
      }
      ownerId = transfer.uid
      nextMembers = remaining.map((m) => (
        m.uid === transfer.uid
          ? { ...m, role: m.role === 'member' ? 'admin' : m.role }
          : m
      ))
    }

    next.push({ ...team, ownerId, members: nextMembers })
  }

  if (removedFrom > 0) await saveAllTeams(next)
  return { removedFrom, teamsDeleted }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'DELETE') return sendJson(res, 405, { error: 'Method not allowed' })

  const { user } = await authenticate(req)
  if (!user?.uid) {
    return sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
  if (String(body.confirm || '').trim().toUpperCase() !== 'DELETE') {
    return sendJson(res, 400, { error: 'Send { "confirm": "DELETE" } to permanently delete this account.' })
  }

  const uid = user.uid
  const email = user.email || ''

  try {
    if (kvAvailable && kv) {
      try {
        await kv.del(`user_data_${uid}`)
      } catch (e) {
        console.warn('[account-delete] user_data wipe failed', e?.message || e)
      }
    }

    await clearPushForUser(uid, email)
    const teamResult = await removeUserFromTeams(uid)

    // Delete Firebase Auth user last so a failed data wipe can be retried while still signed in.
    try {
      const adminAuth = await getFirebaseAdminAuth()
      await adminAuth.deleteUser(uid)
    } catch (e) {
      // Dev bypass / missing admin: still report data wipe; client may call Firebase deleteUser.
      if (uid === 'dev-local' || String(e?.message || '').includes('Firebase Admin not configured')) {
        return sendJson(res, 200, {
          ok: true,
          authDeleted: false,
          warning: 'Server data cleared; sign out to finish (Auth admin unavailable).',
          ...teamResult,
        })
      }
      throw e
    }

    return sendJson(res, 200, { ok: true, authDeleted: true, ...teamResult })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('[account-delete]', err)
    return sendJson(res, 500, { error: err.message || 'Failed to delete account' })
  }
}
