import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'node_modules') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else if (/\.(js|jsx)$/.test(name)) out.push(path)
  }
  return out
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
}

/** A fetch whose first argument is a relative /api URL. Capacitor serves those from the bundle. */
const RELATIVE_API_FETCH = /fetch\s*\(\s*(['"`])\/api(?:\/|['"`])/

describe('relative /api fetches', () => {
  it('fails when production source calls fetch with a raw /api URL', () => {
    const hits = []
    for (const file of walk(SRC_ROOT)) {
      const source = stripComments(readFileSync(file, 'utf8'))
      if (RELATIVE_API_FETCH.test(source)) {
        hits.push(relative(SRC_ROOT, file))
      }
    }
    expect(hits).toEqual([])
  })
})
