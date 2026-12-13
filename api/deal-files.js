import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { requireAuth } from './_lib/apiAuth.js'
import { getAllTeams } from './_lib/teams.js'
import { buildAccessContext, getResourceAccess, canEdit, canView } from './_lib/resourceContext.js'
import { presignedPhotosEnabled, createPresignedPutUrl, createPresignedGetUrl } from './_lib/photoPresign.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

import {
  ENTITY_STORAGE_LIMITS,
  MAX_SINGLE_UPLOAD_BYTES,
  entityStorageError,
  formatStorageBytes,
  sumDealFileBytes,
} from './_lib/uploadLimits.js'

/**
 * Deal file upload/download via R2.
 * - POST: { pipelineId, dealId, fileName, fileBase64, contentType }
 * - GET: ?key=deal-files/... — download
 * - DELETE: { key, pipelineId, dealId } — remove file
 */

let kv = null
let kvAvailable = false

if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
  try {
    const kvModule = await import('@vercel/kv')
    kv = kvModule.kv
    kvAvailable = true
  } catch {
    kvAvailable = false
  }
} else if (process.env.REDIS_URL) {
  try {
    const { createClient } = await import('redis')
    kv = createClient({ url: process.env.REDIS_URL })
    await kv.connect()
    kvAvailable = true
  } catch {
    kvAvailable = false
  }
}

const PIPELINES_KV_KEY = 'user_pipelines'

async function loadPipelinesSnapshot() {
  if (!kvAvailable || !kv) return []
  try {
    const data = await kv.get(PIPELINES_KV_KEY)
    const parsed = typeof data === 'string' ? (data ? JSON.parse(data) : null) : data
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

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

function sanitizeFileName(v) {
  return String(v || 'file').replace(/[^a-zA-Z0-9._\- ]/g, '_').slice(0, 120)
}

async function canAccessPipeline(user, pipelineId, { requireEdit = true } = {}) {
  const [pipelines, allTeams] = await Promise.all([loadPipelinesSnapshot(), getAllTeams()])
  const pipeline = pipelines.find((p) => p.id === pipelineId)
  if (!pipeline) return { allowed: false, pipeline: null }
  const ctx = buildAccessContext(allTeams, user)
  const access = getResourceAccess(pipeline, user, ctx)
  const allowed = requireEdit ? canEdit(access) : canView(access)
  return { allowed, pipeline }
}

export const config = {
  api: { bodyParser: { sizeLimit: '14mb' } }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()

  const user = await requireAuth(req, res)
  if (!user) return

  try {
    if (req.method === 'POST') {
      const { pipelineId, dealId, fileName, fileBase64, contentType, action, size } = req.body || {}
      const pid = sanitizeId(pipelineId)
      const did = sanitizeId(dealId)
      if (!pid || !did) return sendJson(res, 400, { error: 'pipelineId and dealId are required' })

      // Presigned direct-to-R2 upload: avoids proxying base64 bytes through the
      // function (double memory + slow). Client PUTs to uploadUrl then stores
      // the returned file record on the deal.
      if (action === 'presign') {
        if (!presignedPhotosEnabled()) {
          return sendJson(res, 503, { error: 'Direct upload not configured' })
        }
        const declaredSize = Number(size) || 0
        if (declaredSize <= 0) return sendJson(res, 400, { error: 'size is required' })
        if (declaredSize > MAX_SINGLE_UPLOAD_BYTES) {
          return sendJson(res, 413, {
            error: `Single upload must be ${formatStorageBytes(MAX_SINGLE_UPLOAD_BYTES)} or smaller`,
          })
        }

        const { allowed, pipeline } = await canAccessPipeline(user, pid)
        if (!allowed) return sendJson(res, 403, { error: 'Forbidden' })
        const deal = (pipeline.deals || []).find((d) => d.id === did)
        if (!deal) return sendJson(res, 404, { error: 'Deal not found in pipeline' })

        const existingBytes = sumDealFileBytes(deal.files)
        if (existingBytes + declaredSize > ENTITY_STORAGE_LIMITS.deal) {
          return sendJson(res, 413, { error: entityStorageError('deal', ENTITY_STORAGE_LIMITS.deal) })
        }

        const safeName = sanitizeFileName(fileName)
        const fileId = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
        const key = `deal-files/${pipeline.ownerId}/${did}/${fileId}_${safeName}`
        const uploadUrl = await createPresignedPutUrl(key, contentType || 'application/octet-stream', 900)

        const fileRecord = {
          id: fileId,
          name: safeName,
          size: declaredSize,
          key,
          contentType: contentType || 'application/octet-stream',
          uploadedAt: new Date().toISOString(),
        }
        return sendJson(res, 200, {
          uploadUrl,
          file: fileRecord,
          key,
          url: `/api/deal-files?key=${encodeURIComponent(key)}`,
        })
      }

      if (!fileBase64 || typeof fileBase64 !== 'string') {
        return sendJson(res, 400, { error: 'fileBase64 is required' })
      }

      const { allowed, pipeline } = await canAccessPipeline(user, pid)
      if (!allowed) return sendJson(res, 403, { error: 'Forbidden' })
      const deal = (pipeline.deals || []).find((d) => d.id === did)
      if (!deal) return sendJson(res, 404, { error: 'Deal not found in pipeline' })

      const cleaned = fileBase64.replace(/^data:[^;]+;base64,/, '')
      let buf
      try {
        buf = Buffer.from(cleaned, 'base64')
      } catch {
        return sendJson(res, 400, { error: 'Invalid base64 file' })
      }
      if (!buf.length) {
        return sendJson(res, 400, { error: 'Empty file' })
      }
      if (buf.length > MAX_SINGLE_UPLOAD_BYTES) {
        return sendJson(res, 413, {
          error: `Single upload must be ${formatStorageBytes(MAX_SINGLE_UPLOAD_BYTES)} or smaller`,
        })
      }

      const existingBytes = sumDealFileBytes(deal.files)
      if (existingBytes + buf.length > ENTITY_STORAGE_LIMITS.deal) {
        return sendJson(res, 413, { error: entityStorageError('deal', ENTITY_STORAGE_LIMITS.deal) })
      }

      const safeName = sanitizeFileName(fileName)
      const fileId = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
      const key = `deal-files/${pipeline.ownerId}/${did}/${fileId}_${safeName}`

      await s3().send(new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
        Body: buf,
        ContentType: contentType || 'application/octet-stream',
      }))

      const fileRecord = {
        id: fileId,
        name: safeName,
        size: buf.length,
        key,
        contentType: contentType || 'application/octet-stream',
        uploadedAt: new Date().toISOString(),
      }

      const url = `/api/deal-files?key=${encodeURIComponent(key)}`

      try {
        const { logTeamActivity, actorLabel, teamIdsFromResource, dealActivityLabel } = await import('./_lib/activityLog.js')
        const teamIds = teamIdsFromResource(pipeline)
        if (teamIds.length > 0) {
          await logTeamActivity({
            teamIds,
            actor: user,
            type: 'deal.file_uploaded',
            summary: `${actorLabel(user)} uploaded "${safeName}" to deal "${dealActivityLabel(deal)}"`,
            entity: { kind: 'deal', dealId: did, pipelineId: pid, fileId },
            nav: { type: 'deal', dealId: did, pipelineId: pid },
          })
        }
      } catch (e) {
        console.warn('deal file activity log', e.message)
      }

      return sendJson(res, 200, { file: fileRecord, key, url })
    }

    if (req.method === 'GET') {
      const key = String(req.query.key || '')
      if (!key) return sendJson(res, 400, { error: 'key is required' })
      if (!key.startsWith('deal-files/')) return sendJson(res, 400, { error: 'Malformed key' })

      const parts = key.split('/')
      const ownerUid = parts[1]
      const dealId = parts[2]

      let allowed = ownerUid === user.uid
      if (!allowed) {
        const pipelines = await loadPipelinesSnapshot()
        const ctx = buildAccessContext(await getAllTeams(), user)
        for (const p of pipelines) {
          if ((p.deals || []).some((d) => d.id === dealId) && canView(getResourceAccess(p, user, ctx))) {
            allowed = true
            break
          }
        }
      }
      if (!allowed) return sendJson(res, 403, { error: 'Forbidden' })

      // Presigned GET: hand back a short-lived direct R2 URL instead of
      // proxying the bytes through the function.
      if (req.query.format === 'url' && presignedPhotosEnabled()) {
        const url = await createPresignedGetUrl(key, 3600)
        res.setHeader('Cache-Control', 'private, max-age=300')
        return sendJson(res, 200, { url })
      }

      try {
        const r = await s3().send(new GetObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: key,
        }))
        const chunks = []
        for await (const c of r.Body) chunks.push(c)
        const body = Buffer.concat(chunks)
        res.setHeader('Content-Type', r.ContentType || 'application/octet-stream')
        res.setHeader('Cache-Control', 'private, max-age=300')
        return res.status(200).send(body)
      } catch (e) {
        if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) {
          return sendJson(res, 404, { error: 'File not found' })
        }
        throw e
      }
    }

    if (req.method === 'DELETE') {
      const { key, pipelineId } = req.body || {}
      if (!key || typeof key !== 'string') return sendJson(res, 400, { error: 'key is required' })
      const pid = sanitizeId(pipelineId)

      // Validate the key actually belongs to a deal in a pipeline the caller can
      // access. Without this, a collaborator on one pipeline could delete
      // arbitrary R2 objects under deal-files/ (IDOR).
      const keyParts = key.split('/')
      if (keyParts[0] !== 'deal-files') {
        return sendJson(res, 400, { error: 'Invalid key' })
      }
      const ownerFromKey = keyParts[1] || ''
      const dealIdFromKey = sanitizeId(keyParts[2])

      let pipeline = null
      if (pid) {
        const access = await canAccessPipeline(user, pid)
        if (!access.allowed) return sendJson(res, 403, { error: 'Forbidden' })
        pipeline = access.pipeline
        // Key owner segment must match the pipeline owner, and the deal id in
        // the key must be a real deal in this pipeline.
        if (ownerFromKey !== String(pipeline.ownerId)) {
          return sendJson(res, 403, { error: 'Forbidden' })
        }
        const dealExists = (pipeline.deals || []).some((d) => d.id === dealIdFromKey)
        if (!dealExists) {
          return sendJson(res, 403, { error: 'Forbidden' })
        }
      } else if (ownerFromKey !== String(user.uid)) {
        // No pipeline context: only allow deleting the caller's own objects.
        return sendJson(res, 403, { error: 'Forbidden' })
      }

      try {
        await s3().send(new DeleteObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: key,
        }))
      } catch (e) {
        if (e.name !== 'NoSuchKey') throw e
      }

      if (pid) {
        try {
          if (pipeline && dealIdFromKey) {
            const deal = (pipeline.deals || []).find((d) => d.id === dealIdFromKey)
            const { logTeamActivity, actorLabel, teamIdsFromResource, dealActivityLabel } = await import('./_lib/activityLog.js')
            const teamIds = teamIdsFromResource(pipeline)
            const fileName = key.split('/').pop()?.replace(/^\d+_[a-z0-9]+_/, '') || 'file'
            if (teamIds.length > 0 && deal) {
              await logTeamActivity({
                teamIds,
                actor: user,
                type: 'deal.file_deleted',
                summary: `${actorLabel(user)} deleted "${fileName}" from deal "${dealActivityLabel(deal)}"`,
                entity: { kind: 'deal', dealId: dealIdFromKey, pipelineId: pid },
                nav: { type: 'deal', dealId: dealIdFromKey, pipelineId: pid },
              })
            }
          }
        } catch (e) {
          console.warn('deal file delete activity log', e.message)
        }
      }

      return sendJson(res, 200, { message: 'File deleted' })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('deal-files error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
