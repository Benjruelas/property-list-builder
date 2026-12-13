/**
 * Vercel Serverless Function
 * User-scoped GPS paths. Requires Firebase Auth (Bearer token).
 * - GET: Paths owned by user
 * - POST: Create path (owner = current user)
 * - PATCH: Rename path (owner only)
 * - DELETE: Delete path (owner only)
 *
 * Uses Vercel KV. Set FIREBASE_API_KEY (Firebase Web API key) for token verification.
 */

import { getAllTeams } from './_lib/teams.js'
import { getAllPaths, saveAllPaths } from './_lib/pathStore.js'
import { kv, kvAvailable } from './_lib/kvBootstrap.js'
import { authenticate } from './_lib/auth.js'
import { beginIdempotent, finishIdempotent } from './_lib/idempotency.js'
import {
  buildAccessContext,
  getResourceAccess,
  filterVisibleResources,
  canEdit,
  canDelete,
  canChangeVisibility,
  applyResourceVisibilityPatch,
  activityAudienceForResource,
} from './_lib/resourceContext.js'
import { loadTagRegistry, mergeEntityTags } from './_lib/tagHelpers.js'
import { distanceMiles as milesBetween } from './_lib/pathDistance.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key')

  if (req.method === 'OPTIONS') return res.status(200).end()

  const { user } = await authenticate(req)

  if (!user) {
    return sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
  }

  const { method, body = {} } = req

  try {
    if (method === 'GET') {
      const [all, allTeams] = await Promise.all([getAllPaths(), getAllTeams()])
      const ctx = buildAccessContext(allTeams, user)
      const paths = filterVisibleResources(all, user, ctx)
      return sendJson(res, 200, { paths })
    }

    if (method === 'POST') {
      const { name, points = [], distanceMiles = 0, city: cityRaw } = body
      if (!name || !name.trim()) {
        return sendJson(res, 400, { error: 'Path name is required' })
      }
      if (!Array.isArray(points) || points.length < 2) {
        return sendJson(res, 400, { error: 'Path must contain at least 2 points' })
      }
      const idem = await beginIdempotent(req, res, 'paths')
      if (idem.replay) return
      const city =
        typeof cityRaw === 'string' ? cityRaw.trim().slice(0, 160) : ''
      const tagRegistry = (body.tagIds !== undefined || body.tagMeta !== undefined)
        ? await loadTagRegistry(kv, user.uid)
        : null
      let tags = { tagIds: [], tagMeta: [] }
      try {
        tags = mergeEntityTags(body, null, tagRegistry, 'paths')
      } catch (e) {
        return sendJson(res, 400, { error: e.message })
      }
      const [all, allTeams] = await Promise.all([getAllPaths(), getAllTeams()])
      const ctx = buildAccessContext(allTeams, user)

      let newPath = {
        id: `path_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
        name: name.trim(),
        points,
        distanceMiles: milesBetween(points) || (typeof distanceMiles === 'number' && distanceMiles > 0 ? Math.round(distanceMiles * 100) / 100 : 0),
        city,
        tagIds: tags.tagIds,
        tagMeta: tags.tagMeta,
        ownerId: user.uid,
        ownerEmail: user.email,
        sharedWith: [],
        teamShares: [],
        teamId: null,
        visibility: 'private',
        sharedMemberUids: [],
        createdAt: new Date().toISOString()
      }

      if (body.sharedWith !== undefined) {
        const arr = Array.isArray(body.sharedWith) ? body.sharedWith : []
        const emails = arr.map((e) => (e && String(e).trim()).toLowerCase()).filter(Boolean)
        newPath.sharedWith = [...new Set(emails)]
      }

      if (body.teamShares !== undefined) {
        const arr = Array.isArray(body.teamShares) ? body.teamShares : []
        const unique = [...new Set(arr.filter(Boolean))]
        for (const tid of unique) {
          const team = ctx.teamsIndex[tid]
          if (!team) return sendJson(res, 400, { error: `Team not found: ${tid}` })
          const isMember =
            team.ownerId === user.uid ||
            (Array.isArray(team.members) && team.members.some((m) => m.uid === user.uid))
          if (!isMember) {
            return sendJson(res, 403, { error: 'You must be a member of each team you share with' })
          }
        }
        newPath.teamShares = unique
      }

      if (body.visibility !== undefined || body.sharedMemberUids !== undefined) {
        try {
          const patched = applyResourceVisibilityPatch(newPath, body, ctx)
          newPath.visibility = patched.visibility
          newPath.teamId = patched.teamId
          newPath.sharedMemberUids = patched.sharedMemberUids
          if (patched.teamShares?.length) newPath.teamShares = patched.teamShares
        } catch (e) {
          return sendJson(res, 400, { error: e.message })
        }
      }
      if (!newPath.teamId && ctx.team?.id) newPath.teamId = ctx.team.id

      all.push(newPath)
      await saveAllPaths(all)

      try {
        const { runResourceShareNotifications } = await import('./_lib/shareNotifications.js')
        await runResourceShareNotifications({
          resource: newPath,
          resourceType: 'path',
          nameField: 'name',
          newlyAddedEmails: newPath.sharedWith || [],
          newlyAddedTeamShares: newPath.teamShares || [],
          team: ctx.team,
          teamsIndex: ctx.teamsIndex,
          actor: user,
        })
      } catch (e) {
        console.warn('path create share notify', e.message)
      }

      const createdBody = { path: newPath }
      await finishIdempotent(idem.key, 201, createdBody)
      return sendJson(res, 201, createdBody)
    }

    if (method === 'PATCH') {
      const { pathId, name, sharedWith, teamShares } = body
      if (!pathId) return sendJson(res, 400, { error: 'pathId is required' })
      const idem = await beginIdempotent(req, res, 'paths')
      if (idem.replay) return

      const [all, allTeams] = await Promise.all([getAllPaths(), getAllTeams()])
      const idx = all.findIndex((p) => p.id === pathId)
      if (idx === -1) return sendJson(res, 404, { error: 'Path not found' })

      const path = all[idx]
      const ctx = buildAccessContext(allTeams, user)
      const access = getResourceAccess(path, user, ctx)
      if (!canEdit(access)) {
        return sendJson(res, 403, { error: 'No access to this path' })
      }

      const canShare = canChangeVisibility(access)
      if (!canShare && (sharedWith !== undefined || teamShares !== undefined || body.visibility !== undefined || body.sharedMemberUids !== undefined)) {
        return sendJson(res, 403, { error: 'Only the path owner can change sharing' })
      }
      if (!canShare && name === undefined) {
        return sendJson(res, 400, { error: 'No permitted updates' })
      }

      const prevSharedMemberUids = [...(path.sharedMemberUids || [])]
      const prevSharedSet = new Set(
        (path.sharedWith || []).map((e) => (e || '').toLowerCase().trim()).filter(Boolean)
      )
      let newlyAddedPathShares = []
      const prevTeamShares = new Set(path.teamShares || [])
      let newlyAddedTeamShares = []

      if (name !== undefined && name.trim()) {
        path.name = name.trim()
      }

      if (canShare && sharedWith !== undefined) {
        const arr = Array.isArray(sharedWith) ? sharedWith : []
        const emails = arr.map(e => (e && String(e).trim()).toLowerCase()).filter(Boolean)
        const uniqueEmails = [...new Set(emails)]
        if (uniqueEmails.length > 50) return sendJson(res, 400, { error: 'Maximum 50 share emails allowed' })
        newlyAddedPathShares = uniqueEmails.filter((e) => !prevSharedSet.has(e))
        path.sharedWith = uniqueEmails
      }

      if (canShare && teamShares !== undefined) {
        const arr = Array.isArray(teamShares) ? teamShares : []
        const unique = [...new Set(arr.filter(Boolean))]
        for (const tid of unique) {
          const team = ctx.teamsIndex[tid]
          if (!team) return sendJson(res, 400, { error: `Team not found: ${tid}` })
          const isMember =
            team.ownerId === user.uid ||
            (Array.isArray(team.members) && team.members.some((m) => m.uid === user.uid))
          if (!isMember) {
            return sendJson(res, 403, { error: 'You must be a member of each team you share with' })
          }
        }
        newlyAddedTeamShares = unique.filter((tid) => !prevTeamShares.has(tid))
        path.teamShares = unique
      }

      if (canShare && (body.visibility !== undefined || body.sharedMemberUids !== undefined)) {
        try {
          const patched = applyResourceVisibilityPatch(path, body, ctx)
          path.visibility = patched.visibility
          path.teamId = patched.teamId
          path.sharedMemberUids = patched.sharedMemberUids
          if (patched.teamShares?.length) path.teamShares = patched.teamShares
          if (patched.visibility === 'team' && ctx.team?.id) {
            const { teamShareAddedOnVisibility } = await import('./_lib/shareNotifications.js')
            newlyAddedTeamShares = [
              ...newlyAddedTeamShares,
              ...teamShareAddedOnVisibility(prevTeamShares, ctx.team.id),
            ]
          }
        } catch (e) {
          return sendJson(res, 400, { error: e.message })
        }
      }

      if (body.tagIds !== undefined || body.tagMeta !== undefined) {
        const tagRegistry = await loadTagRegistry(kv, user.uid)
        try {
          const tags = mergeEntityTags(body, path, tagRegistry, 'paths')
          path.tagIds = tags.tagIds
          path.tagMeta = tags.tagMeta
        } catch (e) {
          return sendJson(res, 400, { error: e.message })
        }
      }

      path.updatedAt = new Date().toISOString()
      all[idx] = path
      await saveAllPaths(all)

      if (canShare) {
        try {
          const { runResourceShareNotifications } = await import('./_lib/shareNotifications.js')
          await runResourceShareNotifications({
            resource: path,
            resourceType: 'path',
            nameField: 'name',
            prevSharedMemberUids,
            newlyAddedEmails: newlyAddedPathShares,
            newlyAddedTeamShares,
            team: ctx.team,
            teamsIndex: ctx.teamsIndex,
            actor: user,
          })
        } catch (e) {
          console.warn('path push notify', e.message)
        }
      }

      try {
        const { logTeamActivity, actorLabel } = await import('./_lib/activityLog.js')
        const label = actorLabel(user)
        for (const tid of newlyAddedTeamShares) {
          await logTeamActivity({
            teamIds: [tid],
            actor: user,
            type: 'path.shared',
            summary: `${label} shared path "${path.name}" with the team`,
            entity: { kind: 'path', pathId: path.id },
            nav: { type: 'path', pathId: path.id },
            audience: activityAudienceForResource(path),
          })
        }
      } catch (e) {
        console.warn('path activity log', e.message)
      }

      const patchedBody = { path }
      await finishIdempotent(idem.key, 200, patchedBody)
      return sendJson(res, 200, patchedBody)
    }

    if (method === 'DELETE') {
      const { pathId } = body
      if (!pathId) return sendJson(res, 400, { error: 'pathId is required' })
      const idem = await beginIdempotent(req, res, 'paths')
      if (idem.replay) return

      const [all, allTeams] = await Promise.all([getAllPaths(), getAllTeams()])
      const ctx = buildAccessContext(allTeams, user)
      const idx = all.findIndex((p) => p.id === pathId)
      if (idx === -1) return sendJson(res, 404, { error: 'Path not found' })
      const access = getResourceAccess(all[idx], user, ctx)
      if (!canDelete(access)) {
        return sendJson(res, 403, { error: 'Only the path owner can delete this path' })
      }
      all.splice(idx, 1)
      await saveAllPaths(all)
      const deletedBody = { message: 'Path deleted' }
      await finishIdempotent(idem.key, 200, deletedBody)
      return sendJson(res, 200, deletedBody)
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('paths API error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
