import { useEffect, useMemo, useState } from 'react'
import Chat from './Chat'
import { PALETTE, PLAYERS_MAX, PLAYERS_MIN, ROOM_MODES, ROOM_SIZES } from '../lib/roomProtocol'
import type { ClientMsg, RoomSnapshot } from '../lib/roomProtocol'
import { decodeSeed } from '../lib/seed'

interface Props {
  room: RoomSnapshot
  meId: string
  send: (m: ClientMsg) => void
  /** Empieza la partida; con `seed`, juega el nonograma de esa semilla (no cuenta para el ranking) */
  onStart: (seed?: string) => void
  starting: boolean
  onLeave: () => void
  /** Semilla que el anfitrión ya quiere tener cargada (viene de un récord del ranking) */
  initialSeed?: string | null
}

/** Lobby de la sala: el host configura modo y tamaño, cada uno elige su color, y el chat queda a la derecha. */
export default function Lobby({ room, meId, send, onStart, starting, onLeave, initialSeed }: Props) {
  const isHost = room.hostId === meId
  const me = room.players.find((p) => p.id === meId)
  const taken = new Set(room.players.filter((p) => p.id !== meId).map((p) => p.color))
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(room.code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* se copia a mano */
    }
  }
  const mode = ROOM_MODES.find((m) => m.id === room.config.mode)

  // Semilla opcional (solo el anfitrión): en vez de un nonograma aleatorio, se juega el de esa semilla
  const [seedText, setSeedText] = useState(initialSeed ?? '')
  const seed = useMemo(() => (seedText.trim() ? decodeSeed(seedText) : null), [seedText])
  const sizeOk = !!seed && (ROOM_SIZES as readonly number[]).includes(seed.size)
  const seedError = !seedText.trim()
    ? null
    : !seed
      ? 'Esa semilla no es válida. Pegala completa, tal como te la pasaron.'
      : !sizeOk
        ? `Esa semilla es de ${seed.size}×${seed.size}. En cooperativo se juega en ${ROOM_SIZES.join(', ')}.`
        : null
  // Con una semilla cargada, el tamaño de la sala pasa a ser el de la semilla
  useEffect(() => {
    if (isHost && seed && sizeOk && seed.size !== room.config.size) send({ t: 'config', config: { size: seed.size } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, seed?.size, sizeOk, room.config.size])

  return (
    <main className="stage">
      <div className="lobby">
        <div className="card lobby-main">
          <div className="lobby-head">
            <div>
              <span className="muted small">Código de la sala</span>
              <div className="room-code">{room.code}</div>
            </div>
            <button className="btn ghost" onClick={copy}>{copied ? '¡Copiado!' : 'Copiar código'}</button>
          </div>

          <h3>Configuración {isHost ? '' : '(la define el host)'}</h3>
          <label className="field">
            <span>Modo</span>
            <select className="input" disabled={!isHost} value={room.config.mode} onChange={(e) => send({ t: 'config', config: { mode: e.target.value as 'coop' } })}>
              {ROOM_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
            <span className="muted small">{mode?.hint}</span>
          </label>
          <label className="field">
            <span>Tamaño del nonograma</span>
            <select className="input" disabled={!isHost || (!!seed && sizeOk)} value={room.config.size} onChange={(e) => send({ t: 'config', config: { size: Number(e.target.value) } })}>
              {ROOM_SIZES.map((s) => <option key={s} value={s}>{s}×{s}</option>)}
            </select>
          </label>
          {isHost && (
            <label className="field">
              <span>Semilla (opcional)</span>
              <input
                className="input seed-input"
                value={seedText}
                placeholder="Pegá una semilla (NZ1-…)"
                onChange={(e) => setSeedText(e.target.value)}
                aria-label="Semilla del nonograma"
              />
              {seedError && <span className="err small" role="alert">{seedError}</span>}
              {seed && sizeOk && <span className="muted small">Se va a jugar el nonograma de esa semilla ({seed.size}×{seed.size}). No cuenta para el ranking.</span>}
              {!seedText.trim() && <span className="muted small">Si la dejás vacía se genera un nonograma aleatorio.</span>}
            </label>
          )}
          <p className="muted small rk-flag">🏆 Las partidas con nonograma aleatorio de 2 a 4 jugadores (de 5×5 a 30×30) entran al ranking cooperativo.</p>
          <label className="field">
            <span>Jugadores (máximo)</span>
            <select className="input" disabled={!isHost} value={room.config.maxPlayers} onChange={(e) => send({ t: 'config', config: { maxPlayers: Number(e.target.value) } })}>
              {Array.from({ length: PLAYERS_MAX - PLAYERS_MIN + 1 }, (_, i) => PLAYERS_MIN + i).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>

          <h3>Tu color</h3>
          <div className="palette" role="radiogroup" aria-label="Tu color">
            {PALETTE.map((c, i) => (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={me?.color === i}
                aria-label={c.name}
                title={taken.has(i) ? `${c.name} (ocupado)` : c.name}
                disabled={taken.has(i)}
                className={`swatch${me?.color === i ? ' on' : ''}`}
                style={{ background: c.hex }}
                onClick={() => send({ t: 'color', color: i })}
              />
            ))}
          </div>

          <h3>Jugadores ({room.players.length}/{room.config.maxPlayers})</h3>
          <ul className="players">
            {room.players.map((p) => (
              <li key={p.id} className={p.connected ? '' : 'off'}>
                <span className="dot" style={{ background: PALETTE[p.color].hex }} />
                {p.name}
                {p.id === room.hostId && <em> · host</em>}
                {p.id === meId && <em> · vos</em>}
                {!p.connected && <em> · desconectado</em>}
              </li>
            ))}
          </ul>

          <div className="lobby-actions">
            {isHost ? (
              <button className="btn primary" disabled={starting || (!!seedText.trim() && !(seed && sizeOk))} onClick={() => onStart(seed && sizeOk ? seedText.replace(/\s+/g, '') : undefined)}>
                {starting ? 'Preparando nonograma…' : 'Iniciar partida'}
              </button>
            ) : (
              <p className="muted">Esperando que el host inicie la partida…</p>
            )}
            <button className="btn ghost" onClick={onLeave}>Salir de la sala</button>
          </div>
        </div>
        <Chat messages={room.chat} players={room.players} onSend={(text) => send({ t: 'chat', text })} />
      </div>
    </main>
  )
}
