import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../apiBase', () => ({
  resolveApiUrl: (url) => `https://knockscout.app${url}`,
}))

import { requestPasswordResetEmail } from '../authPasswordReset'

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json; charset=utf-8' },
    json: async () => body,
  }
}

function htmlResponse() {
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'text/html' },
    json: async () => {
      throw new SyntaxError('Unexpected token <')
    },
  }
}

describe('requestPasswordResetEmail', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  it('posts to the resolved API url, not a relative /api path', async () => {
    fetch.mockResolvedValue(jsonResponse({
      success: true,
      message: 'If an account exists, a reset email is on the way.',
    }))

    const result = await requestPasswordResetEmail('owner@example.com')

    expect(fetch).toHaveBeenCalledWith(
      'https://knockscout.app/api/auth-password-reset-request',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(result.success).toBe(true)
  })

  it('rejects a 200 HTML body so the UI cannot show success', async () => {
    fetch.mockResolvedValue(htmlResponse())
    await expect(requestPasswordResetEmail('owner@example.com')).rejects.toMatchObject({
      code: 'auth/internal-error',
    })
  })

  it('rejects JSON that is not a success body', async () => {
    fetch.mockResolvedValue(jsonResponse({ ok: true }))
    await expect(requestPasswordResetEmail('owner@example.com')).rejects.toMatchObject({
      code: 'auth/internal-error',
    })
  })
})
