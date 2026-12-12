import { useState, useMemo, useCallback, useRef, useEffect } from 'react'
import { useObscuredPanelRoot } from '@/hooks/useObscuredPanelRoot'
import { useIsNarrowViewport } from '@/hooks/useIsNarrowViewport'
import { Search, Briefcase, ChevronDown, ChevronRight, Archive, Plus, LayoutGrid, List } from 'lucide-react'
import { PanelHeader, PANEL_LIST_HEADER_CLASS, PANEL_LIST_HEADER_STYLE, PanelCreateButton, PanelOptionsButton } from './ui/panel-header'
import { OptionsMenuDropdown, OptionsMenuItem } from './ui/OptionsMenuDropdown'
import { Dialog, DialogContent, DialogHeader, DialogDescription } from './ui/dialog'
import { ignoreRadixMapPanelDismiss, useListDialogUnderDetail } from './ui/panelDialogUtils'
import { cn } from '@/lib/utils'
import { moveDealStatus } from '@/utils/deals'
import { aggregateDealFinancials, formatDealMoney } from '@/utils/dealFinances'
import { profitValueClass } from './DealLineItemsSection'
import { DealRow } from './DealRow'
import { DealsStatusBoard } from './DealsStatusBoard'
import { DealDetails } from './DealDetails'
import { LeadDetails } from './LeadDetails'
import { CreateDealDialog } from './CreateDealDialog'
import { CreatePipelineDialog } from './CreatePipelineDialog'
import { DealTemplatePickerDialog } from './DealTemplatePickerDialog'
import { InlineDropdown } from './InlineDropdown'
import { updateLead, toLeadPatchBody, isLeadPhotosOnlyPatch, isLeadStatusOnlyPatch, mergeLeadDetail, mergeLeadDetailFromPhotoApi, upsertLeadInLocalStore } from '@/utils/leads'
import { templateToCreateDealPrefill } from '@/utils/dealTemplates'
import { isLostDealStatus, isTerminalDealStatus, isWonDealStatus } from '@/utils/dealStatuses'
import { canCollaborateOnPipeline, pipelinePickerLabel, pipelinesUserCanWorkIn } from '@/utils/pipelines'
import { filterByTags, buildFilterableTags } from '@/utils/tags'
import { PanelFilterMenu, toggleStatusFilterId } from './tags/PanelFilterMenu'
import { StatusFilterChip } from './tags/StatusFilterChip'
import { PanelSearchInput } from './ui/PanelSearchInput'
import { showToast } from './ui/toast'
import { PanelListBodyLoading } from './ui/PanelListLoadingShell'
import { useWindowedList } from '@/hooks/useWindowedList'

import { leadToParcelData } from '@/utils/leads'
const DEALS_PANEL_MENU_W = 220

const DEALS_VIEW_MODES = [
  { id: 'list', label: 'List', Icon: List },
  { id: 'board', label: 'Board', Icon: LayoutGrid },
]

const STUCK_IN_STAGE_MS = 7 * 24 * 60 * 60 * 1000

function msInCurrentStage(deal) {
  if (!deal) return 0
  const cum = deal.cumulativeTimeByStatus || {}
  const cumMs = typeof cum[deal.status] === 'number' && Number.isFinite(cum[deal.status])
    ? cum[deal.status]
    : 0
  const entered = deal.statusEnteredAt ?? deal.createdAt
  const ts = entered != null && typeof entered === 'number' && Number.isFinite(entered) ? entered : null
  const currentStintMs = ts != null && ts > 0 ? Math.max(0, Date.now() - ts) : 0
  return cumMs + currentStintMs
}

export function DealsPanel({
  isOpen,
  panelDockSlot,
  loading = false,
  instantDismiss = false,
  onClose,
  onBack,
  pipelines = [],
  leads = [],
  onDealUpdate,
  onRequestMoveDeal,
  onRequestRemoveDeal,
  onCreateDeal,
  onCreateDealTemplate,
  onManageDealTemplates,
  getToken,
  teams = [],
  teamMembership = null,
  onPipelinesChange,
  onOpenScheduleAtDate,
  onLeadsChange,
  onRefreshLeads,
  onOpenParcelDetails,
  onEmailClick,
  onPhoneClick,
  onTextClick,
  onGoToParcelOnMap,
  currentUserId = null,
  currentUser = null,
  onCreateQuoteForDeal,
  onOpenQuoteFromDeal,
  quotesRefreshKey = 0,
  dealsDetailDealId = null,
  dealsDetailPipelineId = null,
  dealsDetailReturnToPipes = false,
  dealsLeadOverlayId = null,
  leadsDetailLeadId = null,
  onOpenDealDetail,
  onOpenDealFromLead,
  onOpenLeadOverlay,
  onCloseDealDetail,
  onCloseLeadOverlay,
  createDealPipelines = [],
  createDealSaving = false,
  onCreateDealSubmit,
  pipelinesCount = 0,
  canSeeDealAmounts = true,
  canAccessPhotos = true,
  onEditLead,
  onLeadDeleted,
  tagRegistry = { leads: [], deals: [], paths: [], lists: [] },
  onRefreshTags,
  leadOverlayPanelDockSlot,
  leadStatuses = [],
  dealCustomFields = [],
  leadCustomFields = [],
  dealStatuses = [],
  isDealsDetailStandalone = false,
  editLeadId = null,
  leadContactActionOpen = false,
  activePipelineId = null,
  onActivePipelineChange,
  initialViewMode = null,
}) {
  const isNarrow = useIsNarrowViewport()
  const [search, setSearch] = useState('')
  const [selectedTagIds, setSelectedTagIds] = useState([])
  const [tab, setTab] = useState('active')
  const [stuckOnly, setStuckOnly] = useState(false)
  const [closedOutcomeFilter, setClosedOutcomeFilter] = useState('all') // all | won | lost
  const [stageFilter, setStageFilter] = useState([])
  const [viewMode, setViewMode] = useState('list')
  // Board is a wide-layout feature; mobile uses status carousel + list only.
  const effectiveViewMode = isNarrow ? 'list' : viewMode
  const [collapsedPipelines, setCollapsedPipelines] = useState({})
  const [dealsMenuOpen, setDealsMenuOpen] = useState(false)
  const dealsMenuTriggerRef = useRef(null)
  const [dealPickerOpen, setDealPickerOpen] = useState(false)
  const [pendingDealPrefill, setPendingDealPrefill] = useState(null)
  const [createDealOpen, setCreateDealOpen] = useState(false)
  const [createDealPrefill, setCreateDealPrefill] = useState(null)
  const [createPipeOpen, setCreatePipeOpen] = useState(false)

  useEffect(() => {
    if (initialViewMode === 'board' || initialViewMode === 'list') {
      setViewMode(initialViewMode)
    }
  }, [initialViewMode])

  const selectedDeal = useMemo(() => {
    if (!dealsDetailDealId) return null
    const want = String(dealsDetailDealId)
    for (const p of pipelines) {
      const deal = (p.deals || []).find((d) => String(d.id) === want)
      if (deal) return deal
    }
    return null
  }, [dealsDetailDealId, pipelines])

  // Prefer the pipeline that actually contains the deal. A stale/wrong
  // dealsDetailPipelineId used to leave selectedPipeline null while dock layout
  // still reserved space beside Tasks.
  const selectedPipelineId = useMemo(() => {
    if (!selectedDeal) return dealsDetailPipelineId ?? null
    const want = String(selectedDeal.id)
    const containing = pipelines.find((p) => (p.deals || []).some((d) => String(d.id) === want))
    if (containing) return containing.id
    if (dealsDetailPipelineId && pipelines.some((p) => p.id === dealsDetailPipelineId)) {
      return dealsDetailPipelineId
    }
    return null
  }, [selectedDeal, dealsDetailPipelineId, pipelines])

  const leadOverlayId = dealsLeadOverlayId

  const allPipelineData = useMemo(() => {
    return pipelines.map((p) => ({
      id: p.id,
      title: p.title || 'Pipes',
      columns: p.columns || [],
      deals: p.deals || [],
    }))
  }, [pipelines])

  const activePipelineData = useMemo(() => {
    return allPipelineData.map((p) => ({
      ...p,
      deals: (p.deals || []).filter((d) => !isTerminalDealStatus(d.status)),
    }))
  }, [allPipelineData])

  const closedPipelineData = useMemo(() => {
    return allPipelineData.map((p) => ({
      ...p,
      deals: (p.deals || []).filter((d) => isTerminalDealStatus(d.status)),
    }))
  }, [allPipelineData])

  const totalActive = useMemo(
    () => activePipelineData.reduce((s, p) => s + p.deals.length, 0),
    [activePipelineData],
  )
  const totalClosed = useMemo(
    () => closedPipelineData.reduce((s, p) => s + p.deals.length, 0),
    [closedPipelineData],
  )

  const visibleDealsForTags = useMemo(
    () => allPipelineData.flatMap((p) => p.deals || []),
    [allPipelineData],
  )

  const filterTags = useMemo(
    () => buildFilterableTags('deals', tagRegistry, visibleDealsForTags),
    [tagRegistry, visibleDealsForTags],
  )

  const filterDealList = useCallback((deals, { stuckFilter = false, outcome = null, stage = null } = {}) => {
    const q = search.toLowerCase().trim()
    let next = [...(deals || [])].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    if (outcome === 'won') next = next.filter((d) => isWonDealStatus(d.status))
    if (outcome === 'lost') next = next.filter((d) => isLostDealStatus(d.status))
    const stageIds = Array.isArray(stage) ? stage : (stage ? [stage] : [])
    if (stageIds.length > 0) {
      const allowed = new Set(stageIds)
      next = next.filter((d) => allowed.has(d.status))
    }
    if (stuckFilter) next = next.filter((d) => msInCurrentStage(d) >= STUCK_IN_STAGE_MS)
    next = filterByTags(next, selectedTagIds)
    if (q) {
      next = next.filter((d) =>
        (d.title || '').toLowerCase().includes(q) ||
        (d.leadName || '').toLowerCase().includes(q) ||
        (d.leadAddress || '').toLowerCase().includes(q)
      )
    }
    return next
  }, [search, selectedTagIds])

  const switcherPipelines = useMemo(
    () => pipelinesUserCanWorkIn(currentUser || (currentUserId ? { uid: currentUserId } : null), pipelines, teams),
    [currentUser, currentUserId, pipelines, teams],
  )

  const boardPipelineId = useMemo(() => {
    if (activePipelineId && switcherPipelines.some((p) => p.id === activePipelineId)) return activePipelineId
    return switcherPipelines[0]?.id || pipelines[0]?.id || null
  }, [activePipelineId, switcherPipelines, pipelines])

  const boardPipeline = useMemo(
    () => pipelines.find((p) => p.id === boardPipelineId) || null,
    [pipelines, boardPipelineId],
  )

  const boardDeals = useMemo(() => {
    if (!boardPipeline) return []
    const scoped = (boardPipeline.deals || []).filter((d) => (
      tab === 'closed' ? isTerminalDealStatus(d.status) : !isTerminalDealStatus(d.status)
    ))
    return filterDealList(scoped, {
      stuckFilter: stuckOnly && tab === 'active',
      stage: tab === 'active' ? stageFilter : [],
      outcome: tab === 'closed' && closedOutcomeFilter !== 'all' ? closedOutcomeFilter : null,
    })
  }, [boardPipeline, filterDealList, stuckOnly, tab, stageFilter, closedOutcomeFilter])

  /** Board shows only the selected stage column(s); empty sibling columns are hidden. */
  const boardStatusColumns = useMemo(() => {
    let cols = tab === 'closed'
      ? dealStatuses.filter((s) => isTerminalDealStatus(s.id))
      : dealStatuses.filter((s) => !isTerminalDealStatus(s.id))
    if (tab === 'active' && stageFilter.length > 0) {
      const allowed = new Set(stageFilter)
      cols = cols.filter((s) => allowed.has(s.id))
    } else if (tab === 'closed' && closedOutcomeFilter === 'won') {
      cols = cols.filter((s) => isWonDealStatus(s.id))
    } else if (tab === 'closed' && closedOutcomeFilter === 'lost') {
      cols = cols.filter((s) => isLostDealStatus(s.id))
    }
    return cols
  }, [dealStatuses, tab, stageFilter, closedOutcomeFilter])

  const boardPipelineColumns = useMemo(() => {
    const source = boardPipeline?.columns || []
    let cols = tab === 'closed'
      ? source.filter((c) => isTerminalDealStatus(c.id))
      : source.filter((c) => !isTerminalDealStatus(c.id))
    if (tab === 'active' && stageFilter.length > 0) {
      const allowed = new Set(stageFilter)
      cols = cols.filter((c) => allowed.has(c.id))
    } else if (tab === 'closed' && closedOutcomeFilter === 'won') {
      cols = cols.filter((c) => isWonDealStatus(c.id))
    } else if (tab === 'closed' && closedOutcomeFilter === 'lost') {
      cols = cols.filter((c) => isLostDealStatus(c.id))
    }
    return cols
  }, [boardPipeline, tab, stageFilter, closedOutcomeFilter])

  const stageCounts = useMemo(() => {
    const counts = { all: 0 }
    for (const s of dealStatuses) counts[s.id] = 0
    const source = tab === 'closed' ? closedPipelineData : activePipelineData
    for (const p of source) {
      for (const d of p.deals || []) {
        counts.all += 1
        if (counts[d.status] !== undefined) counts[d.status] += 1
      }
    }
    return counts
  }, [dealStatuses, tab, activePipelineData, closedPipelineData])

  const filteredPipelines = useMemo(() => {
    return activePipelineData.map((p) => {
      const deals = filterDealList(p.deals, { stuckFilter: stuckOnly, stage: stageFilter })
      return { ...p, deals }
    }).filter((p) => p.deals.length > 0 || (!search.trim() && selectedTagIds.length === 0 && !stuckOnly && stageFilter.length === 0))
  }, [activePipelineData, filterDealList, stuckOnly, stageFilter, search, selectedTagIds])

  const filteredClosedPipelines = useMemo(() => {
    const outcome = closedOutcomeFilter === 'all' ? null : closedOutcomeFilter
    return closedPipelineData.map((p) => {
      const deals = filterDealList(p.deals, { outcome })
      return { ...p, deals }
    }).filter((p) => p.deals.length > 0 || (!search.trim() && selectedTagIds.length === 0 && closedOutcomeFilter === 'all'))
  }, [closedPipelineData, filterDealList, closedOutcomeFilter, search, selectedTagIds])

  const toggleCollapse = (pid) => setCollapsedPipelines((prev) => ({ ...prev, [pid]: !prev[pid] }))

  const leadsById = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads])

  // Flatten pipeline groups into one row stream (header rows + deal rows) so
  // long boards window across group boundaries instead of mounting every row.
  const buildRowStream = useCallback((pipelineGroups) => {
    const rows = []
    const showHeader = allPipelineData.length > 1
    for (const pipeline of pipelineGroups) {
      if (pipeline.deals.length === 0) continue
      const collapsed = collapsedPipelines[pipeline.id]
      if (showHeader) rows.push({ type: 'header', pipeline, collapsed, key: `hdr-${pipeline.id}` })
      if (!collapsed) {
        for (const deal of pipeline.deals) {
          rows.push({ type: 'deal', deal, pipeline, showHeader, key: deal.id })
        }
      }
    }
    return rows
  }, [allPipelineData.length, collapsedPipelines])

  const activeRowStream = useMemo(
    () => buildRowStream(filteredPipelines),
    [buildRowStream, filteredPipelines],
  )
  const closedRowStream = useMemo(
    () => buildRowStream(filteredClosedPipelines),
    [buildRowStream, filteredClosedPipelines],
  )

  const { visibleItems: visibleActiveRows, sentinel: activeSentinel } = useWindowedList(activeRowStream)
  const { visibleItems: visibleClosedRows, sentinel: closedSentinel } = useWindowedList(closedRowStream)

  const selectedPipeline = pipelines.find((p) => p.id === selectedPipelineId)
  const selectedLead = selectedDeal?.leadId ? leads.find((l) => l.id === selectedDeal.leadId) : null
  const leadOverlay = leadOverlayId
    ? (leads.find((l) => l.id === leadOverlayId)
      || (selectedLead?.id === leadOverlayId ? selectedLead : null))
    : null

  const handleGoToParcelOnMap = useCallback((data) => {
    onCloseLeadOverlay?.()
    onCloseDealDetail?.()
    onGoToParcelOnMap?.(data)
  }, [onGoToParcelOnMap, onCloseLeadOverlay, onCloseDealDetail])

  const handleLeadUpdate = useCallback(async (updated, opts = {}) => {
    const payload = toLeadPatchBody(updated)
    const merge = isLeadPhotosOnlyPatch(payload) ? mergeLeadDetailFromPhotoApi : mergeLeadDetail
    onLeadsChange?.((prev) => upsertLeadInLocalStore(prev, updated, merge))
    if (opts.localOnly) return
    if (isLeadPhotosOnlyPatch(payload)) return
    if (isLeadStatusOnlyPatch(payload)) return
    try {
      const saved = await updateLead(getToken, updated.id, payload)
      onLeadsChange?.((prev) => upsertLeadInLocalStore(prev, saved))
    } catch (e) {
      showToast(e.message || 'Could not update lead', 'error')
    }
  }, [getToken, onLeadsChange])

  const openLeadFromDeal = useCallback((lead) => {
    if (!lead?.id) return
    if (leadOverlayId === lead.id) return
    // Leads → lead → deal: return to the existing lead detail instead of a second overlay.
    if (leadsDetailLeadId === lead.id) {
      if (leadOverlayId) onCloseLeadOverlay?.()
      onCloseDealDetail?.()
      return
    }
    onOpenLeadOverlay?.(lead.id)
  }, [leadOverlayId, leadsDetailLeadId, onOpenLeadOverlay, onCloseLeadOverlay, onCloseDealDetail])

  const isLeadLinkActive = useCallback((lead) => {
    if (!lead?.id) return false
    if (leadOverlayId === lead.id) return true
    return leadsDetailLeadId === lead.id && !!dealsDetailDealId && !leadOverlayId
  }, [leadOverlayId, leadsDetailLeadId, dealsDetailDealId])

  const handleDealUpdate = useCallback((updated) => {
    onDealUpdate?.(updated, selectedPipelineId)
  }, [onDealUpdate, selectedPipelineId])

  const handleBoardMoveDealStatus = useCallback((dealId, newStatus) => {
    if (!boardPipeline || !dealId || !newStatus) return
    const deal = (boardPipeline.deals || []).find((d) => d.id === dealId)
    if (!deal || deal.status === newStatus) return
    onDealUpdate?.(moveDealStatus(deal, newStatus), boardPipeline.id)
  }, [boardPipeline, onDealUpdate])

  const handleBoardMoveNext = useCallback((dealId) => {
    if (!boardPipeline || !dealId) return
    const deal = (boardPipeline.deals || []).find((d) => d.id === dealId)
    if (!deal) return
    const cols = (dealStatuses?.length ? dealStatuses : boardPipeline.columns || [])
    const idx = cols.findIndex((c) => c.id === deal.status)
    if (idx < 0 || idx >= cols.length - 1) return
    const next = cols[idx + 1]
    if (!next?.id) return
    onDealUpdate?.(moveDealStatus(deal, next.id), boardPipeline.id)
  }, [boardPipeline, dealStatuses, onDealUpdate])

  const canCollaborateBoard = useMemo(
    () => canCollaborateOnPipeline(
      currentUser || (currentUserId ? { uid: currentUserId } : null),
      boardPipeline,
      teams,
    ),
    [currentUser, currentUserId, boardPipeline, teams],
  )

  const handleRemoveDealFromPanel = useCallback(async (deal, pipeline) => {
    const ok = await onRequestRemoveDeal?.(deal, pipeline)
    if (ok) onCloseDealDetail?.()
  }, [onRequestRemoveDeal, onCloseDealDetail])

  const startCreateDeal = useCallback((prefill = null) => {
    if (onCreateDeal) {
      const base = prefill && typeof prefill === 'object' ? prefill : {}
      onCreateDeal(effectiveViewMode === 'board' && boardPipelineId
        ? { pipelineId: boardPipelineId, ...base }
        : base)
      return
    }
    if (pipelinesCount > 0 && createDealPipelines.length === 0) {
      showToast('Create or open a pipeline first', 'warning')
      return
    }
    setPendingDealPrefill(prefill)
    setDealPickerOpen(true)
  }, [pipelinesCount, createDealPipelines.length, onCreateDeal, effectiveViewMode, boardPipelineId])

  const startCreateDealFromLead = useCallback((lead) => {
    if (!lead?.id) return
    startCreateDeal({ leadId: lead.id })
  }, [startCreateDeal])

  const handleDealTemplatePicked = useCallback((template) => {
    const pending = pendingDealPrefill || {}
    const merged = template ? templateToCreateDealPrefill(template, pending) : pending
    setCreateDealPrefill(merged)
    setCreateDealOpen(true)
    setDealPickerOpen(false)
    setPendingDealPrefill(null)
  }, [pendingDealPrefill])

  const handleCreateDealFormSubmit = useCallback(async (payload) => {
    await onCreateDealSubmit?.(payload)
    setCreateDealOpen(false)
    setCreateDealPrefill(null)
  }, [onCreateDealSubmit])

  const activeDealCount = useMemo(
    () => filteredPipelines.reduce((s, p) => s + p.deals.length, 0),
    [filteredPipelines]
  )
  const closedDealCount = useMemo(
    () => filteredClosedPipelines.reduce((s, p) => s + p.deals.length, 0),
    [filteredClosedPipelines],
  )

  const dealAnalytics = useMemo(() => {
    let stuck = 0
    const activeDeals = []
    for (const p of activePipelineData) {
      for (const d of p.deals) {
        activeDeals.push(d)
        if (msInCurrentStage(d) >= STUCK_IN_STAGE_MS) stuck++
      }
    }
    const financials = aggregateDealFinancials(activeDeals)
    return {
      active: totalActive,
      closed: totalClosed,
      stuck,
      activeFinancials: financials,
      outstanding: financials.outstanding,
    }
  }, [activePipelineData, totalActive, totalClosed])

  const showingActiveDeal = !!(dealsDetailDealId && !dealsDetailReturnToPipes && selectedDeal && selectedPipeline)
  const showingLeadOverlay = !!leadOverlay
  const showingPrimaryDetail = showingActiveDeal || showingLeadOverlay
  const { listDialogOpen, listObscuredByDetail } = useListDialogUnderDetail(isOpen, showingPrimaryDetail)
  const listPanelRef = useRef(null)
  useObscuredPanelRoot(listPanelRef, listObscuredByDetail)

  const handlePanelBack = () => {
    if (leadOverlayId) {
      onCloseLeadOverlay?.()
      return
    }
    if (selectedDeal) {
      onCloseDealDetail?.()
      return
    }
    onBack?.() ?? onClose?.()
  }

  return (
    <>
      <Dialog open={listDialogOpen} modal={false} onOpenChange={ignoreRadixMapPanelDismiss}>
        <DialogContent
          ref={listPanelRef}
          className={cn(
            'map-panel list-panel deals-panel fullscreen-panel flex flex-col min-h-0 p-0',
            listObscuredByDetail && 'crm-list-under-detail',
          )}
          panelDockSlot={listObscuredByDetail ? undefined : panelDockSlot}
          showCloseButton={false}
          hideOverlay
          suppressBackdrop
          instantDismiss={instantDismiss && !isOpen}
          onInteractOutside={(e) => {
            if (e.target.closest?.('[data-deals-panel-menu]')) e.preventDefault()
            if (e.target.closest?.('[data-panel-filter-menu]')) e.preventDefault()
            if (e.target.closest?.('[data-pipeline-dropdown]')) e.preventDefault()
          }}
        >
          <DialogHeader className={cn(PANEL_LIST_HEADER_CLASS, 'pb-4')} style={PANEL_LIST_HEADER_STYLE}>
            <DialogDescription className="sr-only">All deals across pipelines</DialogDescription>
            <PanelHeader onBack={handlePanelBack} title="Deals">
              <PanelCreateButton
                onClick={() => {
                  if (onCreateDeal) onCreateDeal()
                  else startCreateDeal()
                }}
                title="Create deal"
              />
              <PanelOptionsButton
                ref={dealsMenuTriggerRef}
                title="Deals options"
                onClick={() => setDealsMenuOpen(true)}
              />
            </PanelHeader>
          </DialogHeader>

          <div
            className="flex-1 overflow-y-auto scrollbar-hide px-6 py-3 min-h-0"
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
          >
            <div className="mb-3 space-y-2">
              {(totalActive > 0 || totalClosed > 0) && (
                <div className="leads-analytics deals-analytics" aria-label="Deal summary">
                  <button
                    type="button"
                    className={cn(
                      'leads-analytics-hero text-left w-full rounded-lg transition-colors',
                      stuckOnly && 'ring-1 ring-white/30 bg-white/[0.06]',
                    )}
                    onClick={() => {
                      setTab('active')
                      setStuckOnly((v) => !v)
                    }}
                    aria-pressed={stuckOnly}
                    title={stuckOnly ? 'Clear stuck filter' : 'Show deals stuck 7+ days'}
                  >
                    <div className="leads-analytics-hero-value">{dealAnalytics.stuck}</div>
                    <div className="leads-analytics-hero-copy">
                      <div className="leads-analytics-hero-label">Stuck in stage</div>
                      <div className="leads-analytics-hero-hint">
                        {dealAnalytics.stuck === 0
                          ? 'Every active deal moved within the last 7 days'
                          : stuckOnly
                            ? 'Showing stuck deals — tap to clear'
                            : 'Tap to show deals in the same stage for 7+ days'}
                      </div>
                    </div>
                  </button>
                  <div className="deals-analytics-side">
                    <div className="leads-analytics-row" role="list">
                      <div className="leads-analytics-stat" role="listitem">
                        <div className="leads-analytics-stat-value">{dealAnalytics.active}</div>
                        <div className="leads-analytics-stat-label">Active</div>
                      </div>
                      <div className="leads-analytics-stat" role="listitem">
                        <div className="leads-analytics-stat-value leads-analytics-stat-value--money">
                          {canSeeDealAmounts ? formatDealMoney(dealAnalytics.outstanding) : '—'}
                        </div>
                        <div className="leads-analytics-stat-label">Outstanding</div>
                      </div>
                      <div className="leads-analytics-stat" role="listitem">
                        <div className="leads-analytics-stat-value">{dealAnalytics.closed}</div>
                        <div className="leads-analytics-stat-label">Closed</div>
                      </div>
                    </div>
                    {canSeeDealAmounts && (
                      <div className="leads-analytics-row leads-analytics-row--financial" role="list">
                        <div className="leads-analytics-stat" role="listitem">
                          <div
                            className={cn(
                              'leads-analytics-stat-value leads-analytics-stat-value--money',
                              profitValueClass(dealAnalytics.activeFinancials.profit)
                            )}
                          >
                            {formatDealMoney(dealAnalytics.activeFinancials.profit)}
                          </div>
                          <div className="leads-analytics-stat-label">Pipeline profit</div>
                        </div>
                        <div className="leads-analytics-stat" role="listitem">
                          <div className="leads-analytics-stat-value leads-analytics-stat-value--money">
                            {formatDealMoney(dealAnalytics.activeFinancials.collected)}
                          </div>
                          <div className="leads-analytics-stat-label">Collected</div>
                        </div>
                        <div className="leads-analytics-stat" role="listitem">
                          <div className="leads-analytics-stat-value leads-analytics-stat-value--money">
                            {formatDealMoney(dealAnalytics.activeFinancials.outstanding)}
                          </div>
                          <div className="leads-analytics-stat-label">Outstanding</div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
              <div className="flex gap-4">
                <button
                  type="button"
                  onClick={() => setTab('active')}
                  className={cn(
                    'pb-1.5 text-sm font-medium border-b-2 transition-opacity',
                    tab === 'active' ? 'opacity-100 border-white/70' : 'opacity-50 border-transparent hover:opacity-80'
                  )}
                >
                  Active <span className="text-xs opacity-60 ml-1">{totalActive}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setTab('closed'); setStuckOnly(false) }}
                  className={cn(
                    'pb-1.5 text-sm font-medium border-b-2 transition-opacity',
                    tab === 'closed' ? 'opacity-100 border-white/70' : 'opacity-50 border-transparent hover:opacity-80'
                  )}
                >
                  Closed <span className="text-xs opacity-60 ml-1">{totalClosed}</span>
                </button>
              </div>

              {tab === 'closed' && totalClosed > 0 && (
                <div className="leads-status-chips" role="toolbar" aria-label="Closed outcome filter">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'won', label: 'Won' },
                    { id: 'lost', label: 'Lost' },
                  ].map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setClosedOutcomeFilter(chip.id)}
                      className={cn(
                        'panel-filter-option',
                        closedOutcomeFilter === chip.id && 'panel-filter-option--active',
                      )}
                      aria-pressed={closedOutcomeFilter === chip.id}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}

              {tab === 'active' && dealStatuses.some((s) => !isTerminalDealStatus(s.id)) && (
                <div className="leads-status-chips" role="toolbar" aria-label="Filter by stage">
                  <button
                    type="button"
                    onClick={() => setStageFilter([])}
                    className={cn(
                      'panel-filter-option',
                      stageFilter.length === 0 && 'panel-filter-option--active',
                    )}
                    aria-pressed={stageFilter.length === 0}
                  >
                    All
                    <span className="opacity-60 ml-0.5">{stageCounts.all ?? 0}</span>
                  </button>
                  {dealStatuses.filter((s) => !isTerminalDealStatus(s.id)).map((s) => (
                    <StatusFilterChip
                      key={s.id}
                      status={s}
                      selected={stageFilter.includes(s.id)}
                      count={stageCounts?.[s.id]}
                      onClick={() => setStageFilter(toggleStatusFilterId(stageFilter, s.id))}
                    />
                  ))}
                </div>
              )}

              {effectiveViewMode === 'board' && switcherPipelines.length > 0 && (
                <div className="deals-board-pipe-switcher">
                  <InlineDropdown
                    value={boardPipelineId}
                    onChange={(id) => onActivePipelineChange?.(id)}
                    options={switcherPipelines.map((p) => ({
                      id: p.id,
                      label: pipelinePickerLabel(p, {
                        pipelines: switcherPipelines,
                        teams,
                        currentUser: currentUser || (currentUserId ? { uid: currentUserId } : null),
                      }),
                    }))}
                    showLabel={false}
                    placeholder="Select pipe…"
                  />
                </div>
              )}

              <div className="flex gap-2 items-center">
                <PanelSearchInput
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search deals by title, lead, or pipe…"
                  aria-label="Search deals"
                />
                {!isNarrow && (totalActive > 0 || totalClosed > 0) && (
                  <div className="schedule-view-seg leads-view-seg shrink-0" role="tablist" aria-label="Deals view">
                    {DEALS_VIEW_MODES.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        role="tab"
                        aria-selected={viewMode === v.id}
                        title={v.label}
                        className={cn(
                          'schedule-view-seg-btn',
                          viewMode === v.id && 'schedule-view-seg-active',
                        )}
                        onClick={() => {
                          setViewMode(v.id)
                          if (v.id === 'board') setTab('active')
                        }}
                      >
                        <v.Icon className="h-4 w-4" aria-hidden />
                        <span className="sr-only">{v.label}</span>
                      </button>
                    ))}
                  </div>
                )}
                <PanelFilterMenu
                  tags={filterTags}
                  selectedTagIds={selectedTagIds}
                  onTagIdsChange={setSelectedTagIds}
                />
              </div>
            </div>
            {loading ? (
              <PanelListBodyLoading />
            ) : effectiveViewMode === 'board' ? (
              !boardPipeline ? (
                <div className="text-center py-16">
                  <Briefcase className="h-10 w-10 mx-auto mb-3 opacity-30" />
                  <p className="text-sm opacity-60">No pipe yet.</p>
                  <p className="text-xs opacity-40 mt-1 max-w-xs mx-auto">Create a pipe to organize deal stages on the board.</p>
                  <button
                    type="button"
                    className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm hover:bg-white/10"
                    onClick={() => setCreatePipeOpen(true)}
                  >
                    <Plus className="h-4 w-4 opacity-70" />
                    Create pipe
                  </button>
                </div>
              ) : boardDeals.length === 0 && (search.trim() || selectedTagIds.length > 0 || stuckOnly || stageFilter.length > 0) ? (
                <div className="text-center py-12">
                  <Search className="h-8 w-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm opacity-60">No deals match your filters.</p>
                </div>
              ) : (
                <DealsStatusBoard
                  deals={boardDeals}
                  dealStatuses={boardStatusColumns}
                  pipelineColumns={boardPipelineColumns}
                  leads={leads}
                  tagRegistry={tagRegistry}
                  canSeeDealAmounts={canSeeDealAmounts}
                  canCollaborate={canCollaborateBoard}
                  onOpenDeal={(d) => onOpenDealDetail?.(d.id, boardPipeline.id)}
                  onMoveDealStatus={handleBoardMoveDealStatus}
                  onMoveNext={handleBoardMoveNext}
                />
              )
            ) : tab === 'active' ? (
              totalActive === 0 ? (
                <div className="text-center py-16">
                  <Briefcase className="h-10 w-10 mx-auto mb-3 opacity-30" />
                  <p className="text-sm opacity-60">No active deals yet.</p>
                  <p className="text-xs opacity-40 mt-1 max-w-xs mx-auto">Create a lead, then add a deal to a pipe to start tracking work.</p>
                </div>
              ) : activeDealCount === 0 ? (
                <div className="text-center py-12">
                  <Search className="h-8 w-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm opacity-60">
                    {stuckOnly
                      ? 'No deals stuck in stage for 7+ days.'
                      : selectedTagIds.length > 0
                        ? 'No deals match the selected tags.'
                        : 'No deals match your search.'}
                  </p>
                </div>
              ) : (
                <div className="crm-list-rows">
                  <div className="crm-column-headers crm-deal-headers" aria-hidden>
                    <span>Deal</span>
                    <span>Tags</span>
                    <span>Stage</span>
                    <span>Lead</span>
                    <span>Property</span>
                    <span>Phone</span>
                    <span>Email</span>
                    <span>In stage</span>
                    <span>Amount</span>
                  </div>
                  {visibleActiveRows.map((row) => (
                    row.type === 'header' ? (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => toggleCollapse(row.pipeline.id)}
                        className="w-full flex items-center gap-2 py-2 text-sm font-semibold opacity-70 hover:opacity-100 transition-opacity"
                      >
                        {row.collapsed ? <ChevronRight className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                        <span className="truncate">{row.pipeline.title}</span>
                        <span className="text-xs opacity-50 ml-auto shrink-0">{row.pipeline.deals.length}</span>
                      </button>
                    ) : (
                      <DealRow
                        key={row.key}
                        deal={row.deal}
                        columns={row.pipeline.columns}
                        pipelineTitle={row.showHeader ? row.pipeline.title : null}
                        lead={row.deal.leadId ? leadsById.get(row.deal.leadId) || null : null}
                        onClick={(d) => onOpenDealDetail?.(d.id, row.pipeline.id)}
                        canSeeDealAmounts={canSeeDealAmounts}
                        tagRegistry={tagRegistry}
                        dealStatuses={dealStatuses}
                      />
                    )
                  ))}
                  {activeSentinel}
                </div>
              )
            ) : totalClosed === 0 ? (
              <div className="text-center py-16">
                <Archive className="h-10 w-10 mx-auto mb-3 opacity-30" />
                <p className="text-sm opacity-60">No closed deals yet.</p>
                <p className="text-xs opacity-40 mt-1 max-w-xs mx-auto">Won and lost jobs stay on the pipe and appear here.</p>
              </div>
            ) : closedDealCount === 0 ? (
              <div className="text-center py-12">
                <Search className="h-8 w-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm opacity-60">
                  {selectedTagIds.length > 0 || closedOutcomeFilter !== 'all'
                    ? 'No closed deals match these filters.'
                    : 'No closed deals match your search.'}
                </p>
              </div>
            ) : (
              <div className="crm-list-rows">
                <div className="crm-column-headers crm-deal-headers" aria-hidden>
                  <span>Deal</span>
                  <span>Tags</span>
                  <span>Stage</span>
                  <span>Lead</span>
                  <span>Property</span>
                  <span>Phone</span>
                  <span>Email</span>
                  <span>In stage</span>
                  <span>Amount</span>
                </div>
                {visibleClosedRows.map((row) => (
                  row.type === 'header' ? (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => toggleCollapse(row.pipeline.id)}
                      className="w-full flex items-center gap-2 py-2 text-sm font-semibold opacity-70 hover:opacity-100 transition-opacity"
                    >
                      {row.collapsed ? <ChevronRight className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                      <span className="truncate">{row.pipeline.title}</span>
                      <span className="text-xs opacity-50 ml-auto shrink-0">{row.pipeline.deals.length}</span>
                    </button>
                  ) : (
                    <DealRow
                      key={row.key}
                      deal={row.deal}
                      columns={row.pipeline.columns}
                      pipelineTitle={row.showHeader ? row.pipeline.title : null}
                      lead={row.deal.leadId ? leadsById.get(row.deal.leadId) || null : null}
                      onClick={(d) => onOpenDealDetail?.(d.id, row.pipeline.id)}
                      canSeeDealAmounts={canSeeDealAmounts}
                      tagRegistry={tagRegistry}
                      dealStatuses={dealStatuses}
                    />
                  )
                ))}
                {closedSentinel}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <OptionsMenuDropdown
        open={dealsMenuOpen}
        onClose={() => setDealsMenuOpen(false)}
        triggerRef={dealsMenuTriggerRef}
        menuWidth={DEALS_PANEL_MENU_W}
        dataAttr="data-deals-panel-menu"
      >
        <OptionsMenuItem onClick={() => { setDealsMenuOpen(false); setCreatePipeOpen(true) }}>
          <Plus className="h-4 w-4 flex-shrink-0" />
          Create pipe
        </OptionsMenuItem>
        <OptionsMenuItem onClick={() => { setDealsMenuOpen(false); onCreateDealTemplate?.() }}>
          <Plus className="h-4 w-4 flex-shrink-0" />
          Create deal template
        </OptionsMenuItem>
        <OptionsMenuItem onClick={() => { setDealsMenuOpen(false); onManageDealTemplates?.() }}>
          <Briefcase className="h-4 w-4 flex-shrink-0" />
          Manage deal templates
        </OptionsMenuItem>
      </OptionsMenuDropdown>

      <CreatePipelineDialog
        open={createPipeOpen}
        onOpenChange={(v) => {
          setCreatePipeOpen(v)
          if (!v) return
        }}
        getToken={getToken}
        onPipelinesChange={async () => {
          await onPipelinesChange?.()
          setViewMode('board')
        }}
        onActivePipelineChange={onActivePipelineChange}
        teams={teams}
        teamMembership={teamMembership}
        nestedOverlay
      />

      <DealTemplatePickerDialog
        open={dealPickerOpen}
        onOpenChange={(v) => {
          setDealPickerOpen(v)
          if (!v) setPendingDealPrefill(null)
        }}
        onSelect={handleDealTemplatePicked}
        nestedOverlay
      />

      <CreateDealDialog
        open={createDealOpen}
        onOpenChange={(v) => {
          setCreateDealOpen(v)
          if (!v) setCreateDealPrefill(null)
        }}
        prefill={createDealPrefill}
        leads={leads}
        pipelines={createDealPipelines}
        teams={teams}
        currentUser={currentUser || (currentUserId ? { uid: currentUserId } : null)}
        saving={createDealSaving}
        onSubmit={handleCreateDealFormSubmit}
        nestedOverlay
      />

      {selectedDeal && selectedPipeline && dealsDetailDealId && (
        <DealDetails
          obscuredByChild={!!leadOverlayId && showingLeadOverlay}
          panelDockSlot={panelDockSlot}
          nestedOverlay={false}
          topLayer
          primaryDetail={isDealsDetailStandalone}
          hideOverlay
          suppressBackdrop
          deal={selectedDeal}
          pipeline={selectedPipeline}
          lead={selectedLead}
          pipelines={pipelines}
          leads={leads}
          teams={teams}
          onPipelinesChange={onPipelinesChange}
          onOpenScheduleAtDate={onOpenScheduleAtDate}
          onClose={() => onCloseDealDetail?.()}
          onDealUpdate={handleDealUpdate}
          onOpenLead={openLeadFromDeal}
          leadLinkActive={isLeadLinkActive(selectedLead)}
          onRequestMoveDeal={onRequestMoveDeal}
          onRequestRemoveDeal={handleRemoveDealFromPanel}
          getToken={getToken}
          onCreateQuoteForDeal={onCreateQuoteForDeal}
          onOpenQuote={onOpenQuoteFromDeal}
          quotesRefreshKey={quotesRefreshKey}
          canSeeDealAmounts={canSeeDealAmounts}
          tagRegistry={tagRegistry}
          onRefreshTags={onRefreshTags}
          visibleDealsForTags={visibleDealsForTags}
          currentUser={currentUser || (currentUserId ? { uid: currentUserId } : null)}
          canAccessPhotos={canAccessPhotos}
          dealCustomFields={dealCustomFields}
          dealStatuses={dealStatuses}
        />
      )}

      {leadOverlay && (
        <LeadDetails
          isOpen
          instantDismiss={instantDismiss}
          panelDockSlot={leadOverlayPanelDockSlot}
          nestedOverlay
          topLayer
          stackedOverlay
          obscuredByContactAction={leadContactActionOpen}
          externalNestedOverlay={(!!editLeadId && editLeadId === leadOverlay?.id) || leadContactActionOpen}
          onClose={() => onCloseLeadOverlay?.()}
          lead={leadOverlay}
          pipelines={pipelines}
          getToken={getToken}
          parcelData={leadToParcelData(leadOverlay)}
          onOpenParcelDetails={onOpenParcelDetails}
          onEmailClick={onEmailClick}
          onPhoneClick={onPhoneClick}
          onTextClick={onTextClick}
          onGoToParcelOnMap={handleGoToParcelOnMap}
          onLeadUpdate={handleLeadUpdate}
          onCreateDeal={startCreateDealFromLead}
          onOpenDeal={(deal, pipelineId) => {
            onCloseLeadOverlay?.()
            onOpenDealFromLead?.(deal.id, pipelineId || deal.__pipelineId || selectedPipelineId)
          }}
          onLeadDeleted={onLeadDeleted}
          onOpenScheduleAtDate={onOpenScheduleAtDate}
          onPipelinesChange={onPipelinesChange}
          teams={teams}
          teamMembership={teamMembership}
          leads={leads}
          canSeeDealAmounts={canSeeDealAmounts}
          currentUserId={currentUserId}
          onEditLead={onEditLead}
          tagRegistry={tagRegistry}
          onRefreshTags={onRefreshTags}
          leadStatuses={leadStatuses}
          dealStatuses={dealStatuses}
          leadCustomFields={leadCustomFields}
        />
      )}

    </>
  )
}

export default DealsPanel
