function checkWidth(count: number): void {
  if (!Number.isInteger(count) || count < 0 || count > 32) throw new RangeError('Invalid bit width')
}

export class BitReader {
  #offset = 0

  constructor(private readonly bytes: Uint8Array, private readonly length = bytes.length * 8) {
    if (!Number.isSafeInteger(length) || length < 0 || length > bytes.length * 8) {
      throw new RangeError('Invalid bit length')
    }
  }

  get offset(): number { return this.#offset }
  remaining(): number { return this.length - this.#offset }

  seek(offset: number): void {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > this.length) {
      throw new RangeError('Invalid bit offset')
    }
    this.#offset = offset
  }

  readBits(count: number): number {
    checkWidth(count)
    if (count > this.remaining()) throw new RangeError('Bitstream underflow')
    let value = 0
    for (let i = 0; i < count; i++) {
      const bit = this.#offset++
      value = (value << 1) | ((this.bytes[Math.floor(bit / 8)]! >>> (7 - bit % 8)) & 1)
    }
    return value >>> 0
  }
}

export class BitWriter {
  readonly #bytes: number[] = []
  #offset = 0

  get offset(): number { return this.#offset }

  writeBits(value: number, count: number): void {
    checkWidth(count)
    if (!Number.isInteger(value) || value < 0 || value >= 2 ** count) {
      throw new RangeError('Value does not fit bit width')
    }
    for (let i = count - 1; i >= 0; i--) {
      const bit = this.#offset++
      const byte = Math.floor(bit / 8)
      this.#bytes[byte] = (this.#bytes[byte] ?? 0) | (((value >>> i) & 1) << (7 - bit % 8))
    }
  }

  toBytes(): Uint8Array { return Uint8Array.from(this.#bytes) }
}
