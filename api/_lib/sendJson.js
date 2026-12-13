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
