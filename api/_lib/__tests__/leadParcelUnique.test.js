import { describe, expect, it } from 'vitest'
import { normalizeLeadAddressesForStorage, sameParcelId } from '../leadAddresses.js'

describe('lead parcel uniqueness', () => {
  it('keeps a parcel id when the lead has no street address', () => {
    const fields = normalizeLeadAddressesForStorage({ parcelId: 'parcel-9', firstName: 'Ada' })
    expect(fields.parcelId).toBe('parcel-9')
  })

  it('treats numeric and string parcel ids as the same parcel', () => {
    expect(sameParcelId(123, '123')).toBe(true)
    expect(sameParcelId('parcel-9', 'parcel-9')).toBe(true)
    expect(sameParcelId('', 'parcel-9')).toBe(false)
  })
})
