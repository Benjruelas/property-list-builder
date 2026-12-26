import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Loader2, X } from 'lucide-react'
import { fetchPublicReport } from '../../utils/photoReports'
import { resolveApiUrl } from '@/utils/apiBase'
import { PublicFormBrandBar } from '../forms/PublicFormBrand'
import { PublicPdfDownload } from '../shared/PublicPdfDownload'
import { QuoteBrandHeader } from '../quotes/QuoteBrandHeader'
import { GoogleReviewsBlock } from '../shared/GoogleReviewsBlock'
import { cn } from '@/lib/utils'
import { PublicOwnerPreviewBackBar } from '../shared/PublicOwnerPreviewBackBar'
import { shouldShowOwnerPreviewBack } from '@/utils/clientPreview'
import { preparePublicDocumentShell, restoreAppDocumentShell } from '@/utils/publicDocumentShell'
import { FilePreviewOverlay } from '../ui/FilePreviewOverlay'
import { LegalFooterLinks } from '../legal/LegalFooterLinks'
import { AppLoadingScreen } from '../AppLoadingScreen'
import { APP_LOADING_MESSAGES } from '@/config/appLoadingMessages'

const EMPTY_SECTIONS = []

function resolvePhotoUrl(url) {
  return resolveApiUrl(url)
}

function buildGalleryItems(sections = []) {
  const items = []
  sections.forEach((sec) => {
    (sec.photos || []).forEach((photo) => {
      const index = items.length
      items.push({
        id: photo.id,
        name: photo.caption?.trim() || sec.subtitle?.trim() || `Photo ${index + 1}`,
        caption: photo.caption || '',
        contentType: 'image/jpeg',
        loadBlob: async () => {
          const res = await fetch(resolvePhotoUrl(photo.imageUrl))
          if (!res.ok) throw new Error('Could not load photo')
          return res.blob()
        },
      })
    })
  })
  return items
}

function buildPhotoIndexMap(sections = []) {
  const map = new Map()
  let index = 0
  sections.forEach((sec) => {
    (sec.photos || []).forEach((photo) => {
      map.set(photo.id, index)
      index += 1
    })
  })
  return map
}

function EmbeddedReportBar({ onClose, branding }) {
  const company = String(branding?.businessName || '').trim()
  const logo = branding?.logoBase64
  return (
    <div className="public-report-app-bar">
      <button
        type="button"
        onClick={onClose}
        className="public-report-app-bar__close"
      >
        <X className="h-4 w-4" aria-hidden />
        Close
      </button>
      {logo || company ? (
        <div className="public-report-app-bar__brand">
          {logo ? <img src={logo} alt="" className="public-report-app-bar__logo" /> : null}
          {company ? <span className="public-report-app-bar__name">{company}</span> : null}
        </div>
      ) : (
        <img src="/emblem-blue.png" alt="" className="public-report-app-bar__mark" />
      )}
    </div>
  )
}

export function PublicReportPage({ token, onClose }) {
  const embedded = Boolean(onClose)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [data, setData] = useState(null)
  const [previewIndex, setPreviewIndex] = useState(null)
  const showOwnerBack = !embedded && shouldShowOwnerPreviewBack({ preview: data?.preview })

  const sections = data?.report?.sections || EMPTY_SECTIONS
  const galleryItems = useMemo(() => buildGalleryItems(sections), [sections])
  const photoIndexMap = useMemo(() => buildPhotoIndexMap(sections), [sections])

  useEffect(() => {
    if (embedded) {
      restoreAppDocumentShell()
      return () => restoreAppDocumentShell()
    }
    preparePublicDocumentShell()
    return undefined
  }, [embedded])

  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    setLoading(true)
    setError(null)
    ;(async () => {
      try {
        const d = await fetchPublicReport(token)
        if (!cancelled) setData(d)
      } catch (e) {
        if (!cancelled) setError(e.message || 'Unable to load report')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [token])

  const pageClass = cn(
    'public-form-page flex flex-col h-[100dvh] overflow-hidden bg-gray-100 text-gray-900',
    embedded && 'public-form-page--embedded',
  )
  const branding = data?.branding
  const report = data?.report
  const lead = data?.lead

  const brandChrome = embedded ? null : branding ? (
    <QuoteBrandHeader
      variant="public"
      className="quote-brand-header--page quote-brand-header--wide"
      businessName={branding.businessName}
      logoBase64={branding.logoBase64}
      senderName={branding.senderName}
      senderEmail={branding.senderEmail}
    />
  ) : (
    <PublicFormBrandBar className="public-form-brand-bar--page" />
  )

  const closeBar = embedded ? (
    <EmbeddedReportBar onClose={onClose} branding={branding} />
  ) : null

  let body = null
  if (loading && !data) {
    body = (
      <div className={pageClass}>
        {closeBar}
        <div className="flex flex-1 items-center justify-center" role="status" aria-live="polite">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" aria-hidden />
          <span className="sr-only">Loading report</span>
        </div>
      </div>
    )
  } else if (error && !data) {
    body = (
      <div className={pageClass}>
        {closeBar}
        {!embedded ? <PublicFormBrandBar className="public-form-brand-bar--page" /> : null}
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <AlertCircle className="h-10 w-10 text-red-500 mb-3" />
          <h1 className="text-lg font-semibold mb-2">Report unavailable</h1>
          <p className="text-sm text-gray-600 max-w-md">{error}</p>
        </div>
      </div>
    )
  } else {
    body = (
      <div className={pageClass}>
        {closeBar}
        {showOwnerBack ? <PublicOwnerPreviewBackBar /> : null}
        {brandChrome}
        <div className={cn(
          'flex-1 min-h-0 overflow-y-auto px-4 max-w-2xl mx-auto w-full',
          embedded ? 'pt-3 pb-5' : 'py-6',
        )}>
          {!embedded && data?.preview && (
            <div
              className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950"
              role="status"
            >
              Preview only — this is how your client will see the report.
            </div>
          )}
          <header className={embedded ? 'mb-3' : 'mb-6'}>
            <h1 className={cn('font-bold text-gray-900', embedded ? 'text-xl' : 'text-2xl')}>{report?.title || 'Photo Report'}</h1>
            {lead?.name && (
              <p className="text-sm text-gray-500 mt-1">Prepared for {lead.name}</p>
            )}
            {lead?.address && (
              <p className="text-sm text-gray-500 mt-0.5">{lead.address}</p>
            )}
            {data?.message ? (
              <p className="mt-3 text-sm text-gray-700 bg-white rounded-lg p-3 border border-gray-200 whitespace-pre-wrap">
                {data.message}
              </p>
            ) : null}
          </header>

          {sections.map((sec, i) => (
            <section
              key={sec.id || i}
              className="public-report-section mb-6 bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm"
            >
              <div className="px-5 pt-5 pb-3">
                {sec.subtitle ? (
                  <h2 className="text-lg font-semibold text-gray-900">{sec.subtitle}</h2>
                ) : null}
                {sec.description ? (
                  <p className="text-sm text-gray-600 mt-2 whitespace-pre-wrap">{sec.description}</p>
                ) : null}
              </div>
              {sec.photos?.length > 0 ? (
                <div className="public-report-photo-grid px-5 pb-5 grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {sec.photos.map((photo) => (
                    <button
                      key={photo.id}
                      type="button"
                      className="public-report-photo-tile relative aspect-square rounded-lg overflow-hidden border border-gray-200 bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      onClick={() => setPreviewIndex(photoIndexMap.get(photo.id) ?? 0)}
                    >
                      <img
                        src={resolvePhotoUrl(photo.thumbUrl || photo.imageUrl)}
                        alt={photo.caption || 'Report photo'}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="px-5 pb-5 text-xs text-gray-400">No photos in this section</p>
              )}
            </section>
          ))}

          <GoogleReviewsBlock googleReviews={branding?.googleReviews} className="mb-6" />

          <PublicPdfDownload
            url={data?.pdfDownloadUrl}
            fileName={`${report?.title || 'Photo Report'}.pdf`}
          />

          <LegalFooterLinks className="mt-8 pb-6" />
        </div>

        <FilePreviewOverlay
          open={previewIndex != null}
          initialIndex={previewIndex ?? 0}
          items={galleryItems}
          readOnly
          onClose={() => setPreviewIndex(null)}
        />
      </div>
    )
  }

  // Keep AppLoadingScreen mounted and toggle `active` — unmounting it while it
  // owns #initial-loader leaves the looping splash stuck over the report.
  return (
    <>
      {embedded ? null : (
        <AppLoadingScreen active={loading} holdWhileActive message={APP_LOADING_MESSAGES.report} />
      )}
      {body}
    </>
  )
}
