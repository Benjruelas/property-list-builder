import { describe, expect, it } from 'vitest'
import { claimShouldNotifyOwner, isValidWebPushSubscription } from '../pushSubscription.js'

describe('web push subscription', () => {
  it('rejects a placeholder endpoint and empty keys', () => {
    expect(isValidWebPushSubscription({
      endpoint: 'https://example.invalid/push',
      keys: {},
    })).toBe(false)
  })

  it('accepts an https endpoint with both keys', () => {
    expect(isValidWebPushSubscription({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: { p256dh: 'B'.repeat(24), auth: 'A'.repeat(16) },
    })).toBe(true)
  })

  it('notifies the owner when someone else claims the lead', () => {
    expect(claimShouldNotifyOwner('owner', 'owner')).toBe(false)
    expect(claimShouldNotifyOwner('owner', 'solo2')).toBe(true)
  })
})
