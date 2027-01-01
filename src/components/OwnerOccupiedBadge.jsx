import { Home } from 'lucide-react'

/**
 * Green home when owner-occupied, yellow home when absentee.
 * Accepts popup-style values: 'Yes' | 'No' | null | true (legacy).
 * Unknown (null) renders nothing.
 */
export function OwnerOccupiedBadge({ ownerOccupied, label, inParcelPopup = false }) {
  if (ownerOccupied == null) return null
  const yes = ownerOccupied === true || ownerOccupied === 'Yes'
  const text = label || (yes ? 'Owner Occupied' : 'Absentee Owner')
  const icon = (
    <Home
      size={12}
      aria-hidden
      className="shrink-0"
      fill="currentColor"
      style={{ color: yes ? '#22c55e' : '#eab308' }}
    />
  )
  if (inParcelPopup) {
    return yes ? (
      <span className="parcel-popup-owner-badge--yes inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold">
        {icon}
        {text}
      </span>
    ) : (
      <span className="parcel-popup-owner-badge--no inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold">
        {icon}
        {text}
      </span>
    )
  }
  return yes ? (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-green-500/15 text-green-400">
      {icon}
      {text}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-yellow-500/15 text-yellow-400">
      {icon}
      {text}
    </span>
  )
}
