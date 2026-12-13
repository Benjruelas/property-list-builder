/**
 * POST /api/privacy-request
 * Stores an access or deletion request. knockscout.com has no mail server,
 * so the privacy page collects requests here instead of a mailbox.
 *
 * Uses the shared Redis client. Production sets REDIS_URL and does not set
 * KV_REST_API_URL / KV_REST_API_TOKEN.
 */
import { rateLimit, clientIp } from './_lib/rateLimit.js'
import { kv, kvAvailable } from './_lib/kvBootstrap.js'
import { sendJson } from './_lib/sendJson.js'

const KEY = 'privacy_requests'

function readRequests(data) {
  if (data == null || data === '') return []
  const parsed = typeof data === 'string' ? JSON.parse(data) : data
  return Array.isArray(parsed) ? parsed : []
}

async function writeRequests(next) {
  try {
    await kv.set(KEY, next)
  } catch {
    await kv.set(KEY, JSON.stringify(next))
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })
  const ip = clientIp(req)
  const limited = await rateLimit({ key: `privacy-request:${ip}`, limit: 5, windowSec: 3600 })
  if (!limited.allowed) return sendJson(res, 429, { error: 'Try again later' })

  const email = String(req.body?.email || '').trim().toLowerCase()
  const message = String(req.body?.message || '').trim().slice(0, 2000)
  const kind = ['access', 'deletion', 'correction'].includes(req.body?.kind) ? req.body.kind : 'access'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 8) {
    return sendJson(res, 400, { error: 'A valid email and a short description are required' })
  }

  if (!kvAvailable || !kv) return sendJson(res, 503, { error: 'Privacy requests are not available right now' })
  const existing = readRequests(await kv.get(KEY))
  const next = [
    { id: `pr_${Date.now()}`, kind, email, message, createdAt: new Date().toISOString() },
    ...existing,
  ].slice(0, 200)
  await writeRequests(next)
  return sendJson(res, 200, { ok: true })
}
