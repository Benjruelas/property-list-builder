/**
 * Shared Redis client for local/dev routes that still open their own connection.
 * An unhandled 'error' event on the client crashes the Node process (Vite / vercel dev).
 */

export function attachRedisSafety(client, label = 'redis') {
  if (!client || typeof client.on !== 'function') return client
  client.on('error', (err) => {
    console.warn(`[${label}] Redis error:`, err?.message || err)
  })
  return client
}

export async function connectRedisClient(label = 'redis') {
  const { createClient } = await import('redis')
  const client = createClient({
    url: process.env.REDIS_URL,
    socket: {
      connectTimeout: 8000,
      reconnectStrategy: (retries) => {
        if (retries > 5) return new Error('Redis reconnect limit')
        return Math.min(retries * 300, 3000)
      },
    },
  })
  attachRedisSafety(client, label)
  await client.connect()
  return client
}
