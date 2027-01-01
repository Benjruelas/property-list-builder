/** Client mirror of api/lib/taskAccess.js for server-backed tasks. */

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

export function canManageServerTask(task, user, teamMembership = null) {
  if (!task || task.__source !== 'server' || !user?.uid) return false
  if (task.ownerId === user.uid) return true
  if ((task.assignedUids || []).includes(user.uid)) return true
  if (!onThisTeam(task, user, teamMembership)) return false
  if (task.visibility === 'team') return true
  if (task.visibility === 'members' && (task.sharedMemberUids || []).includes(user.uid)) {
    return true
  }
  return false
}

export function canDeleteServerTask(task, user, teamMembership = null) {
  return canManageServerTask(task, user, teamMembership)
}
