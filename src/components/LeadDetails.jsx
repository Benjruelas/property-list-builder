import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react'
import {
  Phone,
  Mail,
  MapPin,
  Pencil,
  Trash2,
  Briefcase,
  ChevronRight,
  MoreVertical,
  Share2,
  ListTodo,
  MessageSquare,
  StickyNote,
  ArrowRightLeft,
  Handshake,
  Navigation,
  Camera,
  FileText,
  ClipboardList,
  Upload,
  Download,
  Eye,
  Loader2,
} from 'lucide-react'
import { Button } from './ui/button'
import { OptionsMenuDropdown, OptionsMenuItem } from './ui/OptionsMenuDropdown'
import { PanelBackButton, PanelCreateButton } from './ui/panel-header'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog'
import { ignoreRadixMapPanelDismiss } from './ui/panelDialogUtils'
import { DirectionsProviderDialog } from './DirectionsProviderDialog'
import { cn } from '@/lib/utils'
import {
  resolveResourceAccess,
  canMutateLeadPhotos,
  canEdit,
  canChangeVisibility,
  canDelete,
  userActiveTeam,
  VISIBILITY,
  normalizeResourceVisibility,
} from '@/utils/access'
import {
  displayLeadName,
  deleteLead,
  updateLead,
  getLeadStatus,
  getLeadStatusMeta,
} from '@/utils/leads'
import {
  setLeadStatus,
  sortActivitiesNewestFirst,
  displayActivityActorLabel,
} from '@/utils/leadActivity'
import { VisibilityBadge } from './ResourceSharePicker'
import { ShareResourceDialog } from './ShareResourceDialog'
import { SendResourceShareDialog } from './share/SendResourceShareDialog'
import { LeadOwnerChip } from './leads/LeadOwnerChip'
import { isLeadOwnedByCurrentUser } from '@/utils/leadOwner'
import { findDealsForLead } from '@/utils/deals'
import { EntityStatusPicker } from './EntityStatusPicker'
import { formatTimeInState } from '@/utils/dealPipeline'
import { LeadTasksSection } from './LeadTasksSection'
import { DealProfitBadge } from './DealLineItemsSection'
import { showToast } from './ui/toast'
import { showConfirm } from './ui/confirm-dialog'
import { TagPicker } from './tags/TagPicker'
import { collectTagMetaFromEntities } from '@/utils/tags'
import { PhotoGallery } from '@/photos/PhotoGallery'
import { invalidatePhotoBlobCache } from '@/photos/photosClient'
import { deleteAllLeadTasks } from '@/utils/leadTasks'
import { fetchLeadPhotoReports, getReportListDate, invalidateCachedLeadReports, isLeadReportsFetchInflight, peekCachedLeadReports } from '@/utils/photoReports'
import {
  fetchLeadForms,
  invalidateCachedLeadForms,
  isLeadFormsFetchInflight,
  leadFormStatusLabel,
  peekCachedLeadForms,
} from '@/utils/leadForms'
import { prefetchPanel } from '@/utils/panelChunks'
import { QuoteStatusBadge } from './quotes/QuoteStatusBadge'
import { formatPhoneDisplay } from '@/utils/phoneFormat'
import { getLeadPhones, getLeadEmails, getLeadPhoneDetails, getLeadEmailDetails } from '@/utils/leadContact'
import {
  getLeadAddressDetails,
  addressDetailHasMap,
  addressDetailHasCoords,
  addressDetailCoords,
  addressDetailToParcelData,
  formatAddressDetailDisplay,
} from '@/utils/leadAddresses'
import { LeadContactActionTile } from './leads/LeadContactActionTile'
import { LeadAddressActionTile } from './leads/LeadAddressActionTile'
import { LeadContactSourceIcon } from './leads/LeadContactSourceIcon'
import {
  uploadLeadFile,
  downloadLeadFile,
  deleteLeadFile,
  fetchLeadFileBlob,
  sumLeadFileBytes,
  LEAD_FILE_STORAGE_LIMIT_BYTES,
} from '@/utils/leadFiles'
import { StorageUsageBar } from './ui/StorageUsageBar'
import { FilePreviewOverlay } from './ui/FilePreviewOverlay'
import { FormCompletedView } from './forms/FormCompletedView'
import { CustomFieldsEditor } from './CustomFieldsEditor'
import { fetchFormSubmissionPdfBlob, fetchFormSubmission, deleteFormSubmission } from '@/utils/forms'
import { saveBlobToDevice } from '@/utils/filePreview'

function getColumnName(colId, columns) {
  const col = columns?.find((c) => c.id === colId)
  return col?.name || colId
}

const MENU_WIDTH = 180

const ACTIVITY_ICONS = {
  call: Phone,
  text: MessageSquare,
  email: Mail,
  note: StickyNote,
  status: ArrowRightLeft,
  deal: Handshake,
  photo: Camera,
  report: FileText,
  form: ClipboardList,
}

const ACTIVITY_FEED_LIMIT = 10

function LeadDetailSectionTitle({ children, action }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-2.5">
      <h3 className="lead-detail-section-title">{children}</h3>
      {action}
    </div>
  )
}

function LeadContactRow({ icon: Icon, label, value, onClick, multiline = false, detail = null }) {
  const content = (
    <>
      <Icon className="h-4 w-4 shrink-0 opacity-50" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <div className="text-[10px] font-medium uppercase tracking-wide text-white/40">{label}</div>
          <LeadContactSourceIcon detail={detail} className="h-3 w-3 opacity-70" />
        </div>
        <div
          className={cn('lead-detail-contact-value', multiline ? 'whitespace-normal leading-snug' : 'truncate')}
          title={value}
        >
          {value}
        </div>
      </div>
    </>
  )

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className="lead-detail-contact-row">
        {content}
      </button>
    )
  }

  return <div className="lead-detail-contact-row lead-detail-contact-row--static">{content}</div>
}

function formatActivityWhen(iso) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

/**
 * Lead-only detail panel — contact info, notes, linked deals.
 */
export function LeadDetails({
  isOpen,
  panelDockSlot,
  instantDismiss = false,
  obscuredByChild = false,
  obscuredByContactAction = false,
  onClose,
  lead,
  pipelines = [],
  getToken,
  parcelData,
  onOpenParcelDetails,
  onEmailClick,
  onPhoneClick,
  onTextClick,
  onGoToParcelOnMap,
  onLeadUpdate,
  onEditLead,
  onCreateDeal,
  onOpenDeal,
  onLeadDeleted,
  nestedOverlay = true,
  topLayer = true,
  stackedOverlay = false,
  hideOverlay = true,
  suppressBackdrop = true,
  primaryDetail = false,
  externalNestedOverlay = false,
  teams = [],
  teamMembership = null,
  onPipelinesChange,
  onOpenScheduleAtDate,
  leads = [],
  taskListEpoch = 0,
  currentUserId = null,
  currentUser = null,
  canAccessPhotos = true,
  canAccessReports = true,
  onQuickCamera = null,
  onCreatePhotoReport,
  onOpenPhotoReport,
  canAccessForms = true,
  onCreateLeadForm,
  onOpenLeadForm,
  leadFormsRefreshEpoch = 0,
  leadReportsRefreshEpoch = 0,
  canSeeDealAmounts = true,
  tagRegistry = { leads: [], deals: [], paths: [], lists: [] },
  onRefreshTags,
  leadStatuses = [],
  dealStatuses = [],
  leadCustomFields = [],
}) {
  const [notes, setNotes] = useState('')
  const [notesDirty, setNotesDirty] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [taskCreateRequestKey, setTaskCreateRequestKey] = useState(0)
  const [shareOpen, setShareOpen] = useState(false)
  const [externalShareOpen, setExternalShareOpen] = useState(false)
  const [localShareState, setLocalShareState] = useState(null)
  const [statusBusy, setStatusBusy] = useState(false)
  const [leadReports, setLeadReports] = useState(() => peekCachedLeadReports(lead?.id) ?? [])
  const [, setLeadReportsLoading] = useState(() => {
    if (!lead?.id || !canAccessReports) return false
    return peekCachedLeadReports(lead.id) === undefined
  })
  const [leadForms, setLeadForms] = useState(() => peekCachedLeadForms(lead?.id) ?? [])
  const [, setLeadFormsLoading] = useState(() => {
    if (!lead?.id || !canAccessForms) return false
    return peekCachedLeadForms(lead.id) === undefined
  })
  const [contactPickerOpen, setContactPickerOpen] = useState(false)
  const [directionsTarget, setDirectionsTarget] = useState(null)
  const contactPickerDepthRef = useRef(0)
  const [contactActionOpening, setContactActionOpening] = useState(false)
  const handleContactPickerOpenChange = useCallback((open) => {
    contactPickerDepthRef.current = Math.max(0, contactPickerDepthRef.current + (open ? 1 : -1))
    setContactPickerOpen(contactPickerDepthRef.current > 0)
  }, [])

  useEffect(() => {
    if (!obscuredByContactAction) setContactActionOpening(false)
  }, [obscuredByContactAction])

  const runContactAction = useCallback((action, ...args) => {
    setContactActionOpening(true)
    action?.(...args)
  }, [])

  const handlePhoneSelect = useCallback(
    (phone) => runContactAction(onPhoneClick, phone, parcelData, lead?.id),
    [runContactAction, onPhoneClick, parcelData, lead?.id],
  )
  const handleTextSelect = useCallback(
    (phone) => runContactAction(onTextClick, phone, parcelData, lead?.id),
    [runContactAction, onTextClick, parcelData, lead?.id],
  )
  const handleEmailSelect = useCallback(
    (email) => runContactAction(onEmailClick, email, parcelData, lead?.id),
    [runContactAction, onEmailClick, parcelData, lead?.id],
  )

  const handleMapAddressSelect = useCallback((detail) => {
    onClose?.()
    onGoToParcelOnMap?.(addressDetailToParcelData(detail, lead))
  }, [onClose, onGoToParcelOnMap, lead])

  const handleDirectionsAddressSelect = useCallback((detail) => {
    const { lat, lng } = addressDetailCoords(detail)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      showToast('No coordinates for this address', 'warning')
      return
    }
    handleContactPickerOpenChange(true)
    setDirectionsTarget({ lat, lng })
  }, [handleContactPickerOpenChange])

  const handleDirectionsProviderOpenChange = useCallback((open) => {
    handleContactPickerOpenChange(open)
    if (!open) setDirectionsTarget(null)
  }, [handleContactPickerOpenChange])

  const contactActionObscured = obscuredByContactAction || contactActionOpening

  const [tasksNestedOverlay, setTasksNestedOverlay] = useState(false)
  const [photosNestedOverlay, setPhotosNestedOverlay] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [previewFileIndex, setPreviewFileIndex] = useState(null)
  const [previewFormSubmission, setPreviewFormSubmission] = useState(null)
  const [formActionsItem, setFormActionsItem] = useState(null)
  const [formActionBusy, setFormActionBusy] = useState(false)
  const obscuredByNestedChild = obscuredByChild || tasksNestedOverlay || photosNestedOverlay || !!previewFormSubmission
  const fileInputRef = useRef(null)
  const menuTriggerRef = useRef(null)
  const createMenuTriggerRef = useRef(null)
  const formActionsMenuTriggerRef = useRef(null)
  const onOpenPhotoReportRef = useRef(onOpenPhotoReport)
  onOpenPhotoReportRef.current = onOpenPhotoReport

  const extraTagDefinitions = useMemo(
    () => collectTagMetaFromEntities(leads),
    [leads],
  )

  useEffect(() => {
    if (lead) {
      setNotes(lead.notes || '')
      setNotesDirty(false)
    }
  }, [lead])

  useEffect(() => {
    setMenuOpen(false)
    setCreateMenuOpen(false)
    setShareOpen(false)
    setLocalShareState(null)
    setFormActionsItem(null)
    setFormActionBusy(false)
    setPreviewFormSubmission(null)
    formActionsMenuTriggerRef.current = null
  }, [lead?.id, isOpen])

  useEffect(() => {
    if (!canAccessReports || !onOpenPhotoReportRef.current) {
      setLeadReports([])
      setLeadReportsLoading(false)
      return undefined
    }
    if (!lead?.id || !getToken) {
      setLeadReports([])
      setLeadReportsLoading(false)
      return undefined
    }

    const cached = peekCachedLeadReports(lead.id)
    if (cached !== undefined) {
      setLeadReports(cached)
      setLeadReportsLoading(false)
      return undefined
    }

    let cancelled = false
    if (!isLeadReportsFetchInflight(lead.id)) {
      setLeadReportsLoading(true)
      prefetchPanel('reports')
    }

    fetchLeadPhotoReports(getToken, lead.id)
      .then((list) => {
        if (!cancelled) setLeadReports(list)
      })
      .catch(() => {
        if (!cancelled) {
          setLeadReports([])
          invalidateCachedLeadReports(lead.id)
        }
      })
      .finally(() => {
        if (cancelled) {
          if (!isLeadReportsFetchInflight(lead.id)) {
            setLeadReportsLoading(false)
          }
          return
        }
        setLeadReportsLoading(false)
      })
    return () => { cancelled = true }
  }, [lead?.id, getToken, canAccessReports, leadReportsRefreshEpoch])

  useEffect(() => {
    if (!canAccessForms || !onOpenLeadForm) {
      setLeadForms([])
      setLeadFormsLoading(false)
      return undefined
    }
    if (!lead?.id || !getToken) {
      setLeadForms([])
      setLeadFormsLoading(false)
      return undefined
    }

    const cached = peekCachedLeadForms(lead.id)
    if (cached !== undefined) {
      setLeadForms(cached)
      setLeadFormsLoading(false)
      return undefined
    }

    let cancelled = false
    if (!isLeadFormsFetchInflight(lead.id)) {
      setLeadFormsLoading(true)
    }

    fetchLeadForms(getToken, lead.id)
      .then((list) => {
        if (!cancelled) setLeadForms(list)
      })
      .catch(() => {
        if (!cancelled) {
          setLeadForms([])
          invalidateCachedLeadForms(lead.id)
        }
      })
      .finally(() => {
        if (cancelled) {
          if (!isLeadFormsFetchInflight(lead.id)) {
            setLeadFormsLoading(false)
          }
          return
        }
        setLeadFormsLoading(false)
      })
    return () => { cancelled = true }
  }, [lead?.id, getToken, canAccessForms, onOpenLeadForm, leadFormsRefreshEpoch])

  const linkedDeals = useMemo(() => {
    if (!lead?.id) return []
    return findDealsForLead(pipelines, lead.id)
  }, [lead, pipelines])

  const effectiveStatus = getLeadStatus(lead, linkedDeals.length, leadStatuses)
  const statusMeta = getLeadStatusMeta(effectiveStatus, leadStatuses)
  const activities = useMemo(
    () => sortActivitiesNewestFirst(lead),
    [lead?.activity, lead?.id]
  )

  const activityFeedRef = useRef(null)
  const [activityFeedMaxHeight, setActivityFeedMaxHeight] = useState(undefined)

  const measureActivityFeedHeight = useCallback(() => {
    const feed = activityFeedRef.current
    if (!feed) return
    const items = feed.querySelectorAll('[data-activity-item]')
    if (items.length === 0) {
      setActivityFeedMaxHeight(undefined)
      return
    }
    const visibleCount = Math.min(items.length, ACTIVITY_FEED_LIMIT)
    const first = items[0]
    const last = items[visibleCount - 1]
    setActivityFeedMaxHeight(last.offsetTop + last.offsetHeight - first.offsetTop)
  }, [])

  useLayoutEffect(() => {
    measureActivityFeedHeight()
  }, [activities, measureActivityFeedHeight])

  useEffect(() => {
    const feed = activityFeedRef.current
    if (!feed || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => measureActivityFeedHeight())
    observer.observe(feed)
    return () => observer.disconnect()
  }, [measureActivityFeedHeight])

  const photosReadOnly = useMemo(() => {
    const uid = currentUser?.uid || currentUserId
    if (!lead || !uid) return true
    const user = { uid, email: currentUser?.email || '' }
    const team = userActiveTeam(teams, uid)
    const access = resolveResourceAccess(lead, user, team, teams)
    return !canMutateLeadPhotos(user, lead, access)
  }, [lead, currentUser, currentUserId, teams])

  const filesReadOnly = useMemo(() => {
    const uid = currentUser?.uid || currentUserId
    if (!lead || !uid || !onLeadUpdate) return true
    const user = { uid, email: currentUser?.email || '' }
    const team = userActiveTeam(teams, uid)
    const access = resolveResourceAccess(lead, user, team, teams)
    return !canEdit(access)
  }, [lead, currentUser, currentUserId, teams, onLeadUpdate])

  const uid = currentUser?.uid || currentUserId
  const activeTeam = useMemo(() => userActiveTeam(teams, uid), [teams, uid])
  const leadAccess = useMemo(() => {
    if (!lead || !uid) return null
    const user = { uid, email: currentUser?.email || '' }
    return resolveResourceAccess(lead, user, activeTeam, teams)
  }, [lead, uid, currentUser?.email, activeTeam, teams])
  const canShareLead = canChangeVisibility(leadAccess)
  // External text/email share is available to anyone who can open the lead.
  const canExternalShareLead = Boolean(leadAccess)
  const canDeleteLead = canDelete(leadAccess)
  const canMutateLeadForms = !!leadAccess && canEdit(leadAccess)
  const canCreateDeal = !!onCreateDeal
  const canCreateReport = canAccessReports && !!onCreatePhotoReport
  const canCreateForm = canAccessForms && !!onCreateLeadForm
  const showLeadOptionsMenu = canShareLead || canExternalShareLead || canDeleteLead

  useEffect(() => {
    if (!shareOpen) {
      setLocalShareState(null)
      return
    }
    const norm = normalizeResourceVisibility(lead || {})
    setLocalShareState({
      visibility: norm.visibility || VISIBILITY.PRIVATE,
      sharedMemberUids: norm.sharedMemberUids || [],
    })
  }, [shareOpen, lead])

  const handleShareChange = useCallback(
    (next) => {
      if (!lead?.id || !getToken) return
      setLocalShareState(next)
      void (async () => {
        try {
          const teamId = activeTeam?.id
          const saved = await updateLead(getToken, lead.id, {
            visibility: next.visibility,
            sharedMemberUids: next.sharedMemberUids || [],
            teamId: next.visibility === VISIBILITY.TEAM ? teamId : null,
            teamShares: next.visibility === VISIBILITY.TEAM && teamId ? [teamId] : [],
          })
          onLeadUpdate?.(saved, { localOnly: true })
        } catch (e) {
          const norm = normalizeResourceVisibility(lead || {})
          setLocalShareState({
            visibility: norm.visibility || VISIBILITY.PRIVATE,
            sharedMemberUids: norm.sharedMemberUids || [],
          })
          showToast(e.message || 'Failed to update sharing', 'error')
        }
      })()
    },
    [lead, getToken, activeTeam, onLeadUpdate],
  )

  const persistLead = useCallback((patch) => {
    onLeadUpdate?.({ ...lead, ...patch, updatedAt: new Date().toISOString() })
  }, [lead, onLeadUpdate])

  // Must stay above the `if (!isOpen || !lead) return null` guard — closing the
  // panel must not change hook order (Rules of Hooks).
  const removeLeadFormFromList = useCallback((removed) => {
    setLeadForms((prev) => prev.filter((item) => {
      if (!removed) return true
      if (removed.pdfKey && item.pdfKey === removed.pdfKey) return false
      if (removed.submissionId && item.submissionId === removed.submissionId) return false
      if (removed.id && item.id === removed.id) return false
      if (removed.inviteId && item.inviteId === removed.inviteId) return false
      return true
    }))
    if (lead?.id) {
      invalidateCachedLeadForms(lead.id)
      fetchLeadForms(getToken, lead.id).then(setLeadForms).catch(() => {})
    }
  }, [getToken, lead?.id])

  const leadFilesUsed = sumLeadFileBytes(lead?.files)
  const leadStorageFull = leadFilesUsed >= LEAD_FILE_STORAGE_LIMIT_BYTES
  const leadFilePreviewItems = (lead?.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    contentType: f.contentType,
    loadBlob: () => fetchLeadFileBlob(getToken, f.key),
  }))

  const handleFilePick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !lead?.id) return
    setUploading(true)
    try {
      const record = await uploadLeadFile(getToken, {
        leadId: lead.id,
        file,
        existingFiles: lead.files || [],
      })
      persistLead({ files: [...(lead.files || []), record] })
      showToast('File uploaded', 'success')
    } catch (err) {
      showToast(err.message || 'Upload failed', 'error')
    } finally {
      setUploading(false)
    }
  }

  const handleDeleteFile = async (file) => {
    const ok = await showConfirm('Delete this file?', 'This cannot be undone.')
    if (!ok) return
    try {
      await deleteLeadFile(getToken, { key: file.key, leadId: lead.id })
      persistLead({ files: (lead.files || []).filter((f) => f.id !== file.id) })
      showToast('File deleted', 'success')
    } catch (err) {
      showToast(err.message || 'Delete failed', 'error')
    }
  }

  if (!isOpen || !lead) return null

  const name = displayLeadName(lead)
  const addressDetails = getLeadAddressDetails(lead)
  const primaryAddressDetail = addressDetails.find((d) => d.value?.trim()) || null
  const mappableAddresses = addressDetails.filter(addressDetailHasMap)
  const directionsAddresses = addressDetails.filter(addressDetailHasCoords)
  const phones = getLeadPhones(lead)
  const emails = getLeadEmails(lead)
  const phoneDetails = getLeadPhoneDetails(lead)
  const emailDetails = getLeadEmailDetails(lead)
  const hasContactInfo = !!(
    addressDetails.some((d) => d.value?.trim())
    || phones.length
    || emails.length
  )

  const saveNotes = () => {
    if (!notesDirty) return
    onLeadUpdate?.({ ...lead, notes, updatedAt: new Date().toISOString() })
    setNotesDirty(false)
  }

  const handleDelete = async () => {
    const ok = await showConfirm({
      title: 'Delete lead?',
      message: linkedDeals.length > 0
        ? `This lead has ${linkedDeals.length} deal${linkedDeals.length === 1 ? '' : 's'}. This cannot be undone.`
        : 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    try {
      const result = await deleteLead(getToken, lead.id)
      if (lead.parcelId) deleteAllLeadTasks(lead.parcelId)
      for (const photo of lead.photos || []) invalidatePhotoBlobCache(photo)
      showToast(
        result?.queued
          ? 'Lead deleted — syncing when online'
          : 'Lead deleted',
        result?.queued ? 'info' : 'success',
      )
      onLeadDeleted?.(lead.id)
      onClose?.()
    } catch (e) {
      showToast(e.message || 'Could not delete lead', 'error')
    }
  }

  const closeMenu = () => {
    setMenuOpen(false)
  }

  const openMenu = (event) => {
    event.stopPropagation()
    createMenuTriggerRef.current = null
    formActionsMenuTriggerRef.current = null
    setCreateMenuOpen(false)
    setFormActionsItem(null)
    menuTriggerRef.current = event.currentTarget
    setMenuOpen(true)
  }

  const closeCreateMenu = () => {
    setCreateMenuOpen(false)
  }

  const closeFormActionsMenu = () => {
    setFormActionsItem(null)
  }

  const openCreateMenu = (event) => {
    event.stopPropagation()
    menuTriggerRef.current = null
    formActionsMenuTriggerRef.current = null
    setMenuOpen(false)
    setFormActionsItem(null)
    createMenuTriggerRef.current = event.currentTarget
    setCreateMenuOpen(true)
  }

  const openFormActionsMenu = (item, event) => {
    event.stopPropagation()
    menuTriggerRef.current = null
    createMenuTriggerRef.current = null
    setMenuOpen(false)
    setCreateMenuOpen(false)
    formActionsMenuTriggerRef.current = event.currentTarget
    setFormActionsItem(item)
  }

  const resolveLeadFormPdfKey = async (item) => {
    if (item?.pdfKey) return item.pdfKey
    const submissionId = item?.submissionId || (item?.kind === 'submission' ? item.id : null) || null
    const inviteId = item?.inviteId || (item?.kind === 'invite' ? item.id : null) || null
    if (!submissionId && !inviteId) return null
    try {
      // Prefer inviteId for invite rows — submissionId on those rows is the linked submission when present.
      const submission = await fetchFormSubmission(getToken, submissionId
        ? { submissionId }
        : { inviteId })
      return submission?.pdfKey || null
    } catch {
      if (submissionId && inviteId) {
        try {
          const submission = await fetchFormSubmission(getToken, { inviteId })
          return submission?.pdfKey || null
        } catch {
          return null
        }
      }
      return null
    }
  }

  const handleFormActionView = async () => {
    const item = formActionsItem
    closeFormActionsMenu()
    if (!item) return
    if (item.pdfKey) {
      setPreviewFormSubmission(item)
      return
    }
    if (item.hasPdf || item.status === 'completed' || item.submissionId) {
      setFormActionBusy(true)
      try {
        const pdfKey = await resolveLeadFormPdfKey(item)
        if (pdfKey) {
          setPreviewFormSubmission({ ...item, pdfKey, hasPdf: true })
          return
        }
      } finally {
        setFormActionBusy(false)
      }
    }
    onOpenLeadForm?.(item, lead)
  }

  const handleFormActionDownload = async () => {
    const item = formActionsItem
    if (!item || formActionBusy) return
    closeFormActionsMenu()
    setFormActionBusy(true)
    try {
      const pdfKey = await resolveLeadFormPdfKey(item)
      if (!pdfKey) {
        showToast('No completed PDF available for this form', 'error')
        return
      }
      const blob = await fetchFormSubmissionPdfBlob(getToken, pdfKey)
      await saveBlobToDevice(blob, `${item.templateName || 'Form'}-completed.pdf`, {
        contentType: 'application/pdf',
        onToast: showToast,
      })
    } catch (e) {
      if (e?.name !== 'AbortError') {
        showToast(e?.message || 'Could not save PDF', 'error')
      }
    } finally {
      setFormActionBusy(false)
    }
  }

  const handleFormActionDelete = async () => {
    const item = formActionsItem
    if (!item || formActionBusy || !canMutateLeadForms) return
    closeFormActionsMenu()
    const hasCompletedPdf = !!(item.pdfKey || item.hasPdf || item.submissionId || item.status === 'completed')
    const ok = await showConfirm({
      title: hasCompletedPdf ? 'Delete completed form?' : 'Remove this form?',
      description: hasCompletedPdf
        ? 'This permanently removes the form and any completed PDF. This cannot be undone.'
        : 'This removes the form from this lead. This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    setFormActionBusy(true)
    try {
      const submissionId = item.submissionId || (item.kind === 'submission' ? item.id : null)
      const inviteId = item.inviteId || (item.kind === 'invite' ? item.id : null)
      await deleteFormSubmission(getToken, {
        submissionId: submissionId || undefined,
        pdfKey: item.pdfKey || undefined,
        inviteId: inviteId || undefined,
      })
      showToast(hasCompletedPdf ? 'Completed form deleted' : 'Form removed', 'success')
      removeLeadFormFromList(item)
    } catch (e) {
      showToast(e.message || 'Failed to delete', 'error')
    } finally {
      setFormActionBusy(false)
    }
  }

  const handleStatusChange = async (nextStatus) => {
    if (!lead?.id || nextStatus === effectiveStatus || statusBusy) return
    if (nextStatus === 'converted' && linkedDeals.length === 0) {
      showToast('Create a deal first to mark as Converted', 'info')
      return
    }
    setStatusBusy(true)
    try {
      const saved = await setLeadStatus(getToken, lead.id, nextStatus, {
        fromStatus: lead.status || 'new',
        leadStatuses,
      })
      onLeadUpdate?.(saved, { localOnly: true })
    } catch (e) {
      showToast(e.message || 'Could not update status', 'error')
    } finally {
      setStatusBusy(false)
    }
  }

  const standaloneDocked = !!panelDockSlot || (topLayer && !nestedOverlay)
  const effectiveTopLayer = obscuredByNestedChild ? false : (topLayer || nestedOverlay)
  const effectiveHideOverlay = hideOverlay || standaloneDocked
  const effectiveSuppressBackdrop = suppressBackdrop || standaloneDocked

  return (
    <>
    <Dialog
      open={isOpen}
      modal={false}
      onOpenChange={ignoreRadixMapPanelDismiss}
    >
      <DialogContent
        className={cn(
          'map-panel list-panel lead-details-panel fullscreen-panel flex flex-col min-h-0 p-0 gap-0',
          stackedOverlay && 'lead-details-stacked-overlay',
          obscuredByNestedChild && 'crm-panel-obscured crm-list-under-detail pointer-events-none',
          contactActionObscured && 'crm-panel-obscured pointer-events-none',
        )}
        panelDockSlot={panelDockSlot}
        showCloseButton={false}
        detailFocusOverlay={false}
        hideOverlay={effectiveHideOverlay}
        suppressBackdrop={effectiveSuppressBackdrop}
        nestedOverlay={nestedOverlay}
        topLayer={effectiveTopLayer}
        instantDismiss={instantDismiss}
      >
        <DialogHeader
          className="lead-detail-header px-5 pt-5 pb-2 flex-shrink-0 text-left"
          style={{ paddingTop: 'calc(1.25rem + env(safe-area-inset-top, 0px))' }}
        >
          <DialogDescription className="sr-only">Lead details</DialogDescription>
          <div className="map-panel-header-toolbar">
            <div className="map-panel-header-title-wrap flex min-w-0 items-center gap-3">
              <PanelBackButton onClick={onClose} />
              <DialogTitle className="sr-only">{name}</DialogTitle>
            </div>
            <div className="map-panel-header-actions gap-1">
              <PanelCreateButton
                onClick={openCreateMenu}
                title="Create"
              />
              {showLeadOptionsMenu && (
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(menuOpen && 'opacity-90')}
                  onClick={openMenu}
                  title="Options"
                >
                  <MoreVertical className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </DialogHeader>

        <div
          className="lead-detail-body flex-1 overflow-y-auto scrollbar-hide min-h-0"
          style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="lead-detail-hero">
            <p className="lead-detail-kicker">Lead</p>
            <h2 className="lead-detail-name">{name}</h2>
            {primaryAddressDetail ? (
              <p className="lead-detail-address">
                {formatAddressDetailDisplay(primaryAddressDetail)}
              </p>
            ) : null}
            <div className="lead-detail-hero-meta">
              <span
                className={cn(
                  'lead-detail-status-pill inline-flex text-[11px] px-2.5 py-1 rounded-full border uppercase tracking-wide font-semibold',
                  statusMeta.color,
                )}
              >
                {statusMeta.label || effectiveStatus}
              </span>
              <VisibilityBadge
                resource={lead}
                className="normal-case tracking-normal text-[11px]"
                collaboratorHint={!isLeadOwnedByCurrentUser(lead, {
                  uid: currentUser?.uid || currentUserId,
                })}
              />
              <LeadOwnerChip
                lead={lead}
                teams={teams}
                currentUser={currentUser}
                currentUserId={currentUserId}
              />
            </div>
          </div>

          <div className="lead-detail-actions-wrap px-5 py-3">
            <div className="lead-detail-actions-row lead-detail-action-bar">
              <LeadContactActionTile
                icon={Phone}
                label="Call"
                values={phones}
                contactDetails={phoneDetails}
                contactKind="phone"
                formatValue={formatPhoneDisplay}
                onSelect={handlePhoneSelect}
                onPickerOpenChange={handleContactPickerOpenChange}
              />
              <LeadContactActionTile
                icon={MessageSquare}
                label="Text"
                values={phones}
                contactDetails={phoneDetails}
                contactKind="phone"
                formatValue={formatPhoneDisplay}
                pickerTitle="Choose a number"
                onSelect={handleTextSelect}
                onPickerOpenChange={handleContactPickerOpenChange}
              />
              <LeadContactActionTile
                icon={Mail}
                label="Email"
                values={emails}
                contactDetails={emailDetails}
                contactKind="email"
                onSelect={handleEmailSelect}
                onPickerOpenChange={handleContactPickerOpenChange}
              />
              <LeadAddressActionTile
                icon={MapPin}
                label="Map"
                addressDetails={mappableAddresses}
                filterDetail={addressDetailHasMap}
                onSelect={handleMapAddressSelect}
                onPickerOpenChange={handleContactPickerOpenChange}
                disabledLabel="No location"
              />
              <LeadAddressActionTile
                icon={Navigation}
                label="Directions"
                addressDetails={directionsAddresses}
                filterDetail={addressDetailHasCoords}
                onSelect={handleDirectionsAddressSelect}
                onPickerOpenChange={handleContactPickerOpenChange}
                disabledLabel="No location"
              />
              <button
                type="button"
                className="lead-detail-action-tile disabled:opacity-40"
                title="Camera"
                disabled={!canAccessPhotos || photosReadOnly || !onQuickCamera || !lead?.id}
                onClick={() => onQuickCamera?.(lead)}
              >
                <Camera className="lead-detail-action-icon shrink-0" aria-hidden />
                <span className="lead-detail-action-label">Camera</span>
              </button>
            </div>
          </div>

          <div className="px-5 py-4 lead-detail-columns-wrap">
            <div className="space-y-3">
              <section className="lead-detail-section">
                <LeadDetailSectionTitle
                  action={onEditLead ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-white/50 hover:text-white/80"
                      onClick={() => onEditLead(lead)}
                    >
                      <Pencil className="h-3.5 w-3.5 mr-1" />
                      Edit
                    </Button>
                  ) : null}
                >
                  Contact
                </LeadDetailSectionTitle>
                {!hasContactInfo ? (
                  <p className="text-xs text-white/40">
                    No contact info on file.
                    {onEditLead ? ' Tap Edit to add details.' : ''}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {addressDetails.filter((d) => d.value?.trim()).map((detail, index, visible) => (
                      <LeadContactRow
                        key={`address-${detail.value}-${index}`}
                        icon={MapPin}
                        label={visible.length > 1 ? `Address ${index + 1}` : 'Address'}
                        value={formatAddressDetailDisplay(detail)}
                        multiline
                        onClick={addressDetailHasMap(detail) ? () => {
                          onClose?.()
                          onGoToParcelOnMap?.(addressDetailToParcelData(detail, lead))
                        } : undefined}
                      />
                    ))}
                    {phoneDetails.map((detail, index) => (
                      <LeadContactRow
                        key={`phone-${detail.value}-${index}`}
                        icon={Phone}
                        label={phoneDetails.length > 1 ? `Phone ${index + 1}` : 'Phone'}
                        value={formatPhoneDisplay(detail.value)}
                        detail={detail}
                        onClick={() => handlePhoneSelect(detail.value)}
                      />
                    ))}
                    {emailDetails.map((detail, index) => (
                      <LeadContactRow
                        key={`email-${detail.value}-${index}`}
                        icon={Mail}
                        label={emailDetails.length > 1 ? `Email ${index + 1}` : 'Email'}
                        value={detail.value}
                        detail={detail}
                        onClick={() => handleEmailSelect(detail.value)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {leadCustomFields.length > 0 && (
                <section className="lead-detail-section">
                  <CustomFieldsEditor
                    fields={leadCustomFields}
                    values={lead?.customFields || {}}
                    onChange={(customFields) => {
                      onLeadUpdate?.({ ...lead, customFields, updatedAt: new Date().toISOString() })
                    }}
                    disabled={!onLeadUpdate}
                  />
                </section>
              )}

              <section className="lead-detail-section">
                <EntityStatusPicker
                  label="Status"
                  value={effectiveStatus}
                  options={leadStatuses
                    .filter((s) => s.id !== 'converted' || linkedDeals.length > 0)
                    .map((s) => ({ id: s.id, label: s.label, color: s.color }))}
                  onChange={handleStatusChange}
                  disabled={statusBusy || !onLeadUpdate}
                />
              </section>

              <section className="lead-detail-section">
                <LeadDetailSectionTitle>Tags</LeadDetailSectionTitle>
                <TagPicker
                  type="leads"
                  entity={lead}
                  tagRegistry={tagRegistry}
                  extraDefinitions={extraTagDefinitions}
                  getToken={getToken}
                  onRegistryChange={onRefreshTags}
                  disabled={!onLeadUpdate}
                  hideWhenEmpty={false}
                  showAddTrigger={!!onLeadUpdate}
                  inline
                  onTagsChange={({ tagIds, tagMeta }) => {
                    onLeadUpdate?.({ ...lead, tagIds, tagMeta, updatedAt: new Date().toISOString() })
                  }}
                />
              </section>

              {canAccessPhotos && (
                <PhotoGallery
                  entityType="lead"
                  entity={lead}
                  getToken={getToken}
                  currentUser={currentUser || (currentUserId ? { uid: currentUserId } : null)}
                  readOnly={photosReadOnly}
                  onEntityUpdate={onLeadUpdate}
                  onNestedOverlayChange={setPhotosNestedOverlay}
                />
              )}

              <section className="lead-detail-section">
                <LeadDetailSectionTitle
                  action={
                    !filesReadOnly ? (
                      <>
                        <input ref={fileInputRef} type="file" className="hidden" onChange={handleFilePick} />
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={uploading || leadStorageFull}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          {uploading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <Upload className="h-3.5 w-3.5 mr-1" /> Upload
                            </>
                          )}
                        </Button>
                      </>
                    ) : null
                  }
                >
                  Files
                </LeadDetailSectionTitle>
                <StorageUsageBar
                  usedBytes={leadFilesUsed}
                  limitBytes={LEAD_FILE_STORAGE_LIMIT_BYTES}
                  className="mb-2"
                  label="Lead storage"
                />
                <ul className="space-y-1.5">
                  {(lead.files || []).length === 0 && (
                    <li className="text-xs text-white/40 py-1">No files</li>
                  )}
                  {(lead.files || []).map((f, fileIndex) => (
                    <li key={f.id}>
                      <div className="lead-detail-deal-card">
                        <button
                          type="button"
                          className="flex flex-1 min-w-0 items-center gap-2 text-left hover:opacity-90"
                          onClick={() => setPreviewFileIndex(fileIndex)}
                          title="Preview file"
                        >
                          <FileText className="h-4 w-4 shrink-0 opacity-50" />
                          <span className="flex-1 text-sm truncate">{f.name}</span>
                          <span className="text-[10px] text-white/40 shrink-0">{(f.size / 1024).toFixed(0)} KB</span>
                        </button>
                        <button
                          type="button"
                          className="lead-detail-file-action-btn shrink-0"
                          onClick={(e) => {
                            e.stopPropagation()
                            downloadLeadFile(getToken, f.key, f.name)
                          }}
                          title="Download"
                        >
                          <Download className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                        </button>
                        {!filesReadOnly && (
                          <button
                            type="button"
                            className="lead-detail-file-action-btn shrink-0"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleDeleteFile(f)
                            }}
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5 opacity-40 hover:opacity-80" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

            </div>

            <div className="space-y-3">
              <LeadTasksSection
                lead={lead}
                leads={leads}
                pipelines={pipelines}
                teams={teams}
                getToken={getToken}
                onPipelinesChange={onPipelinesChange}
                onOpenScheduleAtDate={onOpenScheduleAtDate}
                refreshKey={taskListEpoch}
                onNestedOverlayChange={setTasksNestedOverlay}
                showCreateButton={false}
                hideWhenEmpty
                createRequestKey={taskCreateRequestKey}
              />

              {linkedDeals.length > 0 && (
              <section className="lead-detail-section">
                <LeadDetailSectionTitle>
                  Deals
                </LeadDetailSectionTitle>
                <ul className="space-y-1.5">
                  {linkedDeals.map((d) => (
                    <li key={d.id}>
                      <button
                        type="button"
                        onClick={() => onOpenDeal?.(d, d.__pipelineId)}
                        className="lead-detail-deal-card lead-detail-list-card"
                      >
                        <Briefcase className="h-4 w-4 shrink-0 opacity-50" />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{d.title || d.leadAddress}</div>
                          <div className="text-[11px] text-white/45 flex gap-2 flex-wrap items-center mt-0.5">
                            <span>{getColumnName(d.status, d.__columns)}</span>
                            {formatTimeInState(d) && <span>{formatTimeInState(d)}</span>}
                            <DealProfitBadge deal={d} className="text-[11px]" canSeeDealAmounts={canSeeDealAmounts} />
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 opacity-40 shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              )}

              {canAccessReports && leadReports.length > 0 && (
                <section className="lead-detail-section">
                  <LeadDetailSectionTitle>
                    Reports
                  </LeadDetailSectionTitle>
                  <ul className="space-y-1.5">
                    {leadReports.map((report) => {
                      const sectionCount = (report.sections || []).length
                      const listDate = getReportListDate(report)
                      return (
                        <li key={report.id}>
                          <button
                            type="button"
                            disabled={!onOpenPhotoReport}
                            onClick={() => onOpenPhotoReport?.(report)}
                            className="lead-detail-deal-card lead-detail-list-card disabled:opacity-60 disabled:pointer-events-none"
                          >
                            <FileText className="h-4 w-4 shrink-0 opacity-50" />
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium truncate">{report.title || 'Report'}</div>
                              <div className="text-[11px] text-white/45 flex gap-2 flex-wrap items-center mt-0.5">
                                <QuoteStatusBadge status={report.status || 'draft'} />
                                <span>{sectionCount} section{sectionCount === 1 ? '' : 's'}</span>
                                {listDate && (
                                  <span>{new Date(listDate).toLocaleDateString()}</span>
                                )}
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 opacity-40 shrink-0" />
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )}

              {canAccessForms && leadForms.length > 0 && (
                <section className="lead-detail-section">
                  <LeadDetailSectionTitle>
                    Forms
                  </LeadDetailSectionTitle>
                  <ul className="space-y-1.5">
                    {leadForms.map((item) => (
                      <li key={`${item.kind}-${item.id}`}>
                        <button
                          type="button"
                          disabled={!onOpenLeadForm && !item.hasPdf}
                          onClick={(e) => openFormActionsMenu(item, e)}
                          className="lead-detail-deal-card lead-detail-list-card disabled:opacity-60 disabled:pointer-events-none"
                        >
                          <ClipboardList className="h-4 w-4 shrink-0 opacity-50" />
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium truncate">{item.templateName || 'Form'}</div>
                            <div className="text-[11px] text-white/45 flex gap-2 flex-wrap items-center mt-0.5">
                              <span>{leadFormStatusLabel(item.status)}</span>
                              {item.at && (
                                <span>{new Date(item.at).toLocaleDateString()}</span>
                              )}
                            </div>
                          </div>
                          <ChevronRight className="h-4 w-4 opacity-40 shrink-0" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="lead-detail-section">
                <LeadDetailSectionTitle>Notes</LeadDetailSectionTitle>
                <textarea
                  value={notes}
                  onChange={(e) => { setNotes(e.target.value); setNotesDirty(true) }}
                  onBlur={saveNotes}
                  rows={4}
                  className="lead-detail-field w-full text-sm px-3 py-2 resize-none"
                  placeholder="Lead notes…"
                />
              </section>

              <section className="lead-detail-section">
                <LeadDetailSectionTitle>Activity</LeadDetailSectionTitle>
                {activities.length === 0 ? (
                  <p className="text-xs text-white/40">No activity yet. Calls, texts, and emails will appear here.</p>
                ) : (
                  <div
                    ref={activityFeedRef}
                    className="overflow-y-auto scrollbar-hide pr-1"
                    style={activityFeedMaxHeight != null ? { maxHeight: activityFeedMaxHeight } : undefined}
                  >
                  <ul className="space-y-2">
                    {activities.map((entry) => {
                      const Icon = ACTIVITY_ICONS[entry.type] || StickyNote
                      const actorLabel = displayActivityActorLabel(entry, {
                        teams,
                        currentUserId: currentUser?.uid || currentUserId,
                      })
                      const when = formatActivityWhen(entry.at)
                      return (
                        <li
                          key={entry.id}
                          data-activity-item
                          className="lead-detail-activity-item flex items-start gap-2.5 py-2.5"
                        >
                          <Icon className="h-3.5 w-3.5 mt-0.5 opacity-50 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm leading-snug break-words">{entry.summary}</p>
                            <p className="text-[10px] text-white/40 mt-0.5">
                              {[when, actorLabel ? `by ${actorLabel}` : null].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      </DialogContent>

      <FilePreviewOverlay
        open={previewFileIndex != null}
        onClose={() => setPreviewFileIndex(null)}
        items={leadFilePreviewItems}
        initialIndex={previewFileIndex ?? 0}
      />

      <Dialog
        open={!!previewFormSubmission?.pdfKey}
        modal={false}
        onOpenChange={(open) => { if (!open) setPreviewFormSubmission(null) }}
      >
        <DialogContent
          className="map-panel forms-panel form-fill-panel fullscreen-panel flex flex-col min-h-0 overflow-hidden p-0 max-md:w-full max-md:max-w-none"
          showCloseButton={false}
          topLayer
          hideOverlay
          suppressBackdrop
          panelDockSlot={panelDockSlot}
        >
          <DialogHeader className="sr-only">
            <DialogTitle>Completed form</DialogTitle>
            <DialogDescription>View completed form PDF</DialogDescription>
          </DialogHeader>
          {previewFormSubmission?.pdfKey ? (
            <FormCompletedView
              title={previewFormSubmission.templateName || 'Completed form'}
              fileName={`${previewFormSubmission.templateName || 'Form'}-completed.pdf`}
              pdfKey={previewFormSubmission.pdfKey}
              submissionId={previewFormSubmission.submissionId || previewFormSubmission.id}
              canDelete={canMutateLeadForms}
              onBack={() => setPreviewFormSubmission(null)}
              onDeleted={() => {
                const removed = previewFormSubmission
                setPreviewFormSubmission(null)
                removeLeadFormFromList(removed)
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <OptionsMenuDropdown
        open={!!formActionsItem}
        onClose={closeFormActionsMenu}
        triggerRef={formActionsMenuTriggerRef}
        menuWidth={MENU_WIDTH}
        dataAttr="data-lead-form-actions-menu"
      >
        <OptionsMenuItem onClick={handleFormActionView}>
          <Eye className="h-4 w-4 shrink-0" />
          View
        </OptionsMenuItem>
        <OptionsMenuItem
          disabled={formActionBusy}
          onClick={handleFormActionDownload}
        >
          <Download className="h-4 w-4 shrink-0" />
          Download
        </OptionsMenuItem>
        <OptionsMenuItem
          destructive
          disabled={formActionBusy || !canMutateLeadForms}
          className="list-panel-delete-btn rounded-b-xl pb-2 hover:bg-red-600/80"
          onClick={handleFormActionDelete}
        >
          <Trash2 className="h-4 w-4 shrink-0" />
          Delete
        </OptionsMenuItem>
      </OptionsMenuDropdown>

      <OptionsMenuDropdown
        open={createMenuOpen}
        onClose={closeCreateMenu}
        triggerRef={createMenuTriggerRef}
        menuWidth={MENU_WIDTH}
        dataAttr="data-lead-create-menu"
      >
        <OptionsMenuItem onClick={() => {
          closeCreateMenu()
          setTaskCreateRequestKey((key) => key + 1)
        }}>
          <ListTodo className="h-4 w-4 shrink-0" />
          Task
        </OptionsMenuItem>
        {canCreateDeal && (
          <OptionsMenuItem onClick={() => { closeCreateMenu(); onCreateDeal({ leadId: lead.id }) }}>
            <Briefcase className="h-4 w-4 shrink-0" />
            Deal
          </OptionsMenuItem>
        )}
        {canCreateReport && (
          <OptionsMenuItem onClick={() => {
            closeCreateMenu()
            invalidateCachedLeadReports(lead.id)
            onCreatePhotoReport(lead.id)
          }}>
            <FileText className="h-4 w-4 shrink-0" />
            Report
          </OptionsMenuItem>
        )}
        {canCreateForm && (
          <OptionsMenuItem onClick={() => {
            closeCreateMenu()
            invalidateCachedLeadForms(lead.id)
            onCreateLeadForm(lead)
          }}>
            <ClipboardList className="h-4 w-4 shrink-0" />
            Form
          </OptionsMenuItem>
        )}
      </OptionsMenuDropdown>

      {showLeadOptionsMenu && (
      <OptionsMenuDropdown
        open={menuOpen}
        onClose={closeMenu}
        triggerRef={menuTriggerRef}
        menuWidth={MENU_WIDTH}
        dataAttr="data-lead-details-menu"
      >
        {canShareLead && (
          <OptionsMenuItem onClick={() => { closeMenu(); setShareOpen(true) }}>
            <Share2 className="h-4 w-4 shrink-0" />
            Share lead
          </OptionsMenuItem>
        )}
        {canExternalShareLead && (
          <OptionsMenuItem onClick={() => { closeMenu(); setExternalShareOpen(true) }}>
            <MessageSquare className="h-4 w-4 shrink-0" />
            Share via text/email
          </OptionsMenuItem>
        )}
        {canDeleteLead && (
          <OptionsMenuItem
            destructive
            className="list-panel-delete-btn rounded-b-xl pb-2 hover:bg-red-600/80"
            onClick={() => { closeMenu(); handleDelete() }}
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            Delete lead
          </OptionsMenuItem>
        )}
      </OptionsMenuDropdown>
      )}

    </Dialog>

      <ShareResourceDialog
        open={shareOpen}
        onOpenChange={(open) => { if (!open) setShareOpen(false) }}
        title="Share lead"
        team={activeTeam}
        showTeamPicker={Boolean(activeTeam)}
        shareState={localShareState ?? { visibility: VISIBILITY.PRIVATE, sharedMemberUids: [] }}
        onShareStateChange={handleShareChange}
        allowExternalSharing={teamMembership?.allowExternalSharing === true}
        topLayer
        nestedOverlay
      />

      <SendResourceShareDialog
        open={externalShareOpen}
        onClose={() => setExternalShareOpen(false)}
        type="lead"
        lead={lead}
      />

      <DirectionsProviderDialog
        open={!!directionsTarget}
        onOpenChange={handleDirectionsProviderOpenChange}
        lat={directionsTarget?.lat}
        lng={directionsTarget?.lng}
        nestedOverlay
      />
    </>
  )
}

export default LeadDetails
