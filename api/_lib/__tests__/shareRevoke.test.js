import { describe, expect, it } from 'vitest'
import { revokeMatchingShareInvites, sharePreviewUnavailable } from '../resourceShareInvites.js'

describe('share link revoke', () => {
  const invites = [{
    token: 'tok_live',
    resourceType: 'lead',
    resourceId: 'lead-1',
    ownerId: 'owner',
    status: 'pending',
  }]

  it('lets the owner revoke a link and hides a deleted lead', () => {
    const result = revokeMatchingShareInvites(invites, { token: 'tok_live', ownerId: 'owner' })
    expect(result.found).toBe(true)
    expect(result.invites[0].status).toBe('revoked')
    expect(sharePreviewUnavailable('revoked')).toBe(true)
    expect(sharePreviewUnavailable('gone')).toBe(true)
  })

  it('does not let another user revoke the link', () => {
    const result = revokeMatchingShareInvites(invites, { token: 'tok_live', ownerId: 'other' })
    expect(result.found).toBe(false)
    expect(result.invites[0].status).toBe('pending')
  })

  it('revokes every link for a deleted lead', () => {
    const result = revokeMatchingShareInvites(invites, { resourceType: 'lead', resourceId: 'lead-1' })
    expect(result.changed).toBe(true)
    expect(result.invites[0].status).toBe('revoked')
  })
})
