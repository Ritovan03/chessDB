import { create } from 'zustand'
import type { TableSchema } from '../src/catalog/schema/table-schema.js'
import type { RowRef } from '../src/records/versions/history.js'
import type { QueryResult } from '../src/sql/executor/query.js'
import { api, type Page, type PageInfo, type Trace } from './api.js'

type Table = Pick<TableSchema, 'tableId' | 'name'>
type Result = QueryResult & { elapsedMs: number; snapshot: string }
type Status = { state: string; mode: string; writable: boolean; snapshot: string; issues: { code: string }[] }
type Version = { source: RowRef; state: 'live' | 'deleted' }
export type Selection = { source: RowRef; column: string | null; chunk: number }

interface WorkbenchState {
  tables: Table[]
  schema: TableSchema | null
  pages: PageInfo[]
  status: Status | null
  storageError: string
  sql: string
  busy: boolean
  rebuilding: boolean
  result: Result | null
  queryError: string
  inspection: { page: Page; trace: Trace | null } | null
  history: Version[]
  inspectError: string
  loading: boolean
  refresh: number
  setSql(sql: string): void
  refreshData(): void
  loadStatus(signal: AbortSignal): Promise<void>
  loadTable(table: number | null, signal: AbortSignal): Promise<void>
  loadInspection(selection: Selection | null, table: number | null, page: number | null, signal: AbortSignal): Promise<void>
  run(): Promise<RowRef | undefined>
  rebuild(): Promise<void>
}

function message(error: unknown) { return error instanceof Error ? error.message : 'Request failed' }

export const useWorkbench = create<WorkbenchState>((set, get) => ({
  tables: [], schema: null, pages: [], status: null, storageError: '',
  sql: 'SELECT * FROM users;', busy: false, rebuilding: false, result: null, queryError: '',
  inspection: null, history: [], inspectError: '', loading: false, refresh: 0,
  setSql: (sql) => set({ sql }),
  refreshData: () => set((state) => ({ refresh: state.refresh + 1 })),
  async loadStatus(signal) {
    try {
      const status = await api<Status>('/storage/status', { signal })
      if (signal.aborted) return
      set({ status, storageError: '' })
      const tables = status.state === 'ready' ? await api<Table[]>('/tables', { signal }) : []
      if (!signal.aborted) set({ tables })
    } catch (error) {
      if (!signal.aborted) set({ storageError: message(error) })
    }
  },
  async loadTable(table, signal) {
    set({ schema: null, pages: [] })
    if (table === null) return
    try {
      const [schema, pages] = await Promise.all([
        api<TableSchema>('/tables/' + table, { signal }),
        api<PageInfo[]>('/tables/' + table + '/pages', { signal }),
      ])
      if (!signal.aborted) set({ schema, pages })
    } catch (error) {
      if (!signal.aborted) set({ inspectError: message(error) })
    }
  },
  async loadInspection(selection, table, page, signal) {
    set({ inspection: null, inspectError: '', history: [], loading: false })
    if (!selection && (table === null || page === null)) return
    set({ loading: true })
    try {
      if (selection) {
        const { source, chunk } = selection
        const path = '/records/' + source.tableId + '/' + source.rowId
        const [trace, history] = await Promise.all([
          api<Trace>(path + '/trace?version=' + source.version + '&chunk=' + chunk, { signal }),
          api<Version[]>(path + '/history', { signal }),
        ])
        if (!signal.aborted) set({ history, inspection: { page: trace.page, trace } })
      } else {
        const result = await api<Page>('/tables/' + table + '/pages/' + page, { signal })
        if (!signal.aborted) set({ inspection: { page: result, trace: null } })
      }
    } catch (error) {
      if (!signal.aborted) set({ inspectError: message(error) })
    } finally {
      if (!signal.aborted) set({ loading: false })
    }
  },
  async run() {
    const { sql, busy } = get()
    if (busy || !sql.trim()) return undefined
    set({ busy: true, queryError: '' })
    try {
      const result = await api<Result>('/query', { body: { sql } })
      set((state) => ({ result, refresh: state.refresh + 1 }))
      return result.source
    } catch (error) {
      set({ queryError: message(error) })
      return undefined
    } finally { set({ busy: false }) }
  },
  async rebuild() {
    if (get().rebuilding) return
    set({ rebuilding: true })
    try {
      const status = await api<Status>('/storage/rebuild', { body: {} })
      set({ status, storageError: '' })
    } catch (error) {
      set({ storageError: message(error) })
    } finally {
      set((state) => ({ rebuilding: false, refresh: state.refresh + 1 }))
    }
  },
}))
