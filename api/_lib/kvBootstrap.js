/**
 * Shared KV / Redis bootstrap for serverless routes.
 * Attaches error handlers so Redis socket failures do not crash vercel dev.
 * The node-redis client rewrites lowercase SET options (ex/px/nx/xx) to the
 * uppercase names node-redis actually applies. See redisSetOptions.js.
 */

import { wrapNodeRedisSet } from './redisSetOptions.js'

let kv = null
let kvAvailable = false

if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
  try {
    const kvModule = await import('@vercel/kv')
    kv = kvModule.kv
    kvAvailable = true
  } catch (e) {
    console.warn('[kv] Vercel KV init failed:', e?.message || e)
    kvAvailable = false
  }
} else if (process.env.REDIS_URL) {
  try {
    const { connectRedisClient } = await import('./redisClient.js')
    kv = wrapNodeRedisSet(await connectRedisClient('kv'))
    kv.on('error', () => {
      kvAvailable = false
    })
    kvAvailable = true
  } catch (e) {
    console.warn('[kv] Redis connect failed:', e?.message || e)
    kv = null
    kvAvailable = false
  }
}

export { kv, kvAvailable }
