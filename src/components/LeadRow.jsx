import { Briefcase } from 'lucide-react'
import {
  displayLeadName,
  formatLeadAddress,
  getLeadStatus,
  getLeadStatusMeta,
  lastContactedAt,
  formatLastContacted,
} from '@/utils/leads'
import { LeadSharingIcon } from './ResourceSharePicker'
import { isLeadOwnedByCurrentUser } from '@/utils/leadOwner'
import { EntityTagPills } from './tags/EntityTagPills'
import { CRM_LIST_ROW_STATUS_BADGE_CLASS } from './crm/crmListBadgeStyles'
import { CrmPhoneCell, CrmEmailCell } from './crm/CrmTableCells'
import { cn } from '@/lib/utils'
import { formatPhoneDisplay } from '@/utils/phoneFormat'
import { getLeadPhones, getLeadEmails } from '@/utils/leadContact'

export const LEAD_LIST_ROW_CLASS =
  'map-panel-list-item leads-panel-list-item crm-lead-row flex flex-col px-3.5 py-3 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] active:scale-[0.98] transition-all cursor-pointer'

function LeadStatusBadge({ statusMeta, className }) {
  return (
    <span className={cn(CRM_LIST_ROW_STATUS_BADGE_CLASS, statusMeta.color, className)}>
      {statusMeta.label}
    </span>
  )
}

export function LeadRow({
  lead,
  dealCount = 0,
  onClick,
  className,
  tagRegistry,
  leadStatuses = [],
  currentUser = null,
  currentUserId = null,
}) {
  const name = displayLeadName(lead)
  const address = formatLeadAddress(lead) || 'No address'
  const statusId = getLeadStatus(lead, dealCount, leadStatuses)
  const statusMeta = getLeadStatusMeta(statusId, leadStatuses)
  const lastContact = formatLastContacted(lastContactedAt(lead))
  const phones = getLeadPhones(lead)
  const emails = getLeadEmails(lead)
  const viewer = currentUser || (currentUserId ? { uid: currentUserId } : null)
  const collaboratorHint = viewer ? !isLeadOwnedByCurrentUser(lead, viewer) : false

  return (
    <div
      className={cn(LEAD_LIST_ROW_CLASS, className)}
      onMouseDown={(e) => {
        if (e.button === 0) e.preventDefault()
      }}
      onClick={() => onClick?.(lead)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onClick?.(lead)}
    >
      {/* Mobile — open list row */}
      <div className="crm-lead-mobile md:hidden min-w-0">
        <div className="crm-lead-mobile-main">
          <div className="crm-lead-mobile-copy min-w-0">
            <div className="crm-lead-name-row">
              <div className="crm-lead-name">{name}</div>
              <LeadSharingIcon resource={lead} collaboratorHint={collaboratorHint} />
            </div>
            <div className="crm-lead-meta-row">
              <span className={cn('crm-lead-status-text', statusMeta.color)}>{statusMeta.label}</span>
              <span className="crm-lead-meta-sep" aria-hidden>·</span>
              <span className="crm-lead-when">{lastContact || 'Never contacted'}</span>
              {dealCount > 0 && (
                <span className="crm-lead-deals">
                  <Briefcase className="h-3 w-3 opacity-60" />
                  {dealCount}
                </span>
              )}
            </div>
            <div className="crm-lead-address" title={address !== 'No address' ? address : undefined}>
              {address}
            </div>
            <div className="crm-lead-contact">
              {phones[0] ? (
                <span>
                  {formatPhoneDisplay(phones[0])}
                  {phones.length > 1 ? ` +${phones.length - 1}` : ''}
                </span>
              ) : emails[0] ? (
                <span>
                  {emails[0]}
                  {emails.length > 1 ? ` +${emails.length - 1}` : ''}
                </span>
              ) : (
                <span className="crm-lead-contact-empty">No contact info</span>
              )}
            </div>
          </div>
        </div>
        <EntityTagPills entity={lead} tagRegistry={tagRegistry} type="leads" />
      </div>

      {/* Desktop — table columns */}
      <div className="hidden md:contents">
        <div className="crm-col-lead min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="panel-item-title crm-lead-name truncate">{name}</div>
            <LeadSharingIcon resource={lead} collaboratorHint={collaboratorHint} />
          </div>
        </div>

        <div className="crm-col-tags min-w-0">
          <EntityTagPills entity={lead} tagRegistry={tagRegistry} type="leads" />
        </div>

        <div className="crm-col-status min-w-0">
          <LeadStatusBadge statusMeta={statusMeta} />
        </div>

        <div className="crm-col-property min-w-0 truncate panel-item-body opacity-60" title={address !== 'No address' ? address : undefined}>
          {address}
        </div>

        <CrmPhoneCell phones={phones} />
        <CrmEmailCell emails={emails} />

        <div className="crm-col-meta min-w-0 space-y-0.5">
          {lastContact ? (
            <div>{lastContact}</div>
          ) : (
            <div className="opacity-40">Never contacted</div>
          )}
          {dealCount > 0 && (
            <div className="inline-flex items-center gap-1">
              <Briefcase className="h-3 w-3 shrink-0 opacity-60" />
              {dealCount} deal{dealCount !== 1 ? 's' : ''}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
