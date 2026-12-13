/**
 * Occupancy bbox lookups are off.
 *
 * A Landstats WFS/FeatureServer bbox that asks for owner mailing fields
 * bills one details lookup per returned parcel. Old clients may still
 * request this route. Answer 410 before any R2 read/write or upstream call.
 */

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  res.setHeader('Cache-Control', 'public, max-age=60')
  res.setHeader('X-Parcel-Cache', 'disabled')
  return res.status(410).json({ error: 'Parcel occupancy lookups are disabled' })
}
