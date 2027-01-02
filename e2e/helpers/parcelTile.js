/** Minimal Mapbox Vector Tile with one parcel covering the whole tile. */

function encodeVarint(value) {
  const bytes = []
  let next = value >>> 0
  while (next > 0x7f) {
    bytes.push((next & 0x7f) | 0x80)
    next >>>= 7
  }
  bytes.push(next)
  return Buffer.from(bytes)
}

function encodeKey(field, wire) {
  return encodeVarint((field << 3) | wire)
}

function encodeBytes(field, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload)
  return Buffer.concat([encodeKey(field, 2), encodeVarint(body.length), body])
}

function encodeString(field, value) {
  return encodeBytes(field, Buffer.from(String(value), 'utf8'))
}

function encodeUint(field, value) {
  return Buffer.concat([encodeKey(field, 0), encodeVarint(value)])
}

function zigzag(n) {
  return (n << 1) ^ (n >> 31)
}

function geometryFullTile(extent = 4096) {
  const commands = [
    encodeVarint((1 << 3) | 1), // MoveTo, count 1
    encodeVarint(zigzag(0)),
    encodeVarint(zigzag(0)),
    encodeVarint((3 << 3) | 2), // LineTo, count 3
    encodeVarint(zigzag(extent)),
    encodeVarint(zigzag(0)),
    encodeVarint(zigzag(0)),
    encodeVarint(zigzag(extent)),
    encodeVarint(zigzag(-extent)),
    encodeVarint(zigzag(0)),
    encodeVarint((1 << 3) | 7), // ClosePath
  ]
  return Buffer.concat(commands)
}

function valueString(text) {
  return encodeString(1, text)
}

/**
 * @param {{ lrid?: string, parcelid?: string, address?: string }} [parcel]
 */
export function buildParcelVectorTile(parcel = {}) {
  const lrid = parcel.lrid || 'e2e-parcel-1'
  const parcelid = parcel.parcelid || lrid
  const address = parcel.address || '100 Main St'
  const keys = ['lrid', 'parcelid', 'parceladdr']
  const values = [lrid, parcelid, address]

  const feature = Buffer.concat([
    encodeUint(1, 1),
    encodeBytes(2, Buffer.concat([
      encodeVarint(0), encodeVarint(0),
      encodeVarint(1), encodeVarint(1),
      encodeVarint(2), encodeVarint(2),
    ])),
    encodeUint(3, 3),
    encodeBytes(4, geometryFullTile()),
  ])

  const layer = (name) => Buffer.concat([
    encodeString(1, name),
    encodeBytes(2, feature),
    ...keys.map((key) => encodeString(3, key)),
    ...values.map((value) => encodeBytes(4, valueString(value))),
    encodeUint(5, 4096),
    encodeUint(15, 2),
  ])

  return Buffer.concat([
    encodeBytes(3, layer('parcels')),
    encodeBytes(3, layer('parcel_us')),
  ])
}
