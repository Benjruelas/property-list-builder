import { describe, expect, it } from 'vitest'
import { decodeSubmittedPdf } from '../pdfBase64.js'

describe('submitted PDF', () => {
  it('rejects junk without treating it as a PDF', () => {
    const result = decodeSubmittedPdf('not base64 !!!', 1024)
    expect(result.status).toBe(400)
    expect(result.error).toBe('Invalid base64 PDF')
    expect(result.buf).toBeUndefined()
  })

  it('accepts a base64 PDF header', () => {
    const pdf = Buffer.from('%PDF-1.4\n').toString('base64')
    const result = decodeSubmittedPdf(pdf, 1024)
    expect(result.buf?.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  })
})
