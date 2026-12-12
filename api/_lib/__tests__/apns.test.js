import { describe, it, expect } from 'vitest'
import { isApnsTokenGone } from '../apns.js'

describe('apns helpers', () => {
  it('treats Unregistered / 410 as gone tokens', () => {
    expect(isApnsTokenGone({ ok: false, status: 410, reason: 'Unregistered' })).toBe(true)
    expect(isApnsTokenGone({ ok: false, reason: 'BadDeviceToken' })).toBe(true)
    expect(isApnsTokenGone({ ok: true })).toBe(false)
    expect(isApnsTokenGone({ ok: false, status: 500, reason: 'InternalServerError' })).toBe(false)
  })
})
