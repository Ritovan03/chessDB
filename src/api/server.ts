import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import Fastify from 'fastify'
import { z } from 'zod'
import { DatabaseError } from '../errors.js'
import { encodePreview, probePgn } from '../records/framing/pgn-page.js'
import { MAX_INT32, MAX_UVAR } from '../records/serialization/bytes.js'
import type { DatabaseEngine, ReadSnapshot } from '../sql/engine.js'
import { rowFields, tablePages, tracedPage, tracedPreview } from './trace.js'

const BODY_LIMIT = 1024 * 1024
const SQL_LIMIT = 64 * 1024
const uint = (minimum: number, maximum = MAX_UVAR) =>
  z.string().regex(/^(?:0|[1-9][0-9]*)$/).transform(Number).pipe(z.number().int().min(minimum).max(maximum))
const tableId = uint(1)
const rowId = uint(0, MAX_INT32)
const rowParams = z.strictObject({ tableId, rowId })
const tableParams = z.strictObject({ id: tableId })
const stream = z.enum(['data', 'index']).default('data')
const revision = z.string().uuid()
const empty = z.strictObject({})

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}

function missing(message: string): never {
  throw new HttpError(404, 'NOT_FOUND', message)
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new HttpError(400, 'INVALID_REQUEST', 'Request parameters or body are invalid')
  return parsed.data
}

function byteLimit(value: string, bytes: number) {
  if (Buffer.byteLength(value) > bytes) throw new HttpError(413, 'INPUT_LIMIT', 'Input exceeds the byte limit')
}

export function createServer(engine: DatabaseEngine, options: {
  host: string; origin: string; mode?: 'local' | 'lichess'; webRoot?: URL
}) {
  const app = Fastify({ bodyLimit: BODY_LIMIT, logger: false })
  const snapshots = new WeakMap<ReadSnapshot, { id: string; revisions: Map<number, string> }>()
  let rebuilding = false

  function identity(snapshot: ReadSnapshot) {
    let id = snapshots.get(snapshot)
    if (!id) {
      id = { id: randomUUID(), revisions: new Map(snapshot.pages.map((_, index) => [index, randomUUID()])) }
      snapshots.set(snapshot, id)
    }
    return id
  }

  function pageRevision(snapshot: ReadSnapshot, page: ReadSnapshot['pages'][number]) {
    return identity(snapshot).revisions.get(snapshot.pages.indexOf(page))!
  }

  function status() {
    const current = engine.status()
    return {
      mode: options.mode ?? 'local',
      snapshot: identity(current.lastVerified).id,
      state: rebuilding ? 'rebuilding' : current.state,
      writable: !rebuilding && current.state === 'ready' && options.mode !== 'lichess',
      issues: current.report?.issues.map(({ code }) => ({ code })) ?? [],
      report: current.report && { ...current.report, issues: current.report.issues.map(({ code }) => ({ code })) },
      reconciliation: current.reconciliation,
      pendingRemotePages: null,
    }
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff')
    if (request.headers.host !== options.host) throw new HttpError(400, 'INVALID_HOST', 'Use the configured loopback address')
    if (request.method !== 'POST') return
    const origin = request.headers.origin
    if (origin !== undefined && origin !== options.origin) throw new HttpError(403, 'INVALID_ORIGIN', 'Use the local workspace origin')
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
      throw new HttpError(400, 'INVALID_CONTENT_TYPE', 'Use an application/json request body')
    }
  })

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.status).send({ error: { code: error.code, message: error.message, retryable: false } })
    }
    if (error instanceof DatabaseError) {
      const statuses: Partial<Record<DatabaseError['code'], number>> = {
        CONFLICT: 409, STALE_WRITE: 409, READ_ONLY: 409, MISSING_GAME: 404, INVALID_DATA: 422,
        STORAGE_UNAVAILABLE: 503, WRITE_UNCERTAIN: 503, RESULT_LIMIT: 413, UPSTREAM_REJECTED: 502,
      }
      const health = engine.status()
      const unavailable = health.issue === error && health.state !== 'ready'
      const message = error.code === 'WRITE_UNCERTAIN' ? 'Rebuild before retrying this write'
        : unavailable ? 'The database could not be recovered'
        : error.code === 'STORAGE_UNAVAILABLE' ? 'Storage is unavailable' : error.message
      return reply.code(unavailable ? 503 : statuses[error.code] ?? 422).send({
        error: { code: error.code, message, retryable: false },
      })
    }
    const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined
    const code = status === 413 ? 413 : status === 400 || status === 415 ? 400 : 500
    return reply.code(code).send({
      error: { code: code === 500 ? 'INTERNAL_ERROR' : 'INVALID_REQUEST',
        message: code === 413 ? 'Request body exceeds 1 MiB' : code === 400 ? 'Invalid JSON body' : 'Request failed', retryable: false },
    })
  })
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Resource not found', retryable: false } }))

  app.register(async (api) => {
    api.get('/health', async () => ({ ok: true }))
    api.get('/storage/status', async () => status())
    api.post('/storage/rebuild', async (request) => {
      parse(empty, request.body)
      if (rebuilding) throw new HttpError(409, 'REBUILD_ACTIVE', 'A rebuild is already running')
      rebuilding = true
      try { await engine.rebuild() } finally { rebuilding = false }
      return status()
    })
    api.post('/query', async (request) => {
      if (rebuilding) throw new HttpError(409, 'REBUILD_ACTIVE', 'Wait for the rebuild to finish')
      const { sql } = parse(z.strictObject({ sql: z.string().refine((value) => value.trim().length > 0) }), request.body)
      byteLimit(sql, SQL_LIMIT)
      const start = performance.now()
      let snapshot = ''
      const result = await engine.execute(sql, (current) => { snapshot = identity(current).id }, 1000)
      return { ...result, snapshot, elapsedMs: performance.now() - start }
    })
    api.get('/tables', async () => engine.read(({ database }) =>
      database.tables.map(({ tableId, name }) => ({ tableId, name }))))
    api.get('/tables/:id', async (request) => {
      const { id } = parse(tableParams, request.params)
      return engine.read(({ database }) => database.schema(id) ?? missing('Table not found'))
    })
    api.get('/tables/:id/pages', async (request) => {
      const { id } = parse(tableParams, request.params)
      const query = parse(z.strictObject({ stream }), request.query)
      return engine.read((snapshot) => {
        const schema = snapshot.database.schema(id) ?? missing('Table not found')
        const pages = tablePages(snapshot.pages, id, query.stream)
        return pages.map((page, index) => ({
          ...page.key, plies: page.moves.length, recordCount: page.recordCount,
          revision: pageRevision(snapshot, page),
          sealed: index < pages.length - 1 || !snapshot.database.tables.includes(schema),
        }))
      })
    })
    api.get('/tables/:id/pages/:page', async (request) => {
      const { id, page } = parse(tableParams.extend({ page: uint(1) }), request.params)
      const query = parse(z.strictObject({ stream, revision: revision.optional() }), request.query)
      return engine.read((snapshot) => {
        const selected = tablePages(snapshot.pages, id, query.stream).find(({ key }) => key.page === page) ?? missing('Page not found')
        const actual = pageRevision(snapshot, selected)
        if (query.revision && query.revision !== actual) throw new HttpError(409, 'STALE_REVISION', 'Refresh the page reference')
        return { ...tracedPage(selected.pgn, snapshot.database), revision: actual }
      })
    })
    api.get('/records/:tableId/:rowId', async (request) => {
      const key = parse(rowParams, request.params)
      return engine.read(({ database }) => {
        const row = database.latest(key.tableId, key.rowId)
        if (row?.state !== 'live' || !database.tables.some(({ tableId }) => tableId === key.tableId)) missing('Current row not found')
        return row
      })
    })
    api.get('/records/:tableId/:rowId/history', async (request) => {
      const key = parse(rowParams, request.params)
      return engine.read(({ database }) => {
        const versions = database.history(key.tableId, key.rowId)
        if (!versions.length) missing('Row history not found')
        return versions.map(({ state, source, location, locations }) => ({ state, source, location, locations }))
      })
    })
    api.get('/records/:tableId/:rowId/trace', async (request) => {
      const key = parse(rowParams, request.params)
      const { version, chunk } = parse(z.strictObject({ version: uint(1).optional(), chunk: uint(0, 255).optional() }), request.query)
      return engine.read((snapshot) => {
        const { database, pages } = snapshot
        const schema = database.schema(key.tableId) ?? missing('Table not found')
        const row = (version === undefined ? database.latest(key.tableId, key.rowId)
          : database.history(key.tableId, key.rowId).find(({ source }) => source.version === version)) ?? missing('Row version not found')
        const locations = row.locations ?? [row.location]
        const selection = chunk ?? 0
        const location = locations[selection] ?? missing('Chunk not found')
        const table = tablePages(pages, key.tableId, 'data')
        const targets = locations.map((span) => {
          const page = table.find(({ key }) => key.page === span.page) ?? missing('Page not found')
          return { page, frame: page.frames?.[span.ordinal - 1] ?? missing('Record not found') }
        })
        const selected = targets[selection]!.page
        const page = { ...tracedPage(selected.pgn, database), revision: pageRevision(snapshot, selected) }
        const record = page.records[location.ordinal - 1]
        if (!record || record.header.rowId !== key.rowId || record.header.version !== row.source.version ||
            record.header.chunk !== selection ||
            record.firstPly !== location.firstPly || record.lastPly !== location.lastPly) missing('Record not found')
        const compressed = Boolean(record.header.flags & 1)
        const payload = compressed ? new Uint8Array() : Buffer.concat(targets.map(({ frame }) => Buffer.from(frame.payload)))
        const offset = targets.slice(0, selection).reduce((bits, { frame }) => bits + frame.payload.length * 8, 0)
        return {
          source: row.source, row: row.state === 'live' ? row.values : null,
          spans: locations.map((span, chunk) => ({
            ...targets[chunk]!.page.key, ...span, revision: pageRevision(snapshot, targets[chunk]!.page), chunk,
          })),
          page, record, fields: rowFields(schema, key.rowId, record, payload, offset),
          provenance: compressed ? 'compressed-block' as const : 'field' as const,
        }
      })
    })
    api.post('/codec/encode', async (request) => {
      const { hex } = parse(z.strictObject({ hex: z.string().regex(/^(?:[0-9a-f]{2})*$/i) }), request.body)
      if (hex.length > 420) throw new HttpError(422, 'CAPACITY_EXCEEDED', 'Preview cannot fit on one page')
      return tracedPreview(encodePreview(Buffer.from(hex, 'hex')))
    })
    api.post('/codec/decode', async (request) => {
      const { pgn } = parse(z.strictObject({ pgn: z.string().min(1) }), request.body)
      if (probePgn(pgn) === 'preview') return tracedPreview(pgn)
      return { ...tracedPage(pgn), format: 'LDB2' }
    })
  }, { prefix: '/api/v1' })

  if (options.webRoot) {
    const root = options.webRoot
    app.get('/', async (_request, reply) => {
      const html = await readFile(new URL('index.html', root)).catch(() => missing('Build the workspace first'))
      return reply.type('text/html; charset=utf-8').send(html)
    })
    app.get<{ Params: { file: string } }>('/assets/:file', async ({ params }, reply) => {
      const extension = /^[a-zA-Z0-9_-]+\.(css|js|woff2)$/.exec(params.file)?.[1]
      if (!extension) missing('Asset not found')
      const asset = await readFile(new URL('assets/' + params.file, root)).catch(() => missing('Asset not found'))
      const types = { css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', woff2: 'font/woff2' }
      return reply.type(types[extension as keyof typeof types]).send(asset)
    })
  }
  return app
}
