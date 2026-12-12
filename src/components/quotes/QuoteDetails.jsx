import { useState } from 'react'
import { Send, Pencil, Trash2, ExternalLink, Eye } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogDescription } from '../ui/dialog'
import { PanelHeader } from '../ui/panel-header'
import { QuoteStatusBadge } from './QuoteStatusBadge'
import { QuoteLineItemsEditor } from './QuoteLineItemsEditor'
import { formatQuoteMoney, formatQuoteNumber, isQuoteEditable } from '@/utils/quoteMath'
import { displayLeadName } from '@/utils/leads'
import { showConfirm } from '../ui/confirm-dialog'
import { QuoteBrandHeader } from './QuoteBrandHeader'
import { GoogleReviewsBlock } from '../shared/GoogleReviewsBlock'
import {
  getTeamEmailBranding,
  getTeamForMembership,
  getSenderDisplayName,
  getGoogleReviewsFromProfile,
} from '@/utils/profile'
import { useAuth } from '@/contexts/AuthContext'
import { handleChildPanelDismiss } from '../ui/panelDialogUtils'
import {
  prepareClientPreviewTab,
  closeClientPreviewTab,
  openClientPreviewUrl,
} from '@/utils/clientPreview'
import { ensureQuoteShareLink, nativeQuoteViewToken, buildQuoteRecipientActivity, revokeQuoteLink } from '@/utils/quotes'
import { confirmBusinessProfileBeforeShare } from '@/utils/quoteProfileWarning'
import { NativePublicQuoteOverlay } from './NativePublicQuoteOverlay'
import { showToast } from '../ui/toast'
import { cn } from '@/lib/utils'

function QuoteActionTile({ icon: Icon, label, onClick, disabled, danger = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      className={cn(
        'report-detail-action-tile',
        danger && 'report-detail-action-tile--danger',
        disabled && 'opacity-40',
      )}
    >
      <Icon className="report-detail-action-icon" aria-hidden />
      <span className="report-detail-action-label">{label}</span>
    </button>
  )
}

function formatDateTime(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString()
  } catch {
    return '—'
  }
}

function ActivityRow({ label, value, extra, highlight = false }) {
  if (!value) return null
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className={cn('text-sm', highlight ? 'font-medium' : 'opacity-80')}>{label}</p>
        {extra ? <p className="text-xs opacity-50 mt-0.5">{extra}</p> : null}
      </div>
      <p className="text-sm shrink-0 text-right opacity-90">
        {formatDateTime(value)}
      </p>
    </div>
  )
}

export function QuoteDetails({
  quote,
  open,
  onClose,
  onEdit,
  onSend,
  onDelete,
  onOpenDeal,
  leads = [],
  canSeeDealAmounts = true,
  teams = [],
  teamMembership = null,
  getToken,
}) {
  const { getToken: authGetToken, currentUser } = useAuth()
  const resolveToken = getToken || authGetToken
  const [previewLoading, setPreviewLoading] = useState(false)
  const [nativeViewToken, setNativeViewToken] = useState(null)
  if (!quote) return null

  const team = getTeamForMembership(teams, teamMembership)
  const teamBranding = getTeamEmailBranding(team)
  const googleReviews = getGoogleReviewsFromProfile(team)
  const senderName = quote.lastSentByName || quote.createdByName
    || (quote.ownerId === currentUser?.uid ? getSenderDisplayName(currentUser) : '')
    || (quote.ownerEmail || '').split('@')[0]
    || ''
  const senderEmail = quote.lastSentByEmail || quote.ownerEmail || teamBranding.companyEmail || currentUser?.email || ''

  const activity = buildQuoteRecipientActivity(quote)
  const acceptedOptionalIds = quote.clientResponse?.selectedOptionalIds || []
  const displayTotal = quote.acceptedTotal ?? quote.total
  const lead = quote.leadId ? leads.find((l) => l.id === quote.leadId) : null
  const leadName = lead ? displayLeadName(lead) : (quote.clientName || null)
  const quoteNumber = formatQuoteNumber(quote)
  const isLocked = !isQuoteEditable(quote.status)
  const canEditQuote = isQuoteEditable(quote.status)
  const canSendQuote = quote.status !== 'paid'
  const showOpenDeal = Boolean(quote.dealId && onOpenDeal)
  const actionCount = 4 + (showOpenDeal ? 1 : 0)

  const handleViewAsClient = async () => {
    if (previewLoading || !quote.id) return
    if (!await confirmBusinessProfileBeforeShare()) return
    const previewWindow = prepareClientPreviewTab()
    if (!previewWindow) {
      showToast('Allow popups to open the client preview', 'error')
      return
    }
    setPreviewLoading(true)
    try {
      const url = await ensureQuoteShareLink(resolveToken, quote.id, quote.publicToken)
      const overlayToken = nativeQuoteViewToken(url)
      if (overlayToken) {
        closeClientPreviewTab(previewWindow)
        setNativeViewToken(overlayToken)
        return
      }
      if (!await openClientPreviewUrl(url, previewWindow)) {
        closeClientPreviewTab(previewWindow)
        showToast('Could not open client preview tab', 'error')
      }
    } catch (e) {
      closeClientPreviewTab(previewWindow)
      showToast(e.message || 'Could not load client preview link', 'error')
    } finally {
      setPreviewLoading(false)
    }
  }

  const handleRevokeLink = async () => {
    const ok = await showConfirm({
      title: 'Revoke client link?',
      message: 'The current link will stop working. Send the quote again to create a new one.',
      confirmLabel: 'Revoke',
      destructive: true,
    })
    if (!ok) return
    try {
      await revokeQuoteLink(resolveToken, quote.id)
      showToast('Client link revoked', 'success')
    } catch (e) {
      showToast(e.message || 'Could not revoke the link', 'error')
    }
  }

  const handleDelete = async () => {
    const ok = await showConfirm({
      title: 'Delete quote?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (ok) onDelete?.(quote)
  }

  return (
    <>
    <Dialog
      open={open}
      onOpenChange={(o) => handleChildPanelDismiss(o, onClose, {
        wasOpen: open,
        hasNestedOverlay: Boolean(nativeViewToken),
      })}
    >
      <DialogContent
        className="map-panel list-panel quotes-panel quote-details-panel fullscreen-panel flex flex-col min-h-0 overflow-hidden p-0 max-md:w-full max-md:max-w-none w-[min(96vw,32rem)] max-w-lg"
        showCloseButton={false}
        detailFocusOverlay
        nestedOverlay
        topLayer
      >
        <DialogHeader
          className="flex-shrink-0 px-4 pb-3 border-b border-white/20 text-left"
          style={{ paddingTop: 'calc(1.25rem + env(safe-area-inset-top, 0px))' }}
        >
          <DialogDescription className="sr-only">Quote details</DialogDescription>
          <PanelHeader onBack={onClose} title={quote.title || 'Quote'}>
            <QuoteStatusBadge status={quote.status} />
          </PanelHeader>
        </DialogHeader>

        <div className="flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto scrollbar-hide overscroll-contain px-4 py-4 space-y-4">
          <QuoteBrandHeader
            variant="panel"
            businessName={teamBranding.businessName}
            logoBase64={teamBranding.logoBase64}
            senderName={senderName}
            senderEmail={senderEmail}
          />

          <GoogleReviewsBlock googleReviews={googleReviews} />

          <div className="text-sm space-y-1 opacity-90">
            {quoteNumber ? <p><span className="opacity-60">Quote</span> {quoteNumber}</p> : null}
            {leadName && <p><span className="opacity-60">Lead:</span> {leadName}</p>}
            {quote.validUntil && <p><span className="opacity-60">Valid until:</span> {quote.validUntil.slice(0, 10)}</p>}
          </div>

          <QuoteLineItemsEditor
            lineItems={quote.lineItems || []}
            taxRate={quote.taxRate || 0}
            readOnly
            locked={isLocked}
            showProfit={canSeeDealAmounts}
            showAmounts={canSeeDealAmounts}
            discountAmount={quote.discountAmount || 0}
            discountPercent={quote.discountPercent || 0}
            selectedOptionalIds={
              quote.status === 'accepted' || quote.status === 'paid'
                ? acceptedOptionalIds
                : null
            }
          />

          {(quote.status === 'accepted' || quote.status === 'paid') && acceptedOptionalIds.length > 0 && canSeeDealAmounts && (
            <p className="text-xs opacity-60">Client selected {acceptedOptionalIds.length} optional add-on(s). Accepted total: {formatQuoteMoney(displayTotal)}</p>
          )}

          {quote.notes && (
            <div>
              <h3 className="text-xs uppercase tracking-wide opacity-60 mb-1">Internal notes</h3>
              <p className="text-sm whitespace-pre-wrap opacity-90">{quote.notes}</p>
            </div>
          )}

          {quote.terms && (
            <div>
              <h3 className="text-xs uppercase tracking-wide opacity-60 mb-1">Terms</h3>
              <p className="text-sm whitespace-pre-wrap opacity-90">{quote.terms}</p>
            </div>
          )}

          {(activity.sentAt
            || activity.openedAt
            || activity.acceptedAt
            || activity.declinedAt
            || activity.editsRequestedAt
            || activity.paidAt) ? (
            <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3 space-y-2.5">
              <h3 className="text-xs uppercase tracking-wide opacity-60">Recipient activity</h3>
              <ActivityRow label="Sent" value={activity.sentAt} />
              <ActivityRow
                label="Opened"
                value={activity.openedAt}
                extra={activity.viewCount > 0
                  ? `${activity.viewCount} view${activity.viewCount === 1 ? '' : 's'}${
                    activity.lastOpenedAt && activity.lastOpenedAt !== activity.openedAt
                      ? ` · last ${formatDateTime(activity.lastOpenedAt)}`
                      : ''
                  }`
                  : null}
                highlight
              />
              <ActivityRow
                label="Accepted"
                value={activity.acceptedAt}
                extra={[
                  canSeeDealAmounts ? formatQuoteMoney(displayTotal) : null,
                  activity.consentAcceptedAt
                    ? `Terms accepted ${formatDateTime(activity.consentAcceptedAt)}`
                    : null,
                ].filter(Boolean).join(' · ') || null}
                highlight
              />
              <ActivityRow
                label="Declined"
                value={activity.declinedAt}
                extra={activity.responseMessage || null}
                highlight
              />
              <ActivityRow
                label="Requested edits"
                value={activity.editsRequestedAt}
                extra={activity.responseMessage || null}
                highlight
              />
              <ActivityRow
                label="Paid"
                value={activity.paidAt}
                extra={canSeeDealAmounts ? formatQuoteMoney(displayTotal) : null}
                highlight
              />
            </div>
          ) : null}
        </div>

        <div
          className="report-detail-footer flex-shrink-0"
          style={{ paddingBottom: 'calc(0.85rem + env(safe-area-inset-bottom, 0px))' }}
        >
          <div
            className="report-detail-actions-row"
            role="toolbar"
            aria-label="Quote actions"
            style={{ gridTemplateColumns: `repeat(${actionCount}, minmax(0, 1fr))` }}
          >
            <QuoteActionTile
              icon={Send}
              label="Send"
              onClick={() => onSend?.(quote)}
              disabled={!canSendQuote}
            />
            <QuoteActionTile
              icon={Eye}
              label={previewLoading ? 'Opening…' : 'View'}
              onClick={handleViewAsClient}
              disabled={previewLoading}
            />
            <QuoteActionTile
              icon={Pencil}
              label="Edit"
              onClick={() => onEdit?.(quote)}
              disabled={!canEditQuote}
            />
            {showOpenDeal && (
              <QuoteActionTile
                icon={ExternalLink}
                label="Deal"
                onClick={() => onOpenDeal(quote)}
              />
            )}
            <QuoteActionTile
              icon={Trash2}
              label="Delete"
              danger
              onClick={handleDelete}
            />
          </div>
          {quote.publicToken ? (
            <button type="button" className="mt-2 w-full text-sm text-white/70 underline" onClick={handleRevokeLink}>
              Revoke client link
            </button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
      <NativePublicQuoteOverlay
        token={nativeViewToken}
        onClose={() => setNativeViewToken(null)}
      />
    </>
  )
}
