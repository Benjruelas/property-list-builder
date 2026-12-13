/**
 * Landstats parcel_us FeatureServer/0 fields for a single-parcel occupancy lookup.
 *
 * Read once on 2026-12-13 from the free layer description
 * (GET .../parcel_us/FeatureServer/0?f=json with a browser navigation).
 * That description has 102 fields and no homestead / exemption field.
 * homestead_exemption is not a field of this layer — never request it.
 *
 * Requested fields:
 *   lrid        identity
 *   parceladdr  situs address
 *   owneraddr   owner mailing street
 *   ownername   owner name
 *   ownertype   owner type
 */
export const OCCUPANCY_OUT_FIELDS = 'lrid,parceladdr,owneraddr,ownername,ownertype'

export const OCCUPANCY_QUERY_URL =
  'https://api.landrecords.us/arcgis/rest/services/parcel_us/FeatureServer/0/query'

export const OCCUPANCY_LIMIT_NOTE = 'Occupancy limit reached today'

export function occupancyQueryBody(lrid) {
  return new URLSearchParams({
    f: 'json',
    where: `lrid='${lrid}'`,
    outFields: OCCUPANCY_OUT_FIELDS,
    returnGeometry: 'false',
    resultRecordCount: '1',
  }).toString()
}
