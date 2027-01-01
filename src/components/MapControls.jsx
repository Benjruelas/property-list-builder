import { Navigation, Compass, Camera, Plus, CheckSquare, Square, Route, X } from 'lucide-react'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'
import { MAP_CHROME_BTN } from '@/lib/mapChrome'
import { WAITING_FOR_GPS } from '@/utils/pathRecording'

export function MapControls({
  onRecenter,
  locationPermission,
  onToggleCompass,
  isCompassActive,
  /** Called before every map-control action to dismiss any open parcel popup */
  onCloseParcelPopup,
  /** Quick Photo Mode — geolocate, resolve parcel, jump straight to camera. */
  onQuickPhotoMode,
  /** When true, fade out and ignore pointer events (e.g. Office is open). */
  faded = false,
  /** Search control rendered as the first tool in the bar. */
  searchSlot = null,
  onToggleMultiSelect,
  isMultiSelectActive = false,
  multiSelectParcelCount = 0,
  onCancelMultiSelect,
  onOpenListPanel,
  onTogglePathTracking,
  isPathTrackingActive = false,
  pathGpsWaiting = false,
  currentUser,
  /** Render inside the Office sheet instead of floating on the map. */
  embedded = false,
  /** Called after a map tool runs so Office can close and return to the map. */
  onToolUsed,
}) {
  const locationUnavailable = locationPermission != null && locationPermission !== 'granted'
  const multiSelectAddToListMode = isMultiSelectActive && multiSelectParcelCount > 0
  const runAction = (fn) => (...args) => {
    onCloseParcelPopup?.()
    const result = fn?.(...args)
    onToolUsed?.()
    return result
  }

  const workTools = (
    <>
      <div className={cn('map-tool-bar__select', multiSelectAddToListMode && 'is-selecting')}>
        {multiSelectAddToListMode && (
          <div
            className="map-tool-bar__select-flyout"
            role="group"
            aria-label="Multi-select actions"
          >
            <Button
              type="button"
              variant="glass"
              onClick={runAction(() => onCancelMultiSelect?.())}
              className={cn(
                MAP_CHROME_BTN,
                'map-chrome-tool bg-red-600/90 hover:bg-red-700/95 border-red-400/60 text-white'
              )}
              title="Cancel multi-select and clear selection"
              aria-label="Cancel multi-select"
              tabIndex={faded ? -1 : undefined}
            >
              <X strokeWidth={2.5} />
            </Button>
            <Button
              type="button"
              variant="glass"
              onClick={runAction(() => onOpenListPanel?.())}
              className={cn(
                MAP_CHROME_BTN,
                'map-chrome-tool bg-blue-600/90 hover:bg-blue-700/95 border-blue-400/60 text-white'
              )}
              title={`Add ${multiSelectParcelCount} selected parcel${multiSelectParcelCount === 1 ? '' : 's'} to a list`}
              aria-label="Add selected parcels to a list"
              tabIndex={faded ? -1 : undefined}
            >
              <Plus strokeWidth={2.5} />
            </Button>
          </div>
        )}
        <Button
          data-tour="multi-select"
          onClick={runAction(onToggleMultiSelect)}
          variant={isMultiSelectActive ? 'glass' : 'glass-outline'}
          className={cn(
            MAP_CHROME_BTN,
            'map-chrome-tool',
            isMultiSelectActive && 'bg-green-600/80 hover:bg-green-700/90 border-green-400/50 text-white',
            !currentUser && 'opacity-50 cursor-not-allowed'
          )}
          disabled={!currentUser}
          title={
            !currentUser
              ? 'Sign in to use multi-select'
              : isMultiSelectActive
                ? 'Multi-select ON - Click to turn off'
                : 'Multi-select OFF - Click to turn on'
          }
          aria-label={isMultiSelectActive ? 'Multi-select on' : 'Multi-select off'}
          tabIndex={faded ? -1 : undefined}
        >
          {isMultiSelectActive ? <CheckSquare /> : <Square />}
        </Button>
      </div>
      <div className="relative flex shrink-0 items-center justify-center">
        <Button
          data-tour="path-recording"
          onClick={runAction(onTogglePathTracking)}
          variant={isPathTrackingActive ? 'glass' : 'glass-outline'}
          className={cn(
            MAP_CHROME_BTN,
            'map-chrome-tool',
            isPathTrackingActive &&
              'path-tracking-active bg-red-600/80 hover:bg-red-700/90 border-red-400/50 text-white',
            !currentUser && 'opacity-50 cursor-not-allowed'
          )}
          disabled={!currentUser}
          title={!currentUser
            ? 'Sign in to record paths'
            : pathGpsWaiting
              ? WAITING_FOR_GPS
              : isPathTrackingActive
                ? 'Recording path - tap to stop & save'
                : 'Start recording path'}
          aria-label={!currentUser
            ? 'Sign in to record paths'
            : pathGpsWaiting
              ? WAITING_FOR_GPS
              : isPathTrackingActive
                ? 'Stop recording path'
                : 'Start recording path'}
          tabIndex={faded ? -1 : undefined}
        >
          <Route />
        </Button>
        {pathGpsWaiting && (
          <span
            role="status"
            className="pointer-events-none absolute left-full top-1/2 z-20 ml-2 -translate-y-1/2 whitespace-nowrap rounded-full bg-zinc-900/90 px-2 py-0.5 text-[11px] font-medium text-white shadow"
          >
            {WAITING_FOR_GPS}
          </span>
        )}
      </div>
    </>
  )

  const mapTools = (
    <>
      <Button
        data-tour="recenter"
        onClick={runAction(onRecenter)}
        variant={locationUnavailable ? 'glass-outline' : 'glass'}
        className={cn(
          MAP_CHROME_BTN,
          'map-chrome-tool',
          locationUnavailable && 'border-amber-400/70 text-amber-700 dark:text-amber-300'
        )}
        title={locationUnavailable ? 'Enable location' : 'Recenter map'}
        aria-label={locationUnavailable ? 'Enable location' : 'Recenter map'}
        tabIndex={faded ? -1 : undefined}
      >
        <Navigation />
      </Button>
      <Button
        data-tour="compass"
        onClick={runAction(onToggleCompass)}
        variant={isCompassActive ? 'glass' : 'glass-outline'}
        className={cn(
          MAP_CHROME_BTN,
          'map-chrome-tool',
          isCompassActive && 'compass-active bg-orange-500/90 hover:bg-orange-600/95 border-orange-400/50 text-white'
        )}
        title={isCompassActive ? 'Disable compass (map faces your direction)' : 'Enable compass (orient map to face your direction)'}
        aria-label={isCompassActive ? 'Disable compass' : 'Enable compass'}
        tabIndex={faded ? -1 : undefined}
      >
        <Compass />
      </Button>
      {onQuickPhotoMode && (
        <Button
          data-tour="photo-mode"
          onClick={runAction(onQuickPhotoMode)}
          variant="glass"
          className={cn(MAP_CHROME_BTN, 'map-chrome-tool')}
          title="Photo Mode — find this property and start shooting"
          aria-label="Photo Mode"
          tabIndex={faded ? -1 : undefined}
        >
          <Camera />
        </Button>
      )}
    </>
  )

  if (embedded) {
    return (
      <div className="map-tool-dock map-tool-dock--embedded" role="toolbar" aria-label="Map tools">
        {workTools}
        {mapTools}
      </div>
    )
  }

  return (
    <div
      className={cn(
        'map-tool-orbit transition-opacity duration-150',
        faded && 'opacity-0 pointer-events-none'
      )}
      aria-hidden={faded || undefined}
    >
      <div
        className="map-controls-stack map-chrome-stack map-tool-bar"
        role="toolbar"
        aria-label="Map tools"
      >
        {searchSlot}
        <div className="map-tool-bar__tools">
          {workTools}
          {mapTools}
        </div>
      </div>
    </div>
  )
}
