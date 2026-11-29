import { useState } from 'react'
import { CODE_LEN, normalizeCode } from '../lib/roomProtocol'
import { decodeSeed } from '../lib/seed'

interface Props {
  /** Sin sesión no se puede jugar en sala */
  hasSession: boolean
  busy: boolean
  error: string | null
  initialCode?: string
  /** Semilla de un récord del ranking que se quiere intentar: al crear la sala ya queda cargada en el lobby */
  pendingSeed?: string | null
  onClearSeed?: () => void
  onCreate: () => void
  onJoin: (code: string) => void
}

/** Entrada al multijugador: crear una sala o unirse con un código. */
export default function MultiHome({ hasSession, busy, error, initialCode = '', pendingSeed, onClearSeed, onCreate, onJoin }: Props) {
  const [code, setCode] = useState(initialCode)
  const seedSize = pendingSeed ? decodeSeed(pendingSeed)?.size : undefined
  return (
    <main className="stage">
      <div className="card multi-home">
        <h2>Multijugador</h2>
        {!hasSession && (
          <p className="err" role="alert">
            Para jugar en sala necesitás iniciar sesión (con Discord o con la contraseña de tu perfil). Abrí el menú de tu perfil (arriba a la derecha) y elegí "Cambiar perfil" para entrar.
          </p>
        )}
        {seedSize && (
          <p className="ok" role="status">
            🏆 Vas a intentar una semilla del ranking ({seedSize}×{seedSize}). Creá la sala y va a aparecer ya cargada en el lobby.{' '}
            <button type="button" className="link" onClick={onClearSeed}>Cancelar</button>
          </p>
        )}
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn primary" disabled={!hasSession || busy} onClick={onCreate}>
          {busy ? 'Creando…' : 'Crear sala'}
        </button>
        <div className="or"><span>o unite a una</span></div>
        <form
          className="join-row"
          onSubmit={(e) => {
            e.preventDefault()
            if (code.length === CODE_LEN) onJoin(code)
          }}
        >
          <input
            className="input code-input"
            value={code}
            maxLength={CODE_LEN}
            placeholder="CÓDIGO"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => setCode(normalizeCode(e.target.value))}
            aria-label="Código de la sala"
          />
          <button className="btn ghost" type="submit" disabled={!hasSession || busy || code.length !== CODE_LEN}>Unirme</button>
        </form>
      </div>
    </main>
  )
}
