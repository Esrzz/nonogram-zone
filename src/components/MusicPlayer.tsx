import { useEffect, useRef, useState } from 'react'
import { music, useMusic } from '../lib/music'
import { included } from '../lib/playlist'
import { updateSettings, useSettings } from '../lib/settingsStore'

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d={d} /></svg>
)
const PLAY = 'M8 5v14l11-7z'
const PAUSE = 'M6 5h4v14H6zm8 0h4v14h-4z'
const NEXT = 'M6 6l8.5 6L6 18zM16 6h2v12h-2z'
const VOL = 'M3 9v6h4l5 5V4L7 9zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z'
const LOOP = 'M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z'

/** Reproductor discreto del header: tema actual, pausa, siguiente, volumen y (en partida) repetir. */
export default function MusicPlayer() {
  const m = useMusic()
  const a = useSettings().audio
  const [volOpen, setVolOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const list = included(m.lists[m.mode], m.mode === 'menu' ? a.menuOff : a.gameOff)
  const empty = !m.current

  useEffect(() => {
    if (!volOpen) return
    const close = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setVolOpen(false) }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [volOpen])

  return (
    <div className="music-player" data-music-player ref={box} role="group" aria-label="Reproductor de música">
      <div className="mp-text">
        <span className="mp-state">{m.playing ? 'Tocando ahora' : 'En pausa'}</span>
        <strong className="mp-title" title={m.current?.label}>{m.current?.label ?? 'Sin canciones'}</strong>
      </div>
      <button className="mp-btn" onClick={() => music.toggle()} disabled={empty} aria-label={m.playing ? 'Pausar' : 'Reproducir'} title={m.playing ? 'Pausar' : 'Reproducir'}>
        <Icon d={m.playing ? PAUSE : PLAY} />
      </button>
      <button className="mp-btn" onClick={() => music.next()} disabled={list.length < 2} aria-label="Siguiente canción" title="Siguiente">
        <Icon d={NEXT} />
      </button>
      {m.mode === 'game' && (
        <button className={`mp-btn${a.gameLoop ? ' on' : ''}`} onClick={() => music.setLoop(!a.gameLoop)} aria-pressed={a.gameLoop} aria-label="Repetir canción" title={a.gameLoop ? 'Repitiendo esta canción' : 'Repetir canción'}>
          <Icon d={LOOP} />
        </button>
      )}
      <div className="mp-vol">
        <button className={`mp-btn${volOpen ? ' on' : ''}`} onClick={() => setVolOpen((o) => !o)} aria-expanded={volOpen} aria-label="Volumen de la música" title="Volumen">
          <Icon d={VOL} />
        </button>
        {volOpen && (
          <div className="mp-vol-pop">
            <input
              type="range"
              className="mp-vol-range"
              min={0}
              max={1}
              step={0.01}
              value={a.musicVolume}
              aria-label="Volumen de la música"
              onChange={(e) => updateSettings((s) => { s.audio.musicVolume = Number(e.target.value) })}
            />
          </div>
        )}
      </div>
    </div>
  )
}
