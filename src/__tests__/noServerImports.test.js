import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const IMPORT_RE = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules') continue
      walk(full, files)
      continue
    }
    if (/\.(js|jsx)$/.test(entry) && !/\.test\.(js|jsx)$/.test(entry)) {
      files.push(full)
    }
  }
  return files
}

function isServerApiImport(specifier) {
  const value = String(specifier || '')
  if (value === 'api' || value.startsWith('api/')) return true
  if (value.includes('/api/') || value.endsWith('/api')) return true
  return /(?:^|\/)\.\.\/(?:\.\.\/)*api\//.test(value)
}

describe('client code does not import server-only api modules', () => {
  it('fails if any src/ file outside tests imports from api/', () => {
    const offenders = []
    for (const file of walk(SRC_ROOT)) {
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(IMPORT_RE)) {
        if (isServerApiImport(match[1])) {
          offenders.push(`${path.relative(SRC_ROOT, file)} -> ${match[1]}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
