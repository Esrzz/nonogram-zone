/**
 * Configuración del jugador: valores por defecto y validación.
 * Misma estructura que Monopolio del janeo, sin vista 3D y sin atajos definidos todavía.
 */

import { BINDING_RE } from './hotkeys'

export type HotkeyAction = 'undo'

/** Acciones con atajo (teclado o botón extra del mouse) */
export const HOTKEY_ACTIONS: { id: HotkeyAction; label: string; hint: string }[] = [
  { id: 'undo', label: 'Revertir último cambio', hint: 'Deshace tus trazos, uno por uno, hasta el inicio del nonograma.' },
]
export const DEFAULT_HOTKEYS: Record<HotkeyAction, string> = { undo: 'Mouse3' }

export const UI_SCALE_MIN = 75
export const UI_SCALE_MAX = 125
export const UI_SCALE_STEP = 5

export type Theme = 'gz' | 'dark'
export const THEMES: { id: Theme; label: string }[] = [
  { id: 'gz', label: 'Modo GZ' },
  { id: 'dark', label: 'Modo oscuro' },
]

export interface Settings {
  v: 1
  audio: {
    musicVolume: number
    sfxVolume: number
    /** Canciones del menú que NO se incluyen (destildadas); las nuevas entran solas */
    menuOff: string[]
    /** Canciones de partida que NO se incluyen */
    gameOff: string[]
    /** El usuario dejó la música en pausa: no arranca sola al volver a entrar */
    paused: boolean
    /** En partida, repetir la canción actual en lugar de pasar a la siguiente */
    gameLoop: boolean
    /** Quitar el reproductor de la pantalla (la música sigue sonando) */
    hidePlayer: boolean
  }
  gameplay: {
    /** Tamaño de la interfaz en % (75–125) */
    uiScale: number
    hotkeysEnabled: boolean
    /** Mostrar las instrucciones (pistas) de los dos lados del tablero: izquierda y derecha, arriba y abajo */
    bothSideClues: boolean
    /** Tachar solas las pistas de una fila o columna cuando lo pintado coincide con ellas (aunque no sea la solución) */
    autoStrike: boolean
    /** Al resolver: el trazo queda en la fila o columna de la primera celda pintada (sin diagonales) */
    lockStroke: boolean
    /** Al tachar una pista (o tocar una línea completa) se marcan con cruz las celdas vacías de esa fila o columna */
    autoCross: boolean
    /** Colores: Modo GZ (violeta) o Modo oscuro (negro y blanco) */
    theme: Theme
    /** Atajos personalizados (ver hotkeys.ts) */
    hotkeys: Record<HotkeyAction, string>
  }
}

export const DEFAULT_SETTINGS: Settings = {
  v: 1,
  audio: { musicVolume: 0.5, sfxVolume: 0.7, menuOff: [], gameOff: [], paused: false, gameLoop: true, hidePlayer: false },
  gameplay: { uiScale: 100, hotkeysEnabled: true, bothSideClues: false, autoStrike: false, lockStroke: true, autoCross: false, theme: 'gz', hotkeys: { ...DEFAULT_HOTKEYS } },
}

export const cloneSettings = (s: Settings): Settings => ({
  v: 1,
  audio: { ...s.audio, menuOff: [...s.audio.menuOff], gameOff: [...s.audio.gameOff] },
  gameplay: { ...s.gameplay, hotkeys: { ...s.gameplay.hotkeys } },
})

const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback

const fileList = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 200))].slice(0, 200) : []

/** Acepta cualquier cosa y devuelve una configuración completa y válida (lo que falte o sea inválido, por defecto). */
export function sanitizeSettings(input: unknown): Settings {
  const d = DEFAULT_SETTINGS
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, any>
  const audio = (o.audio && typeof o.audio === 'object' ? o.audio : {}) as Record<string, unknown>
  const gp = (o.gameplay && typeof o.gameplay === 'object' ? o.gameplay : {}) as Record<string, unknown>
  const hk = (gp.hotkeys && typeof gp.hotkeys === 'object' ? gp.hotkeys : {}) as Record<string, unknown>
  const scale = Math.round(num(gp.uiScale, UI_SCALE_MIN, UI_SCALE_MAX, d.gameplay.uiScale) / UI_SCALE_STEP) * UI_SCALE_STEP
  return {
    v: 1,
    audio: {
      musicVolume: num(audio.musicVolume, 0, 1, d.audio.musicVolume),
      sfxVolume: num(audio.sfxVolume, 0, 1, d.audio.sfxVolume),
      menuOff: fileList(audio.menuOff),
      gameOff: fileList(audio.gameOff),
      paused: audio.paused === true,
      gameLoop: typeof audio.gameLoop === 'boolean' ? audio.gameLoop : d.audio.gameLoop,
      hidePlayer: audio.hidePlayer === true,
    },
    gameplay: {
      uiScale: scale,
      hotkeysEnabled: typeof gp.hotkeysEnabled === 'boolean' ? gp.hotkeysEnabled : d.gameplay.hotkeysEnabled,
      bothSideClues: typeof gp.bothSideClues === 'boolean' ? gp.bothSideClues : d.gameplay.bothSideClues,
      autoStrike: typeof gp.autoStrike === 'boolean' ? gp.autoStrike : d.gameplay.autoStrike,
      lockStroke: typeof gp.lockStroke === 'boolean' ? gp.lockStroke : d.gameplay.lockStroke,
      autoCross: typeof gp.autoCross === 'boolean' ? gp.autoCross : d.gameplay.autoCross,
      theme: gp.theme === 'dark' || gp.theme === 'gz' ? gp.theme : d.gameplay.theme,
      hotkeys: {
        undo: typeof hk.undo === 'string' && BINDING_RE.test(hk.undo) ? hk.undo : DEFAULT_HOTKEYS.undo,
      },
    },
  }
}
