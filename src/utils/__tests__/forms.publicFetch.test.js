import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchPublicForm } from '../forms'

describe('fetchPublicForm', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends the owner bearer token so owner opens are not recorded', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ templateName: 'Form', fields: [] }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    await fetchPublicForm('formtok123', { getToken: async () => 'owner-auth' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/public-form?token=formtok123',
      expect.objectContaining({
        headers: { Authorization: 'Bearer owner-auth' },
      }),
    )
  })
})
