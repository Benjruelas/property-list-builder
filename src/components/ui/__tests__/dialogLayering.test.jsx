/**
 * @vitest-environment jsdom
 */
import React from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Dialog, DialogContent, isGuardedNestedDismissTarget } from '../dialog'

describe('DialogContent overlay layering', () => {
  it('keeps nested topLayer create panels above their own scrim', () => {
    document.body.innerHTML = '<div id="modal-root"></div>'

    render(
      <Dialog open modal={false}>
        <DialogContent
          className="map-panel list-panel create-lead-panel fullscreen-panel"
          showCloseButton={false}
          nestedOverlay
          topLayer
        >
          <div>Create Lead</div>
        </DialogContent>
      </Dialog>,
    )

    const backdrop = document.querySelector('[data-app-dialog-backdrop]')
    const panel = document.querySelector('.create-lead-panel')
    expect(backdrop).toBeTruthy()
    expect(panel).toBeTruthy()
    expect(backdrop.className).toContain('z-[10020]')
    expect(panel.className).toContain('z-[10021]')
    expect(backdrop.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps new-task panels above their own scrim', () => {
    document.body.innerHTML = '<div id="modal-root"></div>'

    render(
      <Dialog open modal={false}>
        <DialogContent
          className="map-panel list-panel new-task-panel fullscreen-panel"
          showCloseButton={false}
          nestedOverlay
          topLayer
        >
          <div>New task</div>
        </DialogContent>
      </Dialog>,
    )

    const backdrop = document.querySelector('[data-app-dialog-backdrop]')
    const panel = document.querySelector('.new-task-panel')
    expect(backdrop.className).toContain('z-[10020]')
    expect(panel.className).toContain('z-[10021]')
  })

  it('keeps create-list panels above their own topLayer scrim', () => {
    document.body.innerHTML = '<div id="modal-root"></div>'

    render(
      <Dialog open modal={false}>
        <DialogContent
          className="map-panel list-panel create-list-panel fullscreen-panel"
          showCloseButton={false}
          nestedOverlay
          topLayer
        >
          <div>Create List</div>
        </DialogContent>
      </Dialog>,
    )

    const backdrop = document.querySelector('[data-app-dialog-backdrop]')
    const panel = document.querySelector('.create-list-panel')
    expect(backdrop).toBeTruthy()
    expect(panel).toBeTruthy()
    expect(backdrop.className).toContain('z-[10020]')
    expect(panel.className).toContain('z-[10021]')
    expect(backdrop.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps hail data panel above its own topLayer scrim', () => {
    document.body.innerHTML = '<div id="modal-root"></div>'

    render(
      <Dialog open modal={false}>
        <DialogContent
          className="map-panel hail-data-panel list-panel fullscreen-panel"
          showCloseButton={false}
          nestedOverlay
          topLayer
        >
          <div>Hail Data</div>
        </DialogContent>
      </Dialog>,
    )

    const backdrop = document.querySelector('[data-app-dialog-backdrop]')
    const panel = document.querySelector('.hail-data-panel')
    expect(backdrop).toBeTruthy()
    expect(panel).toBeTruthy()
    expect(backdrop.className).toContain('z-[10020]')
    expect(panel.className).toContain('z-[10021]')
    expect(backdrop.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('nested dismiss guards', () => {
  it('keeps in-app report viewing and photo viewer from dismissing Reports', () => {
    const overlay = document.createElement('div')
    overlay.setAttribute('data-native-public-report', '')
    const photo = document.createElement('button')
    overlay.appendChild(photo)
    expect(isGuardedNestedDismissTarget(photo)).toBe(true)

    const viewer = document.createElement('div')
    viewer.className = 'photo-viewer-overlay'
    const img = document.createElement('img')
    viewer.appendChild(img)
    expect(isGuardedNestedDismissTarget(img)).toBe(true)
  })
})
