import { createPortal } from 'react-dom'
import { useEffect, useRef } from 'react'
import { X, ChevronUp, ListPlus, UserPlus, CheckCircle2, Loader2, Camera } from 'lucide-react'
import { OwnerOccupiedBadge } from '@/components/OwnerOccupiedBadge'
import { usePopupPosition } from './usePopupPosition'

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
            '.map-search-stack',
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

  if (!popupData || !pos) return null

  const card = (
    <div
      ref={cardRef}
      className="parcel-popup-layer fixed z-[10000] transition-all duration-300 ease-out"
      style={{ left: pos.x, top: pos.y, transform: 'translate(-50%, calc(-100% - 40px))' }}
    >
      <div className="parcel-popup-card rounded-xl overflow-hidden min-w-[240px] max-w-[300px]">
        <div className="px-3 pt-3 pb-2 flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1">
              <h3 className="parcel-popup-card__title text-sm font-bold leading-tight truncate">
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
              <p className="parcel-popup-card__muted text-xs truncate mt-0.5">{popupData.addressSubtitle}</p>
            )}
            {popupData.ownerName && (
              <p className="parcel-popup-card__muted text-xs truncate mt-0.5">{popupData.ownerName}</p>
            )}
            {popupData.marketValue && (
              <p className="parcel-popup-card__muted text-xs truncate mt-0.5">{popupData.marketValue}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onClose?.()}
            className="parcel-popup-card__close p-0.5 shrink-0 transition-colors"
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>

        <div className="px-3 flex flex-wrap gap-1.5">
          {popupData.assessorDataLimited && (
            <span className="parcel-popup-card__chip inline-flex items-center px-2 py-0.5 rounded-full text-[10px] opacity-80">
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
            <span className="parcel-popup-card__chip inline-flex items-center px-2 py-0.5 rounded-full text-[10px]">
              {popupData.age} yrs
            </span>
          )}
        </div>

        <div
          className="px-3 pt-2.5 pb-3 flex items-center gap-1"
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
            className="parcel-popup-card__btn-secondary flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors"
            title="More Details"
          >
            <ChevronUp size={12} />
            <span>Details</span>
          </button>
          <button
            type="button"
            data-tour="parcel-add-to-list"
            onClick={(e) => { e.stopPropagation(); onAddToList?.() }}
            className="parcel-popup-card__btn-list p-2 rounded-lg transition-colors"
            title="Add to List"
          >
            <ListPlus size={13} />
          </button>
          {!isLead && (
            <button
              type="button"
              data-tour="parcel-convert-lead"
              onClick={(e) => { e.stopPropagation(); onConvertToLead?.() }}
              className="parcel-popup-card__btn-pipeline p-2 rounded-lg transition-colors"
              title="Create Lead"
            >
              <UserPlus size={13} />
            </button>
          )}
          {onOpenPhotos && (
            <button
              type="button"
              data-tour="parcel-photos"
              onClick={(e) => { e.stopPropagation(); onOpenPhotos?.() }}
              className="parcel-popup-card__btn-secondary p-2 rounded-lg transition-colors"
              title="Photos"
            >
              <Camera size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  )

  return createPortal(card, document.body)
}
