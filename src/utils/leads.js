/**
 * User-scoped leads API client.
 */

import { splitOwnerName } from './ownerName'
import { getFullAddress } from './dealPipeline'
import { collectParcelIdCandidates, resolveParcelId } from './parcelPropertyMap'
import { formatPhoneDisplay, normalizePhoneForStorage } from './phoneFormat'
import {
  normalizeLeadContactsForStorage,
  getLeadPhones,
  getLeadEmails,
  leadContactMatchesQuery,
  skipTraceContactDetails,
} from './leadContact'
import { addressDetailToParcelData, hasLeadAddressInput, normalizeLeadAddressesForStorage } from './leadAddresses'
import { mergePhotoRecord, dedupePhotosById, getPhotoThumbnailKey } from './photoDisplay'
export {
  getLeadPhones,
  getLeadEmails,
  leadContactMatchesQuery,
} from './leadContact'

import { getApiBase } from './apiBase'
import { isAbortLikeError, isAuthSessionSignedOut, isIgnoredAuthSessionError, shouldIgnoreBootLoadError } from './authSession'
import { mutateOrQueue, newTempId, flushOutbox } from './offlineMutate'
import { IMPORT_BATCH_SIZE } from './leadCsvImport'
import { nextImportBatchSize, withImportRetry } from './importRateLimit'

const LOCAL_LEADS_KEY = 'user_leads_local'
const LOCAL_LEADS_UID_KEY = 'user_leads_local_uid'
const DELETED_LEADS_KEY = 'user_leads_deleted_ids'
const MAX_LEAD_ACTIVITY = 200
let leadsListVersion = null
let lastLeadsListOkAt = 0
const inflightLeadLists = new Map()

/** Sign-in boot and the first sync tick land inside this window. A later poll does not. */
export const SIGN_IN_LEADS_FRESH_MS = 15000

export function resetLeadsListEtag() {
  leadsListVersion = null
  lastLeadsListOkAt = 0
  inflightLeadLists.clear()
}

export function shouldRefetchLeadsList(now = Date.now(), freshMs = SIGN_IN_LEADS_FRESH_MS) {
  if (!lastLeadsListOkAt) return true
  return now - lastLeadsListOkAt >= freshMs
}

function noteLeadsListFetched() {
  lastLeadsListOkAt = Date.now()
}

let currentLeadsUid = null

export function setLocalLeadsUid(uid) {
  currentLeadsUid = uid || null
}

export function clearLocalLeadsCache() {
  try {
    localStorage.removeItem(LOCAL_LEADS_KEY)
    localStorage.removeItem(LOCAL_LEADS_UID_KEY)
    const uid = currentLeadsUid
    if (uid) localStorage.removeItem(`${DELETED_LEADS_KEY}:${uid}`)
    localStorage.removeItem(DELETED_LEADS_KEY)
  } catch {
    /* ignore */
  }
  currentLeadsUid = null
  resetLeadsListEtag()
}

function deletedLeadsKey(uid = currentLeadsUid) {
  return uid ? `${DELETED_LEADS_KEY}:${uid}` : DELETED_LEADS_KEY
}

/** Persist deleted lead ids so shard ghosts cannot reappear after refresh. */
export function loadDeletedLeadIds(uid = currentLeadsUid) {
  try {
    const stored = localStorage.getItem(deletedLeadsKey(uid))
    if (!stored) return new Set()
    const parsed = JSON.parse(stored)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.map((id) => String(id)).filter(Boolean))
  } catch {
    return new Set()
  }
}

export function rememberDeletedLeadId(leadId, uid = currentLeadsUid) {
  if (leadId == null || leadId === '') return loadDeletedLeadIds(uid)
  const next = loadDeletedLeadIds(uid)
  next.add(String(leadId))
  try {
    localStorage.setItem(deletedLeadsKey(uid), JSON.stringify([...next]))
  } catch {
    /* ignore */
  }
  return next
}

/** Drop tombstones once the server list no longer contains those ids. */
export function pruneDeletedLeadIds(deletedIds, serverLeadIds, uid = currentLeadsUid) {
  if (!(deletedIds instanceof Set) || deletedIds.size === 0) return deletedIds || new Set()
  const server = serverLeadIds instanceof Set
    ? serverLeadIds
    : new Set((serverLeadIds || []).map((id) => String(id)))
  let changed = false
  const next = new Set()
  for (const id of deletedIds) {
    if (server.has(id)) {
      // Still present on server (ghost) — keep excluding + retry delete.
      next.add(id)
    } else {
      changed = true
    }
  }
  if (changed) {
    try {
      localStorage.setItem(deletedLeadsKey(uid), JSON.stringify([...next]))
    } catch {
      /* ignore */
    }
  }
  return next
}

function localLeadsUidMatches(uid) {
  const check = uid || currentLeadsUid
  if (!check) return true
  try {
    const stored = localStorage.getItem(LOCAL_LEADS_UID_KEY)
    if (!stored) return true
    return stored === check
  } catch {
    return false
  }
}

export {
  DEFAULT_LEAD_STATUSES,
  LEAD_STATUSES,
  getLeadStatusMeta,
  getLeadStatus,
} from './leadStatuses'

const OUTREACH_ACTIVITY_TYPES = new Set(['call', 'text', 'email'])

export function lastContactedAt(lead) {
  if (lead?.lastContactedAt) return lead.lastContactedAt
  const activities = Array.isArray(lead?.activity) ? lead.activity : []
  let latest = null
  for (const entry of activities) {
    if (!OUTREACH_ACTIVITY_TYPES.has(entry?.type) || !entry?.at) continue
    if (!latest || entry.at > latest) latest = entry.at
  }
  return latest
}

export function formatLastContacted(iso) {
  if (!iso) return null
  try {
    const then = new Date(iso).getTime()
    const now = Date.now()
    const diffMs = Math.max(0, now - then)
    const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000))
    if (diffDays === 0) return 'Contacted today'
    if (diffDays === 1) return 'Contacted yesterday'
    return `Contacted ${diffDays}d ago`
  } catch {
    return null
  }
}

export function loadLocalLeads(uid) {
  try {
    if (uid && !localLeadsUidMatches(uid)) return []
    const stored = localStorage.getItem(LOCAL_LEADS_KEY)
    if (!stored) return []
    const parsed = JSON.parse(stored)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveLocalLeads(leads, uid) {
  try {
    const resolvedUid = uid || currentLeadsUid
    if (resolvedUid) {
      localStorage.setItem(LOCAL_LEADS_UID_KEY, resolvedUid)
      currentLeadsUid = resolvedUid
    }
    localStorage.setItem(LOCAL_LEADS_KEY, JSON.stringify(leads))
  } catch (e) {
    console.error('Error saving local leads:', e)
  }
}

/** Merge poll payloads into existing client state without dropping heavy / in-flight fields. */
export function mergeLeadPhotos(prevPhotos, nextPhotos) {
  const prev = Array.isArray(prevPhotos) ? prevPhotos : []
  if (!Array.isArray(nextPhotos)) return prev
  const next = nextPhotos
  if (!prev.length) return next
  if (!next.length) return []

  const prevIds = new Set(prev.map((p) => p.id))
  const nextIds = new Set(next.map((p) => p.id))
  const isDeletion = next.length < prev.length
    && [...nextIds].every((id) => prevIds.has(id))

  if (isDeletion) {
    const byId = new Map(prev.map((p) => [p.id, p]))
    return dedupePhotosById(next.map((p) => mergePhotoRecord(byId.get(p.id), p)))
  }

  const byId = new Map(prev.map((p) => [p.id, p]))
  for (const p of next) {
    byId.set(p.id, mergePhotoRecord(byId.get(p.id), p))
  }

  const isPartialAddition = next.every((p) => !prevIds.has(p.id))
  if (isPartialAddition) {
    return Array.from(byId.values())
  }

  return dedupePhotosById(next.map((p) => mergePhotoRecord(byId.get(p.id), p)))
}

/** Merge lead after /api/photos returns a full entity snapshot (upload, annotate, delete). */
export function mergeLeadDetailFromPhotoApi(prev, incoming) {
  if (!incoming) return prev
  if (!prev) return incoming
  const incomingPhotos = Array.isArray(incoming.photos) ? incoming.photos : null
  const prevById = new Map((prev.photos || []).map((p) => [p.id, p]))
  const photos = incomingPhotos
    ? incomingPhotos.map((p) => mergePhotoRecord(prevById.get(p.id), p))
    : mergeLeadPhotos(prev.photos, incoming.photos)
  const photoCount = incomingPhotos
    ? incomingPhotos.length
    : (typeof incoming.photoCount === 'number' ? incoming.photoCount : prev.photoCount)
  return {
    ...incoming,
    photos,
    photoCount,
    files: incoming.files ?? prev.files,
    activity: incoming.activity ?? prev.activity,
  }
}

/** True when only the photos array (and updatedAt) changed — already persisted via /api/photos. */
export function isPhotosOnlyEntityChange(prev, next) {
  if (!prev || !next || prev.id !== next.id) return false
  const prevPhotos = JSON.stringify(prev.photos || [])
  const nextPhotos = JSON.stringify(next.photos || [])
  if (prevPhotos === nextPhotos) return false
  for (const key of Object.keys(next)) {
    if (key === 'photos' || key === 'updatedAt') continue
    if (JSON.stringify(prev[key]) !== JSON.stringify(next[key])) return false
  }
  return true
}

/**
 * Keep a newer local status when a stale list/hydrate payload arrives
 * mid-drag. Prefer an explicit pending flag, then statusUpdatedAt.
 */
export function fresherLeadStatusFields(prev, incoming) {
  if (!prev?.status) return {}
  if (prev._pendingStatus && prev.status !== incoming?.status) {
    return {
      status: prev.status,
      statusUpdatedAt: prev.statusUpdatedAt,
      _pendingStatus: true,
    }
  }
  const prevAt = Date.parse(prev.statusUpdatedAt || '') || 0
  const incomingAt = Date.parse(incoming?.statusUpdatedAt || '') || 0
  if (prev.status !== incoming?.status && prevAt > incomingAt) {
    return { status: prev.status, statusUpdatedAt: prev.statusUpdatedAt }
  }
  return {}
}

/** Merge a full lead fetch/detail payload onto existing client state. */
export function mergeLeadDetail(prev, incoming) {
  if (!incoming) return prev
  if (!prev) return incoming
  const merged = {
    ...prev,
    ...incoming,
    photos: mergeLeadPhotos(prev.photos, incoming.photos),
    files: incoming.files ?? prev.files,
    activity: incoming.activity ?? prev.activity,
  }
  return { ...merged, ...fresherLeadStatusFields(prev, incoming) }
}

/**
 * Like mergeLeadDetail, but keeps newer local photo state when an in-flight fetch
 * returns stale data (e.g. photo delete still persisting on the server).
 */
export function mergeLeadDetailRespectingFreshness(prev, incoming) {
  if (!incoming) return prev
  if (!prev) return incoming
  const prevPhotos = Array.isArray(prev.photos) ? prev.photos : []
  const incPhotos = Array.isArray(incoming.photos) ? incoming.photos : []
  const prevAt = Date.parse(prev.updatedAt || '') || 0
  const incAt = Date.parse(incoming.updatedAt || '') || 0
  if (prevPhotos.length === 0 && incPhotos.length > 0) {
    return mergeLeadDetail(prev, incoming)
  }
  if (prevAt > incAt) {
    return mergeLeadDetail(prev, {
      ...incoming,
      photos: prev.photos,
      photoCount: prev.photoCount ?? incoming.photoCount,
    })
  }
  if (incPhotos.length > prevPhotos.length) {
    return mergeLeadDetail(prev, incoming)
  }
  if (prevAt > incAt) {
    return mergeLeadDetail(prev, {
      ...incoming,
      photos: prev.photos,
      photoCount: prev.photoCount ?? incoming.photoCount,
    })
  }
  return mergeLeadDetail(prev, incoming)
}

/** Merge one lead into the cached list and persist — used after /api/photos mutations. */
export function upsertLeadInLocalStore(leads, updated, merge = mergeLeadDetail) {
  const list = Array.isArray(leads) ? leads : []
  const next = list.map((lead) => (lead.id === updated.id ? merge(lead, updated) : lead))
  saveLocalLeads(next)
  return next
}

export function mergeListViewLeads(existing, incoming, { excludeIds } = {}) {
  const exclude = excludeIds instanceof Set && excludeIds.size > 0 ? excludeIds : null
  const prevById = new Map((Array.isArray(existing) ? existing : []).map((l) => [l.id, l]))
  const merged = (Array.isArray(incoming) ? incoming : []).map((inc) => {
    if (exclude?.has(inc.id)) return null
    const prev = prevById.get(inc.id)
    if (!prev) return inc
    if (inc?._listView) {
      const prevPhotos = Array.isArray(prev.photos) ? prev.photos : null
      const serverPhotoCount = typeof inc.photoCount === 'number' ? inc.photoCount : null
      let photos = inc.photos
      if (photos == null && prevPhotos) {
        if (serverPhotoCount != null && serverPhotoCount < prevPhotos.length) {
          photos = undefined
        } else if (
          prevPhotos.length === 0
          && serverPhotoCount != null
          && serverPhotoCount > 0
        ) {
          // Server has photos but local cache was cleared — hydrate instead of pinning [].
          photos = undefined
        } else if (
          serverPhotoCount != null
          && serverPhotoCount > prevPhotos.length
          && prevPhotos.length > 0
        ) {
          photos = prevPhotos
        } else {
          photos = prevPhotos
        }
      }
      return {
        ...inc,
        activity: prev.activity ?? inc.activity,
        photos,
        files: prev.files ?? inc.files,
        ...fresherLeadStatusFields(prev, inc),
      }
    }
    return { ...inc, ...fresherLeadStatusFields(prev, inc) }
  })
  return exclude ? merged.filter(Boolean) : merged
}

function cachedPhotosMissingStorageKeys(photos) {
  if (!Array.isArray(photos) || photos.length === 0) return false
  return photos.some((p) => {
    if (!p?.id || p._localThumbUrl || p._uploadStatus) return false
    return !getPhotoThumbnailKey(p)
  })
}

/** Whether a list-view lead needs a full fetch to load photo metadata. */
export function leadNeedsPhotoHydrate(lead, { pendingUploadCount = 0 } = {}) {
  if (!lead?.id) return false

  const photoCount = typeof lead.photoCount === 'number' ? lead.photoCount : null
  const cachedPhotos = Array.isArray(lead.photos) ? lead.photos : undefined
  const cachedPhotoCount = cachedPhotos?.length ?? 0

  if (cachedPhotos === undefined) return true
  if (photoCount == null) return lead._listView === true && cachedPhotoCount > 0
  if (photoCount > cachedPhotoCount) return true
  if (photoCount < cachedPhotoCount) return pendingUploadCount === 0
  if (lead._listView && photoCount > 0 && cachedPhotoCount === 0) return true
  if (cachedPhotosMissingStorageKeys(cachedPhotos)) return true
  return false
}

/**
 * Collect lead ids that need photo hydration, prioritizing open/shared views first.
 * @param {Array} leads
 * onlyPriority limits the result to those ids. Home passes that so a list row
 * is not fetched until the lead is opened.
 * @param {{ priorityLeadIds?: string[], pendingUploadsByLeadId?: Map<string, number>, limit?: number, onlyPriority?: boolean }} options
 */
export function collectLeadsNeedingPhotoHydrate(
  leads,
  { priorityLeadIds = [], pendingUploadsByLeadId = new Map(), limit = 5, onlyPriority = false } = {},
) {
  const list = Array.isArray(leads) ? leads : []
  const priority = [...new Set((priorityLeadIds || []).filter(Boolean))]
  if (onlyPriority && priority.length === 0) return []
  const ordered = onlyPriority
    ? priority.map((id) => list.find((lead) => lead.id === id) || { id })
    : [
      ...priority.map((id) => list.find((lead) => lead.id === id)).filter(Boolean),
      ...list.filter((lead) => !priority.includes(lead.id)),
    ]

  const ids = []
  for (const lead of ordered) {
    const pendingUploadCount = pendingUploadsByLeadId.get(lead.id) || 0
    if (!leadNeedsPhotoHydrate(lead, { pendingUploadCount })) continue
    ids.push(lead.id)
    if (ids.length >= limit) break
  }
  return ids
}

function leadsRequestAborted(error, signal) {
  return signal?.aborted || shouldIgnoreBootLoadError(error)
}

/**
 * @param {() => Promise<string|null>} getToken
 * @param {{ view?: string, allowNotModified?: boolean, signal?: AbortSignal }} [options]
 *   When `allowNotModified` is false (client has no leads), skip X-Data-Version so a
 *   stale in-memory version cannot answer notModified and leave the UI empty.
 *   null means the server list is unknown. [] is a successful empty list.
 */
export async function fetchLeads(getToken, { view = 'list', allowNotModified = true, signal } = {}) {
  if (shouldIgnoreBootLoadError() || signal?.aborted) return null
  // Overlapping list reads (boot plus a sync tick) share one request.
  // A caller with its own abort signal stays separate. A finished read
  // is not cached, so the next poll still hits the network.
  const key = `${view || ''}|${allowNotModified ? '1' : '0'}`
  if (!signal && inflightLeadLists.has(key)) return inflightLeadLists.get(key)
  const run = fetchLeadsRequest(getToken, { view, allowNotModified, signal })
  if (!signal) {
    inflightLeadLists.set(key, run)
    run.finally(() => {
      if (inflightLeadLists.get(key) === run) inflightLeadLists.delete(key)
    })
  }
  return run
}

async function fetchLeadsRequest(getToken, { view = 'list', allowNotModified = true, signal } = {}) {
  if (shouldIgnoreBootLoadError() || signal?.aborted) return null
  const token = await getToken()
  if (isAuthSessionSignedOut() || signal?.aborted || !token) return null
  const headers = { Authorization: `Bearer ${token}` }
  if (allowNotModified && leadsListVersion) headers['X-Data-Version'] = leadsListVersion
  const query = view ? `?view=${encodeURIComponent(view)}` : ''
  let res
  try {
    res = await fetch(`${getApiBase()}/leads${query}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal,
    })
  } catch (error) {
    if (leadsRequestAborted(error, signal)) return null
    throw error
  }
  if (leadsRequestAborted(null, signal) || res.status === 401) return null
  if (!res.ok) throw new Error('Failed to fetch leads')
  const version = res.headers.get('X-Data-Version')
  if (version) leadsListVersion = version.trim()
  const data = await res.json()
  if (data?.notModified) {
    noteLeadsListFetched()
    return { notModified: true }
  }
  const leads = data.leads || []
  noteLeadsListFetched()
  return leads
}

export async function fetchLeadById(getToken, leadId) {
  if (isAuthSessionSignedOut() || !leadId) return null
  const token = await getToken()
  if (isAuthSessionSignedOut() || !token) return null
  let res
  try {
    res = await fetch(`${getApiBase()}/leads?leadId=${encodeURIComponent(leadId)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch (error) {
    if (isAbortLikeError(error) || isIgnoredAuthSessionError(error) || isAuthSessionSignedOut()) return null
    throw error
  }
  if (res.status === 401 || isAuthSessionSignedOut()) return null
  if (!res.ok) throw new Error('Failed to fetch lead')
  const data = await res.json()
  return data.lead || null
}

function hasLeadContactInput(data) {
  if (!data || typeof data !== 'object') return false
  return (
    'phoneDetails' in data
    || 'emailDetails' in data
    || 'phones' in data
    || 'phone' in data
    || 'emails' in data
    || 'email' in data
  )
}

function withNormalizedLeadContact(data) {
  if (!data || typeof data !== 'object') return data
  if (!hasLeadContactInput(data)) return data
  const contact = normalizeLeadContactsForStorage(data)
  return { ...data, ...contact }
}

function withNormalizedLeadAddresses(data) {
  if (!data || typeof data !== 'object') return data
  if (!hasLeadAddressInput(data)) return data
  const addressFields = normalizeLeadAddressesForStorage(data)
  return { ...data, ...addressFields }
}

function withNormalizedLeadData(data) {
  return withNormalizedLeadAddresses(withNormalizedLeadContact(data))
}

export async function createLead(getToken, leadData) {
  const normalizedData = withNormalizedLeadData(leadData)
  const token = await getToken()
  if (!token) {
    const leads = loadLocalLeads()
    if (normalizedData.parcelId && leads.some((l) => l.parcelId === normalizedData.parcelId)) {
      throw new Error('A lead already exists for this parcel')
    }
    const now = new Date().toISOString()
    const lead = {
      id: `lead_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      status: 'new',
      statusUpdatedAt: now,
      activity: [],
      ...normalizedData,
      createdAt: now,
      updatedAt: now,
    }
    saveLocalLeads([...leads, lead])
    return lead
  }

  const tempId = newTempId('lead')
  const now = new Date().toISOString()
  const optimistic = {
    id: tempId,
    status: 'new',
    statusUpdatedAt: now,
    activity: [],
    ...normalizedData,
    createdAt: now,
    updatedAt: now,
    _offlineQueued: true,
  }
  // Keep optimistic lead in local cache so the UI stays consistent while queued.
  saveLocalLeads([...loadLocalLeads().filter((l) => l.id !== tempId), optimistic])

  const result = await mutateOrQueue({
    endpoint: '/leads',
    method: 'POST',
    body: normalizedData,
    getToken,
    resource: 'leads',
    tempId,
    optimistic,
  })
  if (result.queued) return result.data || optimistic
  const lead = result.data?.lead
  if (!lead) throw new Error('Failed to create lead')
  saveLocalLeads([...loadLocalLeads().filter((l) => l.id !== tempId && l.id !== lead.id), lead])
  return lead
}

/**
 * Create a batch of leads via POST /api/leads-import.
 * Requires sign-in — not queued offline.
 */
export async function importLeadsBatch(getToken, leads, shareState = {}) {
  const token = await getToken()
  if (!token) throw new Error('Sign in to import leads')
  const res = await fetch(`${getApiBase()}/leads-import`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      leads,
      visibility: shareState.visibility || 'private',
      sharedMemberUids: Array.isArray(shareState.sharedMemberUids) ? shareState.sharedMemberUids : [],
      sharedWith: Array.isArray(shareState.sharedWith) ? shareState.sharedWith : [],
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error || 'Import failed')
    err.status = res.status
    err.retryAfter = data.retryAfter ?? Number(res.headers.get('Retry-After'))
    err.rateLimit = data.rateLimit
    throw err
  }
  return {
    created: Array.isArray(data.created) ? data.created : [],
    errors: Array.isArray(data.errors) ? data.errors : [],
    rateLimit: data.rateLimit || null,
  }
}

export async function importLeadsInChunks(getToken, leads, shareState = {}, { onProgress, onRateLimitWait } = {}) {
  const list = leads || []
  const created = []
  const errors = []
  let processed = 0
  let index = 0
  let rateRemaining = null

  while (index < list.length) {
    const batchSize = nextImportBatchSize(IMPORT_BATCH_SIZE, rateRemaining)
    const chunk = list.slice(index, index + batchSize)
    const result = await withImportRetry(
      () => importLeadsBatch(getToken, chunk, shareState),
      { onRateLimitWait },
    )
    if (result.rateLimit && Number.isFinite(result.rateLimit.remaining)) {
      rateRemaining = result.rateLimit.remaining
    }
    created.push(...result.created)
    for (const err of result.errors) {
      errors.push({ ...err, index: processed + (Number(err.index) || 0) })
    }
    processed += chunk.length
    index += chunk.length
    onProgress?.({
      created: created.length,
      processed,
      total: list.length,
      errors,
    })
  }
  if (created.length) {
    const byId = new Map(loadLocalLeads().map((l) => [l.id, l]))
    for (const lead of created) byId.set(lead.id, lead)
    saveLocalLeads([...byId.values()])
  }
  return { created, errors }
}

/** Strip owner/sharing fields when syncing a full lead record (e.g. after photo upload). */
export function toLeadPatchBody(updates, { includeSharing = false } = {}) {
  if (!updates || typeof updates !== 'object') return {}
  const skip = new Set(['id', 'ownerId', 'ownerEmail', 'createdAt'])
  if (!includeSharing) {
    skip.add('visibility')
    skip.add('sharedMemberUids')
    skip.add('teamShares')
    skip.add('sharedWith')
    skip.add('teamId')
  }
  const out = {}
  for (const [key, value] of Object.entries(updates)) {
    if (skip.has(key)) continue
    out[key] = value
  }
  return out
}

/** Photos are persisted via /api/photos; no leads PATCH needed for photo-only sync. */
export function isLeadPhotosOnlyPatch(payload) {
  const keys = Object.keys(payload)
  return keys.length > 0 && keys.every((k) => k === 'photos' || k === 'updatedAt' || k === 'photoCount')
}

/** Status is persisted via setLeadStatus; skip redundant full-lead PATCH. */
export function isLeadStatusOnlyPatch(payload) {
  const keys = Object.keys(payload)
  return keys.length > 0 && keys.every((k) => k === 'status' || k === 'statusUpdatedAt')
}

export async function updateLead(getToken, leadId, updates) {
  const normalizedUpdates = withNormalizedLeadData(updates)
  const token = await getToken()
  if (!token) {
    const leads = loadLocalLeads()
    const idx = leads.findIndex((l) => l.id === leadId)
    if (idx === -1) throw new Error('Lead not found')
    const lead = { ...leads[idx], ...normalizedUpdates, updatedAt: new Date().toISOString() }
    leads[idx] = lead
    saveLocalLeads(leads)
    return lead
  }

  const existing = loadLocalLeads().find((l) => l.id === leadId) || { id: leadId }
  const optimistic = {
    ...existing,
    ...normalizedUpdates,
    updatedAt: new Date().toISOString(),
    _offlineQueued: true,
  }
  saveLocalLeads(loadLocalLeads().map((l) => (l.id === leadId ? optimistic : l)))

  const result = await mutateOrQueue({
    endpoint: '/leads',
    method: 'PATCH',
    body: { leadId, ...normalizedUpdates },
    getToken,
    resource: 'leads',
    optimistic,
  })
  if (result.queued) return result.data || optimistic
  const lead = result.data?.lead
  if (!lead) throw new Error('Failed to update lead')
  saveLocalLeads(loadLocalLeads().map((l) => (l.id === leadId ? lead : l)))
  return lead
}

export async function deleteLead(getToken, leadId) {
  const token = await getToken()
  if (!token) {
    rememberDeletedLeadId(leadId)
    saveLocalLeads(loadLocalLeads().filter((l) => l.id !== leadId))
    return { queued: false }
  }
  // Optimistic remove + tombstone so refresh/rehydrate cannot resurrect before ACK.
  resetLeadsListEtag()
  rememberDeletedLeadId(leadId)
  saveLocalLeads(loadLocalLeads().filter((l) => l.id !== leadId))
  try {
    const result = await mutateOrQueue({
      endpoint: '/leads',
      method: 'DELETE',
      body: { leadId },
      getToken,
      resource: 'leads',
    })
    if (result.queued) {
      // Best-effort flush so a reinstall does not lose the DELETE sitting in IDB.
      await flushOutbox(getToken).catch(() => {})
      return { queued: true }
    }
    return { queued: false, data: result.data }
  } catch (err) {
    // Already gone on the server (e.g. prior delete cleared monolith but left a
    // shard ghost that a later cleanup removed). Local cache is already filtered.
    if (err?.status === 404) return { queued: false }
    throw err
  }
}

function parcelIdCandidateSet(parcelOrId) {
  if (parcelOrId == null || parcelOrId === '') return new Set()
  if (typeof parcelOrId === 'object') {
    return new Set(collectParcelIdCandidates(parcelOrId).map((id) => String(id).trim()).filter(Boolean))
  }
  const s = String(parcelOrId).trim()
  return s ? new Set([s]) : new Set()
}

const LEAD_COORD_EPS = 1e-4

function collectLeadParcelIdCandidates(lead) {
  const ids = new Set()
  collectParcelIdCandidates(lead).forEach((id) => ids.add(id))
  collectParcelIdCandidates({
    id: lead?.parcelId,
    parcelId: lead?.parcelId,
    properties: lead?.properties,
  }).forEach((id) => ids.add(id))
  if (lead?.parcelId != null && lead.parcelId !== '') {
    ids.add(String(lead.parcelId).trim())
  }
  return ids
}

function extractParcelCoords(parcelOrId) {
  if (!parcelOrId || typeof parcelOrId !== 'object') return { lat: null, lng: null }
  const lat = Number(
    parcelOrId.lat ??
    parcelOrId.latlng?.lat ??
    parcelOrId.properties?.LATITUDE ??
    parcelOrId.properties?.latitude
  )
  const lng = Number(
    parcelOrId.lng ??
    parcelOrId.latlng?.lng ??
    parcelOrId.properties?.LONGITUDE ??
    parcelOrId.properties?.longitude
  )
  return {
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  }
}

function coordsNear(aLat, aLng, bLat, bLng, eps = LEAD_COORD_EPS) {
  return Math.abs(aLat - bLat) <= eps && Math.abs(aLng - bLng) <= eps
}

export function findLeadById(leads, leadId) {
  if (leadId == null || leadId === '' || !Array.isArray(leads)) return null
  const key = String(leadId)
  return leads.find((lead) => lead?.id != null && String(lead.id) === key) || null
}

export function findLeadByParcelId(leads, parcelOrId, { matchCoords = true } = {}) {
  if (!leads?.length || parcelOrId == null || parcelOrId === '') return null

  if (typeof parcelOrId === 'object' && parcelOrId.leadId) {
    const byLeadId = leads.find((l) => l.id === parcelOrId.leadId)
    if (byLeadId) return byLeadId
  }

  const parcelIds = parcelIdCandidateSet(parcelOrId)
  const { lat: parcelLat, lng: parcelLng } = extractParcelCoords(
    typeof parcelOrId === 'object' ? parcelOrId : null
  )

  return (
    leads.find((lead) => {
      const leadIds = collectLeadParcelIdCandidates(lead)
      if (parcelIds.size) {
        for (const id of parcelIds) {
          if (leadIds.has(id)) return true
        }
      }
      if (matchCoords && parcelLat != null && parcelLng != null) {
        const leadLat = Number(lead.lat)
        const leadLng = Number(lead.lng)
        if (Number.isFinite(leadLat) && Number.isFinite(leadLng)) {
          if (coordsNear(parcelLat, parcelLng, leadLat, leadLng)) return true
        }
      }
      return false
    }) || null
  )
}

export function isParcelALead(leads, parcelOrId) {
  return !!findLeadByParcelId(leads, parcelOrId)
}

export function displayLeadName(lead) {
  if (!lead) return 'Unknown'
  const parts = [lead.firstName, lead.lastName].filter(Boolean)
  if (parts.length) return parts.join(' ')
  return formatLeadAddress(lead) || 'Unknown'
}

/** Strip zip, country, and extra segments — show street, city, state only. */
const US_STATE_CODES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC',
])

const STREET_SUFFIXES = new Set([
  'ST', 'STREET', 'AVE', 'AV', 'AVENUE', 'BLVD', 'BOULEVARD', 'DR', 'DRIVE',
  'RD', 'ROAD', 'LN', 'LANE', 'CT', 'COURT', 'PL', 'PLACE', 'WAY', 'CIR',
  'CIRCLE', 'PKWY', 'PARKWAY', 'HWY', 'HIGHWAY', 'TER', 'TERRACE', 'TRL',
  'TRAIL', 'LOOP', 'EXPY', 'EXPRESSWAY', 'PLZ', 'SQUARE', 'SQ', 'RUN',
  'PATH', 'PASS', 'XING', 'CROSSING', 'BND', 'BEND', 'PT', 'POINT',
])

const DIRECTIONALS = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW'])

function formatStreetSuffix(word) {
  const upper = word.toUpperCase()
  if (!STREET_SUFFIXES.has(upper)) return null
  if (upper.length <= 2) return upper.charAt(0) + upper.slice(1).toLowerCase()
  return upper.charAt(0) + upper.slice(1).toLowerCase()
}

function formatAddressWord(word) {
  if (!word) return word
  if (/^\d+$/.test(word)) return word

  const ordinal = word.match(/^(\d+)(ST|ND|RD|TH)$/i)
  if (ordinal) return `${ordinal[1]}${ordinal[2].toLowerCase()}`

  const unit = word.match(/^(\d+)([A-Za-z])$/)
  if (unit) return `${unit[1]}${unit[2].toUpperCase()}`

  const upper = word.toUpperCase()
  if (DIRECTIONALS.has(upper)) return upper
  if (US_STATE_CODES.has(upper)) return upper

  const suffix = formatStreetSuffix(word)
  if (suffix) return suffix

  if (upper === 'PO' || upper === 'P.O.' || upper === 'P.O') return 'PO'
  if (upper === 'BOX') return 'Box'
  if (upper === 'APT' || upper === 'STE' || upper === 'UNIT') {
    return upper.charAt(0) + upper.slice(1).toLowerCase()
  }

  const lower = word.toLowerCase()
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

function formatAddressSegment(segment) {
  const trimmed = String(segment || '').trim()
  if (!trimmed) return trimmed

  const stateOnly = trimmed.match(/^([A-Za-z]{2})$/)
  if (stateOnly && US_STATE_CODES.has(stateOnly[1].toUpperCase())) {
    return stateOnly[1].toUpperCase()
  }

  const cityState = trimmed.match(/^(.+?)\s+([A-Za-z]{2})$/)
  if (cityState && US_STATE_CODES.has(cityState[2].toUpperCase())) {
    return `${formatAddressSegment(cityState[1])} ${cityState[2].toUpperCase()}`
  }

  return trimmed.split(/\s+/).map(formatAddressWord).join(' ')
}

/** Title-case a normalized US address for display (street, city, state). */
export function formatAddressProperCase(address) {
  if (!address?.trim()) return address || ''
  return address
    .split(',')
    .map((part) => formatAddressSegment(part.trim()))
    .filter(Boolean)
    .join(', ')
}

export function formatLeadAddress(leadOrAddress) {
  const lead = typeof leadOrAddress === 'object' && leadOrAddress !== null ? leadOrAddress : null
  let addr = lead?.address ?? (typeof leadOrAddress === 'string' ? leadOrAddress : '')
  if (!addr?.trim() && lead && Array.isArray(lead.addressDetails) && lead.addressDetails.length > 0) {
    const primary = lead.addressDetails.find((d) => d.primary) || lead.addressDetails[0]
    addr = primary?.value || ''
  }
  if (!addr?.trim()) return ''

  const p = lead?.properties
  if (p) {
    const city = p.scity || p.PROP_CITY || p.SITUS_CITY || p.CITY || ''
    const state = p.state2 || p.PROP_STATE || p.SITUS_STATE || p.STATE || ''
    const street = p.STREET || p.ADDR_LINE1 || p.saddstr || ''
    if (street.trim() && (city || state)) {
      return formatAddressProperCase([street.trim(), city, state].filter(Boolean).join(', '))
    }
  }

  let str = addr.trim().replace(/,\s*(United States|USA|U\.S\.A\.)\s*$/i, '').trim()
  const parts = str.split(',').map((part) => part.trim()).filter(Boolean)

  const stripZip = (segment) => segment.replace(/\s+\d{5}(?:-\d{4})?(?:\s.*)?$/, '').trim()

  if (parts.length >= 3) {
    return formatAddressProperCase([parts[0], parts[1], stripZip(parts[2])].filter(Boolean).join(', '))
  }

  if (parts.length === 2) {
    const street = parts[0]
    const tail = parts[1]
    const cityStateZip = tail.match(/^(.+?)\s+([A-Z]{2})\s+\d{5}/)
    if (cityStateZip) {
      return formatAddressProperCase([street, cityStateZip[1].trim(), cityStateZip[2]].join(', '))
    }
    return formatAddressProperCase([street, stripZip(tail)].filter(Boolean).join(', '))
  }

  const stateZipMatch = str.match(/^(.+?)\s+([A-Z]{2})\s+\d{5}/)
  if (stateZipMatch) {
    const before = stateZipMatch[1].trim()
    const words = before.split(/\s+/).filter(Boolean)
    if (words.length >= 3) {
      const city = words.slice(-2).join(' ')
      const street = words.slice(0, -2).join(' ')
      return formatAddressProperCase([street, city, stateZipMatch[2]].join(', '))
    }
    if (words.length === 2) {
      return formatAddressProperCase([words[0], words[1], stateZipMatch[2]].join(', '))
    }
  }

  return formatAddressProperCase(str)
}

/** Map lead record to parcel-shaped data for map navigation (no synthetic owner from contact name). */
export function leadToParcelData(lead) {
  if (!lead) return null
  if (Array.isArray(lead.addressDetails) && lead.addressDetails.length > 0) {
    const primary = lead.addressDetails.find((d) => d.primary) || lead.addressDetails[0]
    return addressDetailToParcelData(primary, lead)
  }
  return {
    id: lead.parcelId,
    parcelId: lead.parcelId,
    leadId: lead.id,
    address: lead.address || getFullAddress(lead),
    properties: lead.properties || {
      SITUS_ADDR: lead.address || '',
      LATITUDE: lead.lat ?? '',
      LONGITUDE: lead.lng ?? '',
      ...(lead.parcelId ? { PROP_ID: lead.parcelId } : {}),
    },
    lat: lead.lat,
    lng: lead.lng,
  }
}

export function buildLeadPrefillFromParcel(parcelData, skipTrace = null) {
  const rawOwner = parcelData?.properties?.OWNER_NAME || null
  const { firstName, lastName } = splitOwnerName(rawOwner)
  const contact = skipTrace ? skipTraceContactDetails(skipTrace) : normalizeLeadContactsForStorage({})
  const address = getFullAddress(parcelData)
  const parcelId = resolveParcelId(parcelData) || parcelData?.id || null
  const lat = parcelData?.lat ?? (parcelData?.properties?.LATITUDE ? parseFloat(parcelData.properties.LATITUDE) : null)
  const lng = parcelData?.lng ?? (parcelData?.properties?.LONGITUDE ? parseFloat(parcelData.properties.LONGITUDE) : null)
  const properties = parcelData?.properties || null
  return {
    firstName,
    lastName,
    address,
    parcelId,
    lat,
    lng,
    addressDetails: [{
      value: address,
      parcelId,
      lat,
      lng,
      properties,
      primary: true,
    }],
    phone: contact.phone ? formatPhoneDisplay(contact.phone) : '',
    email: contact.email || '',
    phoneDetails: contact.phoneDetails.map((d) => ({
      ...d,
      value: formatPhoneDisplay(d.value),
    })),
    emailDetails: contact.emailDetails,
    notes: '',
    properties,
  }
}

/** Minimal lead payload for silent create-from-parcel (photo mode, etc.). */
export function buildAutoLeadPayloadFromParcel(parcelData, skipTrace = null) {
  const prefill = buildLeadPrefillFromParcel(parcelData, skipTrace)
  const address = (prefill.address || parcelData?.address || '').trim()
  if (!address) throw new Error('Could not determine parcel address')
  let firstName = (prefill.firstName || '').trim()
  let lastName = (prefill.lastName || '').trim()
  if (!firstName && !lastName) lastName = 'Property'
  return withNormalizedLeadData({
    firstName,
    lastName,
    address,
    ...skipTraceContactDetails(skipTrace),
    notes: '',
    parcelId: prefill.parcelId,
    lat: prefill.lat,
    lng: prefill.lng,
    properties: prefill.properties,
  })
}
