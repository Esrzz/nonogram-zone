/**
 * Motor de la música (uno solo para toda la página). Las canciones se cargan a demanda: el <audio> se crea y recibe su
 * archivo recién cuando alguien da play (preload = none), así la primera visita solo baja el manifest (unos pocos KB).
 * Hay dos listas: la del menú y la de partida; cada una se arma con las canciones que el usuario dejó tildadas.
 */
import { useSyncExternalStore } from 'react'
import { loadManifest } from './audioManifest'
import type { Track } from './audioManifest'
import { included, keepOrFirst, nextTrack } from './playlist'
import { getSettings, subscribeSettings, updateSettings } from './settingsStore'

export type MusicMode = 'menu' | 'game'

export interface MusicState {
  mode: MusicMode
  /** Todas las canciones encontradas, por lista */
  lists: { menu: Track[]; game: Track[] }
  /** La canción que toca (o tocaría) ahora, de la lista del modo actual */
  current: Track | null
  playing: boolean
}

let state: MusicState = { mode: 'menu', lists: { menu: [], game: [] }, current: null, playing: false }
const listeners = new Set<() => void>()
const set = (patch: Partial<MusicState>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

let el: HTMLAudioElement | null = null
let armed = false // el navegador solo deja sonar tras una interacción del usuario
let started = false
const lastByMode: Record<MusicMode, string | null> = { menu: null, game: null }

const playlist = (mode: MusicMode = state.mode): Track[] =>
  included(state.lists[mode], mode === 'menu' ? getSettings().audio.menuOff : getSettings().audio.gameOff)

function ensureEl(): HTMLAudioElement {
  if (el) return el
  const a = new Audio()
  a.preload = 'none'
  a.volume = getSettings().audio.musicVolume
  a.addEventListener('play', () => set({ playing: true }))
  a.addEventListener('pause', () => set({ playing: false }))
  a.addEventListener('ended', () => advance())
  a.addEventListener('error', () => {
    // Archivo que no carga: se pasa a la siguiente si hay otra, para no quedar trabado
    if (playlist().length > 1) advance()
    else set({ playing: false })
  })
  el = a
  return a
}

function syncLoop() {
  if (el) el.loop = state.mode === 'game' && getSettings().audio.gameLoop
}

function load(track: Track) {
  const a = ensureEl()
  if (a.getAttribute('data-file') !== track.file) {
    a.src = track.file
    a.setAttribute('data-file', track.file)
  }
  syncLoop()
}

function playCurrent() {
  const t = state.current
  if (!t) return
  load(t)
  void ensureEl().play().catch(() => { /* bloqueado: se reintenta con la próxima interacción */ })
}

function setCurrent(t: Track | null, autoplay: boolean) {
  if (t) lastByMode[state.mode] = t.file
  set({ current: t })
  if (!t) {
    el?.pause()
    return
  }
  if (autoplay) playCurrent()
  else if (el && el.getAttribute('data-file') !== t.file) el.pause()
}

const shouldAutoplay = () => armed && started && !getSettings().audio.paused

/** Pasa a la siguiente canción de la lista actual (si hay una sola, la repite) */
function advance(userAction = false) {
  const t = nextTrack(playlist(), state.current?.file ?? null)
  if (!t) return setCurrent(null, false)
  if (t.file === state.current?.file && el) {
    el.currentTime = 0
    if (userAction || shouldAutoplay() || !el.paused) void el.play().catch(() => {})
    return
  }
  setCurrent(t, userAction ? true : !el || !el.paused || shouldAutoplay())
}

export const music = {
  /** Da play (o reanuda): es una decisión del usuario, así que también se recuerda */
  play() {
    started = true
    armed = true
    updateSettings((s) => { s.audio.paused = false })
    if (!state.current) setCurrent(playlist()[0] ?? null, false)
    playCurrent()
  },
  pause() {
    updateSettings((s) => { s.audio.paused = true })
    el?.pause()
  },
  toggle() {
    if (state.playing) music.pause()
    else music.play()
  },
  next() {
    started = true
    armed = true
    updateSettings((s) => { s.audio.paused = false })
    advance(true)
  },
  setLoop(v: boolean) {
    updateSettings((s) => { s.audio.gameLoop = v })
  },
  /** Menú o partida: cambia de lista y sigue sonando (o queda lista) según lo que el usuario dejó */
  setMode(mode: MusicMode) {
    if (mode === state.mode) return
    if (state.current) lastByMode[state.mode] = state.current.file
    set({ mode })
    setCurrent(keepOrFirst(playlist(mode), lastByMode[mode]), shouldAutoplay())
    syncLoop()
  },
  /** Primera interacción del usuario: desde ahí el navegador permite sonar. Respeta la pausa recordada. */
  arm() {
    armed = true
    started = true
    if (!getSettings().audio.paused && state.current && !state.playing) playCurrent()
  },
}

let inited = false
/** Carga la lista de canciones (solo el manifest) y deja todo listo; no descarga ninguna canción. */
export function initMusic() {
  if (inited) return
  inited = true
  void loadManifest().then((m) => {
    set({ lists: { menu: m.music, game: m.game } })
    setCurrent(keepOrFirst(playlist(), null), shouldAutoplay())
  })
  // Volumen, loop y cambios en las listas tildadas
  let prev = getSettings().audio
  subscribeSettings(() => {
    const a = getSettings().audio
    if (el) el.volume = a.musicVolume
    if (a.gameLoop !== prev.gameLoop) syncLoop()
    if (a.menuOff !== prev.menuOff || a.gameOff !== prev.gameOff) {
      const list = playlist()
      if (!list.some((t) => t.file === state.current?.file)) setCurrent(keepOrFirst(list, null), state.playing)
    }
    prev = a
  })
  const gesture = (e: Event) => {
    // El primer toque en el propio reproductor lo maneja el botón (play/pausa), no arranca la música por su cuenta
    if ((e.target as HTMLElement | null)?.closest?.('[data-music-player]')) return
    window.removeEventListener('pointerdown', gesture, true)
    window.removeEventListener('keydown', gesture, true)
    music.arm()
  }
  window.addEventListener('pointerdown', gesture, true)
  window.addEventListener('keydown', gesture, true)
}

export const useMusic = (): MusicState => useSyncExternalStore((cb) => (listeners.add(cb), () => { listeners.delete(cb) }), () => state, () => state)
