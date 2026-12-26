import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CRM_LIST_ROW_BADGE_SIZE } from '@/components/crm/crmListBadgeStyles'

export function TagChip({
  tag,
  onRemove,
  onClick,
  selected = false,
  className,
  size = 'sm',
  variant = 'pill',
}) {
  if (!tag?.name) return null
  const color = tag.color || '#2563eb'
  const isSmall = size === 'sm'
  const interactive = Boolean(onClick)
  const isFilter = variant === 'filter'
  const Component = interactive ? 'button' : 'span'

  return (
    <Component
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      aria-pressed={interactive ? selected : undefined}
      className={cn(
        'tag-chip inline-flex items-center gap-1 font-medium max-w-full',
        isFilter
          ? cn(
              'tag-chip--filter panel-filter-option cursor-pointer',
              isSmall ? 'min-h-[30px] px-2.5 py-1 text-[11px]' : 'min-h-[34px] px-3 py-1.5 text-xs',
              selected
                ? 'panel-filter-option--status-active'
                : 'panel-filter-option--status-idle'
            )
          : variant === 'crmRow'
            ? cn(
                'tag-chip--pill tag-chip--crm-row rounded-md border',
                CRM_LIST_ROW_BADGE_SIZE,
                interactive && 'cursor-pointer transition-opacity hover:opacity-90',
                selected && 'ring-1 ring-offset-1 ring-offset-transparent'
              )
            : cn(
              'tag-chip--pill rounded-full',
              isSmall ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs',
              interactive && 'cursor-pointer transition-opacity hover:opacity-90',
              selected && 'ring-1 ring-offset-1 ring-offset-transparent'
            ),
        className
      )}
      style={
        isFilter
          ? {
              backgroundColor: selected ? `${color}55` : `${color}14`,
              color,
              border: `1px solid ${color}${selected ? 'cc' : '40'}`,
              boxShadow: selected
                ? `0 0 0 1.5px ${color}66, inset 0 0 0 1px ${color}33, 0 2px 8px ${color}33`
                : 'none',
              fontWeight: selected ? 600 : 500,
            }
          : {
              backgroundColor: selected ? `${color}33` : `${color}22`,
              color,
              border: `1px solid ${color}${selected ? '66' : '44'}`,
              ...(selected ? { ringColor: color } : {}),
            }
      }
      title={tag.name}
    >
      <span className="truncate">{tag.name}</span>
      {onRemove && (
        <button
          type="button"
          className="tag-chip-remove shrink-0 rounded-full hover:opacity-80"
          onClick={(e) => {
            e.stopPropagation()
            onRemove(tag)
          }}
          aria-label={`Remove ${tag.name}`}
        >
          <X className={isSmall ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
        </button>
      )}
    </Component>
  )
}
