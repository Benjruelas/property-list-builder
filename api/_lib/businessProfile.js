/**
 * Per-business client-facing profile. Stored on appSettings.businessProfile.
 * Texas statutory notices default on when the business state is TX.
 */

import { businessAddressLine } from '../../shared/complianceNotices.js'

export const DEFAULT_BUSINESS_TIMEZONE = 'America/Chicago'

export function normalizeBusinessProfile(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const state = String(src.state || '').trim().toUpperCase().slice(0, 2)
  return {
    legalName: String(src.legalName || '').trim().slice(0, 160),
    street: String(src.street || '').trim().slice(0, 160),
    city: String(src.city || '').trim().slice(0, 80),
    state,
    postalCode: String(src.postalCode || '').trim().slice(0, 20),
    phone: String(src.phone || '').trim().slice(0, 40),
    licenseNumber: String(src.licenseNumber || '').trim().slice(0, 80),
    insuranceCarrier: String(src.insuranceCarrier || '').trim().slice(0, 120),
    insurancePolicy: String(src.insurancePolicy || '').trim().slice(0, 80),
    defaultTerms: String(src.defaultTerms || '').slice(0, 8000),
    warranty: String(src.warranty || '').slice(0, 4000),
    paymentTerms: String(src.paymentTerms || '').slice(0, 2000),
    depositTerms: String(src.depositTerms || '').slice(0, 2000),
    logoBase64: typeof src.logoBase64 === 'string' && src.logoBase64.startsWith('data:image/')
      ? src.logoBase64.slice(0, 400_000)
      : '',
    language: String(src.language || 'en').trim().slice(0, 8) || 'en',
    timeZone: String(src.timeZone || DEFAULT_BUSINESS_TIMEZONE).trim().slice(0, 64) || DEFAULT_BUSINESS_TIMEZONE,
    texasNotices: src.texasNotices === false ? false : state === 'TX',
  }
}

export function profileFromUserBlob(data) {
  return normalizeBusinessProfile(data?.appSettings?.businessProfile)
}

export function publicBusinessCard(profile, branding = {}) {
  const p = normalizeBusinessProfile(profile)
  const legalName = p.legalName || branding.businessName || ''
  return {
    legalName,
    businessName: legalName || branding.businessName || '',
    street: p.street,
    city: p.city,
    state: p.state,
    postalCode: p.postalCode,
    address: businessAddressLine(p),
    phone: p.phone || branding.companyPhone || '',
    licenseNumber: p.licenseNumber,
    insuranceCarrier: p.insuranceCarrier,
    insurancePolicy: p.insurancePolicy,
    defaultTerms: p.defaultTerms,
    warranty: p.warranty,
    paymentTerms: p.paymentTerms,
    depositTerms: p.depositTerms,
    logoBase64: p.logoBase64 || branding.logoBase64 || '',
    timeZone: p.timeZone,
    texasNotices: p.texasNotices,
    language: p.language,
  }
}
