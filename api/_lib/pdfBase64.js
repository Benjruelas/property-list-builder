/** Strict PDF payload check. Buffer.from(base64) accepts junk and must not run first. */

export function decodeSubmittedPdf(pdfBase64, maxBytes) {
  if (!pdfBase64 || typeof pdfBase64 !== 'string') {
    return { error: 'pdfBase64 is required', status: 400 }
  }
  const cleaned = pdfBase64.replace(/^data:application\/pdf;base64,/, '').replace(/\s/g, '')
  if (!cleaned || cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    return { error: 'Invalid base64 PDF', status: 400 }
  }
  const buf = Buffer.from(cleaned, 'base64')
  const roundTrip = buf.toString('base64').replace(/=+$/, '')
  if (!buf.length || roundTrip !== cleaned.replace(/=+$/, '')) {
    return { error: 'Invalid base64 PDF', status: 400 }
  }
  if (buf.length < 5 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return { error: 'Invalid base64 PDF', status: 400 }
  }
  if (buf.length > maxBytes) {
    return { error: `PDF must be between 1 byte and ${maxBytes} bytes`, status: 413 }
  }
  return { buf }
}
