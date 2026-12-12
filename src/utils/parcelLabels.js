import { mapProperties } from './parcelPropertyMap'
import { computeOwnerOccupied } from './ownerOccupied'
import { resolveFeatureLrid } from './parcelLookup'

/** Leading house number from situs; skips assessor placeholders like "0" / "00". */
export function extractHouseNumber(addr) {
  if (!addr) return ''
  const trimmed = String(addr).trim()
  if (!trimmed) return ''
  const match = trimmed.match(/^(\d{1,5}[A-Za-z]?)\b/)
  if (!match) return ''
  const num = match[1]
  const digits = num.replace(/[A-Za-z]/g, '')
  if (!digits || /^0+$/.test(digits)) return ''
  return num
}

export const MAX_LABEL_FEATURES = 500
/** ~15m — lead icon and house-number share the parcel centroid. */
export const LABEL_LEAD_PROXIMITY_EPS = 1.5e-4

function occupancyCode(ooStatus) {
  if (ooStatus === 'Yes') return 1
  if (ooStatus === 'No') return 0
  return -1
}

function isLeadParcel(p, leadParcelIds) {
  if (!leadParcelIds?.size) return false
  for (const key of [p.lrid, p.parcelid, p.parcelid2]) {
    if (key != null && key !== '' && leadParcelIds.has(String(key))) return true
  }
  return false
}

/** True when a label centroid sits on a lead icon (id match can miss across id schemes). */
export function isLabelNearLeadPoint(cx, cy, leadPoints, eps = LABEL_LEAD_PROXIMITY_EPS) {
  if (!leadPoints?.length || !Number.isFinite(cx) || !Number.isFinite(cy)) return false
  for (const pt of leadPoints) {
    const lng = Array.isArray(pt) ? Number(pt[0]) : Number(pt?.lng)
    const lat = Array.isArray(pt) ? Number(pt[1]) : Number(pt?.lat)
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue
    if (Math.abs(cx - lng) <= eps && Math.abs(cy - lat) <= eps) return true
  }
  return false
}

/**
 * House-number labels + owner-occupied icon code.
 * `occupancyByLrid` supplies mailing/homestead from WFS (tiles lack them).
 * `leadParcelIds` / `leadPoints` skip parcels that show a lead icon instead.
 */
export function buildLabelGeoJSON(
  features,
  occupancyByLrid = new Map(),
  leadParcelIds = null,
  leadPoints = null,
) {
  const seen = new Set()
  const pts = []
  for (const f of features) {
    if (pts.length >= MAX_LABEL_FEATURES) break
    const p = f.properties || {}
    const id = resolveFeatureLrid(f) || p.parcelid || p.parcelid2
    if (!id || seen.has(String(id))) continue
    if (isLeadParcel({ ...p, lrid: p.lrid || id }, leadParcelIds)) continue
    const cx = Number(p.centroidx)
    const cy = Number(p.centroidy)
    if (!cx || !cy || isNaN(cx) || isNaN(cy)) continue
    if (isLabelNearLeadPoint(cx, cy, leadPoints)) continue
    const num = extractHouseNumber(p.parceladdr)
    if (!num) continue
    const idKey = String(id)
    seen.add(idKey)
    const extra = occupancyByLrid.get(idKey) || occupancyByLrid.get(id) || {}
    const mapped = mapProperties({
      ...p,
      lrid: p.lrid || idKey,
      owneraddr: extra.owneraddr || p.owneraddr,
      homestead_exemption: extra.homestead_exemption ?? p.homestead_exemption,
    })
    // Only color OO when we also emit a house number (same feature / gate).
    // 1 = Yes, 0 = No, -1 = unknown (no home icon).
    const oo = occupancyCode(computeOwnerOccupied(mapped))
    pts.push({
      type: 'Feature',
      // New identity when occupancy resolves so MapLibre re-places the home icon
      // immediately instead of waiting for the next zoom layout pass.
      id: `${idKey}:${oo}`,
      geometry: { type: 'Point', coordinates: [cx, cy] },
      properties: { _label: num, _oo: oo, _lrid: idKey },
    })
  }
  return { type: 'FeatureCollection', features: pts }
}

/** Counts of Yes / No / unknown occupancy codes currently on the label source. */
export function labelOccupancyFingerprint(geo) {
  let yes = 0
  let no = 0
  let unknown = 0
  for (const f of geo.features || []) {
    const oo = f.properties?._oo
    if (oo === 1) yes += 1
    else if (oo === 0) no += 1
    else unknown += 1
  }
  return `${yes}:${no}:${unknown}`
}

export function labelGeoJSONKey(geo) {
  const feats = geo.features
  if (!feats.length) return 'empty'
  const first = feats[0]
  const last = feats[feats.length - 1]
  return [
    feats.length,
    labelOccupancyFingerprint(geo),
    first.properties?._label,
    last.properties?._label,
    first.geometry?.coordinates?.[0],
    first.geometry?.coordinates?.[1],
    last.geometry?.coordinates?.[0],
  ].join('|')
}

export function labelLridsMissingOccupancy(geo, occupancyByLrid) {
  const missing = []
  for (const f of geo.features || []) {
    const id = f.properties?._lrid
    if (!id) continue
    if (!occupancyByLrid.has(id)) missing.push(id)
  }
  return missing
}
