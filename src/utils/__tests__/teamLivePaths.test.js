import { describe, it, expect } from 'vitest'
import { colorForLiveUid, liveSessionLabel, metersBetween } from '../teamLivePaths'

describe('teamLivePaths client helpers', () => {
  it('assigns stable colors per uid', () => {
    expect(colorForLiveUid('uid_a')).toBe(colorForLiveUid('uid_a'))
    expect(colorForLiveUid('uid_a')).not.toBe(colorForLiveUid('uid_b'))
  })

  it('prefers first name then email local-part', () => {
    expect(liveSessionLabel({ name: 'Jane Doe', email: 'jane@x.com' })).toBe('Jane')
    expect(liveSessionLabel({ email: 'jane@x.com' })).toBe('jane')
    expect(liveSessionLabel({})).toBe('Teammate')
  })

  it('computes meters between points', () => {
    const d = metersBetween({ lat: 30, lng: -97 }, { lat: 30.001, lng: -97 })
    expect(d).toBeGreaterThan(50)
    expect(d).toBeLessThan(200)
  })
})
