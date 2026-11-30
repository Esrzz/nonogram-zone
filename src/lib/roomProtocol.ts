/**
 * Protocolo de las salas multijugador (lo comparten la página y el servidor de salas en `server/`).
 * Las celdas viajan como texto: un carácter por celda ('0' vacía, '1' pintada, '2' cruz). Los dueños, igual:
 * '0' nadie, '1'–'8' = color 1–8 de la paleta.
 */
import type { Clue } from './nonogram'

export type RoomMode = 'coop'
export const ROOM_MODES: { id: RoomMode; label: string; hint: string }[] = [
  { id: 'coop', label: 'Cooperativo', hint: 'Todos pintan el mismo nonograma, cada uno con su color.' },
]

/** Tamaños elegibles en la sala (máximo 50×50 en cooperativo) */
export const ROOM_SIZES = [5, 10, 15, 20, 25, 30, 40, 50] as const
export const COOP_MAX_SIZE = 50
export const PLAYERS_MIN = 2
export const PLAYERS_MAX = 4

/** Cuenta regresiva (3, 2, 1) antes de poder empezar a resolver, en milisegundos */
export const COUNTDOWN_MS = 3000

export const PALETTE = [
  { name: 'Rojo', hex: '#ef4444' },
  { name: 'Azul', hex: '#3b82f6' },
  { name: 'Verde', hex: '#22c55e' },
  { name: 'Naranja', hex: '#f59e0b' },
  { name: 'Violeta', hex: '#a855f7' },
  { name: 'Celeste', hex: '#06b6d4' },
  { name: 'Rosa', hex: '#ec4899' },
  { name: 'Lima', hex: '#a3e635' },
] as const

export const CHAT_MAX = 300
export const CODE_LEN = 5
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LEN)
/** Un código de sala real: el largo justo y solo letras del alfabeto de los códigos (sin I, O, 0 ni 1). Distingue mayúsculas. */
export const isRoomCode = (s: string) => s.length === CODE_LEN && [...s].every((ch) => CODE_ALPHABET.includes(ch))

export interface RoomConfig {
  mode: RoomMode
  size: number
  maxPlayers: number
}
export const DEFAULT_CONFIG: RoomConfig = { mode: 'coop', size: 10, maxPlayers: 2 }

export interface PlayerInfo {
  id: string
  name: string
  /** Índice en PALETTE (0–7) */
  color: number
  connected: boolean
}

export interface ChatMsg {
  id: number
  /** id del jugador; null = aviso del sistema */
  from: string | null
  name: string
  text: string
  ts: number
}

export type Phase = 'lobby' | 'playing' | 'done'

/** Último trazo de un jugador: `s` es el número de trazo y `c` las celdas que cambió en él */
export interface LastStroke {
  s: number
  c: number[]
}

export interface GameSnapshot {
  size: number
  rows: Clue[]
  cols: Clue[]
  cells: string
  owners: string
  /** Hora (del servidor) en que se puede empezar a pintar: es después de la cuenta regresiva */
  startedAt: number
  doneAt: number | null
  /** Pistas tachadas a mano, compartidas entre todos: "r3:1" = fila 3, número 1; "c0:2" = columna 0, número 2 */
  manual: string[]
  /** Pistas que se autotacharon pero alguien destachó a mano */
  autoOff: string[]
  /** Último trazo de cada jugador (clave: dueño 1–8), para marcarlo con un contorno */
  last: Record<string, LastStroke>
  /** La partida cuenta para el ranking (semilla aleatoria, 2 a 4 jugadores) */
  ranked: boolean
}

export interface RoomSnapshot {
  /** Hora del servidor al armar este estado (para compensar relojes distintos) */
  now: number
  code: string
  phase: Phase
  config: RoomConfig
  hostId: string
  players: PlayerInfo[]
  chat: ChatMsg[]
  game: GameSnapshot | null
}

// ---- Mensajes ----
export type ClientMsg =
  | { t: 'hello'; token: string }
  | { t: 'ping' }
  | { t: 'chat'; text: string }
  | { t: 'config'; config: Partial<RoomConfig> }
  | { t: 'color'; color: number }
  /**
   * `random`: pide un nonograma aleatorio. Si el tamaño tiene ranking (ver rankProtocol) lo genera el servidor y
   * `solution` se ignora (puede omitirse); la partida puede entrar al ranking. Con una semilla cargada, o en tamaños
   * sin ranking, `solution` es obligatoria y la partida no cuenta para el ranking.
   */
  | { t: 'start'; solution?: string; random?: boolean }
  /** `s`: número de trazo (todas las celdas de un mismo arrastre llevan el mismo) */
  | { t: 'paint'; c: [number, number][]; s?: number }
  /** Tacha o destacha una pista para todos. `m`: tachada a mano; `a`: destachada a mano aunque la línea esté completa */
  | { t: 'strike'; k: string; m: boolean; a: boolean }
  | { t: 'back' }

export type ServerError = 'no-room' | 'full' | 'started' | 'auth' | 'bad'

export type ServerMsg =
  | { t: 'state'; room: RoomSnapshot }
  | { t: 'chat'; msg: ChatMsg }
  /** Cambios de celdas: [índice, valor, dueño] */
  | { t: 'cells'; c: [number, number, number][] }
  /** Una pista se tachó o destachó (mismo formato que en ClientMsg) */
  | { t: 'strike'; k: string; m: boolean; a: boolean }
  /** Celdas nuevas del último trazo del dueño `by` (1–8); si `s` cambió, el trazo anterior se descarta */
  | { t: 'last'; by: number; s: number; add: number[] }
  | { t: 'done'; doneAt: number }
  | { t: 'pong' }
  | { t: 'error'; code: ServerError; msg: string }
