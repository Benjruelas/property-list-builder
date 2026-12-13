import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3'
import { getLeadByIdIndexed } from './_lib/leadLookup.js'
import { allowedReportPhotoIds } from './_lib/publicReportPayload.js'
import { loadReportContext } from './_lib/publicReportAccess.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

let _s3
function s3() {
  if (_s3) return _s3
  _s3 = new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  })
  return _s3
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' })

  try {
    const token = String(req.query.token || '').trim()
    const photoId = String(req.query.photoId || '').trim()
    const variant = String(req.query.variant || 'full').trim()

    if (!token) return sendJson(res, 400, { error: 'token is required' })
    if (!photoId) return sendJson(res, 400, { error: 'photoId is required' })

    const ctx = await loadReportContext(token)
    if (ctx.error) return sendJson(res, ctx.status || 404, { error: ctx.error })

    const { report } = ctx

    const allowed = allowedReportPhotoIds(report)
    if (!allowed.has(photoId)) {
      return sendJson(res, 403, { error: 'Photo not in this report' })
    }

    const lead = await getLeadByIdIndexed(report.leadId)
    const photo = (lead?.photos || []).find((p) => p.id === photoId)
    if (!photo) return sendJson(res, 404, { error: 'Photo not found' })

    const imgKey =
      variant === 'thumb'
        ? photo.annotatedThumbnailKey || photo.thumbnailKey || photo.annotatedKey || photo.key
        : photo.annotatedKey || photo.key

    if (!imgKey) return sendJson(res, 404, { error: 'Photo file not found' })

    const r = await s3().send(new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: imgKey,
    }))
    const chunks = []
    for await (const c of r.Body) chunks.push(c)
    const body = Buffer.concat(chunks)

    res.setHeader('Content-Type', r.ContentType || 'image/jpeg')
    res.setHeader('Cache-Control', 'public, max-age=3600')
    return res.status(200).send(body)
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
      return sendJson(res, 404, { error: 'Photo file not found' })
    }
    console.error('public-report-photo error', err)
    return sendJson(res, 500, { error: 'Internal server error' })
  }
}
