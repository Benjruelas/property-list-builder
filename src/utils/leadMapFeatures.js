/**
 * Build map GeoJSON and parcel-color maps from leads.
 */

import { getLeadStatus } from './leadStatuses'
import { getLeadStatusMapColor } from './leadStatusMapColors'
import { collectParcelIdCandidates } from './parcelPropertyMap'
import { centroidFromProperties, resolveParcelCenter } from './parcelGeometry'

const EMPTY_FC = { type: 'FeatureCollection', features: [] }

function toCoordNumber(value) {
  if (value == null || value === '') return NaN
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : NaN
}

function isValidCoord(lat, lng) {
  return (
    Number.isFinite(lat)
    && Number.isFinite(lng)
    && Math.abs(lat) <= 90
    && Math.abs(lng) <= 180
  )
}

function dealCountFor(lead, dealCountByLead) {
  if (!lead?.id) return 0
  if (dealCountByLead?.get) return dealCountByLead.get(lead.id) || 0
  if (dealCountByLead && typeof dealCountByLead === 'object') {
    return dealCountByLead[lead.id] || 0
  }
  return 0
}

function pushUniqueId(ids, id) {
  if (id == null || id === '') return
  const s = String(id).trim()
  if (s && !ids.includes(s)) ids.push(s)
}

/** All parcel ids that may appear on a tile for this lead. */
export function leadParcelIdCandidates(lead) {
  const ids = []
  for (const id of collectParcelIdCandidates({
    id: lead?.parcelId,
    parcelId: lead?.parcelId,
    properties: lead?.properties,
  })) {
    pushUniqueId(ids, id)
  }
  pushUniqueId(ids, lead?.parcelId)
  for (const entry of lead?.addressDetails || []) {
    if (!entry || typeof entry !== 'object') continue
    for (const id of collectParcelIdCandidates({
      id: entry.parcelId,
      parcelId: entry.parcelId,
      properties: entry.properties,
    })) {
      pushUniqueId(ids, id)
    }
    pushUniqueId(ids, entry.parcelId)
  }
  return ids
}

/**
 * Index rendered parcel features by parcelid / lrid / parcelid2 → [lng, lat].
 * Prefers tile centroid fields, then polygon geometry (reduced `parcels` layer).
 */
export function buildParcelCentroidIndex(features) {
  const index = new Map()
  for (const f of features || []) {
    const p = f?.properties || {}
    const center = resolveParcelCenter({
      geometry: f?.geometry,
      properties: p,
    })
    if (!center) continue
    const coords = [center.lng, center.lat]
    for (const key of [p.parcelid, p.lrid, p.parcelid2, p.PROP_ID]) {
      if (key == null || key === '') continue
      index.set(String(key), coords)
    }
  }
  return index
}

function resolveLeadPoint(lead, centroidByParcelId) {
  if (centroidByParcelId?.size) {
    for (const id of leadParcelIdCandidates(lead)) {
      const coords = centroidByParcelId.get(id)
      if (coords) return coords
    }
  }
  // Prefer assessor/tile centroid stored on the lead over click/geocode lat/lng.
  // Use property fields only — resolveParcelCenter(Number(null)) would treat null as 0.
  const fromProps = centroidFromProperties(lead?.properties)
  if (fromProps) return [fromProps.lng, fromProps.lat]

  const lat = toCoordNumber(lead.lat)
  const lng = toCoordNumber(lead.lng)
  if (!isValidCoord(lat, lng)) return null
  return [lng, lat]
}

/** Point FeatureCollection for lead map overlay (centroid when known, else lat/lng). */
export function buildLeadMapGeoJSON(
  leads,
  { dealCountByLead = null, leadStatuses = null, centroidByParcelId = null } = {},
) {
  const features = []
  for (const lead of leads || []) {
    if (!lead?.id) continue
    const coordinates = resolveLeadPoint(lead, centroidByParcelId)
    if (!coordinates) continue
    const dealCount = dealCountFor(lead, dealCountByLead)
    const statusId = getLeadStatus(lead, dealCount, leadStatuses)
    const color = getLeadStatusMapColor(statusId, leadStatuses)
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates },
      properties: {
        leadId: lead.id,
        statusId,
        color,
        weight: 1,
        parcelId: lead.parcelId != null ? String(lead.parcelId) : '',
      },
    })
  }
  if (!features.length) return EMPTY_FC
  return { type: 'FeatureCollection', features }
}

/**
 * Every parcel id candidate → status hex so tile matches (lrid / parcelid / PROP_ID)
 * paint the lead boundary color.
 */
export function buildLeadParcelColors(leads, { dealCountByLead = null, leadStatuses = null } = {}) {
  const map = new Map()
  for (const lead of leads || []) {
    const ids = leadParcelIdCandidates(lead)
    if (!ids.length) continue
    const dealCount = dealCountFor(lead, dealCountByLead)
    const statusId = getLeadStatus(lead, dealCount, leadStatuses)
    const color = getLeadStatusMapColor(statusId, leadStatuses)
    for (const id of ids) {
      map.set(id, color)
    }
  }
  return map
}

/** Distinct status colors present in a lead GeoJSON FeatureCollection. */
export function distinctLeadMapColors(geojson) {
  const colors = new Set()
  for (const f of geojson?.features || []) {
    const c = f?.properties?.color
    if (typeof c === 'string' && c) colors.add(c)
  }
  return [...colors]
}
