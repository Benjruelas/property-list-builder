import { useEffect, useState } from 'react'
import { firstBasemapSymbolLayerId } from '../utils/mapLabelOrder'

/** Reactive beforeId so route layers stay under basemap labels after a style swap. */
export function useBasemapLabelBeforeId(mapRef) {
  const [beforeId, setBeforeId] = useState(undefined)

  useEffect(() => {
    const map = mapRef?.current
    if (!map?.on) return undefined
    const sync = () => setBeforeId(firstBasemapSymbolLayerId(map))
    sync()
    map.on('styledata', sync)
    map.on('style.load', sync)
    return () => {
      map.off('styledata', sync)
      map.off('style.load', sync)
    }
  }, [mapRef, mapRef?.current])

  return beforeId
}
