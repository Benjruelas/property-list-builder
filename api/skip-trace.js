import { sendJson } from './_lib/sendJson.js'
/**
 * Skip tracing has been removed from KnockScout.
 * Endpoint kept so old clients receive a clear 410 instead of hanging.
 */
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  return sendJson(res, 410, {
    error: 'Contact lookup / skip tracing is no longer available on KnockScout.',
    code: 'SKIP_TRACE_REMOVED',
  })
}
