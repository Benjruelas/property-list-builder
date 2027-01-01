import { getAllTeams } from './teams.js'
import { userHasTeamMembership } from './access.js'
import { memberFeatureDeniedMessage } from './teamFeatures.js'

/** Respond 403 and return true when this member's team feature is off. */
export async function denyMemberFeature(user, res, featureId) {
  const teams = await getAllTeams()
  const team = userHasTeamMembership(teams, user?.uid)
  const message = memberFeatureDeniedMessage(team, user?.uid, featureId)
  if (!message) return false
  res.status(403).json({ error: message })
  return true
}
