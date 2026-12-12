/**
 * Per-member feature access for team members (admins always have full access).
 */

export const TEAM_FEATURE_IDS = [
  'tasks',
  'schedule',
  'activity',
  'lists',
  'paths',
  'outreach',
  'leads',
  'deals',
  'forms',
  'quotes',
  'photos',
  'reports',
]

export const TEAM_FEATURE_LABELS = {
  tasks: 'Tasks',
  schedule: 'Schedule',
  activity: 'Activity',
  lists: 'Lists',
  paths: 'Paths',
  outreach: 'Outreach',
  leads: 'Leads',
  deals: 'Deals',
  forms: 'Forms',
  quotes: 'Quotes',
  photos: 'Photos',
  reports: 'Reports',
}

export function defaultMemberFeatures() {
  return Object.fromEntries(TEAM_FEATURE_IDS.map((id) => [id, true]))
}

/** Per-member visibility flags (not panel access). */
export const TEAM_MEMBER_VISIBILITY_IDS = ['dealAmounts']

export const TEAM_MEMBER_VISIBILITY_LABELS = {
  dealAmounts: 'Can see deal amounts',
}

export function normalizeMemberFeatures(raw) {
  const out = defaultMemberFeatures()
  for (const id of TEAM_MEMBER_VISIBILITY_IDS) {
    out[id] = true
  }
  if (!raw || typeof raw !== 'object') return out
  for (const id of TEAM_FEATURE_IDS) {
    if (typeof raw[id] === 'boolean') out[id] = raw[id]
  }
  for (const id of TEAM_MEMBER_VISIBILITY_IDS) {
    if (typeof raw[id] === 'boolean') out[id] = raw[id]
  }
  return out
}

export function resolveTeamMemberFeatures(membership, teams, currentUser) {
  if (!membership || !currentUser?.uid) return null
  if (membership.role === 'admin') return defaultMemberFeatures()
  if (membership.features) return normalizeMemberFeatures(membership.features)

  const team = (teams || []).find((t) => t.id === membership.teamId)
  const member = team?.members?.find((m) => m.uid === currentUser.uid)
  return normalizeMemberFeatures(member?.features)
}

export const MENU_FEATURE_IDS = [
  'quotes',
  'forms',
  'outreach',
  'tasks',
  'schedule',
  'leads',
  'deals',
  'lists',
  'paths',
  'reports',
  'activity',
]

/** Menu and action-bar ids to hide when a restricted member lacks the feature. */
export function hiddenMenuFeatureIds(membership, features) {
  if (!membership || membership.role === 'admin') return []
  return MENU_FEATURE_IDS.filter((id) => !canAccessTeamFeature(membership, features, id))
}

export function canAccessTeamFeature(membership, features, featureId) {
  if (!membership) return true
  if (membership.role === 'admin') return true
  if (!features) return true
  // Legacy "pipes" access maps to Deals (board lives in Deals now).
  const id = featureId === 'pipes' ? 'deals' : featureId
  return features[id] !== false
}

/** Admins always see amounts; members need team + personal permission. */
export function canSeeDealAmounts(membership, features, teams) {
  if (!membership) return true
  if (membership.role === 'admin') return true
  const team = (teams || []).find((t) => t.id === membership.teamId)
  const teamAllows =
    (team?.membersCanSeeDealAmounts ?? membership.membersCanSeeDealAmounts) !== false
  if (!teamAllows) return false
  if (features?.dealAmounts === false) return false
  return true
}

export const TEAM_FEATURE_ACCESS_DENIED_MESSAGE = "Don't have access to this feature"

/** Map feed / notification nav payloads to a team feature id. */
export function featureIdForFeedNav(data) {
  if (!data || typeof data !== 'object') return null
  if (data.panel === 'quotes') return 'quotes'
  const type = String(data.type || '').toLowerCase()
  if (!type) return null
  if (type === 'lead' || (type === 'pipelineleadstage' && data.leadId)) return 'leads'
  if (type === 'deal' || type === 'pipelinedealstage') return 'deals'
  if (type === 'pipeline' || type === 'pipelineshared' || type === 'pipelineleadstage') return 'deals'
  if (type.startsWith('task')) return 'tasks'
  if (type === 'schedule') return 'schedule'
  if (type.includes('list')) return 'lists'
  if (type.includes('path')) return 'paths'
  if (type.includes('form')) return 'forms'
  if (type.includes('quote')) return 'quotes'
  if (type.includes('team')) return null
  return null
}
