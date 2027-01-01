import { afterAll, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { memory, envBackup } = vi.hoisted(() => {
  const backup = {
    REDIS_URL: process.env.REDIS_URL,
    KV_REST_API_URL: process.env.KV_REST_API_URL,
    KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
  }
  delete process.env.KV_REST_API_URL
  delete process.env.KV_REST_API_TOKEN
  process.env.REDIS_URL = 'redis://127.0.0.1:6379'
  return { memory: new Map(), envBackup: backup }
})

vi.mock('redis', () => ({
  createClient(options) {
    if (!options?.url || !String(options.url).startsWith('redis://')) {
      throw new Error('expected a REDIS_URL')
    }
    return {
      on() { return this },
      async connect() {},
      async get(key) {
        return memory.has(key) ? memory.get(key) : null
      },
      async set(key, value) {
        if (typeof value !== 'string') throw new TypeError('node-redis set expects a string')
        memory.set(key, value)
        return 'OK'
      },
      async incrBy(key, amount) {
        const next = Number(memory.get(key) || 0) + amount
        memory.set(key, String(next))
        return next
      },
      async expire() { return 1 },
      async ttl() { return 3600 },
    }
  },
}))

import handler from '../../privacy-request.js'

afterAll(() => {
  if (envBackup.REDIS_URL == null) delete process.env.REDIS_URL
  else process.env.REDIS_URL = envBackup.REDIS_URL
  if (envBackup.KV_REST_API_URL == null) delete process.env.KV_REST_API_URL
  else process.env.KV_REST_API_URL = envBackup.KV_REST_API_URL
  if (envBackup.KV_REST_API_TOKEN == null) delete process.env.KV_REST_API_TOKEN
  else process.env.KV_REST_API_TOKEN = envBackup.KV_REST_API_TOKEN
})

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
  }
}

function walkJs(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walkJs(path, out)
    else if (name.endsWith('.js')) out.push(path)
  }
  return out
}

describe('POST /api/privacy-request', () => {
  it('stores a request when only REDIS_URL is set', async () => {
    expect(process.env.KV_REST_API_URL).toBeUndefined()
    expect(process.env.KV_REST_API_TOKEN).toBeUndefined()
    expect(process.env.REDIS_URL).toMatch(/^redis:\/\//)

    const res = mockRes()
    await handler({
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.8' },
      body: { email: 'Person@Example.com', message: 'Please delete my account', kind: 'deletion' },
    }, res)

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ ok: true })
    const stored = JSON.parse(memory.get('privacy_requests'))
    expect(stored).toHaveLength(1)
    expect(stored[0].email).toBe('person@example.com')
    expect(stored[0].kind).toBe('deletion')
  })

  it('api handlers that mention the KV REST token also accept REDIS_URL', () => {
    const offenders = walkJs(fileURLToPath(new URL('../..', import.meta.url))).filter((path) => {
      const text = readFileSync(path, 'utf8')
      return text.includes('KV_REST_API_URL') && !text.includes('REDIS_URL')
    })
    expect(offenders).toEqual([])
  })
})
