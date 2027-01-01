import { describe, expect, it } from 'vitest'
import { listParcelCount, parcelCountLabel } from '../listParcelCount'

describe('listParcelCount', () => {
  it('counts an array, an explicit count, ids, and a JSON string without another fetch', () => {
    expect(listParcelCount({ parcels: [{ id: 'a' }, { id: 'b' }] })).toBe(2)
    expect(listParcelCount({ parcelCount: 4 })).toBe(4)
    expect(listParcelCount({ parcels: [], parcelCount: 4 })).toBe(4)
    expect(listParcelCount({ parcelIds: ['x', 'y', 'z'] })).toBe(3)
    expect(listParcelCount({ parcels: '["a","b","c"]' })).toBe(3)
    expect(listParcelCount({ parcels: { a: {}, b: {} } })).toBe(2)
    expect(listParcelCount({ parcels: [] })).toBe(0)
    expect(parcelCountLabel(1)).toBe('1 parcel')
    expect(parcelCountLabel(0)).toBe('0 parcels')
  })
})
