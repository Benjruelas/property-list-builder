import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { fromVectorTileJs } from '@maplibre/vt-pbf'

/**
 * The installed app paints every feature in both `parcel_us` and `parcels`.
 * LandRecords now ships the same lot on both layers, so that app draws two
 * outlines. It also treats a tile `ownername` as final and skips the live
 * assessor lookup. Tiles are cached for months and still carry the previous
 * owner. Drop the legacy twin, and omit `ownername` so that app asks for the
 * live record.
 */

const LEGACY_LAYER = 'parcel_us'
const CURRENT_LAYER = 'parcels'
const OWNER_KEYS = new Set(['ownername', 'owner', 'ownernme1'])
const SAME_LOT_AREA_RATIO = 0.75
const SAME_LOT_OVERLAP = 0.6

function bboxOf(feature) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let rings
  try {
    rings = feature.loadGeometry()
  } catch {
    return null
  }
  for (const ring of rings || []) {
    for (const point of ring) {
      minX = Math.min(minX, point.x)
      maxX = Math.max(maxX, point.x)
      minY = Math.min(minY, point.y)
      maxY = Math.max(maxY, point.y)
    }
  }
  if (minX === Infinity) return null
  return {
    minX,
    minY,
    maxX,
    maxY,
    area: (maxX - minX) * (maxY - minY),
  }
}

function lridOf(feature) {
  const props = feature?.properties || {}
  return String(props.lrid || props.LRID || '').trim()
}

function overlapRatio(a, b) {
  const width = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX))
  const height = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY))
  const smaller = Math.min(a.area, b.area)
  if (smaller <= 0) return 0
  return (width * height) / smaller
}

function sameLot(a, b) {
  if (a.lrid && b.lrid && a.lrid === b.lrid) return true
  if (!a.box || !b.box || a.box.area <= 0 || b.box.area <= 0) return false
  const ratio = Math.min(a.box.area, b.box.area) / Math.max(a.box.area, b.box.area)
  if (ratio < SAME_LOT_AREA_RATIO) return false
  return overlapRatio(a.box, b.box) >= SAME_LOT_OVERLAP
}

function summarized(layer) {
  const items = []
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    items.push({ index: i, lrid: lridOf(feature), box: bboxOf(feature) })
  }
  return items
}

/** Indexes of the legacy layer that repeat a lot already drawn by `parcels`. */
export function legacyIndexesCoveredByCurrent(legacyItems, currentItems) {
  const drop = []
  for (const item of legacyItems) {
    if (currentItems.some((current) => sameLot(current, item))) drop.push(item.index)
  }
  return drop
}

function withoutCachedOwner(feature) {
  const properties = Object.create(null)
  const raw = feature.properties || {}
  for (const key of Object.keys(raw)) {
    if (OWNER_KEYS.has(String(key).toLowerCase())) continue
    properties[key] = raw[key]
  }
  const view = {
    type: feature.type,
    properties,
    loadGeometry: () => feature.loadGeometry(),
  }
  if (typeof feature.id === 'number' && Number.isFinite(feature.id)) view.id = feature.id
  return view
}

function layerView(layer, indexes) {
  return {
    name: layer.name,
    version: layer.version,
    extent: layer.extent,
    length: indexes.length,
    feature(i) {
      return withoutCachedOwner(layer.feature(indexes[i]))
    },
  }
}

/**
 * @param {Buffer | Uint8Array} buf raw MVT
 * @returns {Buffer} one outline per lot, with tile owner names removed
 */
function openTile(buf) {
  const pbf = new PbfReader(buf)
  // vector-tile still calls the pbf v3/v4 alias for uint64 values.
  if (typeof pbf.readVarint64 !== 'function') {
    pbf.readVarint64 = function readVarint64() { return this.readVarint(true) }
  }
  return new VectorTile(pbf)
}

export function prepareParcelTile(buf) {
  const tile = openTile(buf)
  const layers = {}
  const legacy = tile.layers[LEGACY_LAYER]
  const current = tile.layers[CURRENT_LAYER]
  const currentItems = current ? summarized(current) : []
  const legacyItems = legacy ? summarized(legacy) : []
  const dropped = new Set(legacyIndexesCoveredByCurrent(legacyItems, currentItems))

  for (const name of Object.keys(tile.layers)) {
    const layer = tile.layers[name]
    const indexes = []
    for (let i = 0; i < layer.length; i++) {
      if (name === LEGACY_LAYER && dropped.has(i)) continue
      indexes.push(i)
    }
    if (!indexes.length) continue
    layers[name] = layerView(layer, indexes)
  }

  return Buffer.from(fromVectorTileJs({ layers }))
}
