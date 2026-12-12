import { describe, expect, it } from 'vitest'
import { isSkipTracingAvailable } from '../skipTraceAvailability'

describe('isSkipTracingAvailable', () => {
  it('always returns false — skip tracing removed from product', () => {
    expect(isSkipTracingAvailable()).toBe(false)
  })
})
