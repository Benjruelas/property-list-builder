/**
 * Shared team + access context for resource APIs (leads, lists, paths, pipelines, forms).
 */

import { fullTeamsIndex } from './teams.js'
import {
  resolveResourceAccess,
  canView,
  canEdit,
  canDelete,
  canChangeVisibility,
  applyVisibilityPatch,
  normalizeResourceVisibility,
  isTeamAdmin,
  userHasTeamMembership,
} from './access.js'

export function buildAccessContext(allTeams, user) {
  const team = userHasTeamMembership(allTeams, user.uid)
  return {
    team,
    teamsIndex: fullTeamsIndex(allTeams),
  }
}

/**
 * Role checks use the record's own team. A missing teamId does not fall
 * back to the viewer's membership — that made every unscoped record look
 * like it belonged to whichever team the admin was on.
 */
export function accessContextForResource(ctx, resource) {
  const tid = resource?.teamId == null ? '' : String(resource.teamId).trim()
  if (!tid) return { team: null, teamsIndex: ctx.teamsIndex }
  const indexed = ctx.teamsIndex?.[tid] || null
  const active = ctx.team && String(ctx.team.id) === tid ? ctx.team : null
  return { team: indexed || active, teamsIndex: ctx.teamsIndex }
}

export function getResourceAccess(resource, user, ctx) {
  return resolveResourceAccess(resource, user, accessContextForResource(ctx, resource))
}

export function filterVisibleResources(resources, user, ctx) {
  return resources.filter((r) => canView(getResourceAccess(r, user, ctx)))
}

export function assertExternalSharingAllowed(team, body) {
  if (body.sharedWith === undefined) return
  const arr = Array.isArray(body.sharedWith) ? body.sharedWith : []
  const emails = arr.map((e) => String(e || '').trim()).filter(Boolean)
  if (emails.length > 0 && team && !team.allowExternalSharing) {
    throw new Error('External email sharing is disabled for this team')
  }
}

function teamBlocksExternalShareLinks(team) {
  return !!(team && team.allowExternalSharing !== true)
}

/**
 * Public /s/ share links are external sharing. Block creation and email when
 * the actor's team, or the resource's team, has turned that setting off.
 * @returns {string | null} error message when the link must not be minted or sent
 */
export function externalShareLinkBlock(allTeams, user, resource) {
  const teams = Array.isArray(allTeams) ? allTeams : []
  const actorTeam = userHasTeamMembership(teams, user?.uid)
  if (teamBlocksExternalShareLinks(actorTeam)) {
    return 'External sharing is disabled for this team'
  }
  const teamId = resource?.teamId || null
  if (!teamId || teamId === actorTeam?.id) return null
  const resourceTeam = teams.find((team) => team && team.id === teamId) || null
  if (teamBlocksExternalShareLinks(resourceTeam)) {
    return 'External sharing is disabled for this team'
  }
  return null
}

export function applyResourceVisibilityPatch(existing, body, ctx) {
  assertExternalSharingAllowed(ctx.team, body)
  return applyVisibilityPatch(existing, body, ctx.team?.id || null)
}

export function activityAudienceForResource(resource, { forceAdminOnly = false } = {}) {
  if (forceAdminOnly) return 'admin_only'
  const r = normalizeResourceVisibility(resource)
  if (r.visibility === 'private') return 'admin_only'
  return 'resource_viewers'
}

export { canView, canEdit, canDelete, canChangeVisibility, isTeamAdmin, normalizeResourceVisibility }
