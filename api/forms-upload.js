import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { authenticate } from './_lib/auth.js'
import { getAllTeams } from './_lib/teams.js'
import { getAllFormTemplates } from './_lib/formTemplateStore.js'
import { buildAccessContext, getResourceAccess, canView } from './_lib/resourceContext.js'
import { canonicalFormPdfKey, isWellFormedFormPdfKey } from './_lib/formPdfKey.js'
import { denyMemberFeature } from './_lib/memberFeatureGate.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

/**
 * Vercel Serverless Function - form PDF upload/download via R2.
 *
 * - POST (auth'd): { templateId, pdfBase64 } → writes to forms/{uid}/{templateId}/original.pdf.
 *   Vercel JSON body cap is ~4.5MB so PDF source should be under ~3MB after base64 overhead.
 *   Returns { key, url } where url is the GET endpoint on this same function.
 * - GET  (auth'd): ?key=forms/{uid}/... → streams the PDF back. Access is
 *   granted to anyone who can view the template (same rules as /api/forms), so
 *   team/shared collaborators can render and fill forms.
 */

const MAX_PDF_BYTES = 6 * 1024 * 1024 // hard cap before Vercel rejects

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

function sanitizeId(v) {
  return String(v || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 80)
}

async function streamPdf(res, key) {
  const r = await s3().send(new GetObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
  }))
  const chunks = []
  for await (const c of r.Body) chunks.push(c)
  const body = Buffer.concat(chunks)
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Cache-Control', 'private, max-age=300')
  return res.status(200).send(body)
}

/** True when the requested key belongs to this template. */
function keyBelongsToTemplate(key, template) {
  if (!template) return false
  const registered = String(template.originalPdfKey || '').trim()
  if (registered && registered === key) return true
  const canonical = canonicalFormPdfKey(template.ownerId, template.id)
  return !!(canonical && canonical === key)
}

export const config = {
  api: { bodyParser: { sizeLimit: '6mb' } }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()

  const { user } = await authenticate(req)
  if (!user) return sendJson(res, 401, { error: 'Unauthorized. Sign in and send Authorization: Bearer <token>.' })
  if (await denyMemberFeature(user, res, 'forms')) return

  try {
    if (req.method === 'POST') {
      const { templateId, pdfBase64 } = req.body || {}
      const tid = sanitizeId(templateId)
      if (!tid) return sendJson(res, 400, { error: 'templateId is required' })
      if (!pdfBase64 || typeof pdfBase64 !== 'string') {
        return sendJson(res, 400, { error: 'pdfBase64 is required' })
      }
      const cleaned = pdfBase64.replace(/^data:application\/pdf;base64,/, '')
      let buf
      try {
        buf = Buffer.from(cleaned, 'base64')
      } catch (e) {
        return sendJson(res, 400, { error: 'Invalid base64 PDF' })
      }
      if (!buf.length || buf.length > MAX_PDF_BYTES) {
        return sendJson(res, 413, { error: `PDF must be between 1 byte and ${MAX_PDF_BYTES} bytes` })
      }
      if (buf.slice(0, 4).toString('utf-8') !== '%PDF') {
        return sendJson(res, 400, { error: 'File is not a valid PDF' })
      }

      const key = canonicalFormPdfKey(user.uid, tid)
      await s3().send(new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
        Body: buf,
        ContentType: 'application/pdf',
      }))

      const url = `/api/forms-upload?key=${encodeURIComponent(key)}`
      return sendJson(res, 200, { key, url, size: buf.length })
    }

    if (req.method === 'GET') {
      const key = String(req.query.key || '').trim()
      if (!key) return sendJson(res, 400, { error: 'key is required' })
      if (!isWellFormedFormPdfKey(key)) {
        return sendJson(res, 400, { error: 'Malformed key' })
      }

      const parts = key.split('/')
      const keyOwnerUid = parts[1]
      const templateId = parts[2]

      // Owner fast path: key lives under forms/{uid}/… — do not require a KV
      // template row (local/dev and just-uploaded PDFs still work if KV lags).
      if (keyOwnerUid === user.uid) {
        try {
          return await streamPdf(res, key)
        } catch (e) {
          if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) {
            return sendJson(res, 404, { error: 'PDF not found' })
          }
          throw e
        }
      }

      // Shared / team path: same visibility rules as GET /api/forms.
      const [templates, allTeams] = await Promise.all([
        getAllFormTemplates(),
        getAllTeams(),
      ])
      const template = templates.find((t) => t.id === templateId)
      if (!template || !keyBelongsToTemplate(key, template)) {
        return sendJson(res, 403, { error: 'Forbidden' })
      }
      const ctx = buildAccessContext(allTeams, user)
      const access = getResourceAccess(template, user, ctx)
      if (!canView(access)) {
        return sendJson(res, 403, { error: 'Forbidden' })
      }

      try {
        return await streamPdf(res, key)
      } catch (e) {
        if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) {
          return sendJson(res, 404, { error: 'PDF not found' })
        }
        throw e
      }
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('forms-upload error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
