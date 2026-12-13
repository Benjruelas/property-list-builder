/** Single canonical id for app state + paint (must match pidMatch in expressions). */
export function canonicalParcelId(raw) {
  const id = raw?.parcelid ?? raw?.lrid
  return id != null && id !== '' ? String(id).trim() : ''
}

function isSyntheticListParcelId(id) {
  return typeof id === 'string' && /^parcel-\d/.test(id.trim())
}

/** All plausible ids for a parcel-shaped object (list row, map click, skip-trace record). */
export function collectParcelIdCandidates(parcel) {
  if (!parcel) return []
  if (typeof parcel === 'string' || typeof parcel === 'number') {
    const s = String(parcel).trim()
    return s ? [s] : []
  }
  const props = parcel.properties || {}
  const raw = [
    props.PROP_ID,
    props.PROPID,
    props.PARCEL_ID,
    props.LL_UUID,
    props.LL_STABLE_ID,
    canonicalParcelId(props),
    canonicalParcelId(parcel),
    parcel.parcelId,
    parcel.id,
  ]
  const seen = new Set()
  const out = []
  for (const id of raw) {
    if (id == null || id === '') continue
    const s = String(id).trim()
    if (!s || seen.has(s)) continue
    seen.add(s)
    out.push(s)
  }
  return out
}

/**
 * Best id for skip-trace, notes, and map overlays — prefer stable property ids over
 * list-only fallbacks (e.g. tile lat-lng keys or `parcel-<timestamp>` placeholders).
 */
export function resolveParcelId(parcel) {
  const candidates = collectParcelIdCandidates(parcel)
  const stable = candidates.filter((id) => !isSyntheticListParcelId(id))
  return stable[0] || candidates[0] || ''
}

function splitCityState(ownercity, ownerstate) {
  if (ownerstate) return { city: ownercity || '', state: ownerstate }
  if (!ownercity) return { city: '', state: '' }
  const parts = ownercity.trim().split(/\s+/)
  if (parts.length >= 2) {
    const last = parts[parts.length - 1]
    if (last.length === 2 || last.length <= 8) {
      return { city: parts.slice(0, -1).join(' '), state: last }
    }
  }
  return { city: ownercity, state: '' }
}

const CANONICAL_CONSUMED = new Set([
  'parcelid', 'lrid', 'parcelid2', 'll_uuid', 'll_stable_id', 'taxacctnum',
  'parceladdr', 'placename', 'parcelcity', 'parcelstate', 'parcelzip',
  'ownername', 'owneraddr', 'ownercity', 'ownerstate', 'ownerzip',
  'ownertype', 'parceltype',
  'totalvalue', 'landvalue', 'imprvalue', 'agvalue',
  'saleamt', 'saledate', 'prior_sale_amount', 'prior_sale_date',
  'taxyear',
  'taxacres', 'assdacres', 'calcarea', 'll_gisacre', 'll_gissqft',
  'yearbuilt', 'bldgsqft', 'numbldgs', 'numunits', 'numfloors',
  'bedrooms', 'fullbaths', 'halfbaths',
  'll_bldg_count', 'll_bldg_footprint_sqft',
  'usecode', 'usedesc', 'zoningcode', 'zoningdesc',
  'lbcs_activity_desc', 'lbcs_function_desc', 'lbcs_structure_desc',
  'lbcs_site_desc', 'lbcs_ownership_desc',
  'legaldesc', 'lot', 'block', 'book', 'page', 'plssdesc',
  'township', 'section', 'qtrsection', 'range',
  'countyname', 'geoid', 'tractname', 'centroidy', 'centroidx', 'lat', 'lon',
  'census_block', 'census_blockgroup', 'census_zcta',
  'cong_dist', 'state_house_dist', 'state_senate_dist',
  'school_district', 'school_dist_id', 'path',
  'homestead_exemption', 'qoz', 'qoz_tract',
  'dpv_match_code', 'dpv_notes',
  'updated', 'address_source', 'parval_source', 'improv_source', 'landval_source',
])

/** GIS internals on the reduced `parcels` MVT layer — not assessor fields. */
const INTERNAL_GIS_KEYS = new Set([
  'elevavg', 'elevmin', 'elevmax',
  'countyfp', 'cousubfp', 'placefp', 'statefp',
  'surfpointx', 'surfpointy',
  'accesstype', 'naicscode',
  'frsid', 'dfrurl', 'cwapermit', 'caapermit', 'rcrapermit',
])

/** Map raw LandRecords parcel_us properties to canonical app fields. */
export function mapProperties(raw) {
  const { city: mailCity, state: mailState } = splitCityState(raw.ownercity, raw.ownerstate)

  const canonical = {
    PROP_ID:        canonicalParcelId(raw) || '',
    PARCEL_ID_ALT:  raw.parcelid2  || '',
    LL_UUID:        raw.ll_uuid    || '',
    LL_STABLE_ID:   raw.ll_stable_id || '',
    SITUS_ADDR:     raw.parceladdr || '',
    SITUS_CITY:     raw.placename || raw.parcelcity || '',
    SITUS_STATE:    raw.parcelstate || '',
    SITUS_ZIP:      raw.parcelzip  || '',
    OWNER_NAME:     raw.ownername  || '',
    OWNER_TYPE:     raw.ownertype  || '',
    PARCEL_TYPE:    raw.parceltype || '',
    MAIL_ADDR:      raw.owneraddr  || '',
    MAIL_CITY:      mailCity,
    MAIL_STATE:     mailState,
    MAIL_ZIP:       raw.ownerzip   || '',
    DPV_MATCH:      raw.dpv_match_code || '',
    DPV_NOTES:      raw.dpv_notes  || '',
    MKT_VAL:        raw.totalvalue ?? '',
    LAND_VAL:       raw.landvalue  ?? '',
    IMPR_VAL:       raw.imprvalue  ?? '',
    AG_VAL:         raw.agvalue    ?? '',
    SALE_PRICE:     raw.saleamt    ?? '',
    SALE_DATE:      raw.saledate   || '',
    PRIOR_SALE_PRICE: raw.prior_sale_amount ?? '',
    PRIOR_SALE_DATE:  raw.prior_sale_date   || '',
    GIS_ACRES:      raw.taxacres   ?? raw.assdacres ?? '',
    LL_GIS_ACRES:   raw.ll_gisacre ?? '',
    LL_GIS_SQFT:    raw.ll_gissqft ?? '',
    CALC_AREA_SQM:  raw.calcarea   ?? '',
    YEAR_BUILT:     raw.yearbuilt  || '',
    BLDG_SQFT:      raw.bldgsqft   || '',
    NUM_BLDGS:      raw.numbldgs   || '',
    NUM_UNITS:      raw.numunits   || '',
    NUM_FLOORS:     raw.numfloors  || '',
    BLDG_COUNT:     raw.ll_bldg_count ?? '',
    BLDG_FOOTPRINT_SQFT: raw.ll_bldg_footprint_sqft ?? '',
    BEDROOMS:       raw.bedrooms   ?? '',
    BATHROOMS:      raw.fullbaths  ?? '',
    HALF_BATHS:     raw.halfbaths  ?? '',
    LEGAL_DESC:     raw.legaldesc  || '',
    USE_CODE:       raw.usecode    || '',
    USE_DESC:       raw.usedesc    || '',
    ZONING_CODE:    raw.zoningcode || '',
    ZONING:         raw.zoningdesc || raw.zoningcode || '',
    LBCS_ACTIVITY:  raw.lbcs_activity_desc  || '',
    LBCS_FUNCTION:  raw.lbcs_function_desc  || '',
    LBCS_STRUCTURE: raw.lbcs_structure_desc || '',
    LBCS_SITE:      raw.lbcs_site_desc      || '',
    LBCS_OWNERSHIP: raw.lbcs_ownership_desc || '',
    HOMESTEAD_EXEMPTION: raw.homestead_exemption ?? '',
    QOZ:            raw.qoz        || '',
    QOZ_TRACT:      raw.qoz_tract  || '',
    SCHOOL_DISTRICT: raw.school_district || '',
    SCHOOL_DIST_ID: raw.school_dist_id || '',
    TAX_ACCT:       raw.taxacctnum || '',
    TAX_YEAR:       raw.taxyear    ?? '',
    LOT:            raw.lot        || '',
    BLOCK:          raw.block      || '',
    BOOK:           raw.book       || '',
    PAGE:           raw.page       || '',
    SUBDIVISION:    raw.plssdesc   || '',
    TOWNSHIP:       raw.township   || '',
    SECTION:        raw.section    || '',
    QTR_SECTION:    raw.qtrsection || '',
    RANGE:          raw.range      || '',
    COUNTY:         raw.countyname || '',
    COUNTY_FIPS:    raw.geoid      || '',
    CITY:           raw.placename  || raw.parcelcity || '',
    CENSUS_TRACT:   raw.tractname  || '',
    CENSUS_BLOCK:   raw.census_block      || '',
    CENSUS_BLOCKGROUP: raw.census_blockgroup || '',
    CENSUS_ZCTA:    raw.census_zcta || '',
    CONG_DIST:      raw.cong_dist        || '',
    STATE_HOUSE_DIST:  raw.state_house_dist  || '',
    STATE_SENATE_DIST: raw.state_senate_dist || '',
    PLACE_NAME:     raw.placename  || '',
    JURISDICTION_PATH: raw.path    || '',
    LATITUDE:       raw.lat        ?? raw.centroidy ?? '',
    LONGITUDE:      raw.lon        ?? raw.centroidx ?? '',
    LAST_UPDATED:   raw.updated    || '',
    ADDRESS_SOURCE: raw.address_source || '',
    PARVAL_SOURCE:  raw.parval_source  || '',
    IMPROV_SOURCE:  raw.improv_source  || '',
    LANDVAL_SOURCE: raw.landval_source || '',
  }

  for (const [k, v] of Object.entries(raw || {})) {
    if (CANONICAL_CONSUMED.has(k) || INTERNAL_GIS_KEYS.has(k)) continue
    if (v === '' || v === null || v === undefined) continue
    const key = String(k).toUpperCase().replace(/[^A-Z0-9_]/g, '_')
    if (!(key in canonical)) canonical[key] = v
  }

  return canonical
}

/**
 * Click card and details header, and whether the vector tile carries them.
 * Landstats `@pbf` features (layer `parcels`, and the richer `parcel_us`
 * layer this app also paints) include the first group. The second group is
 * lookup-only. Missing a lookup-only field must not force /api/parcel.
 */
export const CLICK_PANEL_FIELDS = [
  { key: 'SITUS_ADDR', label: 'Street address', pbf: 'parceladdr' },
  { key: 'SITUS_CITY', label: 'City', pbf: 'parcelcity' },
  { key: 'SITUS_STATE', label: 'State', pbf: 'parcelstate' },
  { key: 'OWNER_NAME', label: 'Owner', pbf: 'ownername' },
  { key: 'OWNER_TYPE', label: 'Owner type', pbf: 'ownertype' },
  { key: 'MKT_VAL', label: 'Total assessed value', pbf: 'totalvalue' },
  { key: 'LAND_VAL', label: 'Land value', pbf: 'landvalue' },
  { key: 'IMPR_VAL', label: 'Improvement value', pbf: 'imprvalue' },
  { key: 'USE_CODE', label: 'Land use code', pbf: 'usecode' },
  { key: 'ZONING', label: 'Zoning', pbf: 'zoningcode' },
  { key: 'CALC_AREA_SQM', label: 'Polygon area', pbf: 'calcarea' },
  { key: 'SITUS_ZIP', label: 'ZIP', pbf: null },
  { key: 'MAIL_ADDR', label: 'Mailing address', pbf: null },
  { key: 'HOMESTEAD_EXEMPTION', label: 'Homestead exemption', pbf: null },
  { key: 'YEAR_BUILT', label: 'Year built', pbf: null },
  { key: 'BLDG_SQFT', label: 'Building sqft', pbf: null },
  { key: 'USE_DESC', label: 'Land use description', pbf: null },
  { key: 'SALE_PRICE', label: 'Last sale price', pbf: null },
  { key: 'LEGAL_DESC', label: 'Legal description', pbf: null },
]

/** True when the tile already has an owner — skip WFS. Address-only tiles do not count. */
export function tileHasOwnerName(properties = {}) {
  return !!String(properties.OWNER_NAME || properties.OWNER || properties.OWNERNME1 || '').trim()
}

/**
 * The click card can render from the tile when it already has an owner plus
 * a street address or an assessed value. Year built, mailing, and homestead
 * are not on the pbf, so they are not required here.
 */
export function tileCoversClickPanel(properties = {}) {
  if (!tileHasOwnerName(properties)) return false
  const address = String(properties.SITUS_ADDR || properties.ADDRESS || properties.SITE_ADDR || '').trim()
  const value = properties.MKT_VAL ?? properties.TOTAL_VALUE
  return Boolean(address) || (value != null && value !== '')
}

/** Call /api/parcel only when the tile cannot fill the click card. */
export function tileNeedsAssessorEnrichment(properties = {}) {
  return !tileCoversClickPanel(properties)
}

export function formatAssessorCurrency(value) {
  if (value == null || value === '') return ''
  const num = parseFloat(String(value).replace(/[$,]/g, ''))
  if (!Number.isFinite(num) || num === 0) return ''
  return `$${num.toLocaleString()}`
}

/** Fill empty tile fields from a matching WFS/WMS record — never overwrite situs. */
export function mergeParcelProperties(base = {}, extra = {}) {
  const out = { ...base }
  for (const [k, v] of Object.entries(extra || {})) {
    if (v == null || v === '') continue
    if (out[k] == null || out[k] === '') out[k] = v
  }
  return out
}
