import { authenticate } from './_lib/auth.js'
import { isDevBypassToken, isDevBypassAllowed } from './_lib/devBypassUsers.js'
import { getAllTeams } from './_lib/teams.js'
import {
  buildAccessContext,
  getResourceAccess,
  filterVisibleResources,
  canEdit,
  canDelete,
  canChangeVisibility,
  applyResourceVisibilityPatch,
  isTeamAdmin,
} from './_lib/resourceContext.js'
import { loadTagRegistry, mergeEntityTags, syncTagMetaToCollaborators, collectDealTagMetaFromPipeline, hydrateUserRegistryFromTagMeta, adoptTagMetaIntoUserRegistry } from './_lib/tagHelpers.js'
import { getAllPipelines, mutatePipelines } from './_lib/pipelineStoreFull.js'
import { insertCanonicalPipeline } from './_lib/pipelineStore.js'
import { isKvLockUnavailable, respondKvLockUnavailable } from './_lib/kvLockErrors.js'
import { getPipelinesForUser } from './_lib/pipelineRepo.js'
import { flags } from './_lib/flags.js'
import {
  DATAVER_PIPELINES,
  applyAuthedJsonResponseHeaders,
  replyIfClientHasCurrentVersion,
  stampDataVersion,
} from './_lib/dataVersion.js'
import { kv, kvAvailable } from './_lib/kvBootstrap.js'
import { paginateArray } from './_lib/pagination.js'
import {
  keepStoredDealFinances,
  redactPipelineAmounts,
  viewerCanSeeDealAmounts,
} from './_lib/dealAmountVisibility.js'
import {
  DEFAULT_DEAL_STATUSES,
  normalizeDealStatuses,
  resolveAllowedDealStatusIds,
  coerceDealStatus,
} from './_lib/dealStatuses.js'
import { mergeCustomFieldValues, normalizeCustomFieldDefs } from './_lib/customFields.js'
import {
  planStatusAutoTasks,
  normalizeAutoTaskFiredStatusIds,
} from './_lib/statusAutoTasks.js'
import { createTasksFromAutoTaskPlan } from './_lib/createStatusAutoTasks.js'
import { replyIfInvalidJsonBody, sendJson } from './_lib/sendJson.js'

/**
 * Vercel Serverless Function
 * User-scoped deal pipelines. Requires Firebase Auth (Bearer token).
 * - GET: Pipelines owned by user, shared with user's email, or shared with a team the user belongs to.
 * - POST: Create pipeline (owner = current user)
 * - PATCH: Owner = any field (title, columns, deals, sharedWith, teamShares). Collaborators (email or team) = deals only.
 * - DELETE: Delete pipeline (owner only)
 *
 * Uses Vercel KV. Set FIREBASE_API_KEY (Firebase Web API key) for token verification.
 */

const DEFAULT_COLUMNS = DEFAULT_DEAL_STATUSES.map((status) => status.label)

function statusesToColumns(statuses) {
  return normalizeDealStatuses(statuses).map(({ id, label }) => ({ id, name: label }))
}

async function loadUserAppSettings(uid) {
  if (!kvAvailable || !kv || !uid) return null
  try {
    const data = await kv.get(`user_data_${uid}`)
    const parsed = typeof data === 'string' ? (data ? JSON.parse(data) : null) : data
    return parsed?.appSettings || null
  } catch {
    return null
  }
}

function normalizeColumns(cols) {
  if (!Array.isArray(cols) || cols.length === 0) {
    return statusesToColumns(DEFAULT_DEAL_STATUSES)
  }
  return cols.map((c, i) => ({
    id: (c && c.id) || `col-${i}`,
    name: (c && c.name) || ''
  })).filter(c => c.name)
}

function resolveDealStatusRegistry(ctx, userAppSettings) {
  if (ctx?.team?.dealStatuses?.length) return normalizeDealStatuses(ctx.team.dealStatuses)
  if (!ctx?.team && userAppSettings?.dealStatuses?.length) {
    return normalizeDealStatuses(userAppSettings.dealStatuses)
  }
  return normalizeDealStatuses(DEFAULT_DEAL_STATUSES)
}

function resolveDealCustomFieldDefs(ctx, userAppSettings) {
  if (ctx?.team) {
    return normalizeCustomFieldDefs(ctx.team.dealCustomFields || [])
  }
  return normalizeCustomFieldDefs(userAppSettings?.dealCustomFields || [])
}

async function applyDealStatusAutoTasks({
  deal,
  prevDeal,
  user,
  ctx,
  statusRegistry,
  pipeline,
}) {
  const prevStatus = prevDeal?.status ?? null
  const isNew = !prevDeal?.id
  const plan = planStatusAutoTasks({
    prevStatus: isNew ? null : prevStatus,
    nextStatus: deal.status,
    statusRegistry,
    firedStatusIds: deal.autoTaskFiredStatusIds || prevDeal?.autoTaskFiredStatusIds || [],
  })
  deal.autoTaskFiredStatusIds = plan.nextFiredStatusIds
  if (plan.shouldFire) {
    await createTasksFromAutoTaskPlan({
      plan,
      user,
      teamId: pipeline.teamId || ctx?.team?.id || null,
      leadId: deal.leadId || null,
      dealId: deal.id,
      pipelineId: pipeline.id,
      parcelId: deal.parcelId || null,
    })
  }
  return deal
}

function normalizePipelineDeals(pipeline) {
  const p = { ...pipeline }
  if (!p.deals && Array.isArray(p.leads)) {
    const hasTeamTasks = p.leads.some(
      (l) => Array.isArray(l?.teamTasks) && l.teamTasks.length > 0
    )
    if (!hasTeamTasks) {
      p.deals = []
      delete p.leads
    } else {
      p.deals = []
    }
  }
  if (!Array.isArray(p.deals)) p.deals = []
  return p
}

async function runPipelinePushNotifications({
  sharedWith,
  teamShares,
  deals,
  isOwner,
  pipeline,
  prevDealsSnapshot,
  prevSharedMemberUids,
  newlyAddedPipelineShares,
  newlyAddedTeamShares,
  teamsIndex,
  team,
  user
}) {
  try {
    const { notifyPipelineDealStatusChanges, diffDealStatusChanges } = await import('./_lib/pushUtils.js')
    if (isOwner) {
      const { runResourceShareNotifications } = await import('./_lib/shareNotifications.js')
      await runResourceShareNotifications({
        resource: pipeline,
        resourceType: 'pipeline',
        nameField: 'title',
        prevSharedMemberUids,
        newlyAddedEmails: newlyAddedPipelineShares,
        newlyAddedTeamShares,
        team,
        teamsIndex,
        actor: user,
      })
    }
    if (deals !== undefined && Array.isArray(deals)) {
      const changes = diffDealStatusChanges(prevDealsSnapshot, pipeline.deals)
      if (changes.length > 0) {
        await notifyPipelineDealStatusChanges(changes, {
          pipelineTitle: pipeline.title,
          pipelineId: pipeline.id,
          columns: pipeline.columns || [],
          ownerEmail: pipeline.ownerEmail,
          sharedWith: pipeline.sharedWith || [],
          sharedMemberUids: pipeline.sharedMemberUids || [],
          visibility: pipeline.visibility,
          teamId: pipeline.teamId,
          teamsIndex,
          actorEmail: user.email,
          actorUid: user.uid,
        })
      }
    }
  } catch (e) {
    console.warn('pipeline push notify', e.message)
  }
}

function columnName(columns, colId) {
  const col = (columns || []).find((c) => c.id === colId)
  return col?.name || colId || 'Unknown'
}

async function runPipelineActivityLog({
  pipeline,
  prevDealsSnapshot,
  newlyAddedTeamShares,
  teamsIndex,
  user,
  columns,
}) {
  try {
    const {
      logTeamActivity,
      actorLabel,
      teamIdsFromResource,
      diffDealChanges,
      batchPipelineDealActivities,
    } = await import('./_lib/activityLog.js')
    const { activityAudienceForResource } = await import('./_lib/resourceContext.js')

    const teamIds = teamIdsFromResource(pipeline)
    if (teamIds.length === 0) return

    const label = actorLabel(user)
    const pipeTitle = pipeline.title || 'pipeline'
    const audience = activityAudienceForResource(pipeline)

    if (newlyAddedTeamShares?.length > 0) {
      for (const tid of newlyAddedTeamShares) {
        await logTeamActivity({
          teamIds: [tid],
          actor: user,
          type: 'pipeline.shared',
          summary: `${label} shared pipe "${pipeTitle}" with the team`,
          entity: { kind: 'pipeline', pipelineId: pipeline.id },
          nav: { type: 'pipeline', pipelineId: pipeline.id },
          audience,
        })
      }
    }

    const dealChanges = diffDealChanges(prevDealsSnapshot, pipeline.deals)
    for (const batch of batchPipelineDealActivities(dealChanges, {
      label,
      pipeTitle,
      pipelineId: pipeline.id,
    })) {
      await logTeamActivity({
        teamIds,
        actor: user,
        type: batch.type,
        delta: batch.delta,
        summaryContext: batch.summaryContext,
        entity: batch.entity,
        nav: batch.nav,
        audience,
      })
    }
  } catch (e) {
    console.warn('pipeline activity log', e.message)
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Data-Version, If-None-Match')
  applyAuthedJsonResponseHeaders(res)

  if (req.method === 'OPTIONS') return res.status(200).end()

  try {
    const { user, allowDevBypass, idToken } = await authenticate(req)

    if (!user) {
      return sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
    }

    const { method, body = {} } = req

    if (method === 'GET') {
      // res.json() hashes the body into an ETag and answers If-None-Match with
      // a 304 that drops Access-Control-Allow-Origin. WebKit reports that as
      // "Fetch API cannot load …/api/pipelines due to access control checks."
      // The version is X-Data-Version, and a match is still HTTP 200.
      if (await replyIfClientHasCurrentVersion(res, req, DATAVER_PIPELINES, user.uid)) return
      const [allTeams, userAppSettings] = await Promise.all([
        getAllTeams(),
        loadUserAppSettings(user.uid),
      ])
      const ctx = buildAccessContext(allTeams, user)
      const effectiveStatuses = ctx.team?.dealStatuses?.length
        ? ctx.team.dealStatuses
        : (ctx.team ? DEFAULT_DEAL_STATUSES : userAppSettings?.dealStatuses)
      const effectiveColumns = statusesToColumns(effectiveStatuses || DEFAULT_DEAL_STATUSES)
      const seeDealAmounts = viewerCanSeeDealAmounts(ctx.team, user.uid)
      const pipelines = (await getPipelinesForUser(user, ctx)).map((raw) => {
        const pipeline = {
          ...normalizePipelineDeals(raw),
          columns: effectiveColumns,
          title: 'Deals',
          canonicalType: 'deals',
        }
        return seeDealAmounts ? pipeline : redactPipelineAmounts(pipeline)
      })
      if (kvAvailable && kv) {
        const dealTagMeta = pipelines.flatMap((p) => collectDealTagMetaFromPipeline(p))
        const byId = new Map()
        for (const t of dealTagMeta) {
          if (t?.id && !byId.has(t.id)) byId.set(t.id, t)
        }
        await hydrateUserRegistryFromTagMeta(kv, user.uid, 'deals', [...byId.values()])
      }
      await stampDataVersion(res, DATAVER_PIPELINES, user.uid)
      // Opt-in cursor pagination (?limit=&cursor=) — full array without limit.
      const page = paginateArray(pipelines, req.query || {})
      if (page.paginated) {
        return sendJson(res, 200, { pipelines: page.items, nextCursor: page.nextCursor })
      }
      return sendJson(res, 200, { pipelines })
    }

    if (method === 'POST') {
      const { deals } = body
      const dealsArr = Array.isArray(deals) ? deals : []
      const [all, allTeams, userAppSettings] = await Promise.all([
        getAllPipelines(),
        getAllTeams(),
        loadUserAppSettings(user.uid),
      ])
      const ctx = buildAccessContext(allTeams, user)
      const seeDealAmounts = viewerCanSeeDealAmounts(ctx.team, user.uid)
      const existingCanonical = insertCanonicalPipeline(all, {
        canonicalType: 'deals',
        teamId: ctx.team?.id || null,
        ownerId: user.uid,
      })
      if (!existingCanonical.created) {
        return sendJson(res, 200, {
          pipeline: seeDealAmounts ? existingCanonical.pipeline : redactPipelineAmounts(existingCanonical.pipeline),
        })
      }
      const effectiveStatuses = ctx.team?.dealStatuses || userAppSettings?.dealStatuses || DEFAULT_DEAL_STATUSES
      const cols = statusesToColumns(effectiveStatuses)
      const allowedStatusIds = new Set(cols.map((column) => column.id))
      const fallbackStatus = cols[0]?.id || 'open'
      const normalizedDeals = []
      for (const deal of dealsArr) {
        const coerced = coerceDealStatus(deal?.status, allowedStatusIds, fallbackStatus)
        if (coerced == null) {
          return sendJson(res, 400, { error: 'Invalid deal status' })
        }
        const nextDeal = { ...deal, status: coerced }
        normalizedDeals.push(seeDealAmounts ? nextDeal : keepStoredDealFinances(nextDeal, null))
      }

      let newPipeline = {
        id: ctx.team
          ? `pipe_team_${String(ctx.team.id).replace(/^team_/, '').replace(/[^a-zA-Z0-9_-]/g, '_')}`
          : `pipe_user_${String(user.uid).replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        title: 'Deals',
        columns: cols,
        deals: normalizedDeals,
        ownerId: ctx.team?.ownerId || user.uid,
        ownerEmail: ctx.team?.ownerEmail || user.email,
        sharedWith: [],
        teamShares: ctx.team ? [ctx.team.id] : [],
        teamId: ctx.team?.id || null,
        visibility: ctx.team ? 'team' : 'private',
        sharedMemberUids: [],
        isTeamPipe: Boolean(ctx.team),
        canonicalType: 'deals',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }

      if (body.sharedWith !== undefined) {
        const arr = Array.isArray(body.sharedWith) ? body.sharedWith : []
        const emails = arr.map((e) => (e && String(e).trim()).toLowerCase()).filter(Boolean)
        const uniqueEmails = [...new Set(emails)]
        if (uniqueEmails.length > 50) return sendJson(res, 400, { error: 'Maximum 50 share emails allowed' })
        newPipeline.sharedWith = uniqueEmails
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
        newPipeline.teamShares = unique
      }

      if (body.visibility !== undefined || body.sharedMemberUids !== undefined) {
        try {
          const patched = applyResourceVisibilityPatch(newPipeline, body, ctx)
          newPipeline.visibility = patched.visibility
          newPipeline.teamId = patched.teamId
          newPipeline.sharedMemberUids = patched.sharedMemberUids
          if (patched.teamShares?.length) newPipeline.teamShares = patched.teamShares
        } catch (e) {
          return sendJson(res, 400, { error: e.message })
        }
      }

      const inserted = { pipeline: newPipeline, created: true }
      await mutatePipelines((current) => {
        const next = insertCanonicalPipeline(current, newPipeline)
        inserted.pipeline = next.pipeline
        inserted.created = next.created
        return next.created ? next.pipelines : current
      }, {
        changedResources: inserted.created ? [{ resource: newPipeline }] : [],
      })
      if (!inserted.created) {
        return sendJson(res, 200, {
          pipeline: seeDealAmounts ? inserted.pipeline : redactPipelineAmounts(inserted.pipeline),
        })
      }

      try {
        const { runResourceShareNotifications } = await import('./_lib/shareNotifications.js')
        await runResourceShareNotifications({
          resource: newPipeline,
          resourceType: 'pipeline',
          nameField: 'title',
          newlyAddedEmails: newPipeline.sharedWith || [],
          newlyAddedTeamShares: newPipeline.teamShares || [],
          team: ctx.team,
          teamsIndex: ctx.teamsIndex,
          actor: user,
        })
      } catch (e) {
        console.warn('pipeline create share notify', e.message)
      }

      return sendJson(res, 201, {
        pipeline: seeDealAmounts ? newPipeline : redactPipelineAmounts(newPipeline),
      })
    }

    if (method === 'PATCH') {
      const { pipelineId, title, columns, deals, sharedWith, teamShares } = body
      if (!pipelineId) return sendJson(res, 400, { error: 'pipelineId is required' })

      const [all, allTeams, userAppSettings] = await Promise.all([
        getAllPipelines(),
        getAllTeams(),
        loadUserAppSettings(user.uid),
      ])
      const idx = all.findIndex((p) => p.id === pipelineId)
      if (idx === -1) return sendJson(res, 404, { error: 'Pipeline not found' })

      const pipeline = normalizePipelineDeals(all[idx])
      const prevDealsSnapshot = JSON.parse(JSON.stringify(pipeline.deals || []))
      const prevSharedMemberUids = [...(pipeline.sharedMemberUids || [])]
      const prevVisibility = pipeline.visibility
      const prevTeamSharesSnapshot = [...(pipeline.teamShares || [])]
      const prevSharedSet = new Set(
        (pipeline.sharedWith || []).map((e) => (e || '').toLowerCase().trim()).filter(Boolean)
      )
      let newlyAddedPipelineShares = []
      const prevTeamShares = new Set(pipeline.teamShares || [])
      let newlyAddedTeamShares = []
      const ctx = buildAccessContext(allTeams, user)
      const teamsIndex = ctx.teamsIndex
      const access = getResourceAccess(pipeline, user, ctx)
      const pipeIsTeam = pipeline.isTeamPipe === true
      const canManageMeta = pipeIsTeam ? isTeamAdmin(ctx.team, user.uid) : canChangeVisibility(access)
      const allowedDealStatusIds = resolveAllowedDealStatusIds(ctx, userAppSettings)

      if (!canEdit(access)) {
        return sendJson(res, 403, { error: 'Only the pipeline owner or collaborators can update this pipeline' })
      }
      if (pipeline.canonicalType === 'deals' &&
          (title !== undefined || columns !== undefined || sharedWith !== undefined ||
           teamShares !== undefined || body.visibility !== undefined || body.sharedMemberUids !== undefined)) {
        return sendJson(res, 403, { error: 'Deal pipe structure is managed in Settings' })
      }

      if (!canManageMeta) {
        if (title !== undefined || columns !== undefined || sharedWith !== undefined || teamShares !== undefined || body.visibility !== undefined || body.sharedMemberUids !== undefined) {
          return sendJson(res, 403, { error: pipeIsTeam ? 'Only team admins can change team Pipe settings' : 'Only the pipeline owner can change title, columns, or sharing' })
        }
        if (deals === undefined) {
          return sendJson(res, 400, { error: 'No permitted updates' })
        }
      }

      if (title !== undefined && canManageMeta) {
        pipeline.title = (title || 'Deal Pipeline').trim() || 'Deal Pipeline'
      }
      if (columns !== undefined && canManageMeta) {
        pipeline.columns = normalizeColumns(columns)
      }
      const seeDealAmounts = viewerCanSeeDealAmounts(ctx.team, user.uid)
      if (deals !== undefined && Array.isArray(deals)) {
        const fallbackStatus = [...allowedDealStatusIds][0] || 'open'
        const tagRegistry = await loadTagRegistry(kv, user.uid)
        const dealFieldDefs = resolveDealCustomFieldDefs(ctx, userAppSettings)
        const dealStatusRegistry = resolveDealStatusRegistry(ctx, userAppSettings)
        try {
          const normalizedDeals = []
          for (const incoming of deals) {
            const coerced = coerceDealStatus(incoming?.status, allowedDealStatusIds, fallbackStatus)
            if (coerced == null) {
              throw new Error(`Invalid deal status: ${incoming?.status || ''}`)
            }
            const prevDeal = prevDealsSnapshot.find((d) => d.id === incoming.id) || null
            const sourceDeal = seeDealAmounts ? incoming : keepStoredDealFinances(incoming, prevDeal)
            const tags = mergeEntityTags(sourceDeal, prevDeal || {}, tagRegistry, 'deals')
            const coercedFromIncoming = coerced !== String(incoming?.status || '')
            const customFields = mergeCustomFieldValues(
              incoming.customFields,
              prevDeal?.customFields,
              dealFieldDefs,
            )
            let nextDeal = {
              ...sourceDeal,
              status: coerced,
              ...(coercedFromIncoming
                ? { statusEnteredAt: Date.now(), cumulativeTimeByStatus: {} }
                : {}),
              tagIds: tags.tagIds,
              tagMeta: tags.tagMeta,
              customFields,
              autoTaskFiredStatusIds: normalizeAutoTaskFiredStatusIds(
                prevDeal?.autoTaskFiredStatusIds || [],
              ),
            }
            nextDeal = await applyDealStatusAutoTasks({
              deal: nextDeal,
              prevDeal,
              user,
              ctx,
              statusRegistry: dealStatusRegistry,
              pipeline,
            })
            normalizedDeals.push(nextDeal)
          }
          pipeline.deals = normalizedDeals
        } catch (e) {
          return sendJson(res, 400, { error: e.message })
        }
      }
      if (sharedWith !== undefined && canManageMeta) {
        const arr = Array.isArray(sharedWith) ? sharedWith : []
        const emails = arr.map((e) => (e && String(e).trim()).toLowerCase()).filter(Boolean)
        const uniqueEmails = [...new Set(emails)]
        if (uniqueEmails.length > 50) return sendJson(res, 400, { error: 'Maximum 50 share emails allowed' })
        if (uniqueEmails.length > 0) {
          const knownEmails = new Set()
          all.forEach((p) => {
            const o = (p.ownerEmail || '').toLowerCase().trim()
            if (o) knownEmails.add(o)
            ;(p.sharedWith || []).forEach((s) => {
              const t = (s || '').toLowerCase().trim()
              if (t) knownEmails.add(t)
            })
          })
          // Also include list owners/shared for validation
          try {
            const listsData = kv.get ? await kv.get('user_lists') : null
            const lists = typeof listsData === 'string' ? (listsData ? JSON.parse(listsData) : []) : (listsData || [])
            ;(Array.isArray(lists) ? lists : []).forEach((l) => {
              const o = (l.ownerEmail || '').toLowerCase().trim()
              if (o) knownEmails.add(o)
              ;(l.sharedWith || []).forEach((s) => { const t = (s || '').toLowerCase().trim(); if (t) knownEmails.add(t) })
            })
          } catch {}
          if (!allowDevBypass || !isDevBypassToken(idToken)) {
            const unknown = uniqueEmails.filter((e) => !knownEmails.has(e))
            if (unknown.length > 0) {
              return sendJson(res, 400, { error: `No user found with email: ${unknown[0]}` })
            }
          }
        }
        newlyAddedPipelineShares = uniqueEmails.filter((e) => !prevSharedSet.has(e))
        pipeline.sharedWith = uniqueEmails
      }

      if (teamShares !== undefined && canManageMeta) {
        const arr = Array.isArray(teamShares) ? teamShares : []
        const unique = [...new Set(arr.filter(Boolean))]
        for (const tid of unique) {
          const team = teamsIndex[tid]
          if (!team) return sendJson(res, 400, { error: `Team not found: ${tid}` })
          const isMember =
            team.ownerId === user.uid ||
            (Array.isArray(team.members) && team.members.some((m) => m.uid === user.uid))
          if (!isMember) {
            return sendJson(res, 403, { error: 'You must be a member of each team you share with' })
          }
        }
        pipeline.teamShares = unique
        newlyAddedTeamShares = unique.filter((tid) => !prevTeamShares.has(tid))
      }

      if (canManageMeta && (body.visibility !== undefined || body.sharedMemberUids !== undefined)) {
        try {
          const patched = applyResourceVisibilityPatch(pipeline, body, ctx)
          pipeline.visibility = patched.visibility
          pipeline.teamId = patched.teamId
          pipeline.sharedMemberUids = patched.sharedMemberUids
          if (patched.teamShares?.length) pipeline.teamShares = patched.teamShares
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

      pipeline.updatedAt = new Date().toISOString()
      const prevPipeline = normalizePipelineDeals(all[idx])
      await mutatePipelines((current) => {
        const at = current.findIndex((p) => p.id === pipelineId)
        if (at === -1) return undefined
        const next = [...current]
        next[at] = pipeline
        return next
      }, { changedResources: [{ resource: pipeline, prevResource: prevPipeline }] })

      const dealTagMeta = collectDealTagMetaFromPipeline(pipeline)
      const sharingChanged =
        sharedWith !== undefined ||
        teamShares !== undefined ||
        body.visibility !== undefined ||
        body.sharedMemberUids !== undefined
      const visibilityChanged =
        pipeline.visibility !== prevVisibility ||
        JSON.stringify(pipeline.sharedMemberUids || []) !== JSON.stringify(prevSharedMemberUids) ||
        JSON.stringify(pipeline.teamShares || []) !== JSON.stringify(prevTeamSharesSnapshot)

      if (deals !== undefined && dealTagMeta.length > 0) {
        await syncTagMetaToCollaborators(kv, {
          resource: pipeline,
          type: 'deals',
          tagMeta: dealTagMeta,
          actorUid: user.uid,
          ctx,
        })
        await adoptTagMetaIntoUserRegistry(kv, user.uid, 'deals', dealTagMeta)
      } else if ((sharingChanged || visibilityChanged) && dealTagMeta.length > 0) {
        await syncTagMetaToCollaborators(kv, {
          resource: pipeline,
          type: 'deals',
          tagMeta: dealTagMeta,
          actorUid: user.uid,
          ctx,
        })
      }

      await runPipelinePushNotifications({
        sharedWith,
        teamShares,
        deals,
        isOwner: canManageMeta,
        pipeline,
        prevDealsSnapshot,
        prevSharedMemberUids,
        newlyAddedPipelineShares,
        newlyAddedTeamShares,
        teamsIndex,
        team: ctx.team,
        user
      })

      await runPipelineActivityLog({
        pipeline,
        prevDealsSnapshot,
        newlyAddedTeamShares,
        teamsIndex,
        user,
        columns: pipeline.columns || [],
      })

      const effectiveStatuses = ctx.team?.dealStatuses?.length
        ? ctx.team.dealStatuses
        : (ctx.team ? DEFAULT_DEAL_STATUSES : userAppSettings?.dealStatuses)
      const presented = {
        ...pipeline,
        columns: statusesToColumns(effectiveStatuses || DEFAULT_DEAL_STATUSES),
        title: pipeline.canonicalType === 'deals' ? 'Deals' : pipeline.title,
      }
      return sendJson(res, 200, {
        pipeline: seeDealAmounts ? presented : redactPipelineAmounts(presented),
      })
    }

    if (method === 'DELETE') {
      const { pipelineId } = body
      if (!pipelineId) return sendJson(res, 400, { error: 'pipelineId is required' })

      const [all, allTeams] = await Promise.all([getAllPipelines(), getAllTeams()])
      const ctx = buildAccessContext(allTeams, user)
      const idx = all.findIndex((p) => p.id === pipelineId)
      if (idx === -1) return sendJson(res, 404, { error: 'Pipeline not found' })
      if (all[idx].canonicalType === 'deals') {
        return sendJson(res, 403, { error: 'The canonical Deal pipe cannot be deleted' })
      }
      if (all[idx].isTeamPipe) {
        return sendJson(res, 403, { error: 'Team Pipe cannot be deleted' })
      }
      const access = getResourceAccess(all[idx], user, ctx)
      if (!canDelete(access)) {
        return sendJson(res, 403, { error: 'Only the pipeline owner can delete this pipeline' })
      }
      const removed = all[idx]
      await mutatePipelines((current) => current.filter((p) => p.id !== pipelineId), {
        changedResources: [{ resource: null, prevResource: removed }],
      })
      const { removePipelineIndex } = await import('./_lib/pipelineRepo.js')
      await removePipelineIndex(pipelineId)
      return sendJson(res, 200, { message: 'Pipeline deleted' })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    if (isKvLockUnavailable(err)) return respondKvLockUnavailable(res, err)
    console.error('pipelines API error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
