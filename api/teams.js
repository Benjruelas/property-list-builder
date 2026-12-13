/**
 * Vercel Serverless Function - Teams v2
 *
 * GET    -> teams + membership + pendingInvites for user
 * POST   -> create team (admin, team pipe, settings)
 * PATCH  -> invite-member | accept-invite | decline-invite | promote-admin |
 *           demote-admin | update-settings | update-member-features | rename | remove-member | transfer-owner
 * DELETE -> delete team (admin only)
 */

import { authenticate } from './_lib/auth.js'
import { normalizeEmailBranding } from './_lib/senderBranding.js'
import {
  toPublicGoogleBusinessProfile,
  clearPersonalGbpIfAny,
} from './_lib/googleBusinessProfile.js'
import {
  getAllTeams,
  saveAllTeams,
  loadTeamsForUser,
  lookupFirebaseUidByEmail,
  addTeamMemberAtomic,
  DEFAULT_SEAT_LIMIT,
} from './_lib/teams.js'
import { isTeamAdmin, getTeamMemberRole, userHasTeamMembership } from './_lib/access.js'
import { isKvLockUnavailable, respondKvLockUnavailable } from './_lib/kvLockErrors.js'
import {
  createInvite,
  findInviteById,
  updateInviteStatus,
  getInvitesForEmail,
  getInvitesForTeam,
  cancelInvitesForTeamEmail,
} from './_lib/teamInvites.js'
import { createTeamPipeline } from './_lib/teamPipeline.js'
import { mutateLeads } from './_lib/leadStore.js'
import { mutatePipelines } from './_lib/pipelineStoreFull.js'
import {
  normalizeMemberFeatures,
  resolveMemberFeatures,
  isTeamAdminMember,
} from './_lib/teamFeatures.js'
import { normalizeLeadStatuses } from './_lib/leadStatuses.js'
import { DEFAULT_DEAL_STATUSES, normalizeDealStatuses } from './_lib/dealStatuses.js'
import { normalizeCustomFieldDefs } from './_lib/customFields.js'
import { resolveMemberDisplayName } from './_lib/memberDisplayName.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

let kv = null
let kvAvailable = false

if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
  try {
    const kvModule = await import('@vercel/kv')
    kv = kvModule.kv
    kvAvailable = true
  } catch {
    kvAvailable = false
  }
} else if (process.env.REDIS_URL) {
  try {
    const { createClient } = await import('redis')
    kv = createClient({ url: process.env.REDIS_URL })
    await kv.connect()
    kvAvailable = true
  } catch {
    kvAvailable = false
  }
}

async function stripTeamIdFromAllResources(teamId) {
  if (!kvAvailable || !kv) return

  await mutateLeads((arr) => {
    let changed = false
    for (const r of arr) {
      if (Array.isArray(r.teamShares) && r.teamShares.includes(teamId)) {
        r.teamShares = r.teamShares.filter((id) => id !== teamId)
        changed = true
      }
      if (r.teamId === teamId && r.visibility === 'team') {
        r.visibility = 'private'
        r.teamId = null
        changed = true
      }
    }
    return changed ? [...arr] : undefined
  })

  await mutatePipelines((arr) => {
    let changed = false
    for (const r of arr) {
      if (Array.isArray(r.teamShares) && r.teamShares.includes(teamId)) {
        r.teamShares = r.teamShares.filter((id) => id !== teamId)
        changed = true
      }
      if (r.teamId === teamId && r.visibility === 'team') {
        r.visibility = 'private'
        r.teamId = null
        changed = true
      }
    }
    return changed ? [...arr] : undefined
  })

  for (const key of ['user_lists', 'user_paths', 'user_form_templates']) {
    try {
      const d = await kv.get(key)
      const rows = typeof d === 'string' ? (d ? JSON.parse(d) : []) : d
      const arr = Array.isArray(rows) ? rows : []
      let changed = false
      for (const r of arr) {
        if (Array.isArray(r.teamShares) && r.teamShares.includes(teamId)) {
          r.teamShares = r.teamShares.filter((id) => id !== teamId)
          changed = true
        }
        if (r.teamId === teamId && r.visibility === 'team') {
          r.visibility = 'private'
          r.teamId = null
          changed = true
        }
      }
      if (changed) {
        await kv.set(key, arr).catch(() => kv.set(key, JSON.stringify(arr)))
      }
    } catch (e) {
      console.warn(`strip teamId from ${key} failed`, e.message)
    }
  }
}

async function readMemberProfileName(uid) {
  if (!uid || !kvAvailable || !kv) return ''
  try {
    const data = await kv.get(`user_data_${uid}`)
    const blob = typeof data === 'string' ? JSON.parse(data) : data
    return String(blob?.appSettings?.profile?.displayName || '').trim()
  } catch {
    return ''
  }
}

async function readMemberAuthName(uid) {
  if (!uid) return ''
  const configured = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
    || (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY)
  if (!configured) return ''
  try {
    const { getFirebaseAdminAuth } = await import('./_lib/firebaseAdmin.js')
    const auth = await getFirebaseAdminAuth()
    const user = await auth.getUser(uid)
    return String(user?.displayName || '').trim()
  } catch {
    return ''
  }
}

function normalizeMember(m, team) {
  const role = m.role === 'owner' ? 'admin' : (m.role === 'admin' ? 'admin' : 'member')
  const base = {
    uid: m.uid,
    email: m.email,
    displayName: String(m.displayName || '').trim(),
    role,
    joinedAt: m.joinedAt || m.addedAt,
    addedBy: m.addedBy,
  }
  if (team && role === 'member') {
    base.features = resolveMemberFeatures(m, team, m.uid)
  }
  return base
}

async function normalizeTeamForWire(team, viewerUid, nameCache = new Map()) {
  const members = await Promise.all((team.members || []).map(async (m) => {
    const displayName = await resolveMemberDisplayName(m, {
      readProfile: readMemberProfileName,
      readAuthName: readMemberAuthName,
      cache: nameCache,
    })
    return normalizeMember({ ...m, displayName }, team)
  }))
  return {
    id: team.id,
    name: team.name,
    ownerId: team.ownerId,
    ownerEmail: team.ownerEmail,
    members,
    plan: team.plan || 'pro',
    seatLimit: team.seatLimit || DEFAULT_SEAT_LIMIT,
    allowExternalSharing: team.allowExternalSharing === true,
    membersCanSeeDealAmounts: team.membersCanSeeDealAmounts !== false,
    emailBranding: normalizeEmailBranding(team.emailBranding || {}),
    googleBusinessProfile: toPublicGoogleBusinessProfile(team.googleBusinessProfile),
    leadStatuses: team.leadStatuses?.length ? normalizeLeadStatuses(team.leadStatuses) : null,
    dealStatuses: team.dealStatuses?.length ? normalizeDealStatuses(team.dealStatuses) : null,
    leadCustomFields: team.leadCustomFields?.length
      ? normalizeCustomFieldDefs(team.leadCustomFields)
      : [],
    dealCustomFields: team.dealCustomFields?.length
      ? normalizeCustomFieldDefs(team.dealCustomFields)
      : [],
    teamPipelineId: team.teamPipelineId || null,
    createdAt: team.createdAt,
    updatedAt: team.updatedAt,
    viewerRole: viewerUid ? getTeamMemberRole(team, viewerUid) : null,
  }
}

function requireAdmin(team, user) {
  return isTeamAdmin(team, user.uid)
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') return res.status(200).end()

  const { user, allowDevBypass, idToken } = await authenticate(req)

  if (!user) {
    return sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
  }

  const { method, body = {} } = req

  try {
    if (method === 'GET') {
      const all = await getAllTeams()
      const nameCache = new Map()
      const teams = await Promise.all(
        loadTeamsForUser(all, user.uid).map((t) => normalizeTeamForWire(t, user.uid, nameCache)),
      )
      const membership = userHasTeamMembership(all, user.uid)
      const pendingInvites = await getInvitesForEmail(user.email)
      const memberRecord = membership
        ? (membership.members || []).find((m) => m.uid === user.uid)
        : null
      const memberRole = membership ? getTeamMemberRole(membership, user.uid) : null
      return sendJson(res, 200, {
        teams,
        membership: membership
          ? {
              teamId: membership.id,
              teamName: membership.name,
              role: memberRole,
              teamPipelineId: membership.teamPipelineId || null,
              allowExternalSharing: membership.allowExternalSharing === true,
              membersCanSeeDealAmounts: membership.membersCanSeeDealAmounts !== false,
              leadStatuses: membership.leadStatuses?.length
                ? normalizeLeadStatuses(membership.leadStatuses)
                : null,
              dealStatuses: membership.dealStatuses?.length
                ? normalizeDealStatuses(membership.dealStatuses)
                : null,
              leadCustomFields: membership.leadCustomFields?.length
                ? normalizeCustomFieldDefs(membership.leadCustomFields)
                : [],
              dealCustomFields: membership.dealCustomFields?.length
                ? normalizeCustomFieldDefs(membership.dealCustomFields)
                : [],
              features: resolveMemberFeatures(memberRecord, membership, user.uid),
            }
          : null,
        pendingInvites,
      })
    }

    if (method === 'POST') {
      const { name } = body
      const trimmed = (name || '').trim()
      if (!trimmed) return sendJson(res, 400, { error: 'Team name is required' })
      if (trimmed.length > 80) return sendJson(res, 400, { error: 'Team name is too long' })

      try {
        const { ensureTrialStarted } = await import('./_lib/billingStore.js')
        const { resolveEffectivePlan, planAllows } = await import('./_lib/billingPlans.js')
        const billing = await ensureTrialStarted(user.uid, user.email, {
          accountCreatedAt: user.createdAt || null,
        })
        const effective = resolveEffectivePlan(billing)
        if (!planAllows(effective.plan, 'teams')) {
          return sendJson(res, 403, {
            error: 'Teams require a Team or Business subscription. Manage your plan on knockscout.com.',
          })
        }
      } catch (e) {
        console.warn('teams create billing check', e.message)
      }

      const all = await getAllTeams()
      if (userHasTeamMembership(all, user.uid)) {
        return sendJson(res, 400, { error: 'You can only belong to one team. Leave your current team first.' })
      }

      const now = new Date().toISOString()
      const newTeam = {
        id: `team_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
        name: trimmed,
        ownerId: user.uid,
        ownerEmail: user.email,
        members: [
          {
            uid: user.uid,
            email: user.email,
            role: 'admin',
            joinedAt: now,
            addedBy: user.uid,
          },
        ],
        plan: 'pro',
        seatLimit: DEFAULT_SEAT_LIMIT,
        allowExternalSharing: false,
        membersCanSeeDealAmounts: true,
        leadStatuses: normalizeLeadStatuses(),
        dealStatuses: normalizeDealStatuses(DEFAULT_DEAL_STATUSES),
        leadCustomFields: [],
        dealCustomFields: [],
        teamPipelineId: null,
        createdAt: now,
        updatedAt: now,
      }

      if (kvAvailable && kv) {
        const pipe = await createTeamPipeline(kv, newTeam, user)
        if (pipe?.id) newTeam.teamPipelineId = pipe.id
      }

      all.push(newTeam)
      await saveAllTeams(all)
      try {
        await clearPersonalGbpIfAny(user.uid)
      } catch (e) {
        console.warn('clearPersonalGbpIfAny failed', e.message)
      }
      return sendJson(res, 201, { team: await normalizeTeamForWire(newTeam, user.uid) })
    }

    if (method === 'PATCH') {
      const { teamId, action, inviteId } = body
      if (!action) return sendJson(res, 400, { error: 'action is required' })

      const all = await getAllTeams()

      if (action === 'accept-invite') {
        const inv = inviteId
          ? await findInviteById(inviteId)
          : (await getInvitesForEmail(user.email)).find((i) => i.teamId === teamId)
        if (!inv || inv.status !== 'pending') {
          return sendJson(res, 404, { error: 'Invite not found or expired' })
        }
        if (inv.email !== (user.email || '').toLowerCase().trim()) {
          return sendJson(res, 403, { error: 'This invite is for a different email' })
        }
        if (userHasTeamMembership(all, user.uid)) {
          return sendJson(res, 400, { error: 'Leave your current team before accepting a new invite' })
        }
        const now = new Date().toISOString()
        const added = await addTeamMemberAtomic(inv.teamId, {
          uid: user.uid,
          email: user.email,
          role: 'member',
          joinedAt: now,
          addedBy: inv.invitedByUid,
        })
        if (!added.ok && added.code === 'not_found') {
          return sendJson(res, 404, { error: 'Team not found' })
        }
        if (!added.ok) {
          const seatLimit = added.seatLimit || DEFAULT_SEAT_LIMIT
          return sendJson(res, 400, { error: `Seat limit reached (${seatLimit})` })
        }
        const team = added.team
        await updateInviteStatus(inv.id, 'accepted')
        try {
          await clearPersonalGbpIfAny(user.uid)
        } catch (e) {
          console.warn('clearPersonalGbpIfAny failed', e.message)
        }
        return sendJson(res, 200, { team: await normalizeTeamForWire(team, user.uid) })
      }

      if (action === 'decline-invite') {
        const inv = inviteId
          ? await findInviteById(inviteId)
          : (await getInvitesForEmail(user.email)).find((i) => i.teamId === teamId)
        if (!inv) return sendJson(res, 404, { error: 'Invite not found' })
        if (inv.email !== (user.email || '').toLowerCase().trim()) {
          return sendJson(res, 403, { error: 'Not your invite' })
        }
        await updateInviteStatus(inv.id, 'declined')
        return sendJson(res, 200, { message: 'Invite declined' })
      }

      if (!teamId) return sendJson(res, 400, { error: 'teamId is required' })

      const idx = all.findIndex((t) => t.id === teamId)
      if (idx === -1) return sendJson(res, 404, { error: 'Team not found' })
      const team = all[idx]
      const isAdmin = requireAdmin(team, user)
      const selfMember = (team.members || []).find((m) => m.uid === user.uid)

      if (action === 'rename') {
        if (!isAdmin) return sendJson(res, 403, { error: 'Only admins can rename the team' })
        const newName = (body.name || '').trim()
        if (!newName) return sendJson(res, 400, { error: 'Name cannot be empty' })
        team.name = newName
        team.updatedAt = new Date().toISOString()
        all[idx] = team
        await saveAllTeams(all)
        return sendJson(res, 200, { team: await normalizeTeamForWire(team, user.uid) })
      }

      if (action === 'update-settings') {
        if (!isAdmin) return sendJson(res, 403, { error: 'Only admins can update team settings' })
        if (body.allowExternalSharing !== undefined) {
          team.allowExternalSharing = body.allowExternalSharing === true
        }
        if (body.membersCanSeeDealAmounts !== undefined) {
          team.membersCanSeeDealAmounts = body.membersCanSeeDealAmounts === true
        }
        if (body.emailBranding !== undefined) {
          team.emailBranding = normalizeEmailBranding(body.emailBranding)
        }
        if (body.leadStatuses !== undefined) {
          team.leadStatuses = normalizeLeadStatuses(body.leadStatuses)
        }
        if (body.dealStatuses !== undefined) {
          team.dealStatuses = normalizeDealStatuses(body.dealStatuses)
        }
        if (body.leadCustomFields !== undefined) {
          team.leadCustomFields = normalizeCustomFieldDefs(body.leadCustomFields)
        }
        if (body.dealCustomFields !== undefined) {
          team.dealCustomFields = normalizeCustomFieldDefs(body.dealCustomFields)
        }
        team.updatedAt = new Date().toISOString()
        all[idx] = team
        await saveAllTeams(all)
        const memberUids = new Set([team.ownerId, ...(team.members || []).map((member) => member.uid)])
        if (body.leadStatuses !== undefined) {
          const valid = new Set(team.leadStatuses.map((status) => status.id))
          const fallback = team.leadStatuses[0]?.id || 'new'
          await mutateLeads((rows) => rows.map((lead) =>
            (lead.teamId === team.id || memberUids.has(lead.ownerId)) && !valid.has(lead.status)
              ? { ...lead, status: fallback, statusUpdatedAt: new Date().toISOString() }
              : lead
          ))
        }
        if (body.dealStatuses !== undefined) {
          const valid = new Set(team.dealStatuses.map((status) => status.id))
          const fallback = team.dealStatuses[0]?.id || 'open'
          const columns = team.dealStatuses.map(({ id, label }) => ({ id, name: label }))
          await mutatePipelines((rows) => rows.map((pipeline) => {
            if (pipeline.teamId !== team.id &&
                !(pipeline.canonicalType === 'deals' && memberUids.has(pipeline.ownerId))) {
              return pipeline
            }
            return {
              ...pipeline,
              columns,
              deals: (pipeline.deals || []).map((deal) =>
                valid.has(deal.status)
                  ? deal
                  : { ...deal, status: fallback, statusEnteredAt: Date.now(), cumulativeTimeByStatus: {} }
              ),
              updatedAt: new Date().toISOString(),
            }
          }))
        }
        return sendJson(res, 200, { team: await normalizeTeamForWire(team, user.uid) })
      }

      if (action === 'update-member-features') {
        if (!isAdmin) return sendJson(res, 403, { error: 'Only admins can update member features' })
        const targetUid = body.uid
        if (!targetUid) return sendJson(res, 400, { error: 'uid is required' })
        const targetIdx = (team.members || []).findIndex((m) => m.uid === targetUid)
        if (targetIdx === -1) return sendJson(res, 404, { error: 'Member not found' })
        const target = team.members[targetIdx]
        if (isTeamAdminMember(target, team, targetUid)) {
          return sendJson(res, 400, { error: 'Admins always have full access' })
        }
        team.members[targetIdx] = {
          ...target,
          features: normalizeMemberFeatures(body.features),
        }
        team.updatedAt = new Date().toISOString()
        all[idx] = team
        await saveAllTeams(all)
        return sendJson(res, 200, { team: await normalizeTeamForWire(team, user.uid) })
      }

      if (action === 'invite-member' || action === 'add-member') {
        if (!isAdmin) return sendJson(res, 403, { error: 'Only admins can invite members' })
        const email = (body.email || '').toLowerCase().trim()
        if (!email || !email.includes('@')) {
          return sendJson(res, 400, { error: 'Valid email is required' })
        }
        if ((team.members || []).some((m) => (m.email || '').toLowerCase() === email)) {
          return sendJson(res, 400, { error: 'That user is already on the team' })
        }
        const resolved = await lookupFirebaseUidByEmail(email, { allowDevBypass, idToken })
        if (resolved) {
          const existingTeam = userHasTeamMembership(all, resolved.uid)
          if (existingTeam && existingTeam.id !== teamId) {
            return sendJson(res, 400, { error: 'User is already on another team' })
          }
        }
        const invite = await createInvite({
          teamId: team.id,
          teamName: team.name,
          email,
          invitedByUid: user.uid,
          invitedByEmail: user.email,
        })
        let emailSent = false
        try {
          const { sendTeamInviteEmail } = await import('./_lib/teamInviteEmail.js')
          const { resolvePublicAppOrigin } = await import('./_lib/publicLinks.js')
          const sent = await sendTeamInviteEmail({
            to: email,
            teamName: team.name,
            invitedByEmail: user.email,
            appOrigin: resolvePublicAppOrigin(req),
          })
          emailSent = sent.emailSent === true
        } catch (err) {
          console.error('team invite email failed', err?.message || err)
        }
        try {
          const { notifyTeamMemberAdded } = await import('./_lib/pushUtils.js')
          await notifyTeamMemberAdded(email, {
            teamName: team.name,
            teamId: team.id,
            actorEmail: user.email,
          })
        } catch {
          /* ignore */
        }
        const pending = await getInvitesForTeam(team.id)
        return sendJson(res, 200, {
          invite,
          pendingInvites: pending,
          team: await normalizeTeamForWire(team, user.uid),
          emailSent,
        })
      }

      if (action === 'promote-admin') {
        if (!isAdmin) return sendJson(res, 403, { error: 'Only admins can promote members' })
        const targetUid = body.uid
        if (!targetUid) return sendJson(res, 400, { error: 'uid is required' })
        team.members = (team.members || []).map((m) =>
          m.uid === targetUid ? { ...m, role: 'admin' } : m
        )
        team.updatedAt = new Date().toISOString()
        all[idx] = team
        await saveAllTeams(all)
        return sendJson(res, 200, { team: await normalizeTeamForWire(team, user.uid) })
      }

      if (action === 'demote-admin') {
        if (!isAdmin) return sendJson(res, 403, { error: 'Only admins can demote members' })
        const targetUid = body.uid
        if (targetUid === team.ownerId) {
          return sendJson(res, 400, { error: 'Cannot demote the team creator' })
        }
        if (targetUid === user.uid) {
          return sendJson(res, 400, { error: 'Cannot demote yourself' })
        }
        team.members = (team.members || []).map((m) =>
          m.uid === targetUid ? { ...m, role: 'member' } : m
        )
        team.updatedAt = new Date().toISOString()
        all[idx] = team
        await saveAllTeams(all)
        return sendJson(res, 200, { team: await normalizeTeamForWire(team, user.uid) })
      }

      if (action === 'remove-member') {
        const targetUid = body.uid
        if (!targetUid) return sendJson(res, 400, { error: 'uid is required' })
        const selfRemove = targetUid === user.uid
        if (!isAdmin && !selfRemove) {
          return sendJson(res, 403, { error: 'Only admins can remove other members' })
        }
        if (targetUid === team.ownerId) {
          return sendJson(res, 400, { error: 'Cannot remove the team creator' })
        }
        const removedMember = (team.members || []).find((m) => m.uid === targetUid)
        if (!removedMember) return sendJson(res, 404, { error: 'Member not found' })
        team.members = (team.members || []).filter((m) => m.uid !== targetUid)
        team.updatedAt = new Date().toISOString()
        all[idx] = team
        await saveAllTeams(all)
        if (removedMember?.email) {
          await cancelInvitesForTeamEmail(team.id, removedMember.email)
        }
        try {
          const { logTeamActivity, actorLabel } = await import('./_lib/activityLog.js')
          await logTeamActivity({
            teamIds: [team.id],
            actor: user,
            type: 'team.member_removed',
            summary: `${actorLabel(user)} removed ${removedMember?.email || 'a member'} from team "${team.name}"`,
            entity: { kind: 'team', teamId: team.id },
            nav: { type: 'team', teamId: team.id },
            audience: 'resource_viewers',
          })
        } catch {
          /* ignore */
        }
        return sendJson(res, 200, { team: await normalizeTeamForWire(team, user.uid) })
      }

      if (action === 'transfer-owner') {
        if (team.ownerId !== user.uid) {
          return sendJson(res, 403, { error: 'Only the team creator can transfer ownership' })
        }
        const toUid = body.toUid
        const target = (team.members || []).find((m) => m.uid === toUid)
        if (!target) return sendJson(res, 404, { error: 'Member not found' })
        team.ownerId = target.uid
        team.ownerEmail = target.email
        team.members = (team.members || []).map((m) => {
          if (m.uid === target.uid) return { ...m, role: 'admin' }
          return m
        })
        team.updatedAt = new Date().toISOString()
        all[idx] = team
        await saveAllTeams(all)
        return sendJson(res, 200, { team: await normalizeTeamForWire(team, user.uid) })
      }

      if (!selfMember && !isAdmin) {
        return sendJson(res, 403, { error: 'Not a team member' })
      }
      return sendJson(res, 400, { error: `Unknown action: ${action}` })
    }

    if (method === 'DELETE') {
      const { teamId } = body
      if (!teamId) return sendJson(res, 400, { error: 'teamId is required' })
      const all = await getAllTeams()
      const idx = all.findIndex((t) => t.id === teamId)
      if (idx === -1) return sendJson(res, 404, { error: 'Team not found' })
      const team = all[idx]
      if (!requireAdmin(team, user)) {
        return sendJson(res, 403, { error: 'Only admins can delete this team' })
      }
      await stripTeamIdFromAllResources(team.id)
      all.splice(idx, 1)
      await saveAllTeams(all)
      return sendJson(res, 200, { message: 'Team deleted' })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    if (isKvLockUnavailable(err)) return respondKvLockUnavailable(res, err)
    console.error('teams API error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
