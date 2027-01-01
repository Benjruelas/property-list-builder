import { isDevBypassToken } from './_lib/devBypassUsers.js'
import { getAllTeams } from './_lib/teams.js'
import { getAllLists, mutateLists } from './_lib/listStore.js'
import { kv, kvAvailable } from './_lib/kvBootstrap.js'
import { isKvLockUnavailable, respondKvLockUnavailable } from './_lib/kvLockErrors.js'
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
import { paginateArray } from './_lib/pagination.js'
import { normalizeParcel, parcelsToAdd } from './_lib/listParcels.js'
import { collectOwnerEmails, findRegisteredShareEmails, normalizeShareEmail, unknownShareEmails } from './_lib/shareEmails.js'
import { appendList, mergeListUpdate, removeList } from './_lib/listWrite.js'

/**
 * Vercel Serverless Function - property lists. Firebase Bearer auth.
 *
 * - GET: lists owned by user, shared via email, or shared via team (teamShares)
 * - POST: create list (owner = current user)
 * - PATCH: owner may mutate any field (name, sharedWith, teamShares, parcels).
 *         Collaborators (email or team) may add/remove parcels only.
 * - DELETE: delete list (owner only)
 */

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key')

  if (req.method === 'OPTIONS') return res.status(200).end()

  const { user, allowDevBypass, idToken } = await authenticate(req)

  if (!user) {
    return res.status(401).json({ error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
  }

  const { method, body = {} } = req

  try {
    if (method === 'GET') {
      const [all, allTeams] = await Promise.all([getAllLists(), getAllTeams()])
      const ctx = buildAccessContext(allTeams, user)
      const lists = filterVisibleResources(all, user, ctx).map((list) => ({
        ...list,
        parcelCount: Array.isArray(list?.parcels) ? list.parcels.length : (
          Number.isFinite(Number(list?.parcelCount)) ? Number(list.parcelCount) : 0
        ),
      }))
      // Opt-in cursor pagination (?limit=&cursor=) — full array without limit.
      const page = paginateArray(lists, req.query || {})
      if (page.paginated) {
        return res.status(200).json({ lists: page.items, nextCursor: page.nextCursor })
      }
      return res.status(200).json({ lists })
    }

    if (method === 'POST') {
      const { name, parcels = [] } = body
      if (!name || !name.trim()) {
        return res.status(400).json({ error: 'List name is required' })
      }
      const idem = await beginIdempotent(req, res, 'lists')
      if (idem.replay) return
      const allTeams = await getAllTeams()
      const ctx = buildAccessContext(allTeams, user)

      const tagRegistry = (body.tagIds !== undefined || body.tagMeta !== undefined)
        ? await loadTagRegistry(kv, user.uid)
        : null
      let tags = { tagIds: [], tagMeta: [] }
      try {
        tags = mergeEntityTags(body, null, tagRegistry, 'lists')
      } catch (e) {
        return res.status(400).json({ error: e.message })
      }

      let newList = {
        id: `list_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
        name: name.trim(),
        parcels: parcels.map(normalizeParcel).filter(Boolean),
        tagIds: tags.tagIds,
        tagMeta: tags.tagMeta,
        ownerId: user.uid,
        ownerEmail: user.email,
        sharedWith: [],
        teamShares: [],
        teamId: null,
        visibility: 'private',
        sharedMemberUids: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }

      if (body.sharedWith !== undefined) {
        const arr = Array.isArray(body.sharedWith) ? body.sharedWith : []
        const emails = arr.map((e) => (e && String(e).trim()).toLowerCase()).filter(Boolean)
        const uniqueEmails = [...new Set(emails)]
        if (uniqueEmails.length > 50) return res.status(400).json({ error: 'Maximum 50 share emails allowed' })
        newList.sharedWith = uniqueEmails
      }

      if (body.teamShares !== undefined) {
        const arr = Array.isArray(body.teamShares) ? body.teamShares : []
        const unique = [...new Set(arr.filter(Boolean))]
        for (const tid of unique) {
          const team = ctx.teamsIndex[tid]
          if (!team) return res.status(400).json({ error: `Team not found: ${tid}` })
          const isMember =
            team.ownerId === user.uid ||
            (Array.isArray(team.members) && team.members.some((m) => m.uid === user.uid))
          if (!isMember) {
            return res.status(403).json({ error: 'You must be a member of each team you share with' })
          }
        }
        newList.teamShares = unique
      }

      if (body.visibility !== undefined || body.sharedMemberUids !== undefined) {
        try {
          const patched = applyResourceVisibilityPatch(newList, body, ctx)
          newList.visibility = patched.visibility
          newList.teamId = patched.teamId
          newList.sharedMemberUids = patched.sharedMemberUids
          if (patched.teamShares?.length) newList.teamShares = patched.teamShares
        } catch (e) {
          return res.status(400).json({ error: e.message })
        }
      }
      if (!newList.teamId && ctx.team?.id) newList.teamId = ctx.team.id

      await mutateLists((current) => appendList(current, newList))

      try {
        const { runResourceShareNotifications } = await import('./_lib/shareNotifications.js')
        await runResourceShareNotifications({
          resource: newList,
          resourceType: 'list',
          nameField: 'name',
          newlyAddedEmails: newList.sharedWith || [],
          newlyAddedTeamShares: newList.teamShares || [],
          team: ctx.team,
          teamsIndex: ctx.teamsIndex,
          actor: user,
        })
      } catch (e) {
        console.warn('list create share notify', e.message)
      }

      const createdBody = { list: newList }
      await finishIdempotent(idem.key, 201, createdBody)
      return res.status(201).json(createdBody)
    }

    if (method === 'PATCH') {
      const { listId, parcels: newParcels, removeParcels, sharedWith, teamShares, name } = body
      if (!listId) return res.status(400).json({ error: 'listId is required' })
      const idem = await beginIdempotent(req, res, 'lists')
      if (idem.replay) return

      const [all, allTeams] = await Promise.all([getAllLists({ fresh: true }), getAllTeams()])
      const idx = all.findIndex((l) => l.id === listId)
      if (idx === -1) return res.status(404).json({ error: 'List not found' })

      const list = all[idx]
      const ctx = buildAccessContext(allTeams, user)
      const access = getResourceAccess(list, user, ctx)
      if (!canEdit(access)) {
        return res.status(403).json({ error: 'You do not have access to this list' })
      }
      const isOwner = canChangeVisibility(access)

      if (!isOwner) {
        if (sharedWith !== undefined || teamShares !== undefined || body.visibility !== undefined || body.sharedMemberUids !== undefined) {
          return res.status(403).json({ error: 'Only the list owner can change sharing' })
        }
        if (name !== undefined && access !== 'admin' && access !== 'admin_view') {
          return res.status(403).json({ error: 'Only the list owner can change name or sharing' })
        }
        if (newParcels === undefined && removeParcels === undefined && name === undefined) {
          return res.status(400).json({ error: 'No permitted updates' })
        }
      }

      const prevSharedMemberUids = [...(list.sharedMemberUids || [])]
      const prevSharedSet = new Set(
        (list.sharedWith || []).map((e) => (e || '').toLowerCase().trim()).filter(Boolean)
      )
      let newlyAddedListShares = []
      const prevTeamShares = new Set(list.teamShares || [])
      let newlyAddedTeamShares = []

      if (sharedWith !== undefined) {
        const arr = Array.isArray(sharedWith) ? sharedWith : []
        const emails = arr.map((e) => normalizeShareEmail(e)).filter(Boolean)
        const uniqueEmails = [...new Set(emails)]
        if (uniqueEmails.length > 50) return res.status(400).json({ error: 'Maximum 50 share emails allowed' })
        if (uniqueEmails.length > 0 && !(allowDevBypass && isDevBypassToken(idToken))) {
          const knownEmails = collectOwnerEmails(all)
          for (const list of all) {
            for (const shared of list.sharedWith || []) {
              const email = normalizeShareEmail(shared)
              if (email) knownEmails.add(email)
            }
          }
          try {
            const { getAllPaths } = await import('./_lib/pathStore.js')
            const { getAllPipelines } = await import('./_lib/pipelineStoreFull.js')
            const { getAllLeads } = await import('./_lib/leadStore.js')
            const [paths, pipelines, leads] = await Promise.all([
              getAllPaths(),
              getAllPipelines(),
              getAllLeads(),
            ])
            for (const email of collectOwnerEmails([...paths, ...pipelines, ...leads])) {
              knownEmails.add(email)
            }
          } catch (e) {
            console.warn('list share email lookup', e.message)
          }
          let unknown = unknownShareEmails(uniqueEmails, knownEmails)
          if (unknown.length) {
            for (const email of await findRegisteredShareEmails(unknown)) knownEmails.add(email)
            unknown = unknownShareEmails(uniqueEmails, knownEmails)
          }
          if (unknown.length > 0) {
            return res.status(400).json({ error: `No user found with email: ${unknown[0]}` })
          }
        }
        newlyAddedListShares = uniqueEmails.filter((e) => !prevSharedSet.has(e))
        list.sharedWith = uniqueEmails
      }

      if (teamShares !== undefined) {
        const arr = Array.isArray(teamShares) ? teamShares : []
        const unique = [...new Set(arr.filter(Boolean))]
        for (const tid of unique) {
          const team = ctx.teamsIndex[tid]
          if (!team) return res.status(400).json({ error: `Team not found: ${tid}` })
          const isMember =
            team.ownerId === user.uid ||
            (Array.isArray(team.members) && team.members.some((m) => m.uid === user.uid))
          if (!isMember) {
            return res.status(403).json({ error: 'You must be a member of each team you share with' })
          }
        }
        list.teamShares = unique
        newlyAddedTeamShares = unique.filter((tid) => !prevTeamShares.has(tid))
      }

      if (body.visibility !== undefined || body.sharedMemberUids !== undefined) {
        try {
          const patched = applyResourceVisibilityPatch(list, body, ctx)
          list.visibility = patched.visibility
          list.teamId = patched.teamId
          list.sharedMemberUids = patched.sharedMemberUids
          if (patched.teamShares?.length) list.teamShares = patched.teamShares
          if (patched.visibility === 'team' && ctx.team?.id) {
            newlyAddedTeamShares = prevTeamShares.has(ctx.team.id) ? newlyAddedTeamShares : [...newlyAddedTeamShares, ctx.team.id]
          }
        } catch (e) {
          return res.status(400).json({ error: e.message })
        }
      }

      if (name !== undefined) {
        const trimmed = (name || '').trim()
        if (!trimmed) return res.status(400).json({ error: 'List name cannot be empty' })
        list.name = trimmed
      }

      if (removeParcels && Array.isArray(removeParcels)) {
        const ids = new Set(removeParcels)
        list.parcels = list.parcels.filter((p) => !ids.has(p.id || p))
      }
      const toAdd = parcelsToAdd(list.parcels, newParcels)
      if (toAdd.length > 0) {
        list.parcels = [...(list.parcels || []), ...toAdd]
      }

      if (body.tagIds !== undefined || body.tagMeta !== undefined) {
        const tagRegistry = await loadTagRegistry(kv, user.uid)
        try {
          const tags = mergeEntityTags(body, list, tagRegistry, 'lists')
          list.tagIds = tags.tagIds
          list.tagMeta = tags.tagMeta
        } catch (e) {
          return res.status(400).json({ error: e.message })
        }
      }

      list.updatedAt = new Date().toISOString()
      all[idx] = list
      await mutateLists((current) => mergeListUpdate(current, list, { newParcels, removeParcels }))

      if (isOwner) {
        try {
          const { runResourceShareNotifications } = await import('./_lib/shareNotifications.js')
          await runResourceShareNotifications({
            resource: list,
            resourceType: 'list',
            nameField: 'name',
            prevSharedMemberUids,
            newlyAddedEmails: newlyAddedListShares,
            newlyAddedTeamShares,
            team: ctx.team,
            teamsIndex: ctx.teamsIndex,
            actor: user,
          })
        } catch (e) {
          console.warn('list push notify', e.message)
        }
      }

      try {
        const { logTeamActivity, actorLabel, teamIdsFromResource } = await import('./_lib/activityLog.js')
        const teamIds = teamIdsFromResource(list)
        const label = actorLabel(user)
        if (newlyAddedTeamShares.length > 0) {
          for (const tid of newlyAddedTeamShares) {
            await logTeamActivity({
              teamIds: [tid],
              actor: user,
              type: 'list.shared',
              summary: `${label} shared list "${list.name}" with the team`,
              entity: { kind: 'list', listId: list.id },
              nav: { type: 'list', listId: list.id },
              audience: activityAudienceForResource(list),
            })
          }
        }
        if (teamIds.length > 0 && toAdd.length > 0) {
          await logTeamActivity({
            teamIds,
            actor: user,
            type: 'list.parcel_added',
            delta: toAdd.length,
            summaryContext: { label, listName: list.name, count: toAdd.length },
            entity: { kind: 'list', listId: list.id, listName: list.name, count: toAdd.length },
            nav: { type: 'list', listId: list.id },
          })
        }
        if (teamIds.length > 0 && removeParcels && Array.isArray(removeParcels) && removeParcels.length > 0) {
          await logTeamActivity({
            teamIds,
            actor: user,
            type: 'list.parcel_removed',
            delta: removeParcels.length,
            summaryContext: { label, listName: list.name, count: removeParcels.length },
            entity: { kind: 'list', listId: list.id, listName: list.name, count: removeParcels.length },
            nav: { type: 'list', listId: list.id },
          })
        }
      } catch (e) {
        console.warn('list activity log', e.message)
      }

      const patchedBody = { list }
      await finishIdempotent(idem.key, 200, patchedBody)
      return res.status(200).json(patchedBody)
    }

    if (method === 'DELETE') {
      const { listId } = body
      if (!listId) return res.status(400).json({ error: 'listId is required' })
      const idem = await beginIdempotent(req, res, 'lists')
      if (idem.replay) return

      const [all, allTeams] = await Promise.all([getAllLists({ fresh: true }), getAllTeams()])
      const ctx = buildAccessContext(allTeams, user)
      const idx = all.findIndex((l) => l.id === listId)
      if (idx === -1) return res.status(404).json({ error: 'List not found' })
      const access = getResourceAccess(all[idx], user, ctx)
      if (!canDelete(access)) {
        return res.status(403).json({ error: 'Only the list owner can delete this list' })
      }
      await mutateLists((current) => removeList(current, listId))
      const deletedBody = { message: 'List deleted' }
      await finishIdempotent(idem.key, 200, deletedBody)
      return res.status(200).json(deletedBody)
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    if (isKvLockUnavailable(err)) return respondKvLockUnavailable(res, err)
    console.error('lists API error', err)
    return res.status(500).json({ error: 'Internal server error', message: err.message })
  }
}
