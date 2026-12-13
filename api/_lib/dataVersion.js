/**
 * Per-user data version counters for polling.
 *
 * The version travels in X-Data-Version, never a standard ETag. Vercel's edge
 * turns a 200 that carries an ETag into a 304 when If-None-Match matches, and
 * that generated 304 has no Access-Control-Allow-Origin. WebKit then reports
 * the poll as an access-control pageerror.
 */

import { kvHGet, kvHIncrBy } from './kvOps.js'
import { flags } from './flags.js'
import { getAllTeams } from './teams.js'
import { buildAccessContext } from './resourceContext.js'
import { collectAffectedUidsForResource } from './shareIndex.js'
import { sendJson } from './sendJson.js'

export const DATAVER_LEADS = 'dataver:leads'
export const DATAVER_PIPELINES = 'dataver:pipelines'

export async function getUserDataVersion(hash, uid) {
  if (!uid) return '0'
  const v = await kvHGet(hash, uid)
  return v != null ? String(v) : '0'
}

export async function bumpUserDataVersions(hash, uids) {
  const unique = [...new Set((uids || []).filter(Boolean))]
  await Promise.all(unique.map((uid) => kvHIncrBy(hash, uid, 1)))
}

export async function bumpLeadsVersionsForResource(resource, { prevResource = null } = {}) {
  const allTeams = await getAllTeams()
  const uids = new Set()
  for (const r of [resource, prevResource]) {
    if (!r) continue
    for (const uid of collectAffectedUidsForResource(r, allTeams)) uids.add(uid)
  }
  await bumpUserDataVersions(DATAVER_LEADS, [...uids])
}

export async function bumpPipelinesVersionsForResource(resource, { prevResource = null } = {}) {
  const allTeams = await getAllTeams()
  const uids = new Set()
  for (const r of [resource, prevResource]) {
    if (!r) continue
    for (const uid of collectAffectedUidsForResource(r, allTeams)) uids.add(uid)
  }
  await bumpUserDataVersions(DATAVER_PIPELINES, [...uids])
}

export function parseClientDataVersion(req) {
  const headers = req?.headers || {}
  const raw = headers['x-data-version'] || req?.query?.dataVersion || ''
  return String(raw).trim() || null
}

export function applyAuthedJsonResponseHeaders(res) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Access-Control-Expose-Headers', 'X-Data-Version')
}

export async function stampDataVersion(res, hash, uid) {
  if (!flags.VERSIONED_POLL() || res.getHeader('X-Data-Version')) return
  res.setHeader('X-Data-Version', await getUserDataVersion(hash, uid))
}

/**
 * When the client already has this version, answer 200 { notModified: true }.
 * Returns true if the response was sent. Never sets ETag and never returns 304.
 */
export async function replyIfClientHasCurrentVersion(res, req, hash, uid) {
  if (!flags.VERSIONED_POLL()) return false
  const serverVer = await getUserDataVersion(hash, uid)
  res.setHeader('X-Data-Version', serverVer)
  const clientVer = parseClientDataVersion(req)
  if (!clientVer || clientVer !== serverVer) return false
  sendJson(res, 200, { notModified: true })
  return true
}

export default {
  getUserDataVersion,
  bumpUserDataVersions,
  bumpLeadsVersionsForResource,
  bumpPipelinesVersionsForResource,
  parseClientDataVersion,
  applyAuthedJsonResponseHeaders,
  stampDataVersion,
  replyIfClientHasCurrentVersion,
}
