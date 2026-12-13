import { Resend } from 'resend'
import { requireAuth } from './_lib/apiAuth.js'
import { getAllTeams } from './_lib/teams.js'
import { getAllFormTemplates } from './_lib/formTemplateStore.js'
import { buildAccessContext, getResourceAccess, canView } from './_lib/resourceContext.js'
import { denyMemberFeature } from './_lib/memberFeatureGate.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'
import {
  getAllInvites,
  saveAllInvites,
  generateToken,
  INVITE_EXPIRY_DAYS,
  isValidEmail,
  escapeHtml,
  supersedePendingInvites,
  hasPriorInviteForRecipient,
  sanitizePrefillValues,
} from './_lib/formInvites.js'
import {
  resolveSendAsSender,
  buildBrandedEmailHtml,
  buildFromAddress,
} from './_lib/senderBranding.js'

/**
 * Vercel Serverless Function - create a single-use public form invite link
 * and email it to a recipient via Resend.
 *
 * POST (auth'd): { templateId, recipientEmail?, recipientPhone?, subject?, message?, skipEmail? }
 * - skipEmail + no recipient → copy-link invite (anonymous one-time URL)
 */

const resend = new Resend(process.env.RESEND_API_KEY)
const DEFAULT_FROM = 'KnockScout <onboarding@resend.dev>'
const FROM_ADDRESS = process.env.FORMS_FROM_EMAIL || process.env.RESEND_FROM_EMAIL || DEFAULT_FROM

function resolveOrigin(req) {
  const proto = req.headers['x-forwarded-proto'] || 'https'
  const host = req.headers['x-forwarded-host'] || req.headers.host || ''
  if (host) return `${proto}://${host}`
  const origin = req.headers.origin
  if (origin) return origin
  return 'https://localhost'
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })

  const user = await requireAuth(req, res)
  if (!user) return
  if (await denyMemberFeature(user, res, 'forms')) return

  try {
    const {
      templateId,
      recipientEmail,
      recipientPhone,
      subject,
      message,
      prefillValues,
      leadId,
      leadName,
      skipEmail,
      senderUid,
    } = req.body || {}
    if (!templateId) return sendJson(res, 400, { error: 'templateId is required' })

    const senderResult = await resolveSendAsSender({ actingUser: user, senderUid })
    if (senderResult.error) {
      return sendJson(res, senderResult.status || 400, { error: senderResult.error })
    }
    const branding = senderResult.branding

    const trimmedEmail = recipientEmail ? String(recipientEmail).trim().toLowerCase() : ''
    const trimmedPhone = recipientPhone ? String(recipientPhone).replace(/\D/g, '').slice(-10) : ''
    const hasEmail = isValidEmail(trimmedEmail)
    const hasPhone = trimmedPhone.length >= 10
    const linkOnly = skipEmail === true && !hasEmail && !hasPhone

    if (!hasEmail && !hasPhone && !linkOnly) {
      return sendJson(res, 400, { error: 'Valid recipientEmail or recipientPhone is required' })
    }
    if (skipEmail !== true && !hasEmail) {
      return sendJson(res, 400, { error: 'recipientEmail is required to send by email' })
    }

    const shouldSendEmail = hasEmail && skipEmail !== true
    if (shouldSendEmail && !process.env.RESEND_API_KEY) {
      return sendJson(res, 500, { error: 'Email service not configured. Please set RESEND_API_KEY.' })
    }

    const [templates, allTeams] = await Promise.all([getAllFormTemplates(), getAllTeams()])
    const template = templates.find((t) => t.id === String(templateId))
    if (!template) return sendJson(res, 404, { error: 'Template not found' })
    if (!template.originalPdfKey) {
      return sendJson(res, 400, { error: 'Template has no PDF source' })
    }

    const ctx = buildAccessContext(allTeams, user)
    if (!canView(getResourceAccess(template, user, ctx))) {
      return sendJson(res, 403, { error: 'You do not have access to this template' })
    }

    const token = generateToken()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000).toISOString()
    const trimmedRecipient = hasEmail ? trimmedEmail : ''
    const safeMessage = String(message || '').slice(0, 4000)
    const templateName = String(template.name || 'Form').slice(0, 200)
    const safeLeadId = leadId ? String(leadId).trim().slice(0, 80) : null
    const safeLeadName = leadName ? String(leadName).trim().slice(0, 200) : null

    const allInvites = await getAllInvites()
    const isResend = hasEmail && hasPriorInviteForRecipient(allInvites, {
      templateId: template.id,
      recipientEmail: trimmedRecipient,
    })
    const safeSubject = String(
      subject || `Please complete: ${templateName}${isResend ? ' (new link)' : ''}`
    ).slice(0, 200)

    const safePrefillValues = sanitizePrefillValues(prefillValues, template.fields || [])
    const prefillCount = Object.keys(safePrefillValues).length

    const invite = {
      id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      token,
      templateId: template.id,
      ownerId: template.ownerId,
      ownerEmail: (template.ownerEmail || user.email || '').toLowerCase(),
      recipientEmail: trimmedRecipient || null,
      recipientPhone: hasPhone ? trimmedPhone : null,
      leadId: safeLeadId,
      leadName: safeLeadName,
      message: safeMessage,
      prefillValues: safePrefillValues,
      status: 'pending',
      createdAt: now.toISOString(),
      expiresAt,
      submittedAt: null,
      sentByUid: senderResult.uid || user.uid,
      sentByEmail: (senderResult.email || user.email || '').toLowerCase() || null,
      sentByName: branding?.senderName || null,
      linkOnly: linkOnly || undefined,
    }

    const { invites: nextInvites } = hasEmail
      ? supersedePendingInvites(allInvites, {
        templateId: template.id,
        recipientEmail: trimmedRecipient,
        keepToken: token,
      })
      : { invites: allInvites }
    nextInvites.push(invite)
    await saveAllInvites(nextInvites)

    const appOrigin = resolveOrigin(req)
    const formLink = `${appOrigin}/?form=${encodeURIComponent(token)}`
    const fillFormLink = (text) => String(text || '').split('{{formLink}}').join(formLink)
    const emailSubject = fillFormLink(safeSubject)
    const emailMessage = fillFormLink(safeMessage)

    if (shouldSendEmail) {
      const senderLabel = branding.senderName
      const recipientLine = trimmedRecipient
        ? `<p style="color:#666;font-size:13px;">This link is for ${escapeHtml(trimmedRecipient)} and expires in ${INVITE_EXPIRY_DAYS} days. It can only be used once.</p>`
        : `<p style="color:#666;font-size:13px;">This link expires in ${INVITE_EXPIRY_DAYS} days and can only be used once.</p>`
      const innerHtml = `
      <p>${escapeHtml(senderLabel)} has asked you to complete a form: <strong>${escapeHtml(templateName)}</strong>.</p>
      ${isResend ? '<p><strong>This is a new link.</strong> Any previous link sent to this address for this form is no longer valid.</p>' : ''}
      ${prefillCount > 0 ? `<p>Some fields have already been filled in. Please complete the remaining fields.</p>` : ''}
      ${emailMessage ? `<p>${escapeHtml(emailMessage).replace(/\n/g, '<br/>')}</p>` : ''}
      <p><a href="${escapeHtml(formLink)}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;">Open form</a></p>
      ${recipientLine}
    `
      const htmlBody = buildBrandedEmailHtml({ branding, bodyHtml: innerHtml })

      const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      const userEmail = typeof senderResult.email === 'string' && EMAIL_RE.test(senderResult.email.trim())
        ? senderResult.email.trim()
        : (typeof user.email === 'string' && EMAIL_RE.test(user.email.trim()) ? user.email.trim() : null)
      const replyTo = (branding.companyEmail && EMAIL_RE.test(branding.companyEmail.trim()))
        ? branding.companyEmail.trim()
        : userEmail

      const { error } = await resend.emails.send({
        from: buildFromAddress(FROM_ADDRESS, branding.businessName),
        to: [trimmedRecipient],
        ...(replyTo ? { replyTo } : {}),
        subject: emailSubject,
        html: htmlBody,
        headers: {
          'X-Entity-Ref-ID': invite.id,
        },
      })

      if (error) {
        console.error('Resend invite error:', error)
        return sendJson(res, 500, { error: 'Failed to send invite email', message: error.message })
      }
    }

    return sendJson(res, 200, {
      inviteId: invite.id,
      expiresAt: invite.expiresAt,
      recipientEmail: trimmedRecipient || null,
      recipientPhone: hasPhone ? trimmedPhone : null,
      formLink,
      isResend,
      emailSent: shouldSendEmail,
    })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('forms-invite error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
