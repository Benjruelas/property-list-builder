/**
 * Fields occupancy reads off a WFS GeoJSON feature (`features[0].properties`).
 *
 * The layer description (read 2026-12-13, FeatureServer/0?f=json, not a
 * billable query) has no homestead / exemption column. Do not ask for
 * homestead_exemption. The lookup is the same WMS GetFeatureInfo
 * /api/parcel uses when an id lookup misses. A tile lrid is not always a
 * WFS resourceId. It is not an ArcGIS FeatureServer `outFields` query.
 */
export const OCCUPANCY_PROPERTIES = ['lrid', 'parceladdr', 'owneraddr', 'ownername', 'ownertype']

export const OCCUPANCY_LIMIT_NOTE = 'Occupancy limit reached today'
export const OCCUPANCY_UNKNOWN_NOTE = 'Occupancy could not be determined'
export const OCCUPANCY_STALE_NOTE = 'Occupancy could not be confirmed for the current owner'

const NAME_SUFFIXES = new Set(['JR', 'SR', 'II', 'III', 'IV', 'V'])

function ownerNameTokens(name) {
  return String(name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !NAME_SUFFIXES.has(token))
}

/**
 * The z16 tile owner is the current extract. WMS GetFeatureInfo on
 * pro:parcel_us can still return the previous owner (the same older extract
 * as the abandoned z17 tiles). Every tile token must appear in the provider
 * name, ignoring punctuation, middle initials, and generational suffixes.
 * "RUELAS SHERILYN" matches "RUELAS, SHERILYN" and rejects "DAVIS MARK ANTHONY".
 */
export function ownerNamesMatch(tileOwner, providerOwner) {
  const tile = ownerNameTokens(tileOwner)
  const provider = new Set(ownerNameTokens(providerOwner))
  if (!tile.length || !provider.size) return false
  return tile.every((token) => provider.has(token))
}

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
