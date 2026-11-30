import { describe, expect, it } from 'vitest'
import { RoomCore } from './roomCore'
import type { Out } from './roomCore'
import { gridClues } from '../../src/lib/nonogram'
import { encodeSeed } from '../../src/lib/seed'
import { COUNTDOWN_MS } from '../../src/lib/roomProtocol'

const sol5 = '1010000100111111000110001' // 5×5
const mk = () => {
  const r = RoomCore.create('ABCDE', { id: 'a', name: 'Ana' })
  r.join('a', 'Ana')
  r.join('b', 'Beto')
  return r
}
const cells = (outs: Out[]) => outs.filter((o) => o.msg.t === 'cells').flatMap((o) => (o.msg as { c: number[][] }).c)
/** La partida empieza con una cuenta regresiva: acá se arranca "hace un rato" para que ya se pueda pintar */
const start = (r: RoomCore, size = 5, sol = sol5, random = false) => {
  r.handle('a', { t: 'config', config: { size } })
  // En los tamaños con ranking el nonograma aleatorio lo genera el servidor: acá se reemplaza por uno conocido
  r.gen = () => Array.from(sol, Number)
  return r.handle('a', { t: 'start', solution: sol, random }, Date.now() - COUNTDOWN_MS - 1000)
}
const ones = Array.from(sol5, Number).flatMap((v, i) => (v === 1 ? [i] : []))

describe('RoomCore', () => {
  it('asigna colores distintos y respeta el máximo de jugadores', () => {
    const r = mk()
    expect(r.d.players.map((p) => p.color)).toEqual([0, 1])
    const c = r.join('c', 'Cami')
    expect(c.ok).toBe(false)
    expect(c.out[0].msg).toMatchObject({ t: 'error', code: 'full' })
    r.handle('a', { t: 'config', config: { maxPlayers: 3 } })
    expect(r.join('c', 'Cami').ok).toBe(true)
  })

  it('el color no se puede repetir ni salir de la paleta', () => {
    const r = mk()
    r.handle('b', { t: 'color', color: 0 })
    expect(r.d.players[1].color).toBe(1)
    r.handle('b', { t: 'color', color: 5 })
    expect(r.d.players[1].color).toBe(5)
    r.handle('b', { t: 'color', color: 99 })
    expect(r.d.players[1].color).toBe(5)
  })

  it('solo el anfitrión configura, con tamaños válidos hasta 50', () => {
    const r = mk()
    r.handle('b', { t: 'config', config: { size: 20 } })
    expect(r.d.config.size).toBe(10)
    r.handle('a', { t: 'config', config: { size: 50 } })
    expect(r.d.config.size).toBe(50)
    r.handle('a', { t: 'config', config: { size: 60 } })
    r.handle('a', { t: 'config', config: { size: 13 } })
    expect(r.d.config.size).toBe(50)
    r.handle('a', { t: 'config', config: { maxPlayers: 9 } })
    expect(r.d.config.maxPlayers).toBe(4)
    r.handle('a', { t: 'config', config: { maxPlayers: 1 } })
    expect(r.d.config.maxPlayers).toBe(2)
  })

  it('empezar valida la solución y manda las pistas, no la solución', () => {
    const r = mk()
    r.handle('a', { t: 'config', config: { size: 5 } })
    expect(r.handle('b', { t: 'start', solution: sol5 })).toEqual([])
    expect(r.handle('a', { t: 'start', solution: '101' })[0].msg).toMatchObject({ t: 'error', code: 'bad' })
    start(r)
    expect(r.d.phase).toBe('playing')
    const snap = JSON.stringify(r.snapshot())
    expect(snap).not.toContain(sol5)
    expect(r.snapshot().game!.rows).toEqual(gridClues(Array.from(sol5, Number), 5, 5).rows)
    expect(r.join('z', 'Nuevo').ok).toBe(false) // ya empezó
  })

  it('pintar: cada celda queda con el color de quien la pintó y se detecta el final', () => {
    const r = mk()
    start(r)
    const ones = Array.from(sol5, Number).flatMap((v, i) => (v === 1 ? [i] : []))
    const half = Math.ceil(ones.length / 2)
    const o1 = r.handle('a', { t: 'paint', c: ones.slice(0, half).map((i) => [i, 1] as [number, number]) })
    expect(cells(o1).every((c) => c[2] === 1)).toBe(true)
    expect(r.d.phase).toBe('playing')
    const o2 = r.handle('b', { t: 'paint', c: ones.slice(half).map((i) => [i, 1] as [number, number]) })
    expect(cells(o2).every((c) => c[2] === 2)).toBe(true)
    expect(r.d.phase).toBe('done')
    expect(o2.some((o) => o.msg.t === 'done')).toBe(true)
  })

  it('ignora celdas inválidas, repetidas y las cruces no cuentan para terminar', () => {
    const r = mk()
    start(r)
    expect(r.handle('a', { t: 'paint', c: [[-1, 1], [999, 1], [0, 7], [1.5, 1]] as [number, number][] })).toEqual([])
    expect(cells(r.handle('a', { t: 'paint', c: [[0, 2]] }))).toEqual([[0, 2, 1]])
    expect(r.handle('a', { t: 'paint', c: [[0, 2]] })).toEqual([]) // sin cambios
    expect(r.d.phase).toBe('playing')
  })

  it('no se puede borrar ni pisar lo pintado por otro jugador; sí lo propio', () => {
    const r = mk()
    start(r)
    r.handle('a', { t: 'paint', c: [[3, 1]] })
    const bad = r.handle('b', { t: 'paint', c: [[3, 0]] })
    expect(bad).toEqual([{ to: 'b', msg: { t: 'cells', c: [[3, 1, 1]] } }]) // se le devuelve el valor real
    expect(r.handle('b', { t: 'paint', c: [[3, 2]] })).toHaveLength(1)
    expect(r.d.game!.cells[3]).toBe(1)
    expect(cells(r.handle('a', { t: 'paint', c: [[3, 0]] }))).toEqual([[3, 0, 0]])
  })

  it('chat: recorta, limita la frecuencia y guarda solo los últimos', () => {
    const r = mk()
    expect(r.handle('a', { t: 'chat', text: '   ' }, 1000)).toEqual([])
    expect(r.handle('a', { t: 'chat', text: 'hola' }, 1000)).toHaveLength(1)
    expect(r.handle('a', { t: 'chat', text: 'otra' }, 1100)).toEqual([]) // muy seguido
    const long = r.handle('a', { t: 'chat', text: 'x'.repeat(1000) }, 5000)
    expect((long[0].msg as { msg: { text: string } }).msg.text).toHaveLength(300)
    for (let i = 0; i < 150; i++) r.handle('b', { t: 'chat', text: `m${i}` }, 10_000 + i * 1000)
    expect(r.d.chat.length).toBe(100)
  })

  it('si se va el anfitrión pasa al siguiente; en el lobby quien se va sale; en partida puede volver', () => {
    const r = mk()
    r.leave('a')
    expect(r.d.hostId).toBe('b')
    expect(r.d.players.map((p) => p.id)).toEqual(['b'])
    r.join('a', 'Ana')
    start(r.d.hostId === 'b' ? (r as RoomCore) : r) // b es el anfitrión
    r.handle('b', { t: 'config', config: { size: 5 } })
    const r2 = mk()
    start(r2)
    r2.leave('b')
    expect(r2.d.players.find((p) => p.id === 'b')?.connected).toBe(false)
    expect(r2.join('b', 'Beto').ok).toBe(true)
    expect(r2.connectedCount).toBe(2)
  })

  it('la partida empieza con cuenta regresiva: antes de que termine no se puede pintar ni tachar', () => {
    const r = mk()
    r.handle('a', { t: 'config', config: { size: 5 } })
    r.handle('a', { t: 'start', solution: sol5 }, 10_000)
    expect(r.d.game!.startedAt).toBe(10_000 + COUNTDOWN_MS)
    expect(r.handle('a', { t: 'paint', c: [[0, 1]] }, 10_000 + COUNTDOWN_MS - 1)).toEqual([])
    expect(r.handle('a', { t: 'strike', k: 'r0:0', m: true, a: false }, 10_001)).toEqual([])
    expect(cells(r.handle('a', { t: 'paint', c: [[0, 1]] }, 10_000 + COUNTDOWN_MS))).toEqual([[0, 1, 1]])
  })

  it('tachar pistas se comparte con todos y queda guardado en la partida', () => {
    const r = mk()
    start(r)
    const out = r.handle('a', { t: 'strike', k: 'r0:1', m: true, a: false })
    expect(out).toEqual([{ to: null, msg: { t: 'strike', k: 'r0:1', m: true, a: false } }])
    expect(r.snapshot().game!.manual).toEqual(['r0:1'])
    expect(r.handle('b', { t: 'strike', k: 'r0:1', m: true, a: false })).toEqual([]) // sin cambios
    r.handle('b', { t: 'strike', k: 'r0:1', m: false, a: true }) // el otro la destacha
    expect(r.snapshot().game!.manual).toEqual([])
    expect(r.snapshot().game!.autoOff).toEqual(['r0:1'])
    r.handle('a', { t: 'strike', k: 'r0:1', m: false, a: false })
    expect(r.snapshot().game!.autoOff).toEqual([])
    // pistas que no existen, o mensajes mal formados, se ignoran
    for (const k of ['r0:2', 'r9:0', 'x0:0', 'c0:-1', 'r0:', 5, null]) {
      expect(r.handle('a', { t: 'strike', k: k as string, m: true, a: false })).toEqual([])
    }
    expect(r.handle('a', { t: 'strike', k: 'r0:0', m: 1 as unknown as boolean, a: false })).toEqual([])
  })

  it('marca el último trazo de cada jugador y se lo avisa a todos', () => {
    const r = mk()
    start(r)
    const lasts = (outs: Out[]) => outs.filter((o) => o.msg.t === 'last').map((o) => o.msg)
    expect(lasts(r.handle('a', { t: 'paint', c: [[0, 1], [2, 1]], s: 7 }))).toEqual([{ t: 'last', by: 1, s: 7, add: [0, 2] }])
    expect(lasts(r.handle('a', { t: 'paint', c: [[10, 1]], s: 7 }))).toEqual([{ t: 'last', by: 1, s: 7, add: [10] }]) // mismo trazo
    expect(r.snapshot().game!.last['1']).toEqual({ s: 7, c: [0, 2, 10] })
    r.handle('a', { t: 'paint', c: [[11, 1]], s: 8 }) // un trazo nuevo reemplaza al anterior
    expect(r.snapshot().game!.last['1']).toEqual({ s: 8, c: [11] })
    r.handle('b', { t: 'paint', c: [[12, 1]], s: 1 })
    expect(r.snapshot().game!.last['2']).toEqual({ s: 1, c: [12] })
    expect(r.snapshot().game!.last['1'].c).toEqual([11]) // el de Ana no se toca
    expect(lasts(r.handle('a', { t: 'paint', c: [[11, 1]], s: 8 }))).toEqual([]) // sin cambios, nada que marcar
    r.handle('a', { t: 'paint', c: [[13, 1]] }) // un cliente sin número de trazo: cada envío cuenta como uno nuevo
    expect(r.snapshot().game!.last['1']).toEqual({ s: 9, c: [13] })
  })

  it('ranking cooperativo: entra solo con semilla aleatoria y 2 o más jugadores, y se retira una vez', () => {
    const r = mk()
    start(r, 5, sol5, true)
    expect(r.snapshot().game!.ranked).toBe(true)
    r.handle('a', { t: 'paint', c: ones.map((i) => [i, 1] as [number, number]) }, r.d.game!.startedAt + 60_000)
    expect(r.d.phase).toBe('done')
    const rec = r.takeRecord()
    expect(rec).toMatchObject({ t: 60_000, size: 5, players: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Beto' }] })
    expect(rec!.seed).toBe(encodeSeed(Array.from(sol5, Number), 5))
    expect(r.takeRecord()).toBeNull()
  })

  it('ranking cooperativo: no entra si la semilla no es aleatoria, si juega uno solo o si el tiempo no es creíble', () => {
    const play = (r: RoomCore, ms: number) => r.handle('a', { t: 'paint', c: ones.map((i) => [i, 1] as [number, number]) }, r.d.game!.startedAt + ms)
    const pegada = mk()
    start(pegada, 5, sol5, false)
    expect(pegada.snapshot().game!.ranked).toBe(false)
    play(pegada, 60_000)
    expect(pegada.takeRecord()).toBeNull()

    const solo = RoomCore.create('ABCDE', { id: 'a', name: 'Ana' })
    solo.join('a', 'Ana')
    start(solo, 5, sol5, true)
    expect(solo.snapshot().game!.ranked).toBe(false)

    const rapida = mk()
    start(rapida, 5, sol5, true)
    play(rapida, 100)
    expect(rapida.takeRecord()).toBeNull()

    const grande = mk() // 40×40 no tiene ranking
    const sol40 = '1'.repeat(1600)
    start(grande, 40, sol40, true)
    expect(grande.snapshot().game!.ranked).toBe(false)
  })

  it('ranking cooperativo: el servidor genera el nonograma aleatorio e ignora el que mande el anfitrión', () => {
    const r = mk()
    r.handle('a', { t: 'config', config: { size: 5 } })
    r.gen = () => Array.from(sol5, Number)
    const trivial = '1' + '0'.repeat(24) // lo que mandaría un anfitrión tramposo
    r.handle('a', { t: 'start', solution: trivial, random: true }, Date.now() - COUNTDOWN_MS - 1000)
    expect(r.snapshot().game!.ranked).toBe(true)
    expect(r.d.game!.seed).toBe(encodeSeed(Array.from(sol5, Number), 5))
    expect(r.d.game!.cells.length).toBe(25)
    expect(r.d.game!.rows).toEqual(gridClues(Array.from(sol5, Number), 5, 5).rows)
  })

  it('ranking cooperativo: random sin solution funciona con tamaño de ranking, pero no sin él', () => {
    const r = mk()
    r.handle('a', { t: 'config', config: { size: 10 } })
    r.handle('a', { t: 'start', random: true })
    expect(r.d.phase).toBe('playing')
    expect(r.d.game!.ranked).toBe(true)
    expect(r.d.game!.size).toBe(10)
    const g = mk() // 40×40 no tiene ranking: sin solution no hay nonograma
    g.handle('a', { t: 'config', config: { size: 40 } })
    expect(g.handle('a', { t: 'start', random: true })[0].msg).toMatchObject({ t: 'error', code: 'bad' })
    expect(g.d.phase).toBe('lobby')
    const h = mk() // una semilla cargada (random: false) tampoco puede omitir la solución
    h.handle('a', { t: 'config', config: { size: 10 } })
    expect(h.handle('a', { t: 'start' })[0].msg).toMatchObject({ t: 'error', code: 'bad' })
  })

  it('anfitrión: si sale solo del lobby, el siguiente que entra pasa a serlo', () => {
    const r = RoomCore.create('ABCDE', { id: 'a', name: 'Ana' })
    r.join('a', 'Ana')
    r.leave('a')
    expect(r.d.players).toEqual([])
    const j = r.join('b', 'Beto')
    expect(j.ok).toBe(true)
    expect(r.d.hostId).toBe('b')
    expect(j.out.some((o) => o.msg.t === 'chat' && /anfitri/.test((o.msg as { msg: { text: string } }).msg.text))).toBe(true)
    expect(r.handle('b', { t: 'config', config: { size: 15 } })).not.toEqual([]) // ya puede configurar
    expect(r.d.config.size).toBe(15)
  })

  it('anfitrión: no cambia mientras está conectado, y vuelve a serlo si es el mismo que reentra', () => {
    const r = mk()
    expect(r.d.hostId).toBe('a')
    r.join('c', 'Cami') // sala llena (2): rechazada, no cambia nada
    expect(r.d.hostId).toBe('a')
    const s = RoomCore.create('ABCDE', { id: 'a', name: 'Ana' })
    s.join('a', 'Ana')
    s.leave('a')
    s.join('a', 'Ana')
    expect(s.d.hostId).toBe('a')
  })

  it('anfitrión: en una partida, si todos se desconectan y vuelve otro, ese otro pasa a ser anfitrión', () => {
    const r = mk()
    start(r)
    r.leave('a') // el anfitrión se va: pasa a Beto
    expect(r.d.hostId).toBe('b')
    r.leave('b') // nadie conectado
    const back = r.join('a', 'Ana')
    expect(back.ok).toBe(true)
    expect(r.d.hostId).toBe('a') // Beto sigue desconectado: el que vuelve queda a cargo
  })

  it('abre salas guardadas antes de que existieran las pistas compartidas', () => {
    const r = mk()
    start(r)
    const old = JSON.parse(JSON.stringify(r.toJSON()))
    for (const k of ['manual', 'autoOff', 'last', 'ranked', 'seed', 'team']) delete old.game[k]
    expect(new RoomCore(old).snapshot(1).game).toMatchObject({ manual: [], autoOff: [], last: {}, ranked: false })
  })

  it('volver al lobby limpia la partida; la sala se guarda y se restaura', () => {
    const r = mk()
    start(r)
    r.handle('a', { t: 'back' })
    expect(r.d.phase).toBe('lobby')
    expect(r.d.game).toBeNull()
    const copy = new RoomCore(JSON.parse(JSON.stringify(r.toJSON())))
    expect(copy.snapshot(1)).toEqual(r.snapshot(1))
  })
})
