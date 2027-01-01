/**
 * Idempotency helpers for side-effecting operations (webhooks, email, PDF, offline outbox).
 */

import { createHash } from 'crypto'
import { kv, kvAvailable } from './kvBootstrap.js'

function sendJson(res, status, body) {
  return res.status(status).json(body)
}

/** Replay blobs larger than this are stored as a summary, not the full body. */
export const MAX_IDEMPOTENT_BYTES = 8192

const HEAVY_KEYS = new Set([
  'photos',
  'files',
  'activity',
  'notes',
  'phoneDetails',
  'emailDetails',
  'skipTrace',
  'skipTraced',
  'raw',
  'image',
  'thumbnail',
  'blob',
  'attachments',
])

const PREFIX = 'idempotency:'
const RESPONSE_PREFIX = 'idempotency-res:'

export async function claimIdempotencyKey(key, { ttlSec = 86400 } = {}) {
  if (!key) return true
  if (!kvAvailable || !kv) return true
  const full = `${PREFIX}${key}`
  try {
    if (typeof kv.set === 'function') {
      const opts = ttlSec ? { nx: true, ex: ttlSec } : { nx: true }
      const ok = await kv.set(full, '1', opts)
      return ok === 'OK' || ok === true
    }
  } catch {
    return true
  }
  return true
}

export async function claimStripeEvent(eventId) {
  return claimIdempotencyKey(`stripe:${eventId}`, { ttlSec: 7 * 86400 })
}

function responseKey(key) {
  return `${RESPONSE_PREFIX}${key}`
}

export async function getIdempotentResponse(key) {
  if (!key || !kvAvailable || !kv) return null
  try {
    const raw = await kv.get(responseKey(key))
    if (!raw) return null
    if (typeof raw === 'string') return JSON.parse(raw)
    return raw
  } catch {
    return null
  }
}

function summarizeLead(lead) {
  if (!lead || typeof lead !== 'object') return null
  return {
    id: lead.id ?? null,
    parcelId: lead.parcelId ?? null,
    status: lead.status ?? null,
    updatedAt: lead.updatedAt ?? null,
  }
}

function stripHeavy(value, depth = 0) {
  if (depth > 6 || value == null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    const slice = value.length > 25 ? value.slice(0, 25) : value
    return slice.map((item) => stripHeavy(item, depth + 1))
  }
  const next = {}
  for (const [key, child] of Object.entries(value)) {
    if (HEAVY_KEYS.has(key)) continue
    next[key] = stripHeavy(child, depth + 1)
  }
  return next
}

function slimError(err) {
  if (!err || typeof err !== 'object') return err
  return {
    index: err.index ?? null,
    id: err.id ?? err.leadId ?? null,
    message: typeof err.message === 'string' ? err.message.slice(0, 180) : null,
  }
}

/**
 * Lead creates and lead imports were persisted as the full response, including
 * photo blobs. A single key reached ~393KB and none of them expired.
 * Over-cap bodies keep ids and small fields. Import `created` arrays keep ids only.
 */
export function compactIdempotentBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { truncated: true }
  if (Array.isArray(body.created)) {
    const created = body.created
    return {
      created: created.slice(0, 100).map((lead) => (
        lead && typeof lead === 'object' ? { id: lead.id ?? null } : { id: null }
      )),
      createdCount: created.length,
      errors: Array.isArray(body.errors) ? body.errors.slice(0, 20).map(slimError) : [],
      ...(body.rateLimit != null ? { rateLimit: body.rateLimit } : {}),
      truncated: true,
    }
  }
  if (body.lead && typeof body.lead === 'object') {
    const stripped = { lead: stripHeavy(body.lead), truncated: true }
    if (JSON.stringify(stripped).length <= MAX_IDEMPOTENT_BYTES - 64) return stripped
    return { lead: summarizeLead(body.lead), truncated: true }
  }
  if (Array.isArray(body.leads)) {
    return {
      leads: body.leads.slice(0, 100).map(summarizeLead),
      count: body.leads.length,
      truncated: true,
    }
  }
  return { ...stripHeavy(body), truncated: true }
}

function tinySummary(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { truncated: true }
  if (Array.isArray(body.created)) return { createdCount: body.created.length, truncated: true }
  if (body.lead && typeof body.lead === 'object') {
    return { lead: summarizeLead(body.lead), truncated: true }
  }
  return { truncated: true }
}

export function buildIdempotentPayload(status, body) {
  const full = JSON.stringify({ status, body })
  if (Buffer.byteLength(full) <= MAX_IDEMPOTENT_BYTES) return full
  const compact = JSON.stringify({ status, body: compactIdempotentBody(body), truncated: true })
  if (Buffer.byteLength(compact) <= MAX_IDEMPOTENT_BYTES) return compact
  const hash = createHash('sha256').update(full).digest('hex')
  return JSON.stringify({
    status,
    truncated: true,
    hash,
    body: tinySummary(body),
  })
}

export async function storeIdempotentResponse(key, status, body, { ttlSec = 86400 } = {}) {
  if (!key || !kvAvailable || !kv) return
  try {
    const payload = buildIdempotentPayload(status, body)
    if (ttlSec) {
      await kv.set(responseKey(key), payload, { ex: ttlSec })
    } else {
      await kv.set(responseKey(key), payload)
    }
  } catch (e) {
    console.warn('[idempotency] store response failed', e?.message || e)
  }
}

/**
 * Read Idempotency-Key from request headers (case-insensitive).
 */
export function readIdempotencyKey(req) {
  const headers = req?.headers || {}
  const raw =
    headers['idempotency-key']
    || headers['Idempotency-Key']
    || headers['IDEMPOTENCY-KEY']
  if (!raw) return null
  const key = String(Array.isArray(raw) ? raw[0] : raw).trim().slice(0, 200)
  return key || null
}

/**
 * Begin an idempotent mutation. Call before side effects.
 * If `{ replay: true }`, the response was already written — return immediately.
 *
 * @returns {Promise<{ key: string|null, replay: boolean }>}
 */
export async function beginIdempotent(req, res, scope) {
  const clientKey = readIdempotencyKey(req)
  if (!clientKey) return { key: null, replay: false }

  const scopedKey = `${scope}:${clientKey}`
  const cached = await getIdempotentResponse(scopedKey)
  if (cached && typeof cached.status === 'number') {
    sendJson(res, cached.status, cached.body)
    return { key: scopedKey, replay: true }
  }

  const claimed = await claimIdempotencyKey(scopedKey, { ttlSec: 86400 })
  if (!claimed) {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 50 * (i + 1)))
      const again = await getIdempotentResponse(scopedKey)
      if (again && typeof again.status === 'number') {
        sendJson(res, again.status, again.body)
        return { key: scopedKey, replay: true }
      }
    }
    sendJson(res, 409, { error: 'Idempotent request in progress. Retry shortly.' })
    return { key: scopedKey, replay: true }
  }

  return { key: scopedKey, replay: false }
}

/** Persist the successful response for later replays. */
export async function finishIdempotent(key, status, body) {
  if (!key) return
  await storeIdempotentResponse(key, status, body, { ttlSec: 86400 })
}

/**
 * Run a mutating handler exactly once per Idempotency-Key.
 * On replay, returns the stored JSON response.
 *
 * @param {object} req
 * @param {object} res
 * @param {string} scope - e.g. 'lists', 'leads', 'paths'
 * @param {() => Promise<{ status?: number, body: object }>} handler
 *   Handler must return { status, body } and NOT write to res itself.
 */
export async function withIdempotency(req, res, scope, handler) {
  const idem = await beginIdempotent(req, res, scope)
  if (idem.replay) return res

  const result = await handler()
  const status = result?.status || 200
  const body = result?.body ?? result
  await finishIdempotent(idem.key, status, body)
  return sendJson(res, status, body)
}
