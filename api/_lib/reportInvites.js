/**
 * KV storage for public photo report links.
 */

import { generatePublicInviteToken } from './publicLinks.js'

export const REPORT_INVITES_KV_KEY = 'photo_report_invites'
export const REPORT_INVITE_EXPIRY_DAYS = 30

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

let fallbackInvites = []

export async function getAllReportInvites() {
  if (!kvAvailable || !kv) return fallbackInvites
  try {
    const data = await kv.get(REPORT_INVITES_KV_KEY)
    const parsed = typeof data === 'string' ? (data ? JSON.parse(data) : null) : data
    const result = Array.isArray(parsed) ? parsed : []
    fallbackInvites = result
    return result
  } catch {
    return fallbackInvites
  }
}

export async function saveAllReportInvites(invites) {
  const { pruneDeadReportInvites } = await import('./invitePrune.js')
  const pruned = pruneDeadReportInvites(invites)
  fallbackInvites = pruned
  if (!kvAvailable || !kv) return
  try {
    await kv.set(REPORT_INVITES_KV_KEY, pruned).catch(() => kv.set(REPORT_INVITES_KV_KEY, JSON.stringify(pruned)))
  } catch (e) {
    console.warn('report invites KV save failed', e.message)
  }
}

export function generateReportToken() {
  return generatePublicInviteToken()
}

/** Report share links stay valid until the report (and invite) is deleted. */
export function isReportInviteExpired(_invite) {
  return false
}

export async function revokeReportInvitesForReport(reportId) {
  const normalized = String(reportId || '').trim()
  if (!normalized) return 0
  const all = await getAllReportInvites()
  const now = new Date().toISOString()
  let revoked = 0
  const next = all.map((inv) => {
    if (String(inv.reportId || '') !== normalized || inv.status === 'revoked') return inv
    revoked += 1
    return { ...inv, status: 'revoked', revokedAt: now, revokedReason: 'owner' }
  })
  if (revoked > 0) await saveAllReportInvites(next)
  return revoked
}

/** Remove every invite for a report so its public URL stops resolving. */
export async function deleteReportInvitesForReport(reportId) {
  const normalized = String(reportId || '').trim()
  if (!normalized) return 0
  const all = await getAllReportInvites()
  const next = all.filter((inv) => String(inv.reportId || '') !== normalized)
  const removed = all.length - next.length
  if (removed > 0) await saveAllReportInvites(next)
  return removed
}

export async function findReportInviteByToken(token) {
  const normalized = String(token || '').trim()
  if (!normalized || normalized.length < 8) {
    return { invite: null, index: -1, error: 'not_found' }
  }
  const all = await getAllReportInvites()
  const index = all.findIndex((inv) => inv.token === normalized)
  if (index === -1) return { invite: null, index: -1, error: 'not_found' }
  const invite = all[index]
  if (invite.status === 'revoked') return { invite, index, error: 'revoked' }
  if (invite.status === 'expired') return { invite, index, error: 'expired' }
  if (isReportInviteExpired(invite)) return { invite, index, error: 'expired' }
  return { invite, index, error: null }
}

export function isValidReportEmail(e) {
  return typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim())
}

export function supersedePendingReportInvites(allInvites, { reportId, recipientEmail, keepToken }) {
  const normalizedRecipient = String(recipientEmail || '').trim().toLowerCase()
  const normalizedReportId = String(reportId || '')
  const now = new Date().toISOString()
  let supersededCount = 0

  const next = (allInvites || []).map((inv) => {
    if (
      inv.token !== keepToken &&
      String(inv.reportId) === normalizedReportId &&
      String(inv.recipientEmail || '').trim().toLowerCase() === normalizedRecipient &&
      inv.status === 'pending' &&
      !isReportInviteExpired(inv)
    ) {
      supersededCount++
      return { ...inv, status: 'revoked', revokedAt: now, revokedReason: 'superseded' }
    }
    return inv
  })

  return { invites: next, supersededCount }
}

export function hasPriorReportInvite(allInvites, { reportId, recipientEmail }) {
  const normalizedRecipient = String(recipientEmail || '').trim().toLowerCase()
  const normalizedReportId = String(reportId || '')
  return (allInvites || []).some(
    (inv) =>
      String(inv.reportId) === normalizedReportId &&
      String(inv.recipientEmail || '').trim().toLowerCase() === normalizedRecipient
  )
}

export function findActivePreviewReportInvite(allInvites, { reportId, ownerId }) {
  const normalizedReportId = String(reportId || '')
  const normalizedOwnerId = String(ownerId || '')
  return (allInvites || []).find(
    (inv) =>
      inv.preview === true &&
      inv.status === 'pending' &&
      !isReportInviteExpired(inv) &&
      String(inv.reportId) === normalizedReportId &&
      String(inv.ownerId) === normalizedOwnerId
  ) || null
}

export function findActiveReportInviteByToken(allInvites, { token, reportId, ownerId }) {
  const normalizedToken = String(token || '').trim()
  const normalizedReportId = String(reportId || '')
  const normalizedOwnerId = String(ownerId || '')
  if (!normalizedToken || normalizedToken.length < 8) return null
  const invite = (allInvites || []).find(
    (inv) =>
      inv.token === normalizedToken &&
      String(inv.reportId) === normalizedReportId &&
      String(inv.ownerId || '') === normalizedOwnerId &&
      inv.status === 'pending' &&
      !inv.preview &&
      !isReportInviteExpired(inv)
  )
  return invite || null
}

export function findActiveLinkOnlyReportInvite(allInvites, { reportId, ownerId }) {
  const normalizedReportId = String(reportId || '')
  const normalizedOwnerId = String(ownerId || '')
  return (allInvites || []).find(
    (inv) =>
      String(inv.reportId) === normalizedReportId &&
      String(inv.ownerId || '') === normalizedOwnerId &&
      String(inv.recipientEmail || '').trim().toLowerCase() === '' &&
      inv.status === 'pending' &&
      !inv.preview &&
      !isReportInviteExpired(inv)
  ) || null
}
