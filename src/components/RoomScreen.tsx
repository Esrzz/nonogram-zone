import { useEffect, useRef, useState } from 'react'
import Lobby from './Lobby'
import RoomGame from './RoomGame'
import { useRoom } from '../lib/roomClient'
import { generatePuzzle } from '../lib/generator'
import { isRankSize } from '../lib/rankProtocol'
import { decodeSeed } from '../lib/seed'

interface Props {
  code: string
  token: string
  meId: string
  onLeave: () => void
  /** Semilla con la que el anfitrión quiere jugar (viene de un récord del ranking): ya aparece cargada en el lobby */
  initialSeed?: string | null
  /** Se completó el nonograma en equipo (ms). `startedAt` identifica la partida: al reentrar a una sala terminada llega de nuevo. */
  onDone: (size: number, ms: number, startedAt: number) => void
}

/** Una sala ya abierta: conexión, lobby o partida según la fase. */
export default function RoomScreen({ code, token, meId, onLeave, initialSeed, onDone }: Props) {
  const { room, conn, error, epoch, skew, send, registerCells, registerExtras } = useRoom(code, token)
  const [starting, setStarting] = useState(false)
  const reported = useRef<number | null>(null)

  useEffect(() => {
    if (room?.phase === 'lobby') setStarting(false)
    const g = room?.game
    if (room?.phase === 'done' && g?.doneAt && reported.current !== g.startedAt) {
      reported.current = g.startedAt
      onDone(g.size, g.doneAt - g.startedAt, g.startedAt)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.phase, room?.game?.doneAt])

  /**
   * Empieza la partida: con la semilla cargada, o con un nonograma aleatorio nuevo. En los tamaños con ranking el
   * aleatorio lo genera el servidor (solo esos cuentan para el ranking); en los demás (40×40, 50×50) se genera acá.
   */
  const start = (seed?: string) => {
    if (!room) return
    const loaded = seed ? decodeSeed(seed) : null
    if (seed && (!loaded || loaded.size !== room.config.size)) return // el lobby ya la validó; por las dudas
    setStarting(true)
    // Se deja pintar el aviso antes de generar (en 50×50 puede tardar un momento)
    setTimeout(() => {
      if (!loaded && isRankSize(room.config.size)) return send({ t: 'start', random: true })
      const solution = loaded ? loaded.cells : generatePuzzle(room.config.size).solution
      send({ t: 'start', solution: Array.from(solution, (v) => (v ? '1' : '0')).join(''), random: !loaded })
    }, 30)
  }

  if (conn === 'closed' || (!room && error)) {
    return (
      <main className="stage">
        <div className="card multi-home">
          <h2>No se pudo entrar a la sala</h2>
          <p className="err" role="alert">{error?.msg ?? 'La conexión se cerró.'}</p>
          <button className="btn primary" onClick={onLeave}>Volver</button>
        </div>
      </main>
    )
  }
  if (!room) {
    return (
      <main className="stage">
        <div className="card multi-home"><p className="muted">Conectando con la sala {code}…</p></div>
      </main>
    )
  }
  return (
    <>
      {conn !== 'open' && <div className="conn-banner" role="status">Reconectando…</div>}
      {error && <div className="conn-banner err" role="alert">{error.msg}</div>}
      {room.phase === 'lobby' || !room.game ? (
        <Lobby room={room} meId={meId} send={send} onStart={start} starting={starting} onLeave={onLeave} initialSeed={initialSeed} />
      ) : (
        <RoomGame room={room} meId={meId} epoch={epoch} skew={skew} send={send} register={registerCells} registerExtras={registerExtras} onLeave={onLeave} />
      )}
    </>
  )
}
