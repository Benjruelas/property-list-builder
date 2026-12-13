import { Resend } from 'resend'
import { requireAuth } from './_lib/apiAuth.js'
import {
  generateToken,
  isValidEmail,
  escapeHtml,
  getAllQuoteInvites,
  saveAllQuoteInvites,
  supersedePendingQuoteInvites,
  revokeQuoteInvitesForQuote,
  hasPriorQuoteInvite,
  findActiveQuoteInviteByToken,
  findActiveLinkOnlyQuoteInvite,
} from './_lib/quoteInvites.js'
import { buildQuotePublicUrl, resolvePublicAppOrigin } from './_lib/publicLinks.js'
import { getQuoteById, updateQuoteAtIndex } from './_lib/quoteStore.js'
import { logTeamActivity, actorLabel } from './_lib/activityLog.js'
import {
  resolveSendAsSender,
  buildBrandedEmailHtml,
  buildFromAddress,
} from './_lib/senderBranding.js'
import { rateLimit } from './_lib/rateLimit.js'
import { sanitizeHeader } from './_lib/emailSafety.js'
import { denyMemberFeature } from './_lib/memberFeatureGate.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

const resend = new Resend(process.env.RESEND_API_KEY)
const DEFAULT_FROM = 'KnockScout <onboarding@resend.dev>'
const FROM_ADDRESS = process.env.FORMS_FROM_EMAIL || process.env.RESEND_FROM_EMAIL || DEFAULT_FROM

function findReusableQuoteInvite(allInvites, { quote, ownerId, preferToken }) {
  const normalizedPrefer = String(preferToken || '').trim()
  if (normalizedPrefer) {
    const byToken = findActiveQuoteInviteByToken(allInvites, {
      token: normalizedPrefer,
      quoteId: quote.id,
      ownerId,
    })
    if (byToken) return byToken
  }

  const quoteToken = String(quote.publicToken || '').trim()
  if (quoteToken) {
    const byQuoteToken = findActiveQuoteInviteByToken(allInvites, {
      token: quoteToken,
      quoteId: quote.id,
      ownerId,
    })
    if (byQuoteToken) return byQuoteToken
  }

  return findActiveLinkOnlyQuoteInvite(allInvites, { quoteId: quote.id, ownerId })
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })

  const user = await requireAuth(req, res)
  if (!user) return
  if (await denyMemberFeature(user, res, 'quotes')) return

  const { requirePlanFeature } = await import('./_lib/billingStore.js')
  if (!(await requirePlanFeature(user, res, 'quotes'))) return

  const rl = await rateLimit({ key: `quotes-send:${user.uid}`, limit: 100, windowSec: 3600 })
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfter))
    return sendJson(res, 429, { error: 'Too many sends. Please try again later.', retryAfter: rl.retryAfter })
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
    const { quoteId, recipientEmail, subject, message, recipientPhone, generateOnly, senderUid, token: preferToken } = body
    if (!quoteId) return sendJson(res, 400, { error: 'quoteId is required' })

    const { quote, index, all } = await getQuoteById(quoteId)
    if (!quote || quote.ownerId !== user.uid) {
      return sendJson(res, 404, { error: 'Quote not found' })
    }

    if (body.revoke) {
      const revoked = await revokeQuoteInvitesForQuote(quote.id)
      const cleared = { ...quote, publicToken: null, updatedAt: new Date().toISOString() }
      await updateQuoteAtIndex(all, index, cleared)
      return sendJson(res, 200, { revoked, quote: cleared })
    }

    const sendAs = await resolveSendAsSender({ actingUser: user, senderUid })
    if (sendAs.error) {
      return sendJson(res, sendAs.status || 403, { error: sendAs.error })
    }
    const branding = sendAs.branding
    const senderSnapshot = {
      sentByUid: sendAs.uid,
      sentByName: branding.senderName,
      sentByEmail: sendAs.email || branding.senderEmail || '',
    }

    const trimmedRecipient = String(recipientEmail || '').trim().toLowerCase()
    // Link/preview minting (View as client, copy link) sends generateOnly without an email.
    const linkOnlyMode = generateOnly === true || generateOnly === 'true' || generateOnly === 1
    if (!linkOnlyMode && !isValidEmail(trimmedRecipient)) {
      return sendJson(res, 400, { error: 'Valid recipientEmail is required' })
    }

    const now = new Date()
    const appOrigin = resolvePublicAppOrigin(req)
    const allInvites = await getAllQuoteInvites()
    const linkOnly = linkOnlyMode && !trimmedRecipient
    const inviteOwnerId = quote.ownerId || user.uid
    const reusable = findReusableQuoteInvite(allInvites, {
      quote,
      ownerId: inviteOwnerId,
      preferToken,
    })

    if (linkOnly && reusable) {
      const token = reusable.token
      const quoteLink = buildQuotePublicUrl(appOrigin, token)
      const updatedQuote = {
        ...quote,
        publicToken: token,
        updatedAt: now.toISOString(),
      }
      if (quote.publicToken !== token) {
        const storedQuote = await updateQuoteAtIndex(all, index, updatedQuote)
        Object.assign(updatedQuote, storedQuote)
      }
      return sendJson(res, 200, {
        inviteId: reusable.id,
        expiresAt: null,
        recipientEmail: reusable.recipientEmail || '',
        quoteLink,
        publicUrl: quoteLink,
        token,
        reused: true,
        quote: updatedQuote,
      })
    }

    if (!linkOnlyMode && !process.env.RESEND_API_KEY) {
      return sendJson(res, 500, { error: 'Email service not configured. Please set RESEND_API_KEY.' })
    }

    const token = reusable?.token || generateToken()
    const quoteLink = buildQuotePublicUrl(appOrigin, token)
    const safeMessage = String(message || '').slice(0, 4000)
    const quoteTitle = String(quote.title || 'Quote').slice(0, 200)
    const isResend = trimmedRecipient
      ? hasPriorQuoteInvite(allInvites, { quoteId, recipientEmail: trimmedRecipient })
      : false

    const invite = reusable
      ? {
          ...reusable,
          recipientEmail: trimmedRecipient,
          recipientPhone: recipientPhone ? String(recipientPhone).slice(0, 40) : (reusable.recipientPhone || null),
          smsConsent: recipientPhone && body.smsConsent === true
            ? { acceptedAt: now.toISOString(), version: 'draft-2026-12-12' }
            : (reusable.smsConsent || null),
          message: safeMessage,
          updatedAt: now.toISOString(),
          expiresAt: null,
          ...senderSnapshot,
        }
      : {
          id: `qinv_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
          token,
          quoteId: quote.id,
          ownerId: inviteOwnerId,
          ownerEmail: (quote.ownerEmail || user.email || '').toLowerCase(),
          recipientEmail: trimmedRecipient,
          recipientPhone: recipientPhone ? String(recipientPhone).slice(0, 40) : null,
          smsConsent: recipientPhone && body.smsConsent === true
            ? { acceptedAt: now.toISOString(), version: 'draft-2026-12-12' }
            : null,
          message: safeMessage,
          status: 'pending',
          createdAt: now.toISOString(),
          expiresAt: null,
          ...senderSnapshot,
        }

    const { invites: supersededInvites } = supersedePendingQuoteInvites(allInvites, {
      quoteId: quote.id,
      recipientEmail: trimmedRecipient,
      keepToken: token,
    })

    let nextInvites
    if (reusable) {
      nextInvites = supersededInvites.map((inv) => (inv.token === token ? invite : inv))
    } else {
      nextInvites = [...supersededInvites, invite]
    }
    await saveAllQuoteInvites(nextInvites)

    const updatedQuote = {
      ...quote,
      publicToken: token,
      clientEmail: trimmedRecipient || quote.clientEmail,
      clientPhone: invite.recipientPhone || quote.clientPhone,
      status: quote.status === 'change_requested'
        ? 'sent'
        : (linkOnly ? quote.status : (quote.status === 'draft' ? 'sent' : quote.status)),
      revisionNotice: quote.status === 'change_requested' ? 'Updated quote' : (quote.revisionNotice || ''),
      sentAt: linkOnly ? quote.sentAt : now.toISOString(),
      updatedAt: now.toISOString(),
      lastSentByUid: senderSnapshot.sentByUid,
      lastSentByName: senderSnapshot.sentByName,
      lastSentByEmail: senderSnapshot.sentByEmail,
    }
    Object.assign(updatedQuote, await updateQuoteAtIndex(all, index, updatedQuote))

    if (linkOnlyMode) {
      return sendJson(res, 200, {
        inviteId: invite.id,
        expiresAt: null,
        recipientEmail: trimmedRecipient,
        quoteLink,
        publicUrl: quoteLink,
        token,
        quote: updatedQuote,
      })
    }

    const senderLabel = branding.senderName
    const totalStr = quote.total != null ? `$${Number(quote.total).toFixed(2)}` : ''
    const safeSubject = sanitizeHeader(
      subject || `Quote: ${quoteTitle}`,
      200,
    )
    const innerHtml = `
      <p>${escapeHtml(senderLabel)} has sent you a quote${quoteTitle ? `: <strong>${escapeHtml(quoteTitle)}</strong>` : ''}${totalStr ? ` (${escapeHtml(totalStr)})` : ''}.</p>
      ${safeMessage ? `<p>${escapeHtml(safeMessage).replace(/\n/g, '<br/>')}</p>` : ''}
      <p><a href="${escapeHtml(quoteLink)}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;">View quote</a></p>
      <p style="color:#666;font-size:13px;">This link is for ${escapeHtml(trimmedRecipient)} and stays valid until the quote is deleted.</p>
    `
    const htmlBody = buildBrandedEmailHtml({ branding, bodyHtml: innerHtml })

    const replyEmail = sendAs.email || branding.senderEmail || user.email
    const userEmail = typeof replyEmail === 'string' && isValidEmail(replyEmail) ? replyEmail.trim() : null
    const replyTo = (branding.companyEmail && isValidEmail(branding.companyEmail))
      ? branding.companyEmail.trim()
      : userEmail
    const { error } = await resend.emails.send({
      from: buildFromAddress(FROM_ADDRESS, branding.businessName),
      to: [trimmedRecipient],
      ...(replyTo ? { replyTo } : {}),
      subject: safeSubject,
      html: htmlBody,
      headers: { 'X-Entity-Ref-ID': invite.id },
    })

    if (error) {
      console.error('Resend quote error:', error)
      return sendJson(res, 500, { error: 'Failed to send quote email', message: error.message })
    }

    try {
      await logTeamActivity({
        teamIds: [],
        actor: user,
        type: 'quote.sent',
        summary: `${actorLabel({ ...user, displayName: branding.senderName })} sent quote "${quoteTitle}" to ${trimmedRecipient}`,
        entity: { quoteId: quote.id },
        nav: { panel: 'quotes', quoteId: quote.id },
      })
    } catch {
      /* ignore */
    }

    return sendJson(res, 200, {
      inviteId: invite.id,
      expiresAt: null,
      recipientEmail: trimmedRecipient,
      quoteLink,
      publicUrl: quoteLink,
      token,
      isResend,
      quote: updatedQuote,
    })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('quotes-send error', err)
    return sendJson(res, 500, { error: 'Internal server error', message: err.message })
  }
}
