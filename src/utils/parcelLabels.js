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
 * House-number labels. Lead icons replace the number on the same parcel.
 */
function knownOccupancyCode(idKey, occupancyByLrid) {
  if (!occupancyByLrid || typeof occupancyByLrid.get !== 'function') return null
  if (!occupancyByLrid.has(idKey)) return null
  const code = occupancyByLrid.get(idKey)
  if (code === 1 || code === 'Yes') return 1
  if (code === 0 || code === 'No') return 0
  return null
}

export function buildLabelGeoJSON(
  features,
  leadParcelIds = null,
  leadPoints = null,
  occupancyByLrid = null,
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
    const oo = knownOccupancyCode(idKey, occupancyByLrid)
    pts.push({
      type: 'Feature',
      id: oo == null ? idKey : `${idKey}:${oo}`,
      geometry: { type: 'Point', coordinates: [cx, cy] },
      properties: oo == null
        ? { _label: num, _lrid: idKey }
        : { _label: num, _lrid: idKey, _oo: oo },
    })
  }
  return { type: 'FeatureCollection', features: pts }
}

export function labelGeoJSONKey(geo) {
  const feats = geo.features
  if (!feats.length) return 'empty'
  const first = feats[0]
  const last = feats[feats.length - 1]
  return [
    feats.length,
    first.properties?._label,
    first.properties?._oo ?? '',
    last.properties?._label,
    last.properties?._oo ?? '',
    first.geometry?.coordinates?.[0],
    first.geometry?.coordinates?.[1],
    last.geometry?.coordinates?.[0],
  ].join('|')
}
