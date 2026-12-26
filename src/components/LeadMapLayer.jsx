import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Source, Layer } from 'react-map-gl/maplibre'
import {
  buildLeadMapGeoJSON,
  buildParcelCentroidIndex,
  distinctLeadMapColors,
} from '@/utils/leadMapFeatures'
import { PARCEL_FILL_LAYERS } from '@/config/parcelTiles'
import { CARTO_LABELS_LAYER_ID } from '@/config/mapProviders'
import {
  DOTS_MIN_ZOOM,
  HEATMAP_MAX_ZOOM,
  heatmapPaintForColor,
  leadGlowPaint,
  PARCEL_CLOSE_ZOOM,
} from '@/utils/leadMapStyle'

const SOURCE_ID = 'leads-map'
const GLOW_LAYER = 'leads-map-glow'
const CORE_LAYER = 'leads-map-core'
const ICON_LAYER = 'leads-map-icon'
const ICON_ID = 'leads-map-user-icon'

function colorLayerKey(hex) {
  return String(hex || '').replace('#', '').toLowerCase()
}

/** White person silhouette for symbol layer (status color comes from the glow/core). */
function createLeadIconImageData(size = 64) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.clearRect(0, 0, size, size)
  ctx.fillStyle = '#ffffff'

  const cx = size * 0.5
  const headR = size * 0.14

  // Head
  ctx.beginPath()
  ctx.arc(cx, size * 0.32, headR, 0, Math.PI * 2)
  ctx.fill()

  // Shoulders / torso
  ctx.beginPath()
  ctx.moveTo(size * 0.18, size * 0.78)
  ctx.quadraticCurveTo(cx, size * 0.52, size * 0.82, size * 0.78)
  ctx.lineTo(size * 0.82, size * 0.88)
  ctx.quadraticCurveTo(cx, size * 0.82, size * 0.18, size * 0.88)
  ctx.closePath()
  ctx.fill()

  return ctx.getImageData(0, 0, size, size)
}

function ensureLeadIcon(map) {
  if (!map || map.hasImage?.(ICON_ID)) return
  const imageData = createLeadIconImageData(64)
  if (!imageData) return
  try {
    map.addImage(ICON_ID, imageData, { pixelRatio: 2 })
  } catch {
    /* already added or map not ready */
  }
}

function queryParcelFeatures(map) {
  try {
    const layers = PARCEL_FILL_LAYERS.filter((id) => {
      try { return !!map.getLayer?.(id) } catch { return false }
    })
    if (!layers.length) return []
    return map.queryRenderedFeatures({ layers }) || []
  } catch {
    return []
  }
}

/**
 * Always-on lead overlay: status heatmaps (zoomed out), glowing dots + lead icon,
 * click opens lead details. Icons snap to parcel centroids when tiles are loaded.
 *
 * Keep mounted across hail-storm view — toggling `visible` hides layers without
 * unmounting the MapLibre source (remount can fail to restore markers on mobile).
 */
export function LeadMapLayer({
  mapRef,
  mapReady = false,
  leads = [],
  leadStatuses = null,
  dealCountByLead = null,
  onLeadClick,
  visible = true,
}) {
  const onLeadClickRef = useRef(onLeadClick)
  const visibleRef = useRef(visible)
  useEffect(() => { onLeadClickRef.current = onLeadClick }, [onLeadClick])
  useEffect(() => { visibleRef.current = visible }, [visible])

  const [centroidByParcelId, setCentroidByParcelId] = useState(() => new Map())
  const [labelBeforeId, setLabelBeforeId] = useState(undefined)

  const refreshCentroids = useCallback(() => {
    const map = mapRef?.current
    if (!map) return
    const next = buildParcelCentroidIndex(queryParcelFeatures(map))
    setCentroidByParcelId((prev) => {
      if (prev.size === next.size) {
        let same = true
        for (const [k, v] of next) {
          const p = prev.get(k)
          if (!p || p[0] !== v[0] || p[1] !== v[1]) {
            same = false
            break
          }
        }
        if (same) return prev
      }
      return next
    })
  }, [mapRef])

  useEffect(() => {
    if (!mapReady) return undefined
    const map = mapRef?.current
    if (!map) return undefined

    const syncLabelStack = () => {
      try {
        setLabelBeforeId(map.getLayer?.(CARTO_LABELS_LAYER_ID) ? CARTO_LABELS_LAYER_ID : undefined)
      } catch {
        setLabelBeforeId(undefined)
      }
    }
    syncLabelStack()
    map.on?.('styledata', syncLabelStack)
    map.on?.('style.load', syncLabelStack)
    return () => {
      map.off?.('styledata', syncLabelStack)
      map.off?.('style.load', syncLabelStack)
    }
  }, [mapRef, mapReady])

  useEffect(() => {
    if (!mapReady) return undefined
    const map = mapRef?.current
    if (!map) return undefined

    const onSettle = () => refreshCentroids()
    refreshCentroids()
    map.on?.('moveend', onSettle)
    map.on?.('zoomend', onSettle)
    map.on?.('idle', onSettle)
    return () => {
      map.off?.('moveend', onSettle)
      map.off?.('zoomend', onSettle)
      map.off?.('idle', onSettle)
    }
  }, [mapRef, mapReady, refreshCentroids, leads.length])

  const geojson = useMemo(
    () => buildLeadMapGeoJSON(leads, {
      dealCountByLead,
      leadStatuses,
      centroidByParcelId,
    }),
    [leads, dealCountByLead, leadStatuses, centroidByParcelId],
  )

  const statusColors = useMemo(() => distinctLeadMapColors(geojson), [geojson])

  const heatLayerIds = useMemo(
    () => statusColors.map((color) => `leads-heat-${colorLayerKey(color)}`),
    [statusColors],
  )

  useEffect(() => {
    if (!mapReady) return undefined
    const map = mapRef?.current
    if (!map) return undefined

    const register = () => ensureLeadIcon(map)
    register()
    map.on?.('style.load', register)
    map.on?.('load', register)
    return () => {
      map.off?.('style.load', register)
      map.off?.('load', register)
    }
  }, [mapRef, mapReady, geojson.features.length])

  useEffect(() => {
    if (!mapReady) return undefined
    const map = mapRef?.current
    if (!map) return undefined

    const allLayerIds = [...heatLayerIds, GLOW_LAYER, CORE_LAYER, ICON_LAYER]
    const applyVisibility = () => {
      const value = visibleRef.current ? 'visible' : 'none'
      for (const layerId of allLayerIds) {
        try {
          if (map.getLayer?.(layerId)) map.setLayoutProperty(layerId, 'visibility', value)
        } catch {
          /* layer not ready */
        }
      }
    }

    applyVisibility()
    map.on?.('idle', applyVisibility)
    return () => {
      map.off?.('idle', applyVisibility)
    }
  }, [mapRef, mapReady, visible, heatLayerIds, geojson.features.length])

  useEffect(() => {
    if (!mapReady || !visible) return undefined
    const map = mapRef?.current
    if (!map) return undefined

    const interactiveIds = [GLOW_LAYER, CORE_LAYER, ICON_LAYER]

    const onClick = (e) => {
      if (!visibleRef.current) return
      const leadId = e.features?.[0]?.properties?.leadId
        || (map.queryRenderedFeatures?.(e.point, { layers: interactiveIds }) || [])[0]?.properties?.leadId
      if (!leadId) return
      e.originalEvent?.stopPropagation?.()
      e.preventDefault?.()
      onLeadClickRef.current?.(leadId)
    }

    const onEnter = () => {
      if (!visibleRef.current) return
      const canvas = map.getCanvas?.()
      if (canvas) canvas.style.cursor = 'pointer'
    }
    const onLeave = () => {
      const canvas = map.getCanvas?.()
      if (canvas) canvas.style.cursor = ''
    }

    // Wait until layers exist (Source/Layer mount after first paint).
    let attached = false
    const tryAttach = () => {
      try {
        if (!map.getLayer?.(CORE_LAYER)) return
      } catch {
        return
      }
      if (attached) return
      attached = true
      for (const layerId of interactiveIds) {
        map.on('click', layerId, onClick)
        map.on('mouseenter', layerId, onEnter)
        map.on('mouseleave', layerId, onLeave)
      }
    }

    tryAttach()
    map.on('idle', tryAttach)

    return () => {
      map.off('idle', tryAttach)
      if (attached) {
        for (const layerId of interactiveIds) {
          map.off('click', layerId, onClick)
          map.off('mouseenter', layerId, onEnter)
          map.off('mouseleave', layerId, onLeave)
        }
      }
      const canvas = map.getCanvas?.()
      if (canvas) canvas.style.cursor = ''
    }
  }, [mapRef, mapReady, visible, statusColors.length])

  if (!geojson.features.length) return null

  const layerVisibility = visible ? 'visible' : 'none'

  return (
    <Source id={SOURCE_ID} type="geojson" data={geojson}>
      {statusColors.map((color) => {
        const key = colorLayerKey(color)
        return (
          <Layer
            key={`leads-heat-${key}`}
            id={`leads-heat-${key}`}
            type="heatmap"
            maxzoom={HEATMAP_MAX_ZOOM}
            beforeId={labelBeforeId}
            filter={['==', ['get', 'color'], color]}
            layout={{ visibility: layerVisibility }}
            paint={heatmapPaintForColor(color)}
          />
        )
      })}
      <Layer
        id={GLOW_LAYER}
        type="circle"
        minzoom={DOTS_MIN_ZOOM}
        beforeId={labelBeforeId}
        layout={{ visibility: layerVisibility }}
        paint={leadGlowPaint()}
      />
      <Layer
        id={CORE_LAYER}
        type="circle"
        minzoom={DOTS_MIN_ZOOM}
        beforeId={labelBeforeId}
        layout={{ visibility: layerVisibility }}
        paint={{
          'circle-color': ['get', 'color'],
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            DOTS_MIN_ZOOM, 4,
            15, 7,
            PARCEL_CLOSE_ZOOM, 6,
            18, 7,
          ],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': [
            'interpolate', ['linear'], ['zoom'],
            DOTS_MIN_ZOOM, 0,
            11, 0.55,
            12, 0.9,
            15, 1,
          ],
          'circle-stroke-opacity': [
            'interpolate', ['linear'], ['zoom'],
            DOTS_MIN_ZOOM, 0,
            11, 0.4,
            12, 0.85,
            15, 1,
          ],
        }}
      />
      <Layer
        id={ICON_LAYER}
        type="symbol"
        minzoom={DOTS_MIN_ZOOM}
        beforeId={labelBeforeId}
        layout={{
          visibility: layerVisibility,
          'icon-image': ICON_ID,
          'icon-size': [
            'interpolate', ['linear'], ['zoom'],
            DOTS_MIN_ZOOM, 0.35,
            15, 0.45,
            18, 0.55,
          ],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-placement': 'point',
        }}
        paint={{
          'icon-opacity': [
            'interpolate', ['linear'], ['zoom'],
            DOTS_MIN_ZOOM, 0,
            11, 0.5,
            12, 0.9,
            15, 1,
          ],
        }}
      />
    </Source>
  )
}

export default LeadMapLayer
