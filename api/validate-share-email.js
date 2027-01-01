import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'
import { DEV_BYPASS_KNOWN_EMAILS } from './_lib/devBypassUsers.js'
import { authenticate } from './_lib/auth.js'
import { rateLimit } from './_lib/rateLimit.js'

/**
 * Validates that an email belongs to a known user (owner or shared-with in our lists).
 * Without Firebase Admin SDK we can only check against users present in our lists data.
 * GET /api/validate-share-email?email=user@example.com
 * Returns { valid: true } or { valid: false }
 */

let kv = null
let kvAvailable = false

if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
  try {
    const kvModule = await import('@vercel/kv')
    kv = kvModule.kv
    kvAvailable = true
  } catch (e) {
    kvAvailable = false
  }
} else if (process.env.REDIS_URL) {
  try {
    const { connectRedisClient } = await import('./_lib/redisClient.js')
    kv = await connectRedisClient('validate-share-email')
    kvAvailable = true
  } catch (e) {
    kvAvailable = false
  }
}

const KV_KEY_LISTS = 'user_lists'
const KV_KEY_PIPELINES = 'user_pipelines'

async function getAllLists() {
  if (!kvAvailable || !kv) return []
  try {
    const data = await kv.get(KV_KEY_LISTS)
    const lists = typeof data === 'string' ? (data ? JSON.parse(data) : null) : data
    return Array.isArray(lists) ? lists : []
  } catch (e) {
    return []
  }
}

async function getAllPipelines() {
  if (!kvAvailable || !kv) return []
  try {
    const data = await kv.get(KV_KEY_PIPELINES)
    const pipelines = typeof data === 'string' ? (data ? JSON.parse(data) : null) : data
    return Array.isArray(pipelines) ? pipelines : []
  } catch (e) {
    return []
  }
}

function buildKnownEmails(lists, pipelines = []) {
  const emails = new Set()
  for (const list of lists) {
    const owner = (list.ownerEmail || '').toLowerCase().trim()
    if (owner) emails.add(owner)
    const shared = list.sharedWith || []
    for (const e of shared) {
      const s = (e || '').toLowerCase().trim()
      if (s) emails.add(s)
    }
  }
  for (const pipe of pipelines) {
    const owner = (pipe.ownerEmail || '').toLowerCase().trim()
    if (owner) emails.add(owner)
    const shared = pipe.sharedWith || []
    for (const e of shared) {
      const s = (e || '').toLowerCase().trim()
      if (s) emails.add(s)
    }
  }
  return emails
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })

  const { user, allowDevBypass } = await authenticate(req)

  if (!user) {
    return sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
  }

  // Throttle to blunt email-enumeration via repeated probes.
  const rl = await rateLimit({ key: `validate-email:${user.uid}`, limit: 120, windowSec: 3600 })
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfter))
    return sendJson(res, 429, { valid: false, error: 'Too many lookups. Please slow down.' })
  }

  const email = (req.query?.email || '').toLowerCase().trim()
  if (!email) {
    return sendJson(res, 400, { valid: false, error: 'Email is required' })
  }

  try {
    const [lists, pipelines] = await Promise.all([getAllLists(), getAllPipelines()])
    const knownEmails = buildKnownEmails(lists, pipelines)
    if (user?.email) knownEmails.add(user.email) // current user is always valid
    if (allowDevBypass) {
      for (const e of DEV_BYPASS_KNOWN_EMAILS) knownEmails.add(e)
    }
    const valid = knownEmails.has(email)

    return sendJson(res, 200, { valid })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('validate-share-email error', err)
    return sendJson(res, 500, { valid: false, error: err.message })
  }
}
