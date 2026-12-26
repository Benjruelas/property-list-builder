/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { PhotoViewerOverlay } from '../PhotoViewerOverlay'
import { FilePreviewOverlay } from '@/components/ui/FilePreviewOverlay'
import { showToast } from '@/components/ui/toast'

const { beginPhotoLibraryPermissionRequestMock, saveBlobToDeviceMock, isNativeAppMock } = vi.hoisted(() => ({
  beginPhotoLibraryPermissionRequestMock: vi.fn(() => Promise.resolve('granted')),
  saveBlobToDeviceMock: vi.fn(async () => 'native'),
  isNativeAppMock: vi.fn(() => false),
}))

vi.mock('@/components/ui/toast', () => ({
  showToast: vi.fn(),
}))

vi.mock('@/utils/nativePhotoLibraryPermission', () => ({
  beginPhotoLibraryPermissionRequest: (...args) => beginPhotoLibraryPermissionRequestMock(...args),
}))

vi.mock('@/utils/filePreview', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    isNativeApp: (...args) => isNativeAppMock(...args),
    saveBlobToDevice: (...args) => saveBlobToDeviceMock(...args),
  }
})

function mountViewer(props = {}) {
  document.body.innerHTML = '<div id="modal-root"></div><div id="root"></div>'
  const root = createRoot(document.getElementById('root'))
  const items = [{
    id: 'photo_1',
    name: 'Candelaria Acevedo',
    contentType: 'image/jpeg',
    photo: {
      id: 'photo_1',
      key: 'lead-photos/u/l/photo_1/orig.jpg',
      capturedByName: 'Ben Ruelas',
      capturedAt: new Date(2026, 9, 9, 17, 57).toISOString(),
      addressLabel: '123 Main St',
    },
    loadBlob: async () => new Blob(['fake'], { type: 'image/jpeg' }),
  }]

  act(() => {
    root.render(
      <PhotoViewerOverlay
        open
        onClose={vi.fn()}
        items={items}
        initialIndex={0}
        onAnnotate={vi.fn()}
        onDelete={vi.fn()}
        onCaptionSave={vi.fn()}
        {...props}
      />,
    )
  })

  return { root, items }
}

describe('PhotoViewerOverlay', () => {
  beforeEach(() => {
    beginPhotoLibraryPermissionRequestMock.mockReset()
    beginPhotoLibraryPermissionRequestMock.mockResolvedValue('granted')
    saveBlobToDeviceMock.mockReset()
    saveBlobToDeviceMock.mockResolvedValue('native')
    isNativeAppMock.mockReset()
    isNativeAppMock.mockReturnValue(false)
    vi.mocked(showToast).mockReset()
  })

  it('renders the lead title, author, and date without an empty description line', () => {
    mountViewer()

    expect(document.querySelector('.photo-viewer-overlay')).not.toBeNull()
    expect(document.querySelector('.photo-viewer-title-text')?.textContent).toBe('Candelaria Acevedo')
    expect(document.querySelector('.photo-viewer-author-name')?.textContent).toBe('Ben Ruelas')
    expect(document.querySelector('.photo-viewer-author-date')?.textContent).toBe('10/09/2026 • 5:57PM')
    expect(document.querySelector('.photo-viewer-avatar')?.textContent).toBe('BR')
    expect(document.querySelector('.photo-viewer-caption-input')).toBeNull()
    expect(document.querySelector('button[aria-label="Add a description"]')).not.toBeNull()
    expect(document.querySelector('button[aria-label="Done"]')).toBeNull()
    expect(document.querySelector('button[aria-label="Tag photo"]')).toBeNull()
    expect(document.querySelector('button[aria-label="More actions"]')).toBeNull()
    expect(document.querySelector('button[aria-label="Delete photo"]')).not.toBeNull()
  })

  it('deletes from the trash action', () => {
    const onDelete = vi.fn()
    mountViewer({ onDelete })
    act(() => {
      document.querySelector('button[aria-label="Delete photo"]').dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
    })
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'photo_1' }))
  })

  it('shows an existing description and opens the field from the icon', () => {
    mountViewer({
      items: [{
        id: 'photo_1',
        name: 'Candelaria Acevedo',
        contentType: 'image/jpeg',
        photo: {
          id: 'photo_1',
          key: 'lead-photos/u/l/photo_1/orig.jpg',
          capturedByName: 'Ben Ruelas',
          capturedAt: new Date(2026, 9, 9, 17, 57).toISOString(),
          caption: 'Front elevation',
        },
        loadBlob: async () => new Blob(['fake'], { type: 'image/jpeg' }),
      }],
    })
    expect(document.querySelector('.photo-viewer-caption-input')?.value).toBe('Front elevation')
  })

  it('opens the description field from the chat icon', () => {
    mountViewer()
    act(() => {
      document.querySelector('button[aria-label="Add a description"]').dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
    })
    expect(document.querySelector('.photo-viewer-caption-input')).not.toBeNull()
  })

  it('opens details from the info button', () => {
    mountViewer()
    const info = document.querySelector('button[aria-label="Photo details"]')
    act(() => {
      info.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(document.querySelector('.photo-viewer-info')?.textContent).toContain('123 Main St')
  })

  it('shows only download in read-only report viewing', () => {
    mountViewer({ readOnly: true, onAnnotate: undefined, onDelete: undefined, onCaptionSave: undefined })

    const download = document.querySelector('.photo-viewer-header button[aria-label="Save to Photos"], .photo-viewer-header button[aria-label="Download"]')
    expect(download).not.toBeNull()
    expect(document.querySelector('.photo-viewer-actions')).toBeNull()
    expect(document.querySelector('.photo-viewer-author')).toBeNull()
    expect(document.querySelector('button[aria-label="Add a description"]')).toBeNull()
    expect(document.querySelector('button[aria-label="Annotate photo"]')).toBeNull()
    expect(document.querySelector('button[aria-label="Delete photo"]')).toBeNull()
    expect(document.querySelector('button[aria-label="Photo details"]')).toBeNull()
  })

  it('uses the new viewer for image FilePreviewOverlay galleries', () => {
    document.body.innerHTML = '<div id="modal-root"></div><div id="root"></div>'
    const root = createRoot(document.getElementById('root'))
    act(() => {
      root.render(
        <FilePreviewOverlay
          open
          onClose={vi.fn()}
          items={[{
            id: 'img_1',
            name: 'Candelaria Acevedo',
            contentType: 'image/jpeg',
            photo: { id: 'img_1', capturedByName: 'Ben Ruelas' },
            loadBlob: async () => new Blob(['fake'], { type: 'image/jpeg' }),
          }]}
        />,
      )
    })
    expect(document.querySelector('.photo-viewer-overlay')).not.toBeNull()
    expect(document.querySelector('.file-preview-overlay')).toBeNull()
  })

  it('annotates from the squiggle action', () => {
    const onAnnotate = vi.fn()
    mountViewer({ onAnnotate })
    act(() => {
      document.querySelector('button[aria-label="Annotate photo"]').dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
    })
    expect(onAnnotate).toHaveBeenCalledWith(expect.objectContaining({ id: 'photo_1' }))
  })

  it('prompts for Photos access and keeps the photo when the user has not allowed it', async () => {
    isNativeAppMock.mockReturnValue(true)
    beginPhotoLibraryPermissionRequestMock.mockResolvedValue('denied')
    mountViewer({ readOnly: true, onAnnotate: undefined, onDelete: undefined, onCaptionSave: undefined })

    let download = document.querySelector('.photo-viewer-header button[aria-label="Save to Photos"]')
    expect(download).not.toBeNull()
    for (let i = 0; i < 10 && download?.disabled; i += 1) {
      await act(async () => {
        await Promise.resolve()
      })
      download = document.querySelector('.photo-viewer-header button[aria-label="Save to Photos"]')
    }
    expect(download.disabled).toBe(false)
    await act(async () => {
      download.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(beginPhotoLibraryPermissionRequestMock).toHaveBeenCalled()
    expect(saveBlobToDeviceMock).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith('Enable Photos access in Settings to save images', 'error')
    expect(document.body.textContent).not.toContain('Access to photos not allowed by user')
    expect(document.querySelector('.photo-viewer-overlay')).not.toBeNull()
  })
})
