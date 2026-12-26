import { createPortal } from 'react-dom'
import { PublicQuotePage } from './PublicQuotePage'
import { getModalPortalContainer } from '@/utils/modalPortal'

export function NativePublicQuoteOverlay({ token, onClose }) {
  if (!token) return null
  const host = getModalPortalContainer()
  if (!host) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[10080] bg-gray-100"
      data-native-public-quote=""
      data-ui-theme="light"
      style={{ pointerEvents: 'auto' }}
    >
      <PublicQuotePage token={token} onClose={onClose} />
    </div>,
    host,
  )
}
