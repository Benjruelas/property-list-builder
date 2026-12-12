import { createPortal } from 'react-dom'
import { PublicReportPage } from './PublicReportPage'
import { getModalPortalContainer } from '@/utils/modalPortal'

export function NativePublicReportOverlay({ token, onClose }) {
  if (!token) return null
  const host = getModalPortalContainer()
  if (!host) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[10080] bg-gray-100"
      data-native-public-report=""
      data-ui-theme="light"
      style={{ pointerEvents: 'auto' }}
    >
      <PublicReportPage token={token} onClose={onClose} />
    </div>,
    host,
  )
}
