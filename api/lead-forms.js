import { requireAuth } from './_lib/apiAuth.js'
import { getAllTeams } from './_lib/teams.js'
import { getLeadWithAccess } from './_lib/leadAccess.js'
import { listLeadFormActivityForUser } from './_lib/leadForms.js'
import { denyMemberFeature } from './_lib/memberFeatureGate.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

/**
 * GET ?leadId= — form invites and submissions for a lead.
 */
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })

  const user = await requireAuth(req, res)
  if (!user) return
  if (await denyMemberFeature(user, res, 'forms')) return

  try {
    const leadId = String(req.query?.leadId || '').trim()
    if (!leadId) return sendJson(res, 400, { error: 'leadId is required' })

    const { lead, access } = await getLeadWithAccess(user, leadId)
    if (!lead || !access) return sendJson(res, 404, { error: 'Lead not found' })

    const allTeams = await getAllTeams()
    const items = await listLeadFormActivityForUser(leadId, user, allTeams, { hasLeadAccess: true })
    return sendJson(res, 200, { items })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('lead-forms error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
