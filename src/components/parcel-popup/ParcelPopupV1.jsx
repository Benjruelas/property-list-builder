import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X, ChevronUp, ListPlus, UserPlus, CheckCircle2, Loader2, Camera } from 'lucide-react'
import { OwnerOccupiedBadge } from '@/components/OwnerOccupiedBadge'
import { usePopupPosition } from './usePopupPosition'
import { placeParcelPopup } from './placeParcelPopup'

/**
 * V1: Floating Card
 * Compact card, viewport-centered, with icon-row actions. "Details" opens the standalone panel.
 * Styled via .parcel-popup-card + ui-theme.css tokens (dark / light / glass).
 */
export function ParcelPopupV1({
  popupData, clickedParcelData, mapRef,
  onClose, onOpenDetails, onAddToList, onConvertToLead, onOpenPhotos, isLead,
}) {
  const pos = usePopupPosition(mapRef, popupData?.lat, popupData?.lng)
  const cardRef = useRef(null)
  const [box, setBox] = useState(null)

  // Dismiss the popup on any pointer-down outside the card. Map-parcel clicks
  // will still replace the popup (the map click handler runs after the outside
  // dismissal — net effect is the same: popup shows for the newly clicked
  // parcel). Clicks inside the card keep it open via its own stopPropagation.
  useEffect(() => {
    if (!popupData) return
    const handlePointerDown = (e) => {
      const card = cardRef.current
      if (!card) return
      if (card.contains(e.target)) return
      if (
        e.target?.closest?.(
          [
            '.map-panel',
            '.list-panel',
            '.parcel-popup-card',
            '.map-controls-stack',
            '.map-tool-stack',
            '.map-tool-orbit',
            '.map-search-stack',
            '.map-office',
            '.tour-parcel-intro-stack',
            '.tour-demo-parcel-anchor',
            '.tour-tooltip',
            '[data-app-dialog-backdrop]',
            '[role="dialog"]',
          ].join(', ')
        )
      ) {
        return
      }
      onClose?.()
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener('pointerdown', handlePointerDown, true)
  }, [popupData, onClose])

  useLayoutEffect(() => {
    if (!popupData || !pos) {
      setBox(null)
      return undefined
    }
    const place = () => {
      const layer = cardRef.current
      if (!layer) return
      const rect = layer.getBoundingClientRect()
      const search = document.querySelector('.map-search-open-pill')?.getBoundingClientRect()
      const next = placeParcelPopup({
        anchorX: pos.x,
        anchorY: pos.y,
        width: rect.width,
        height: rect.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        searchBottom: search?.bottom ?? 0,
        blockers: [
          document.querySelector('.map-tool-bar')?.getBoundingClientRect(),
          document.querySelector('.map-tool-bar__select-flyout')?.getBoundingClientRect(),
          document.querySelector('.map-office-btn')?.getBoundingClientRect(),
        ],
      })
      setBox((prev) => (
        prev && Math.abs(prev.left - next.left) < 0.5 && Math.abs(prev.top - next.top) < 0.5
          ? prev
          : next
      ))
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [popupData, pos])

  if (!popupData || !pos) return null

  const card = (
    <div
      ref={cardRef}
      className="parcel-popup-layer fixed z-[10000]"
      style={
        box
          ? { left: box.left, top: box.top }
          : { left: pos.x, top: pos.y, transform: 'translate(-50%, calc(-100% - 40px))' }
      }
    >
      <div className="parcel-popup-card overflow-hidden min-w-[260px] max-w-[320px]">
        <div className="parcel-popup-card__header flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1">
              <h3 className="parcel-popup-card__title leading-tight">
                {popupData.address}
              </h3>
              {popupData.hasSkipTraced && (
                <CheckCircle2 size={14} className="parcel-popup-card__icon-success shrink-0" />
              )}
              {popupData.isSkipTracing && (
                <Loader2 size={14} className="parcel-popup-card__icon-pending animate-spin shrink-0" />
              )}
            </div>
            {popupData.addressSubtitle && (
              <p className="parcel-popup-card__muted truncate mt-1">{popupData.addressSubtitle}</p>
            )}
            {popupData.ownerName && (
              <p className="parcel-popup-card__muted truncate mt-0.5">{popupData.ownerName}</p>
            )}
            {popupData.marketValue && (
              <p className="parcel-popup-card__muted truncate mt-0.5">{popupData.marketValue}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onClose?.()}
            className="parcel-popup-card__close shrink-0 transition-colors"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="parcel-popup-card__chips flex flex-wrap gap-1.5">
          {popupData.assessorDataLimited && (
            <span className="parcel-popup-card__chip inline-flex items-center opacity-80">
              Limited assessor data
            </span>
          )}
          {popupData.detailsNotice && (
            <p className="parcel-popup-card__muted text-[11px] leading-snug">{popupData.detailsNotice}</p>
          )}
          <OwnerOccupiedBadge
            ownerOccupied={popupData.ownerOccupied}
            label={popupData.occupancyLabel}
            inParcelPopup
          />
          {popupData.occupancyNote ? (
            <p className="parcel-popup-card__muted text-[11px] leading-snug">{popupData.occupancyNote}</p>
          ) : null}
          {popupData.age !== null && popupData.age !== undefined && (
            <span className="parcel-popup-card__chip inline-flex items-center">
              {popupData.age} yrs
            </span>
          )}
        </div>

        <div
          className="parcel-popup-card__actions flex items-center gap-1.5"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-tour="parcel-details"
            onClick={(e) => {
              e.stopPropagation()
              e.preventDefault()
              const open = onOpenDetails
              if (open) queueMicrotask(() => open())
            }}
            className="parcel-popup-card__btn-secondary parcel-popup-card__btn-icon transition-colors"
            title="More Details"
            aria-label="Details"
          >
            <ChevronUp size={16} />
          </button>
          <button
            type="button"
            data-tour="parcel-add-to-list"
            onClick={(e) => { e.stopPropagation(); onAddToList?.() }}
            className="parcel-popup-card__btn-list transition-colors"
            title="Add to List"
            aria-label="Add to List"
          >
            <ListPlus size={16} />
          </button>
          {!isLead && (
            <button
              type="button"
              data-tour="parcel-convert-lead"
              onClick={(e) => { e.stopPropagation(); onConvertToLead?.() }}
              className="parcel-popup-card__btn-pipeline transition-colors"
              title="Create Lead"
              aria-label="Create Lead"
            >
              <UserPlus size={16} />
            </button>
          )}
          {onOpenPhotos && (
            <button
              type="button"
              data-tour="parcel-photos"
              onClick={(e) => { e.stopPropagation(); onOpenPhotos?.() }}
              className="parcel-popup-card__btn-secondary parcel-popup-card__btn-icon transition-colors"
              title="Photos"
              aria-label="Photos"
            >
              <Camera size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  )

  return createPortal(card, document.body)
}
