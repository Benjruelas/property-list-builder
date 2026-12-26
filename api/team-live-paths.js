/**
 * Live path presence while team members are actively recording a path.
 * - POST: member upserts own session (TTL refreshed)
 * - GET: team admins list active sessions for their teams
 * - DELETE: member clears own session
 */

import { authenticate } from './_lib/auth.js'
import { getAllTeams } from './_lib/teams.js'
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
    return res.status(401).json({ error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
  }

  try {
    if (req.method === 'GET') {
      const allTeams = await getAllTeams()
      const sessions = await listLivePathSessionsForAdmin(allTeams, user.uid)
      return res.status(200).json({ sessions, ttlSec: LIVE_PATH_TTL_SEC })
    }

    if (req.method === 'POST') {
      const body = req.body || {}
      const teamId = typeof body.teamId === 'string' ? body.teamId.trim() : ''
      if (!teamId) return res.status(400).json({ error: 'teamId is required' })

      const allTeams = await getAllTeams()
      const team = findTeam(allTeams, teamId)
      if (!team || !isTeamMember(team, user.uid)) {
        return res.status(403).json({ error: 'Not a member of this team' })
      }

      const member = memberRecord(team, user.uid)
      const features = resolveMemberFeatures(member, team, user.uid)
      if (!memberCanUseFeature(features, 'paths')) {
        return res.status(403).json({ error: 'Paths feature is disabled for this member' })
      }

      const session = await upsertLivePathSession(teamId, user.uid, {
        ...body,
        teamId,
        uid: user.uid,
        email: user.email || body.email || '',
        name: body.name || user.name || '',
      })
      if (!session) return res.status(400).json({ error: 'Invalid live path payload' })
      return res.status(200).json({ session, ttlSec: LIVE_PATH_TTL_SEC })
    }

    if (req.method === 'DELETE') {
      const body = req.body || {}
      const teamId =
        (typeof body.teamId === 'string' && body.teamId.trim()) ||
        (typeof req.query?.teamId === 'string' && req.query.teamId.trim()) ||
        ''
      if (!teamId) return res.status(400).json({ error: 'teamId is required' })

      const allTeams = await getAllTeams()
      const team = findTeam(allTeams, teamId)
      if (!team || !isTeamMember(team, user.uid)) {
        return res.status(403).json({ error: 'Not a member of this team' })
      }

      await clearLivePathSession(teamId, user.uid)
      return res.status(200).json({ ok: true })
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    console.error('[team-live-paths]', err)
    return res.status(500).json({ error: err.message || 'Server error' })
  }
}
