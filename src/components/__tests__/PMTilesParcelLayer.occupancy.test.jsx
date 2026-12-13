/**
 * @vitest-environment jsdom
 */
import React, { useRef } from 'react'
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PARCEL_LABEL_LAYER } from '@/config/parcelTiles'

const { fetchViewportOccupancy } = vi.hoisted(() => ({
  fetchViewportOccupancy: vi.fn(async () => {
    throw new Error('occupancy fetch must not run')
  }),
}))

vi.mock('@/utils/fetchParcelOccupancy', () => ({
  fetchViewportOccupancy,
}))

vi.mock('@/components/ui/toast', () => ({ showToast: vi.fn() }))

import { PMTilesParcelLayer } from '../PMTilesParcelLayer'

const LRID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

function fakeMap() {
  const sources = {}
  const layers = {}
  return {
    sources,
    layers,
    getZoom: () => 18,
    getBounds: () => ({
      getWest: () => -96.8,
      getSouth: () => 32.77,
      getEast: () => -96.79,
      getNorth: () => 32.78,
    }),
    getStyle: () => ({ sources: {} }),
    getSource: (id) => sources[id] || null,
    getLayer: (id) => layers[id] || null,
    addSource(id, spec) {
      sources[id] = { ...spec, setData: vi.fn() }
    },
    addLayer(layer) {
      layers[layer.id] = layer
    },
    addImage: vi.fn(),
    hasImage: () => false,
    listeners: {},
    on(event, layerOrFn, maybeFn) {
      const fn = typeof layerOrFn === 'function' ? layerOrFn : maybeFn
      const key = typeof layerOrFn === 'function' ? event : `${event}:${layerOrFn}`
      ;(this.listeners[key] ||= []).push(fn)
    },
    once(event, fn) {
      ;(this.listeners[event] ||= []).push(fn)
    },
    off() {},
    emit(event) {
      for (const fn of this.listeners[event] || []) fn()
    },
    removeLayer(id) { delete layers[id] },
    removeSource(id) { delete sources[id] },
    queryRenderedFeatures: () => [{
      properties: {
        lrid: LRID,
        parceladdr: '123 MAIN ST',
        centroidx: -96.8,
        centroidy: 32.77,
        owneraddr: '123 MAIN ST',
        homestead_exemption: 'Y',
      },
    }],
    querySourceFeatures: () => [],
    getCanvas: () => ({ style: {} }),
    triggerRepaint: () => {},
    setLayoutProperty: vi.fn(),
    setPaintProperty: () => {},
    setFeatureState: () => {},
    project: () => ({ x: 0, y: 0 }),
  }
}

function Harness({ map, occupancyByLrid = null }) {
  const mapRef = useRef(map)
  return <PMTilesParcelLayer mapRef={mapRef} mapReady occupancyByLrid={occupancyByLrid} />
}

describe('parcel layer occupancy', () => {
  beforeEach(() => {
    fetchViewportOccupancy.mockClear()
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('occupancy fetch must not run')
    }))
  })

  afterEach(() => {
    cleanup()
  })

  it('renders house numbers without calling the occupancy fetch', async () => {
    const map = fakeMap()
    render(<Harness map={map} />)

    await waitFor(() => {
      const labelSource = map.sources['parcels-label-pts']
      expect(labelSource.setData).toHaveBeenCalled()
    })

    map.emit('moveend')
    map.emit('zoomend')
    // The old occupancy pass waited 800ms after labels. Stay past that,
    // and past the 200ms label debounce on pan/zoom.
    await new Promise((resolve) => setTimeout(resolve, 1000))

    expect(fetchViewportOccupancy).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()

    const layout = map.layers[PARCEL_LABEL_LAYER].layout
    expect(layout['text-field']).toEqual(['get', '_label'])
    expect(layout['icon-image']).toContain('')

    const geo = map.sources['parcels-label-pts'].setData.mock.calls.at(-1)[0]
    expect(geo.features[0].properties).toEqual({ _label: '123', _lrid: LRID })
    expect(geo.features[0].properties._oo).toBeUndefined()
  })

  it('paints a known session glyph without an occupancy request', async () => {
    const map = fakeMap()
    render(<Harness map={map} occupancyByLrid={new Map([[LRID, 1]])} />)

    await waitFor(() => {
      const geo = map.sources['parcels-label-pts']?.setData?.mock?.calls?.at(-1)?.[0]
      expect(geo?.features?.[0]?.properties?._oo).toBe(1)
    })

    map.emit('moveend')
    map.emit('zoomend')
    await new Promise((resolve) => setTimeout(resolve, 500))

    expect(fetchViewportOccupancy).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    const geo = map.sources['parcels-label-pts'].setData.mock.calls.at(-1)[0]
    expect(geo.features[0].properties._oo).toBe(1)
    expect(geo.features[0].id).toBe(`${LRID}:1`)
  })
})
