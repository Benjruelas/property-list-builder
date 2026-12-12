/**
 * DRAFT — pending legal review.
 * Statutory excerpts for client-facing quotes and forms. Do not treat this
 * file as approved legal language. Edit the strings here; the app does not
 * invent additional required wording beyond the citations below.
 *
 * Citations: 16 CFR 429.1 (FTC cooling-off); Tex. Bus. & Com. Code
 * §§ 601.051–.053 (home solicitation); Tex. Bus. & Com. Code § 27.02
 * (insurance deductible); Tex. Prop. Code § 41.007 (homestead); 15 U.S.C.
 * § 7001(c) (ESIGN); 47 CFR 64.1200 and Tex. Bus. & Com. Code ch. 302 / SB 140
 * (SMS).
 */

export const COMPLIANCE_DRAFT_LABEL = 'DRAFT — pending legal review'

export const CONSENT_VERSION = 'draft-2026-12-12'

export const ESIGN_DISCLOSURE = `${COMPLIANCE_DRAFT_LABEL}. Electronic records consent (15 U.S.C. § 7001(c)): By accepting, you agree to receive this quote and the signed copy electronically. You may ask the business for a paper copy. You may withdraw consent by emailing the business; withdrawal does not affect a record already accepted. To update how we reach you, reply to the business contact on this quote. You need a current browser and a way to save or print a PDF. This consent covers this quote only.`

export const SMS_CONSENT_TEXT = `${COMPLIANCE_DRAFT_LABEL}. I agree to receive text messages from this business about this project (47 CFR 64.1200; Tex. Bus. & Com. Code ch. 302). Message frequency varies. Message and data rates may apply. Reply STOP to opt out and HELP for help. Consent is not a condition of purchase.`

export const INSURANCE_DEDUCTIBLE_NOTICE = `${COMPLIANCE_DRAFT_LABEL}. Texas law (Tex. Bus. & Com. Code § 27.02) requires a person insured under a property insurance policy to pay any deductible applicable to a claim. It is a violation of Texas law for a seller of goods or services who reasonably expects to be paid wholly or partly from the proceeds of a property insurance claim to knowingly or intentionally pay, waive, absorb, rebate, or otherwise offset the insured's deductible, or to offer or promise to do so.`

export const HOMESTEAD_NOTICE = `${COMPLIANCE_DRAFT_LABEL}. IMPORTANT NOTICE (Tex. Prop. Code § 41.007): YOU AND YOUR CONTRACTOR ARE RESPONSIBLE FOR MEETING THE TERMS AND CONDITIONS OF THIS CONTRACT. IF YOU SIGN THIS CONTRACT AND YOU FAIL TO MEET THE TERMS AND CONDITIONS OF THIS CONTRACT, YOU MAY LOSE YOUR LEGAL OWNERSHIP RIGHTS IN YOUR HOME. KNOW YOUR RIGHTS AND DUTIES UNDER THE LAW.`

export const CANCELLATION_STATEMENT = `${COMPLIANCE_DRAFT_LABEL}. You, the buyer, may cancel this transaction at any time prior to midnight of the third business day after the date of this transaction. See the attached notice of cancellation form for an explanation of this right. (16 CFR 429.1; Tex. Bus. & Com. Code §§ 601.051–.053.)`

/**
 * FTC Notice of Cancellation form (16 CFR 429.1), with the seller blanks
 * filled from the business profile. Still marked draft.
 */
export function noticeOfCancellation({ sellerName = '', sellerAddress = '', saleDate = '', cancelBy = '' } = {}) {
  const seller = sellerName || '[Name of seller]'
  const address = sellerAddress || "[address of seller's place of business]"
  const sold = saleDate || '[date of transaction]'
  const deadline = cancelBy || '[date]'
  return `${COMPLIANCE_DRAFT_LABEL}.
NOTICE OF CANCELLATION
(Date of sale: ${sold})
You may CANCEL this transaction, without any penalty or obligation, within THREE BUSINESS DAYS from the above date.
If you cancel, any property traded in, any payments made by you under the contract or sale, and any negotiable instrument executed by you will be returned within TEN BUSINESS DAYS following receipt by the seller of your cancellation notice, and any security interest arising out of the transaction will be canceled.
If you cancel, you must make available to the seller at your residence, in substantially as good condition as when received, any goods delivered to you under this contract or sale; or you may, if you wish, comply with the instructions of the seller regarding the return shipment of the goods at the seller's expense and risk.
If you do make the goods available to the seller and the seller does not pick them up within 20 days of the date of your Notice of Cancellation, you may retain or dispose of the goods without any further obligation. If you fail to make the goods available to the seller, or if you agree to return the goods to the seller and fail to do so, then you remain liable for performance of all obligations under the contract.
To cancel this transaction, mail or deliver a signed and dated copy of this cancellation notice or any other written notice to ${seller}, at ${address}, NOT LATER THAN MIDNIGHT OF ${deadline}.
I HEREBY CANCEL THIS TRANSACTION.
(Date) ________    (Buyer's signature) ________`
}

export function businessAddressLine(profile) {
  if (!profile) return ''
  const street = String(profile.street || '').trim()
  const city = String(profile.city || '').trim()
  const state = String(profile.state || '').trim()
  const zip = String(profile.postalCode || profile.zip || '').trim()
  const cityLine = [city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const line = [street, cityLine].filter(Boolean).join(', ')
  if (street || city || zip) return line
  const stored = String(profile.address || '').trim()
  return stored || line
}

export const CANCELLATION_DEADLINE_WORDS = 'the third business day after the date of this transaction'

/** Weekends are not business days. The count starts the day after `start` (YYYY-MM-DD). */
export function addBusinessDays(start, count) {
  const day = String(start || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(count > 0)) return ''
  const [year, month, date] = day.split('-').map(Number)
  const cursor = new Date(Date.UTC(year, month - 1, date))
  let left = count
  while (left > 0) {
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    const dow = cursor.getUTCDay()
    if (dow === 0 || dow === 6) continue
    left -= 1
  }
  const y = cursor.getUTCFullYear()
  const m = String(cursor.getUTCMonth() + 1).padStart(2, '0')
  const d = String(cursor.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Three business days after acceptance, or after the issue date once the
 * quote is accepted and no acceptance timestamp was stored. Before
 * acceptance the form states the rule instead of a placeholder date.
 */
export function cancellationDeadline({ acceptedAt, issueDate, accepted = false } = {}) {
  const acceptedDay = String(acceptedAt || '').slice(0, 10)
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(acceptedDay)
    ? acceptedDay
    : (accepted ? String(issueDate || '').slice(0, 10) : '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor)) return CANCELLATION_DEADLINE_WORDS
  return addBusinessDays(anchor, 3) || CANCELLATION_DEADLINE_WORDS
}

const QUOTE_PROFILE_FIELDS = [
  ['legalName', 'legal name'],
  ['street', 'street'],
  ['city', 'city'],
  ['state', 'state'],
  ['postalCode', 'ZIP code'],
  ['phone', 'phone'],
  ['licenseNumber', 'license number'],
]

export function missingQuoteProfileFields(profile) {
  return QUOTE_PROFILE_FIELDS
    .filter(([key]) => !String(profile?.[key] || '').trim())
    .map(([, label]) => label)
}

export function texasNoticesForQuote({
  profile,
  insuranceJob = false,
  total = 0,
  saleDate = '',
  acceptedAt = '',
  accepted = false,
} = {}) {
  const state = String(profile?.state || '').trim().toUpperCase()
  const enabled = profile?.texasNotices === false ? false : state === 'TX'
  if (!enabled) return []
  const sellerName = profile?.legalName || profile?.businessName || ''
  const acceptedDay = String(acceptedAt || '').slice(0, 10)
  const sold = /^\d{4}-\d{2}-\d{2}$/.test(acceptedDay)
    ? acceptedDay
    : String(saleDate || '').slice(0, 10)
  const notices = [
    { id: 'cancellation', title: 'Right to cancel', body: CANCELLATION_STATEMENT },
    {
      id: 'cancellation-form',
      title: 'Notice of Cancellation',
      body: noticeOfCancellation({
        sellerName,
        sellerAddress: businessAddressLine(profile),
        saleDate: sold,
        cancelBy: cancellationDeadline({ acceptedAt, issueDate: saleDate, accepted: accepted || !!acceptedAt }),
      }),
    },
    { id: 'homestead', title: 'Important notice', body: HOMESTEAD_NOTICE, emphasis: true },
  ]
  if (insuranceJob && Number(total) >= 1000) {
    notices.push({
      id: 'deductible',
      title: 'Insurance deductible',
      body: INSURANCE_DEDUCTIBLE_NOTICE,
      emphasis: true,
      bold12: true,
    })
  }
  return notices
}
