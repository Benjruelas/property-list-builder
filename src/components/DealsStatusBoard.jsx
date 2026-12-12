import { useCallback, useState } from 'react'
import { PipeStageHeader } from './PipeStageHeader'
import { PipelineDealCard } from './DealRow'
import { WindowedItems } from '@/hooks/useWindowedList'
import { groupDealsByStage, resolveDealBoardColumns } from '@/utils/dealsBoard'
import { cn } from '@/lib/utils'

/**
 * Stage kanban for Deals — same column/card chrome as the former Pipes board.
 */
export function DealsStatusBoard({
  deals = [],
  dealStatuses = [],
  pipelineColumns = [],
  leads = [],
  tagRegistry,
  canSeeDealAmounts = true,
  canCollaborate = true,
  onOpenDeal,
  onMoveDealStatus,
  onMoveNext,
}) {
  const [draggedDealId, setDraggedDealId] = useState(null)
  const [dragOverColId, setDragOverColId] = useState(null)
  const [collapsed, setCollapsed] = useState(() => new Set())

  const columns = resolveDealBoardColumns(dealStatuses, pipelineColumns)
  const boardColumns = groupDealsByStage(deals, columns)

  const toggleCollapsed = useCallback((statusId) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(statusId)) next.delete(statusId)
      else next.add(statusId)
      return next
    })
  }, [])

  const handleDragStart = useCallback((e, dealId) => {
    setDraggedDealId(dealId)
    try {
      e.dataTransfer.setData('text/plain', dealId)
      e.dataTransfer.effectAllowed = 'move'
    } catch {
      /* ignore */
    }
  }, [])

  const handleDragEnd = useCallback(() => {
    setDraggedDealId(null)
    setDragOverColId(null)
  }, [])

  const handleDragOver = useCallback((e, statusId) => {
    e.preventDefault()
    setDragOverColId(statusId)
  }, [])

  const handleDragLeave = useCallback(() => {
    setDragOverColId(null)
  }, [])

  const handleDrop = useCallback((e, statusId) => {
    e.preventDefault()
    const dealId = draggedDealId || e.dataTransfer?.getData?.('text/plain')
    setDraggedDealId(null)
    setDragOverColId(null)
    if (!dealId || !statusId) return
    onMoveDealStatus?.(dealId, statusId)
  }, [draggedDealId, onMoveDealStatus])

  return (
    <div className="deals-status-board leads-status-board deal-pipeline-columns flex-1 min-h-0 overflow-x-auto overflow-y-auto scrollbar-hide">
      <div className="deal-pipeline-columns-row flex flex-col md:flex-row md:flex-nowrap gap-2 h-full min-w-0 md:w-full md:min-h-[min(520px,55vh)]">
        {boardColumns.map((col, colIndex) => {
          const isCollapsed = collapsed.has(col.id)
          const canMoveNext = colIndex < boardColumns.length - 1
          return (
            <div
              key={col.id}
              onDragOver={isCollapsed && canCollaborate ? (event) => handleDragOver(event, col.id) : undefined}
              onDragLeave={isCollapsed && canCollaborate ? handleDragLeave : undefined}
              onDrop={isCollapsed && canCollaborate ? (event) => handleDrop(event, col.id) : undefined}
              className={cn(
                'deal-pipeline-column flex-none w-full rounded-xl border flex flex-col overflow-hidden transition-[width,min-width] duration-200',
                col.color || 'border-white/15 bg-white/[0.12] text-white',
                isCollapsed && 'deal-pipeline-column--collapsed',
                isCollapsed && dragOverColId === col.id && 'ring-2 ring-blue-400/60',
                isCollapsed
                  ? 'min-h-0 md:w-12 md:min-w-12'
                  : 'md:flex-1 md:min-w-0 md:w-auto min-h-[100px] md:min-h-[200px]',
              )}
            >
              <PipeStageHeader
                label={col.name}
                count={col.deals.length}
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
                  onDragOver={canCollaborate ? (e) => handleDragOver(e, col.id) : undefined}
                  onDragLeave={canCollaborate ? handleDragLeave : undefined}
                  onDrop={canCollaborate ? (e) => handleDrop(e, col.id) : undefined}
                >
                  {col.deals.length === 0 ? (
                    <p className="text-[11px] text-white/40 px-1 py-2 text-center">No deals</p>
                  ) : (
                    <WindowedItems items={col.deals} batch={40}>
                      {(deal) => (
                        <PipelineDealCard
                          key={deal.id}
                          deal={deal}
                          leads={leads}
                          tagRegistry={tagRegistry}
                          canSeeDealAmounts={canSeeDealAmounts}
                          isDragging={draggedDealId === deal.id}
                          canCollaborate={canCollaborate}
                          canMoveNext={canMoveNext}
                          draggable={canCollaborate}
                          onDragStart={canCollaborate ? (e) => handleDragStart(e, deal.id) : undefined}
                          onDragEnd={canCollaborate ? handleDragEnd : undefined}
                          onClick={() => onOpenDeal?.(deal)}
                          onMoveNext={() => onMoveNext?.(deal.id)}
                        />
                      )}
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

export default DealsStatusBoard
