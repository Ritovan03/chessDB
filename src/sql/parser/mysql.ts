import sqlParser from 'node-sql-parser'
import { normalizeIdentifier, type Column } from '../../catalog/schema/table-schema.js'
import { DatabaseError } from '../../errors.js'
import { MAX_INT32, MIN_INT32 } from '../../records/serialization/bytes.js'
import type { Value } from '../../records/serialization/row.js'
import type { Comparison, Predicate, Statement } from './statement.js'

type Node = Record<string, unknown>
const parser = new sqlParser.Parser()
const comparisons: ReadonlySet<string> = new Set<Comparison>(['=', '!=', '<>', '<', '<=', '>', '>='])

function unsupported(detail: string): never {
  throw new DatabaseError('UNSUPPORTED_SQL', detail)
}

function object(value: unknown, label: string): Node {
  if (!value || typeof value !== 'object' || Array.isArray(value)) unsupported('Expected ' + label)
  return value as Node
}

function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || value.length === 0) unsupported('Expected ' + label)
  return value
}

function fields(node: Node, label: string, accepted: readonly string[]): void {
  for (const [name, value] of Object.entries(node)) {
    if (value !== null && value !== undefined && !accepted.includes(name)) {
      unsupported(label + ' does not support ' + name.replaceAll('_', ' ').toUpperCase())
    }
  }
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    unsupported('Expected a simple unquoted identifier')
  }
  return normalizeIdentifier(value)
}

function table(value: unknown, additional = false): string {
  const tables = list(value, 'one table')
  if (tables.length !== 1) unsupported('Exactly one table is supported')
  const node = object(tables[0], 'table name')
  fields(node, 'Table reference', additional ? ['table', 'addition'] : ['table'])
  if (additional && node.addition !== true) unsupported('Use DELETE FROM with one table')
  return identifier(node.table)
}

function column(value: unknown, star = false): string {
  const node = object(value, 'column reference')
  if (node.type !== 'column_ref') unsupported('Expected a column reference')
  fields(node, 'Column reference', ['type', 'column', 'parentheses'])
  return star && node.column === '*' ? '*' : identifier(node.column)
}

function unique(names: string[], label: string): string[] {
  if (new Set(names).size !== names.length) unsupported('Duplicate ' + label)
  return names
}

const escapes: Readonly<Record<string, string>> = Object.freeze({
  '0': '\0', b: '\b', n: '\n', r: '\r', t: '\t', Z: '\x1a', '%': '\\%', '_': '\\_',
})

function scanSql(sql: string): { syntax: string; strings: string[] } {
  if (Buffer.byteLength(sql) > 64 * 1024) unsupported('SQL statement exceeds 64 KiB')
  const token = /\s+|--(?=\s|$)[^\r\n]*|#[^\r\n]*|\/\*(?![!+])[\s\S]*?\*\/|'(?:''|\\[\s\S]|[^'\\])*'|[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[(),;*+\-<>=!]/gy
  const strings: string[] = []
  const parts: string[] = []
  let ended = false
  while (token.lastIndex < sql.length) {
    const match = token.exec(sql)
    if (!match) unsupported('Unsupported token. Use unquoted identifiers, decimal integers and single-quoted strings')
    const [text] = match
    if (/^\s|^(?:--|#|\/\*)/.test(text)) {
      parts.push(' ')
      continue
    }
    if (ended) unsupported('Expected exactly one SQL statement')
    if (text === ';') ended = true
    if (text === '-' && sql[token.lastIndex] === '-') unsupported('A line comment after -- requires whitespace')
    if (/^[0-9]/.test(text) && /^[A-Za-z_]/.test(sql.slice(token.lastIndex, token.lastIndex + 1))) {
      unsupported('Only decimal INT literals are supported')
    }
    if (text.startsWith("'")) {
      // Preserve literal text independently of the parser's escape normalization.
      const value = text.slice(1, -1).replace(/''|\\([\s\S])/g, (token, escaped: string | undefined) =>
        token === "''" ? "'" : (Object.hasOwn(escapes, escaped!) ? escapes[escaped!]! : escaped!))
      parts.push("'" + strings.length + "'")
      strings.push(value)
    } else {
      parts.push(text)
    }
  }
  return { syntax: parts.join(''), strings }
}

function literal(value: unknown, strings: readonly string[]): Value {
  const node = object(value, 'literal')
  fields(node, 'Literal', ['type', 'value', 'parentheses'])
  if (node.type === 'number' && typeof node.value === 'number') {
    if (!Number.isInteger(node.value) || node.value < MIN_INT32 || node.value > MAX_INT32) {
      throw new DatabaseError('INVALID_VALUE', 'Integer literal is outside INT32 range')
    }
    return node.value + 0
  }
  if (node.type === 'bool' && typeof node.value === 'boolean') return node.value
  if (node.type === 'single_quote_string' && typeof node.value === 'string' && /^\d+$/.test(node.value)) {
    const text = strings[Number(node.value)]
    if (text !== undefined) return text
  }
  unsupported('Expected an INT, TEXT or BOOLEAN literal')
}

function predicate(value: unknown, strings: readonly string[]): Predicate {
  const terms: Predicate[] = []
  const operators: ('AND' | 'OR')[] = []
  function visit(value: unknown, root = false): void {
    const node = object(value, 'WHERE predicate')
    if (node.type !== 'binary_expr') unsupported('Only comparisons joined by AND and OR are supported in WHERE')
    fields(node, 'WHERE', ['type', 'operator', 'left', 'right', 'parentheses'])
    if (node.operator === 'AND' || node.operator === 'OR') {
      if (!root && node.parentheses === true) {
        terms.push(predicate(node, strings))
      } else {
        visit(node.left)
        operators.push(node.operator)
        visit(node.right)
      }
      return
    }
    if (typeof node.operator !== 'string' || !comparisons.has(node.operator)) unsupported('Unsupported WHERE comparison')
    terms.push({
      kind: 'comparison', column: column(node.left), operator: node.operator as Comparison, value: literal(node.right, strings),
    })
  }
  // The MySQL AST folds AND and OR left to right. Restore SQL precedence within each parenthesized group.
  visit(value, true)
  let conjunction = terms[0]!
  let disjunction: Predicate | undefined
  for (const [index, operator] of operators.entries()) {
    const next = terms[index + 1]!
    if (operator === 'AND') {
      conjunction = { kind: 'AND', left: conjunction, right: next }
    } else {
      disjunction = disjunction ? { kind: 'OR', left: disjunction, right: conjunction } : conjunction
      conjunction = next
    }
  }
  return disjunction ? { kind: 'OR', left: disjunction, right: conjunction } : conjunction
}

function translate(node: Node, strings: readonly string[]): Statement {
  switch (node.type) {
    case 'create': {
      if (node.keyword === 'index') {
        fields(node, 'CREATE INDEX', ['type', 'keyword', 'index', 'on_kw', 'table', 'index_columns'])
        const target = object(node.table, 'indexed table')
        fields(target, 'Indexed table', ['table'])
        const columns = list(node.index_columns, 'index column')
        if (columns.length !== 1) unsupported('Use one index column')
        const indexed = object(columns[0], 'index column')
        fields(indexed, 'Index column', ['type', 'column'])
        return { kind: 'create-index', table: identifier(target.table), name: identifier(node.index), column: column(indexed) }
      }
      if (node.keyword !== 'table') unsupported('Use CREATE TABLE or CREATE INDEX')
      fields(node, 'CREATE TABLE', ['type', 'keyword', 'table', 'create_definitions'])
      let primaryKey = -1
      const columns = list(node.create_definitions, 'column definitions').map((entry, index): Column => {
        const spec = object(entry, 'column definition')
        if (spec.resource !== 'column') unsupported('Use an inline INT PRIMARY KEY')
        fields(spec, 'Column definition', ['column', 'definition', 'resource', 'primary_key'])
        const definition = object(spec.definition, 'column type')
        fields(definition, 'Column type', ['dataType', 'suffix'])
        const type = definition.dataType
        if ((type !== 'INT' && type !== 'TEXT' && type !== 'BOOLEAN') ||
            (definition.suffix !== undefined && (!Array.isArray(definition.suffix) || definition.suffix.length))) {
          unsupported('Use an unmodified INT, TEXT or BOOLEAN type')
        }
        if (spec.primary_key) {
          if (primaryKey !== -1 || type !== 'INT') unsupported('Exactly one inline INT PRIMARY KEY is required')
          primaryKey = index
        }
        return { name: column(spec.column), type }
      })
      if (primaryKey === -1) unsupported('Exactly one inline INT PRIMARY KEY is required')
      unique(columns.map(({ name }) => name), 'column definition')
      return { kind: 'create', table: table(node.table), columns, primaryKey }
    }
    case 'insert': {
      fields(node, 'INSERT', ['type', 'table', 'prefix', 'columns', 'values'])
      if (node.prefix !== 'into') unsupported('Use INSERT INTO with one VALUES tuple')
      const rows = list(node.values, 'one VALUES tuple')
      if (rows.length !== 1) unsupported('Use INSERT INTO with one VALUES tuple')
      const row = object(rows[0], 'VALUES tuple')
      if (row.type !== 'expr_list') unsupported('Use INSERT INTO with one VALUES tuple')
      fields(row, 'VALUES tuple', ['type', 'value'])
      return {
        kind: 'insert', table: table(node.table),
        columns: node.columns == null ? null : unique(list(node.columns, 'insert columns').map(identifier), 'insert column'),
        values: list(row.value, 'insert values').map((value) => literal(value, strings)),
      }
    }
    case 'select': {
      fields(node, 'SELECT', ['type', 'columns', 'from', 'where', 'into'])
      if (node.into != null) fields(object(node.into, 'INTO clause'), 'SELECT', [])
      const columns = unique(list(node.columns, 'projection').map((entry) => {
        const item = object(entry, 'projection item')
        fields(item, 'Projection', ['expr'])
        return column(item.expr, true)
      }), 'projected column')
      if (columns.includes('*') && columns.length !== 1) unsupported('Use * by itself in a projection')
      return {
        kind: 'select', table: table(node.from), columns: columns[0] === '*' ? '*' : columns,
        where: node.where == null ? null : predicate(node.where, strings),
      }
    }
    case 'update': {
      fields(node, 'UPDATE', ['type', 'table', 'set', 'where'])
      if (!node.where) unsupported('UPDATE requires primary-key equality')
      const assignments = list(node.set, 'assignments').map((entry) => {
        const assignment = object(entry, 'assignment')
        fields(assignment, 'Assignment', ['column', 'value'])
        return { column: identifier(assignment.column), value: literal(assignment.value, strings) }
      })
      unique(assignments.map(({ column }) => column), 'assignment')
      return { kind: 'update', table: table(node.table), assignments, where: predicate(node.where, strings) }
    }
    case 'delete': {
      fields(node, 'DELETE', ['type', 'from', 'table', 'where'])
      const name = table(node.from)
      if (table(node.table, true) !== name || !node.where) unsupported('DELETE requires primary-key equality on one table')
      return { kind: 'delete', table: name, where: predicate(node.where, strings) }
    }
    case 'drop':
      if (node.keyword !== 'table') unsupported('Only DROP TABLE is supported')
      fields(node, 'DROP TABLE', ['type', 'keyword', 'name'])
      return { kind: 'drop', table: table(node.name) }
    default:
      unsupported('Unsupported SQL statement ' + String(node.type).toUpperCase())
  }
}

export function parseSql(sql: string): Statement {
  const { syntax, strings } = scanSql(sql)
  let ast: unknown
  try {
    ast = parser.astify(syntax, { database: 'MySQL' })
  } catch (cause) {
    throw new DatabaseError('UNSUPPORTED_SQL', 'Unsupported or malformed MySQL statement', { cause })
  }
  if (Array.isArray(ast)) {
    if (ast.length !== 1) unsupported('Expected exactly one SQL statement')
    ast = ast[0]
  }
  return translate(object(ast, 'one SQL statement'), strings)
}
