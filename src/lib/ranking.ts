import { ROOMS_URL } from './roomClient'
import { blobImage, mulberry32 } from './generator'
import { encodeSeed } from './seed'
import { ELO_START, RANK_SIZES, RANK_TOP } from './rankProtocol'
import type { ProfileBest, RankEntry, RankKind, RankProfile } from './rankProtocol'

/** Trae la lista de un tablero (ya ordenada). null = no se pudo (sin red o servidor caído). */
export async function fetchBoard(kind: RankKind, size: number, players: number, signal?: AbortSignal): Promise<RankEntry[] | null> {
  const mock = rankMock()
  if (mock !== null) return mockBoard(kind, size, players, mock)
  try {
    const q = new URLSearchParams({ kind, size: String(size) })
    if (kind === 'coop') q.set('players', String(players))
    const res = await fetch(`${ROOMS_URL}/rank?${q}`, { signal })
    if (!res.ok) return null
    const data = (await res.json()) as { entries?: RankEntry[] }
    return Array.isArray(data.entries) ? data.entries : []
  } catch {
    return null
  }
}

/** Trae el perfil de un jugador. null = no se pudo (sin red o servidor caído). */
export async function fetchProfile(id: string, signal?: AbortSignal): Promise<RankProfile | null> {
  if (rankMock() !== null) return mockProfile(id)
  try {
    const res = await fetch(`${ROOMS_URL}/rank/profile?${new URLSearchParams({ id })}`, { signal })
    if (!res.ok) return null
    const d = (await res.json()) as Partial<RankProfile>
    if (!d || typeof d.id !== 'string' || !d.solved || !Array.isArray(d.best)) return null
    return { id: d.id, name: d.name ?? null, solved: d.solved, best: d.best, elo: d.elo ?? { value: ELO_START, games: 0 } }
  } catch {
    return null
  }
}

/** Perfil de mentira para probar la pantalla con datos de prueba (?rankmock) */
function mockProfile(id: string): RankProfile {
  const best: ProfileBest[] = RANK_SIZES.slice(0, 4).map((size) => {
    const e = mockBoard('solo', size, 1, 5)[0]
    return { kind: 'solo', size, players: 1, t: e.t, seed: e.seed, at: e.at }
  })
  const c = mockBoard('coop', 10, 2, 5)[0]
  best.push({ kind: 'coop', size: 10, players: 2, t: c.t, seed: c.seed, at: c.at })
  return { id, name: null, solved: { solo: 12, coop: 3 }, best, elo: { value: ELO_START, games: 0 } }
}

/**
 * Pide al servidor un nonograma aleatorio para jugar en solitario con ranking: la semilla la elige él, no la página.
 * null = no se pudo (sin red, sin sesión o pidió demasiado seguido).
 */
export async function rankNew(token: string, size: number): Promise<string | null> {
  try {
    const res = await fetch(`${ROOMS_URL}/rank/solo/new`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ size }),
    })
    if (!res.ok) return null
    const d = (await res.json()) as { ok?: boolean; seed?: unknown }
    return d.ok && typeof d.seed === 'string' ? d.seed : null
  } catch {
    return null
  }
}

/** Avisa al servidor que terminó la cuenta regresiva de la partida pedida con `rankNew` (él mide el tiempo desde acá). */
export async function rankStart(token: string): Promise<boolean> {
  try {
    const res = await fetch(`${ROOMS_URL}/rank/solo/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    return res.ok
  } catch {
    return false
  }
}

export interface RankResult {
  /** Tiempo oficial, medido por el servidor */
  ms: number
  /** Puesto en el top (1 = el mejor) o null si no entró */
  rank: number | null
}

/** Manda el tablero resuelto: el servidor lo valida y anota el tiempo. null = no se pudo anotar. */
export async function rankFinish(token: string, cells: ArrayLike<number>): Promise<RankResult | null> {
  try {
    const res = await fetch(`${ROOMS_URL}/rank/solo/finish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cells: Array.from(cells, (c) => String(c)).join('') }),
    })
    if (!res.ok) return null
    const d = (await res.json()) as { ok?: boolean; ms?: number; rank?: number | null }
    return d.ok && typeof d.ms === 'number' ? { ms: d.ms, rank: typeof d.rank === 'number' ? d.rank : null } : null
  } catch {
    return null
  }
}

/** Tiempo del ranking: 1:23.45 */
export function fmtRank(ms: number): string {
  const cs = Math.floor(ms / 10) % 100
  const s = Math.floor(ms / 1000) % 60
  const m = Math.floor(ms / 60_000)
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
}

// ---------- Datos de prueba ----------

/**
 * Para ver cómo queda el ranking con la lista llena: abrir la página con `?rankmock=1` (100 lugares) o `?rankmock=40`
 * (esa cantidad). No toca el servidor: las listas se inventan en la página.
 */
export function rankMock(): number | null {
  try {
    const v = new URLSearchParams(window.location.search).get('rankmock')
    if (v === null) return null
    const n = Number(v)
    // "?rankmock", "?rankmock=1" o "?rankmock=true": la lista completa; con otro número, esa cantidad
    return v === '' || v === '1' || !Number.isFinite(n) || n <= 0 ? RANK_TOP : Math.min(RANK_TOP, Math.floor(n))
  } catch {
    return null
  }
}

const MOCK_NAMES = ['Kawaga', 'Luna', 'Beto', 'Mica', 'Tomi', 'Nico', 'Vale', 'Fran', 'Sol', 'Gonza', 'Cami', 'Lucho', 'Pauli', 'Santi']

export function mockBoard(kind: RankKind, size: number, players: number, count = RANK_TOP): RankEntry[] {
  const rnd = mulberry32(size * 1000 + players * 10 + (kind === 'solo' ? 1 : 2))
  const n = kind === 'solo' ? 1 : players
  let t = 1500 + size * size * 30 * (kind === 'coop' ? 0.6 : 1)
  const now = Date.now()
  return Array.from({ length: count }, (_, i) => {
    t += 200 + rnd() * size * 400
    const crew = Array.from({ length: n }, (_, k) => {
      const at = Math.floor(rnd() * MOCK_NAMES.length)
      return { id: `mock-${at}-${k}`, name: MOCK_NAMES[at] }
    })
    return {
      t: Math.round(t),
      seed: encodeSeed(blobImage(size, 0.6, rnd), size),
      size,
      players: crew,
      at: now - i * 3_600_000,
    }
  })
}
