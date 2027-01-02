import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../contrast'

describe('Settings Map data description contrast', () => {
  it('keeps description text at least 4.5:1 on dark, light, and glass panels', () => {
    expect(contrastRatio('#d4d4d4', '#090909')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#374151', '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#ffffff', '#0c101c')).toBeGreaterThanOrEqual(4.5)
  })
})
