import { useEffect, useRef, useState } from 'react'
import { Chessboard } from 'react-chessboard'
import * as Tabs from '@radix-ui/react-tabs'
import ArrowLeft from 'lucide-react/icons/arrow-left'
import ArrowRight from 'lucide-react/icons/arrow-right'
import Binary from 'lucide-react/icons/binary'
import Braces from 'lucide-react/icons/braces'
import FileText from 'lucide-react/icons/file-text'
import Pause from 'lucide-react/icons/pause'
import Play from 'lucide-react/icons/play'
import type { Frame, Move, Page, Trace } from './api.js'

const initial = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export function ReplayBoard({ move }: { move?: Move }) {
  const squareStyles = move ? Object.fromEntries([move.uci.slice(0, 2), move.uci.slice(2, 4)].map((square) =>
    [square, { boxShadow: 'inset 0 0 0 3px #f2cc80', backgroundColor: '#cb94337a' }])) : {}
  return <div className="board" aria-hidden="true">
    <Chessboard options={{
      position: move?.fen ?? initial, allowDragging: false, squareStyles,
      showAnimations: false, lightSquareStyle: { backgroundColor: '#e7e7d8' },
      darkSquareStyle: { backgroundColor: '#6b947e' },
      lightSquareNotationStyle: { color: '#365a49' },
      darkSquareNotationStyle: { color: '#172e25' },
    }} />
  </div>
}
export const overlap = (move: Move, range: { startBit: number; endBit: number }) =>
  Math.max(move.startBit, range.startBit) < Math.min(move.endBit, range.endBit)
const hexBits = (move: Move) => move.width ? move.value.toString(2).padStart(move.width, '0') : ''
const gameKind = (frame: Frame) => frame.header.kind === 'catalog' ? 'Create table' :
  frame.header.kind === 'row' ? (frame.action === 'insert' ? 'Insert' : 'Update') :
  frame.header.kind === 'delete' ? 'Delete row' : frame.header.kind === 'drop' ? 'Drop table' : 'Index'

export function Inspector({ page, trace, column }: { page: Page; trace: Trace | null; column: string | null }) {
  const moves = page.records.flatMap((frame) => frame.moves)
  const span = trace?.spans[trace.record.header.chunk]
  const verified = span?.revision === page.revision && span.ordinal === trace?.record.ordinal ? trace : null
  const fields = verified?.fields ?? []
  const block = verified?.provenance === 'compressed-block'
    ? { startBit: verified.record.payloadStartBit, endBit: verified.record.payloadStartBit + verified.record.header.payloadLength * 8 } : null
  const focused = column ? fields.filter((field) => field.column === column) : []
  const blockSelected = block && column && !focused.length ? block : null
  const first = verified?.record.moves.find((move) =>
    focused.some((field) => overlap(move, field)) || (blockSelected && overlap(move, blockSelected)))
  const [ply, setPly] = useState(first ? first.ply - 1 : verified ? verified.record.firstPly - 1 : 0)
  const [playing, setPlaying] = useState(false)
  const [detail, setDetail] = useState('bits')
  const timeline = useRef<HTMLDivElement>(null)
  const move = moves[ply - 1]
  const frame = (move && page.records[move.ordinal - 1]) || verified?.record || page.records[0]!
  const hit = (candidate: Move) => candidate.ordinal === verified?.record.ordinal && (
    focused.some((range) => overlap(candidate, range)) || (blockSelected !== null && overlap(candidate, blockSelected)))
  const step = (change: number) => { setPlaying(false); setPly((current) => Math.max(0, Math.min(moves.length, current + change))) }

  useEffect(() => {
    const list = timeline.current
    const target = list?.querySelector<HTMLElement>('[data-ply="' + (ply || first?.ply || 1) + '"]')
    if (!list || !target) return
    const bounds = list.getBoundingClientRect()
    const moveBounds = target.getBoundingClientRect()
    if (moveBounds.top < bounds.top || moveBounds.bottom > bounds.bottom) {
      list.scrollTop += moveBounds.top - bounds.top - bounds.height / 2
    }
  }, [first?.ply, ply])

  useEffect(() => {
    if (!playing || ply >= moves.length) return
    const timer = window.setTimeout(() => {
      setPly(ply + 1)
      if (ply + 1 === moves.length) setPlaying(false)
    }, 420)
    return () => window.clearTimeout(timer)
  }, [playing, ply, moves.length])

  const range = (name: string, startBit: number, endBit: number) => {
    if (!move) return null
    const start = Math.max(startBit, move.startBit)
    const end = Math.min(endBit, move.endBit)
    if (end <= start) return null
    return <li key={name + startBit}><span>{name}</span><code>{hexBits(move).slice(start - move.startBit, end - move.startBit)}</code><small>[{start}, {end})</small></li>
  }
  const keySpan = fields.find((field) => frame.headerSpans.some(({ field: name, startBit }) => name === 'rowId' && startBit === field.startBit))
  return <div className="inspector-grid">
    <section className="board-pane" aria-label="Board replay" tabIndex={0} onKeyDown={(event) => {
      if (event.target !== event.currentTarget || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
      event.preventDefault()
      step(event.key === 'ArrowLeft' ? -1 : 1)
    }}>
      <ReplayBoard {...(move ? { move } : {})} />
      <div className="transport">
        <button className="control" onClick={() => step(-1)} disabled={ply === 0}><ArrowLeft aria-hidden="true" />Back</button>
        <button className="control" onClick={() => {
          if (playing) setPlaying(false)
          else { if (ply === moves.length) setPly(0); setPlaying(true) }
        }}>{playing ? <><Pause aria-hidden="true" />Pause</> : <><Play aria-hidden="true" />Play</>}</button>
        <button className="control" onClick={() => step(1)} disabled={ply === moves.length}>Next<ArrowRight aria-hidden="true" /></button>
        <output aria-live="polite" className="move-counter">{ply} / {moves.length}</output>
      </div>
      <div className="position" data-testid="position" data-fen={move?.fen ?? initial}>
        {move ? (move.ply % 2 ? 'White' : 'Black') + ' ' + move.san + ' · ' + move.uci.slice(0, 2) + ' → ' + move.uci.slice(2, 4) : 'Starting position'}
        <details><summary>Position FEN</summary><code>{move?.fen ?? initial}</code></details>
      </div>
    </section>
    <div className="timeline">
      <h3>Page {page.key.page} moves</h3>
      <div className="moves" aria-label="Moves by record" ref={timeline}>
        {page.records.map((entry) => <section key={entry.ordinal}>
          <h4>{gameKind(entry)} {entry.header.kind === 'row' || entry.header.kind === 'delete' ? '#' + entry.header.rowId : ''}
            {entry.header.count > 1 ? ' · Part ' + (entry.header.chunk + 1) : ''}<small>{entry.firstPly}–{entry.lastPly}</small></h4>
          <div className="move-list">
            {entry.moves.map((candidate) => <button key={candidate.ply} data-ply={candidate.ply} className={hit(candidate) ? 'hit' : ''}
              aria-label={`Ply ${candidate.ply}, ${candidate.ply % 2 ? 'White' : 'Black'} ${candidate.san}`}
              aria-current={ply === candidate.ply ? 'step' : undefined}
              onClick={() => { setPlaying(false); setPly(candidate.ply); setDetail('bits') }}>
              <small>{candidate.ply}</small>{candidate.san}
            </button>)}
          </div>
        </section>)}
      </div>
      <Tabs.Root value={detail} onValueChange={setDetail}>
        <Tabs.List className="detail-tabs" aria-label="Record detail">
          <Tabs.Trigger value="bits"><Binary aria-hidden="true" />Bits</Tabs.Trigger>
          <Tabs.Trigger value="bytes"><Braces aria-hidden="true" />Frame bytes</Tabs.Trigger>
          <Tabs.Trigger value="pgn"><FileText aria-hidden="true" />PGN</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="bytes"><pre className="detail-value">{frame.hex.match(/.{1,2}/g)?.join(' ')}</pre></Tabs.Content>
        <Tabs.Content value="pgn"><pre className="detail-value">{page.pgn}</pre></Tabs.Content>
        <Tabs.Content value="bits"><section className="detail-value bit-detail" aria-label="Bit contributions">
        {block && <p>Compressed payload · {verified!.record.header.payloadLength} bytes in this part · {verified!.record.header.originalLength} bytes before compression</p>}
        {move ? <>
          <p>{move.width ? <><code>{hexBits(move)}</code> · Index {move.index} · {move.eligibleMoveCount} eligible moves</> : 'Forced move · 0 bits'}</p>
          <ul>
            {move.ordinal === 1 && page.prefixSpans.map((field) => range(field.field, field.startBit, field.endBit))}
            {frame.headerSpans.filter(({ field }) => field !== 'rowId' || !keySpan || frame.ordinal !== verified?.record.ordinal)
              .map((field) => range(field.field, field.startBit, field.endBit))}
            {move.ordinal === verified?.record.ordinal && fields.map((field) => range(field.column, field.startBit, field.endBit))}
            {(block && move.ordinal === verified?.record.ordinal) && range('Compressed payload', block.startBit, block.endBit)}
            {move.ordinal !== verified?.record.ordinal && range('Payload', frame.payloadStartBit, frame.payloadStartBit + frame.header.payloadLength * 8)}
            {range('Checksum', frame.payloadStartBit + frame.header.payloadLength * 8, frame.hex.length * 4)}
            {move.padding > 0 && <li><span>Padding</span><code>{'0'.repeat(move.padding)}</code></li>}
          </ul>
        </> : <p>Choose a move to inspect the bits it carries.</p>}
        </section></Tabs.Content>
      </Tabs.Root>
    </div>
  </div>
}
