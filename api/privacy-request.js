/**
 * POST /api/privacy-request
 * Stores an access or deletion request. knockscout.com has no mail server,
 * so the privacy page collects requests here instead of a mailbox.
 */
import { rateLimit } from './_lib/rateLimit.js'

let kv = null
const KEY = 'privacy_requests'

async function getKv() {
  if (kv) return kv
  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) return null
  const mod = await import('@vercel/kv')
  kv = mod.kv
  return kv
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown'
  const limited = await rateLimit({ key: `privacy-request:${ip}`, limit: 5, windowSec: 3600 })
  if (!limited.allowed) return res.status(429).json({ error: 'Try again later' })

  const email = String(req.body?.email || '').trim().toLowerCase()
  const message = String(req.body?.message || '').trim().slice(0, 2000)
  const kind = ['access', 'deletion', 'correction'].includes(req.body?.kind) ? req.body.kind : 'access'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 8) {
    return res.status(400).json({ error: 'A valid email and a short description are required' })
  }

  const store = await getKv()
  if (!store) return res.status(503).json({ error: 'Privacy requests are not available right now' })
  const existing = (await store.get(KEY)) || []
  const next = [
    { id: `pr_${Date.now()}`, kind, email, message, createdAt: new Date().toISOString() },
    ...existing,
  ].slice(0, 200)
  await store.set(KEY, next)
  return res.status(200).json({ ok: true })
}
