/**
 * Cron: scan synced user data for upcoming task deadlines and send Web Push.
 * Secured via CRON_SECRET header (Vercel cron) or Authorization Bearer.
 */
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'
import { notifyTaskDeadline } from './_lib/pushUtils.js'
import { assertProductionSecrets } from './_lib/productionSecrets.js'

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
    const { connectRedisClient } = await import('./_lib/redisClient.js')
    kv = await connectRedisClient('cron-task-reminders')
    kvAvailable = true
  } catch {
    kvAvailable = false
  }
}

function isAuthorized(req) {
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = req.headers.authorization || ''
    if (auth === `Bearer ${secret}`) return true
    if (req.headers['x-cron-secret'] === secret) return true
    return false
  }
  // No secret configured: only allow when running locally (dev). In production
  // the Host header is attacker-controllable, so never trust it there.
  if (process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production') {
    return false
  }
  const host = req.headers.host || ''
  return /localhost|127\.0\.0\.1/.test(host)
}

function getLeadMinutes(prefs) {
  const n = parseInt(prefs?.taskDeadlineLeadMinutes, 10)
  return [15, 30, 60].includes(n) ? n : 60
}

function parseTasks(userData) {
  const raw = userData?.leadTasks
  if (!raw) return []
  if (raw?.v === 2 && Array.isArray(raw.tasks)) return raw.tasks
  if (Array.isArray(raw)) return raw
  return []
}

/**
 * Prefer the maintained `push_subscribers` index set (only push-enabled users
 * matter for reminders) to avoid a blocking KEYS scan of every user. Falls back
 * to KEYS for deployments where the set hasn't been populated yet.
 */
async function listUserDataKeys() {
  if (!kvAvailable || !kv) return []
  try {
    const members = typeof kv.sMembers === 'function'
      ? await kv.sMembers('push_subscribers')
      : (typeof kv.smembers === 'function' ? await kv.smembers('push_subscribers') : null)
    if (Array.isArray(members) && members.length) {
      return members.map((uid) => `user_data_${uid}`)
    }
  } catch {
    /* fall through to legacy scan */
  }
  try {
    if (typeof kv.keys === 'function') {
      const keys = await kv.keys('user_data_*')
      return Array.isArray(keys) ? keys : []
    }
  } catch {
    /* scan fallback below */
  }
  const uids = new Set()
  try {
    if (typeof kv.keys === 'function') {
      const emailKeys = await kv.keys('push_by_email:*')
      for (const k of emailKeys || []) {
        const uid = await kv.get(k)
        if (uid) uids.add(uid)
      }
    }
  } catch {
    /* ignore */
  }
  return [...uids].map((uid) => `user_data_${uid}`)
}

/**
 * Persisted, TTL'd dedup so a reminder is sent at most once per task/day even
 * across cold starts and multiple function instances (the old in-memory cache
 * was lost on cold start, causing duplicate pushes).
 */
async function markSentOnce(cacheKey) {
  const key = `reminder_sent:${cacheKey}`
  try {
    if (typeof kv.set === 'function') {
      const opts = { NX: true, EX: 86400 }
      const r = await kv.set(key, '1', opts)
      // node-redis returns 'OK' when set, null when NX fails; @vercel/kv returns 'OK'/null too.
      if (r === null) return false
      if (r === 'OK' || r === true) return true
      // Unknown client behavior: fall back to get/settx.
    }
  } catch {
    /* fall through */
  }
  try {
    const existing = await kv.get(key)
    if (existing) return false
    await kv.set(key, '1')
    if (typeof kv.expire === 'function') await kv.expire(key, 86400)
    return true
  } catch {
    return true
  }
}


export default async function handler(req, res) {
  try {
    assertProductionSecrets(['CRON_SECRET'])
  } catch (e) {
    if (replyIfInvalidJsonBody(res, e)) return
    console.error('cron-task-reminders config error', e.message)
    return sendJson(res, 503, { error: 'Cron not configured' })
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' })
  }
  if (!isAuthorized(req)) {
    return sendJson(res, 401, { error: 'Unauthorized' })
  }
  if (!kvAvailable || !kv) {
    return sendJson(res, 503, { error: 'KV unavailable' })
  }

  const now = Date.now()
  let sent = 0
  let scanned = 0

  try {
    const keys = await listUserDataKeys()
    for (const key of keys) {
      const uid = key.replace(/^user_data_/, '')
      let data
      try {
        const raw = await kv.get(key)
        data = typeof raw === 'string' ? JSON.parse(raw) : raw
      } catch {
        continue
      }
      scanned++
      const prefs = data?.appSettings?.notifications || {}
      if (prefs.pushEnabled !== true || prefs.taskDeadline === false) continue

      const leadMs = getLeadMinutes(prefs) * 60 * 1000
      const email = await kv.get(`push_uid:${uid}`)
      const tasks = parseTasks(data)

      for (const t of tasks) {
        if (t.completed || !t.scheduledAt) continue
        const at = typeof t.scheduledAt === 'number' ? t.scheduledAt : new Date(t.scheduledAt).getTime()
        if (Number.isNaN(at)) continue
        if (now < at - leadMs || now >= at) continue

        const dayKey = new Date(at).toISOString().slice(0, 10)
        const cacheKey = `${uid}:${t.id}:${dayKey}`
        const firstSend = await markSentOnce(cacheKey)
        if (!firstSend) continue

        await notifyTaskDeadline(uid, email, {
          taskTitle: t.title,
          scheduledAt: at,
          taskId: t.id,
        })
        sent++
      }
    }

    return sendJson(res, 200, { ok: true, scanned, sent })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('cron-task-reminders error', err)
    return sendJson(res, 500, { error: err.message })
  }
}
