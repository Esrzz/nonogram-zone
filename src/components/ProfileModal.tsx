import { useEffect, useState } from 'react'
import Avatar from './Avatar'
import SeedChip from './SeedChip'
import { fetchProfile, fmtRank } from '../lib/ranking'
import type { ProfileBest, RankProfile } from '../lib/rankProtocol'

interface Props {
  id: string
  name: string
  avatar: string | null
  /** Solo en el perfil propio: nonogramas resueltos según el historial de este navegador (incluye los no rankeados) */
  localSolved?: number
  onClose: () => void
}

/** Texto de un tablero: "10×10" o "10×10 · 2 jugadores" */
const boardLabel = (b: ProfileBest) => `${b.size}×${b.size}${b.kind === 'coop' ? ` · ${b.players} jugadores` : ''}`

/**
 * Perfil de un jugador: nonogramas resueltos, Elo y sus mejores tiempos por tablero. Todo sale del servidor, así que
 * solo cuentan las partidas rankeadas (las demás no se pueden verificar). Se abre desde el buscador de perfiles y
 * desde el nombre de cada jugador en el ranking.
 */
export default function ProfileModal({ id, name, avatar, localSolved, onClose }: Props) {
  const [profile, setProfile] = useState<RankProfile | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    const ctrl = new AbortController()
    setProfile(null)
    setFailed(false)
    fetchProfile(id, ctrl.signal).then((r) => {
      if (ctrl.signal.aborted) return
      if (r === null) setFailed(true)
      else setProfile(r)
    })
    return () => ctrl.abort()
  }, [id])

  const solo = profile?.best.filter((b) => b.kind === 'solo') ?? []
  const coop = profile?.best.filter((b) => b.kind === 'coop') ?? []
  const total = profile ? profile.solved.solo + profile.solved.coop : 0

  const records = (list: ProfileBest[]) => (
    <ul className="pf-records">
      {list.map((b) => (
        <li key={`${b.kind}-${b.players}-${b.size}`} className="pf-record">
          <span className="rk-size">{boardLabel(b)}</span>
          <strong className="pf-time">{fmtRank(b.t)}</strong>
          <SeedChip seed={b.seed} />
        </li>
      ))}
    </ul>
  )

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal pf-modal" role="dialog" aria-modal="true" aria-labelledby="pf-title">
        <div className="modal-header">
          <h2 id="pf-title" className="pf-title"><Avatar name={name} src={avatar} size={44} />{name}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body pf-body">
          {failed ? (
            <p className="err" role="alert">No se pudo cargar el perfil. Probá de nuevo en un rato.</p>
          ) : profile === null ? (
            <p className="muted" role="status">Cargando…</p>
          ) : (
            <>
              <div className="pf-stats">
                <div className="pf-stat"><span className="pf-num">{total}</span><span className="pf-cap">Nonogramas resueltos</span></div>
                <div className="pf-stat"><span className="pf-num">{profile.elo.value}</span><span className="pf-cap">Elo{profile.elo.games === 0 ? ' · sin duelos todavía' : ''}</span></div>
                <div className="pf-stat"><span className="pf-num">{profile.best.length}</span><span className="pf-cap">Récords personales</span></div>
              </div>
              <p className="muted small">
                {profile.solved.solo} en solitario y {profile.solved.coop} en cooperativo. Cuentan solo las partidas rankeadas, que el servidor verifica.
                {localSolved !== undefined && <> En el historial de este navegador figuran {localSolved} resueltos en total (incluye guardados, mensual y semillas cargadas).</>}
              </p>

              <h3 className="pf-h">Tiempos récord</h3>
              {profile.best.length === 0 ? (
                <div className="rk-empty">
                  <span aria-hidden="true">🏁</span>
                  <strong>Todavía no tiene tiempos</strong>
                  <p className="muted">Los tiempos aparecen al resolver nonogramas aleatorios con sesión iniciada.</p>
                </div>
              ) : (
                <>
                  {solo.length > 0 && <><h4 className="pf-sub">Solitario</h4>{records(solo)}</>}
                  {coop.length > 0 && <><h4 className="pf-sub">Cooperativo</h4>{records(coop)}</>}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
