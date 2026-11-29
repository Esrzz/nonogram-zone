/**
 * Lógica pura del ranking (sin nada de Cloudflare): se puede probar con vitest.
 * El Durable Object `Ranking` (index.js) solo guarda las listas y llama a estas funciones.
 */
import { gridClues } from '../../src/lib/nonogram'
import { decodeSeed } from '../../src/lib/seed'
import { RANK_TOP, boardKey, isCoopPlayers, isRankSize } from '../../src/lib/rankProtocol'
import type { RankEntry, RankPlayer } from '../../src/lib/rankProtocol'

/**
 * Inserta un tiempo en la lista (ordenada de menor a mayor). Ante un empate queda después del que ya estaba.
 * Devuelve la lista nueva y el puesto (1 = el mejor), o `rank: null` si no entra en el top.
 */
export function insertEntry(list: RankEntry[], e: RankEntry, top = RANK_TOP): { list: RankEntry[]; rank: number | null } {
  let idx = list.findIndex((x) => e.t < x.t)
  if (idx < 0) idx = list.length
  if (idx >= top) return { list, rank: null }
  const next = list.slice()
  next.splice(idx, 0, e)
  if (next.length > top) next.length = top
  return { list: next, rank: idx + 1 }
}

/** Tiempo mínimo creíble para pintar `filled` celdas (filtra scripts y envíos truchos; un humano no llega ni cerca). */
export const minSoloMs = (filled: number) => Math.max(1500, filled * 25)

export type SoloCheck = { ok: true; size: number; filled: number } | { ok: false; reason: string }

/**
 * Revisa una resolución en solitario: la semilla es válida y de un tamaño con ranking, el tablero enviado cumple todas
 * las pistas de esa semilla y el tiempo (medido por el servidor, no por el jugador) es creíble.
 * `cells`: un carácter por celda ('0' vacía, '1' pintada, '2' cruz), fila por fila.
 */
export function checkSolo(seed: unknown, cells: unknown, elapsedMs: number): SoloCheck {
  if (typeof seed !== 'string') return { ok: false, reason: 'Semilla inválida.' }
  const d = decodeSeed(seed)
  if (!d || !isRankSize(d.size)) return { ok: false, reason: 'Esa semilla no tiene ranking.' }
  const n = d.size
  if (typeof cells !== 'string' || cells.length !== n * n || !/^[012]+$/.test(cells)) return { ok: false, reason: 'Tablero inválido.' }
  const mine = Array.from(cells, (c) => (c === '1' ? 1 : 0))
  const want = gridClues(d.cells, n, n)
  const got = gridClues(mine, n, n)
  const same = (a: number[][], b: number[][]) => a.length === b.length && a.every((l, i) => l.length === b[i].length && l.every((v, j) => v === b[i][j]))
  if (!same(want.rows, got.rows) || !same(want.cols, got.cols)) return { ok: false, reason: 'El tablero no está resuelto.' }
  const filled = d.cells.reduce((a, b) => a + b, 0)
  if (elapsedMs < minSoloMs(filled)) return { ok: false, reason: 'Tiempo no válido.' }
  return { ok: true, size: n, filled }
}

// ---------- Almacenamiento del ranking ----------

/** Lo mínimo que se usa del almacenamiento de un Durable Object (así se puede probar con un Map) */
export interface KV {
  get<T>(key: string): Promise<T | undefined>
  put(key: string, value: unknown): Promise<unknown>
  delete(key: string): Promise<unknown>
}

/** Una partida en solitario sin terminar caduca a las 6 horas */
export const RUN_MAX_AGE_MS = 6 * 60 * 60_000

export type Reply = { status: number; body: Record<string, unknown> }

/** Listas de mejores tiempos y partidas en solitario en curso. Un solo objeto atiende todo, así que no hay carreras. */
export class RankingStore {
  constructor(private kv: KV) {}

  async board(key: string): Promise<RankEntry[]> {
    return (await this.kv.get<RankEntry[]>(`b:${key}`)) ?? []
  }

  private async add(key: string, entry: RankEntry): Promise<number | null> {
    const r = insertEntry(await this.board(key), entry)
    if (r.rank !== null) await this.kv.put(`b:${key}`, r.list)
    return r.rank
  }

  /** Empieza a contar el tiempo de una partida en solitario (reemplaza la anterior del mismo jugador). */
  async startRun(user: RankPlayer, seed: string, now: number): Promise<void> {
    await this.kv.put(`run:${user.id}`, { seed, at: now })
  }

  /** Termina la partida: el tiempo lo mide el servidor (desde startRun) y el tablero se valida contra la semilla. */
  async finishRun(user: RankPlayer, cells: unknown, now: number): Promise<Reply> {
    const run = await this.kv.get<{ seed: string; at: number }>(`run:${user.id}`)
    if (!run) return { status: 409, body: { ok: false, reason: 'No hay una partida en curso.' } }
    await this.kv.delete(`run:${user.id}`)
    const elapsed = now - run.at
    if (elapsed > RUN_MAX_AGE_MS) return { status: 409, body: { ok: false, reason: 'La partida venció.' } }
    const check = checkSolo(run.seed, cells, elapsed)
    if (!check.ok) return { status: 400, body: check }
    const entry: RankEntry = { t: elapsed, seed: run.seed, size: check.size, players: [{ id: user.id, name: user.name }], at: now }
    return { status: 200, body: { ok: true, ms: elapsed, rank: await this.add(boardKey('solo', check.size), entry) } }
  }

  /** Anota el tiempo de una partida cooperativa (lo manda la sala al terminar; se vuelve a validar acá). */
  async addCoop(rec: unknown, now: number): Promise<Reply> {
    const r = rec as Partial<RankEntry> | null | undefined
    const players = Array.isArray(r?.players) ? r.players : []
    const d = typeof r?.seed === 'string' ? decodeSeed(r.seed) : null
    const t = r?.t
    if (
      !r || !d || !isRankSize(r.size) || d.size !== r.size || typeof t !== 'number' || !Number.isFinite(t) || t <= 0 ||
      !isCoopPlayers(players.length) || !players.every((p) => typeof p?.id === 'string' && typeof p?.name === 'string')
    ) {
      return { status: 400, body: { ok: false } }
    }
    const entry: RankEntry = {
      t: Math.round(t), seed: r.seed as string, size: r.size, at: typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : now,
      players: players.map((p) => ({ id: p.id.slice(0, 40), name: p.name.slice(0, 40) })),
    }
    return { status: 200, body: { ok: true, rank: await this.add(boardKey('coop', r.size, players.length), entry) } }
  }
}
