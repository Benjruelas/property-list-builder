import { requireAuth } from './_lib/apiAuth.js'
import { isValidWebPushSubscription } from './_lib/pushSubscription.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

/**
 * Register / unregister push endpoints (KV). Supports:
 * - Web Push: POST { subscription: PushSubscription JSON }
 * - Native APNs/FCM: POST { platform: 'ios'|'android', token: string }
 * DELETE — remove all (or one native token when body includes platform+token)
 */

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

function endpointId(subscription) {
  const ep = subscription?.endpoint || ''
  return ep ? ep.slice(-48) : `sub_${Date.now()}`
}

function nativeTokenId(platform, token) {
  const t = String(token || '').replace(/\s/g, '')
  return `${platform}:${t.slice(-48) || Date.now()}`
}

async function loadSubscriptions(uid) {
  try {
    const raw = await kv.get(`push_subs:${uid}`)
    const parsed = typeof raw === 'string' ? (raw ? JSON.parse(raw) : []) : raw
    if (Array.isArray(parsed) && parsed.length) return parsed

    const legacy = await kv.get(`push_sub:${uid}`)
    if (legacy) {
      const sub = typeof legacy === 'string' ? JSON.parse(legacy) : legacy
      if (sub?.endpoint) {
        return [{ id: endpointId(sub), platform: 'web', subscription: sub, updatedAt: new Date().toISOString() }]
      }
    }
  } catch {
    /* ignore */
  }
  return []
}

async function saveSubscriptions(uid, entries) {
  await kv.set(`push_subs:${uid}`, entries).catch(() =>
    kv.set(`push_subs:${uid}`, JSON.stringify(entries))
  )
  const webOnly = entries.filter((e) => e.subscription?.endpoint)
  if (webOnly.length === 1) {
    await kv.set(`push_sub:${uid}`, JSON.stringify(webOnly[0].subscription))
  } else if (webOnly.length === 0) {
    await kv.del(`push_sub:${uid}`)
  }
}

function indexPushSubscriber(uid) {
  return (async () => {
    try {
      if (typeof kv.sAdd === 'function') await kv.sAdd('push_subscribers', uid)
      else if (typeof kv.sadd === 'function') await kv.sadd('push_subscribers', uid)
    } catch { /* ignore */ }
  })()
}

function unindexPushSubscriber(uid) {
  return (async () => {
    try {
      if (typeof kv.sRem === 'function') await kv.sRem('push_subscribers', uid)
      else if (typeof kv.srem === 'function') await kv.srem('push_subscribers', uid)
    } catch { /* ignore */ }
  })()
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') return res.status(200).end()

  const user = await requireAuth(req, res)
  if (!user) return

  if (!kvAvailable || !kv) {
    return sendJson(res, 503, { error: 'Push storage unavailable' })
  }

  let body
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
  } catch {
    return sendJson(res, 400, { error: 'Invalid JSON body' })
  }

  try {
    if (req.method === 'POST') {
      const email = (user.email || '').toLowerCase().trim()
      if (!email) {
        return sendJson(res, 400, { error: 'Account email required for push' })
      }

      const prevEmail = await kv.get(`push_uid:${user.uid}`)
      if (prevEmail && prevEmail !== email) {
        try {
          await kv.del(`push_by_email:${prevEmail}`)
        } catch {
          /* ignore */
        }
      }

      const now = new Date().toISOString()
      const entries = await loadSubscriptions(user.uid)
      const platform = String(body.platform || '').toLowerCase()
      const nativeToken = String(body.token || '').replace(/\s/g, '')

      let entry
      if ((platform === 'ios' || platform === 'android') && nativeToken) {
        const id = nativeTokenId(platform, nativeToken)
        entry = {
          id,
          platform,
          token: nativeToken,
          updatedAt: now,
        }
        const idx = entries.findIndex((e) => e.id === id || (e.platform === platform && e.token === nativeToken))
        if (idx >= 0) entries[idx] = entry
        else entries.push(entry)
      } else {
        const { subscription } = body
        if (!isValidWebPushSubscription(subscription)) {
          return sendJson(res, 400, { error: 'A valid https push subscription with keys is required' })
        }
        const id = endpointId(subscription)
        entry = { id, platform: 'web', subscription, updatedAt: now }
        const idx = entries.findIndex((e) => e.id === id || e.subscription?.endpoint === subscription.endpoint)
        if (idx >= 0) entries[idx] = entry
        else entries.push(entry)
      }

      const maxDevices = 8
      entries.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      while (entries.length > maxDevices) entries.pop()

      await saveSubscriptions(user.uid, entries)
      await kv.set(`push_by_email:${email}`, user.uid)
      await kv.set(`push_uid:${user.uid}`, email)
      await indexPushSubscriber(user.uid)

      return sendJson(res, 200, { ok: true, deviceCount: entries.length })
    }

    if (req.method === 'DELETE') {
      const platform = String(body.platform || '').toLowerCase()
      const nativeToken = String(body.token || '').replace(/\s/g, '')

      if ((platform === 'ios' || platform === 'android') && nativeToken) {
        const entries = await loadSubscriptions(user.uid)
        const next = entries.filter((e) => !(
          (e.platform === platform && e.token === nativeToken)
          || e.id === nativeTokenId(platform, nativeToken)
        ))
        if (next.length === entries.length) {
          // Token not found — still ok
        }
        if (next.length === 0) {
          const email = await kv.get(`push_uid:${user.uid}`)
          await kv.del(`push_subs:${user.uid}`)
          await kv.del(`push_sub:${user.uid}`)
          await kv.del(`push_uid:${user.uid}`)
          if (email) await kv.del(`push_by_email:${email}`)
          await unindexPushSubscriber(user.uid)
        } else {
          await saveSubscriptions(user.uid, next)
        }
        return sendJson(res, 200, { ok: true, deviceCount: next.length })
      }

      const email = await kv.get(`push_uid:${user.uid}`)
      await kv.del(`push_subs:${user.uid}`)
      await kv.del(`push_sub:${user.uid}`)
      await kv.del(`push_uid:${user.uid}`)
      if (email) {
        await kv.del(`push_by_email:${email}`)
      }
      await unindexPushSubscriber(user.uid)
      return sendJson(res, 200, { ok: true })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('push-subscribe error', err)
    return sendJson(res, 500, { error: 'Internal server error' })
  }
}
