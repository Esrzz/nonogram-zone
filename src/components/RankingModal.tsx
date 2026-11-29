import { useEffect, useRef, useState } from 'react'
import Avatar from './Avatar'
import { fetchBoard, fmtRank, rankMock } from '../lib/ranking'
import { COOP_RANK_PLAYERS, RANK_SIZES } from '../lib/rankProtocol'
import type { RankEntry, RankKind } from '../lib/rankProtocol'

interface Props {
  /** Perfiles de la comunidad, para mostrar el avatar de cada jugador */
  members: { id: string; name: string; avatar: string | null }[]
  onClose: () => void
  /** Probar en solitario la semilla de un récord (no cuenta para el ranking) */
  onPlaySolo: (seed: string) => void
  /** Crear una sala cooperativa con la semilla de un récord ya cargada */
  onPlayCoop: (seed: string) => void
}

const MEDAL = ['🥇', '🥈', '🥉']

/**
 * Ranking: los mejores tiempos (hasta 100 por lista) de cada tamaño, separados por modo. "Puntos" queda reservado para
 * cuando haya partidas rankeds. Solo cuentan los nonogramas de semilla aleatoria; cada récord muestra su semilla y se
 * puede volver a intentar con ella.
 */
export default function RankingModal({ members, onClose, onPlaySolo, onPlayCoop }: Props) {
  const [tab, setTab] = useState<'times' | 'points'>('times')
  const [mode, setMode] = useState<RankKind>('solo')
  const [size, setSize] = useState<number>(10)
  const [players, setPlayers] = useState<number>(2)
  const [entries, setEntries] = useState<RankEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState<number | null>(null)
  const mock = rankMock() !== null
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (tab !== 'times') return
    const ctrl = new AbortController()
    setEntries(null)
    setFailed(false)
    if (bodyRef.current) bodyRef.current.scrollTop = 0 // otra lista: se vuelve al primer puesto
    fetchBoard(mode, size, players, ctrl.signal).then((r) => {
      if (ctrl.signal.aborted) return
      if (r === null) setFailed(true)
      else setEntries(r)
    })
    return () => ctrl.abort()
  }, [tab, mode, size, players])

  const copy = async (seed: string, i: number) => {
    try {
      await navigator.clipboard.writeText(seed)
      setCopied(i)
      setTimeout(() => setCopied((c) => (c === i ? null : c)), 1500)
    } catch {
      /* sin permiso: se copia a mano desde el texto */
    }
  }
  const avatarOf = (id: string) => members.find((m) => m.id === id)?.avatar ?? null

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal rk-modal" role="dialog" aria-modal="true" aria-labelledby="rk-title">
        <div className="modal-header">
          <h2 id="rk-title">🏆 Ranking</h2>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'times'} className={`modal-tab${tab === 'times' ? ' active' : ''}`} onClick={() => setTab('times')}>Tiempos récord</button>
          <button role="tab" aria-selected={tab === 'points'} className={`modal-tab${tab === 'points' ? ' active' : ''}`} onClick={() => setTab('points')}>Puntos</button>
        </div>

        {tab === 'points' ? (
          <div className="modal-body rk-body">
            <div className="rk-empty">
              <span aria-hidden="true">🛠</span>
              <strong>Próximamente</strong>
              <p className="muted">Acá va a estar el ranking por puntos de las partidas rankeds, separado por modo (solitario y cooperativo).</p>
            </div>
          </div>
        ) : (
          <>
            <div className="rk-filters">
              <div className="rk-line">
                <div className="seg rk-modes" role="group" aria-label="Modo">
                  <button type="button" aria-pressed={mode === 'solo'} onClick={() => setMode('solo')}>Solitario</button>
                  <button type="button" aria-pressed={mode === 'coop'} onClick={() => setMode('coop')}>Cooperativo</button>
                </div>
                {mode === 'coop' && (
                  <select className="input sm rk-players" value={players} onChange={(e) => setPlayers(Number(e.target.value))} aria-label="Cantidad de jugadores">
                    {COOP_RANK_PLAYERS.map((n) => <option key={n} value={n}>{n} jugadores</option>)}
                  </select>
                )}
              </div>
              <div className="seg wrap rk-sizes" role="group" aria-label="Tamaño">
                {RANK_SIZES.map((s) => (
                  <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(s)}>{s}×{s}</button>
                ))}
              </div>
              <p className="muted small">
                Los mejores {entries?.length ? entries.length : 100} tiempos con semilla aleatoria{mode === 'coop' ? `, en equipos de ${players}` : ''}. Un mismo jugador puede ocupar varios lugares.
                {mock && <strong className="rk-mock"> · Datos de prueba</strong>}
              </p>
            </div>

            <div className="modal-body rk-body" ref={bodyRef}>
              {failed ? (
                <p className="err" role="alert">No se pudo cargar el ranking. Probá de nuevo en un rato.</p>
              ) : entries === null ? (
                <p className="muted" role="status">Cargando…</p>
              ) : entries.length === 0 ? (
                <div className="rk-empty">
                  <span aria-hidden="true">🏁</span>
                  <strong>Todavía no hay tiempos</strong>
                  <p className="muted">Resolvé un nonograma aleatorio de {size}×{size}{mode === 'coop' ? ` con ${players} jugadores` : ''} y sé el primero.</p>
                </div>
              ) : (
                <ol className="rk-list">
                  {entries.map((e, i) => (
                    <li key={`${e.at}-${i}`} className={`rk-row${i < 3 ? ` top${i + 1}` : ''}`}>
                      <span className="rk-pos">{i < 3 ? MEDAL[i] : i + 1}</span>
                      <div className="rk-who">
                        {e.players.map((p) => (
                          <span key={p.id} className="rk-player"><Avatar name={p.name} src={avatarOf(p.id)} size={22} />{p.name}</span>
                        ))}
                      </div>
                      <span className="rk-time">{fmtRank(e.t)}</span>
                      <div className="rk-meta">
                        <span className="rk-size">{e.size}×{e.size}</span>
                        <code className="rk-seed" title={e.seed}>{e.seed}</code>
                      </div>
                      <div className="rk-actions">
                        <button type="button" className="link" onClick={() => copy(e.seed, i)}>{copied === i ? '¡Copiada!' : 'Copiar semilla'}</button>
                        <button type="button" className="btn ghost rk-try" onClick={() => (mode === 'solo' ? onPlaySolo(e.seed) : onPlayCoop(e.seed))}>
                          {mode === 'solo' ? 'Probar' : 'Intentar en sala'}
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
