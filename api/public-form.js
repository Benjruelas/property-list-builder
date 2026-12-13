import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { canonicalFormPdfKey, canonicalFormSubmissionPdfKey } from './_lib/formPdfKey.js'
import { Resend } from 'resend'
import {
  findInviteByToken,
  markInviteSubmitted,
  recordInviteView,
  getAllTemplates,
  appendSubmission,
  getAllSubmissions,
  saveAllSubmissions,
  isValidEmail,
  escapeHtml,
  sanitizeFilename,
  mergeInviteValues,
} from './_lib/formInvites.js'
import { enforceIpRateLimit } from './_lib/rateLimit.js'
import { optionalAuth } from './_lib/apiAuth.js'
import { shouldRecordRecipientView } from './_lib/quoteView.js'
import { decodeSubmittedPdf } from './_lib/pdfBase64.js'
import { resolvePublicDocumentBranding } from './_lib/senderBranding.js'
import { serverAcceptanceConsent } from './_lib/quoteAcceptance.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

/**
 * Vercel Serverless Function - token-gated public form access (no auth).
 *
 * GET  ?token=           → safe form metadata for fill UI
 * GET  ?token=&pdf=1     → stream original PDF
 * POST { token, pdfBase64, values, consent, submitterEmail? } → submit completed form
 */

const resend = new Resend(process.env.RESEND_API_KEY)
const DEFAULT_FROM = 'KnockScout <onboarding@resend.dev>'
const FROM_ADDRESS = process.env.FORMS_FROM_EMAIL || process.env.RESEND_FROM_EMAIL || DEFAULT_FROM
const MAX_PDF_BYTES = 8 * 1024 * 1024

const recentSubmitAttempts = new Map()
const SUBMIT_COOLDOWN_MS = 5000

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

async function loadTemplate(templateId) {
  const templates = await getAllTemplates()
  return templates.find((t) => t.id === templateId) || null
}

function inviteErrorStatus(error) {
  if (error === 'not_found') return 404
  if (error === 'submitted' || error === 'expired' || error === 'revoked') return 410
  return 400
}

function inviteErrorMessage(error) {
  if (error === 'not_found') return 'Form link not found'
  if (error === 'submitted') return 'This form has already been submitted'
  if (error === 'revoked') return 'This form link is no longer valid. Ask the sender for a new link.'
  if (error === 'expired') return 'This form link has expired'
  return 'Invalid form link'
}

async function streamPdfFromR2(key) {
  const r = await s3().send(new GetObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
  }))
  const chunks = []
  for await (const c of r.Body) chunks.push(c)
  return Buffer.concat(chunks)
}

async function uploadSubmissionPdf(key, buf) {
  if (!key || !buf?.length) return false
  if (!process.env.R2_BUCKET_NAME) return false
  try {
    await s3().send(new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      Body: buf,
      ContentType: 'application/pdf',
    }))
    return true
  } catch (e) {
    console.warn('form submission PDF upload failed', e.message)
    return false
  }
}

async function sendCompletionEmail(payload) {
  if (!process.env.RESEND_API_KEY) return { delivered: false, skipped: true }
  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { error } = await resend.emails.send(payload)
      if (!error) return { delivered: true, attempts: attempt + 1 }
      lastError = error
    } catch (err) {
      lastError = err
    }
  }
  console.error('Resend submit error:', lastError?.message || lastError)
  return { delivered: false, error: lastError?.message || 'email failed', attempts: 2 }
}

function stripSignatureValues(values, fields) {
  const stripped = {}
  const fieldsById = new Map((fields || []).map((f) => [f.id, f]))
  for (const [fieldId, value] of Object.entries(values || {})) {
    const field = fieldsById.get(fieldId)
    if (field && field.type === 'signature') {
      stripped[fieldId] = value ? '[signature]' : ''
    } else if (typeof value === 'boolean') {
      stripped[fieldId] = value
    } else {
      stripped[fieldId] = value == null ? '' : String(value)
    }
  }
  return stripped
}

export const config = {
  api: { bodyParser: { sizeLimit: '10mb' } }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()

  if (await enforceIpRateLimit(req, res, { name: 'public-form', limit: 120, windowSec: 60 })) return

  try {
    if (req.method === 'GET') {
      const token = String(req.query.token || '').trim()
      if (!token) return sendJson(res, 400, { error: 'token is required' })

      const { invite, error } = await findInviteByToken(token)
      if (error) {
        return sendJson(res, inviteErrorStatus(error), { error: inviteErrorMessage(error) })
      }

      const template = await loadTemplate(invite.templateId)
      const pdfKey = template
        ? canonicalFormPdfKey(template.ownerId, template.id)
        : null
      if (!template || !pdfKey) {
        return sendJson(res, 404, { error: 'Form template not found' })
      }

      if (req.query.pdf === '1' || req.query.pdf === 'true') {
        try {
          const body = await streamPdfFromR2(pdfKey)
          res.setHeader('Content-Type', 'application/pdf')
          res.setHeader('Cache-Control', 'private, no-store')
          return res.status(200).send(body)
        } catch (e) {
          if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) {
            return sendJson(res, 404, { error: 'PDF not found' })
          }
          throw e
        }
      }

      // Metadata GET counts as a view (not the PDF stream — fill UI loads both).
      // Owner/sender loads of the same invite do not count as recipient opens.
      let viewedInvite = invite
      const viewer = await optionalAuth(req)
      const recordView = shouldRecordRecipientView({
        viewerUid: viewer?.uid,
        ownerId: invite.ownerId,
        senderUid: invite.sentByUid,
      })
      try {
        const viewResult = recordView
          ? await recordInviteView(token)
          : { ok: false, invite, isFirst: false }
        if (viewResult.ok) {
          viewedInvite = viewResult.invite
          if (viewResult.isFirst) {
            const ownerEmail = (invite.ownerEmail || '').trim().toLowerCase()
            const viewerEmail = (invite.recipientEmail || '').trim().toLowerCase()
            const templateName = template.name || 'Form'
            try {
              const { notifyFormViewed } = await import('./_lib/pushUtils.js')
              await notifyFormViewed(ownerEmail, {
                formName: templateName,
                viewerEmail,
                templateId: invite.templateId,
                inviteId: invite.id,
              })
            } catch (e) {
              console.warn('form view push notify', e.message)
            }
            try {
              const { logTeamActivity, teamIdsFromResource } = await import('./_lib/activityLog.js')
              const teamIds = teamIdsFromResource(template || {})
              if (teamIds.length > 0) {
                await logTeamActivity({
                  teamIds,
                  actor: { email: viewerEmail },
                  type: 'form.viewed',
                  summary: `${viewerEmail || 'Someone'} viewed form "${templateName}"`,
                  entity: { kind: 'form', templateId: invite.templateId, inviteId: invite.id },
                  nav: { type: 'form', templateId: invite.templateId },
                })
              }
            } catch (e) {
              console.warn('form view activity log', e.message)
            }
          }
        }
      } catch (e) {
        console.warn('form view tracking', e.message)
      }

      let branding = null
      try {
        branding = await resolvePublicDocumentBranding({
          ownerId: invite.ownerId || template.ownerId,
          ownerEmail: invite.ownerEmail || template.ownerEmail || '',
          invite,
          document: template,
        })
      } catch {
        branding = null
      }

      return sendJson(res, 200, {
        templateName: template.name || 'Form',
        branding,
        fields: template.fields || [],
        recipientEmail: viewedInvite.recipientEmail,
        message: viewedInvite.message || '',
        prefillValues: viewedInvite.prefillValues || {},
        lockedFieldIds: Object.keys(viewedInvite.prefillValues || {}),
        status: viewedInvite.status,
        expiresAt: viewedInvite.expiresAt,
        viewedAt: viewedInvite.viewTracking?.firstViewedAt || null,
        requiresSubmitterEmail: !isValidEmail(String(viewedInvite.recipientEmail || '').trim()),
      })
    }

    if (req.method === 'POST') {
      const { token, pdfBase64, values, consent, submitterEmail } = req.body || {}
      const normalizedToken = String(token || '').trim()
      if (!normalizedToken) return sendJson(res, 400, { error: 'token is required' })

      const lastAttempt = recentSubmitAttempts.get(normalizedToken)
      if (lastAttempt && Date.now() - lastAttempt < SUBMIT_COOLDOWN_MS) {
        return sendJson(res, 429, { error: 'Please wait before submitting again' })
      }
      const decoded = decodeSubmittedPdf(pdfBase64, MAX_PDF_BYTES)
      if (decoded.error) return sendJson(res, decoded.status, { error: decoded.error })
      const buf = decoded.buf

      // Validate invite + email gate before marking submitted.
      const { invite: pendingInvite, error: inviteLookupError } = await findInviteByToken(normalizedToken)
      if (inviteLookupError) {
        return sendJson(res, inviteErrorStatus(inviteLookupError), {
          error: inviteErrorMessage(inviteLookupError),
        })
      }

      const inviteRecipientEmail = (pendingInvite.recipientEmail || '').trim().toLowerCase()
      const bodySubmitterEmail = String(submitterEmail || '').trim().toLowerCase()
      const requiresSubmitterEmail = !isValidEmail(inviteRecipientEmail)
      if (requiresSubmitterEmail && !isValidEmail(bodySubmitterEmail)) {
        return sendJson(res, 400, {
          error: 'Email is required to receive a copy of the completed form',
        })
      }

      const consentRecord = serverAcceptanceConsent(consent)
      if (!consentRecord) {
        return sendJson(res, 400, { error: 'Consent is required' })
      }
      recentSubmitAttempts.set(normalizedToken, Date.now())

      const invite = pendingInvite
      const template = await loadTemplate(invite.templateId)
      const templateName = template?.name || 'Form'
      const filename = `${sanitizeFilename(templateName)}_${Date.now()}.pdf`

      const ownerEmail = (invite.ownerEmail || template?.ownerEmail || '').trim().toLowerCase()
      const senderEmail = (invite.sentByEmail || '').trim().toLowerCase()
      const recipientEmail = isValidEmail(inviteRecipientEmail)
        ? inviteRecipientEmail
        : (isValidEmail(bodySubmitterEmail) ? bodySubmitterEmail : '')
      const submitterEmailFinal = isValidEmail(bodySubmitterEmail)
        ? bodySubmitterEmail
        : recipientEmail

      const recipients = [...new Set(
        [ownerEmail, senderEmail, recipientEmail, submitterEmailFinal].filter(isValidEmail),
      )]

      const mergedValues = mergeInviteValues(invite, values)
      const submissionId = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
      const pdfKey = canonicalFormSubmissionPdfKey(
        invite.ownerId || template?.ownerId,
        invite.templateId,
        submissionId,
      )
      let storedPdfKey = null
      if (pdfKey) {
        const uploaded = await uploadSubmissionPdf(pdfKey, buf)
        if (uploaded) storedPdfKey = pdfKey
      }

      const submission = {
        id: submissionId,
        templateId: invite.templateId,
        ownerId: invite.ownerId,
        submittedAt: new Date().toISOString(),
        recipientEmail: recipientEmail || null,
        recipientPhone: invite.recipientPhone || null,
        leadId: invite.leadId || null,
        leadName: invite.leadName || null,
        sentCopyToSender: false,
        source: 'public_link',
        inviteId: invite.id,
        submitterEmail: submitterEmailFinal || null,
        pdfKey: storedPdfKey,
        values: stripSignatureValues(mergedValues, template?.fields),
        consent: consentRecord,
        emailDelivery: { status: 'pending' },
      }
      const saved = await appendSubmission(submission)
      if (!saved) {
        recentSubmitAttempts.delete(normalizedToken)
        return sendJson(res, 500, { error: 'Could not save the submission. The link is still usable.' })
      }

      const markResult = await markInviteSubmitted(normalizedToken)
      if (!markResult.ok) {
        return sendJson(res, inviteErrorStatus(markResult.reason), {
          error: inviteErrorMessage(markResult.reason),
        })
      }

      let emailResult = { delivered: false, skipped: true }
      if (recipients.length > 0) {
        emailResult = await sendCompletionEmail({
          from: FROM_ADDRESS,
          to: recipients,
          subject: `Completed form: ${templateName}`,
          html: `
          <p>The form <strong>${escapeHtml(templateName)}</strong> has been completed and submitted.</p>
          <p>The completed PDF is attached.</p>
        `,
          attachments: [{ filename, content: buf }],
        })
        submission.emailDelivery = emailResult.delivered
          ? { status: 'sent', attempts: emailResult.attempts }
          : { status: 'failed', attempts: emailResult.attempts || 0, error: emailResult.error || null }
        try {
          const allSubs = await getAllSubmissions()
          const idx = allSubs.findIndex((row) => row.id === submission.id)
          if (idx !== -1) {
            allSubs[idx] = { ...allSubs[idx], emailDelivery: submission.emailDelivery }
            await saveAllSubmissions(allSubs)
          }
        } catch (e) {
          console.warn('form email status save', e.message)
        }
      }

      try {
        const { notifyFormSubmitted } = await import('./_lib/pushUtils.js')
        await notifyFormSubmitted(ownerEmail, {
          formName: templateName,
          submitterEmail: submitterEmailFinal || recipientEmail,
          templateId: invite.templateId,
          inviteId: invite.id,
          submissionId: submission.id,
          pdfKey: storedPdfKey,
        })
      } catch (e) {
        console.warn('form submit push notify', e.message)
      }

      try {
        const { logTeamActivity, teamIdsFromResource } = await import('./_lib/activityLog.js')
        const teamIds = teamIdsFromResource(template || {})
        if (teamIds.length > 0) {
          await logTeamActivity({
            teamIds,
            actor: { email: submitterEmailFinal || recipientEmail },
            type: 'form.submitted',
            summary: `${submitterEmailFinal || recipientEmail || 'Someone'} submitted form "${templateName}"`,
            entity: {
              kind: 'form',
              templateId: invite.templateId,
              inviteId: invite.id,
              submissionId: submission.id,
              pdfKey: storedPdfKey,
            },
            nav: {
              type: 'formSubmitted',
              templateId: invite.templateId,
              inviteId: invite.id,
              submissionId: submission.id,
              pdfKey: storedPdfKey,
              templateName,
            },
          })
        }
      } catch (e) {
        console.warn('form submit activity log', e.message)
      }

      return sendJson(res, 200, {
        success: true,
        submissionId: submission.id,
        emailDelivered: !!emailResult.delivered,
      })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('public-form error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
