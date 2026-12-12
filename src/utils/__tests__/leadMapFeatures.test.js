import { describe, it, expect } from 'vitest'
import {
  buildLeadMapGeoJSON,
  buildLeadParcelColors,
  buildParcelCentroidIndex,
  distinctLeadMapColors,
} from '../leadMapFeatures'
import { DEFAULT_LEAD_STATUSES } from '../leadStatuses'
import { LEAD_STATUS_TOKEN_HEX } from '../leadStatusMapColors'

describe('buildParcelCentroidIndex', () => {
  it('indexes parcelid, lrid, and parcelid2 to [lng, lat]', () => {
    const index = buildParcelCentroidIndex([
      {
        properties: {
          parcelid: 'p1',
          lrid: 'lr-1',
          parcelid2: 'alt-1',
          centroidx: -97.1,
          centroidy: 32.73,
        },
      },
      { properties: { lrid: 'lr-missing' } },
    ])
    expect(index.get('p1')).toEqual([-97.1, 32.73])
    expect(index.get('lr-1')).toEqual([-97.1, 32.73])
    expect(index.get('alt-1')).toEqual([-97.1, 32.73])
    expect(index.has('lr-missing')).toBe(false)
  })

  it('falls back to polygon geometry when centroid fields are missing', () => {
    const index = buildParcelCentroidIndex([
      {
        properties: { lrid: 'lr-geo' },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [-97.2, 32.7],
            [-97.0, 32.7],
            [-97.0, 32.8],
            [-97.2, 32.8],
            [-97.2, 32.7],
          ]],
        },
      },
    ])
    expect(index.get('lr-geo')[0]).toBeCloseTo(-97.1, 5)
    expect(index.get('lr-geo')[1]).toBeCloseTo(32.75, 5)
  })
})

describe('buildLeadMapGeoJSON', () => {
  it('builds points for leads with valid primary coords', () => {
    const dealCountByLead = new Map([['lead_1', 1]])
    const geo = buildLeadMapGeoJSON(
      [
        { id: 'lead_1', lat: 40.1, lng: -111.6, status: 'new', parcelId: 'p1' },
        { id: 'lead_2', lat: 40.2, lng: -111.7, status: 'contacted', parcelId: 'p2' },
        { id: 'lead_bad', lat: null, lng: -111.7, status: 'new' },
      ],
      { dealCountByLead, leadStatuses: DEFAULT_LEAD_STATUSES },
    )
    expect(geo.features).toHaveLength(2)
    expect(geo.features[0].geometry.coordinates).toEqual([-111.6, 40.1])
    expect(geo.features[0].properties.statusId).toBe('new')
    expect(geo.features[0].properties.color).toBe(LEAD_STATUS_TOKEN_HEX.slate)
    expect(geo.features[1].properties.statusId).toBe('contacted')
    expect(geo.features[1].properties.color).toBe(LEAD_STATUS_TOKEN_HEX.blue)
  })

  it('snaps to parcel centroid when indexed', () => {
    const centroidByParcelId = new Map([['p1', [-96.5, 32.8]]])
    const geo = buildLeadMapGeoJSON(
      [{ id: 'lead_1', lat: 40.1, lng: -111.6, status: 'new', parcelId: 'p1' }],
      { leadStatuses: DEFAULT_LEAD_STATUSES, centroidByParcelId },
    )
    expect(geo.features[0].geometry.coordinates).toEqual([-96.5, 32.8])
  })

  it('falls back to stored lat/lng when centroid is missing', () => {
    const centroidByParcelId = new Map([['other', [-96.5, 32.8]]])
    const geo = buildLeadMapGeoJSON(
      [{ id: 'lead_1', lat: 40.1, lng: -111.6, status: 'new', parcelId: 'p1' }],
      { leadStatuses: DEFAULT_LEAD_STATUSES, centroidByParcelId },
    )
    expect(geo.features[0].geometry.coordinates).toEqual([-111.6, 40.1])
  })

  it('matches centroid via lead property ids', () => {
    const centroidByParcelId = new Map([['lr-9', [-97.2, 32.9]]])
    const geo = buildLeadMapGeoJSON(
      [{
        id: 'lead_1',
        lat: 40.1,
        lng: -111.6,
        status: 'new',
        parcelId: 'p1',
        properties: { PROP_ID: 'p1', lrid: 'lr-9' },
      }],
      { leadStatuses: DEFAULT_LEAD_STATUSES, centroidByParcelId },
    )
    expect(geo.features[0].geometry.coordinates).toEqual([-97.2, 32.9])
  })
})

describe('buildLeadParcelColors', () => {
  it('maps parcelId to status hex and skips leads without parcelId', () => {
    const map = buildLeadParcelColors(
      [
        { id: 'a', parcelId: 'p1', status: 'qualified', lat: 1, lng: 2 },
        { id: 'b', status: 'new', lat: 1, lng: 2 },
      ],
      { leadStatuses: DEFAULT_LEAD_STATUSES },
    )
    expect(map.size).toBe(1)
    expect(map.get('p1')).toBe(LEAD_STATUS_TOKEN_HEX.amber)
  })

  it('registers every parcel id candidate to the same status color', () => {
    const map = buildLeadParcelColors(
      [{
        id: 'a',
        parcelId: 'p1',
        status: 'qualified',
        lat: 1,
        lng: 2,
        properties: { PROP_ID: 'p1', LL_UUID: 'uuid-1', lrid: 'lr-1' },
      }],
      { leadStatuses: DEFAULT_LEAD_STATUSES },
    )
    expect(map.get('p1')).toBe(LEAD_STATUS_TOKEN_HEX.amber)
    expect(map.get('uuid-1')).toBe(LEAD_STATUS_TOKEN_HEX.amber)
    expect(map.get('lr-1')).toBe(LEAD_STATUS_TOKEN_HEX.amber)
  })
})

describe('distinctLeadMapColors', () => {
  it('returns unique colors', () => {
    const colors = distinctLeadMapColors({
      type: 'FeatureCollection',
      features: [
        { properties: { color: '#3b82f6' } },
        { properties: { color: '#3b82f6' } },
        { properties: { color: '#22c55e' } },
      ],
    })
    expect(colors.sort()).toEqual(['#22c55e', '#3b82f6'])
  })
})
