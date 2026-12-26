import { describe, it, expect, beforeEach } from 'vitest'
import {
  extractHouseNumber,
  buildLabelGeoJSON,
  labelGeoJSONKey,
  labelLridsMissingOccupancy,
} from '../parcelLabels'
import { rememberOccupancyMap, occupancyCacheSnapshot, clearOccupancyCache } from '../fetchParcelOccupancy'

describe('extractHouseNumber', () => {
  it('returns the leading house number and skips zeros', () => {
    expect(extractHouseNumber('100 W ABRAM ST')).toBe('100')
    expect(extractHouseNumber('0 MAIN ST')).toBe('')
    expect(extractHouseNumber('')).toBe('')
  })
})

describe('buildLabelGeoJSON', () => {
  const feature = {
    properties: {
      lrid: 'abc-1',
      parceladdr: '123 MAIN ST',
      centroidx: -97.1,
      centroidy: 32.73,
    },
  }

  beforeEach(() => {
    clearOccupancyCache()
  })

  it('emits a house number without an OO icon when mailing is missing', () => {
    const geo = buildLabelGeoJSON([feature])
    expect(geo.features[0].properties).toMatchObject({ _label: '123', _oo: -1, _lrid: 'abc-1' })
  })

  it('sets a green OO icon when WFS mailing matches situs', () => {
    const occ = new Map([['abc-1', { owneraddr: '123 MAIN ST', homestead_exemption: '' }]])
    const geo = buildLabelGeoJSON([feature], occ)
    expect(geo.features[0].properties._oo).toBe(1)
  })

  it('sets a yellow absentee icon when mailing does not match', () => {
    const occ = new Map([['abc-1', { owneraddr: 'PO BOX 99', homestead_exemption: '' }]])
    const geo = buildLabelGeoJSON([feature], occ)
    expect(geo.features[0].properties._oo).toBe(0)
  })

  it('lists lrids that still need a WFS occupancy fetch', () => {
    const geo = buildLabelGeoJSON([feature])
    expect(labelLridsMissingOccupancy(geo, new Map())).toEqual(['abc-1'])
    rememberOccupancyMap({ 'abc-1': { owneraddr: '123 MAIN ST' } })
    expect(labelLridsMissingOccupancy(geo, occupancyCacheSnapshot())).toEqual([])
  })

  it('changes feature id when occupancy resolves so MapLibre re-places the icon', () => {
    const unknown = buildLabelGeoJSON([feature])
    expect(unknown.features[0].id).toBe('abc-1:-1')
    const occ = new Map([['abc-1', { owneraddr: '123 MAIN ST', homestead_exemption: '' }]])
    const known = buildLabelGeoJSON([feature], occ)
    expect(known.features[0].id).toBe('abc-1:1')
  })

  it('changes the GeoJSON key when a middle parcel gets occupancy', () => {
    const features = [1, 2, 3].map((n) => ({
      properties: {
        lrid: `abc-${n}`,
        parceladdr: `${n}00 MAIN ST`,
        centroidx: -97.1,
        centroidy: 32.73,
      },
    }))
    const before = buildLabelGeoJSON(features)
    const after = buildLabelGeoJSON(features, new Map([
      ['abc-2', { owneraddr: '200 MAIN ST', homestead_exemption: '' }],
    ]))
    expect(before.features[0].properties._oo).toBe(-1)
    expect(before.features[2].properties._oo).toBe(-1)
    expect(after.features[1].properties._oo).toBe(1)
    expect(labelGeoJSONKey(after)).not.toBe(labelGeoJSONKey(before))
  })

  it('omits house number and OO icon for lead parcels', () => {
    const other = {
      properties: {
        lrid: 'abc-2',
        parceladdr: '456 OAK ST',
        centroidx: -97.2,
        centroidy: 32.74,
      },
    }
    const leadIds = new Set(['abc-1'])
    const geo = buildLabelGeoJSON([feature, other], new Map(), leadIds)
    expect(geo.features).toHaveLength(1)
    expect(geo.features[0].properties._lrid).toBe('abc-2')
    expect(geo.features[0].properties._label).toBe('456')
  })

  it('matches lead parcels by parcelid as well as lrid', () => {
    const withParcelId = {
      properties: {
        lrid: 'lr-x',
        parcelid: 'pid-9',
        parceladdr: '789 ELM ST',
        centroidx: -97.3,
        centroidy: 32.75,
      },
    }
    const geo = buildLabelGeoJSON([withParcelId], new Map(), new Set(['pid-9']))
    expect(geo.features).toHaveLength(0)
  })

  it('omits labels whose centroid sits on a lead icon point', () => {
    const geo = buildLabelGeoJSON(
      [feature],
      new Map(),
      null,
      [[-97.1, 32.73]],
    )
    expect(geo.features).toHaveLength(0)
  })
})
