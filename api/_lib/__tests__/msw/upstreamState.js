/** Per-test counters and override hooks for mocked paid/upstream APIs. */

export const upstreamCalls = {
  landRecords: 0,
  googleTiles: 0,
  mapbox: 0,
  resend: 0,
}

export const upstreamOverrides = {
  landRecordsStatus: 200,
  landRecordsPostStatus: 200,
  googleTilesStatus: 200,
  mapboxStatus: 200,
  resendStatus: 200,
}

export function resetUpstreamMocks() {
  upstreamCalls.landRecords = 0
  upstreamCalls.googleTiles = 0
  upstreamCalls.mapbox = 0
  upstreamCalls.resend = 0
  upstreamOverrides.landRecordsStatus = 200
  upstreamOverrides.landRecordsPostStatus = 200
  upstreamOverrides.googleTilesStatus = 200
  upstreamOverrides.mapboxStatus = 200
  upstreamOverrides.resendStatus = 200
}

export const SAMPLE_LRID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

export const SAMPLE_PARCEL_PROPERTIES = {
  lrid: SAMPLE_LRID,
  parcelid: '00000119914000000',
  parceladdr: '123 MAIN ST',
  ownername: 'JANE DOE',
  owneraddr: '123 MAIN ST',
  homestead_exemption: 'Yes',
  totalvalue: 250000,
}
