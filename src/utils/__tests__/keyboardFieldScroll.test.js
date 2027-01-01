/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  isKeyboardFocusableField,
  resolveKeyboardInset,
  isLongTextField,
  getFieldFocusBottom,
  findScrollParents,
  scrollFocusedFieldAboveKeyboard,
  clearKeyboardFieldMaxHeight,
} from '../keyboardFieldScroll'

describe('keyboardFieldScroll', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    vi.stubGlobal('innerHeight', 800)
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: { height: 800 },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('pads dialog scroll bodies by the keyboard height', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toContain('html.native-keyboard-open .create-lead-form-body')
    expect(css).toContain('html.native-keyboard-open .new-task-form-body')
    expect(css).toContain('padding-bottom: var(--keyboard-height, 0px) !important')
  })

  it('estimates a keyboard inset when the native viewport does not shrink', () => {
    expect(resolveKeyboardInset({ reportedHeight: 336, viewportHeight: 844, native: true })).toBe(336)
    const estimate = resolveKeyboardInset({ reportedHeight: 0, viewportHeight: 844, native: true })
    expect(estimate).toBeGreaterThan(340)
    expect(estimate).toBeLessThan(400)
    expect(resolveKeyboardInset({ reportedHeight: 0, viewportHeight: 844, native: false })).toBe(0)
  })

  it('detects focusable fields and long text fields', () => {
    const input = document.createElement('input')
    const ta = document.createElement('textarea')
    const div = document.createElement('div')
    expect(isKeyboardFocusableField(input)).toBe(true)
    expect(isLongTextField(input)).toBe(false)
    expect(isLongTextField(ta)).toBe(true)
    expect(isKeyboardFocusableField(div)).toBe(false)
  })

  it('uses the full element bottom so the whole textarea stays above the keyboard', () => {
    const ta = document.createElement('textarea')
    document.body.appendChild(ta)
    ta.getBoundingClientRect = () => ({
      top: 500,
      bottom: 700,
      height: 200,
      left: 0,
      right: 100,
      width: 100,
      x: 0,
      y: 500,
      toJSON() {},
    })
    expect(getFieldFocusBottom(ta)).toBe(700)
  })

  it('finds overflow scroll parents', () => {
    const outer = document.createElement('div')
    outer.style.overflowY = 'auto'
    Object.defineProperty(outer, 'scrollHeight', { value: 2000 })
    Object.defineProperty(outer, 'clientHeight', { value: 400 })
    const inner = document.createElement('div')
    const input = document.createElement('input')
    outer.appendChild(inner)
    inner.appendChild(input)
    document.body.appendChild(outer)

    const parents = findScrollParents(input)
    expect(parents).toContain(outer)
  })

  it('scrolls parent when field is under the keyboard', () => {
    const outer = document.createElement('div')
    outer.style.overflowY = 'auto'
    Object.defineProperty(outer, 'scrollHeight', { value: 2000, configurable: true })
    Object.defineProperty(outer, 'clientHeight', { value: 400, configurable: true })
    let scrollTop = 0
    Object.defineProperty(outer, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (v) => { scrollTop = v },
    })
    const input = document.createElement('input')
    outer.appendChild(input)
    document.body.appendChild(outer)
    input.getBoundingClientRect = () => ({
      top: 650,
      bottom: 690,
      height: 40,
      left: 0,
      right: 100,
      width: 100,
      x: 0,
      y: 650,
      toJSON() {},
    })

    const intoView = vi.fn()
    input.scrollIntoView = intoView
    const scrolled = scrollFocusedFieldAboveKeyboard(300, { activeElement: input, margin: 16 })
    expect(scrolled).toBe(true)
    expect(scrollTop).toBeGreaterThan(0)
    expect(intoView).toHaveBeenCalled()
  })

  it('scrolls the field into view when the dialog body has no spare room yet', () => {
    const outer = document.createElement('div')
    outer.className = 'create-lead-form-body'
    outer.style.overflowY = 'auto'
    Object.defineProperty(outer, 'scrollHeight', { value: 400, configurable: true })
    Object.defineProperty(outer, 'clientHeight', { value: 400, configurable: true })
    const input = document.createElement('textarea')
    outer.appendChild(input)
    document.body.appendChild(outer)
    input.getBoundingClientRect = () => ({
      top: 546,
      bottom: 624,
      height: 78,
      left: 0,
      right: 100,
      width: 100,
      x: 0,
      y: 546,
      toJSON() {},
    })
    const intoView = vi.fn()
    input.scrollIntoView = intoView

    const scrolled = scrollFocusedFieldAboveKeyboard(328, { activeElement: input, margin: 16 })
    expect(scrolled).toBe(true)
    expect(intoView).toHaveBeenCalledWith({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'auto',
    })
  })

  it('caps a tall textarea so the whole box can fit above the keyboard', () => {
    const outer = document.createElement('div')
    outer.style.overflowY = 'auto'
    Object.defineProperty(outer, 'scrollHeight', { value: 4000, configurable: true })
    Object.defineProperty(outer, 'clientHeight', { value: 500, configurable: true })
    let scrollTop = 0
    Object.defineProperty(outer, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (v) => { scrollTop = v },
    })
    const ta = document.createElement('textarea')
    Object.defineProperty(ta, 'scrollHeight', { value: 600, configurable: true })
    outer.appendChild(ta)
    document.body.appendChild(outer)
    ta.getBoundingClientRect = () => ({
      top: 400,
      bottom: 1000,
      height: 600,
      left: 0,
      right: 100,
      width: 100,
      x: 0,
      y: 400,
      toJSON() {},
    })

    scrollFocusedFieldAboveKeyboard(300, { activeElement: ta, margin: 16 })
    expect(ta.dataset.keyboardMaxHeight).toBe('1')
    expect(ta.style.maxHeight).toMatch(/px$/)
    clearKeyboardFieldMaxHeight()
    expect(ta.style.maxHeight).toBe('')
  })

  it('no-ops when field is already above the keyboard', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.getBoundingClientRect = () => ({
      top: 100,
      bottom: 140,
      height: 40,
      left: 0,
      right: 100,
      width: 100,
      x: 0,
      y: 100,
      toJSON() {},
    })
    expect(scrollFocusedFieldAboveKeyboard(300, { activeElement: input })).toBe(false)
  })
})
