import { useEffect, useState, useMemo, useRef } from 'react'
import { CheckCircle2, AlertCircle, CreditCard, X } from 'lucide-react'
import { fetchPublicQuote, respondToPublicQuote, createQuoteCheckout } from '../../utils/quotes'
import { useAuth } from '@/contexts/AuthContext'
import { computeQuoteTotals, formatQuoteMoney, lineForPublicTotals } from '../../utils/quoteMath'
import { PublicFormBrandBar } from '../forms/PublicFormBrand'
import { PublicPdfDownload } from '../shared/PublicPdfDownload'
import { QuoteBrandHeader } from './QuoteBrandHeader'
import { QuoteCheckToggle } from './QuoteCheckToggle'
import { GoogleReviewsBlock } from '../shared/GoogleReviewsBlock'
import { cn } from '@/lib/utils'
import { PublicOwnerPreviewBackBar } from '../shared/PublicOwnerPreviewBackBar'
import { shouldShowOwnerPreviewBack } from '@/utils/clientPreview'
import { preparePublicDocumentShell, restoreAppDocumentShell } from '@/utils/publicDocumentShell'
import { PublicDocumentLoading } from '../shared/PublicDocumentLoading'
import { LegalConsentCheckbox } from '../legal/LegalConsentCheckbox'
import { LegalFooterLinks } from '../legal/LegalFooterLinks'
import { buildLegalConsentPayload } from '../../legal/legalMeta'
function friendlyNetworkError(error, fallback) {
  const msg = String(error?.message || '')
  if (/failed to fetch|load failed|networkerror|network error/i.test(msg)) {
    return 'You appear to be offline. Check your connection and try again.'
  }
  return msg || fallback
}
import { showToast } from '../ui/toast'
import { normalizeSignerName, SIGNER_NAME_ERROR } from '../../../shared/signerName.js'

function EmbeddedQuoteBar({ onClose, branding }) {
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

export function PublicQuotePage({ token, onClose }) {
  const { getToken } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [data, setData] = useState(null)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [selectedOptionalIds, setSelectedOptionalIds] = useState([])
  const [legalAccepted, setLegalAccepted] = useState(false)
  const [signerName, setSignerName] = useState('')
  const [nameError, setNameError] = useState('')
  const nameFieldRef = useRef(null)
  const [paymentParam] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('payment') : null
  )

  const reload = async () => {
    setLoading(true)
    setError(null)
    try {
      const d = await fetchPublicQuote(token, { getToken })
      setData(d)
      if (d.acceptedLineIds && d.optionalLineIds?.length) {
        setSelectedOptionalIds(d.acceptedLineIds.filter((id) => d.optionalLineIds.includes(id)))
      } else {
        setSelectedOptionalIds([])
      }
    } catch (e) {
      setError(friendlyNetworkError(e, 'Unable to load quote'))
    } finally {
      setLoading(false)
    }
  }

  const embedded = Boolean(onClose)

  useEffect(() => {
    if (embedded) {
      restoreAppDocumentShell()
      return () => restoreAppDocumentShell()
    }
    preparePublicDocumentShell()
    return undefined
  }, [embedded])

  useEffect(() => {
    reload()
  }, [token])

  const liveTotals = useMemo(() => {
    if (!data?.lineItems) return null
    const isLocked = ['accepted', 'paid'].includes(data.status)
    const optionalSelection = isLocked
      ? (data.acceptedLineIds || []).filter((id) => (data.optionalLineIds || []).includes(id))
      : selectedOptionalIds
    return computeQuoteTotals((data.lineItems || []).map(lineForPublicTotals), data.taxRate || 0, {
      selectedOptionalIds: optionalSelection,
      discountAmount: data.discountAmount,
      discountPercent: data.discountPercent,
    })
  }, [data, selectedOptionalIds])

  const isPreview = !!data?.preview
  const showOwnerBack = !embedded && shouldShowOwnerPreviewBack({ preview: isPreview })
  const ownerOverlay = embedded

  const isRespondableStatus = useMemo(() => {
    if (!data) return false
    return !['accepted', 'declined', 'paid', 'change_requested'].includes(data.status)
  }, [data])

  const canRespond = isRespondableStatus && !isPreview && !ownerOverlay && !data?.expired

  const showPayButton =
    data?.status === 'accepted' && data?.paymentEnabled && data?.status !== 'paid' && data?.stripeConfigured

  const toggleOptional = (id) => {
    setSelectedOptionalIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const handleRespond = async (action) => {
    if (action === 'accept' && !normalizeSignerName(signerName)) {
      setNameError(SIGNER_NAME_ERROR)
      nameFieldRef.current?.scrollIntoView({ block: 'center' })
      return
    }
    if (action === 'accept' && !legalAccepted) {
      showToast('Please accept the terms before accepting this quote.', 'error')
      return
    }
    setSubmitting(true)
    try {
      const res = await respondToPublicQuote(token, {
        action,
        message: message.trim(),
        signerName: action === 'accept' ? signerName.trim() : undefined,
        selectedOptionalIds: action === 'accept' ? selectedOptionalIds : undefined,
        consent: action === 'accept' ? buildLegalConsentPayload() : undefined,
      })
      setNameError('')
      setData((prev) => ({ ...prev, ...res.quote, status: res.status }))
      if (res.canPay) {
        /* user can click pay */
      }
    } catch (e) {
      const msg = friendlyNetworkError(e, 'Failed to submit response')
      if (action === 'accept' && /full name/i.test(msg)) {
        setNameError(msg)
        nameFieldRef.current?.scrollIntoView({ block: 'center' })
      } else {
        setError(msg)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handlePay = async () => {
    setSubmitting(true)
    try {
      const { checkoutUrl } = await createQuoteCheckout(token)
      if (checkoutUrl) window.location.href = checkoutUrl
    } catch (e) {
      setError(e.message || 'Could not start payment')
      setSubmitting(false)
    }
  }

  const pageClass = cn(
    'public-form-page flex flex-col h-[100dvh] overflow-hidden bg-gray-100 text-gray-900',
    embedded && 'public-form-page--embedded',
  )
  const displayTotal = liveTotals?.total ?? data?.total ?? 0
  const optionalIds = new Set(data?.optionalLineIds || [])
  const branding = data?.branding
  const business = data?.business || branding?.business || null
  const closeBar = embedded ? <EmbeddedQuoteBar onClose={onClose} branding={branding} /> : null

  const brandChrome = embedded ? null : branding ? (
    <QuoteBrandHeader
      variant="public"
      className="quote-brand-header--page"
      businessName={branding.businessName}
      logoBase64={branding.logoBase64}
      senderName={branding.senderName}
      senderEmail={branding.senderEmail}
      address={business?.address}
      phone={business?.phone}
      licenseNumber={business?.licenseNumber}
    />
  ) : (
    <PublicFormBrandBar className="public-form-brand-bar--page" />
  )

  if (loading) {
    if (embedded) {
      return (
        <div className={pageClass}>
          {closeBar}
          <PublicDocumentLoading />
        </div>
      )
    }
    return <PublicDocumentLoading />
  }

  if (error && !data) {
    return (
      <div className={pageClass}>
        {closeBar}
        {embedded ? null : <PublicFormBrandBar className="public-form-brand-bar--page" />}
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <AlertCircle className="h-10 w-10 text-red-500 mb-3" />
          <h1 className="text-lg font-semibold mb-2">Quote unavailable</h1>
          <p className="text-sm text-gray-600 max-w-md">{error}</p>
        </div>
      </div>
    )
  }

  if (data?.status === 'paid' || paymentParam === 'success') {
    return (
      <div className={pageClass}>
        {closeBar}
        {showOwnerBack ? <PublicOwnerPreviewBackBar /> : null}
        {brandChrome}
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <CheckCircle2 className="h-12 w-12 text-green-600 mb-4" />
          <h1 className="text-xl font-semibold mb-2">Payment received</h1>
          <p className="text-sm text-gray-600 mb-6">Thank you! Your payment for {data?.title || 'this quote'} has been recorded.</p>
          <PublicPdfDownload
            url={data?.pdfDownloadUrl}
            fileName={`${data?.title || 'Quote'}.pdf`}
            className="pb-0"
          />
        </div>
      </div>
    )
  }

  return (
    <div className={pageClass}>
      {closeBar}
      {showOwnerBack ? <PublicOwnerPreviewBackBar /> : null}
      {brandChrome}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-6 max-w-lg mx-auto w-full">
        {ownerOverlay && (
          <div
            className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm text-blue-950"
            role="status"
          >
            Client view — this is the same quote your recipient sees. Response buttons stay disabled here.
          </div>
        )}
        {isPreview && (
          <div
            className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950"
            role="status"
          >
            Preview only — this is how your client will see the quote. Buttons are shown for reference but cannot be used here.
          </div>
        )}
        {data.revisionNotice ? (
          <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm text-blue-950" role="status">
            Updated quote — please review this version before you accept.
          </div>
        ) : null}
        {data.expired ? (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950" role="status">
            This quote has expired.
          </div>
        ) : null}
        <header className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">{data.title || 'Quote'}</h1>
          {(data.quoteNumber || data.issueDate) && (
            <p className="text-xs text-gray-500 mt-1">
              {data.quoteNumber ? `Quote ${data.quoteNumber}` : ''}
              {data.quoteNumber && data.issueDate ? ' · ' : ''}
              {data.issueDate ? `Issued ${String(data.issueDate).slice(0, 10)}` : ''}
            </p>
          )}
          {data.recipientEmail && (
            <p className="text-sm text-gray-500 mt-1">Prepared for {data.clientName || data.recipientEmail}</p>
          )}
          {data.message && (
            <p className="mt-3 text-sm text-gray-700 bg-white rounded-lg p-3 border border-gray-200 whitespace-pre-wrap">{data.message}</p>
          )}
        </header>

        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-6">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-gray-600">
              <tr>
                {canRespond && optionalIds.size > 0 && <th className="w-10 px-2 py-2" />}
                <th className="px-4 py-2 font-medium">Service</th>
                <th className="px-4 py-2 font-medium text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {(data.lineItems || []).map((item) => {
                const isOptional = optionalIds.has(item.id)
                const included = !isOptional || selectedOptionalIds.includes(item.id) || !canRespond
                const showCheckbox = canRespond && isOptional
                return (
                  <tr key={item.id} className={cn('border-t border-gray-100', !included && canRespond && 'opacity-50')}>
                    {canRespond && optionalIds.size > 0 && (
                      <td className="px-2 py-3 align-middle">
                        {showCheckbox ? (
                          <QuoteCheckToggle
                            variant="public"
                            iconOnly
                            checked={selectedOptionalIds.includes(item.id)}
                            onChange={() => toggleOptional(item.id)}
                            aria-label={`Include ${item.name || 'add-on'}`}
                          />
                        ) : null}
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">
                        {item.name}
                        {isOptional && (
                          <span className="ml-2 text-[10px] uppercase tracking-wide text-amber-600 font-semibold">Add-on</span>
                        )}
                      </div>
                      {item.description && <div className="text-xs text-gray-500 mt-0.5">{item.description}</div>}
                      {item.quantity > 1 && item.unitPrice != null && (
                      <div className="text-xs text-gray-400">Qty {item.quantity} × {formatQuoteMoney(item.unitPrice)}</div>
                    )}
                    </td>
                    <td className="px-4 py-3 text-right font-medium">
                      {included
                        ? (item.amount != null ? formatQuoteMoney(item.amount) : 'Included')
                        : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot className="border-t border-gray-200 bg-gray-50">
              <tr>
                <td colSpan={canRespond && optionalIds.size > 0 ? 2 : 1} className="px-4 py-2 text-gray-600">Subtotal</td>
                <td className="px-4 py-2 text-right">{formatQuoteMoney(liveTotals?.subtotal ?? data.subtotal)}</td>
              </tr>
              {(liveTotals?.discount ?? data.discount) > 0 && (
                <tr>
                  <td colSpan={canRespond && optionalIds.size > 0 ? 2 : 1} className="px-4 py-2 text-gray-600">Discount</td>
                  <td className="px-4 py-2 text-right">−{formatQuoteMoney(liveTotals?.discount ?? data.discount)}</td>
                </tr>
              )}
              {(liveTotals?.taxAmount ?? data.taxAmount) > 0 && (
                <tr>
                  <td colSpan={canRespond && optionalIds.size > 0 ? 2 : 1} className="px-4 py-2 text-gray-600">Tax</td>
                  <td className="px-4 py-2 text-right">{formatQuoteMoney(liveTotals?.taxAmount ?? data.taxAmount)}</td>
                </tr>
              )}
              <tr>
                <td colSpan={canRespond && optionalIds.size > 0 ? 2 : 1} className="px-4 py-3 font-semibold text-gray-900">Total</td>
                <td className="px-4 py-3 text-right font-bold text-lg">{formatQuoteMoney(displayTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {canRespond && optionalIds.size > 0 && (
          <p className="text-xs text-gray-500 mb-4 -mt-4">Check optional add-ons to include them in your total before accepting.</p>
        )}

        {data.validUntil && (
          <p className="text-xs text-gray-500 mb-4">Valid until {data.validUntil.slice(0, 10)}</p>
        )}

        {data.terms?.trim() && (
          <div className="mb-6 bg-white rounded-xl border border-gray-200 p-4">
            <h2 className="text-xs uppercase tracking-wide font-semibold text-gray-500 mb-2">Terms</h2>
            <p className="text-sm text-gray-700 whitespace-pre-wrap">{data.terms.trim()}</p>
          </div>
        )}

        <GoogleReviewsBlock googleReviews={branding?.googleReviews} className="mb-6" />

        <PublicPdfDownload
          url={data.pdfDownloadUrl}
          fileName={`${data.title || 'Quote'}.pdf`}
          label={data.status === 'accepted' || data.status === 'paid' ? 'Download signed copy' : 'Download PDF'}
        />

        {Array.isArray(data.notices) && data.notices.map((notice) => (
          <div key={notice.id} className="mb-4 bg-white rounded-xl border border-gray-200 p-4">
            <h2 className="text-xs uppercase tracking-wide font-semibold text-gray-500 mb-2">{notice.title}</h2>
            <p className={cn('text-sm text-gray-700 whitespace-pre-wrap', notice.bold12 && 'text-xs font-bold')}>{notice.body}</p>
          </div>
        ))}

        {data.clientResponse && (
          <div className="mb-6 p-4 bg-blue-50 border border-blue-100 rounded-lg text-sm">
            <p className="font-medium">
              {data.acceptance?.statement
                || (data.clientResponse.action === 'accept'
                  ? `You accepted this quote${data.clientResponse.respondedAt ? ` on ${String(data.clientResponse.respondedAt).slice(0, 10)}` : ''}`
                  : `You ${String(data.clientResponse.action || '').replace('_', ' ')}`)}
            </p>
            {data.clientResponse.message && <p className="mt-1 text-gray-700">{data.clientResponse.message}</p>}
            {data.clientResponse.selectedOptionalIds?.length > 0 && (
              <p className="mt-1 text-xs text-gray-500">Selected add-ons: {data.clientResponse.selectedOptionalIds.length}</p>
            )}
          </div>
        )}

        {error && <p className="text-sm text-red-600 mb-4">{error}</p>}

        {isRespondableStatus && (
          <div className="space-y-3 mb-6">
            <textarea
              className={cn(
                'w-full min-h-[80px] border border-gray-300 rounded-lg px-3 py-2 text-sm',
                (isPreview || ownerOverlay) && 'bg-gray-50 text-gray-500 cursor-not-allowed'
              )}
              placeholder="Optional message…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              readOnly={isPreview || ownerOverlay}
              tabIndex={isPreview || ownerOverlay ? -1 : undefined}
            />
            {canRespond && (
              <>
              <label ref={nameFieldRef} className="block text-sm text-gray-700">
                Your full name
                <input
                  type="text"
                  autoComplete="name"
                  value={signerName}
                  onChange={(e) => {
                    setSignerName(e.target.value)
                    if (nameError) setNameError('')
                  }}
                  placeholder="First and last name"
                  aria-invalid={nameError ? 'true' : undefined}
                  aria-describedby={nameError ? 'quote-signer-name-error' : undefined}
                  className="mt-1 w-full min-h-[44px] px-3 py-2 rounded-lg border border-gray-300 bg-white text-gray-900 text-sm"
                />
              </label>
              {nameError ? (
                <p id="quote-signer-name-error" role="alert" className="text-sm text-red-600">{nameError}</p>
              ) : null}
              {data.esignDisclosure ? (
                <p className="text-xs text-gray-500 whitespace-pre-wrap">{data.esignDisclosure}</p>
              ) : null}
              <LegalConsentCheckbox
                id="public-quote-legal-consent"
                variant="quote"
                checked={legalAccepted}
                onChange={setLegalAccepted}
                disabled={submitting || isPreview || ownerOverlay}
                className="mb-1"
              />
              </>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className={cn('relative', (isPreview || ownerOverlay) && 'pointer-events-none')}>
                <button
                  type="button"
                  disabled={submitting || !legalAccepted || !normalizeSignerName(signerName)}
                  className="w-full py-3 px-4 rounded-lg bg-green-600 text-white font-medium text-sm hover:bg-green-700 disabled:opacity-50"
                  onClick={() => handleRespond('accept')}
                >
                  Accept {formatQuoteMoney(displayTotal)}
                </button>
                {(isPreview || ownerOverlay) && (
                  <span className="absolute inset-0 rounded-lg bg-gray-500/45 pointer-events-none" aria-hidden />
                )}
              </div>
              <div className={cn('relative', (isPreview || ownerOverlay) && 'pointer-events-none')}>
                <button
                  type="button"
                  disabled={submitting}
                  className="w-full py-3 px-4 rounded-lg bg-amber-500 text-white font-medium text-sm hover:bg-amber-600 disabled:opacity-50"
                  onClick={() => handleRespond('request_change')}
                >
                  Request changes
                </button>
                {(isPreview || ownerOverlay) && (
                  <span className="absolute inset-0 rounded-lg bg-gray-500/45 pointer-events-none" aria-hidden />
                )}
              </div>
              <div className={cn('relative', (isPreview || ownerOverlay) && 'pointer-events-none')}>
                <button
                  type="button"
                  disabled={submitting}
                  className="w-full py-3 px-4 rounded-lg bg-gray-200 text-gray-800 font-medium text-sm hover:bg-gray-300 disabled:opacity-50"
                  onClick={() => handleRespond('decline')}
                >
                  Decline
                </button>
                {(isPreview || ownerOverlay) && (
                  <span className="absolute inset-0 rounded-lg bg-gray-500/45 pointer-events-none" aria-hidden />
                )}
              </div>
            </div>
          </div>
        )}

        {showPayButton && (
          <div className={cn('relative', (isPreview || ownerOverlay) && 'pointer-events-none')}>
            <button
              type="button"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 py-3.5 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50"
              onClick={handlePay}
            >
              <CreditCard className="h-5 w-5" />
              Pay {formatQuoteMoney(data.total ?? displayTotal)}
            </button>
            {(isPreview || ownerOverlay) && (
              <span className="absolute inset-0 rounded-lg bg-gray-500/45 pointer-events-none" aria-hidden />
            )}
          </div>
        )}

        {data.status === 'accepted' && data.paymentEnabled && !data.stripeConfigured && (
          <p className="text-sm text-gray-500 text-center mt-4">Contact the sender to complete payment.</p>
        )}

        {(business?.address || business?.phone || business?.licenseNumber) ? (
          <footer className="mt-8 text-center text-xs text-gray-500 space-y-1">
            {business.address ? <p>{business.address}</p> : null}
            {business.phone ? <p>{business.phone}</p> : null}
            {business.licenseNumber ? <p>License {business.licenseNumber}</p> : null}
          </footer>
        ) : null}
        <LegalFooterLinks className="mt-8 pb-6" />
      </div>
    </div>
  )
}
