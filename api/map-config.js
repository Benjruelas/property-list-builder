import { enforceIpRateLimit } from './_lib/rateLimit.js'
import { parseOpenFreeMapFlag } from './_lib/mapConfig.js'

/**
 * Public runtime flags for the map client. Native apps read production, so
 * FLAG_OPENFREEMAP_STREET=0 can disable OpenFreeMap street tiles without a
 * new App Store build (Vercel env change + API deploy).
 */
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  if (await enforceIpRateLimit(req, res, { name: 'map-config', limit: 600, windowSec: 60 })) return

  const openFreeMapStreet = parseOpenFreeMapFlag(process.env.FLAG_OPENFREEMAP_STREET, true)
  res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  return res.status(200).json({ openFreeMapStreet })
}
