import Stripe from 'stripe'
import {
  findQuoteInviteByToken,
  getAllQuoteInvites,
  saveAllQuoteInvites,
  escapeHtml,
} from './_lib/quoteInvites.js'
import {
  commitQuoteCheckoutSession,
  commitQuoteClientResponse,
  getQuoteById,
  updateQuoteAtIndex,
} from './_lib/quoteStore.js'
import { parseQuotePreviewToken } from './_lib/previewToken.js'
import { optionalAuth } from './_lib/apiAuth.js'
import { shouldRecordQuoteView } from './_lib/quoteView.js'
import { enforceIpRateLimit } from './_lib/rateLimit.js'
import { syncQuotePaymentOnPaid, syncQuoteToDealOnAccept } from './_lib/syncQuoteToDeal.js'
import {
  computeQuoteTotals,
  publicQuoteLineItem,
  resolveAcceptedLineIds,
} from './_lib/quoteMath.js'
import { logTeamActivity } from './_lib/activityLog.js'
import { resolvePublicDocumentBranding } from './_lib/senderBranding.js'
import { buildQuotePdfBuffer, safeQuotePdfFilename } from './_lib/buildQuotePdf.js'
import { buildQuotePublicPath } from './_lib/publicLinks.js'
import { ESIGN_DISCLOSURE, texasNoticesForQuote } from '../shared/complianceNotices.js'
import {
  acceptanceStamp,
  buildAcceptanceRecord,
  buildAcceptedSnapshot,
  normalizeSignerName,
  quoteForClientRender,
  quoteValidUntilExpired,
  requestClientMeta,
  serverAcceptanceConsent,
} from './_lib/quoteAcceptance.js'
import { getAllTeams, loadTeamsForUser } from './_lib/teams.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'

const stripeKey = process.env.STRIPE_SECRET_KEY
const stripe = stripeKey ? new Stripe(stripeKey) : null

function resolveOrigin(req) {
  const proto = req.headers['x-forwarded-proto'] || 'https'
  const host = req.headers['x-forwarded-host'] || req.headers.host || ''
  if (host) return `${proto}://${host}`
  return req.headers.origin || 'https://localhost'
}

async function ownerTeamIds(ownerId) {
  try {
    const teams = loadTeamsForUser(await getAllTeams(), ownerId)
    return teams.map((team) => team.id).filter(Boolean)
  } catch {
    return []
  }
}

async function publicQuotePayload(quote, invite, { selectedOptionalIds = [], token = '' } = {}) {
  const display = quoteForClientRender(quote)
  const optionalIds = (display.lineItems || []).filter((l) => l.isOptional).map((l) => l.id)
  const locked = display.status === 'accepted' || display.status === 'paid'
  const totals = computeQuoteTotals(display.lineItems || [], display.taxRate || 0, {
    selectedOptionalIds: locked
      ? (display.acceptedLineIds || []).filter((id) => optionalIds.includes(id))
      : selectedOptionalIds,
    discountAmount: display.discountAmount,
    discountPercent: display.discountPercent,
  })
  const requiredOnly = computeQuoteTotals(display.lineItems || [], display.taxRate || 0, {
    selectedOptionalIds: [],
    discountAmount: display.discountAmount,
    discountPercent: display.discountPercent,
  })
  let branding = null
  try {
    branding = await resolvePublicDocumentBranding({
      ownerId: quote.ownerId,
      ownerEmail: quote.ownerEmail || '',
      invite,
      document: quote,
      createdByName: quote.createdByName || '',
    })
  } catch {
    branding = null
  }

  const business = branding?.business || null
  const expired = !locked && quoteValidUntilExpired(display.validUntil, brandingTimeZone(branding))
  const notices = texasNoticesForQuote({
    profile: business,
    insuranceJob: !!display.insuranceJob,
    total: locked ? (display.acceptedTotal ?? totals.total) : totals.total,
    saleDate: display.issueDate || display.createdAt,
    acceptedAt: quote.acceptance?.acceptedAt || '',
    accepted: locked,
  })
  const terms = [display.terms, business?.warranty, business?.paymentTerms, business?.depositTerms]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join('\n\n')

  return {
    title: display.title,
    quoteNumber: display.quoteNumber || '',
    issueDate: display.issueDate || '',
    revision: display.revision || 1,
    revisionNotice: display.status === 'sent' || display.status === 'viewed' ? (display.revisionNotice || '') : '',
    expired,
    clientName: quote.clientName,
    recipientEmail: invite.recipientEmail,
    message: invite.message || '',
    lineItems: (display.lineItems || []).map(publicQuoteLineItem).filter(Boolean),
    subtotal: totals.subtotal,
    discount: totals.discount || 0,
    discountAmount: display.discountAmount || 0,
    discountPercent: display.discountPercent || 0,
    taxRate: totals.taxRate,
    taxAmount: totals.taxAmount,
    total: locked ? (display.acceptedTotal ?? totals.total) : totals.total,
    requiredSubtotal: requiredOnly.subtotal,
    requiredTotal: requiredOnly.total,
    optionalLineIds: optionalIds,
    validUntil: display.validUntil,
    terms,
    status: quote.status,
    paymentEnabled: !!quote.paymentEnabled,
    stripeConfigured: !!stripeKey,
    clientResponse: quote.clientResponse || null,
    acceptance: quote.acceptance
      ? {
          signerName: quote.acceptance.signerName,
          acceptedAt: quote.acceptance.acceptedAt,
          statement: acceptanceStamp(quote.acceptance),
        }
      : null,
    paidAt: quote.paidAt || null,
    acceptedLineIds: display.acceptedLineIds || null,
    viewCount: quote.viewTracking?.viewCount || 0,
    preview: invite.preview === true,
    pdfDownloadUrl: invite.preview !== true && token
      ? `/api/public-quote?token=${encodeURIComponent(token)}&download=1`
      : null,
    branding,
    business,
    notices,
    esignDisclosure: ESIGN_DISCLOSURE,
  }
}

function brandingTimeZone(branding) {
  return branding?.business?.timeZone || 'America/Chicago'
}

async function recordQuoteView(quote, index, all, invite) {
  const now = new Date().toISOString()
  const vt = quote.viewTracking || { viewCount: 0 }
  const isFirst = !vt.firstViewedAt
  const updated = {
    ...quote,
    viewTracking: {
      firstViewedAt: vt.firstViewedAt || now,
      lastViewedAt: now,
      viewCount: (vt.viewCount || 0) + 1,
    },
    status: quote.status === 'sent' ? 'viewed' : quote.status,
    updatedAt: now,
  }
  Object.assign(updated, await updateQuoteAtIndex(all, index, updated))

  if (isFirst) {
    try {
      const { notifyQuoteViewed } = await import('./_lib/pushUtils.js')
      await notifyQuoteViewed(quote.ownerEmail, {
        ownerId: quote.ownerId,
        quoteTitle: quote.title,
        clientName: quote.clientName || invite.recipientEmail,
        quoteId: quote.id,
      })
    } catch {
      /* ignore */
    }
    try {
      await logTeamActivity({
        teamIds: await ownerTeamIds(quote.ownerId),
        actor: { email: invite.recipientEmail },
        type: 'quote.viewed',
        summary: `${quote.clientName || invite.recipientEmail} viewed quote "${quote.title || 'Quote'}"`,
        entity: { quoteId: quote.id },
        nav: { panel: 'quotes', quoteId: quote.id },
      })
    } catch {
      /* ignore */
    }
  }

  return updated
}

async function loadQuoteContext(token) {
  const normalized = String(token || '').trim()
  const { invite, index: invIdx, error } = await findQuoteInviteByToken(normalized)

  if (error && error !== 'not_found') {
    if (error === 'revoked') return { error: 'This quote link is no longer active.', status: 410 }
    if (error === 'expired') return { error: 'This quote link has expired.', status: 410 }
  }

  if (!error && invite) {
    const { quote, index, all } = await getQuoteById(invite.quoteId)
    if (!quote) return { error: 'Quote not found', status: 404 }
    return { invite, invIdx, quote, index, all, error: null }
  }

  const signedQuoteId = parseQuotePreviewToken(normalized)
  if (signedQuoteId) {
    const { quote, index, all } = await getQuoteById(signedQuoteId)
    if (!quote) return { error: 'Quote not found', status: 404 }
    const previewInvite = {
      token: normalized,
      quoteId: quote.id,
      preview: true,
      recipientEmail: '',
      message: '',
      status: 'pending',
    }
    return { invite: previewInvite, invIdx: -1, quote, index, all, error: null }
  }

  // Legacy raw `quote.previewToken` KV fallback removed: it bypassed invite
  // expiry/revocation. Access now requires a live invite or a signed preview
  // token (handled above).
  return { error: 'Quote link not found', status: 404 }
}

export const config = {
  maxDuration: 60,
  memory: 1024,
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') return res.status(200).end()

  if (await enforceIpRateLimit(req, res, { name: 'public-quote', limit: 120, windowSec: 60 })) return

  const token = req.query?.token || (typeof req.body === 'object' ? req.body?.token : null)
  if (!token) return sendJson(res, 400, { error: 'token is required' })

  try {
    if (req.method === 'GET') {
      const ctx = await loadQuoteContext(token)
      if (ctx.error) return sendJson(res, ctx.status, { error: ctx.error })

      const download = req.query.download === '1'
      if (download) {
        if (ctx.invite.preview) {
          return sendJson(res, 403, { error: 'PDF download is disabled for preview links' })
        }

        const { quote, invite } = ctx
        let branding = null
        try {
          branding = await resolvePublicDocumentBranding({
            ownerId: quote.ownerId,
            ownerEmail: quote.ownerEmail || '',
            invite,
            document: quote,
            createdByName: quote.createdByName || '',
          })
        } catch {
          branding = null
        }

        const pdfBuf = await buildQuotePdfBuffer({
          quote: quoteForClientRender(quote),
          invite,
          branding,
          acceptance: quote.acceptance || null,
          notices: texasNoticesForQuote({
            profile: branding?.business,
            insuranceJob: !!quote.insuranceJob,
            total: quote.acceptedTotal ?? quote.total,
            saleDate: quote.issueDate,
            acceptedAt: quote.acceptance?.acceptedAt || '',
            accepted: ['accepted', 'paid'].includes(quote.status),
          }),
        })
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader('Content-Disposition', `attachment; filename="${safeQuotePdfFilename(quote.title)}"`)
        return res.status(200).send(pdfBuf)
      }

      const viewer = await optionalAuth(req)
      const updated = shouldRecordQuoteView({
        preview: ctx.invite.preview,
        viewerUid: viewer?.uid,
        ownerId: ctx.quote.ownerId,
        senderUid: ctx.quote.lastSentByUid,
      })
        ? await recordQuoteView(ctx.quote, ctx.index, ctx.all, ctx.invite)
        : ctx.quote
      return sendJson(res, 200, await publicQuotePayload(updated, ctx.invite, { token }))
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
      const action = body.action

      const ctx = await loadQuoteContext(body.token || token)
      if (ctx.error) return sendJson(res, ctx.status, { error: ctx.error })

      if (ctx.invite.preview) {
        return sendJson(res, 403, { error: 'This preview link is read-only' })
      }

      let { quote, invite } = ctx
      const now = new Date().toISOString()

      if (action === 'checkout') {
        if (quoteValidUntilExpired(quote.validUntil, brandingTimeZone(null)) && quote.status !== 'accepted' && quote.status !== 'paid') {
          return sendJson(res, 410, { error: 'This quote has expired' })
        }
        if (quote.status !== 'accepted' && quote.status !== 'paid') {
          return sendJson(res, 400, { error: 'Quote must be accepted before payment' })
        }
        if (quote.status === 'paid') {
          return sendJson(res, 400, { error: 'Quote is already paid' })
        }
        if (!quote.paymentEnabled) {
          return sendJson(res, 400, { error: 'Payment is not enabled for this quote' })
        }
        if (!stripe) {
          return sendJson(res, 503, { error: 'Online payment is not configured' })
        }

        const origin = resolveOrigin(req)
        const quoteToken = invite.token
        const amountCents = Math.round(Number(quote.acceptedTotal ?? quote.total ?? 0) * 100)
        if (amountCents < 50) {
          return sendJson(res, 400, { error: 'Quote total is too low for payment' })
        }

        const session = await stripe.checkout.sessions.create({
          mode: 'payment',
          payment_method_types: ['card'],
          line_items: [
            {
              price_data: {
                currency: 'usd',
                product_data: {
                  name: String(quote.title || 'Quote').slice(0, 200),
                  description: `Quote for ${quote.clientName || invite.recipientEmail}`,
                },
                unit_amount: amountCents,
              },
              quantity: 1,
            },
          ],
          metadata: {
            quoteId: quote.id,
            inviteToken: quoteToken,
            dealId: quote.dealId || '',
            pipelineId: quote.pipelineId || '',
            paymentLineItemId: quote.paymentLineItemId || '',
          },
          success_url: `${origin}${buildQuotePublicPath(quoteToken, { payment: 'success' })}`,
          cancel_url: `${origin}${buildQuotePublicPath(quoteToken, { payment: 'cancel' })}`,
        })

        quote = { ...quote, stripeSessionId: session.id, updatedAt: now }
        const checkout = await commitQuoteCheckoutSession(quote)
        if (!checkout.ok) {
          const body = { error: checkout.error }
          if (checkout.status === 410 && checkout.quote) {
            body.status = checkout.quote.status
            body.clientResponse = checkout.quote.clientResponse
          }
          return sendJson(res, checkout.status, body)
        }
        quote = checkout.quote

        return sendJson(res, 200, { checkoutUrl: session.url })
      }

      const validActions = new Set(['accept', 'decline', 'request_change'])
      if (!validActions.has(action)) {
        return sendJson(res, 400, { error: 'Invalid action' })
      }

      if (['accepted', 'declined', 'paid'].includes(quote.status)) {
        return sendJson(res, 410, {
          error: 'This quote has already been responded to',
          status: quote.status,
          clientResponse: quote.clientResponse,
        })
      }

      const statusMap = {
        accept: 'accepted',
        decline: 'declined',
        request_change: 'change_requested',
      }

      const message = String(body.message || '').slice(0, 4000)
      const selectedOptionalIds = Array.isArray(body.selectedOptionalIds)
        ? body.selectedOptionalIds.filter(Boolean).map(String)
        : []

      const acceptConsent = action === 'accept' ? serverAcceptanceConsent(body.consent) : null
      if (action === 'accept' && !acceptConsent) {
        return sendJson(res, 400, { error: 'Consent is required to accept this quote' })
      }
      const signerName = action === 'accept' ? normalizeSignerName(body.signerName) : null
      if (action === 'accept' && !signerName) {
        return sendJson(res, 400, { error: 'Type your full name to accept this quote' })
      }
      if (action === 'accept' && quoteValidUntilExpired(quote.validUntil, brandingTimeZone(null))) {
        return sendJson(res, 410, { error: 'This quote has expired' })
      }

      if (action === 'accept') {
        const optionalIds = new Set((quote.lineItems || []).filter((l) => l.isOptional).map((l) => l.id))
        for (const id of selectedOptionalIds) {
          if (!optionalIds.has(id)) {
            return sendJson(res, 400, { error: 'Invalid optional line selection' })
          }
        }
      }

      const acceptedLineIds = action === 'accept'
        ? resolveAcceptedLineIds(quote.lineItems, selectedOptionalIds)
        : null
      const acceptedTotals = action === 'accept'
        ? computeQuoteTotals(quote.lineItems, quote.taxRate || 0, {
          selectedOptionalIds,
          discountAmount: quote.discountAmount,
          discountPercent: quote.discountPercent,
        })
        : null
      const snapshot = action === 'accept'
        ? buildAcceptedSnapshot({ ...quote, ...acceptedTotals, total: acceptedTotals.total }, { selectedOptionalIds })
        : null
      const acceptance = action === 'accept'
        ? buildAcceptanceRecord({
          signerName,
          consent: acceptConsent,
          meta: requestClientMeta(req),
          snapshot,
        })
        : null

      quote = {
        ...quote,
        status: statusMap[action],
        revisionNotice: action === 'accept' ? '' : quote.revisionNotice,
        clientResponse: {
          action,
          message,
          respondedAt: now,
          signerName: signerName || undefined,
          selectedOptionalIds: action === 'accept' ? selectedOptionalIds : undefined,
          consent: action === 'accept' ? { version: acceptConsent.version, acceptedAt: acceptConsent.acceptedAt } : undefined,
        },
        acceptedLineIds: acceptedLineIds || quote.acceptedLineIds,
        acceptedSubtotal: acceptedTotals?.subtotal ?? quote.acceptedSubtotal,
        acceptedTax: acceptedTotals?.taxAmount ?? quote.acceptedTax,
        acceptedTotal: acceptedTotals?.total ?? quote.acceptedTotal,
        subtotal: acceptedTotals?.subtotal ?? quote.subtotal,
        taxAmount: acceptedTotals?.taxAmount ?? quote.taxAmount,
        total: acceptedTotals?.total ?? quote.total,
        acceptedSnapshot: snapshot || quote.acceptedSnapshot,
        acceptance: acceptance || quote.acceptance,
        updatedAt: now,
      }
      const committed = await commitQuoteClientResponse(quote)
      if (!committed.ok) {
        return sendJson(res, 410, {
          error: 'This quote has already been responded to',
          status: committed.quote?.status,
          clientResponse: committed.quote?.clientResponse,
        })
      }
      quote = committed.quote

      if (action === 'accept' && quote.pipelineId && quote.dealId) {
        try {
          await syncQuoteToDealOnAccept(quote)
        } catch (e) {
          console.warn('syncQuoteToDealOnAccept failed', e.message)
        }
      }

      try {
        const { notifyQuoteResponded } = await import('./_lib/pushUtils.js')
        await notifyQuoteResponded(quote.ownerEmail, {
          ownerId: quote.ownerId,
          quoteTitle: quote.title,
          action,
          clientName: quote.clientName || invite.recipientEmail,
          message,
          quoteId: quote.id,
        })
      } catch {
        /* ignore */
      }

      try {
        const typeMap = {
          accept: 'quote.accepted',
          decline: 'quote.declined',
          request_change: 'quote.change_requested',
        }
        const who = quote.clientName || invite.recipientEmail || 'Client'
        const quoteLabel = quote.title || 'Quote'
        const actionPhrase = action === 'accept'
          ? 'accepted'
          : action === 'decline'
            ? 'declined'
            : action === 'request_change'
              ? 'requested edits on'
              : 'updated'
        await logTeamActivity({
          teamIds: await ownerTeamIds(quote.ownerId),
          actor: { email: invite.recipientEmail },
          type: typeMap[action],
          summary: `${who} ${actionPhrase} ${quoteLabel}`,
          entity: { quoteId: quote.id, message },
          nav: { panel: 'quotes', quoteId: quote.id },
        })
      } catch {
        /* ignore */
      }

      const canPay = action === 'accept' && quote.paymentEnabled && quote.status !== 'paid' && !!stripeKey
      return sendJson(res, 200, {
        ok: true,
        status: quote.status,
        canPay,
        stripeConfigured: !!stripeKey,
        quote: await publicQuotePayload(quote, invite, { token: body.token || token }),
      })
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    console.error('public-quote error', err)
    return sendJson(res, 500, { error: 'Internal server error' })
  }
}

/** Called from stripe webhook after successful payment */
export async function markQuotePaidFromStripe(metadata, paymentIntentId) {
  const quoteId = metadata?.quoteId
  if (!quoteId) return { ok: false }

  const { quote, index, all } = await getQuoteById(quoteId)
  if (!quote) return { ok: false }
  if (quote.status === 'paid') return { ok: true, quote }

  const now = new Date().toISOString()
  const updated = {
    ...quote,
    status: 'paid',
    paidAt: now,
    stripePaymentIntentId: paymentIntentId || null,
    updatedAt: now,
  }
  Object.assign(updated, await updateQuoteAtIndex(all, index, updated))

  if (quote.pipelineId && quote.dealId) {
    await syncQuotePaymentOnPaid(updated)
  }

  try {
    const { notifyQuotePaid } = await import('./_lib/pushUtils.js')
    await notifyQuotePaid(updated.ownerEmail, {
      ownerId: updated.ownerId,
      quoteTitle: updated.title,
      clientName: updated.clientName,
      amount: updated.acceptedTotal ?? updated.total,
      quoteId: updated.id,
    })
  } catch {
    /* ignore */
  }

  try {
    await logTeamActivity({
      teamIds: await ownerTeamIds(quote.ownerId),
      actor: { email: quote.clientEmail },
      type: 'quote.paid',
      summary: `Quote "${quote.title || 'Quote'}" paid (${quote.clientName || 'client'})`,
      entity: { quoteId: quote.id },
      nav: { panel: 'quotes', quoteId: quote.id },
    })
  } catch {
    /* ignore */
  }

  return { ok: true, quote: updated }
}
