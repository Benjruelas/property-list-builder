/**
 * Fields occupancy reads off a WFS GeoJSON feature (`features[0].properties`).
 *
 * The layer description (read 2026-12-13, FeatureServer/0?f=json, not a
 * billable query) has no homestead / exemption column. Do not ask for
 * homestead_exemption. The lookup is WFS GetFeature by resourceId, which
 * returns the same GeoJSON FeatureCollection /api/parcel parses. It is not
 * an ArcGIS FeatureServer `outFields` query and not a FILTER XML POST.
 */
export const OCCUPANCY_PROPERTIES = ['lrid', 'parceladdr', 'owneraddr', 'ownername', 'ownertype']

export const OCCUPANCY_LIMIT_NOTE = 'Occupancy limit reached today'
export const OCCUPANCY_UNKNOWN_NOTE = 'Occupancy could not be determined'

/**
 * A cached row from the failed FeatureServer parse has every canonical
 * field blank except PROP_ID. That is not a usable occupancy record.
 * A row with a situs address or an owner name is a real cache hit.
 */
export function parcelRecordIsEmpty(properties) {
  if (!properties || typeof properties !== 'object') return true
  const situs = properties.SITUS_ADDR || properties.parceladdr || properties.SITE_ADDR || properties.ADDRESS
  const owner = properties.OWNER_NAME || properties.ownername
  return !String(situs || '').trim() && !String(owner || '').trim()
}
