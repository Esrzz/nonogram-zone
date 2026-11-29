/**
 * Ranking de tiempos: tipos y constantes que comparten la página y el servidor (`server/`).
 * Un "tablero" del ranking es una lista de los mejores tiempos para un modo y un tamaño:
 *  - solitario: un tablero por tamaño ("solo:10")
 *  - cooperativo: un tablero por cantidad de jugadores y tamaño ("coop:2:10")
 * Solo cuentan los nonogramas de semilla aleatoria (no las semillas pegadas ni los guardados).
 */

/** Tamaños que tienen ranking */
export const RANK_SIZES = [5, 10, 15, 20, 25, 30] as const
/** Cuántos tiempos se guardan y se muestran por tablero */
export const RANK_TOP = 100
/** Cantidad de jugadores que tiene ranking cooperativo */
export const COOP_RANK_PLAYERS = [2, 3, 4] as const

export type RankKind = 'solo' | 'coop'

export interface RankPlayer {
  id: string
  name: string
}

/** Un tiempo del ranking. Un mismo jugador puede ocupar varios lugares. */
export interface RankEntry {
  /** Tiempo en milisegundos */
  t: number
  /** Semilla del nonograma (para volver a intentarlo) */
  seed: string
  size: number
  /** Quién lo logró: una persona en solitario, 2 a 4 en cooperativo */
  players: RankPlayer[]
  /** Cuándo se logró (ms desde 1970) */
  at: number
}

export const isRankSize = (n: unknown): n is (typeof RANK_SIZES)[number] =>
  typeof n === 'number' && (RANK_SIZES as readonly number[]).includes(n)

export const isCoopPlayers = (n: unknown): n is (typeof COOP_RANK_PLAYERS)[number] =>
  typeof n === 'number' && (COOP_RANK_PLAYERS as readonly number[]).includes(n)

/** Clave del tablero: "solo:10" o "coop:2:10" */
export const boardKey = (kind: RankKind, size: number, players = 1): string =>
  kind === 'solo' ? `solo:${size}` : `coop:${players}:${size}`
