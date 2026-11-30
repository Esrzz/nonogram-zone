import { memo, useEffect, useMemo, useState } from 'react'
import Chat from './Chat'
import GameMusic from './GameMusic'
import NonogramBoard from './NonogramBoard'
import { PALETTE } from '../lib/roomProtocol'
import type { ClientMsg, RoomSnapshot } from '../lib/roomProtocol'
import type { RoomExtras } from '../lib/roomClient'

interface Props {
  room: RoomSnapshot
  meId: string
  epoch: number
  skew: number
  send: (m: ClientMsg) => void
  register: (fn: (c: [number, number, number][]) => void) => void
  registerExtras: (h: RoomExtras) => void
  onLeave: () => void
}

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Cronómetro de la partida, en su propio componente: se actualiza dos veces por segundo sin volver a dibujar la sala
 * (ni el tablero, que antes se redibujaba entero con cada tic).
 */
const RoomClock = memo(function RoomClock({ startedAt, doneAt, skew }: { startedAt: number; doneAt: number | null; skew: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (doneAt) return
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [doneAt])
  return <span className="timer">{fmt((doneAt ?? now + skew) - startedAt)}</span>
})

/** Partida cooperativa: tablero compartido a la izquierda; jugadores, cronómetro y chat a la derecha. */
export default function RoomGame({ room, meId, epoch, skew, send, register, registerExtras, onLeave }: Props) {
  const game = room.game!
  const isHost = room.hostId === meId
  const me = room.players.find((p) => p.id === meId)
  const done = room.phase === 'done'

  // El estado inicial del tablero se toma al montar (y al reconectar, con `epoch`)
  const initial = useMemo(() => Array.from(game.cells, (c) => Number(c) || 0), [epoch, game.startedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const owners = useMemo(() => game.owners, [epoch, game.startedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const palette = useMemo(() => PALETTE.map((c) => c.hex), [])
  // Tiempo final (solo cuando terminó); mientras se juega lo muestra RoomClock
  const finalMs = (game.doneAt ?? 0) - game.startedAt

  return (
    <main className="stage play">
      <GameMusic />
      <NonogramBoard
        key={`${epoch}-${game.startedAt}`}
        historyKey={`${room.code}-${game.startedAt}-${meId}`}
        size={game.size}
        initialCells={initial}
        target={{ rows: game.rows, cols: game.cols }}
        startAt={game.startedAt - skew}
        shared={{
          palette,
          me: (me?.color ?? 0) + 1,
          initialOwners: owners,
          initialManual: game.manual,
          initialAutoOff: game.autoOff,
          initialLast: game.last,
          onPaint: (c, s) => send({ t: 'paint', c, s }),
          onStrike: (k, m, a) => send({ t: 'strike', k, m, a }),
          register,
          registerExtras,
        }}
      >
        {(ctx) => (
          <div className="room-side">
            <div className="card room-info">
              <strong>Sala {room.code}</strong>
              <RoomClock startedAt={game.startedAt} doneAt={done ? game.doneAt : null} skew={skew} />
              <ul className="players compact">
                {room.players.map((p) => (
                  <li key={p.id} className={p.connected ? '' : 'off'}>
                    <span className="dot" style={{ background: PALETTE[p.color].hex }} />
                    {p.name}
                  </li>
                ))}
              </ul>
              {game.ranked && !done && <p className="muted small rk-flag">🏆 Esta partida cuenta para el ranking.</p>}
              {done && <p className="ok" role="status">¡Lo completaron juntos en {fmt(finalMs)}!{game.ranked ? ' Su tiempo entró al ranking cooperativo.' : ''}</p>}
              <button className="btn ghost" onClick={ctx.undo} disabled={!ctx.canUndo || done} title="Revierte tu último cambio (no los de otros jugadores)">↶ Revertir último cambio</button>
              <div className="lobby-actions">
                {done && isHost && <button className="btn primary" onClick={() => send({ t: 'back' })}>Volver al lobby</button>}
                {done && !isHost && <p className="muted small">El host puede volver al lobby.</p>}
                <button className="btn ghost" onClick={onLeave}>Salir</button>
              </div>
            </div>
            <Chat compact messages={room.chat} players={room.players} onSend={(text) => send({ t: 'chat', text })} />
          </div>
        )}
      </NonogramBoard>
    </main>
  )
}
