import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const config = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8'))

function sourceMatches(source, pathname) {
  return new RegExp(`^${source}$`).test(pathname)
}

describe('conditional GET keeps CORS headers WebKit can see', () => {
  it('does not answer pipelines or leads with a 304', () => {
    const pipelines = readFileSync(new URL('../../pipelines.js', import.meta.url), 'utf8')
    const leads = readFileSync(new URL('../../leads.js', import.meta.url), 'utf8')
    expect(pipelines).not.toContain('status(304)')
    expect(leads).not.toContain('status(304)')
  })
})

describe('www host redirect', () => {
  const rule = config.redirects.find((entry) =>
    entry.has?.some((check) => check.type === 'host' && check.value === 'www.knockscout.app'),
  )

  it('leaves /api on www so the function can send Access-Control-Allow-Origin', () => {
    expect(rule).toBeTruthy()
    expect(sourceMatches(rule.source, '/api/pipelines')).toBe(false)
    expect(sourceMatches(rule.source, '/api/leads')).toBe(false)
    expect(sourceMatches(rule.source, '/api/tiles')).toBe(false)
  })

  it('still sends the app shell to the apex host', () => {
    expect(sourceMatches(rule.source, '/')).toBe(true)
    expect(sourceMatches(rule.source, '/index.html')).toBe(true)
    expect(rule.destination).toBe('https://knockscout.app/$1')
    expect(rule.permanent).toBe(true)
  })
})
