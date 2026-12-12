import { describe, expect, it } from 'vitest'
import { isBlobLike, isPreviewUrl, normalizePreviewLoadResult } from '../previewLoadResult'

describe('isBlobLike', () => {
  it('accepts real Blobs', () => {
    expect(isBlobLike(new Blob(['x'], { type: 'image/jpeg' }))).toBe(true)
  })

  it('accepts Blob-like objects from IDB', () => {
    expect(isBlobLike({
      size: 4,
      type: 'image/jpeg',
      arrayBuffer: async () => new ArrayBuffer(4),
    })).toBe(true)
  })
})

describe('normalizePreviewLoadResult', () => {
  it('accepts blob: and data: URLs', () => {
    expect(normalizePreviewLoadResult('blob:http://localhost/abc')).toEqual({
      url: 'blob:http://localhost/abc',
    })
    expect(normalizePreviewLoadResult('data:image/jpeg;base64,xx')).toEqual({
      url: 'data:image/jpeg;base64,xx',
    })
  })

  it('unwraps IDB rows after the upload job is gone', () => {
    const full = new Blob(['full'], { type: 'image/jpeg' })
    expect(normalizePreviewLoadResult({ jobId: 'job_1', full, thumb: null })).toEqual({ blob: full })
  })

  it('returns null for empty results', () => {
    expect(normalizePreviewLoadResult(null)).toBeNull()
    expect(normalizePreviewLoadResult({})).toBeNull()
  })
})

describe('isPreviewUrl', () => {
  it('rejects plain strings', () => {
    expect(isPreviewUrl('photo.jpg')).toBe(false)
  })
})
