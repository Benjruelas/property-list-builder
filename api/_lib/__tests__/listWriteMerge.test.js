import { describe, expect, it } from 'vitest'
import { appendList, mergeListUpdate } from '../listWrite.js'

describe('list writes under concurrency', () => {
  it('keeps every create when each one appends to the latest array', () => {
    let lists = []
    const created = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, parcels: [] }))
    for (const list of created) lists = appendList(lists, list)
    expect(lists.map((list) => list.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('keeps parcels from overlapping adds by replaying each add onto the latest list', () => {
    const base = [{ id: 'L', name: 'Scout', parcels: [] }]
    const adds = [
      [{ id: 'p1' }],
      [{ id: 'p2' }],
      [{ id: 'p3' }],
      [{ id: 'p4' }],
    ]
    let lists = base
    for (const incoming of adds) {
      lists = mergeListUpdate(lists, { id: 'L', name: 'Scout' }, { newParcels: incoming })
    }
    expect(lists[0].parcels.map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4'])
  })

  it('does not drop a parcel add that landed while another edit held a stale copy', () => {
    const base = [{ id: 'L', parcels: [] }]
    const afterFirst = mergeListUpdate(base, { id: 'L', name: 'First' }, { newParcels: [{ id: 'p1' }] })
    const replayed = mergeListUpdate(afterFirst, { id: 'L', name: 'Second', parcels: [] }, {
      newParcels: [{ id: 'p2' }],
    })
    expect(replayed[0].name).toBe('Second')
    expect(replayed[0].parcels.map((p) => p.id)).toEqual(['p1', 'p2'])
  })
})
