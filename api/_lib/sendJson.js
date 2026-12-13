/**
 * JSON responses for authed routes.
 *
 * Vercel's Node helper res.json() / res.send() hashes the body into an ETag
 * and, when If-None-Match matches, answers 304 itself. That generated 304
 * drops Access-Control-Allow-Origin, and WebKit reports the GET as
 * "due to access control checks." res.end() does not do that.
 */
export function sendJson(res, status, body) {
  const payload = JSON.stringify(body === undefined ? null : body)
  res.statusCode = status
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', 'application/json')
  }
  if (typeof res.removeHeader === 'function') res.removeHeader('ETag')
  res.body = body
  if (typeof res.end === 'function') res.end(payload)
  return res
}

/**
 * Vercel's lazy req.body getter throws statusCode 400 on malformed JSON.
 * A handler catch that answers every throw with 500 hides that 400.
 */
export function isInvalidJsonBodyError(err) {
  if (!err || typeof err !== 'object') return false
  const status = Number(err.statusCode ?? err.status)
  const message = String(err.message || '')
  if (status === 400 && /json/i.test(message)) return true
  if (err.name === 'SyntaxError' && /json/i.test(message)) return true
  return false
}

export function replyIfInvalidJsonBody(res, err) {
  if (!isInvalidJsonBodyError(err)) return false
  sendJson(res, 400, { error: 'Invalid JSON body' })
  return true
}
