import { SerializationError } from './serialization-error.js'

export const MAX_UVAR = 0xffff_ffff
export const MIN_INT32 = -0x8000_0000
export const MAX_INT32 = 0x7fff_ffff

export function readUvar(readByte: () => number, start: number): number {
  let value = 0
  for (let index = 0; ; index++) {
    const byte = readByte()
    if (index === 4 && byte > 0x0f) {
      throw new SerializationError('Unsigned LEB128 overflow', start)
    }
    // Number arithmetic preserves the full unsigned range, including bit 31.
    value += (byte & 0x7f) * 2 ** (7 * index)
    if (byte < 0x80) {
      if (index > 0 && byte === 0) throw new SerializationError('Non-canonical unsigned LEB128', start)
      return value
    }
  }
}

export class ByteReader {
  readonly #view: DataView
  #offset = 0

  constructor(private readonly bytes: Uint8Array) {
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  get offset(): number {
    return this.#offset
  }

  get remaining(): number {
    return this.bytes.length - this.#offset
  }

  #take(length: number): number {
    const start = this.#offset
    if (!Number.isSafeInteger(length) || length < 0) {
      throw new SerializationError('Invalid byte length', start)
    }
    if (length > this.remaining) {
      throw new SerializationError('Truncated input', start)
    }
    this.#offset += length
    return start
  }

  readUint8(): number {
    return this.#view.getUint8(this.#take(1))
  }

  readInt32(): number {
    return this.#view.getInt32(this.#take(4), false)
  }

  readBytes(length: number): Uint8Array {
    const start = this.#take(length)
    return this.bytes.subarray(start, this.#offset)
  }

  readUvar(): number {
    return readUvar(() => this.readUint8(), this.offset)
  }
}

export class ByteWriter {
  #bytes: Uint8Array<ArrayBuffer>
  #view: DataView
  #offset = 0

  constructor(private readonly limit = MAX_UVAR) {
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > MAX_UVAR) {
      throw new SerializationError('Invalid byte limit', 0)
    }
    this.#bytes = new Uint8Array(Math.min(64, limit))
    this.#view = new DataView(this.#bytes.buffer)
  }

  get offset(): number {
    return this.#offset
  }

  #reserve(length: number): number {
    const start = this.#offset
    const end = start + length
    if (end > this.limit) throw new SerializationError('Byte limit exceeded', start)
    if (end > this.#bytes.length) {
      const capacity = Math.min(this.limit, Math.max(end, this.#bytes.length * 2))
      const bytes = new Uint8Array(capacity)
      bytes.set(this.#bytes)
      this.#bytes = bytes
      this.#view = new DataView(bytes.buffer)
    }
    this.#offset = end
    return start
  }

  writeUint8(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) {
      throw new SerializationError('Expected an unsigned byte', this.offset)
    }
    const start = this.#reserve(1)
    this.#view.setUint8(start, value)
  }

  writeInt32(value: number): void {
    if (!Number.isInteger(value) || value < MIN_INT32 || value > MAX_INT32) {
      throw new SerializationError('Expected a signed INT32', this.offset)
    }
    const start = this.#reserve(4)
    this.#view.setInt32(start, value, false)
  }

  writeUvar(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > MAX_UVAR) {
      throw new SerializationError('Expected an unsigned 32-bit integer', this.offset)
    }
    const length = Math.max(1, Math.ceil((32 - Math.clz32(value)) / 7))
    const start = this.#reserve(length)
    for (let index = 0; index < length - 1; index++) {
      this.#bytes[start + index] = (value & 0x7f) | 0x80
      value >>>= 7
    }
    this.#bytes[start + length - 1] = value
  }

  writeBytes(bytes: Uint8Array): void {
    const start = this.#reserve(bytes.length)
    this.#bytes.set(bytes, start)
  }

  finish(): Uint8Array {
    return this.#bytes.slice(0, this.offset)
  }
}
