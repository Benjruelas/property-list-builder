import { cn } from '@/lib/utils'
import { leadStatusColorToHex } from '@/utils/leadStatusMapColors'

/**
 * Colored only when selected — idle chips use neutral `.panel-filter-option` chrome.
 * Inline styles beat base CSS so the status token matches badges/map.
 */
export function statusFilterChipStyle(color, selected = false) {
  if (!selected) return undefined
  const hex = leadStatusColorToHex(color)
  return {
    backgroundColor: `${hex}55`,
    color: hex,
    border: `1px solid ${hex}cc`,
    boxShadow: `0 0 0 1.5px ${hex}66, inset 0 0 0 1px ${hex}33, 0 2px 8px ${hex}33`,
    fontWeight: 600,
  }
}

/**
 * Status / stage filter toggle — neutral until selected, then status color.
 */
export function StatusFilterChip({
  status,
  selected = false,
  count = null,
  onClick,
  className,
  children,
}) {
  if (!status?.id) return null
  const label = children ?? status.label

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={status.label}
      className={cn(
        'panel-filter-option',
        selected && 'panel-filter-option--status-active',
        className,
      )}
      style={statusFilterChipStyle(status.color, selected)}
    >
      {label}
      {count != null && count > 0 && (
        <span className="opacity-70 ml-0.5">{count}</span>
      )}
    </button>
  )
}
