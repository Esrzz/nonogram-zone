import { describe, expect, it } from 'vitest'
import { bestBySize, coopEntryId } from './history'
import type { HistoryEntry } from './history'

const e = (size: number, ms: number): HistoryEntry => ({ id: `${size}-${ms}`, label: 'x', size, kind: 'random', ms, at: 0 })

describe('historial', () => {
  it('mejor tiempo y cantidad por tamaño', () => {
    const r = bestBySize([e(10, 90_000), e(5, 20_000), e(10, 60_000), e(10, 0)])
    expect(r).toEqual([
      { size: 5, ms: 20_000, count: 1 },
      { size: 10, ms: 60_000, count: 3 },
    ])
  })

  it('el mejor tiempo por tamaño es solo de solitario: los cooperativos no se mezclan', () => {
    const coop = { ...e(10, 5_000), id: 'c', kind: 'coop' as const }
    expect(bestBySize([e(10, 60_000), coop])).toEqual([{ size: 10, ms: 60_000, count: 1 }])
    expect(bestBySize([coop])).toEqual([])
  })

  it('una partida cooperativa tiene un id fijo (sala + inicio), distinto entre partidas', () => {
    expect(coopEntryId('ABCDE', 1000)).toBe(coopEntryId('ABCDE', 1000))
    expect(coopEntryId('ABCDE', 1000)).not.toBe(coopEntryId('ABCDE', 2000))
    expect(coopEntryId('ABCDE', 1000)).not.toBe(coopEntryId('FGHJK', 1000))
  })
})
