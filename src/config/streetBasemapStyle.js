import { normalizeUiTheme } from '../utils/uiTheme'

const OPENFREEMAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> '
  + '<a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> '
  + 'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>'

export const OPENFREEMAP_PLANET_URL = 'https://tiles.openfreemap.org/planet'
export const OPENFREEMAP_GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'

const PALETTES = {
  light: {
    background: '#f6f7f4',
    water: '#c5d7e6',
    park: '#e3eedd',
    building: '#e7e4de',
    buildingOutline: '#c8c2b8',
    roadCasing: '#ffffff',
    roadMinor: '#6b7280',
    roadSecondary: '#374151',
    roadPrimary: '#111827',
    label: '#111827',
    labelHalo: '#ffffff',
    place: '#1f2937',
  },
  dark: {
    background: '#0a0a0a',
    water: '#111827',
    park: '#121812',
    building: '#1c1c1c',
    buildingOutline: '#2f2f2f',
    roadCasing: '#050505',
    roadMinor: '#9ca3af',
    roadSecondary: '#d1d5db',
    roadPrimary: '#f8fafc',
    label: '#f8fafc',
    labelHalo: '#000000',
    place: '#f1f5f9',
  },
  glass: {
    background: '#121826',
    water: '#1a2740',
    park: '#182433',
    building: '#0e1524',
    buildingOutline: '#2a3a55',
    roadCasing: '#0c101c',
    roadMinor: '#93c5fd',
    roadSecondary: '#dbeafe',
    roadPrimary: '#f8fafc',
    label: '#e0f2fe',
    labelHalo: '#0c101c',
    place: '#f0f9ff',
  },
  satellite: {
    background: '#0a0a0a',
    water: '#0a0a0a',
    park: '#0a0a0a',
    building: '#0a0a0a',
    buildingOutline: '#0a0a0a',
    roadCasing: '#0a0a0a',
    roadMinor: '#0a0a0a',
    roadSecondary: '#0a0a0a',
    roadPrimary: '#0a0a0a',
    label: '#ffffff',
    labelHalo: 'rgba(0,0,0,0.85)',
    place: '#ffffff',
  },
}

const ROAD_FILTER = {
  minor: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'street', 'street_limited']]],
  secondary: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]],
  primary: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
}

function roadLine(id, filter, color, widthStops) {
  return {
    id,
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    filter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': color,
      'line-width': ['interpolate', ['linear'], ['zoom'], ...widthStops],
    },
  }
}

function labelLayer(id, sourceLayer, filter, palette, sizeStops, extraLayout = {}) {
  return {
    id,
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': sourceLayer,
    filter,
    minzoom: extraLayout.minzoom,
    layout: {
      'text-field': ['coalesce', ['get', 'name'], ['get', 'housenumber'], ''],
      'text-font': ['Noto Sans Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], ...sizeStops],
      'text-padding': 2,
      'text-max-width': 8,
      ...extraLayout.layout,
    },
    paint: {
      'text-color': palette.label,
      'text-halo-color': palette.labelHalo,
      'text-halo-width': 1.6,
      'text-halo-blur': 0.2,
    },
  }
}

export const BASEMAP_PLACE_LABEL_ID = 'basemap-place-label'

/** Fill colors a parcel or route can cross on a street theme. */
export function streetOverlaySurfaces(uiTheme) {
  const palette = streetPaletteForTheme(uiTheme)
  return [
    palette.background,
    palette.water,
    palette.park,
    palette.building,
    palette.roadCasing,
    palette.roadMinor,
    palette.roadSecondary,
    palette.roadPrimary,
  ]
}

/** Shared crisp vector labels: street names, places, house numbers, sparse POIs. */
export function buildStreetLabelLayers(paletteKey = 'satellite') {
  const palette = PALETTES[paletteKey] || PALETTES.satellite
  return [
    labelLayer(
      BASEMAP_PLACE_LABEL_ID,
      'place',
      ['in', ['get', 'class'], ['literal', ['city', 'town', 'village']]],
      { ...palette, label: palette.place },
      [8, 12, 14, 16],
    ),
    labelLayer(
      'basemap-street-label',
      'transportation_name',
      ['has', 'name'],
      palette,
      [12, 11, 16, 14, 18, 16],
      { minzoom: 12, layout: { 'symbol-placement': 'line', 'text-rotation-alignment': 'map' } },
    ),
    labelLayer(
      'basemap-housenumber',
      'housenumber',
      ['has', 'housenumber'],
      palette,
      [16, 11, 18, 13],
      { minzoom: 16 },
    ),
    labelLayer(
      'basemap-poi-label',
      'poi',
      ['all', ['has', 'name'], ['<=', ['get', 'rank'], 8]],
      palette,
      [15, 11, 17, 13],
      { minzoom: 15 },
    ),
  ]
}

function buildStreetBodyLayers(palette) {
  return [
    { id: 'background', type: 'background', paint: { 'background-color': palette.background } },
    {
      id: 'water',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'water',
      paint: { 'fill-color': palette.water },
    },
    {
      id: 'park',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'park',
      paint: { 'fill-color': palette.park, 'fill-opacity': 0.9 },
    },
    {
      id: 'building',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 14,
      paint: {
        'fill-color': palette.building,
        'fill-outline-color': palette.buildingOutline,
        'fill-opacity': 0.95,
      },
    },
    roadLine('road-minor-casing', ROAD_FILTER.minor, palette.roadCasing, [13, 1.2, 16, 3.2, 18, 6]),
    roadLine('road-secondary-casing', ROAD_FILTER.secondary, palette.roadCasing, [11, 1.6, 16, 5, 18, 9]),
    roadLine('road-primary-casing', ROAD_FILTER.primary, palette.roadCasing, [8, 2, 16, 7, 18, 12]),
    roadLine('road-minor', ROAD_FILTER.minor, palette.roadMinor, [13, 0.6, 16, 2, 18, 4]),
    roadLine('road-secondary', ROAD_FILTER.secondary, palette.roadSecondary, [11, 1, 16, 3.2, 18, 6.5]),
    roadLine('road-primary', ROAD_FILTER.primary, palette.roadPrimary, [8, 1.4, 16, 4.8, 18, 9]),
  ]
}

export function streetPaletteForTheme(uiTheme) {
  return PALETTES[normalizeUiTheme(uiTheme)]
}

/**
 * Custom OpenFreeMap vector street style. No remote style JSON, no raster blur.
 * @param {string} [uiTheme]
 */
export function buildStreetBasemapStyle(uiTheme) {
  const theme = normalizeUiTheme(uiTheme)
  const palette = PALETTES[theme]
  return {
    version: 8,
    name: `knockscout-street-${theme}`,
    metadata: {
      'knockscout:provider': 'openfreemap',
      'knockscout:style': theme,
      'knockscout:theme': theme,
    },
    sources: {
      openmaptiles: {
        type: 'vector',
        url: OPENFREEMAP_PLANET_URL,
        attribution: OPENFREEMAP_ATTRIBUTION,
      },
    },
    glyphs: OPENFREEMAP_GLYPHS_URL,
    layers: [
      ...buildStreetBodyLayers(palette),
      ...buildStreetLabelLayers(theme),
    ],
  }
}

/** Theme-invariant vector labels for satellite / hybrid imagery. */
export function satelliteLabelSourcesAndLayers() {
  return {
    sources: {
      openmaptiles: {
        type: 'vector',
        url: OPENFREEMAP_PLANET_URL,
        attribution: OPENFREEMAP_ATTRIBUTION,
      },
    },
    layers: buildStreetLabelLayers('satellite'),
    glyphs: OPENFREEMAP_GLYPHS_URL,
  }
}
