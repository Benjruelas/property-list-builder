import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const config = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8'))

function sourceMatches(source, pathname) {
  return new RegExp(`^${source}$`).test(pathname)
}

/** Comments may name res.json(); the assertion is about call sites. */
function stripComments(source) {
  let out = ''
  let i = 0
  while (i < source.length) {
    const c = source[i]
    const next = source[i + 1]
    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1
      continue
    }
    if (c === '/' && next === '*') {
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c
      out += c
      i += 1
      while (i < source.length) {
        if (source[i] === '\\') {
          out += source[i] + (source[i + 1] || '')
          i += 2
          continue
        }
        out += source[i]
        if (source[i] === quote) {
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    out += c
    i += 1
  }
  return out
}

describe('conditional GET keeps CORS headers WebKit can see', () => {
  it('does not answer pipelines or leads with a 304 or a standard ETag', () => {
    const pipelines = readFileSync(new URL('../../pipelines.js', import.meta.url), 'utf8')
    const leads = readFileSync(new URL('../../leads.js', import.meta.url), 'utf8')
    const clientPipelines = readFileSync(new URL('../../../src/utils/pipelines.js', import.meta.url), 'utf8')
    const clientLeads = readFileSync(new URL('../../../src/utils/leads.js', import.meta.url), 'utf8')
    for (const source of [pipelines, leads]) {
      const code = stripComments(source)
      expect(code).not.toContain('status(304)')
      expect(code).not.toMatch(/\bres\.json\s*\(/)
      expect(code).not.toMatch(/\.status\s*\([^)]*\)\s*\.json\s*\(/)
      expect(code).not.toMatch(/\bres\.send\s*\(/)
      expect(code).not.toMatch(/setHeader\(\s*['"]ETag['"]/i)
      expect(source).toContain('If-None-Match')
      expect(code).toContain('sendJson(')
    }
    for (const source of [clientPipelines, clientLeads]) {
      expect(source).not.toContain('status === 304')
      expect(source).not.toContain('If-None-Match')
    }
    const dataVersion = readFileSync(new URL('../dataVersion.js', import.meta.url), 'utf8')
    expect(pipelines).toContain('applyAuthedJsonResponseHeaders')
    expect(leads).toContain('applyAuthedJsonResponseHeaders')
    expect(pipelines).toContain('X-Data-Version')
    expect(leads).toContain('X-Data-Version')
    expect(dataVersion).toContain("res.setHeader('Cache-Control', 'private, no-store')")
    expect(dataVersion).toContain("res.setHeader('Access-Control-Expose-Headers', 'X-Data-Version')")
    expect(dataVersion).not.toContain('if-none-match')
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
