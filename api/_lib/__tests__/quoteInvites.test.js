import { describe, it, expect, beforeEach } from 'vitest'
import {
  findQuoteInviteByToken,
  saveAllQuoteInvites,
  generateToken,
  supersedePendingQuoteInvites,
  hasPriorQuoteInvite,
  findActiveQuoteInviteByToken,
  findActiveLinkOnlyQuoteInvite,
  deleteQuoteInvitesForQuote,
  isInviteExpired,
} from '../quoteInvites.js'

describe('findQuoteInviteByToken', () => {
  beforeEach(async () => {
    await saveAllQuoteInvites([])
  })

  it('resolves generated invite tokens stored in KV', async () => {
    const token = generateToken()
    expect(token).toHaveLength(22)

    const invite = {
      token,
      quoteId: 'quote_abc',
      recipientEmail: 'client@example.com',
      status: 'pending',
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    }
    await saveAllQuoteInvites([invite])

    const result = await findQuoteInviteByToken(token)

    expect(result.error).toBeNull()
    expect(result.invite).toEqual(invite)
    expect(result.index).toBe(0)
  })

  it('returns not_found for tokens shorter than 8 characters', async () => {
    const result = await findQuoteInviteByToken('abc1234')
    expect(result.error).toBe('not_found')
    expect(result.invite).toBeNull()
  })
})

describe('link-only quote invites', () => {
  const future = new Date(Date.now() + 86400000).toISOString()

  it('supersedes prior link-only invites for the same quote', () => {
    const oldToken = 'tok_old_link_only_abc'
    const newToken = 'tok_new_link_only_xyz'
    const invites = [
      {
        token: oldToken,
        quoteId: 'quote_1',
        recipientEmail: '',
        status: 'pending',
        expiresAt: future,
      },
    ]

    const { invites: next, supersededCount } = supersedePendingQuoteInvites(invites, {
      quoteId: 'quote_1',
      recipientEmail: '',
      keepToken: newToken,
    })

    expect(supersededCount).toBe(1)
    expect(next[0].status).toBe('revoked')
  })

  it('tracks prior link-only invites separately from addressed invites', () => {
    const invites = [
      { quoteId: 'quote_1', recipientEmail: '', status: 'pending' },
      { quoteId: 'quote_1', recipientEmail: 'client@example.com', status: 'pending' },
    ]

    expect(hasPriorQuoteInvite(invites, { quoteId: 'quote_1', recipientEmail: '' })).toBe(true)
    expect(hasPriorQuoteInvite(invites, { quoteId: 'quote_1', recipientEmail: 'client@example.com' })).toBe(true)
    expect(hasPriorQuoteInvite(invites, { quoteId: 'quote_1', recipientEmail: 'other@example.com' })).toBe(false)
  })
})

describe('active quote invite lookup', () => {
  const future = new Date(Date.now() + 86400000).toISOString()
  const past = new Date(Date.now() - 86400000).toISOString()

  it('finds active link-only invites for a quote owner', () => {
    const invites = [
      {
        token: 'tok_link_only_active',
        quoteId: 'quote_1',
        ownerId: 'owner_1',
        recipientEmail: '',
        status: 'pending',
        expiresAt: future,
      },
    ]

    expect(findActiveLinkOnlyQuoteInvite(invites, { quoteId: 'quote_1', ownerId: 'owner_1' })?.token)
      .toBe('tok_link_only_active')
  })

  it('reuses the same token by quote publicToken lookup', () => {
    const invites = [
      {
        token: 'tok_public_active',
        quoteId: 'quote_1',
        ownerId: 'owner_1',
        recipientEmail: '',
        status: 'pending',
        expiresAt: future,
      },
    ]

    const found = findActiveQuoteInviteByToken(invites, {
      token: 'tok_public_active',
      quoteId: 'quote_1',
      ownerId: 'owner_1',
    })

    expect(found?.token).toBe('tok_public_active')
    expect(findActiveQuoteInviteByToken(invites, {
      token: 'tok_public_active',
      quoteId: 'quote_1',
      ownerId: 'owner_2',
    })).toBeNull()
  })

  it('keeps pending invites active even when expiresAt is in the past', () => {
    const invites = [
      {
        token: 'tok_legacy_expiry',
        quoteId: 'quote_1',
        ownerId: 'owner_1',
        recipientEmail: '',
        status: 'pending',
        expiresAt: past,
      },
    ]

    expect(findActiveQuoteInviteByToken(invites, {
      token: 'tok_legacy_expiry',
      quoteId: 'quote_1',
      ownerId: 'owner_1',
    })?.token).toBe('tok_legacy_expiry')
    expect(isInviteExpired(invites[0])).toBe(false)
  })
})

describe('deleteQuoteInvitesForQuote', () => {
  beforeEach(async () => {
    await saveAllQuoteInvites([])
  })

  it('removes every invite for the deleted quote', async () => {
    await saveAllQuoteInvites([
      { token: 'keep_other', quoteId: 'quote_keep', status: 'pending' },
      { token: 'drop_a', quoteId: 'quote_gone', status: 'pending' },
      { token: 'drop_b', quoteId: 'quote_gone', status: 'pending' },
    ])

    expect(await deleteQuoteInvitesForQuote('quote_gone')).toBe(2)
    const leftover = await findQuoteInviteByToken('keep_other')
    const removed = await findQuoteInviteByToken('drop_a')
    expect(leftover.error).toBeNull()
    expect(removed.error).toBe('not_found')
  })
})
