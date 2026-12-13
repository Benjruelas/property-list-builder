/**
 * User-scoped pipelines API. All methods require an async getToken() that returns Firebase ID token.
 */

import { canEdit, normalizeResourceVisibility, resolveResourceAccess, userActiveTeam, VISIBILITY } from './access'
import { displayLeadOwnerLabel } from './leadOwner'

const LOCAL_PIPELINE_MIGRATION_PREFIX = 'knockscout_local_pipeline_migrated:'

export function localPipelineMigrationKey(uid) {
  return `${LOCAL_PIPELINE_MIGRATION_PREFIX}${uid || 'anon'}`
}

/** Keep team-task carriers (`leads[].teamTasks`) when hydrating client state. */
export function normalizePipelineForClient(pipeline) {
  if (!pipeline || typeof pipeline !== 'object') return pipeline
  return {
    ...pipeline,
    deals: Array.isArray(pipeline.deals) ? pipeline.deals : [],
    leads: Array.isArray(pipeline.leads) ? pipeline.leads : [],
  }
}

export function dedupePipelinesById(pipelines) {
  if (!Array.isArray(pipelines)) return []
  const byId = new Map()
  for (const p of pipelines) {
    if (!p?.id) continue
    const existing = byId.get(p.id)
    const ts = p.updatedAt || p.createdAt || ''
    const existingTs = existing?.updatedAt || existing?.createdAt || ''
    if (!existing || ts > existingTs) byId.set(p.id, p)
  }
  return [...byId.values()]
}

const DEFAULT_PIPELINE_TITLES = new Set(['deal pipeline', 'pipes'])

function isEmptyPipeline(p) {
  const deals = Array.isArray(p.deals) ? p.deals.length : 0
  const tasks = Array.isArray(p.tasks) ? p.tasks.length : 0
  return deals === 0 && tasks === 0
}

function isDefaultPipelineTitle(title) {
  return DEFAULT_PIPELINE_TITLES.has((title || 'deal pipeline').trim().toLowerCase())
}

/** Drop redundant empty default-titled pipelines per owner (keeps newest). */
export function consolidateRedundantDefaultPipelines(pipelines) {
  const list = dedupePipelinesById(pipelines)
  const removeIds = new Set()
  const byOwner = new Map()

  for (const p of list) {
    if (!p?.ownerId || !isDefaultPipelineTitle(p.title) || !isEmptyPipeline(p)) continue
    const group = byOwner.get(p.ownerId) || []
    group.push(p)
    byOwner.set(p.ownerId, group)
  }

  for (const group of byOwner.values()) {
    if (group.length <= 1) continue
    group.sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''))
    for (let i = 1; i < group.length; i++) removeIds.add(group[i].id)
  }

  if (removeIds.size === 0) return list
  return list.filter((p) => !removeIds.has(p.id))
}

export function normalizePipelineList(pipelines) {
  return consolidateRedundantDefaultPipelines(pipelines)
}

function isTeamPipelineRecord(pipeline) {
  return pipeline?.isTeamPipe === true || String(pipeline?.id || '').startsWith('pipe_team_')
}

function isPrivatePipelineRecord(pipeline) {
  if (isTeamPipelineRecord(pipeline)) return false
  return normalizeResourceVisibility(pipeline)?.visibility === VISIBILITY.PRIVATE
}

/**
 * Picker label so a personal Deals pipe, a teammate's private Deals pipe,
 * and the team Deals pipe are not identical.
 */
export function pipelinePickerLabel(pipeline, { pipelines = [], teams = [], currentUser } = {}) {
  const title = String(pipeline?.title || '').trim() || 'Deals'
  if (isTeamPipelineRecord(pipeline)) {
    const team = (teams || []).find((candidate) => candidate?.id && (
      candidate.id === pipeline?.teamId
      || (pipeline?.teamShares || []).includes(candidate.id)
    ))
    const teamName = String(team?.name || '').trim()
    return teamName ? `Team Pipe — ${teamName}` : 'Team Pipe'
  }
  const mine = Boolean(currentUser?.uid && pipeline?.ownerId === currentUser.uid)
  if (!mine && pipeline?.ownerId && isPrivatePipelineRecord(pipeline)) {
    const owner = displayLeadOwnerLabel(pipeline, { teams }) || 'teammate'
    return `${title} — ${owner}`
  }
  const key = title.toLowerCase()
  const duplicate = (pipelines || []).some((other) => (
    other?.id
    && other.id !== pipeline?.id
    && String(other.title || '').trim().toLowerCase() === key
  ))
  if (mine && duplicate) return `${title} (mine)`
  return title
}

import { getApiBase } from './apiBase'
import { isAuthSessionSignedOut, shouldIgnoreBootLoadError } from './authSession'

/**
 * Owner or collaborator may add/move deals on a pipeline (matches server canEdit).
 */
export function canAddDealsToPipeline(user, pipeline, teams = []) {
  if (!user?.uid || !pipeline) return false
  const team = userActiveTeam(teams, user.uid)
  const access = resolveResourceAccess(pipeline, user, team, teams)
  return canEdit(access)
}

/** Pipes the user can work in (owner/collaborator) — excludes team-admin view-only copies. */
export function pipelinesUserCanWorkIn(user, pipelines, teams = []) {
  if (!user?.uid || !Array.isArray(pipelines)) return []
  return dedupePipelinesById(pipelines).filter((p) => canAddDealsToPipeline(user, p, teams))
}

/** @deprecated use canAddDealsToPipeline */
export function canAddLeadsToPipeline(user, pipeline, teams = []) {
  return canAddDealsToPipeline(user, pipeline, teams)
}

export function canCollaborateOnPipeline(user, pipeline, teams = []) {
  return canAddDealsToPipeline(user, pipeline, teams)
}

let pipelinesListVersion = null

export function resetPipelinesListEtag() {
  pipelinesListVersion = null
}

function pipelinesRequestAborted(error, signal) {
  return signal?.aborted || shouldIgnoreBootLoadError(error)
}

export async function fetchPipelines(getToken, { signal } = {}) {
  // null means the list is unknown (cancelled, signed out, or unauthorized).
  // [] is a successful 200 with no pipelines, which is the only signal that
  // may create a default pipe.
  if (shouldIgnoreBootLoadError() || signal?.aborted) return null
  const token = await getToken()
  // getToken() can resolve after sign-out has cleared the session. Do not send
  // that request: a missing or rejected Authorization header is a CORS failure
  // on WebKit, not a useful 401.
  if (isAuthSessionSignedOut() || signal?.aborted || !token) return null
  const headers = { Authorization: `Bearer ${token}` }
  if (pipelinesListVersion) headers['X-Data-Version'] = pipelinesListVersion
  let res
  try {
    res = await fetch(`${getApiBase()}/pipelines`, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal,
    })
  } catch (error) {
    if (pipelinesRequestAborted(error, signal)) return null
    throw error
  }
  if (pipelinesRequestAborted(null, signal) || res.status === 401) return null
  if (!res.ok) throw new Error('Failed to fetch pipelines')
  const version = res.headers.get('X-Data-Version')
  if (version) pipelinesListVersion = version.trim()
  const data = await res.json()
  if (data?.notModified) return { notModified: true }
  return normalizePipelineList(data.pipelines || []).map(normalizePipelineForClient)
}

/**
 * Boot load. onEnsure runs only after a successful 200 with an empty list.
 * A cancelled or failed read returns without creating.
 */
export async function runPipelineBoot(getToken, { onEnsure, signal } = {}) {
  let result
  try {
    result = await fetchPipelines(getToken, { signal })
  } catch (error) {
    return { action: 'error', created: 0, error }
  }
  if (result == null) return { action: 'abort', created: 0 }
  if (result?.notModified) return { action: 'unchanged', created: 0 }
  if (!Array.isArray(result)) return { action: 'abort', created: 0 }
  if (result.length > 0) return { action: 'loaded', pipelines: result, created: 0 }
  if (typeof onEnsure !== 'function') return { action: 'ensure', created: 0, pipeline: null }
  try {
    const pipeline = await onEnsure()
    if (!pipeline?.id) return { action: 'ensure', created: 0, pipeline: null }
    return { action: 'ensure', created: 1, pipeline }
  } catch (error) {
    return { action: 'error', created: 0, error }
  }
}

async function fetchPipelineApi(url, init) {
  try {
    const res = await fetch(url, init)
    if (shouldIgnoreBootLoadError()) return null
    return res
  } catch (error) {
    if (shouldIgnoreBootLoadError(error)) return null
    throw error
  }
}

export async function createPipeline(getToken, input = {}) {
  if (shouldIgnoreBootLoadError()) return null
  const token = await getToken()
  if (isAuthSessionSignedOut()) return null
  if (!token) throw new Error('Sign in to create pipelines')
  const opts = typeof input === 'string' ? { title: input } : input
  const {
    title = 'Pipes',
    columns,
    deals = [],
    visibility,
    sharedMemberUids,
    teamShares,
    teamId,
    sharedWith,
  } = opts
  const body = { title: String(title || '').trim() || 'Pipes', columns, deals }
  if (visibility !== undefined) body.visibility = visibility
  if (sharedMemberUids !== undefined) body.sharedMemberUids = sharedMemberUids
  if (teamShares !== undefined) body.teamShares = teamShares
  if (teamId !== undefined) body.teamId = teamId
  if (sharedWith !== undefined) body.sharedWith = sharedWith
  let res
  try {
    res = await fetchPipelineApi(`${getApiBase()}/pipelines`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body)
    })
  } catch (error) {
    if (shouldIgnoreBootLoadError(error)) return null
    throw error
  }
  if (!res) return null
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Failed to create pipeline')
  }
  const data = await res.json()
  return data?.pipeline?.id ? data.pipeline : null
}

export async function updatePipeline(getToken, pipelineId, updates = {}) {
  const {
    title,
    columns,
    deals,
    leads,
    sharedWith,
    teamShares,
    teamId,
    visibility,
    sharedMemberUids,
  } = updates
  const token = await getToken()
  if (!token) throw new Error('Sign in to update pipelines')
  const body = { pipelineId }
  if (title !== undefined) body.title = title
  if (columns !== undefined) body.columns = columns
  if (deals !== undefined) body.deals = deals
  if (leads !== undefined) body.deals = leads
  if (sharedWith !== undefined) body.sharedWith = sharedWith
  if (teamShares !== undefined) body.teamShares = teamShares
  if (teamId !== undefined) body.teamId = teamId
  if (visibility !== undefined) body.visibility = visibility
  if (sharedMemberUids !== undefined) body.sharedMemberUids = sharedMemberUids
  const res = await fetchPipelineApi(`${getApiBase()}/pipelines`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body)
  })
  if (!res) return null
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Failed to update pipeline')
  }
  const data = await res.json()
  return data.pipeline
}

export async function deletePipeline(getToken, pipelineId) {
  const token = await getToken()
  if (!token) throw new Error('Sign in to delete pipelines')
  const res = await fetchPipelineApi(`${getApiBase()}/pipelines`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ pipelineId })
  })
  if (!res) return
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Failed to delete pipeline')
  }
}

export async function validateShareEmail(getToken, email) {
  const trimmed = (email || '').trim().toLowerCase()
  if (!trimmed) return { valid: false }
  const token = await getToken()
  if (!token) return { valid: false }
  const base = getApiBase()
  const url = `${base}/validate-share-email?email=${encodeURIComponent(trimmed)}`
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` }
  })
  if (!res.ok) return { valid: false }
  const data = await res.json().catch(() => ({}))
  return { valid: !!data.valid }
}
