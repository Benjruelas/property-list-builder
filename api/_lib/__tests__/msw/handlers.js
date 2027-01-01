import { http, HttpResponse } from 'msw'
import {
  SAMPLE_PARCEL_PROPERTIES,
  upstreamCalls,
  upstreamOverrides,
} from './upstreamState.js'

function landRecordsFailure(status = upstreamOverrides.landRecordsStatus) {
  if (status === 200) return null
  return HttpResponse.json({ error: 'upstream' }, { status })
}

function parcelFeatureCollection() {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: SAMPLE_PARCEL_PROPERTIES,
        geometry: {
          type: 'Polygon',
          coordinates: [[[-97.32, 32.54], [-97.319, 32.54], [-97.319, 32.541], [-97.32, 32.541], [-97.32, 32.54]]],
        },
      },
    ],
  }
}

export const handlers = [
  http.post('https://api.landrecords.us/pro/wfs', () => {
    upstreamCalls.landRecords += 1
    const postStatus = upstreamOverrides.landRecordsPostStatus !== 200
      ? upstreamOverrides.landRecordsPostStatus
      : upstreamOverrides.landRecordsStatus
    return landRecordsFailure(postStatus) || HttpResponse.json(parcelFeatureCollection())
  }),
  http.get('https://api.landrecords.us/pro/wfs', () => {
    upstreamCalls.landRecords += 1
    return landRecordsFailure() || HttpResponse.json(parcelFeatureCollection())
  }),
  http.get('https://api.landrecords.us/pro/wms', () => {
    upstreamCalls.landRecords += 1
    return landRecordsFailure() || HttpResponse.json(parcelFeatureCollection())
  }),
  http.get('https://api.landrecords.us/pro/gwc/service/tms/1.0.0/pro:parcel_us@EPSG:3857x2@pbf/*', () => {
    upstreamCalls.landRecords += 1
    return landRecordsFailure() || new HttpResponse(new Uint8Array([0x1a, 0x02]), {
      headers: { 'Content-Type': 'application/x-protobuf' },
    })
  }),
  http.get('https://api.landrecords.us/pro:parcel_us@EPSG:3857x2@pbf/*', () => {
    upstreamCalls.landRecords += 1
    return landRecordsFailure() || new HttpResponse(new Uint8Array([0x1a, 0x02]), {
      headers: { 'Content-Type': 'application/x-protobuf' },
    })
  }),
  http.post('https://tile.googleapis.com/v1/createSession', () => {
    upstreamCalls.googleTiles += 1
    if (upstreamOverrides.googleTilesStatus !== 200) {
      return HttpResponse.json({ error: 'google tiles' }, { status: upstreamOverrides.googleTilesStatus })
    }
    return HttpResponse.json({ session: 'session-test', expiry: String(Math.floor(Date.now() / 1000) + 3600) })
  }),
  http.get('https://tile.googleapis.com/v1/2dtiles/:z/:x/:y', () => {
    upstreamCalls.googleTiles += 1
    if (upstreamOverrides.googleTilesStatus !== 200) {
      return HttpResponse.json({ error: 'google tiles' }, { status: upstreamOverrides.googleTilesStatus })
    }
    return new HttpResponse(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
      headers: { 'Content-Type': 'image/png' },
    })
  }),
  http.get('https://api.mapbox.com/geocoding/v5/mapbox.places/:query', () => {
    upstreamCalls.mapbox += 1
    if (upstreamOverrides.mapboxStatus !== 200) {
      return HttpResponse.json({ message: 'mapbox' }, { status: upstreamOverrides.mapboxStatus })
    }
    return HttpResponse.json({
      features: [{ id: 'address.1', place_name: '123 Main St', center: [-97.32, 32.54] }],
    })
  }),
  http.post('https://api.resend.com/emails', () => {
    upstreamCalls.resend += 1
    if (upstreamOverrides.resendStatus !== 200) {
      return HttpResponse.json({ message: 'resend' }, { status: upstreamOverrides.resendStatus })
    }
    return HttpResponse.json({ id: 'email_test' })
  }),
]
