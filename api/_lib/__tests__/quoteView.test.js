import { describe, it, expect } from 'vitest'
import { shouldRecordQuoteView, shouldRecordRecipientView } from '../quoteView.js'

describe('shouldRecordQuoteView', () => {
  it('records anonymous recipient opens', () => {
    expect(shouldRecordQuoteView({
      preview: false,
      ownerId: 'owner_1',
    })).toBe(true)
  })

  it('does not record preview loads', () => {
    expect(shouldRecordQuoteView({
      preview: true,
      ownerId: 'owner_1',
    })).toBe(false)
  })

  it('does not record the quote owner viewing their own link', () => {
    expect(shouldRecordQuoteView({
      preview: false,
      viewerUid: 'owner_1',
      ownerId: 'owner_1',
    })).toBe(false)
  })

  it('still records a different signed-in user', () => {
    expect(shouldRecordQuoteView({
      preview: false,
      viewerUid: 'other_user',
      ownerId: 'owner_1',
    })).toBe(true)
  })
})

describe('shouldRecordRecipientView', () => {
  it('does not record the person who sent the form invite', () => {
    expect(shouldRecordRecipientView({
      viewerUid: 'sender_1',
      ownerId: 'owner_1',
      senderUid: 'sender_1',
    })).toBe(false)
  })
})
