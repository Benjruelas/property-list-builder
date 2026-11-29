import { describe, it, expect } from 'vitest'
import { PbfReader } from 'pbf'
import { VectorTile } from '@mapbox/vector-tile'
import { fromGeojsonVt } from '@maplibre/vt-pbf'
import { prepareParcelTile, legacyIndexesCoveredByCurrent } from '../dedupeParcelTile.js'

function square(x, y, size, tags) {
  return {
    type: 3,
    tags,
    geometry: [[
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ]],
  }
}

function encode(layers) {
  return Buffer.from(fromGeojsonVt(layers, { version: 2, extent: 4096 }))
}

function decode(buf) {
  const reader = new PbfReader(buf)
  if (typeof reader.readVarint64 !== 'function') {
    reader.readVarint64 = function readVarint64() { return this.readVarint(true) }
  }
  const tile = new VectorTile(reader)
  const out = {}
  for (const name of Object.keys(tile.layers)) {
    const layer = tile.layers[name]
    out[name] = []
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i)
      out[name].push(feature.properties)
    }
  }
  return out
}

describe('legacyIndexesCoveredByCurrent', () => {
  it('drops only the legacy copy of a lot the current layer already draws', () => {
    const legacy = [
      { index: 0, lrid: 'old', box: { minX: 0, minY: 0, maxX: 10, maxY: 10, area: 100 } },
      { index: 1, lrid: 'neighbor', box: { minX: 40, minY: 40, maxX: 50, maxY: 50, area: 100 } },
    ]
    const current = [
      { index: 0, lrid: 'new', box: { minX: 1, minY: 1, maxX: 11, maxY: 11, area: 100 } },
    ]
    expect(legacyIndexesCoveredByCurrent(legacy, current)).toEqual([0])
  })
})

describe('prepareParcelTile', () => {
  it('serves one outline and removes the cached owner name', () => {
    const raw = encode({
      parcels: {
        features: [square(100, 100, 40, { lrid: 'current-lot', parceladdr: '10 MAIN ST' })],
      },
      parcel_us: {
        features: [
          square(101, 101, 40, { lrid: 'legacy-lot', ownername: 'PRIOR OWNER', parceladdr: '10 MAIN ST' }),
          square(400, 400, 30, { lrid: 'only-legacy', ownername: 'SOLO OWNER', parceladdr: '2 SIDE ST' }),
        ],
      },
    })

    const layers = decode(prepareParcelTile(raw))
    expect(layers.parcels).toEqual([{ lrid: 'current-lot', parceladdr: '10 MAIN ST' }])
    expect(layers.parcel_us.map((props) => props.lrid)).toEqual(['only-legacy'])
    expect(layers.parcel_us[0].ownername).toBeUndefined()
    expect(layers.parcel_us[0].parceladdr).toBe('2 SIDE ST')
  })

  it('keeps a lot that exists on only one layer', () => {
    const raw = encode({
      parcel_us: {
        features: [square(10, 10, 20, { lrid: 'solo', ownername: 'PRIOR OWNER' })],
      },
    })
    const layers = decode(prepareParcelTile(raw))
    expect(Object.keys(layers)).toEqual(['parcel_us'])
    expect(layers.parcel_us[0].lrid).toBe('solo')
    expect(layers.parcel_us[0].ownername).toBeUndefined()
  })
})
