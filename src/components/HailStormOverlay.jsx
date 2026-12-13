import { useEffect, useState } from 'react'
import { Source, Layer, Marker as MapMarker, useMap } from 'react-map-gl/maplibre'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Home,
  Loader2,
  X,
} from 'lucide-react'
import { safeGetLayer } from '../utils/mapLayer'
import { formatEventTimeLocal, IEM_RADAR_TILE_MAXZOOM, radarDisplayName } from '../utils/nexradOverlay'

/** Parcel + hail report pins while viewing storm radar. */
export function HailStormMapMarkers({ parcel, event, address }) {
  if (!parcel?.lat || !parcel?.lng) return null

  const hasEvent =
    event?.lat != null &&
    event?.lng != null &&
    !Number.isNaN(Number(event.lat)) &&
    !Number.isNaN(Number(event.lng))

  const shortAddress =
    typeof address === 'string' && address.trim()
      ? address.trim().split(',')[0]
      : null

  return (
    <>
      {hasEvent ? (
        <MapMarker longitude={Number(event.lng)} latitude={Number(event.lat)} anchor="center">
          <div className="hail-storm-event-marker" title="Hail report location" aria-hidden>
            <span className="hail-storm-event-marker-core" />
            <span className="hail-storm-event-marker-ring" />
          </div>
        </MapMarker>
      ) : null}
      <MapMarker longitude={parcel.lng} latitude={parcel.lat} anchor="bottom">
        <div
          className="hail-storm-parcel-marker"
          role="img"
          aria-label={shortAddress ? `Property: ${shortAddress}` : 'Property location'}
        >
          {shortAddress ? (
            <span className="hail-storm-parcel-marker-label">{shortAddress}</span>
          ) : null}
          <div className="hail-storm-parcel-marker-pin-wrap">
            <div className="hail-storm-parcel-marker-pulse" aria-hidden />
            <div className="hail-storm-parcel-marker-pin">
              <Home className="h-4 w-4" strokeWidth={2.25} aria-hidden />
            </div>
          </div>
        </div>
      </MapMarker>
    </>
  )
}

const RADAR_LAYER_ID = 'hail-storm-radar-layer'
const BASEMAP_LAYER_IDS = ['basemap-layer', 'carto-labels-layer']

/**
 * Light basemap polish while storm radar is up — keep streets/terrain readable.
 */
export function HailStormBasemapDim({ active }) {
  const maps = useMap()
  const mapRef = maps?.current

  useEffect(() => {
    const map = mapRef?.getMap?.() ?? mapRef
    if (!map) return undefined

    const apply = () => {
      for (const id of BASEMAP_LAYER_IDS) {
        if (!safeGetLayer(map, id)) continue
        try {
          if (id === 'basemap-layer') {
            map.setPaintProperty(id, 'raster-opacity', active ? 0.95 : 1)
            map.setPaintProperty(id, 'raster-saturation', active ? -0.08 : 0)
            map.setPaintProperty(id, 'raster-brightness-min', 0)
            map.setPaintProperty(id, 'raster-brightness-max', active ? 0.98 : 1)
            map.setPaintProperty(id, 'raster-contrast', 0)
          } else {
            map.setPaintProperty(id, 'raster-opacity', active ? 0.95 : 1)
          }
        } catch {
          /* layer paint not ready */
        }
      }
    }

    apply()
    try {
      map.on('styledata', apply)
    } catch {
      return undefined
    }
    return () => {
      try { map.off('styledata', apply) } catch { /* map already removed */ }
      for (const id of BASEMAP_LAYER_IDS) {
        if (!safeGetLayer(map, id)) continue
        try {
          map.setPaintProperty(id, 'raster-opacity', 1)
          if (id === 'basemap-layer') {
            map.setPaintProperty(id, 'raster-saturation', 0)
            map.setPaintProperty(id, 'raster-brightness-min', 0)
            map.setPaintProperty(id, 'raster-brightness-max', 1)
            map.setPaintProperty(id, 'raster-contrast', 0)
          }
        } catch {
          /* ignore */
        }
      }
    }
  }, [mapRef, active])

  return null
}

export function HailStormOverlay({ tileUrl }) {
  const maps = useMap()
  const mapRef = maps?.current

  useEffect(() => {
    const map = mapRef?.getMap?.() ?? mapRef
    if (!map || !tileUrl) return

    const promote = () => {
      try {
        if (map.getLayer(RADAR_LAYER_ID)) map.moveLayer(RADAR_LAYER_ID)
      } catch {
        /* style not ready */
      }
    }

    promote()
    map.on('styledata', promote)
    return () => {
      map.off('styledata', promote)
    }
  }, [mapRef, tileUrl])

  if (!tileUrl) return null

  return (
    <Source
      key={tileUrl}
      id="hail-storm-radar"
      type="raster"
      tiles={[tileUrl]}
      tileSize={256}
      scheme="xyz"
      minzoom={1}
      maxzoom={IEM_RADAR_TILE_MAXZOOM}
      attribution="NEXRAD via Iowa Environmental Mesonet"
    >
      <Layer
        id={RADAR_LAYER_ID}
        type="raster"
        paint={{
          // More transparent storm colors so streets/terrain stay readable.
          'raster-opacity': 0.55,
          'raster-fade-duration': 0,
          'raster-contrast': 0.05,
          'raster-saturation': 0.12,
          'raster-brightness-min': 0,
          'raster-brightness-max': 1,
        }}
      />
    </Source>
  )
}

const RADAR_LEGEND_STOPS = [
  { color: '#72f472', label: 'Light' },
  { color: '#f8f020', label: 'Mod' },
  { color: '#f09000', label: 'Heavy' },
  { color: '#e01010', label: 'Severe' },
  { color: '#f040f0', label: 'Hail' },
]

function StormRadarLegend() {
  return (
    <div className="hail-storm-legend" aria-label="Radar reflectivity key">
      <p className="hail-storm-legend-label">Radar key</p>
      <div className="hail-storm-legend-scale">
        {RADAR_LEGEND_STOPS.map((stop) => (
          <div key={stop.label} className="hail-storm-legend-stop">
            <span className="hail-storm-legend-swatch" style={{ background: stop.color }} aria-hidden />
            <span className="hail-storm-legend-stop-label">{stop.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function formatStormTitleDate(dateStr) {
  if (!dateStr) return 'Storm Event'
  const [y, m, d] = String(dateStr).split('-').map(Number)
  if (!y || !m || !d) return dateStr
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** Compact date for the collapsed single-line summary. */
function formatStormDateCompact(dateStr) {
  if (!dateStr) return null
  const [y, m, d] = String(dateStr).split('-').map(Number)
  if (!y || !m || !d) return dateStr
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function StormDetailField({ label, value, highlight }) {
  return (
    <div className="hail-storm-detail-field">
      <span className="hail-storm-detail-label">{label}</span>
      <span className={`hail-storm-detail-value${highlight ? ' hail-storm-detail-value-highlight' : ''}`}>
        {value ?? '—'}
      </span>
    </div>
  )
}

function buildCollapsedSummary(event) {
  const parts = []
  const date = formatStormDateCompact(event?.date)
  if (date) parts.push(date)
  if (event?.hail_size_inches) parts.push(`${event.hail_size_inches}"`)
  if (event?.distance_mi != null) parts.push(`${event.distance_mi} mi`)
  return parts.join(' · ')
}

/** Storm map controls — docked above the mobile action bar. */
export function HailStormDismissPill({
  event,
  onDismiss,
  timeline,
}) {
  const [infoCollapsed, setInfoCollapsed] = useState(false)

  useEffect(() => {
    setInfoCollapsed(false)
  }, [event?.date, event?.lat, event?.lng, event?.time_utc])

  if (!event) return null

  const {
    frames = [],
    frameLabel,
    frameIndex,
    frameCount,
    loading,
    canStep,
    canPrev,
    canNext,
    stepPrev,
    stepNext,
    hasRadarData,
    isReportFrame,
    radarName,
    radarId,
  } = timeline ?? {}

  const radarOk = event?.year >= 1995
  const timeLabel = formatEventTimeLocal(event.time_utc, event.date, undefined, event)
  const siteLabel = radarDisplayName(radarId, radarName)
  const progressPct = timelineProgress(frameIndex, frameCount)
  const reportIdx = frames.findIndex((f) => f.offsetHours === 0)
  const reportMarkerPct =
    reportIdx >= 0 && frameCount > 1 ? timelineProgress(reportIdx, frameCount) : null
  const collapsedSummary = buildCollapsedSummary(event)

  return (
    <div className="hail-storm-panel-wrap" aria-label="Hail storm map controls">
      <div className={`hail-storm-panel${infoCollapsed ? ' hail-storm-panel--collapsed' : ''}`}>
        <header className="hail-storm-panel-header">
          <button
            type="button"
            className="hail-storm-exit-btn"
            onClick={onDismiss}
            title="Exit storm map"
            aria-label="Exit storm map and return to Hail Data"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>

          {infoCollapsed ? (
            <p className="hail-storm-collapsed-summary" title={collapsedSummary}>
              {collapsedSummary || formatStormTitleDate(event.date)}
            </p>
          ) : (
            <div className="hail-storm-panel-title-wrap">
              <p className="hail-storm-panel-title">{formatStormTitleDate(event.date)}</p>
              <p className="hail-storm-panel-subtitle">
                {timeLabel ? `Report ${timeLabel}` : 'NEXRAD radar replay'}
                {radarOk && siteLabel ? ` · ${siteLabel}` : ''}
              </p>
            </div>
          )}

          <button
            type="button"
            className="hail-storm-collapse-btn"
            onClick={() => setInfoCollapsed((v) => !v)}
            aria-expanded={!infoCollapsed}
            aria-controls="hail-storm-info-body"
            title={infoCollapsed ? 'Expand storm details' : 'Collapse storm details'}
            aria-label={infoCollapsed ? 'Expand storm details' : 'Collapse storm details'}
          >
            {infoCollapsed ? (
              <ChevronUp className="h-5 w-5" aria-hidden />
            ) : (
              <ChevronDown className="h-5 w-5" aria-hidden />
            )}
          </button>
        </header>

        {!infoCollapsed ? (
          <div id="hail-storm-info-body" className="hail-storm-info-body">
            <div className="hail-storm-details hail-storm-details--row">
              <StormDetailField
                label="Distance"
                value={event.distance_mi != null ? `${event.distance_mi} mi` : null}
              />
              <StormDetailField
                label="Hail Size"
                value={event.hail_size_inches ? `${event.hail_size_inches}"` : null}
                highlight
              />
            </div>
            {radarOk ? <StormRadarLegend /> : null}
          </div>
        ) : null}

        {radarOk && canStep ? (
          <div className="hail-storm-panel-radar">
            <p className="hail-storm-radar-label">Radar Timeline</p>
            <div className="hail-storm-panel-timeline" role="toolbar" aria-label="Storm radar timeline">
              <button
                type="button"
                className="hail-storm-step-btn"
                onClick={stepPrev}
                disabled={loading || !canPrev}
                title="Earlier radar frame"
                aria-label="Earlier radar frame"
              >
                <ChevronLeft aria-hidden />
              </button>
              <div className="hail-storm-frame-info" aria-live="polite">
                {loading ? (
                  <span className="hail-storm-frame-loading">
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                    Loading radar…
                  </span>
                ) : (
                  <span className="hail-storm-frame-time">{frameLabel}</span>
                )}
              </div>
              <button
                type="button"
                className="hail-storm-step-btn"
                onClick={stepNext}
                disabled={loading || !canNext}
                title="Later radar frame"
                aria-label="Later radar frame"
              >
                <ChevronRight aria-hidden />
              </button>
            </div>
            {!loading && frameCount > 0 ? (
              <div
                className="hail-storm-progress"
                role="slider"
                aria-valuemin={0}
                aria-valuemax={Math.max(0, frameCount - 1)}
                aria-valuenow={frameIndex}
                aria-label={`Radar timeline, ${isReportFrame ? 'at report time' : frameLabel}`}
              >
                <div className="hail-storm-progress-track">
                  <div
                    className="hail-storm-progress-fill"
                    style={{ width: `${progressPct}%` }}
                  />
                  {reportMarkerPct != null ? (
                    <span
                      className="hail-storm-progress-report"
                      style={{ left: `${reportMarkerPct}%` }}
                      title="Hail report time"
                      aria-hidden
                    />
                  ) : null}
                  <span
                    className="hail-storm-progress-thumb"
                    style={{ left: `${progressPct}%` }}
                    aria-hidden
                  />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {!radarOk ? (
          <p className="hail-storm-panel-status">Radar unavailable before 1995</p>
        ) : null}
        {radarOk && !loading && !hasRadarData && !canStep ? (
          <p className="hail-storm-panel-status">No radar data for this time</p>
        ) : null}
        {radarOk && !loading && !hasRadarData && canStep ? (
          <p className="hail-storm-panel-status">No radar tiles for this frame</p>
        ) : null}
      </div>
    </div>
  )
}

function timelineProgress(frameIndex, frameCount) {
  if (!frameCount || frameCount <= 1) return 0
  return (frameIndex / (frameCount - 1)) * 100
}
