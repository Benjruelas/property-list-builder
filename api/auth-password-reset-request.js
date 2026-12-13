/**
 * POST { email } — sends a branded password reset email from @knockscout.com via Resend.
 * Generates a short https://knockscout.app/reset-password?oobCode=… link with Firebase Admin.
 */

import { Resend } from 'resend'
import { applyCors } from './_lib/cors.js'
import { rateLimit } from './_lib/rateLimit.js'
import { isValidEmail, sanitizeHeader } from './_lib/emailSafety.js'
import { createPasswordResetLink } from './_lib/firebaseAdmin.js'
import { sendJson, replyIfInvalidJsonBody } from './_lib/sendJson.js'
import {
  buildPasswordResetEmailHtml,
  buildPasswordResetSubject,
  getAuthFromAddress,
} from './_lib/authEmail.js'
import { createHash } from 'crypto'
import {
  PASSWORD_RESET_AMBIGUOUS_MESSAGE,
  isUnknownPasswordResetAccount,
  passwordResetDeliveryError,
} from './_lib/passwordResetDelivery.js'

const resend = new Resend(process.env.RESEND_API_KEY)

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim()
  }
  return req.socket?.remoteAddress || 'unknown'
}

function emailHash(email) {
  return createHash('sha256').update(String(email).toLowerCase()).digest('hex').slice(0, 16)
}

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'POST, OPTIONS' })

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' })
  }

  const { email: rawEmail } = req.body || {}
  const email = String(rawEmail || '').trim().toLowerCase()

  if (!email || !isValidEmail(email)) {
    return sendJson(res, 400, { error: 'A valid email address is required.' })
  }

  const ip = clientIp(req)
  const ipRl = await rateLimit({ key: `pwd-reset:ip:${ip}`, limit: 20, windowSec: 3600 })
  if (!ipRl.allowed) {
    res.setHeader('Retry-After', String(ipRl.retryAfter))
    return sendJson(res, 429, { error: 'Too many requests. Please try again later.', retryAfter: ipRl.retryAfter })
  }

  const emailRl = await rateLimit({ key: `pwd-reset:email:${emailHash(email)}`, limit: 5, windowSec: 3600 })
  if (!emailRl.allowed) {
    res.setHeader('Retry-After', String(emailRl.retryAfter))
    return sendJson(res, 429, { error: 'Too many reset attempts for this email. Please try again later.', retryAfter: emailRl.retryAfter })
  }

  if (!process.env.RESEND_API_KEY) {
    return sendJson(res, 503, { error: 'Email service not configured.' })
  }

  try {
    const resetLink = await createPasswordResetLink(email)

    const { data, error } = await resend.emails.send({
      from: getAuthFromAddress(),
      to: [email],
      subject: buildPasswordResetSubject(),
      html: buildPasswordResetEmailHtml({ resetLink, recipientEmail: email }),
    })

    const deliveryError = passwordResetDeliveryError({ error, data })
    if (deliveryError) {
      console.error('Password reset email error:', { emailHash: emailHash(email), deliveryError })
      return sendJson(res, 500, { error: 'Failed to send password reset email.' })
    }

    console.info('password reset accepted', { emailHash: emailHash(email), id: data.id })
    return sendJson(res, 200, {
      success: true,
      message: PASSWORD_RESET_AMBIGUOUS_MESSAGE,
    })
  } catch (err) {
    if (replyIfInvalidJsonBody(res, err)) return
    if (isUnknownPasswordResetAccount(err)) {
      console.info('password reset no user', { emailHash: emailHash(email) })
      return sendJson(res, 200, {
        success: true,
        message: PASSWORD_RESET_AMBIGUOUS_MESSAGE,
      })
    }

    const code = err?.code || err?.errorInfo?.code || ''

    if (code === 'auth/invalid-email') {
      return sendJson(res, 400, { error: 'Invalid email address.' })
    }

    console.error('Password reset request error:', err)
    return sendJson(res, 500, { error: 'Failed to send password reset email.' })
  }
}
