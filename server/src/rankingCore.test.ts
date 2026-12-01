import { describe, expect, it } from 'vitest'
import { NEW_RUN_GAP_MS, RankingStore, checkSolo, densityOk, insertEntry, minRankDensity, minSoloMs, RUN_MAX_AGE_MS } from './rankingCore'
import type { KV } from './rankingCore'
import { generatePuzzle, mulberry32 } from '../../src/lib/generator'
import { decodeSeed, encodeSeed } from '../../src/lib/seed'
import { RANK_TOP } from '../../src/lib/rankProtocol'
import type { RankEntry } from '../../src/lib/rankProtocol'

const ana = { id: 'a', name: 'Ana' }
const beto = { id: 'b', name: 'Beto' }
const entry = (t: number, at = t, p = ana): RankEntry => ({ t, seed: 'NZ1-5-x', size: 5, players: [p], at })

/** Un almacenamiento en memoria con la misma interfaz mínima que el de un Durable Object */
const memory = (): KV & { data: Map<string, unknown> } => {
  const data = new Map<string, unknown>()
  return {
    data,
    get: async <T>(k: string) => data.get(k) as T | undefined,
    put: async (k, v) => void data.set(k, structuredClone(v)),
    delete: async (k) => data.delete(k),
  }
}

/** Pide y arranca una partida en solitario con un nonograma conocido (el que "eligió" el servidor) */
const begin = async (st: RankingStore, user: typeof ana, seed: string, askAt: number, startAt = askAt) => {
  const a = await st.newRun(user, 10, askAt, () => seed)
  const b = await st.startRun(user, startAt)
  return { a, b }
}

const puzzle = (size: number, n = 1) => {
  const p = generatePuzzle(size, mulberry32(n))
  return { seed: encodeSeed(p.solution, size), solved: Array.from(p.solution, (v) => (v ? '1' : '0')).join('') }
}

describe('insertEntry', () => {
  it('ordena de menor a mayor y devuelve el puesto', () => {
    let list: RankEntry[] = []
    const put = (t: number) => {
      const r = insertEntry(list, entry(t))
      list = r.list
      return r.rank
    }
    expect(put(5000)).toBe(1)
    expect(put(3000)).toBe(1)
    expect(put(4000)).toBe(2)
    expect(put(9000)).toBe(4)
    expect(list.map((e) => e.t)).toEqual([3000, 4000, 5000, 9000])
  })

  it('ante un empate queda después del que ya estaba', () => {
    const a = insertEntry([], entry(1000, 1)).list
    const r = insertEntry(a, entry(1000, 2, beto))
    expect(r.rank).toBe(2)
    expect(r.list.map((e) => e.players[0].id)).toEqual(['a', 'b'])
  })

  it('guarda solo el top y avisa si un tiempo no entra', () => {
    let list: RankEntry[] = []
    for (let i = 1; i <= 5; i++) list = insertEntry(list, entry(i * 1000), 5).list
    const peor = insertEntry(list, entry(9000), 5)
    expect(peor.rank).toBeNull()
    expect(peor.list).toHaveLength(5)
    const mejor = insertEntry(list, entry(500), 5)
    expect(mejor.rank).toBe(1)
    expect(mejor.list.map((e) => e.t)).toEqual([500, 1000, 2000, 3000, 4000])
  })

  it('un mismo jugador puede ocupar todos los lugares', () => {
    let list: RankEntry[] = []
    for (let i = 0; i < RANK_TOP + 20; i++) list = insertEntry(list, entry(10_000 - i)).list
    expect(list).toHaveLength(RANK_TOP)
    expect(list.every((e) => e.players[0].id === 'a')).toBe(true)
    expect(list[0].t).toBe(10_000 - (RANK_TOP + 19))
  })
})

describe('checkSolo', () => {
  const { seed, solved } = puzzle(10)
  it('acepta un tablero resuelto (las cruces no molestan) con un tiempo creíble', () => {
    expect(checkSolo(seed, solved, 60_000)).toMatchObject({ ok: true, size: 10 })
    expect(checkSolo(seed, solved.replaceAll('0', '2'), 60_000)).toMatchObject({ ok: true })
  })
  it('rechaza tableros sin resolver, de otro largo o con caracteres raros', () => {
    expect(checkSolo(seed, solved.replace('1', '0'), 60_000)).toMatchObject({ ok: false })
    expect(checkSolo(seed, solved.slice(1), 60_000)).toMatchObject({ ok: false })
    expect(checkSolo(seed, 'x'.repeat(100), 60_000)).toMatchObject({ ok: false })
    expect(checkSolo(seed, 5, 60_000)).toMatchObject({ ok: false })
  })
  it('rechaza semillas inválidas o de un tamaño sin ranking', () => {
    expect(checkSolo('hola', solved, 60_000)).toMatchObject({ ok: false })
    expect(checkSolo(null, solved, 60_000)).toMatchObject({ ok: false })
    const p7 = puzzle(7)
    expect(checkSolo(p7.seed, p7.solved, 60_000)).toMatchObject({ ok: false })
  })
  it('rechaza tiempos imposibles', () => {
    expect(checkSolo(seed, solved, 200)).toMatchObject({ ok: false })
    expect(minSoloMs(10)).toBe(3000)
    expect(minSoloMs(600)).toBe(48_000)
  })
  it('rechaza imágenes casi vacías, aunque estén bien resueltas y tarden mucho', () => {
    const vacia = Array.from({ length: 100 }, (_, i) => (i < 10 ? 1 : 0))
    const seed = encodeSeed(vacia, 10)
    const solved = vacia.join('')
    expect(checkSolo(seed, solved, 600_000)).toMatchObject({ ok: false })
    expect(densityOk(10, 10)).toBe(false)
    expect(densityOk(Math.ceil(minRankDensity(10) * 100), 10)).toBe(true)
  })
  it('la densidad mínima de los nonogramas que genera el servidor siempre se cumple', () => {
    for (const size of [5, 10, 15, 20, 25, 30]) {
      for (let k = 1; k <= 12; k++) {
        const filled = generatePuzzle(size, mulberry32(k * 31 + size)).solution.reduce((a, b) => a + b, 0)
        expect(densityOk(filled, size)).toBe(true)
      }
    }
  })
})

describe('RankingStore', () => {
  it('solitario: el servidor elige la semilla, mide el tiempo y anota el puesto', async () => {
    const st = new RankingStore(memory())
    const { seed, solved } = puzzle(10)
    const { a, b } = await begin(st, ana, seed, 999_000, 1_000_000)
    expect(a.body).toEqual({ ok: true, seed }) // la semilla la devuelve el servidor
    expect(b.status).toBe(200)
    const r = await st.finishRun(ana, solved, 1_042_500)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ ok: true, ms: 42_500, rank: 1 })
    const board = await st.board('solo:10')
    expect(board).toHaveLength(1)
    expect(board[0]).toMatchObject({ t: 42_500, seed, size: 10, players: [{ id: 'a', name: 'Ana' }] })
    // otro jugador, más rápido, pasa al primer puesto
    await begin(st, beto, seed, 2_000_000)
    expect((await st.finishRun(beto, solved, 2_030_000)).body).toMatchObject({ rank: 1 })
    expect((await st.board('solo:10')).map((e) => e.players[0].id)).toEqual(['b', 'a'])
    expect(await st.board('solo:15')).toEqual([])
  })

  it('solitario: el tamaño tiene que tener ranking y el jugador no puede elegir la semilla', async () => {
    const st = new RankingStore(memory())
    let llamadas = 0
    const make = (size: number) => {
      llamadas++
      return puzzle(size).seed
    }
    expect((await st.newRun(ana, 7, 0, make)).status).toBe(400)
    expect((await st.newRun(ana, '10', 0, make)).status).toBe(400)
    expect(llamadas).toBe(0)
    const r = await st.newRun(ana, 15, 0, make)
    expect(r.status).toBe(200)
    expect(decodeSeed(r.body.seed as string)!.size).toBe(15)
  })

  it('solitario: no corre el tiempo hasta avisar el inicio, y el inicio no se puede repetir para reiniciar el reloj', async () => {
    const st = new RankingStore(memory())
    const { seed, solved } = puzzle(10)
    await st.newRun(ana, 10, 0, () => seed)
    expect((await st.finishRun(ana, solved, 60_000)).status).toBe(409) // nunca empezó
    await st.newRun(ana, 10, 10_000, () => seed)
    expect((await st.startRun(ana, 10_000)).status).toBe(200)
    expect((await st.startRun(ana, 50_000)).status).toBe(409) // reiniciar el reloj para "ganar" tiempo no vale
    expect((await st.finishRun(ana, solved, 70_000)).body).toMatchObject({ ok: true, ms: 60_000 })
  })

  it('solitario: sin partida pedida, o ya terminada, no se anota nada', async () => {
    const st = new RankingStore(memory())
    const { seed, solved } = puzzle(10)
    expect((await st.startRun(ana, 0)).status).toBe(409)
    expect((await st.finishRun(ana, solved, 5000)).status).toBe(409)
    await begin(st, ana, seed, 0)
    expect((await st.finishRun(ana, solved, 60_000)).status).toBe(200)
    expect((await st.finishRun(ana, solved, 61_000)).status).toBe(409) // ya se anotó: no se puede repetir
  })

  it('solitario: un tablero sin resolver o una partida vencida no entran', async () => {
    const st = new RankingStore(memory())
    const { seed, solved } = puzzle(10)
    await begin(st, ana, seed, 0)
    expect((await st.finishRun(ana, solved.replace('1', '0'), 60_000)).status).toBe(400)
    await begin(st, ana, seed, 0)
    expect((await st.finishRun(ana, solved, RUN_MAX_AGE_MS + 1)).status).toBe(409)
    expect(await st.board('solo:10')).toEqual([])
  })

  it('solitario: pedir otro nonograma reemplaza la partida anterior, pero no se puede pedir sin parar', async () => {
    const st = new RankingStore(memory())
    const a = puzzle(10, 1)
    const b = puzzle(10, 2)
    await begin(st, ana, a.seed, 0)
    expect((await st.newRun(ana, 10, NEW_RUN_GAP_MS - 1, () => b.seed)).status).toBe(429) // muy seguido
    expect((await st.newRun(ana, 10, 10_000, () => b.seed)).status).toBe(200)
    await st.startRun(ana, 10_000)
    expect((await st.finishRun(ana, a.solved, 70_000)).status).toBe(400) // el tablero no es el de la partida en curso
  })

  it('cooperativo: una lista por cantidad de jugadores y tamaño', async () => {
    const st = new RankingStore(memory())
    const { seed } = puzzle(10)
    const rec = (players: typeof ana[], t: number) => ({ t, seed, size: 10, players, at: 1 })
    expect((await st.addCoop(rec([ana, beto], 90_000), 5)).body).toEqual({ ok: true, rank: 1 })
    expect((await st.addCoop(rec([ana, beto], 80_000), 5)).body).toEqual({ ok: true, rank: 1 })
    expect((await st.addCoop(rec([ana, beto, { id: 'c', name: 'Cami' }], 50_000), 5)).body).toEqual({ ok: true, rank: 1 })
    expect((await st.board('coop:2:10')).map((e) => e.t)).toEqual([80_000, 90_000])
    expect((await st.board('coop:3:10')).map((e) => e.t)).toEqual([50_000])
    expect(await st.board('coop:4:10')).toEqual([])
  })

  it('cooperativo: descarta registros inválidos', async () => {
    const st = new RankingStore(memory())
    const { seed } = puzzle(10)
    const ok = { t: 60_000, seed, size: 10, players: [ana, beto], at: 1 }
    expect((await st.addCoop({ ...ok, players: [ana] }, 5)).status).toBe(400) // un solo jugador
    expect((await st.addCoop({ ...ok, size: 15 }, 5)).status).toBe(400) // el tamaño no es el de la semilla
    expect((await st.addCoop({ ...ok, t: -1 }, 5)).status).toBe(400)
    expect((await st.addCoop({ ...ok, seed: 'NZ1-4-AA' }, 5)).status).toBe(400)
    expect((await st.addCoop({ ...ok, players: [ana, { id: 1, name: 'x' }] }, 5)).status).toBe(400)
    expect((await st.addCoop(null, 5)).status).toBe(400)
    expect((await st.addCoop({ ...ok, t: 300 }, 5)).status).toBe(400) // tiempo imposible para ese equipo
    const vacia = encodeSeed(Array.from({ length: 100 }, (_, i) => (i < 10 ? 1 : 0)), 10)
    expect((await st.addCoop({ ...ok, seed: vacia }, 5)).status).toBe(400) // imagen casi vacía
    expect(await st.board('coop:2:10')).toEqual([])
  })

  it('guarda como máximo 100 tiempos por lista', async () => {
    const st = new RankingStore(memory())
    const { seed } = puzzle(10)
    for (let i = 0; i < 130; i++) await st.addCoop({ t: 100_000 - i * 10, seed, size: 10, players: [ana, beto], at: i }, 5)
    const board = await st.board('coop:2:10')
    expect(board).toHaveLength(RANK_TOP)
    expect(board[0].t).toBe(100_000 - 129 * 10)
  })
})

describe('perfiles', () => {
  it('un jugador sin partidas rankeadas tiene el perfil vacío y Elo inicial', async () => {
    const st = new RankingStore(memory())
    expect(await st.profile('nadie')).toEqual({ id: 'nadie', name: null, solved: { solo: 0, coop: 0 }, best: [], elo: { value: 1000, games: 0 } })
  })

  it('cuenta los resueltos en solitario y guarda el mejor tiempo por tamaño', async () => {
    const st = new RankingStore(memory())
    const a = puzzle(10, 1)
    const b = puzzle(10, 2)
    const c = puzzle(5, 3)
    await begin(st, ana, a.seed, 0)
    await st.finishRun(ana, a.solved, 90_000)
    await st.newRun(ana, 10, 100_000, () => b.seed)
    await st.startRun(ana, 100_000)
    await st.finishRun(ana, b.solved, 160_000) // 60 s: mejor
    await st.newRun(ana, 5, 200_000, () => c.seed)
    await st.startRun(ana, 200_000)
    await st.finishRun(ana, c.solved, 230_000)
    const p = await st.profile('a')
    expect(p.name).toBe('Ana')
    expect(p.solved).toEqual({ solo: 3, coop: 0 })
    expect(p.best.map((x) => [x.kind, x.size, x.t])).toEqual([['solo', 5, 30_000], ['solo', 10, 60_000]])
    expect(p.best[1].seed).toBe(b.seed)
  })

  it('un tiempo que no entra al top igual cuenta como resuelto y como mejor propio', async () => {
    const st = new RankingStore(memory())
    const { seed } = puzzle(10)
    for (let i = 0; i < RANK_TOP; i++) await st.addCoop({ t: 1000 * 1000 + i, seed, size: 10, players: [beto, { id: 'c', name: 'Cami' }], at: i }, 5)
    const lento = { t: 2_000_000, seed, size: 10, players: [ana, beto], at: 9 }
    expect((await st.addCoop(lento, 5)).body).toEqual({ ok: true, rank: null }) // no entra al top 100
    const p = await st.profile('a')
    expect(p.solved.coop).toBe(1)
    expect(p.best).toMatchObject([{ kind: 'coop', players: 2, size: 10, t: 2_000_000 }])
  })

  it('cooperativo: la partida se suma a todos los del equipo', async () => {
    const st = new RankingStore(memory())
    const { seed } = puzzle(10)
    await st.addCoop({ t: 90_000, seed, size: 10, players: [ana, beto], at: 1 }, 5)
    await st.addCoop({ t: 50_000, seed, size: 10, players: [ana, beto, { id: 'c', name: 'Cami' }], at: 2 }, 5)
    const a = await st.profile('a')
    expect(a.solved).toEqual({ solo: 0, coop: 2 })
    expect(a.best.map((x) => [x.players, x.t])).toEqual([[2, 90_000], [3, 50_000]])
    expect((await st.profile('c')).solved.coop).toBe(1)
  })

  it('las partidas rechazadas no cuentan', async () => {
    const st = new RankingStore(memory())
    const { seed, solved } = puzzle(10)
    await begin(st, ana, seed, 0)
    await st.finishRun(ana, solved.replace('1', '0'), 60_000) // sin resolver
    await st.addCoop({ t: 100, seed, size: 10, players: [ana, beto], at: 1 }, 5) // tiempo imposible
    expect((await st.profile('a')).solved).toEqual({ solo: 0, coop: 0 })
  })

  it('arma el perfil con lo anotado antes de que existieran los perfiles y no cuenta dos veces', async () => {
    const kv = memory()
    const { seed, solved } = puzzle(10)
    // lista vieja: Ana ya tenía dos tiempos sin registro de perfil
    kv.data.set('b:solo:10', [entry(40_000, 1, ana), entry(70_000, 2, ana)].map((e) => ({ ...e, seed, size: 10 })))
    const st = new RankingStore(kv)
    expect((await st.profile('a')).solved.solo).toBe(2)
    expect((await st.profile('a')).best[0].t).toBe(40_000)
    await begin(st, ana, seed, 0)
    await st.finishRun(ana, solved, 60_000)
    const p = await st.profile('a')
    expect(p.solved.solo).toBe(3) // 2 viejos + el nuevo, sin duplicar
    expect(p.best[0].t).toBe(40_000)
  })
})
