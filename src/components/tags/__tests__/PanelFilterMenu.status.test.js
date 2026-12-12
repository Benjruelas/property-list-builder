import { describe, expect, it } from 'vitest'
import { normalizeStatusFilterIds, toggleStatusFilterId } from '../PanelFilterMenu'

describe('normalizeStatusFilterIds', () => {
  it('treats empty / null as all', () => {
    expect(normalizeStatusFilterIds(null)).toEqual([])
    expect(normalizeStatusFilterIds(undefined)).toEqual([])
    expect(normalizeStatusFilterIds([])).toEqual([])
  })

  it('wraps legacy single id', () => {
    expect(normalizeStatusFilterIds('new')).toEqual(['new'])
  })

  it('keeps multi-select arrays', () => {
    expect(normalizeStatusFilterIds(['new', 'contacted'])).toEqual(['new', 'contacted'])
  })
})

describe('toggleStatusFilterId', () => {
  it('adds and removes like tag multi-select', () => {
    expect(toggleStatusFilterId([], 'new')).toEqual(['new'])
    expect(toggleStatusFilterId(['new'], 'contacted')).toEqual(['new', 'contacted'])
    expect(toggleStatusFilterId(['new', 'contacted'], 'new')).toEqual(['contacted'])
  })
})
