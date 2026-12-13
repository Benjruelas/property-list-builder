import { describe, it, expect } from 'vitest'
import {
  extractHouseNumber,
  buildLabelGeoJSON,
  labelGeoJSONKey,
} from '../parcelLabels'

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
      owneraddr: '123 MAIN ST',
      homestead_exemption: 'Y',
    },
  }

  it('emits a house number and no ownership glyph', () => {
    const geo = buildLabelGeoJSON([feature])
    expect(geo.features[0].properties).toEqual({ _label: '123', _lrid: 'abc-1' })
    expect(geo.features[0].properties._oo).toBeUndefined()
    expect(geo.features[0].id).toBe('abc-1')
  })

  it('shows a glyph only for occupancy already known this session', () => {
    const known = new Map([['abc-1', 1], ['other', 0]])
    const geo = buildLabelGeoJSON([feature, {
      properties: {
        lrid: 'abc-2',
        parceladdr: '9 SIDE ST',
        centroidx: -97.2,
        centroidy: 32.74,
        owneraddr: '9 SIDE ST',
      },
    }], null, null, known)
    expect(geo.features[0].properties._oo).toBe(1)
    expect(geo.features[0].id).toBe('abc-1:1')
    expect(geo.features[1].properties._oo).toBeUndefined()
    expect(geo.features[1].id).toBe('abc-2')
  })

  it('keeps the same label when mailing data is present', () => {
    const withoutMail = buildLabelGeoJSON([{
      properties: {
        lrid: 'abc-1',
        parceladdr: '123 MAIN ST',
        centroidx: -97.1,
        centroidy: 32.73,
      },
    }])
    const withMail = buildLabelGeoJSON([feature])
    expect(labelGeoJSONKey(withMail)).toBe(labelGeoJSONKey(withoutMail))
    expect(withMail.features[0].properties._label).toBe('123')
  })

  it('omits the house number for lead parcels', () => {
    const other = {
      properties: {
        lrid: 'abc-2',
        parceladdr: '456 OAK ST',
        centroidx: -97.2,
        centroidy: 32.74,
      },
    }
    const leadIds = new Set(['abc-1'])
    const geo = buildLabelGeoJSON([feature, other], leadIds)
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
    const geo = buildLabelGeoJSON([withParcelId], new Set(['pid-9']))
    expect(geo.features).toHaveLength(0)
  })

  it('omits labels whose centroid sits on a lead icon point', () => {
    const geo = buildLabelGeoJSON(
      [feature],
      null,
      [[-97.1, 32.73]],
    )
    expect(geo.features).toHaveLength(0)
  })
})
