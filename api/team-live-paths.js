/**
 * Live path presence while team members are actively recording a path.
 * - POST: member upserts own session (TTL refreshed)
 * - GET: team admins list active sessions for their teams
 * - DELETE: member clears own session
 */

import { authenticate } from './_lib/auth.js'
import { getAllTeams } from './_lib/teams.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'
import {
  upsertLivePathSession,
  clearLivePathSession,
  listLivePathSessionsForAdmin,
  isTeamMember,
  LIVE_PATH_TTL_SEC,
} from './_lib/teamLivePaths.js'
import {
  resolveMemberFeatures,
  memberCanUseFeature,
} from './_lib/teamFeatures.js'

function findTeam(allTeams, teamId) {
  return (allTeams || []).find((t) => t && t.id === teamId) || null
}

function memberRecord(team, uid) {
  if (!team || !uid) return null
  return (team.members || []).find((m) => m.uid === uid) || null
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') return res.status(200).end()

  const { user } = await authenticate(req)
  if (!user) {
    return sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
  }

  try {
    if (req.method === 'GET') {
      const allTeams = await getAllTeams()
      const sessions = await listLivePathSessionsForAdmin(allTeams, user.uid)
      return sendJson(res, 200, { sessions, ttlSec: LIVE_PATH_TTL_SEC })
    }

    if (req.method === 'POST') {
      const body = req.body || {}
      const teamId = typeof body.teamId === 'string' ? body.teamId.trim() : ''
      if (!teamId) return sendJson(res, 400, { error: 'teamId is required' })

      const allTeams = await getAllTeams()
      const team = findTeam(allTeams, teamId)
      if (!team || !isTeamMember(team, user.uid)) {
        return sendJson(res, 403, { error: 'Not a member of this team' })
      }

      const member = memberRecord(team, user.uid)
      const features = resolveMemberFeatures(member, team, user.uid)
      if (!memberCanUseFeature(features, 'paths')) {
        return sendJson(res, 403, { error: 'Paths feature is disabled for this member' })
      }

      const session = await upsertLivePathSession(teamId, user.uid, {
        ...body,
        teamId,
        uid: user.uid,
        email: user.email || body.email || '',
        name: body.name || user.name || '',
      })
      if (!session) return sendJson(res, 400, { error: 'Invalid live path payload' })
      return sendJson(res, 200, { session, ttlSec: LIVE_PATH_TTL_SEC })
    }

    if (req.method === 'DELETE') {
      const body = req.body || {}
      const teamId =
        (typeof body.teamId === 'string' && body.teamId.trim()) ||
        (typeof req.query?.teamId === 'string' && req.query.teamId.trim()) ||
        ''
      if (!teamId) return sendJson(res, 400, { error: 'teamId is required' })

      const allTeams = await getAllTeams()
      const team = findTeam(allTeams, teamId)
      if (!team || !isTeamMember(team, user.uid)) {
        return sendJson(res, 403, { error: 'Not a member of this team' })
      }

      await clearLivePathSession(teamId, user.uid)
      return sendJson(res, 200, { ok: true })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('[team-live-paths]', err)
    return sendJson(res, 500, { error: err.message || 'Server error' })
  }
}
