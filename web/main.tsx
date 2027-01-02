import { useEffect, useMemo } from 'react'
import { BrowserRouter, Link, useSearchParams } from 'react-router-dom'
import { createRoot } from 'react-dom/client'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import ArrowUpRight from 'lucide-react/icons/arrow-up-right'
import ChevronDown from 'lucide-react/icons/chevron-down'
import Database from 'lucide-react/icons/database'
import FileCode2 from 'lucide-react/icons/file-code-2'
import KeyRound from 'lucide-react/icons/key-round'
import LayoutGrid from 'lucide-react/icons/layout-grid'
import List from 'lucide-react/icons/list'
import Play from 'lucide-react/icons/play'
import RefreshCw from 'lucide-react/icons/refresh-cw'
import ScanLine from 'lucide-react/icons/scan-line'
import SquareTerminal from 'lucide-react/icons/square-terminal'
import Table2 from 'lucide-react/icons/table-2'
import type { RowRef } from '../src/records/versions/history.js'
import { useWorkbench, type Selection } from './store.js'
import { Inspector, ReplayBoard } from './inspector.js'
import { ThemeToggle } from './theme-toggle.js'
import './styles.css'

const samples = [
  ['Read users', 'SELECT * FROM users;'],
  ['Create users', 'CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT);'],
  ['Insert a user', "INSERT INTO users VALUES (1, 'Ada', 21);"],
  ['Filter users', 'SELECT name, age FROM users WHERE age = 21;'],
] as const

function App() {
  const [params, setParams] = useSearchParams()
  const route = params.toString()
  const { tables, schema, pages, status, storageError, sql, busy, rebuilding, result, queryError,
    inspection, history, inspectError, loading, refresh, setSql, refreshData,
    loadStatus, loadTable, loadInspection, rebuild } = useWorkbench()
  const { table, pageNumber, selection } = useMemo(() => {
    const query = new URLSearchParams(route)
    const number = (name: string, min: number, max: number) => {
      const text = query.get(name)
      if (!text || !/^(?:0|[1-9][0-9]*)$/.test(text)) return null
      const value = Number(text)
      return Number.isSafeInteger(value) && value >= min && value <= max ? value : null
    }
    const table = number('table', 1, 0xffffffff)
    const rowId = number('row', 0, 0x7fffffff)
    const version = number('version', 1, 0xffffffff)
    const chunk = number('chunk', 0, 255) ?? 0
    const selection: Selection | null = table !== null && rowId !== null && version !== null
      ? { source: { tableId: table, rowId, version }, column: query.get('column'), chunk } : null
    return { table, pageNumber: number('page', 1, 0xffffffff), selection }
  }, [route])
  useEffect(() => {
    const controller = new AbortController()
    void loadStatus(controller.signal)
    return () => controller.abort()
  }, [refresh, loadStatus])
  useEffect(() => {
    const controller = new AbortController()
    void loadTable(table, controller.signal)
    return () => controller.abort()
  }, [table, refresh, loadTable])
  useEffect(() => {
    const controller = new AbortController()
    void loadInspection(selection, table, pageNumber, controller.signal)
    return () => controller.abort()
  }, [selection, table, pageNumber, refresh, loadInspection])
  function inspect(source: RowRef, column: string | null, chunk = 0) {
    const query = new URLSearchParams({
      table: String(source.tableId), row: String(source.rowId), version: String(source.version), chunk: String(chunk),
    })
    if (column !== null) query.set('column', column)
    setParams(query)
  }
  function showPage(tableId: number, page: number) {
    setParams({ table: String(tableId), page: String(page) })
  }
  async function run() {
    if (useWorkbench.getState().rebuilding) return
    const source = await useWorkbench.getState().run()
    if (source) inspect(source, null)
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
      <Link className="brand" to="/">
        <span className="mark"><LayoutGrid aria-hidden="true" /></span>
        <h1>LichessDB</h1>
      </Link>
      <div className="storage">
        <span className="storage-label"><i data-ready={status?.state === 'ready' && !rebuilding} />
          {rebuilding ? 'Rebuilding' : status ? (status.mode === 'local' ? 'Local' : 'Lichess') + ' · ' + status.state : 'Connecting'}
        </span>
        <button className="control" onClick={() => { void rebuild() }} disabled={rebuilding}><RefreshCw aria-hidden="true" />Rebuild</button>
        <ThemeToggle />
      </div>
    </header>
    {storageError && <p role="alert" className="storage-error">{storageError}</p>}
    {status?.issues.length ? <p role="status" className="storage-error">{status.issues.map(({ code }) => code).join(', ')}</p> : null}
    <main className="workspace">
      <aside className="catalog" aria-label="Database catalog">
        <h2><Database aria-hidden="true" /> Tables</h2>
        {tables.length ? <nav aria-label="Tables">
          {tables.map((entry) => <section key={entry.tableId}>
            <button className="table-entry" aria-expanded={table === entry.tableId}
              onClick={() => showPage(entry.tableId, 1)}><Table2 aria-hidden="true" /><span>{entry.name}</span><ChevronDown className="table-arrow" aria-hidden="true" /></button>
            {schema?.tableId === entry.tableId && <ul>
              {schema.columns.map(({ name, type }, index) => <li key={name}>
                <code>{index === schema.primaryKey && <KeyRound aria-label="Primary key" />}{name}</code><small>{type}</small>
              </li>)}
            </ul>}
          </section>)}
        </nav> : <p className="catalog-empty">{status?.state === 'ready' ? 'No tables yet' : 'Tables appear when storage is ready'}</p>}
      </aside>
      <div className="workbench">
        <div className="workbench-title">
          <h2>SQL workbench</h2>
          <p>Run a query and trace a result back to the chess moves that store it.</p>
        </div>
        <div className="query-area">
        <section className="panel editor" aria-labelledby="editor-title">
          <div className="panel-heading"><h2 id="editor-title"><SquareTerminal aria-hidden="true" /> SQL editor</h2>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger className="control"><FileCode2 aria-hidden="true" /> Sample SQL <ChevronDown aria-hidden="true" /></DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="sample-menu" align="end" sideOffset={8}>
                  {samples.map(([label, statement]) => <DropdownMenu.Item key={label} onSelect={() => setSql(statement)}>{label}</DropdownMenu.Item>)}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
          <label className="sr-only" htmlFor="sql">SQL statement</label>
          <textarea id="sql" value={sql} spellCheck={false} onChange={(event) => setSql(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void run() }
            }} />
          <div className="editor-actions">
            <button className="control primary" onClick={() => { void run() }} disabled={busy || rebuilding || !sql.trim()}>
              <Play aria-hidden="true" /> {busy ? 'Running…' : 'Run query'}
            </button>
            <kbd>Ctrl / ⌘ + Enter</kbd>
          </div>
          {queryError && <p role="alert" className="error">{queryError}</p>}
        </section>
        <section className="panel" aria-labelledby="results-title">
          <div className="panel-heading"><h2 id="results-title"><List aria-hidden="true" /> Results</h2>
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
                  <ArrowUpRight className="cell-arrow" aria-hidden="true" />
                </button></td>
              })}
            </tr>)}</tbody>
          </table>{!result.rows.length && <p className="empty">No rows match this query.</p>}</div> :
            <div className="result-empty"><span><Table2 aria-hidden="true" /></span>
              <p>{result ? 'Run SELECT to view stored values.' : 'Run a query to see its results here.'}</p>
              {!result && status?.state === 'ready' && !tables.length &&
                <button className="control" onClick={() => { setSql(samples[1][1]); document.getElementById('sql')?.focus() }}>Load a sample table</button>}
            </div>}
        </section>
        </div>
        <section className="panel replay" aria-labelledby="replay-title">
          <div className="panel-heading"><h2 id="replay-title"><ScanLine aria-hidden="true" /> Move inspector</h2>
            {selection && <span className="metrics">Row {selection.source.rowId} · Version {selection.source.version}
              {selection.column ? ' · ' + selection.column : ''}{inspectedValue === undefined ? '' : ' = ' + valueLabel}
              {trace?.row === null ? ' · Deleted' : ''}
            </span>}
          </div>
          {(pages.length > 0 || history.length > 0) && <div className="inspect-actions">
            {pages.length > 0 && <label>Page<select aria-label="Page" value={loaded?.page.key.page ?? pageNumber ?? ''}
              onChange={(event) => { if (table !== null) showPage(table, Number(event.target.value)) }}>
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
              <select aria-label="Part" value={selection.chunk} onChange={(event) => inspect(selection.source, selection.column, Number(event.target.value))}>
                {trace.spans.map(({ chunk, page }) => <option key={chunk} value={chunk}>{chunk + 1} · Page {page}</option>)}
              </select>
            </label>}
          </div>}
          {inspectError && <p role="alert" className="error">{inspectError} <button className="control" onClick={refreshData}>Refresh</button></p>}
          {loaded && <Inspector key={loaded.page.revision + '/' + (selection?.column ?? '') + '/' + (selection?.source.version ?? '')}
            {...loaded} column={selection?.column ?? null} />}
          {!loaded && !inspectError && <div className="replay-empty">
            <ReplayBoard />
            {loading ? <p role="status">Replaying verified moves…</p> :
              <p>Select a result cell or a table to replay its moves.</p>}
          </div>}
        </section>
      </div>
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<BrowserRouter><App /></BrowserRouter>)
