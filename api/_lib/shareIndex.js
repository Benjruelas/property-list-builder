/**
 * Compute uids that should receive a data-version bump when a resource changes.
 */

import { fullTeamsIndex } from './teams.js'
import { normalizeResourceVisibility, VISIBILITY } from './access.js'
import { kvSAdd, kvSRem, kvAvailable } from './kvOps.js'

export function collectAffectedUidsForResource(resource, allTeams = []) {
  if (!resource) return []
  const uids = new Set()
  if (resource.ownerId) uids.add(resource.ownerId)
  for (const uid of resource.sharedMemberUids || []) {
    if (uid) uids.add(uid)
  }
  const teamsIndex = fullTeamsIndex(allTeams)
  const teamIds = new Set(resource.teamShares || [])
  const normalized = normalizeResourceVisibility(resource)
  if (normalized.visibility === VISIBILITY.TEAM && normalized.teamId) {
    teamIds.add(normalized.teamId)
  }
  // Private records stay hidden from members, but the team's owner and admins
  // can view and edit them. Index those uids so sharded reads find the lead.
  if (normalized.visibility === VISIBILITY.PRIVATE) {
    const team = normalized.teamId
      ? teamsIndex[normalized.teamId]
      : Object.values(teamsIndex).find((candidate) => (
        candidate?.ownerId === resource.ownerId
        || (candidate?.members || []).some((member) => member?.uid === resource.ownerId)
      ))
    if (team?.ownerId) uids.add(team.ownerId)
    for (const member of team?.members || []) {
      if (member?.uid && (member.role === 'admin' || member.role === 'owner')) uids.add(member.uid)
    }
  }
  for (const tid of teamIds) {
    const team = teamsIndex[tid]
    if (!team) continue
    if (team.ownerId) uids.add(team.ownerId)
    for (const m of team.members || []) {
      if (m?.uid) uids.add(m.uid)
    }
  }
  return [...uids]
}

/**
 * Keep shared-{leads|pipelines}:{uid} sets in sync when resource visibility changes.
 */
export async function syncSharedOwnerIndex({
  resource,
  prevResource,
  allTeams,
  sharedKeyPrefix,
}) {
  if (!kvAvailable) return
  const ownerId = resource?.ownerId || prevResource?.ownerId
  if (!ownerId) return
  const prevUids = new Set(
    prevResource ? collectAffectedUidsForResource(prevResource, allTeams) : [],
  )
  const nextUids = new Set(
    resource ? collectAffectedUidsForResource(resource, allTeams) : [],
  )

  const removals = [...prevUids].filter((uid) => uid !== ownerId && !nextUids.has(uid))
  const additions = [...nextUids].filter((uid) => uid !== ownerId && !prevUids.has(uid))

  await Promise.all([
    ...removals.map((uid) => kvSRem(`${sharedKeyPrefix}${uid}`, ownerId)),
    ...additions.map((uid) => kvSAdd(`${sharedKeyPrefix}${uid}`, ownerId)),
  ])
}

export default collectAffectedUidsForResource
