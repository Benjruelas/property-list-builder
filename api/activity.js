import { authenticate } from './_lib/auth.js'
import {
  getAllTeams,
  loadTeamsForUser,
} from './_lib/teams.js'
import {
  getTeamActivity,
  isActivityStoreAvailable,
  ensureActivityStoreReady,
} from './_lib/activityStore.js'
import { mergeActivityFeeds } from './_lib/activityLog.js'
import { filterActivitiesForUser } from './_lib/activityAccess.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

/**
 * Team activity feed API.
 * GET ?teamId=&limit=&before= — list activity for user's teams
 */

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()

  const { user } = await authenticate(req)
  if (!user) return sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })

  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' })
  }

  if (!isActivityStoreAvailable()) {
    return sendJson(res, 200, { activities: [], teams: [] })
  }

  const storeReady = await ensureActivityStoreReady()
  if (!storeReady) {
    return sendJson(res, 200, { activities: [], teams: [] })
  }

  try {
    const host = req.headers.host || req.headers['x-forwarded-host'] || 'localhost'
    const url = new URL(req.url, `http://${host}`)
    const teamIdFilter = url.searchParams.get('teamId') || null
    const limit = parseInt(url.searchParams.get('limit') || '50', 10)
    const before = url.searchParams.get('before') || null

    const allTeams = await getAllTeams()
    const userTeams = loadTeamsForUser(allTeams, user.uid)
    const userTeamIds = new Set(userTeams.map((t) => t.id))

    if (teamIdFilter && !userTeamIds.has(teamIdFilter)) {
      return sendJson(res, 403, { error: 'Not a member of this team' })
    }

    const targetTeamIds = teamIdFilter
      ? [teamIdFilter]
      : userTeams.map((t) => t.id)

    const feeds = await Promise.all(targetTeamIds.map((tid) => getTeamActivity(tid)))
    // Over-fetch before access filtering so members-only pipes don't starve the page.
    let activities = mergeActivityFeeds(feeds, {
      limit: Math.min(Math.max(limit * 4, limit), 200),
      before,
    })
    activities = await filterActivitiesForUser(activities, user, userTeams, allTeams)
    activities = activities.slice(0, Math.min(Math.max(limit, 1), 100))

    const teams = userTeams.map((t) => ({ id: t.id, name: t.name || 'Team' }))

    return sendJson(res, 200, { activities, teams })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('activity API error', err)
    return sendJson(res, 500, { error: 'Internal server error' })
  }
}
