export class SerializationError extends Error {
  constructor(
    readonly detail: string,
    readonly byteOffset: number | null,
    readonly column: string | null = null,
    options?: ErrorOptions,
  ) {
    const field = column === null ? '' : `Column ${JSON.stringify(column)}: `
    const location = byteOffset === null ? '' : ` at byte ${byteOffset}`
    super(`${field}${detail}${location}`, options)
    this.name = 'SerializationError'
  }
}
