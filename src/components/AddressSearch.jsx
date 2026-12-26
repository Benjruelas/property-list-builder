import { useState, useRef, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import {
  Search,
  X,
  Loader2,
  User,
  Briefcase,
  ListTodo,
  FileText,
  Camera,
  MapPin,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useMapboxGeocode } from '@/hooks/useMapboxGeocode'
import { useMapEntitySearch } from '@/hooks/useMapEntitySearch'
import { isAddressLikeQuery } from '@/utils/mapEntitySearch'
import { MAP_CHROME_BTN, MAP_CHROME_STACK_LEFT } from '@/lib/mapChrome'

const KIND_ICON = {
  address: MapPin,
  lead: User,
  deal: Briefcase,
  task: ListTodo,
  quote: FileText,
  report: Camera,
}

/**
 * Dual-purpose map search: CRM leads (+ linked deals/tasks/quotes/reports)
 * with Mapbox address suggestions when the query looks like a street address.
 */
export function AddressSearch({
  onLocationFound,
  mapInstanceRef,
  onCloseParcelPopup,
  currentUser,
  leads = [],
  pipelines = [],
  getToken,
  onOpenLead,
  onOpenDeal,
  onOpenTask,
  onOpenQuote,
  onOpenReport,
  /** Notifies parent when search opens/closes so other map chrome can fade. */
  onOpenChange,
  /** Render inside the Office sheet instead of floating on the map. */
  embedded = false,
  /** Closed state is an icon button that lives in the map tool bar. */
  inActionBar = false,
  /** When true, ignore toggles (e.g. Office is open and the bar is faded). */
  faded = false,
}) {
  const [isOpen, setIsOpen] = useState(embedded)
  const {
    query,
    setQuery,
    results: geocodeResults,
    isSearching: geocodeSearching,
    error: geocodeError,
    clear: clearGeocode,
  } = useMapboxGeocode()
  const inputRef = useRef(null)
  const containerRef = useRef(null)
  const openLayerRef = useRef(null)

  const addressLikeLive = useMemo(() => isAddressLikeQuery(query), [query])

  const { rows, leadMatches, addressResults, addressLike, isSearching, debouncedQuery } =
    useMapEntitySearch({
      query,
      leads,
      pipelines,
      getToken,
      currentUser,
      geocodeResults,
      geocodeSearching,
      enabled: isOpen,
    })

  const closeSearch = () => {
    if (!embedded) setIsOpen(false)
    clearGeocode()
  }

  useEffect(() => {
    if (embedded) return
    onOpenChange?.(isOpen)
  }, [embedded, isOpen, onOpenChange])

  useEffect(() => {
    if (!isOpen || embedded) return
    const handlePointerDown = (e) => {
      if (containerRef.current && containerRef.current.contains(e.target)) return
      if (openLayerRef.current && openLayerRef.current.contains(e.target)) return
      setIsOpen(false)
      clearGeocode()
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener('pointerdown', handlePointerDown, true)
  }, [embedded, isOpen, clearGeocode])

  const handleSelectAddress = (result) => {
    const [lng, lat] = result.center || (result.geometry?.coordinates || [])
    const displayName = result.place_name || query

    const map = mapInstanceRef?.current

    if (map && typeof map.flyTo === 'function') {
      map.flyTo({ center: [lng, lat], zoom: 17, duration: 500 })
      setTimeout(() => {
        if (onLocationFound) {
          onLocationFound({ lat, lng, address: displayName })
        }
      }, 600)
    } else if (onLocationFound && lat && lng) {
      onLocationFound({ lat, lng, address: displayName })
    }

    closeSearch()
  }

  const closeAfterSelect = () => {
    closeSearch()
  }

  const handleSelectRow = (row) => {
    onCloseParcelPopup?.()
    switch (row.kind) {
      case 'address':
        handleSelectAddress(row.result)
        return
      case 'lead':
        onOpenLead?.(row.match.lead)
        closeAfterSelect()
        return
      case 'deal':
        onOpenDeal?.(row.entity)
        closeAfterSelect()
        return
      case 'task':
        onOpenTask?.(row.entity)
        closeAfterSelect()
        return
      case 'quote':
        onOpenQuote?.(row.entity)
        closeAfterSelect()
        return
      case 'report':
        onOpenReport?.(row.entity)
        closeAfterSelect()
        return
      default:
        break
    }
  }

  const handleToggle = () => {
    if (faded) return
    if (embedded) {
      inputRef.current?.focus()
      return
    }
    if (isOpen) {
      closeSearch()
    } else {
      onCloseParcelPopup?.()
      setIsOpen(true)
      setTimeout(() => {
        inputRef.current?.focus()
      }, 100)
    }
  }

  // Stretch from left chrome inset to the right edge of the right-side map buttons.
  const openPillStyle = embedded
    ? { width: '100%' }
    : {
        width: 'calc(100vw - var(--map-chrome-left) - var(--map-chrome-right))',
      }

  const trimmed = query.trim()
  const showGeocodeError =
    addressLike && !!geocodeError && leadMatches.length === 0 && addressResults.length === 0
  const showEmptyHint =
    trimmed.length >= 2 &&
    !isSearching &&
    !showGeocodeError &&
    rows.length === 0 &&
    addressLike
  // Name-like queries with no CRM hits: hide the panel entirely ("show nothing").
  const showResultsPanel =
    isOpen &&
    (rows.length > 0 ||
      isSearching ||
      showGeocodeError ||
      showEmptyHint ||
      (trimmed.length > 0 && trimmed.length < 2))

  const searchButton = (
    <button
      type="button"
      data-tour="address-search"
      onClick={handleToggle}
      className={cn(
        inActionBar
          ? cn(
              MAP_CHROME_BTN,
              'map-chrome-tool map-search-tool-btn',
              isOpen ? 'is-search-active bg-blue-400' : 'bg-blue-600'
            )
          : 'map-search-closed-pill'
      )}
      title="Search leads or address"
      aria-label="Search leads or address"
      aria-expanded={isOpen}
      tabIndex={faded ? -1 : undefined}
    >
      <Search />
      {!inActionBar && <span>Search</span>}
    </button>
  )

  const openChrome = isOpen ? (
    <div
      ref={openLayerRef}
      className={cn(
        inActionBar
          ? 'map-search-stack map-search-chrome map-search-open-layer z-[1100]'
          : 'map-search-open-inline'
      )}
      data-search-open={inActionBar ? '1' : undefined}
    >
      <div
        className="map-search-open-pill relative flex items-center touch-manipulation"
        style={openPillStyle}
        data-tour={embedded ? 'address-search' : undefined}
      >
        <div className="map-chrome-icon-slot flex-shrink-0">
          <Search />
        </div>
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          autoComplete="off"
          placeholder="Search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="map-search-open-pill__input flex-1 min-w-0 h-full bg-transparent outline-none border-none pr-2"
        />
        {isSearching && (
          <Loader2 className="map-search-open-pill__spinner mr-1 h-4 w-4 flex-shrink-0 animate-spin" />
        )}
        {!embedded && (
          <button
            type="button"
            onClick={handleToggle}
            className="map-chrome-icon-slot map-search-pill-close flex-shrink-0"
            title="Close search"
            aria-label="Close search"
          >
            <X />
          </button>
        )}
      </div>

      {showResultsPanel && (
        <div
          className="map-search-results-panel map-panel absolute left-0 rounded-xl overflow-hidden z-50"
          style={openPillStyle}
          data-address-like={addressLike || addressLikeLive ? '1' : '0'}
          data-debounced-query={debouncedQuery}
        >
          {showGeocodeError && (
            <div className="map-search-results-error p-3 text-sm border-b">
              {geocodeError}
            </div>
          )}

          <div className="max-h-80 overflow-y-auto parcel-details-scroll">
            {rows.length > 0 ? (
              <ul className="map-search-results-list">
                {rows.map((row) => {
                  const Icon = KIND_ICON[row.kind] || Search
                  return (
                    <li
                      key={row.key}
                      onClick={() => handleSelectRow(row)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleSelectRow(row)
                        }
                      }}
                      role="option"
                      tabIndex={0}
                      className={cn(
                        'map-search-result-row p-3 cursor-pointer transition-colors flex items-start gap-2',
                        row.nested && 'pl-8'
                      )}
                    >
                      <Icon className="map-search-result-row__icon h-4 w-4 mt-0.5 flex-shrink-0" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div className="map-search-result-row__label text-sm font-medium truncate">
                          {row.label}
                        </div>
                        {row.secondary && (
                          <div className="map-search-result-row__secondary text-xs mt-0.5 truncate">
                            {row.secondary}
                          </div>
                        )}
                        {row.kind === 'address' && row.result?.address && (
                          <div className="map-search-result-row__secondary text-xs mt-1">
                            {[
                              row.result.address.city,
                              row.result.address.county,
                              row.result.address.stateLong || row.result.address.state,
                              row.result.address.zip
                            ]
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : showEmptyHint ? (
              <div className="map-search-results-empty p-3 text-sm text-center">
                <div>No results found for "{query}"</div>
                <div className="map-search-result-row__secondary text-xs mt-2">
                  Try: street address, city name, zip code, or coordinates (lat, lng)
                </div>
              </div>
            ) : trimmed.length > 0 && trimmed.length < 2 ? (
              <div className="map-search-results-empty p-3 text-sm text-center">
                Type at least 2 characters to search
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  ) : null

  const portalTarget =
    inActionBar && typeof document !== 'undefined'
      ? document.querySelector('.map-tool-orbit') || document.body
      : null

  if (inActionBar) {
    return (
      <div
        ref={containerRef}
        className="map-search-in-bar"
        data-search-open={isOpen ? '1' : '0'}
      >
        {searchButton}
        {openChrome && portalTarget ? createPortal(openChrome, portalTarget) : openChrome}
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className={cn(
        MAP_CHROME_STACK_LEFT,
        'map-search-chrome',
        embedded && 'map-search-chrome--embedded',
        isOpen && 'z-[1100]'
      )}
      data-search-open={isOpen ? '1' : '0'}
    >
      {!isOpen ? searchButton : openChrome}
    </div>
  )
}
