/**
 * node-redis SET only reads EX, PX, EXAT, PXAT, KEEPTTL, NX, XX, and GET.
 * @vercel/kv and most of our callers pass the lowercase Upstash names
 * (ex, px, nx, xx). On the REDIS_URL client those keys are ignored, so the
 * write succeeds with no TTL and NX is not set-if-not-exists.
 *
 * kvBootstrap wraps the node-redis client with wrapNodeRedisSet. @vercel/kv
 * is left alone because it expects lowercase.
 *
 * Callers checked for this casing bug:
 * - idempotency.js claim and store: { nx, ex } — rewritten here
 * - health.js probe and googleBusinessProfile.js pending token: { ex }
 * - googleHandoff.js and teamLivePaths.js: native branch already uses EX;
 *   the other branch uses ex and is rewritten if it hits node-redis
 * - kvOps.kvSetNxPx / kvLock (the W031 quote lock): the native branch already
 *   passes { NX, PX }. This wrapper also rewrites a lowercase { nx, px } if
 *   that branch ever runs against node-redis, and it leaves { NX, PX } intact
 * - expire() is positional (key, seconds) in rateLimit.js and the
 *   cron-task-reminders fallback, so it has no options object to mis-case.
 *   cron-task-reminders markSentOnce already passes { NX, EX }
 * - parcelUpstreamBudget warning flags: native Redis gets { NX, EX };
 *   @vercel/kv gets { nx, ex }. Uppercase is what node-redis applies.
 */

const SET_OPTION_NAMES = {
  ex: 'EX',
  px: 'PX',
  exat: 'EXAT',
  pxat: 'PXAT',
  keepttl: 'KEEPTTL',
  nx: 'NX',
  xx: 'XX',
  get: 'GET',
}

export function normalizeNodeRedisSetOptions(options) {
  if (options == null || typeof options !== 'object' || Array.isArray(options)) return options
  const next = {}
  for (const [key, value] of Object.entries(options)) {
    const canonical = SET_OPTION_NAMES[String(key).toLowerCase()]
    if (canonical) next[canonical] = value
    else next[key] = value
  }
  return next
}

export function wrapNodeRedisSet(client) {
  if (!client || typeof client.set !== 'function' || client.set.__redisSetNormalized) return client
  const original = client.set.bind(client)
  function set(key, value, options) {
    if (options == null) return original(key, value)
    return original(key, value, normalizeNodeRedisSetOptions(options))
  }
  set.__redisSetNormalized = true
  client.set = set
  return client
}
