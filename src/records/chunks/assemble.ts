import { crc32, inflateSync } from 'node:zlib'
import { DatabaseError } from '../../errors.js'
import { invalidFrame, MAX_OBJECT_BYTES, type FrameHeader } from '../framing/format.js'

interface Part {
  header: Readonly<FrameHeader>
  payload: Uint8Array | readonly number[]
  ordinal: number
}

export function* assemble<T extends Part>(parts: Iterable<T & { page: number }>) {
  let pending: (T & { page: number })[] = []
  for (const part of parts) {
    const { header } = part
    const first = pending[0]
    if (header.chunk !== pending.length || (first && (
      part.page !== first.page + pending.length || part.ordinal !== 1 ||
      header.kind !== first.header.kind || header.schemaVersion !== first.header.schemaVersion ||
      header.rowId !== first.header.rowId || header.version !== first.header.version ||
      header.flags !== first.header.flags || header.count !== first.header.count ||
      header.wholeCrc !== first.header.wholeCrc || header.originalLength !== first.header.originalLength
    ))) invalidFrame('Missing, conflicting or interleaved record parts')

    pending.push(part)
    if (header.count !== pending.length) continue

    if (pending.reduce((total, entry) => total + entry.payload.length, 0) > MAX_OBJECT_BYTES) {
      invalidFrame('Stored payload exceeds the object byte limit')
    }
    const encoded = Buffer.concat(pending.map(({ payload }) => Buffer.from(payload)))
    let payload: Buffer = encoded
    if (header.flags & 1) {
      try {
        const inflated = inflateSync(encoded, { maxOutputLength: header.originalLength!, info: true }) as unknown as {
          engine: { bytesWritten: number }; buffer: Buffer
        }
        if (inflated.engine.bytesWritten !== encoded.length) invalidFrame('Trailing bytes after the zlib stream')
        payload = inflated.buffer
      } catch (cause) {
        throw new DatabaseError('INVALID_DATA', 'Invalid compressed payload', { cause })
      }
    }
    if (header.flags && (payload.length !== header.originalLength || crc32(payload) !== header.wholeCrc)) {
      invalidFrame('Whole-record length or checksum mismatch')
    }
    yield { header: pending[0]!.header, payload, parts: pending }
    pending = []
  }
  if (pending.length) invalidFrame('Incomplete multipart record')
}
