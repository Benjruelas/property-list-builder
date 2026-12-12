import { describe, expect, it } from 'vitest'
import { describePathStop, EMPTY_PATH_MESSAGE } from '../pathRecording.js'

describe('describePathStop', () => {
  it('asks to discard a recording that captured no points', () => {
    expect(describePathStop(0)).toEqual({
      action: 'confirm-discard',
      message: EMPTY_PATH_MESSAGE,
    })
    expect(EMPTY_PATH_MESSAGE).toBe('No location points recorded — check location permission')
  })

  it('warns when a recording is too short to save', () => {
    expect(describePathStop(1).action).toBe('too-short')
  })

  it('saves a recording with at least two points', () => {
    expect(describePathStop(2).action).toBe('save')
  })
})
