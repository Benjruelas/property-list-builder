import { missingQuoteProfileFields } from '../../shared/complianceNotices.js'
import { showConfirm } from '../components/ui/confirm-dialog'
import { getSettings } from './settings'

export async function confirmBusinessProfileBeforeShare() {
  const missing = missingQuoteProfileFields(getSettings()?.businessProfile)
  if (!missing.length) return true
  return showConfirm({
    title: 'Complete your business profile',
    message: `The client quote needs your ${missing.join(', ')} on the cancellation notice and the page header. Add them in Settings, or share the link with those fields blank.`,
    confirmLabel: 'Share anyway',
  })
}
