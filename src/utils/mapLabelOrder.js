import { CARTO_LABELS_LAYER_ID } from '../config/mapProviders'
import { BASEMAP_PLACE_LABEL_ID } from '../config/streetBasemapStyle'
import { safeGetLayer } from './mapLayer'

/**
 * First basemap symbol layer. Parcel outlines and routes insert before this
 * so street names and POI labels stay readable. Interactive markers stay above.
 */
export function firstBasemapSymbolLayerId(map) {
  if (!map) return undefined
  try {
    const layers = map.getStyle?.()?.layers || []
    const basemapSymbol = layers.find((layer) => (
      layer?.type === 'symbol' && String(layer.id || '').startsWith('basemap-')
    ))
    if (basemapSymbol?.id) return basemapSymbol.id
    if (safeGetLayer(map, BASEMAP_PLACE_LABEL_ID)) return BASEMAP_PLACE_LABEL_ID
    if (safeGetLayer(map, CARTO_LABELS_LAYER_ID)) return CARTO_LABELS_LAYER_ID
  } catch {
    /* style swapping */
  }
  return undefined
}

export function addLayerBelowBasemapLabels(map, layer) {
  if (!map || !layer?.id) return
  const beforeId = firstBasemapSymbolLayerId(map)
  if (beforeId && safeGetLayer(map, beforeId)) map.addLayer(layer, beforeId)
  else map.addLayer(layer)
}

export function moveLayersBelowBasemapLabels(map, layerIds) {
  if (!map || !Array.isArray(layerIds)) return
  const beforeId = firstBasemapSymbolLayerId(map)
  if (!beforeId || !safeGetLayer(map, beforeId)) return
  for (const id of layerIds) {
    if (!safeGetLayer(map, id)) continue
    try {
      map.moveLayer(id, beforeId)
    } catch {
      /* style swapping */
    }
  }
}
