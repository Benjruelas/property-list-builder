import { describe, expect, it } from 'vitest'
import { bindSessionItemsToPhotos, sessionPhotoFromItem } from '../bindSessionPhotos'

describe('bindSessionItemsToPhotos', () => {
  it('copies photoId from an in-flight job', () => {
    const bound = bindSessionItemsToPhotos(
      [{ jobId: 'job_1', createdAt: 100 }],
      [],
      [{ jobId: 'job_1', photoId: 'photo_1' }],
    )
    expect(bound[0].photoId).toBe('photo_1')
    expect(bound[0].uploadedPhoto).toBeNull()
  })

  it('attaches the uploaded photo once it lands on the lead', () => {
    const bound = bindSessionItemsToPhotos(
      [{ jobId: 'job_1', photoId: 'photo_1', createdAt: 100 }],
      [{ id: 'photo_1', key: 'lead-photos/p.jpg', capturedByName: 'Ben' }],
      [],
    )
    expect(bound[0].uploadedPhoto.key).toBe('lead-photos/p.jpg')
    expect(sessionPhotoFromItem(bound[0], 'Fallback').key).toBe('lead-photos/p.jpg')
  })

  it('matches a newly created photo that was not on the lead when photo mode opened', () => {
    const bound = bindSessionItemsToPhotos(
      [{ jobId: 'job_1', createdAt: 100 }],
      [
        { id: 'old_1', key: 'old.jpg' },
        { id: 'photo_1', key: 'new.jpg', createdAt: 200 },
      ],
      [],
      { knownPhotoIds: ['old_1'] },
    )
    expect(bound[0].photoId).toBe('photo_1')
    expect(bound[0].uploadedPhoto.key).toBe('new.jpg')
  })

  it('does not steal photos that already existed on the lead', () => {
    const bound = bindSessionItemsToPhotos(
      [{ jobId: 'job_1', createdAt: 100 }],
      [{ id: 'old_1', key: 'old.jpg' }],
      [],
      { knownPhotoIds: ['old_1'] },
    )
    expect(bound[0].photoId).toBeFalsy()
    expect(sessionPhotoFromItem(bound[0], 'Ben').key).toBeUndefined()
  })
})
