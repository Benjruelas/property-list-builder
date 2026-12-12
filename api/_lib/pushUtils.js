/**
 * Push helpers: load subscriptions from KV, read notification prefs from user blob,
 * send via web-push and/or APNs, and record in-app inbox entries.
 */
import webpush from 'web-push'
import { appendInAppNotification } from './notificationStore.js'
import { buildNotificationCoalesceKey, buildNotificationContent } from './feedCoalesce.js'
import { fullTeamsIndex } from './teams.js'
import { isApnsConfigured, isApnsTokenGone, sendApnsNotification } from './apns.js'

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

let vapidConfigured = false
function ensureVapid() {
  if (vapidConfigured) return
  const pub = process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  const subject = process.env.VAPID_SUBJECT || 'mailto:notify@localhost'
  if (pub && priv) {
    webpush.setVapidDetails(subject, pub, priv)
    vapidConfigured = true
  }
}

async function getUserData(uid) {
  if (!kvAvailable || !kv) return null
  try {
    const data = await kv.get(`user_data_${uid}`)
    if (!data) return null
    return typeof data === 'string' ? JSON.parse(data) : data
  } catch {
    return null
  }
}

const SHARE_NOTIFICATION_KINDS = new Set(['listShared', 'pipelineShared', 'pathShared', 'itemShared'])

function normalizePrefs(prefs) {
  const d = {
    pushEnabled: false,
    itemShared: true,
    listShared: true,
    pipelineShared: true,
    pipelineLeadStage: true,
    pathShared: true,
    formSubmitted: true,
    teamAdded: true,
    skipTraceComplete: true,
    taskDeadline: true,
  }
  if (!prefs || typeof prefs !== 'object') return d
  return {
    pushEnabled: prefs.pushEnabled === true,
    itemShared: prefs.itemShared !== false,
    listShared: prefs.listShared !== false,
    pipelineShared: prefs.pipelineShared !== false,
    pipelineLeadStage: prefs.pipelineLeadStage !== false,
    pathShared: prefs.pathShared !== false,
    formSubmitted: prefs.formSubmitted !== false,
    teamAdded: prefs.teamAdded !== false,
    skipTraceComplete: prefs.skipTraceComplete !== false,
    taskDeadline: prefs.taskDeadline !== false,
  }
}

async function getNotificationPrefs(uid) {
  const data = await getUserData(uid)
  const n = data?.appSettings?.notifications
  return normalizePrefs(n)
}

async function getSubscriptionUid(email) {
  const e = (email || '').toLowerCase().trim()
  if (!e || !kvAvailable || !kv) return null
  try {
    return await kv.get(`push_by_email:${e}`)
  } catch {
    return null
  }
}

function subscriptionEndpointId(sub) {
  return sub?.endpoint ? String(sub.endpoint).slice(-48) : `sub_${Date.now()}`
}

function nativeEntryId(entry) {
  const platform = entry?.platform || 'ios'
  const token = String(entry?.token || '').replace(/\s/g, '')
  return `${platform}:${token.slice(-48) || Date.now()}`
}

/**
 * @returns {Promise<Array<{ kind: 'web', subscription: object } | { kind: 'native', platform: string, token: string }>>}
 */
async function getPushEndpoints(uid) {
  if (!kvAvailable || !kv || !uid) return []
  const endpoints = []
  try {
    const multi = await kv.get(`push_subs:${uid}`)
    const parsed = typeof multi === 'string' ? (multi ? JSON.parse(multi) : []) : multi
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (entry?.token && (entry.platform === 'ios' || entry.platform === 'android')) {
          endpoints.push({ kind: 'native', platform: entry.platform, token: entry.token })
          continue
        }
        const sub = entry?.subscription || entry
        if (sub?.endpoint) endpoints.push({ kind: 'web', subscription: sub })
      }
    }
    if (endpoints.length === 0) {
      const legacy = await kv.get(`push_sub:${uid}`)
      if (legacy) {
        const sub = typeof legacy === 'string' ? JSON.parse(legacy) : legacy
        if (sub?.endpoint) endpoints.push({ kind: 'web', subscription: sub })
      }
    }
  } catch {
    /* ignore */
  }
  return endpoints
}

async function persistPushEntries(uid, email, remaining) {
  if (!remaining.length) {
    await kv.del(`push_subs:${uid}`)
    await kv.del(`push_sub:${uid}`)
    if (email) await kv.del(`push_by_email:${email}`)
    await kv.del(`push_uid:${uid}`)
    return
  }
  const serialized = remaining.map((e) => {
    if (e.kind === 'native') {
      return {
        id: nativeEntryId(e),
        platform: e.platform,
        token: e.token,
        updatedAt: new Date().toISOString(),
      }
    }
    return {
      id: subscriptionEndpointId(e.subscription),
      platform: 'web',
      subscription: e.subscription,
      updatedAt: new Date().toISOString(),
    }
  })
  await kv.set(`push_subs:${uid}`, serialized).catch(() =>
    kv.set(`push_subs:${uid}`, JSON.stringify(serialized))
  )
}

/** @deprecated Prefer getPushEndpoints — kept for any external callers expecting web subs only. */
async function getPushSubscriptions(uid) {
  const endpoints = await getPushEndpoints(uid)
  return endpoints.filter((e) => e.kind === 'web').map((e) => e.subscription)
}

function shareAlertsEnabled(kind, prefs) {
  if (prefs.itemShared !== undefined) return prefs.itemShared !== false
  const legacy = {
    listShared: 'listShared',
    pipelineShared: 'pipelineShared',
    pathShared: 'pathShared',
    itemShared: 'itemShared',
  }
  const key = legacy[kind]
  return key ? prefs[key] !== false : true
}

function prefAllows(kind, prefs) {
  if (!prefs.pushEnabled) return false
  if (SHARE_NOTIFICATION_KINDS.has(kind)) return shareAlertsEnabled(kind, prefs)
  const map = {
    // Settings toggle is labeled "Deal stage changes"; keep legacy key for stored prefs.
    pipelineDealStage: 'pipelineLeadStage',
    pipelineLeadStage: 'pipelineLeadStage',
    formSubmitted: 'formSubmitted',
    teamAdded: 'teamAdded',
    taskDeadline: 'taskDeadline',
    taskAssigned: 'taskDeadline',
  }
  const key = map[kind]
  if (!key) return true
  return prefs[key] !== false
}

/**
 * @param {string} recipientEmail
 * @param {{ title: string, body: string, tag?: string, data?: object }} payload
 * @param {string} kind
 * @param {{ uid?: string, email?: string }} actor
 * @param {{ coalesceKey?: string|null, delta?: number }} [options]
 */
export async function sendWebPushToEmail(recipientEmail, payload, kind, actor = {}, options = {}) {
  ensureVapid()
  const e = (recipientEmail || '').toLowerCase().trim()
  if (!e) return
  const actorEmail = (actor.email || '').toLowerCase().trim()
  if (e === actorEmail) return

  const uid = await getSubscriptionUid(e)
  if (!uid) return

  const prefs = await getNotificationPrefs(uid)
  if (!prefAllows(kind, prefs)) return

  const coalesceKey = options.coalesceKey || buildNotificationCoalesceKey({
    type: kind,
    data: payload.data,
  }) || payload.tag || null
  const delta = options.delta ?? 1

  let coalesced = false
  if (!options.skipInbox) {
    const stored = await appendInAppNotification(uid, {
      type: kind,
      title: payload.title,
      body: payload.body,
      data: payload.data || {},
      coalesceKey,
      delta,
    })
    coalesced = stored.coalesced
  }

  if (coalesced) return

  const endpoints = await getPushEndpoints(uid)
  if (!endpoints.length) return

  const pushBody = {
    title: payload.title,
    body: payload.body,
    tag: coalesceKey || payload.tag || 'property-map',
    data: { type: kind, ...(payload.data || {}) },
  }
  const bodyJson = JSON.stringify(pushBody)

  const stillValid = []
  for (const endpoint of endpoints) {
    if (endpoint.kind === 'native') {
      if (endpoint.platform === 'ios' && isApnsConfigured()) {
        try {
          const result = await sendApnsNotification(endpoint.token, pushBody)
          if (isApnsTokenGone(result)) {
            /* drop */
          } else if (!result.ok) {
            console.warn('apns send failed', result.reason || result.status)
            stillValid.push(endpoint)
          } else {
            stillValid.push(endpoint)
          }
        } catch (err) {
          console.warn('apns send failed', err?.message || err)
          stillValid.push(endpoint)
        }
      } else {
        // Android FCM not wired yet — keep token for later.
        stillValid.push(endpoint)
      }
      continue
    }

    if (!vapidConfigured) {
      stillValid.push(endpoint)
      continue
    }
    try {
      await webpush.sendNotification(endpoint.subscription, bodyJson, {
        TTL: 60 * 60,
        urgency: 'normal',
      })
      stillValid.push(endpoint)
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        /* drop */
      } else {
        console.warn('web push send failed', err.message)
        stillValid.push(endpoint)
      }
    }
  }

  if (stillValid.length !== endpoints.length) {
    try {
      await persistPushEntries(uid, e, stillValid)
    } catch {
      /* ignore */
    }
  }
}

export function getTeamMemberEmails(team) {
  const emails = new Set()
  const ownerEmail = (team?.ownerEmail || '').toLowerCase().trim()
  if (ownerEmail) emails.add(ownerEmail)
  for (const m of team?.members || []) {
    const em = (m?.email || '').toLowerCase().trim()
    if (em) emails.add(em)
  }
  return [...emails]
}

function clip(text, max = 80) {
  const s = String(text ?? '').trim()
  return s ? s.slice(0, max) : ''
}

/** Join non-empty parts with a middot for lock-screen / inbox bodies. */
function joinParts(...parts) {
  return parts.map((p) => String(p || '').trim()).filter(Boolean).join(' · ')
}

/** Attribute the actor without looking like another resource name. */
function fromActor(actorEmail) {
  const who = clip(actorEmail, 36)
  return who ? `from ${who}` : ''
}

function shareKindForResourceType(resourceType) {
  if (resourceType === 'pipeline') return 'pipelineShared'
  if (resourceType === 'path') return 'pathShared'
  return 'listShared'
}

function shareTitleForResourceType(resourceType) {
  if (resourceType === 'pipeline') return 'Pipeline shared'
  if (resourceType === 'path') return 'Path shared'
  return 'List shared'
}

function teamShareTitleForResourceType(resourceType) {
  if (resourceType === 'pipeline') return 'Pipeline shared with team'
  if (resourceType === 'path') return 'Path shared with team'
  return 'List shared with team'
}

function quoteRespondTitle(action) {
  if (action === 'accept') return 'Quote accepted'
  if (action === 'decline') return 'Quote declined'
  if (action === 'request_change') return 'Edits requested'
  return 'Quote updated'
}

function shortWhen(iso) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

function shareNavData(resourceType, resourceId) {
  if (resourceType === 'pipeline') return { type: 'pipelineShared', pipelineId: resourceId }
  if (resourceType === 'path') return { type: 'pathShared', pathId: resourceId }
  return { type: 'listShared', listId: resourceId }
}

export function memberEmailsForUids(team, uids, excludeUid) {
  const wanted = new Set(uids || [])
  const emails = []
  const seen = new Set()
  if (team?.ownerId && wanted.has(team.ownerId) && team.ownerId !== excludeUid) {
    const em = (team.ownerEmail || '').toLowerCase().trim()
    if (em && !seen.has(em)) {
      seen.add(em)
      emails.push(em)
    }
  }
  for (const m of team?.members || []) {
    if (!m?.uid || !wanted.has(m.uid) || m.uid === excludeUid) continue
    const em = (m.email || '').toLowerCase().trim()
    if (em && !seen.has(em)) {
      seen.add(em)
      emails.push(em)
    }
  }
  return emails
}

/** Notify teammates when added via sharedMemberUids (ResourceSharePicker). */
export async function notifyNewMemberShares(newMemberUids, team, { resourceType, resourceName, resourceId, actorEmail, actorUid }) {
  const emails = memberEmailsForUids(team, newMemberUids, actorUid)
  const kind = shareKindForResourceType(resourceType)
  const data = shareNavData(resourceType, resourceId)
  const title = shareTitleForResourceType(resourceType)
  const body = joinParts(clip(resourceName) || 'Untitled', fromActor(actorEmail))
  for (const email of emails) {
    await sendWebPushToEmail(
      email,
      {
        title,
        body,
        tag: `member-share-${resourceType}-${resourceId}-${email}`,
        data,
      },
      kind,
      { email: actorEmail }
    )
  }
}

export async function notifyTeamResourceShare(newTeamIds, teamsIndex, { resourceType, resourceName, resourceId, actorEmail }) {
  const kind = shareKindForResourceType(resourceType)
  const title = teamShareTitleForResourceType(resourceType)
  for (const tid of newTeamIds || []) {
    const team = teamsIndex[tid]
    if (!team) continue
    const data = { ...shareNavData(resourceType, resourceId), teamId: tid }
    const body = joinParts(
      clip(resourceName) || 'Untitled',
      clip(team.name, 40),
      fromActor(actorEmail),
    )
    for (const email of getTeamMemberEmails(team)) {
      await sendWebPushToEmail(
        email,
        {
          title,
          body,
          tag: `team-share-${resourceType}-${resourceId}-${tid}`,
          data,
        },
        kind,
        { email: actorEmail }
      )
    }
  }
}

export async function notifyNewListShares(newEmails, { listName, listId, actorEmail }) {
  const body = joinParts(clip(listName) || 'Untitled list', fromActor(actorEmail))
  for (const email of newEmails) {
    await sendWebPushToEmail(
      email,
      {
        title: 'List shared',
        body,
        tag: `list-share-${listId || Date.now()}`,
        data: { type: 'listShared', listId },
      },
      'listShared',
      { email: actorEmail }
    )
  }
}

export async function notifyNewPipelineShares(newEmails, { pipelineTitle, pipelineId, actorEmail }) {
  const body = joinParts(clip(pipelineTitle) || 'Untitled pipeline', fromActor(actorEmail))
  for (const email of newEmails) {
    await sendWebPushToEmail(
      email,
      {
        title: 'Pipeline shared',
        body,
        tag: `pipe-share-${pipelineId || Date.now()}`,
        data: { type: 'pipelineShared', pipelineId },
      },
      'pipelineShared',
      { email: actorEmail }
    )
  }
}

export async function notifyNewPathShares(newEmails, { pathName, pathId, actorEmail }) {
  const body = joinParts(clip(pathName) || 'Untitled path', fromActor(actorEmail))
  for (const email of newEmails) {
    await sendWebPushToEmail(
      email,
      {
        title: 'Path shared',
        body,
        tag: `path-share-${pathId || Date.now()}`,
        data: { type: 'pathShared', pathId },
      },
      'pathShared',
      { email: actorEmail }
    )
  }
}

export async function notifyFormSubmitted(ownerEmail, { formName, submitterEmail, templateId, inviteId, submissionId, pdfKey }) {
  const body = joinParts(clip(formName) || 'Untitled form', clip(submitterEmail, 40))
  await sendWebPushToEmail(
    ownerEmail,
    {
      title: 'Form submitted',
      body,
      tag: `form-submit-${inviteId || templateId || Date.now()}`,
      data: { type: 'formSubmitted', templateId, inviteId, submissionId, pdfKey },
    },
    'formSubmitted',
    { email: submitterEmail }
  )
}

export async function notifyFormViewed(ownerEmail, { formName, viewerEmail, templateId, inviteId }) {
  const body = joinParts(clip(formName) || 'Untitled form', clip(viewerEmail, 40))
  await sendWebPushToEmail(
    ownerEmail,
    {
      title: 'Form viewed',
      body,
      tag: `form-view-${inviteId || templateId || Date.now()}`,
      data: { type: 'formViewed', templateId, inviteId },
    },
    'formSubmitted',
    { email: viewerEmail }
  )
}

export async function notifyTeamMemberAdded(memberEmail, { teamName, teamId, actorEmail }) {
  await sendWebPushToEmail(
    memberEmail,
    {
      title: 'Added to team',
      body: joinParts(clip(teamName) || 'Untitled team', fromActor(actorEmail)),
      tag: `team-add-${teamId || Date.now()}`,
      data: { type: 'teamAdded', teamId },
    },
    'teamAdded',
    { email: actorEmail }
  )
}

function columnName(columns, statusId) {
  if (!Array.isArray(columns)) return 'stage'
  const c = columns.find((x) => x.id === statusId)
  return c?.name || 'stage'
}

function leadLabel(lead) {
  const a = lead?.address || lead?.leadAddress || lead?.properties?.SITUS_ADDR || ''
  const o = lead?.owner || lead?.leadName || lead?.properties?.OWNER_NAME || ''
  return (a || o || 'Lead').slice(0, 80)
}

function dealLabel(deal) {
  return leadLabel(deal)
}

export function diffDealStatusChanges(oldDeals, newDeals) {
  const oldById = new Map()
  for (const d of oldDeals || []) {
    if (d?.id) oldById.set(d.id, d.status)
  }
  const changes = []
  for (const nd of newDeals || []) {
    if (!nd?.id) continue
    const prev = oldById.get(nd.id)
    if (prev !== undefined && prev !== nd.status) {
      changes.push({ deal: nd, oldStatus: prev, newStatus: nd.status })
    }
  }
  return changes
}

export function dealStageRecipientEmails({
  ownerEmail,
  sharedWith,
  sharedMemberUids,
  visibility,
  teamId,
  teamsIndex = {},
  actorEmail,
  actorUid,
} = {}) {
  const recipients = new Set()
  const o = (ownerEmail || '').toLowerCase().trim()
  if (o) recipients.add(o)
  for (const s of sharedWith || []) {
    const t = (s || '').toLowerCase().trim()
    if (t) recipients.add(t)
  }

  const team = teamId ? teamsIndex[teamId] : null
  const vis = visibility || (Array.isArray(sharedMemberUids) && sharedMemberUids.length ? 'members' : null)

  if (vis === 'team' && team) {
    for (const email of getTeamMemberEmails(team)) recipients.add(email)
  } else if (vis === 'members' && team && Array.isArray(sharedMemberUids) && sharedMemberUids.length) {
    for (const email of memberEmailsForUids(team, sharedMemberUids, actorUid)) {
      recipients.add(email)
    }
  }

  const actor = (actorEmail || '').toLowerCase().trim()
  if (actor) recipients.delete(actor)
  return [...recipients]
}

export async function notifyPipelineDealStatusChanges(
  changes,
  {
    pipelineTitle,
    pipelineId,
    columns,
    ownerEmail,
    sharedWith,
    sharedMemberUids,
    visibility,
    teamId,
    teamsIndex,
    actorEmail,
    actorUid,
  }
) {
  if (!changes?.length) return
  const recipients = dealStageRecipientEmails({
    ownerEmail,
    sharedWith,
    sharedMemberUids,
    visibility,
    teamId,
    teamsIndex,
    actorEmail,
    actorUid,
  })

  const count = changes.length
  const coalesceKey = buildNotificationCoalesceKey({
    type: 'pipelineDealStage',
    data: { pipelineId },
  })
  const sample = changes[0]
  const sampleBody = (() => {
    const to = columnName(columns, sample.newStatus)
    const label = dealLabel(sample.deal)
    const core = label ? `${label} \u2192 ${to}` : to
    return joinParts(core, clip(pipelineTitle, 40))
  })()
  const content = buildNotificationContent('pipelineDealStage', {
    count,
    pipelineTitle,
    body: sampleBody,
  })

  for (const email of recipients) {
    await sendWebPushToEmail(
      email,
      {
        title: content.title,
        body: content.body,
        tag: coalesceKey || `pipeline-deals-${pipelineId}`,
        data: {
          type: 'pipelineDealStage',
          pipelineId,
          pipelineTitle,
          count,
          newStatus: count === 1 ? sample.newStatus : undefined,
          dealId: count === 1 ? sample.deal?.id : undefined,
        },
      },
      'pipelineDealStage',
      { email: actorEmail },
      { coalesceKey, delta: count }
    )
  }
}

export async function notifyPipelineLeadStatusChanges(
  changes,
  { pipelineTitle, pipelineId, columns, ownerEmail, sharedWith, actorEmail }
) {
  const recipients = new Set()
  const o = (ownerEmail || '').toLowerCase().trim()
  if (o) recipients.add(o)
  for (const s of sharedWith || []) {
    const t = (s || '').toLowerCase().trim()
    if (t) recipients.add(t)
  }
  const actor = (actorEmail || '').toLowerCase().trim()
  recipients.delete(actor)

  for (const { lead, newStatus } of changes) {
    const to = columnName(columns, newStatus)
    const label = leadLabel(lead)
    const core = label ? `${label} \u2192 ${to}` : to
    const body = joinParts(core, clip(pipelineTitle, 40))
    for (const email of recipients) {
      await sendWebPushToEmail(
        email,
        {
          title: 'Lead moved',
          body,
          tag: `lead-${lead.id}-${newStatus}`,
          data: { type: 'pipelineLeadStage', pipelineId, leadId: lead.id, newStatus },
        },
        'pipelineLeadStage',
        { email: actorEmail }
      )
    }
  }
}

export function diffLeadStatusChanges(oldLeads, newLeads) {
  const oldById = new Map()
  for (const l of oldLeads || []) {
    if (l?.id) oldById.set(l.id, l.status)
  }
  const changes = []
  for (const nl of newLeads || []) {
    if (!nl?.id) continue
    const prev = oldById.get(nl.id)
    if (prev !== undefined && prev !== nl.status) {
      changes.push({ lead: nl, oldStatus: prev, newStatus: nl.status })
    }
  }
  return changes
}

export async function notifyQuoteSent(ownerEmail, { quoteTitle, recipientEmail, quoteId }) {
  const body = joinParts(clip(quoteTitle) || 'Untitled quote', clip(recipientEmail, 40))
  await sendWebPushToEmail(
    ownerEmail,
    {
      title: 'Quote sent',
      body,
      tag: `quote-sent-${quoteId || Date.now()}`,
      data: { type: 'quoteSent', quoteId },
    },
    'formSubmitted',
    {}
  )
}

export async function notifyLeadShareClaimed({ ownerId, ownerEmail, leadName, claimerEmail, leadId }) {
  const payload = {
    title: 'Shared lead claimed',
    body: `${claimerEmail || 'Someone'} opened ${leadName || 'a shared lead'}`,
    tag: `lead-claim-${leadId || 'unknown'}`,
    data: { type: 'leadClaimed', leadId: leadId || null },
  }
  if (ownerId) {
    await appendInAppNotification(ownerId, {
      type: 'itemShared',
      title: payload.title,
      body: payload.body,
      data: payload.data,
      coalesceKey: payload.tag,
    })
  }
  if (ownerEmail) {
    await sendWebPushToEmail(ownerEmail, payload, 'itemShared', { email: claimerEmail }, { skipInbox: true })
  }
}

async function writeOwnerInbox(ownerId, kind, payload) {
  if (!ownerId) return
  await appendInAppNotification(ownerId, {
    type: kind,
    title: payload.title,
    body: payload.body,
    data: payload.data || {},
    coalesceKey: payload.tag || null,
  })
}

export async function notifyQuoteViewed(ownerEmail, { ownerId, quoteTitle, clientName, quoteId }) {
  const body = joinParts(clip(quoteTitle) || 'Untitled quote', clip(clientName, 40))
  const payload = {
    title: 'Quote viewed',
    body,
    tag: `quote-view-${quoteId || Date.now()}`,
    data: { type: 'quoteViewed', quoteId },
  }
  await writeOwnerInbox(ownerId, 'formSubmitted', payload)
  await sendWebPushToEmail(ownerEmail, payload, 'formSubmitted', {}, { skipInbox: !!ownerId })
}

export async function notifyQuoteResponded(ownerEmail, { ownerId, quoteTitle, action, clientName, message, quoteId }) {
  const quoteName = clip(quoteTitle) || 'Untitled quote'
  const who = clip(clientName, 40)
  const note = clip(message, 60)
  const body = joinParts(quoteName, who, note)
  const payload = {
    title: quoteRespondTitle(action),
    body,
    tag: `quote-respond-${quoteId || Date.now()}`,
    data: { type: 'quoteResponded', quoteId, action },
  }
  await writeOwnerInbox(ownerId, 'formSubmitted', payload)
  await sendWebPushToEmail(ownerEmail, payload, 'formSubmitted', {}, { skipInbox: !!ownerId })
}

export async function notifyQuotePaid(ownerEmail, { ownerId, quoteTitle, clientName, amount, quoteId }) {
  const amt = amount != null && Number.isFinite(Number(amount))
    ? `$${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : ''
  const body = joinParts(amt, clip(quoteTitle) || 'Untitled quote', clip(clientName, 40))
  const payload = {
    title: 'Quote paid',
    body,
    tag: `quote-paid-${quoteId || Date.now()}`,
    data: { type: 'quotePaid', quoteId },
  }
  await writeOwnerInbox(ownerId, 'formSubmitted', payload)
  await sendWebPushToEmail(ownerEmail, payload, 'formSubmitted', {}, { skipInbox: !!ownerId })
}

function emailForUid(uid, teamsIndex) {
  if (!uid) return null
  for (const team of Object.values(teamsIndex || {})) {
    for (const m of team?.members || []) {
      if (m?.uid === uid && m.email) return String(m.email).toLowerCase().trim()
    }
  }
  return null
}

function formatTaskAssignedMessage(entityLabel, taskTitle) {
  const taskPart = clip(taskTitle, 96) || 'Untitled task'
  const name = clip(entityLabel, 72)
  return joinParts(taskPart, name)
}

/** Notify teammates when a task is assigned to them (by uid). */
export async function notifyTaskAssigned(assignedUids, { taskTitle, taskId, actorEmail, entityLabel }, teamsIndex = {}) {
  const title = 'Task assigned'
  const body = joinParts(
    formatTaskAssignedMessage(entityLabel, taskTitle),
    fromActor(actorEmail),
  )
  for (const uid of assignedUids || []) {
    const email = emailForUid(uid, teamsIndex)
    if (!email) continue
    await sendWebPushToEmail(
      email,
      {
        title,
        body,
        tag: `task-assign-${taskId || Date.now()}-${uid}`,
        data: { type: 'taskAssigned', taskId, taskTitle: clip(taskTitle) || undefined, entityLabel: clip(entityLabel) || undefined },
      },
      'taskAssigned',
      { email: actorEmail }
    )
  }
}

export async function notifyTaskDeadline(uid, email, { taskTitle, scheduledAt, taskId }) {
  if (!uid && !email) return
  const e = (email || '').toLowerCase().trim()
  let targetUid = uid
  if (!targetUid && e) targetUid = await getSubscriptionUid(e)
  if (!targetUid) return

  const prefs = await getNotificationPrefs(targetUid)
  if (!prefs.pushEnabled || !prefs.taskDeadline) return

  const title = 'Task due soon'
  const body = joinParts(clip(taskTitle) || 'Untitled task', shortWhen(scheduledAt))
  const data = { type: 'taskDeadline', taskId }

  await appendInAppNotification(targetUid, { type: 'taskDeadline', title, body, data })

  ensureVapid()
  const endpoints = await getPushEndpoints(targetUid)
  if (!endpoints.length) return

  const pushBody = { title, body, tag: `task-${taskId}`, data }
  const payload = JSON.stringify(pushBody)

  for (const endpoint of endpoints) {
    if (endpoint.kind === 'native') {
      if (endpoint.platform === 'ios' && isApnsConfigured()) {
        try {
          await sendApnsNotification(endpoint.token, pushBody)
        } catch (err) {
          console.warn('task reminder apns failed', err?.message || err)
        }
      }
      continue
    }
    if (!vapidConfigured) continue
    try {
      await webpush.sendNotification(endpoint.subscription, payload, { TTL: 60 * 60, urgency: 'normal' })
    } catch (err) {
      console.warn('task reminder push failed', err.message)
    }
  }
}
