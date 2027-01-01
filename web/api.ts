import type { tracedPage } from '../src/api/trace.js'
import type { RowLocation, RowRef } from '../src/records/versions/history.js'
import type { PageKey } from '../src/storage/game-store.js'
import type { Value } from '../src/records/serialization/row.js'

export type Page = ReturnType<typeof tracedPage> & { revision: string }
export type Frame = Page['records'][number]
export type Move = Frame['moves'][number]
export type Span = RowLocation & PageKey & { revision: string; chunk: number }
export type PageInfo = PageKey & { plies: number; revision: string; recordCount: number; sealed: boolean }
export type Trace = {
  source: RowRef; spans: Span[]; page: Page; record: Frame; provenance: 'field' | 'compressed-block'
  row: Record<string, Value> | null
  fields: { column: string; startBit: number; endBit: number }[]
}

export async function api<T>(path: string, options?: { signal?: AbortSignal; body?: object }): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    ...(options?.signal && { signal: options.signal }),
    ...(options?.body && { method: 'POST', body: JSON.stringify(options.body), headers: { 'Content-Type': 'application/json' } }),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error?.message ?? 'The server did not complete the request')
  return data as T
}
