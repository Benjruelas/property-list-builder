import { useState } from 'react'
import { Eye } from 'lucide-react'
import { prepareClientPreviewTab, closeClientPreviewTab, openClientPreviewUrl } from '@/utils/clientPreview'
import { ensureReportShareLink, nativeReportViewToken } from '@/utils/photoReports'
import { ensureQuoteShareLink, nativeQuoteViewToken } from '@/utils/quotes'
import { NativePublicReportOverlay } from './reports/NativePublicReportOverlay'
import { NativePublicQuoteOverlay } from './quotes/NativePublicQuoteOverlay'
import { showToast } from './ui/toast'
import { PanelActionButton } from './ui/panel-action-button'

/**
 * Branded "View as client" link for quote/report detail panels.
 * Fetches the public URL on click so failed previews do not spam the console on open.
 */
export function ViewAsClientButton({
  getToken,
  type,
  entityId,
  disabled = false,
}) {
  const [loading, setLoading] = useState(false)
  const [nativeViewToken, setNativeViewToken] = useState(null)

  const handleClick = async () => {
    if (disabled || loading || !entityId) return
    const previewWindow = prepareClientPreviewTab()
    if (!previewWindow) {
      showToast('Allow popups to open the client preview', 'error')
      return
    }
    setLoading(true)
    try {
      const url = type === 'report'
        ? await ensureReportShareLink(getToken, entityId)
        : await ensureQuoteShareLink(getToken, entityId)
      const overlayToken = type === 'report'
        ? nativeReportViewToken(url)
        : nativeQuoteViewToken(url)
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
      setLoading(false)
    }
  }

  return (
    <>
      <PanelActionButton disabled={disabled || loading || !entityId} onClick={handleClick}>
        <Eye className="h-4 w-4 shrink-0" />
        View as client
      </PanelActionButton>
      {type === 'report' ? (
        <NativePublicReportOverlay
          token={nativeViewToken}
          onClose={() => setNativeViewToken(null)}
        />
      ) : (
        <NativePublicQuoteOverlay
          token={nativeViewToken}
          onClose={() => setNativeViewToken(null)}
        />
      )}
    </>
  )
}
