import { authenticate } from './_lib/auth.js'
import { getAllTeams } from './_lib/teams.js'
import {
  buildAccessContext,
  getResourceAccess,
  canEdit,
  canDelete,
  canChangeVisibility,
  activityAudienceForResource,
} from './_lib/resourceContext.js'
import {
  logTeamActivity,
  actorLabel,
  teamIdsFromResource,
} from './_lib/activityLog.js'
import { loadTagRegistry, syncTagMetaToCollaborators, collectTagMetaFromEntities, hydrateUserRegistryFromTagMeta, adoptTagMetaIntoUserRegistry } from './_lib/tagHelpers.js'
import { resolveAllowedLeadStatusIds } from './_lib/leadStatuses.js'
import { getAllLeads, mutateLeads, deleteLeadFromStore } from './_lib/leadStore.js'
import {
  loadUserAppSettings,
  leadDisplayName,
  resolveLeadStatusRegistry,
  resolveLeadCustomFieldDefs,
  normalizeLeadInput,
} from './_lib/normalizeLeadInput.js'
import { isKvLockUnavailable, respondKvLockUnavailable } from './_lib/kvLockErrors.js'
import { getLeadsForUser } from './_lib/leadRepo.js'
import { deleteLeadContentFromStorage } from './_lib/leadCleanup.js'
import { sameParcelId } from './_lib/leadAddresses.js'
import { withRepairedLeadOwnership } from './_lib/leadOwnership.js'
import { flags } from './_lib/flags.js'
import {
  DATAVER_LEADS,
  getUserDataVersion,
  parseIfNoneMatch,
} from './_lib/dataVersion.js'
import { projectLeadsForList } from './_lib/leadListProjection.js'
import { paginateArray } from './_lib/pagination.js'
import { kv, kvAvailable } from './_lib/kvBootstrap.js'
import { beginIdempotent, finishIdempotent } from './_lib/idempotency.js'
import { planStatusAutoTasks } from './_lib/statusAutoTasks.js'
import { createTasksFromAutoTaskPlan } from './_lib/createStatusAutoTasks.js'

/**
 * User-scoped leads CRM with team sharing v2. Firebase Bearer auth.
 */

const ACTIVITY_TYPES = new Set(['call', 'text', 'email', 'note', 'status', 'deal', 'photo', 'report', 'form'])
const MAX_LEAD_ACTIVITY = 200

function normalizeActivityEntry(entry, user, now) {
  if (!entry || typeof entry !== 'object') {
    throw new Error('activity entry is required')
  }
  const type = String(entry.type || '').trim()
  if (!ACTIVITY_TYPES.has(type)) {
    throw new Error(`Invalid activity type: ${type}`)
  }
  const summary = String(entry.summary || '').trim()
  if (!summary) throw new Error('activity summary is required')
  const byEmail = String(user?.email || entry.byEmail || '').trim().toLowerCase() || null
  // Prefer an explicit display name; do not persist actorLabel's email local-part fallback.
  const byName = String(user?.displayName || entry.byName || '').trim().slice(0, 120) || null
  return {
    id: entry.id || `act_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    type,
    at: entry.at || now,
    summary: summary.slice(0, 500),
    meta: entry.meta && typeof entry.meta === 'object' ? entry.meta : {},
    // Always attribute to the authenticated user making the write.
    byUid: user.uid,
    ...(byEmail ? { byEmail } : {}),
    ...(byName ? { byName } : {}),
  }
}

async function applyLeadStatusAutoTasks({ lead, existing, user, ctx, statusRegistry }) {
  const prevStatus = existing ? existing.status : null
  const plan = planStatusAutoTasks({
    prevStatus,
    nextStatus: lead.status,
    statusRegistry,
    firedStatusIds: lead.autoTaskFiredStatusIds || existing?.autoTaskFiredStatusIds || [],
  })
  const nextFired = plan.nextFiredStatusIds
  const firedChanged = JSON.stringify(nextFired) !== JSON.stringify(lead.autoTaskFiredStatusIds || [])
  if (firedChanged) {
    lead.autoTaskFiredStatusIds = nextFired
  }
  if (plan.shouldFire) {
    await createTasksFromAutoTaskPlan({
      plan,
      user,
      teamId: lead.teamId || ctx?.team?.id || null,
      leadId: lead.id,
      parcelId: lead.parcelId || null,
    })
  }
  return lead
}

function leadSharingPatchChanges(existing, body) {
  if (body.visibility !== undefined && body.visibility !== (existing.visibility || 'private')) {
    return true
  }
  if (body.sharedMemberUids !== undefined) {
    const next = JSON.stringify([...(body.sharedMemberUids || [])].sort())
    const prev = JSON.stringify([...(existing.sharedMemberUids || [])].sort())
    if (next !== prev) return true
  }
  if (body.teamShares !== undefined) {
    const next = JSON.stringify([...(body.teamShares || [])].sort())
    const prev = JSON.stringify([...(existing.teamShares || [])].sort())
    if (next !== prev) return true
  }
  if (body.sharedWith !== undefined) {
    const next = JSON.stringify(body.sharedWith || [])
    const prev = JSON.stringify(existing.sharedWith || [])
    if (next !== prev) return true
  }
  return false
}

function leadDisplayFieldsChanged(existing, lead) {
  return existing.firstName !== lead.firstName
    || existing.lastName !== lead.lastName
    || existing.address !== lead.address
}

async function logLeadActivity(type, lead, user, summary, { audience, delta = 1, summaryContext = null } = {}) {
  const teamIds = teamIdsFromResource(lead)
  if (teamIds.length === 0) return
  const label = actorLabel(user)
  const leadName = leadDisplayName(lead)
  await logTeamActivity({
    teamIds,
    actor: user,
    type,
    summary,
    entity: { kind: 'lead', leadId: lead.id, leadName },
    nav: { type: 'lead', leadId: lead.id },
    audience: audience || activityAudienceForResource(lead),
    delta,
    summaryContext: summaryContext || { label, leadName, count: delta },
  })
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-None-Match, Idempotency-Key')

  if (req.method === 'OPTIONS') return res.status(200).end()

  const { user } = await authenticate(req)

  if (!user) {
    return res.status(401).json({ error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
  }

  const { method, body = {} } = req
  const query = req.query || {}

  try {
    if (method === 'GET' && flags.VERSIONED_POLL()) {
      const clientVer = parseIfNoneMatch(req)
      const serverVer = await getUserDataVersion(DATAVER_LEADS, user.uid)
      if (clientVer && clientVer === serverVer) {
        res.setHeader('ETag', `"${serverVer}"`)
        return res.status(304).end()
      }
    }

    const [allTeams, userAppSettings] = await Promise.all([
      getAllTeams(),
      loadUserAppSettings(user.uid),
    ])
    const ctx = buildAccessContext(allTeams, user)
    const allowedStatusIds = resolveAllowedLeadStatusIds(ctx, userAppSettings)
    const leadFieldDefs = resolveLeadCustomFieldDefs(ctx, userAppSettings)
    const leadStatusRegistry = resolveLeadStatusRegistry(ctx, userAppSettings)

    if (method === 'GET') {
      const leads = await getLeadsForUser(user, ctx)
      const singleLeadId = String(query.leadId || '').trim()
      if (singleLeadId) {
        const lead = leads.find((l) => l.id === singleLeadId)
        if (!lead) return res.status(404).json({ error: 'Lead not found' })
        if (flags.VERSIONED_POLL()) {
          const serverVer = await getUserDataVersion(DATAVER_LEADS, user.uid)
          res.setHeader('ETag', `"${serverVer}"`)
        }
        return res.status(200).json({ lead })
      }

      const useListView = flags.LEADS_LIST_VIEW() && query.view === 'list'
      const payload = useListView ? projectLeadsForList(leads) : leads

      if (kvAvailable && kv) {
        const tagMeta = collectTagMetaFromEntities(leads)
        await hydrateUserRegistryFromTagMeta(kv, user.uid, 'leads', tagMeta)
      }
      if (flags.VERSIONED_POLL()) {
        const serverVer = await getUserDataVersion(DATAVER_LEADS, user.uid)
        res.setHeader('ETag', `"${serverVer}"`)
      }
      // Opt-in cursor pagination (?limit=&cursor=) — full array without limit.
      const page = paginateArray(payload, query)
      if (page.paginated) {
        return res.status(200).json({ leads: page.items, nextCursor: page.nextCursor })
      }
      return res.status(200).json({ leads: payload })
    }

    if (method === 'POST') {
      const idem = await beginIdempotent(req, res, 'leads')
      if (idem.replay) return
      const tagRegistry = (body.tagIds !== undefined || body.tagMeta !== undefined)
        ? await loadTagRegistry(kv, user.uid)
        : null
      let lead
      try {
        lead = normalizeLeadInput(body, user, null, ctx, tagRegistry, allowedStatusIds, leadFieldDefs)
        lead = await applyLeadStatusAutoTasks({
          lead,
          existing: null,
          user,
          ctx,
          statusRegistry: leadStatusRegistry,
        })
      } catch (e) {
        return res.status(400).json({ error: e.message })
      }

      const all = await getAllLeads({ fresh: true })
      if (lead.parcelId && all.some((l) => sameParcelId(l.parcelId, lead.parcelId))) {
        const conflict = all.find((l) => sameParcelId(l.parcelId, lead.parcelId))
        const canSee = conflict && getResourceAccess(conflict, user, ctx) !== null
        if (canSee || conflict?.ownerId === user.uid) {
          return res.status(409).json({ error: 'A lead already exists for this parcel' })
        }
      }

      await mutateLeads((current) => [...current, lead], {
        changedResources: [{ resource: lead }],
      })

      if (lead.tagMeta?.length) {
        await syncTagMetaToCollaborators(kv, {
          resource: lead,
          type: 'leads',
          tagMeta: lead.tagMeta,
          actorUid: user.uid,
          ctx,
        })
        await adoptTagMetaIntoUserRegistry(kv, user.uid, 'leads', lead.tagMeta)
      }

      const label = actorLabel(user)
      const name = leadDisplayName(lead)
      await logLeadActivity('lead.created', lead, user, `${label} created lead ${name}`, {
        summaryContext: { label, leadName: name, count: 1 },
      })

      const createdBody = { lead }
      await finishIdempotent(idem.key, 201, createdBody)
      return res.status(201).json(createdBody)
    }

    if (method === 'PATCH') {
      const { leadId, action } = body
      if (!leadId) return res.status(400).json({ error: 'leadId is required' })
      const idem = await beginIdempotent(req, res, 'leads')
      if (idem.replay) return

      const all = await getAllLeads({ fresh: true })
      const idx = all.findIndex((l) => l.id === leadId)
      let existing = idx >= 0 ? all[idx] : null
      if (flags.LEADS_SHARDED() !== 'off') {
        const { findLeadById } = await import('./_lib/leadRepo.js')
        const found = await findLeadById(user, ctx, leadId)
        if (found.lead) existing = found.lead
      }
      if (!existing) return res.status(404).json({ error: 'Lead not found' })

      const access = getResourceAccess(existing, user, ctx)
      if (!canEdit(access)) {
        return res.status(403).json({ error: 'No access to edit this lead' })
      }

      if (action === 'append-activity') {
        const now = new Date().toISOString()
        let entry
        try {
          entry = normalizeActivityEntry(body.entry, user, now)
        } catch (e) {
          return res.status(400).json({ error: e.message })
        }
        const activities = [...(existing.activity || []), entry]
        const lead = {
          ...existing,
          activity: activities.length > MAX_LEAD_ACTIVITY
            ? activities.slice(-MAX_LEAD_ACTIVITY)
            : activities,
          updatedAt: now,
        }
        await mutateLeads((current) => {
          const at = current.findIndex((l) => l.id === leadId)
          if (at === -1) return undefined
          const next = [...current]
          next[at] = lead
          return next
        }, { changedResources: [{ resource: lead, prevResource: existing }] })
        return res.status(200).json({ lead })
      }

      if (leadSharingPatchChanges(existing, body) && !canChangeVisibility(access)) {
        return res.status(403).json({ error: 'Only the lead owner can change sharing' })
      }

      const tagRegistry = (body.tagIds !== undefined || body.tagMeta !== undefined)
        ? await loadTagRegistry(kv, user.uid)
        : null
      let lead
      try {
        lead = normalizeLeadInput(body, user, existing, ctx, tagRegistry, allowedStatusIds, leadFieldDefs)
        lead = await applyLeadStatusAutoTasks({
          lead,
          existing,
          user,
          ctx,
          statusRegistry: leadStatusRegistry,
        })
      } catch (e) {
        return res.status(400).json({ error: e.message })
      }

      if (!canChangeVisibility(access)) {
        lead.teamId = existing.teamId
        lead.visibility = existing.visibility
        lead.sharedMemberUids = existing.sharedMemberUids || []
        lead.teamShares = existing.teamShares || []
        lead.sharedWith = existing.sharedWith || []
      }

      if (lead.parcelId && all.some((l, i) => i !== idx && sameParcelId(l.parcelId, lead.parcelId))) {
        const conflict = all.find((l, i) => i !== idx && sameParcelId(l.parcelId, lead.parcelId))
        if (conflict && (getResourceAccess(conflict, user, ctx) !== null || conflict.ownerId === user.uid)) {
          return res.status(409).json({ error: 'A lead already exists for this parcel' })
        }
      }

      const visibilityChanged =
        lead.visibility !== existing.visibility ||
        JSON.stringify(lead.sharedMemberUids || []) !== JSON.stringify(existing.sharedMemberUids || [])

      await mutateLeads((current) => {
        const at = current.findIndex((l) => l.id === leadId)
        if (at === -1) return undefined
        const next = [...current]
        next[at] = lead
        return next
      }, { changedResources: [{ resource: lead, prevResource: existing }] })

      if (body.tagIds !== undefined || body.tagMeta !== undefined) {
        await syncTagMetaToCollaborators(kv, {
          resource: lead,
          type: 'leads',
          tagMeta: lead.tagMeta,
          actorUid: user.uid,
          ctx,
        })
        await adoptTagMetaIntoUserRegistry(kv, user.uid, 'leads', lead.tagMeta)
      }

      if (visibilityChanged && lead.tagMeta?.length) {
        await syncTagMetaToCollaborators(kv, {
          resource: lead,
          type: 'leads',
          tagMeta: lead.tagMeta,
          actorUid: user.uid,
          ctx,
        })
      }

      const label = actorLabel(user)
      const name = leadDisplayName(lead)
      const statusChanged = body.status !== undefined && lead.status !== existing.status
      const displayFieldsChanged = leadDisplayFieldsChanged(existing, lead)
      if (visibilityChanged) {
        await logLeadActivity('lead.shared', lead, user, `${label} updated sharing on lead ${name}`)
      } else if (statusChanged || displayFieldsChanged) {
        await logLeadActivity('lead.updated', lead, user, `${label} updated lead ${name}`, {
          summaryContext: { label, leadName: name, count: 1 },
        })
      }

      const patchedBody = { lead }
      await finishIdempotent(idem.key, 200, patchedBody)
      return res.status(200).json(patchedBody)
    }

    if (method === 'DELETE') {
      const { leadId } = body
      if (!leadId) return res.status(400).json({ error: 'leadId is required' })
      const idem = await beginIdempotent(req, res, 'leads')
      if (idem.replay) return

      const all = await getAllLeads({ fresh: true })
      let idx = all.findIndex((l) => l.id === leadId)
      let candidate = idx >= 0 ? all[idx] : null

      // Sharded reads can still surface a lead after monolith delete when the
      // owner shard was not pruned — resolve from shards so the user can finish cleanup.
      if (!candidate && flags.LEADS_SHARDED() !== 'off') {
        const { findLeadById } = await import('./_lib/leadRepo.js')
        const found = await findLeadById(user, ctx, leadId)
        candidate = found.lead
      }

      if (!candidate) return res.status(404).json({ error: 'Lead not found' })
      candidate = withRepairedLeadOwnership(candidate, user)
      const access = getResourceAccess(candidate, user, ctx)
      if (!canDelete(access)) {
        return res.status(403).json({ error: 'Only the lead owner can delete this lead' })
      }

      const removed = candidate
      await deleteLeadContentFromStorage(removed)
      await deleteLeadFromStore(leadId, { knownLead: candidate })
      try {
        const { cascadeDeleteLeadDocuments } = await import('./_lib/leadDocumentCascade.js')
        await cascadeDeleteLeadDocuments(removed.id)
      } catch (e) {
        console.warn('lead document cascade', e.message)
      }
      try {
        const { revokeResourceShareInvites } = await import('./_lib/resourceShareInvites.js')
        await revokeResourceShareInvites({ resourceType: 'lead', resourceId: removed.id })
      } catch (e) {
        console.warn('revoke lead share links', e.message)
      }

      const label = actorLabel(user)
      const name = leadDisplayName(removed)
      await logLeadActivity('lead.deleted', removed, user, `${label} deleted lead ${name}`)

      const deletedBody = { message: 'Lead deleted' }
      await finishIdempotent(idem.key, 200, deletedBody)
      return res.status(200).json(deletedBody)
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    if (isKvLockUnavailable(err)) return respondKvLockUnavailable(res, err)
    console.error('leads API error', err)
    return res.status(500).json({ error: 'Internal server error', message: err.message })
  }
}
