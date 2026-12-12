import { describe, expect, it } from 'vitest'
import { collectOwnerEmails, normalizeShareEmail, unknownShareEmails } from '../shareEmails.js'

describe('share emails', () => {
  it('matches a plus-addressed account that owns another resource', () => {
    const email = 'zm7g6jts+ks-solo2@mail.grokbot.com'
    expect(normalizeShareEmail(`  ${email.toUpperCase()} `)).toBe(email)
    expect(normalizeShareEmail(email)).not.toContain(' ')
    const known = collectOwnerEmails([
      { ownerEmail: email },
    ])
    expect(unknownShareEmails([email], known)).toEqual([])
  })

  it('still rejects an email that belongs to nobody', () => {
    const known = collectOwnerEmails([{ ownerEmail: 'owner@example.com' }])
    expect(unknownShareEmails(['zm7g6jts+ks-solo2@mail.grokbot.com'], known)).toEqual([
      'zm7g6jts+ks-solo2@mail.grokbot.com',
    ])
  })
})
