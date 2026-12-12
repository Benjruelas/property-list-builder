import { describe, expect, it } from 'vitest'
import {
  buildTeamInviteEmailHtml,
  buildTeamInviteSubject,
  sendTeamInviteEmail,
} from '../teamInviteEmail.js'

describe('team invite email', () => {
  it('names the team and the person who invited them', () => {
    const html = buildTeamInviteEmailHtml({
      teamName: 'QA Team <script>',
      invitedByEmail: 'owner@example.com',
      appOrigin: 'https://knockscout.app',
    })
    expect(html).toContain('QA Team &lt;script&gt;')
    expect(html).toContain('owner@example.com')
    expect(html).toContain('https://knockscout.app')
    expect(html).not.toContain('<script>')
    expect(buildTeamInviteSubject('QA Team')).toBe("You're invited to QA Team on KnockScout")
  })

  it('sends through the injected client and reports failure without throwing', async () => {
    const sent = []
    const ok = await sendTeamInviteEmail({
      to: 'member@example.com',
      teamName: 'QA Team',
      invitedByEmail: 'owner@example.com',
      client: { emails: { send: async (payload) => { sent.push(payload); return { data: { id: 'em_1' } } } } },
    })
    expect(ok).toEqual({ emailSent: true, id: 'em_1' })
    expect(sent[0].to).toEqual(['member@example.com'])
    expect(sent[0].from).toContain('KnockScout')

    const failed = await sendTeamInviteEmail({
      to: 'member@example.com',
      teamName: 'QA Team',
      client: { emails: { send: async () => { throw new Error('resend down') } } },
    })
    expect(failed.emailSent).toBe(false)
  })
})
