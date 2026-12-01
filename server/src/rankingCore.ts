/**
 * Lógica pura del ranking (sin nada de Cloudflare): se puede probar con vitest.
 * El Durable Object `Ranking` (index.js) solo guarda las listas y llama a estas funciones.
 */
import { gridClues } from '../../src/lib/nonogram'
import { densityRange } from '../../src/lib/generator'
import { decodeSeed } from '../../src/lib/seed'
import { COOP_RANK_PLAYERS, ELO_START, RANK_SIZES, RANK_TOP, boardKey, isCoopPlayers, isRankSize } from '../../src/lib/rankProtocol'
import type { ProfileBest, RankEntry, RankPlayer, RankProfile } from '../../src/lib/rankProtocol'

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

/**
 * Tiempo mínimo creíble para pintar `filled` celdas (filtra scripts y envíos truchos; un humano no llega ni cerca).
 * 80 ms por celda pintada, con un piso de 3 s: un 30×30 (≈650 celdas) no puede anotarse en menos de ~52 s.
 */
export const minSoloMs = (filled: number) => Math.max(3000, filled * 80)

/**
 * Densidad mínima (0–1) de pintado para que una imagen cuente en el ranking. Los nonogramas que genera el servidor
 * nacen con `densityRange(size)[0]` o más (la reparación por lógica puede restar unas pocas celdas, de ahí el margen).
 * Evita imágenes casi vacías, que se resuelven en un instante.
 */
export const minRankDensity = (size: number) => Math.max(0.3, densityRange(size)[0] - 0.08)
export const densityOk = (filled: number, size: number) => filled >= Math.ceil(minRankDensity(size) * size * size)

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
  if (!densityOk(filled, n)) return { ok: false, reason: 'Esa semilla no es válida para el ranking.' }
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
/** Mínimo entre dos pedidos de nonograma nuevo del mismo jugador (evita pedir sin parar hasta que salga uno fácil) */
export const NEW_RUN_GAP_MS = 1500

export type Reply = { status: number; body: Record<string, unknown> }

/** Partida en solitario: `at` es null hasta que el jugador avisa que terminó la cuenta regresiva */
interface Run {
  seed: string
  at: number | null
  issued?: number
}

/** Estadísticas guardadas de un jugador: cantidad de resueltos y mejor tiempo por tablero (clave = boardKey) */
interface UserRec {
  name: string
  solo: number
  coop: number
  best: Record<string, { t: number; seed: string; at: number }>
}

/** Todas las claves de tablero que existen (para recorrerlas) */
const allBoards = (): { key: string; kind: 'solo' | 'coop'; size: number; players: number }[] => [
  ...RANK_SIZES.map((size) => ({ key: boardKey('solo', size), kind: 'solo' as const, size, players: 1 })),
  ...COOP_RANK_PLAYERS.flatMap((players) => RANK_SIZES.map((size) => ({ key: boardKey('coop', size, players), kind: 'coop' as const, size, players }))),
]

/** Listas de mejores tiempos y partidas en solitario en curso. Un solo objeto atiende todo, así que no hay carreras. */
export class RankingStore {
  constructor(private kv: KV) {}

  async board(key: string): Promise<RankEntry[]> {
    return (await this.kv.get<RankEntry[]>(`b:${key}`)) ?? []
  }

  /**
   * Estadísticas de un jugador. Si todavía no tiene registro propio, se arman con lo que ya figura en las listas
   * (los tiempos anotados antes de que existieran los perfiles).
   */
  private async rec(id: string, name: string): Promise<UserRec> {
    const saved = await this.kv.get<UserRec>(`u:${id}`)
    if (saved) return saved
    const r: UserRec = { name, solo: 0, coop: 0, best: {} }
    for (const b of allBoards()) {
      for (const e of await this.board(b.key)) {
        if (!e.players.some((p) => p.id === id)) continue
        r[b.kind]++
        if (!r.best[b.key] || e.t < r.best[b.key].t) r.best[b.key] = { t: e.t, seed: e.seed, at: e.at }
      }
    }
    return r
  }

  /** Suma una partida resuelta (ya validada) al registro del jugador y lo guarda */
  private async credit(r: UserRec, id: string, name: string, kind: 'solo' | 'coop', key: string, e: { t: number; seed: string; at: number }): Promise<void> {
    r.name = name
    r[kind]++
    if (!r.best[key] || e.t < r.best[key].t) r.best[key] = { t: e.t, seed: e.seed, at: e.at }
    await this.kv.put(`u:${id}`, r)
  }

  /** Perfil público de un jugador (vacío si nunca jugó una partida rankeada) */
  async profile(id: string): Promise<RankProfile> {
    const r = await this.rec(id, '')
    const boards = new Map(allBoards().map((b) => [b.key, b]))
    const best: ProfileBest[] = []
    for (const [key, v] of Object.entries(r.best)) {
      const b = boards.get(key)
      if (b) best.push({ kind: b.kind, size: b.size, players: b.players, t: v.t, seed: v.seed, at: v.at })
    }
    best.sort((a, b) => (a.kind === b.kind ? a.players - b.players || a.size - b.size : a.kind === 'solo' ? -1 : 1))
    return { id, name: r.name || null, solved: { solo: r.solo, coop: r.coop }, best, elo: { value: ELO_START, games: 0 } }
  }

  private async add(key: string, entry: RankEntry): Promise<number | null> {
    const r = insertEntry(await this.board(key), entry)
    if (r.rank !== null) await this.kv.put(`b:${key}`, r.list)
    return r.rank
  }

  /**
   * Paso 1 de una partida en solitario: el SERVIDOR elige el nonograma (`makeSeed`), no el jugador. Reemplaza la partida
   * anterior del mismo jugador. El tiempo todavía no corre: empieza con `startRun`.
   */
  async newRun(user: RankPlayer, size: unknown, now: number, makeSeed: (size: number) => string): Promise<Reply> {
    if (!isRankSize(size)) return { status: 400, body: { ok: false, reason: 'Ese tamaño no tiene ranking.' } }
    const prev = await this.kv.get<Run>(`run:${user.id}`)
    const last = prev ? (prev.issued ?? prev.at ?? 0) : 0
    if (prev && now - last < NEW_RUN_GAP_MS) return { status: 429, body: { ok: false, reason: 'Esperá un momento.' } }
    const seed = makeSeed(size)
    await this.kv.put(`run:${user.id}`, { seed, at: null, issued: now } satisfies Run)
    return { status: 200, body: { ok: true, seed } }
  }

  /** Paso 2: la página avisa que terminó la cuenta regresiva y el servidor empieza a medir. Solo una vez por partida. */
  async startRun(user: RankPlayer, now: number): Promise<Reply> {
    const run = await this.kv.get<Run>(`run:${user.id}`)
    if (!run) return { status: 409, body: { ok: false, reason: 'No hay una partida pedida.' } }
    if (run.at !== null && run.at !== undefined) return { status: 409, body: { ok: false, reason: 'La partida ya empezó.' } }
    await this.kv.put(`run:${user.id}`, { ...run, at: now })
    return { status: 200, body: { ok: true } }
  }

  /** Termina la partida: el tiempo lo mide el servidor (desde startRun) y el tablero se valida contra la semilla. */
  async finishRun(user: RankPlayer, cells: unknown, now: number): Promise<Reply> {
    const run = await this.kv.get<Run>(`run:${user.id}`)
    if (!run || run.at === null || run.at === undefined) return { status: 409, body: { ok: false, reason: 'No hay una partida en curso.' } }
    await this.kv.delete(`run:${user.id}`)
    const elapsed = now - run.at
    if (elapsed > RUN_MAX_AGE_MS) return { status: 409, body: { ok: false, reason: 'La partida venció.' } }
    const check = checkSolo(run.seed, cells, elapsed)
    if (!check.ok) return { status: 400, body: check }
    const entry: RankEntry = { t: elapsed, seed: run.seed, size: check.size, players: [{ id: user.id, name: user.name }], at: now }
    const key = boardKey('solo', check.size)
    const mine = await this.rec(user.id, user.name) // antes de anotar, para no contar dos veces esta partida si se arma desde las listas
    const rank = await this.add(key, entry)
    await this.credit(mine, user.id, user.name, 'solo', key, entry)
    return { status: 200, body: { ok: true, ms: elapsed, rank } }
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
    // La sala ya lo comprobó, pero se vuelve a validar acá: densidad de la imagen y un tiempo creíble para ese equipo
    const filled = d.cells.reduce((a, b) => a + b, 0)
    if (!densityOk(filled, d.size) || t < minSoloMs(filled) / players.length) return { status: 400, body: { ok: false } }
    const entry: RankEntry = {
      t: Math.round(t), seed: r.seed as string, size: r.size, at: typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : now,
      players: players.map((p) => ({ id: p.id.slice(0, 40), name: p.name.slice(0, 40) })),
    }
    const key = boardKey('coop', r.size, players.length)
    const recs = await Promise.all(entry.players.map((p) => this.rec(p.id, p.name)))
    const rank = await this.add(key, entry)
    for (let i = 0; i < recs.length; i++) await this.credit(recs[i], entry.players[i].id, entry.players[i].name, 'coop', key, entry)
    return { status: 200, body: { ok: true, rank } }
  }
}
