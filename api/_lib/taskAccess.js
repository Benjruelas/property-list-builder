/** Who can see or mutate server-backed team tasks (/api/tasks). */

function nonEmptyId(id) {
  if (id == null) return ''
  return String(id).trim()
}

function onThisTeam(task, user, membership) {
  if (!membership || !user?.uid) return false
  if (!nonEmptyId(task?.teamId) || nonEmptyId(task.teamId) !== nonEmptyId(membership.id)) return false
  const hasRoster = membership.ownerId != null || Array.isArray(membership.members)
  if (!hasRoster) return true
  if (membership.ownerId === user.uid) return true
  return membership.members.some((member) => member?.uid === user.uid)
}

export function taskVisibleToUser(task, user, membership) {
  if (!task || !user) return false
  if (task.ownerId === user.uid) return true
  if ((task.assignedUids || []).includes(user.uid)) return true
  if (onThisTeam(task, user, membership)) {
    if (task.visibility === 'team') return true
    if (task.visibility === 'members' && (task.sharedMemberUids || []).includes(user.uid)) return true
  }
  return false
}

export function canManageTask(task, user, membership = null) {
  if (!task || !user) return false
  if (task.ownerId === user.uid) return true
  if ((task.assignedUids || []).includes(user.uid)) return true
  if (!onThisTeam(task, user, membership)) return false
  if (task.visibility === 'team') return true
  if (task.visibility === 'members' && (task.sharedMemberUids || []).includes(user.uid)) {
    return true
  }
  return false
}

/** Same as canManageTask — assignees and shared viewers may delete server tasks. */
export function canDeleteTask(task, user, membership = null) {
  return canManageTask(task, user, membership)
}

const MANAGER_ONLY_PATCH_KEYS = [
  'title',
  'scheduledAt',
  'scheduledEndAt',
  'notes',
  'assignedUids',
  'visibility',
  'sharedMemberUids',
  'leadId',
  'dealId',
  'pipelineId',
  'parcelId',
]

/** Solo accounts have no team membership. Activity logging must not read membership.id. */
export function activityTeamIds(membership) {
  return membership?.id ? [membership.id] : null
}

/** Shared viewers may only toggle completion (no other fields). */
export function sharedViewerMayPatch(body) {
  if (!body || body.completed === undefined) return false
  return !MANAGER_ONLY_PATCH_KEYS.some((key) => body[key] !== undefined)
}
