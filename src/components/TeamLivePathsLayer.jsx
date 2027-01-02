import { useEffect, useMemo } from 'react'
import { Marker, Source, Layer } from 'react-map-gl/maplibre'
import { colorForLiveUid, liveSessionLabel } from '../utils/teamLivePaths'
import { pathCasingForBasemap, pathGlowFromColor, pathStrokeForBasemap } from '../utils/pathColors'
import { useBasemapLabelBeforeId } from '../hooks/useBasemapLabelBeforeId'
import { moveLayersBelowBasemapLabels } from '../utils/mapLabelOrder'

const EMPTY_FC = { type: 'FeatureCollection', features: [] }

/**
 * Map overlay: teammate live trails + position markers (admin view).
 */
export function TeamLivePathsLayer({ sessions = [], mapStyle = 'satellite', uiTheme = 'dark', mapRef }) {
  const pathCasing = pathCasingForBasemap({ mapStyle, uiTheme })
  const labelBeforeId = useBasemapLabelBeforeId(mapRef)
  useEffect(() => {
    moveLayersBelowBasemapLabels(mapRef?.current, [
      'team-live-paths-glow',
      'team-live-paths-casing',
      'team-live-paths-casing-inner',
      'team-live-paths-stroke',
    ])
  }, [mapRef, labelBeforeId, pathCasing, sessions.length])
  const geojson = useMemo(() => {
    const features = []
    for (const session of sessions) {
      const pts = Array.isArray(session.points) ? session.points : []
      if (pts.length < 2) continue
      const color = pathStrokeForBasemap(colorForLiveUid(session.uid), { mapStyle, uiTheme })
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: pts.map((p) => [p.lng, p.lat]),
        },
        properties: {
          uid: session.uid,
          color,
          glow: pathGlowFromColor(color),
        },
      })
    }
    return { type: 'FeatureCollection', features }
  }, [sessions, mapStyle, uiTheme])

  if (!sessions.length) return null

  return (
    <>
      {geojson.features.length > 0 ? (
        <Source id="team-live-paths" type="geojson" data={geojson}>
          <Layer
            id="team-live-paths-glow"
            type="line"
            beforeId={labelBeforeId}
            paint={{
              'line-color': ['get', 'glow'],
              'line-width': 10,
              'line-opacity': 0.45,
            }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
          {pathCasing ? (
            <Layer
              id="team-live-paths-casing"
              type="line"
              source="team-live-paths"
              beforeId={labelBeforeId}
              paint={{
                'line-color': pathCasing.outer,
                'line-width': 9,
                'line-opacity': 0.95,
              }}
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            />
          ) : null}
          {pathCasing ? (
            <Layer
              id="team-live-paths-casing-inner"
              type="line"
              source="team-live-paths"
              beforeId={labelBeforeId}
              paint={{
                'line-color': pathCasing.inner,
                'line-width': 7,
                'line-opacity': 0.95,
              }}
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            />
          ) : null}
          <Layer
            id="team-live-paths-stroke"
            type="line"
            beforeId={labelBeforeId}
            paint={{
              'line-color': ['get', 'color'],
              'line-width': 4,
              'line-opacity': 0.95,
            }}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
          />
        </Source>
      ) : (
        <Source id="team-live-paths" type="geojson" data={EMPTY_FC} />
      )}
      {sessions.map((session) => {
        if (!Number.isFinite(session.lat) || !Number.isFinite(session.lng)) return null
        const color = colorForLiveUid(session.uid)
        const label = liveSessionLabel(session)
        return (
          <Marker
            key={session.uid}
            longitude={session.lng}
            latitude={session.lat}
            anchor="bottom"
          >
            <div className="team-live-path-marker" title={session.email || label}>
              <div
                className="team-live-path-marker-dot"
                style={{ background: color, boxShadow: `0 0 0 3px ${color}55` }}
              />
              <div className="team-live-path-marker-label">{label}</div>
            </div>
          </Marker>
        )
      })}
    </>
  )
}

export default TeamLivePathsLayer
