import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { TableSchema } from '../src/catalog/schema/table-schema.js'
import type { RowRef } from '../src/records/versions/history.js'
import type { QueryResult } from '../src/sql/executor/query.js'
import { api, type Page, type PageInfo, type Trace } from './api.js'
import { Inspector } from './inspector.js'
import './styles.css'

type Table = Pick<TableSchema, 'tableId' | 'name'>
type Result = QueryResult & { elapsedMs: number; snapshot: string }
type Status = { state: string; mode: string; writable: boolean; snapshot: string; issues: { code: string }[] }
type Version = { source: RowRef; state: 'live' | 'deleted' }
type Selection = { source: RowRef; column: string | null; chunk: number }
const samples = [
  ['Read users', 'SELECT * FROM users;'],
  ['Create users', 'CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT);'],
  ['Insert a user', "INSERT INTO users VALUES (1, 'Ada', 21);"],
  ['Filter users', 'SELECT name, age FROM users WHERE age = 21;'],
] as const

function message(error: unknown) { return error instanceof Error ? error.message : 'Request failed' }
function rowUrl(source: RowRef) { return '/records/' + source.tableId + '/' + source.rowId }

function App() {
  const [tables, setTables] = useState<Table[]>([])
  const [table, setTable] = useState<number | null>(null)
  const [schema, setSchema] = useState<TableSchema | null>(null)
  const [pages, setPages] = useState<PageInfo[]>([])
  const [status, setStatus] = useState<Status | null>(null)
  const [storageError, setStorageError] = useState('')
  const [sql, setSql] = useState<string>(samples[0][1])
  const [busy, setBusy] = useState(false)
  const [rebuilding, setRebuilding] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [queryError, setQueryError] = useState('')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [pageNumber, setPageNumber] = useState<number | null>(null)
  const [inspection, setInspection] = useState<{ page: Page; trace: Trace | null } | null>(null)
  const [history, setHistory] = useState<Version[]>([])
  const [inspectError, setInspectError] = useState('')
  const [loading, setLoading] = useState(false)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void api<Status>('/storage/status', { signal }).then((next) => {
      if (!signal.aborted) { setStatus(next); setStorageError('') }
      if (next.state !== 'ready') return []
      return api<Table[]>('/tables', { signal })
    }).then((next) => { if (!signal.aborted) setTables(next) })
      .catch((error: unknown) => { if (!signal.aborted) setStorageError(message(error)) })
    return () => controller.abort()
  }, [refresh])

  useEffect(() => {
    setSchema(null)
    setPages([])
    if (table === null) return
    const controller = new AbortController()
    const { signal } = controller
    void Promise.all([api<TableSchema>('/tables/' + table, { signal }), api<PageInfo[]>('/tables/' + table + '/pages', { signal })])
      .then(([next, list]) => { if (!signal.aborted) { setSchema(next); setPages(list) } })
      .catch((error: unknown) => { if (!signal.aborted) setInspectError(message(error)) })
    return () => controller.abort()
  }, [table, refresh])

  useEffect(() => {
    setInspection(null)
    setInspectError('')
    setHistory([])
    setLoading(false)
    if (!selection && (table === null || pageNumber === null)) return
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    const work = selection
      ? Promise.all([
        api<Trace>(rowUrl(selection.source) + '/trace?version=' + selection.source.version + '&chunk=' + selection.chunk, { signal }),
        api<Version[]>(rowUrl(selection.source) + '/history', { signal }),
      ]).then(([trace, versions]) => {
        if (signal.aborted) return
        setHistory(versions)
        setInspection({ page: trace.page, trace })
      })
      : api<Page>('/tables/' + table + '/pages/' + pageNumber, { signal }).then((page) => {
        if (!signal.aborted) setInspection({ page, trace: null })
      })
    void work.catch((error: unknown) => { if (!signal.aborted) setInspectError(message(error)) })
      .finally(() => { if (!signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [selection, table, pageNumber, refresh])

  async function run() {
    if (busy || !sql.trim()) return
    setBusy(true)
    setQueryError('')
    try {
      const next = await api<Result>('/query', { body: { sql } })
      setResult(next)
      setRefresh((value) => value + 1)
      if (next.source) inspect(next.source, null)
    } catch (error) {
      setQueryError(message(error))
    } finally { setBusy(false) }
  }

  async function rebuild() {
    setRebuilding(true)
    try {
      setStatus(await api<Status>('/storage/rebuild', { body: {} }))
      setStorageError('')
    } catch (error) {
      setStorageError(message(error))
    } finally {
      setRebuilding(false)
      setRefresh((value) => value + 1)
    }
  }

  function inspect(source: RowRef, column: string | null) {
    setTable(source.tableId)
    setSelection({ source, column, chunk: 0 })
    setPageNumber(null)
  }

  const loaded = inspection && (selection
    ? inspection.trace?.source.tableId === selection.source.tableId &&
      inspection.trace.source.rowId === selection.source.rowId &&
      inspection.trace.source.version === selection.source.version &&
      inspection.trace.record.header.chunk === selection.chunk
    : !inspection.trace && inspection.page.key.tableId === table && inspection.page.key.page === pageNumber
  ) ? inspection : null
  const trace = loaded?.trace
  const inspectedValue = selection?.column ? trace?.row?.[selection.column] : undefined
  const valueLabel = typeof inspectedValue === 'string' ? JSON.stringify(inspectedValue.length > 72
    ? inspectedValue.slice(0, 72) + '…' : inspectedValue) : String(inspectedValue)

  return <>
    <header className="masthead">
      <div className="brand"><span aria-hidden="true" className="mark" /><div><h1>LichessDB</h1><p>SQL workbench</p></div></div>
      <div className="storage">
        <span className="storage-label"><i data-ready={status?.state === 'ready' && !rebuilding} />
          {rebuilding ? 'Rebuilding' : status ? (status.mode === 'local' ? 'Local' : 'Lichess') + ' · ' + status.state : 'Connecting'}
        </span>
        <button onClick={() => { void rebuild() }} disabled={rebuilding}>Rebuild</button>
      </div>
    </header>
    {storageError && <p role="alert" className="storage-error">{storageError}</p>}
    {status?.issues.length ? <p role="status" className="storage-error">{status.issues.map(({ code }) => code).join(', ')}</p> : null}
    <main className="workspace">
      <aside className="catalog" aria-label="Database catalog">
        <h2>Tables</h2>
        {tables.length ? <nav aria-label="Tables">
          {tables.map((entry) => <section key={entry.tableId}>
            <button className="table-entry" aria-expanded={table === entry.tableId}
              onClick={() => { setTable(entry.tableId); setSelection(null); setPageNumber(1) }}>{entry.name}</button>
            {schema?.tableId === entry.tableId && <ul>
              {schema.columns.map(({ name, type }, index) => <li key={name}>
                <code>{name}</code><small>{index === schema.primaryKey ? 'PK · ' : ''}{type}</small>
              </li>)}
            </ul>}
          </section>)}
        </nav> : <p className="empty">Run CREATE TABLE to start a game.</p>}
      </aside>
      <div className="workbench">
        <section className="panel editor" aria-labelledby="editor-title">
          <div className="panel-heading"><h2 id="editor-title">SQL editor</h2>
            <select aria-label="Sample statement" value="" onChange={(event) => {
              const sample = samples[Number(event.target.value)]
              if (sample) setSql(sample[1])
            }}>
              <option disabled value="">Sample SQL</option>
              {samples.map(([label], index) => <option value={index} key={label}>{label}</option>)}
            </select>
          </div>
          <label className="sr-only" htmlFor="sql">SQL statement</label>
          <textarea id="sql" value={sql} spellCheck={false} onChange={(event) => setSql(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void run() }
            }} />
          <div className="editor-actions">
            <button className="primary" onClick={() => { void run() }} disabled={busy || rebuilding || !sql.trim()}>
              {busy ? 'Running…' : 'Run query'}
            </button>
            <kbd>Ctrl / ⌘ + Enter</kbd>
          </div>
          {queryError && <p role="alert" className="error">{queryError}</p>}
        </section>
        <section className="panel" aria-labelledby="results-title">
          <div className="panel-heading"><h2 id="results-title">Results</h2>
            {result && <span className="metrics">{result.columns.length ? result.rows.length + (result.rows.length === 1 ? ' row' : ' rows') :
              result.affected ? result.affected + ' affected' : 'Statement complete'} · {result.elapsedMs.toFixed(1)} ms</span>}
          </div>
          {result?.columns.length ? <div className="result-scroll"><table>
            <thead><tr>{result.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
            <tbody>{result.rows.map(({ values, source }) => <tr key={source.rowId}>
              {values.map((value, index) => {
                const column = result.columns[index]!
                const picked = selection?.source.tableId === source.tableId && selection.source.rowId === source.rowId &&
                  selection.source.version === source.version && selection.column === column
                return <td key={column}><button aria-pressed={picked} onClick={() => inspect(source, column)}>
                  {value === '' ? <span className="empty-value">Empty string</span> : String(value)}
                </button></td>
              })}
            </tr>)}</tbody>
          </table>{!result.rows.length && <p className="empty">No rows match this query.</p>}</div> :
            <p className="empty">{result ? 'Run SELECT to view stored values.' : 'Run a SQL statement to see its result.'}</p>}
        </section>
        <section className="panel replay" aria-labelledby="replay-title">
          <div className="panel-heading"><h2 id="replay-title">Move inspector</h2>
            {selection && <span className="metrics">Row {selection.source.rowId} · Version {selection.source.version}
              {selection.column ? ' · ' + selection.column : ''}{inspectedValue === undefined ? '' : ' = ' + valueLabel}
              {trace?.row === null ? ' · Deleted' : ''}
            </span>}
          </div>
          {(pages.length > 0 || history.length > 0) && <div className="inspect-actions">
            {pages.length > 0 && <label>Page<select aria-label="Page" value={loaded?.page.key.page ?? pageNumber ?? ''}
              onChange={(event) => { setSelection(null); setPageNumber(Number(event.target.value)) }}>
              <option value="" disabled>Choose a page</option>
              {pages.map(({ page, plies }) => <option value={page} key={page}>{page} · {plies} plies</option>)}
            </select></label>}
            {selection && history.length > 0 && <label>Version<select aria-label="Version" value={selection.source.version} onChange={(event) => {
              const version = history.find(({ source }) => source.version === Number(event.target.value))
              if (version) inspect(version.source, selection.column)
            }}>
              {history.map(({ source, state }) => <option key={source.version} value={source.version}>v{source.version}{state === 'deleted' ? ' · Deleted' : ''}</option>)}
            </select></label>}
            {selection && trace && trace.spans.length > 1 && <label>Part
              <select aria-label="Part" value={selection.chunk} onChange={(event) => setSelection({ ...selection, chunk: Number(event.target.value) })}>
                {trace.spans.map(({ chunk, page }) => <option key={chunk} value={chunk}>{chunk + 1} · Page {page}</option>)}
              </select>
            </label>}
          </div>}
          {inspectError && <p role="alert" className="error">{inspectError} <button onClick={() => setRefresh((value) => value + 1)}>Refresh</button></p>}
          {loading && <p role="status" className="empty">Replaying verified moves…</p>}
          {loaded && <Inspector key={loaded.page.revision + '/' + (selection?.column ?? '') + '/' + (selection?.source.version ?? '')}
            {...loaded} column={selection?.column ?? null} />}
          {!loaded && !inspectError && !loading && <p className="empty">Select a result cell or a table page to replay its moves.</p>}
        </section>
      </div>
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
