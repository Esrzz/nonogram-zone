import { useState } from 'react'
import { THEMES, UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_STEP } from '../lib/settings'
import { updateSettings, useSettings } from '../lib/settingsStore'
import { useFullscreen } from '../lib/useFullscreen'
import HotkeysModal from './HotkeysModal'
import { useMusic } from '../lib/music'

type Tab = 'video' | 'audio' | 'jugabilidad' | 'otros'

interface Props {
  musicVolume: number
  sfxVolume: number
  onMusicVolume: (v: number) => void
  onSfxVolume: (v: number) => void
  onClose: () => void
  /** Con sesión: permite cambiar la contraseña del perfil */
  canChangePassword?: boolean
  onChangePassword?: () => void
}

export default function SettingsModal({
  musicVolume,
  sfxVolume,
  onMusicVolume,
  onSfxVolume,
  onClose,
  canChangePassword,
  onChangePassword,
}: Props) {
  const [tab, setTab] = useState<Tab>('audio')
  const { lists } = useMusic()
  const fs = useFullscreen()
  const gameplay = useSettings().gameplay
  const [hotkeysOpen, setHotkeysOpen] = useState(false)
  const audio = useSettings().audio

  const toggleTrack = (key: 'menuOff' | 'gameOff', file: string, on: boolean) =>
    updateSettings((d) => {
      d.audio[key] = on ? d.audio[key].filter((f) => f !== file) : [...d.audio[key], file]
    })

  const TABS: { id: Tab; label: string }[] = [
    { id: 'video',       label: '🖥 Video' },
    { id: 'audio',       label: '🔊 Audio' },
    { id: 'jugabilidad', label: '🎮 Jugabilidad' },
    { id: 'otros',       label: '⚙ Otros' },
  ]

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Configuraciones">
        <div className="modal-header">
          <h2>Configuraciones</h2>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>

        <div className="modal-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`modal-tab${tab === t.id ? ' active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="modal-body">
          {tab === 'audio' && (
            <div className="settings-section">
              <div className="setting-row">
                <label className="setting-label">
                  Volumen de música
                  <span className="setting-value">{Math.round(musicVolume * 100)}%</span>
                </label>
                <input
                  type="range"
                  className="slider"
                  min={0}
                  max={1}
                  step={0.01}
                  value={musicVolume}
                  onChange={(e) => onMusicVolume(Number(e.target.value))}
                />
              </div>

              <div className="setting-row">
                <label className="setting-label">
                  Volumen de efectos
                  <span className="setting-value">{Math.round(sfxVolume * 100)}%</span>
                </label>
                <input
                  type="range"
                  className="slider"
                  min={0}
                  max={1}
                  step={0.01}
                  value={sfxVolume}
                  onChange={(e) => onSfxVolume(Number(e.target.value))}
                />
              </div>

              {([
                ['menuOff', 'Menu Soundtrack', 'Suena en el menú y fuera de las partidas.', lists.menu, audio.menuOff, 'public/audio/Music'],
                ['gameOff', 'InGame Soundtrack', 'Suena solo mientras jugás una partida.', lists.game, audio.gameOff, 'public/audio/Music/InGame'],
              ] as const).map(([key, title, hint, tracks, off, dir]) => (
                <div className="setting-row" key={key}>
                  <label className="setting-label">{title}</label>
                  <p className="setting-hint">{hint}</p>
                  {tracks.length === 0 ? (
                    <p className="muted">Todavía no hay canciones. Agregalas en {dir} y aparecen acá.</p>
                  ) : (
                    <div className="soundtrack-list">
                      {tracks.map((t) => (
                        <label key={t.file} className="soundtrack-item">
                          <input type="checkbox" checked={!off.includes(t.file)} onChange={(e) => toggleTrack(key, t.file, e.target.checked)} />
                          <span>{t.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'video' && (
            <div className="settings-section">
              <div className="setting-row">
                <label className="setting-label">
                  Pantalla completa
                  <span className="setting-value">{fs.on ? 'Sí' : 'No'}</span>
                </label>
                <div className="check" style={{ justifyContent: 'space-between' }}>
                  <span>Ocupar toda la pantalla</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={fs.on}
                    aria-label="Pantalla completa"
                    className="vtoggle"
                    disabled={!fs.supported}
                    onClick={() => void fs.toggle()}
                  />
                </div>
                {!fs.supported && <p className="setting-hint">Tu navegador no permite la pantalla completa.</p>}
              </div>
            </div>
          )}

          {tab === 'jugabilidad' && (
            <div className="settings-section">
              <div className="setting-row">
                <label className="setting-label">
                  Tamaño de la interfaz
                  <span className="setting-value">{gameplay.uiScale}%</span>
                </label>
                <input
                  type="range"
                  className="slider"
                  aria-label="Tamaño de la interfaz"
                  min={UI_SCALE_MIN}
                  max={UI_SCALE_MAX}
                  step={UI_SCALE_STEP}
                  value={gameplay.uiScale}
                  onChange={(e) => updateSettings((s) => { s.gameplay.uiScale = Number(e.target.value) })}
                />
                <div className="setting-hint scale-hint">
                  <span>{UI_SCALE_MIN}%</span>
                  <button type="button" className="link-btn" disabled={gameplay.uiScale === 100} onClick={() => updateSettings((s) => { s.gameplay.uiScale = 100 })}>
                    Volver a 100%
                  </button>
                  <span>{UI_SCALE_MAX}%</span>
                </div>
              </div>

              <div className="setting-row">
                <label className="setting-label">
                  Colores
                  <span className="setting-value">{THEMES.find((t) => t.id === gameplay.theme)?.label}</span>
                </label>
                <div className="seg" role="group" aria-label="Colores">
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={gameplay.theme === t.id}
                      onClick={() => updateSettings((s) => { s.gameplay.theme = t.id })}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <label className="setting-label">
                  Instrucciones de ambos lados
                  <span className="setting-value">{gameplay.bothSideClues ? 'Sí' : 'No'}</span>
                </label>
                <div className="check" style={{ justifyContent: 'space-between' }}>
                  <span>Repetir las pistas a la derecha y abajo del tablero</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={gameplay.bothSideClues}
                    aria-label="Instrucciones de ambos lados"
                    className="vtoggle"
                    onClick={() => updateSettings((s) => { s.gameplay.bothSideClues = !s.gameplay.bothSideClues })}
                  />
                </div>
              </div>

              <div className="setting-row">
                <label className="setting-label">
                  Bloquear trazo
                  <span className="setting-value">{gameplay.lockStroke ? 'Sí' : 'No'}</span>
                </label>
                <div className="check" style={{ justifyContent: 'space-between' }}>
                  <span>Al resolver, el trazo queda en la fila o columna de la primera celda pintada (sin diagonales)</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={gameplay.lockStroke}
                    aria-label="Bloquear trazo"
                    className="vtoggle"
                    onClick={() => updateSettings((s) => { s.gameplay.lockStroke = !s.gameplay.lockStroke })}
                  />
                </div>
                <p className="setting-hint">Al crear nonogramas el trazo siempre es libre.</p>
              </div>

              <div className="setting-row">
                <label className="setting-label">
                  Autocompletar cruces
                  <span className="setting-value">{gameplay.autoCross ? 'Sí' : 'No'}</span>
                </label>
                <div className="check" style={{ justifyContent: 'space-between' }}>
                  <span>Al hacer clic en una pista para tacharla y dejar la línea completa (o tocar una pista de una línea ya coincidente), se marcan con × las celdas vacías que quedan</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={gameplay.autoCross}
                    aria-label="Autocompletar cruces"
                    className="vtoggle"
                    onClick={() => updateSettings((s) => { s.gameplay.autoCross = !s.gameplay.autoCross })}
                  />
                </div>
                <p className="setting-hint">Solo actúa cuando vos tachás una pista con un clic; nunca por sí solo.</p>
              </div>

              <div className="setting-row">
                <label className="setting-label">
                  Tachado automático
                  <span className="setting-value">{gameplay.autoStrike ? 'Sí' : 'No'}</span>
                </label>
                <div className="check" style={{ justifyContent: 'space-between' }}>
                  <span>Tachar las pistas de una fila o columna cuando lo pintado coincide con ellas</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={gameplay.autoStrike}
                    aria-label="Tachado automático"
                    className="vtoggle"
                    onClick={() => updateSettings((s) => { s.gameplay.autoStrike = !s.gameplay.autoStrike })}
                  />
                </div>
                <p className="setting-hint">También podés tachar y destachar un número a mano tocándolo, incluso los tachados solos. Si la fila deja de coincidir, se destachan solos los automáticos.</p>
              </div>

              <div className="setting-row">
                <label className="setting-label">
                  Atajos de teclado
                  <span className="setting-value">{gameplay.hotkeysEnabled ? 'Sí' : 'No'}</span>
                </label>
                <div className="check" style={{ justifyContent: 'space-between' }}>
                  <span>Habilitar atajos de teclado</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={gameplay.hotkeysEnabled}
                    aria-label="Habilitar atajos de teclado"
                    className="vtoggle"
                    onClick={() => updateSettings((s) => { s.gameplay.hotkeysEnabled = !s.gameplay.hotkeysEnabled })}
                  />
                </div>
                <button type="button" className="btn ghost" onClick={() => setHotkeysOpen(true)}>
                  ⌨️ Personalizar atajos
                </button>
              </div>
            </div>
          )}

          {tab === 'otros' && (
            <div className="settings-section">
              <div className="setting-row">
                <label className="setting-label">
                  Reproductor de música
                  <span className="setting-value">{audio.hidePlayer ? 'Oculto' : 'Visible'}</span>
                </label>
                <div className="check" style={{ justifyContent: 'space-between' }}>
                  <span>Deshabilitar reproductor de música</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audio.hidePlayer}
                    aria-label="Deshabilitar reproductor de música"
                    className="vtoggle"
                    onClick={() => updateSettings((d) => { d.audio.hidePlayer = !d.audio.hidePlayer })}
                  />
                </div>
                <p className="setting-hint">Quita el reproductor de la pantalla. La música sigue sonando según lo que elegiste en Audio.</p>
              </div>
              {canChangePassword ? (
                <div className="setting-row">
                  <label className="setting-label">Contraseña del perfil</label>
                  <p className="setting-hint">Se pide a quien entre con solo tu nombre, sin Discord.</p>
                  <button type="button" className="btn ghost" onClick={onChangePassword}>Cambiar contraseña</button>
                </div>
              ) : (
                <p className="muted">Entrá con Discord o con la contraseña de tu perfil para poder cambiarla desde acá.</p>
              )}
            </div>
          )}
        </div>
      </div>
      {hotkeysOpen && <HotkeysModal onClose={() => setHotkeysOpen(false)} />}
    </div>
  )
}
