import { safeGetLayer } from './mapLayer'

/** Layer ids that currently exist on the map style. */
export function existingMapLayers(map, layerIds) {
  return (layerIds || []).filter((id) => Boolean(safeGetLayer(map, id)))
}

/**
 * queryRenderedFeatures that ignores missing layers.
 * MapLibre throws if any requested layer is absent from the current style.
 */
export function queryRenderedFeaturesSafe(map, geometry, options = {}) {
  if (!map || typeof map.queryRenderedFeatures !== 'function') return []
  const requested = options.layers
  const layers = requested ? existingMapLayers(map, requested) : undefined
  if (requested && layers.length === 0) return []
  try {
    if (geometry == null) {
      return map.queryRenderedFeatures(layers ? { ...options, layers } : options) || []
    }
    return map.queryRenderedFeatures(geometry, layers ? { ...options, layers } : options) || []
  } catch {
    return []
  }
}
