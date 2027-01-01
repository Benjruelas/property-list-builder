import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'
import { enforceIpRateLimit } from './_lib/rateLimit.js'
import { requireAuth } from './_lib/apiAuth.js'
import { getPhotoReportById, updatePhotoReportAtIndex } from './_lib/reportStore.js'
import { getLeadWithAccess } from './_lib/leadAccess.js'
import { canMutateLeadLinkedResource } from './_lib/leadLinkedAccess.js'
import { resolveSenderBranding } from './_lib/senderBranding.js'
import { buildReportPdfBuffer, reportPdfStorageKey } from './_lib/buildReportPdf.js'
import { r2GetBuffer } from './_lib/ensureReportPdf.js'
import { presignedPhotosEnabled, createPresignedGetUrl } from './_lib/photoPresign.js'
import { REPORT_PDF_VERSION } from './_lib/reportPdfMeta.js'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'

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

export const config = {
  maxDuration: 120,
  memory: 1024,
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })

  const user = await requireAuth(req, res)
  if (!user) return

  if (await enforceIpRateLimit(req, res, { name: 'photo-reports-generate', limit: 30, windowSec: 3600, user })) return

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
    const { reportId } = body
    if (!reportId) return sendJson(res, 400, { error: 'reportId is required' })

    const { report, index, all } = await getPhotoReportById(reportId)
    if (!report || !(await canMutateLeadLinkedResource(user, report))) {
      return sendJson(res, 404, { error: 'Report not found' })
    }

    const { lead } = await getLeadWithAccess(user, report.leadId)
    if (!lead) return sendJson(res, 404, { error: 'Lead not found' })

    const branding = await resolveSenderBranding(user)
    const pdfBuf = await buildReportPdfBuffer({
      report,
      lead,
      branding,
      getImageBuffer: r2GetBuffer,
    })

    const pdfKey = reportPdfStorageKey(report.ownerId || user.uid, report.id)
    await s3().send(new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: pdfKey,
      Body: pdfBuf,
      ContentType: 'application/pdf',
    }))

    const updated = {
      ...report,
      pdfKey,
      pdfVersion: REPORT_PDF_VERSION,
      updatedAt: new Date().toISOString(),
    }
    await updatePhotoReportAtIndex(all, index, updated)

    let pdfDownloadUrl = null
    if (presignedPhotosEnabled()) {
      try {
        pdfDownloadUrl = await createPresignedGetUrl(pdfKey, 3600)
      } catch { /* fall back to proxy URL */ }
    }

    return sendJson(res, 200, {
      report: updated,
      pdfKey,
      pdfUrl: `/api/photo-reports?pdfKey=${encodeURIComponent(pdfKey)}`,
      pdfDownloadUrl,
    })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('photo-reports-generate error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
