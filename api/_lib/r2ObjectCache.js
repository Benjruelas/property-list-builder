import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'

let client

function configured() {
  return Boolean(
    process.env.R2_ACCOUNT_ID
    && process.env.R2_ACCESS_KEY_ID
    && process.env.R2_SECRET_ACCESS_KEY
    && process.env.R2_BUCKET_NAME,
  )
}

function s3() {
  if (client) return client
  client = new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  })
  return client
}

export async function getR2Object(key, ttlMs) {
  if (!configured()) return null
  try {
    const res = await s3().send(new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
    }))
    const age = Date.now() - (res.LastModified?.getTime() ?? 0)
    if (ttlMs && age > ttlMs) return null
    const chunks = []
    for await (const chunk of res.Body) chunks.push(chunk)
    return Buffer.concat(chunks)
  } catch (error) {
    if (error?.name === 'NoSuchKey' || error?.$metadata?.httpStatusCode === 404) return null
    throw error
  }
}

export function putR2Object(key, body, contentType) {
  if (!configured()) return Promise.resolve()
  return s3().send(new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    Body: body,
    ContentType: contentType,
  }))
}

/** Read the versioned object, then the legacy key, copying a legacy hit forward. */
export async function readVersionedObject({ get, put, key, legacyKey }) {
  const current = await get(key)
  if (current != null) return current
  if (!legacyKey) return null
  const legacy = await get(legacyKey)
  if (legacy == null) return null
  Promise.resolve(put(key, legacy)).catch(() => {})
  return legacy
}
