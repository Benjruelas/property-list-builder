import { describe, expect, it } from 'vitest'
import { quoteLeadLinkError } from '../quoteLeadLink.js'

describe('quote lead link', () => {
  const lead = { id: 'lead-1', ownerId: 'solo' }

  it('refuses a quote on a lead the caller cannot edit', () => {
    expect(quoteLeadLinkError({ lead: null, access: null })).toBe('Lead not found')
    expect(quoteLeadLinkError({ lead, access: null })).toBe('Lead not found')
  })

  it('allows the lead owner and a teammate who can edit', () => {
    expect(quoteLeadLinkError({ lead, access: 'owner' })).toBeNull()
    expect(quoteLeadLinkError({ lead, access: 'admin_view' })).toBeNull()
  })
})
