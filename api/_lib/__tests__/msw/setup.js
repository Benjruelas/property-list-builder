import { afterAll, afterEach, beforeAll } from 'vitest'
import { server } from './server.js'
import { resetUpstreamMocks } from './upstreamState.js'

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'bypass' })
})

afterEach(() => {
  server.resetHandlers()
  resetUpstreamMocks()
})

afterAll(() => {
  server.close()
})
