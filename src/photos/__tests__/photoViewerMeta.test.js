import { describe, expect, it } from 'vitest'
import {
  formatPhotoCapturedAt,
  initialsFromName,
  photoAuthorName,
  photoCaptionText,
  photoViewerTitle,
  sanitizePhotoCaption,
} from '../photoViewerMeta'

describe('formatPhotoCapturedAt', () => {
  it('formats local date as MM/DD/YYYY • h:mmAM/PM', () => {
    const date = new Date(2026, 9, 9, 17, 57)
    expect(formatPhotoCapturedAt(date)).toBe('10/09/2026 • 5:57PM')
  })

  it('returns empty string for invalid dates', () => {
    expect(formatPhotoCapturedAt('not-a-date')).toBe('')
  })
})

describe('initialsFromName', () => {
  it('uses first and last initials', () => {
    expect(initialsFromName('Ben Ruelas')).toBe('BR')
  })

  it('uses the first two letters of a single token', () => {
    expect(initialsFromName('Benruelas')).toBe('BE')
  })

  it('falls back to a question mark', () => {
    expect(initialsFromName('')).toBe('?')
  })
})

describe('photoAuthorName', () => {
  it('prefers capturedByName', () => {
    expect(photoAuthorName({ capturedByName: 'Ben Ruelas' }, 'Fallback')).toBe('Ben Ruelas')
  })

  it('uses the fallback, then Unknown', () => {
    expect(photoAuthorName({}, 'Pat')).toBe('Pat')
    expect(photoAuthorName({})).toBe('Unknown')
  })
})

describe('photoCaptionText', () => {
  it('prefers caption over note', () => {
    expect(photoCaptionText({ caption: 'Front', note: 'Old' })).toBe('Front')
    expect(photoCaptionText({ note: 'Shed' })).toBe('Shed')
  })
})

describe('sanitizePhotoCaption', () => {
  it('caps length at 2000 characters', () => {
    expect(sanitizePhotoCaption('x'.repeat(2005))).toHaveLength(2000)
  })
})

describe('photoViewerTitle', () => {
  it('collapses whitespace and falls back', () => {
    expect(photoViewerTitle('  Candelaria   Acevedo ')).toBe('Candelaria Acevedo')
    expect(photoViewerTitle('')).toBe('Photo')
  })
})
