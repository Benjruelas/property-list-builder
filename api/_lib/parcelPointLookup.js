import { pickParcelFeature, featureMatchesLrid } from './parcelLookup.js'

/** Same WMS endpoint and pixel query /api/parcel uses after an id lookup misses. */
export const PARCEL_WMS_URL = 'https://api.landrecords.us/pro/wms'
export const WMS_BBOX_DELTA = 0.00015

/**
 * One GetFeatureInfo at the tap. This is a single PARCEL_DETAILS lookup.
 * info_format=application/json returns the GeoJSON FeatureCollection
 * /api/parcel reads. No outFields, no count, no filter XML, no resourceId.
 *
 * A z16 tile lrid is not always the WFS feature id. resourceId of that tile
 * id came back 200 with features: [] for 912 Linden Dr. GetFeatureInfo does
 * not look the parcel up by that id. It reads the parcel under the click.
 */
export function wmsGetFeatureInfoUrl(lat, lng) {
  const minLat = lat - WMS_BBOX_DELTA
  const maxLat = lat + WMS_BBOX_DELTA
  const minLon = lng - WMS_BBOX_DELTA
  const maxLon = lng + WMS_BBOX_DELTA
  const url = new URL(PARCEL_WMS_URL)
  url.searchParams.set('service', 'WMS')
  url.searchParams.set('version', '1.3.0')
  url.searchParams.set('request', 'GetFeatureInfo')
  url.searchParams.set('layers', 'pro:parcel_us')
  url.searchParams.set('query_layers', 'pro:parcel_us')
  url.searchParams.set('crs', 'EPSG:4326')
  url.searchParams.set('bbox', `${minLat},${minLon},${maxLat},${maxLon}`)
  url.searchParams.set('width', '101')
  url.searchParams.set('height', '101')
  url.searchParams.set('i', '50')
  url.searchParams.set('j', '50')
  url.searchParams.set('info_format', 'application/json')
  url.searchParams.set('feature_count', '10')
  return url.toString()
}

/**
 * Prefer the feature whose lrid matches the tile. When none do, the tile id
 * is not the provider id (the 912 Linden / Burleson mismatch). The click is
 * on the fill, so take the smallest parcel in the response, the same rule
 * /api/parcel uses when it has no lrid.
 */
export function selectPointFeature(features, lrid) {
  const list = (Array.isArray(features) ? features : []).filter((feature) => feature?.properties)
  if (!list.length) return null
  if (lrid) {
    const exact = list.find((feature) => featureMatchesLrid(feature, lrid))
    if (exact) return exact
  }
  return pickParcelFeature(list, null)
}
