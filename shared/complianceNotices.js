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
  const parts = [profile.street, profile.city, profile.state, profile.postalCode]
    .map((p) => String(p || '').trim())
    .filter(Boolean)
  return parts.join(', ')
}

/** Third business day is not computed here; the form shows the sale date and a blank deadline for counsel to confirm. */
export function texasNoticesForQuote({ profile, insuranceJob = false, total = 0, saleDate = '' } = {}) {
  const state = String(profile?.state || '').trim().toUpperCase()
  const enabled = profile?.texasNotices === false ? false : state === 'TX'
  if (!enabled) return []
  const sellerName = profile?.legalName || profile?.businessName || ''
  const notices = [
    { id: 'cancellation', title: 'Right to cancel', body: CANCELLATION_STATEMENT },
    {
      id: 'cancellation-form',
      title: 'Notice of Cancellation',
      body: noticeOfCancellation({
        sellerName,
        sellerAddress: businessAddressLine(profile),
        saleDate: String(saleDate || '').slice(0, 10),
        cancelBy: '',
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
