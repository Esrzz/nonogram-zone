import { useEffect } from 'react'
import { useMusic } from '../lib/music'
import { updateSettings, useSettings } from '../lib/settingsStore'

export type SoundtrackKind = 'menu' | 'game'

const TEXT: Record<SoundtrackKind, { title: string; hint: string; dir: string }> = {
  menu: { title: 'Menu Soundtrack', hint: 'Suena en el menú y fuera de las partidas.', dir: 'public/audio/Music' },
  game: { title: 'InGame Soundtrack', hint: 'Suena solo mientras jugás una partida.', dir: 'public/audio/Music/InGame' },
}

/** Elegir qué canciones de una lista se incluyen (tildadas). Las nuevas entran tildadas. */
export default function SoundtrackModal({ kind, onClose }: { kind: SoundtrackKind; onClose: () => void }) {
  const { lists } = useMusic()
  const audio = useSettings().audio
  const tracks = lists[kind]
  const key = kind === 'menu' ? 'menuOff' : 'gameOff'
  const off = audio[key]
  const t = TEXT[kind]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const setOff = (next: string[]) => updateSettings((d) => { d.audio[key] = next })
  const on = tracks.filter((x) => !off.includes(x.file)).length

  return (
    <div className="modal-backdrop hk-backdrop" onClick={onClose}>
      <div className="modal st-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t.title}>
        <div className="modal-header">
          <h2>{t.title}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <p className="muted small">{t.hint}</p>
          {tracks.length === 0 ? (
            <p className="muted">Todavía no hay canciones. Agregalas en {t.dir} y aparecen acá.</p>
          ) : (
            <>
              <div className="st-bar">
                <span className="muted small">{on} de {tracks.length} incluidas</span>
                <span>
                  <button type="button" className="link" disabled={on === tracks.length} onClick={() => setOff([])}>Todas</button>
                  {' · '}
                  <button type="button" className="link" disabled={on === 0} onClick={() => setOff(tracks.map((x) => x.file))}>Ninguna</button>
                </span>
              </div>
              <div className="soundtrack-list">
                {tracks.map((x) => (
                  <label key={x.file} className="soundtrack-item">
                    <input
                      type="checkbox"
                      checked={!off.includes(x.file)}
                      onChange={(e) => setOff(e.target.checked ? off.filter((f) => f !== x.file) : [...off, x.file])}
                    />
                    <span>{x.label}</span>
                  </label>
                ))}
              </div>
            </>
          )}
          <div className="hk-actions">
            <span />
            <button className="btn primary" onClick={onClose}>Listo</button>
          </div>
        </div>
      </div>
    </div>
  )
}
