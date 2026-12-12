import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Vercel applies every matching `headers` rule (`continue: true`).
 * A later rule replaces an earlier value for the same header name.
 * @vercel/routing-utils compiles `source` with path-to-regexp 6.1.0
 * (strict, sensitive) and then unescapes slashes. This compiles that
 * subset: literals, and a `/` glued to a following `(...)` group.
 */
function headerSourceRegex(source) {
  let out = ''
  let i = 0
  while (i < source.length) {
    if (source[i] === ':' || source[i] === '*' || source[i] === '?') {
      throw new Error(`unsupported vercel header source: ${source}`)
    }
    if (source[i] === '/' && source[i + 1] === '(') {
      const group = readGroup(source, i + 1)
      out += `(?:/${group})`
      i += 1 + group.length
      continue
    }
    if (source[i] === '(') {
      const group = readGroup(source, i)
      out += group
      i += group.length
      continue
    }
    out += '.*+^${}[]|\\'.includes(source[i]) ? `\\${source[i]}` : source[i]
    i += 1
  }
  return new RegExp(`^${out}$`)
}

function readGroup(source, start) {
  let depth = 0
  let i = start
  while (i < source.length) {
    if (source[i] === '\\') {
      i += 2
      continue
    }
    if (source[i] === '(') depth += 1
    else if (source[i] === ')') {
      depth -= 1
      if (depth === 0) return source.slice(start, i + 1)
    }
    i += 1
  }
  throw new Error(`unclosed group in vercel header source: ${source}`)
}

function ruleMatchesRequest(rule, pathname, searchParams) {
  if (!headerSourceRegex(rule.source).test(pathname)) return false
  for (const check of rule.has || []) {
    if (check.type !== 'query') continue
    if (!searchParams.has(check.key)) return false
    if (check.value != null && searchParams.get(check.key) !== check.value) return false
  }
  return true
}

export function effectiveVercelHeaders(config, pathname, search = '') {
  const searchParams = new URLSearchParams(String(search || '').replace(/^\?/, ''))
  const headers = {}
  for (const rule of config.headers || []) {
    if (!ruleMatchesRequest(rule, pathname, searchParams)) continue
    for (const header of rule.headers || []) headers[header.key] = header.value
  }
  return headers
}

const config = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8'))

describe('public document framing headers', () => {
  it('compiles vercel header sources like path-to-regexp 6.1.0', () => {
    expect(headerSourceRegex('/q/(.*)').source).toBe(String.raw`^\/q(?:\/(.*))$`)
    expect(headerSourceRegex('/((?!api/|assets/|sw\\.js).*)').source).toBe(String.raw`^(?:\/((?!api\/|assets\/|sw\.js).*))$`)
    expect(headerSourceRegex('/index.html').source).toBe(String.raw`^\/index\.html$`)
  })

  it('serves frame-ancestors and X-Frame-Options on /q/abc without framing the app', () => {
    const root = effectiveVercelHeaders(config, '/')
    const home = effectiveVercelHeaders(config, '/index.html')
    const quote = effectiveVercelHeaders(config, '/q/abc')
    const report = effectiveVercelHeaders(config, '/r/abc')
    const form = effectiveVercelHeaders(config, '/s/abc')

    expect(root['Content-Security-Policy']).toContain("script-src 'self'")
    expect(root['Content-Security-Policy']).not.toContain('frame-ancestors')
    expect(root['X-Frame-Options']).toBeUndefined()
    expect(home['Content-Security-Policy']).not.toContain('frame-ancestors')
    expect(home['X-Frame-Options']).toBeUndefined()

    for (const headers of [quote, report, form]) {
      expect(headers['Content-Security-Policy']).toBe(`${root['Content-Security-Policy']}; frame-ancestors 'none'`)
      expect(headers['X-Frame-Options']).toBe('DENY')
      expect(headers['X-Robots-Tag']).toBe('noindex, nofollow')
      expect(headers['X-Content-Type-Options']).toBe('nosniff')
    }
  })

  it('frames and noindexes /?form= without framing the app or OAuth on /', () => {
    const root = effectiveVercelHeaders(config, '/')
    const home = effectiveVercelHeaders(config, '/index.html')
    const oauth = effectiveVercelHeaders(config, '/', 'apiKey=firebase&authType=signInViaPopup')
    const form = effectiveVercelHeaders(config, '/', 'form=tok')
    const formHtml = effectiveVercelHeaders(config, '/index.html', 'form=tok')

    for (const headers of [root, home, oauth]) {
      expect(headers['Content-Security-Policy']).not.toContain('frame-ancestors')
      expect(headers['X-Frame-Options']).toBeUndefined()
      expect(headers['X-Robots-Tag']).toBeUndefined()
    }
    for (const headers of [form, formHtml]) {
      expect(headers['Content-Security-Policy']).toBe(`${root['Content-Security-Policy']}; frame-ancestors 'none'`)
      expect(headers['X-Frame-Options']).toBe('DENY')
      expect(headers['X-Robots-Tag']).toBe('noindex, nofollow')
    }
  })
})
