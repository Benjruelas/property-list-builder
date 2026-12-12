import { Resend } from 'resend'
import { escapeHtml, sanitizeHeader } from './emailSafety.js'
import { getAuthFromAddress } from './authEmail.js'
import { DEFAULT_PUBLIC_WEB_ORIGIN } from './publicLinks.js'

export function buildTeamInviteSubject(teamName) {
  const name = sanitizeHeader(teamName || 'a team', 80)
  return sanitizeHeader(`You're invited to ${name} on KnockScout`, 140)
}

export function buildTeamInviteEmailHtml({ teamName, invitedByEmail, appOrigin }) {
  const safeTeam = escapeHtml(teamName || 'a team')
  const safeBy = escapeHtml(invitedByEmail || 'A teammate')
  const origin = String(appOrigin || DEFAULT_PUBLIC_WEB_ORIGIN).replace(/\/$/, '')
  const safeOrigin = escapeHtml(origin)
  const bodyHtml = `
<p style="margin:0 0 16px;">${safeBy} invited you to join <strong>${safeTeam}</strong> on KnockScout.</p>
<p style="margin:0 0 20px;">Sign in with this email address and accept the invite from Settings. The invite expires in 7 days.</p>
<p style="margin:0 0 24px;text-align:center;">
  <a href="${safeOrigin}" style="display:inline-block;background:#2563eb;color:#ffffff !important;text-decoration:none;font-weight:600;font-size:15px;line-height:1;padding:14px 28px;border-radius:8px;">Open KnockScout</a>
</p>
<p style="margin:0;font-size:13px;color:#71717a;">If you were not expecting this, you can ignore the email.</p>`

  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f4f4f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:24px auto;background:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e4e4e7;">
<tr>
<td style="padding:24px 28px;border-bottom:1px solid #e4e4e7;">
<div style="font-size:20px;font-weight:700;color:#18181b;line-height:1.2;">KnockScout</div>
<div style="font-size:13px;color:#71717a;margin-top:4px;">Team invite</div>
</td>
</tr>
<tr>
<td style="padding:24px 28px;font-size:15px;line-height:1.6;color:#3f3f46;">
${bodyHtml}
</td>
</tr>
<tr>
<td style="padding:16px 28px;background:#fafafa;border-top:1px solid #e4e4e7;font-size:12px;color:#71717a;line-height:1.5;">
KnockScout &middot; <a href="${safeOrigin}" style="color:#71717a;">${safeOrigin.replace(/^https?:\/\//, '')}</a>
</td>
</tr>
</table>
</body>
</html>`
}

/**
 * Send the invite. A missing key or a Resend error does not throw.
 * Pass `client` in tests so this never calls Resend.
 */
export async function sendTeamInviteEmail({
  to,
  teamName,
  invitedByEmail,
  appOrigin,
  client,
} = {}) {
  const email = String(to || '').trim().toLowerCase()
  if (!email) return { emailSent: false, reason: 'missing_email' }
  if (!client && !process.env.RESEND_API_KEY) {
    return { emailSent: false, reason: 'not_configured' }
  }
  const resend = client || new Resend(process.env.RESEND_API_KEY)
  try {
    const { data, error } = await resend.emails.send({
      from: getAuthFromAddress(),
      to: [email],
      subject: buildTeamInviteSubject(teamName),
      html: buildTeamInviteEmailHtml({ teamName, invitedByEmail, appOrigin }),
    })
    if (error) {
      console.error('team invite email error', error.message || error)
      return { emailSent: false, reason: 'send_failed' }
    }
    return { emailSent: true, id: data?.id || null }
  } catch (err) {
    console.error('team invite email failed', err?.message || err)
    return { emailSent: false, reason: 'send_failed' }
  }
}
