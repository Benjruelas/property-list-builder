import { useCallback, useState } from 'react'
import { PipeStageHeader } from './PipeStageHeader'
import { PipelineLeadCard } from './DealRow'
import { WindowedItems } from '@/hooks/useWindowedList'
import { groupLeadsByStatus } from '@/utils/leadsBoard'
import { formatLastContacted, lastContactedAt } from '@/utils/leads'
import { cn } from '@/lib/utils'

/**
 * Status kanban for Leads — same column/card chrome as Pipes deal board.
 */
export function LeadsStatusBoard({
  leads = [],
  leadStatuses = [],
  dealCountByLead = new Map(),
  onOpenLead,
  onMoveLeadStatus,
  statusBusyId = null,
}) {
  const [draggedLeadId, setDraggedLeadId] = useState(null)
  const [dragOverColId, setDragOverColId] = useState(null)
  const [collapsed, setCollapsed] = useState(() => new Set())

  const columns = groupLeadsByStatus(leads, leadStatuses, dealCountByLead)

  const toggleCollapsed = useCallback((statusId) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(statusId)) next.delete(statusId)
      else next.add(statusId)
      return next
    })
  }, [])

  const handleDragStart = useCallback((e, leadId) => {
    setDraggedLeadId(leadId)
    try {
      e.dataTransfer.setData('text/plain', leadId)
      e.dataTransfer.effectAllowed = 'move'
    } catch {
      /* ignore */
    }
  }, [])

  const handleDragEnd = useCallback(() => {
    setDraggedLeadId(null)
    setDragOverColId(null)
  }, [])

  const handleDragOver = useCallback((e, statusId) => {
    e.preventDefault()
    setDragOverColId(statusId)
  }, [])

  const handleDragLeave = useCallback(() => {
    setDragOverColId(null)
  }, [])

  const handleDrop = useCallback(async (e, statusId) => {
    e.preventDefault()
    const leadId = draggedLeadId || e.dataTransfer?.getData?.('text/plain')
    setDraggedLeadId(null)
    setDragOverColId(null)
    if (!leadId || !statusId) return
    await onMoveLeadStatus?.(leadId, statusId)
  }, [draggedLeadId, onMoveLeadStatus])

  return (
    <div className="leads-status-board deal-pipeline-columns flex-1 min-h-0 overflow-x-auto overflow-y-auto scrollbar-hide">
      <div className="deal-pipeline-columns-row flex flex-col md:flex-row md:flex-nowrap gap-2 h-full min-w-0 md:w-full md:min-h-[min(520px,55vh)]">
        {columns.map((col) => {
          const isCollapsed = collapsed.has(col.id)
          return (
            <div
              key={col.id}
              onDragOver={isCollapsed ? (event) => handleDragOver(event, col.id) : undefined}
              onDragLeave={isCollapsed ? handleDragLeave : undefined}
              onDrop={isCollapsed ? (event) => handleDrop(event, col.id) : undefined}
              className={cn(
                'deal-pipeline-column leads-status-column flex-none w-full rounded-xl border flex flex-col overflow-hidden transition-[width,min-width] duration-200',
                col.color || 'border-white/15 bg-white/[0.12] text-white',
                isCollapsed && 'deal-pipeline-column--collapsed',
                isCollapsed && dragOverColId === col.id && 'ring-2 ring-blue-400/60',
                isCollapsed
                  ? 'min-h-0 md:w-12 md:min-w-12'
                  : 'md:flex-1 md:min-w-0 md:w-auto min-h-[100px] md:min-h-[200px]',
              )}
            >
              <PipeStageHeader
                label={col.label}
                count={col.leads.length}
                color={col.color}
                collapsed={isCollapsed}
                onToggle={() => toggleCollapsed(col.id)}
              />
              {!isCollapsed && (
                <div
                  className={cn(
                    'deal-pipeline-column-body flex-1 overflow-y-auto scrollbar-hide p-2 space-y-2.5 min-h-[60px] transition-colors',
                    dragOverColId === col.id && 'bg-blue-500/15',
                  )}
                  onDragOver={(e) => handleDragOver(e, col.id)}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, col.id)}
                >
                  {col.leads.length === 0 ? (
                    <p className="text-[11px] text-white/40 px-1 py-2 text-center">No leads</p>
                  ) : (
                    <WindowedItems items={col.leads} batch={40}>
                      {(lead) => {
                        const dealCount = dealCountByLead.get?.(lead.id) || 0
                        const lastContact = formatLastContacted(lastContactedAt(lead))
                        return (
                          <PipelineLeadCard
                            key={lead.id}
                            lead={lead}
                            meta={lastContact || (dealCount > 0 ? `${dealCount} deal${dealCount !== 1 ? 's' : ''}` : null)}
                            isDragging={draggedLeadId === lead.id}
                            draggable={statusBusyId !== lead.id}
                            onDragStart={(e) => handleDragStart(e, lead.id)}
                            onDragEnd={handleDragEnd}
                            onClick={() => onOpenLead?.(lead)}
                          />
                        )
                      }}
                    </WindowedItems>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default LeadsStatusBoard
