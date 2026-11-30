import { describe, expect, it } from 'vitest'
import { CODE_ALPHABET, CODE_LEN, isRoomCode, normalizeCode } from './roomProtocol'

describe('isRoomCode', () => {
  it('acepta un código con el largo y el alfabeto reales', () => {
    expect(isRoomCode(CODE_ALPHABET.slice(0, CODE_LEN))).toBe(true)
    expect(isRoomCode('ABCDE')).toBe(true)
    expect(isRoomCode('H7K9P')).toBe(true)
  })
  it('rechaza largos incorrectos, minúsculas y letras que los códigos no usan (I, O, 0, 1)', () => {
    expect(isRoomCode('')).toBe(false)
    expect(isRoomCode('ABCD')).toBe(false)
    expect(isRoomCode('ABCDEF')).toBe(false)
    expect(isRoomCode('abcde')).toBe(false)
    expect(isRoomCode('ABCDO')).toBe(false)
    expect(isRoomCode('ABCD0')).toBe(false)
    expect(isRoomCode('ABCDI')).toBe(false)
    expect(isRoomCode('ABCD1')).toBe(false)
    expect(isRoomCode('ABC-E')).toBe(false)
    expect(isRoomCode('A'.repeat(200))).toBe(false)
  })
  it('un código recién normalizado que sea válido pasa; lo demás lo decide el servidor', () => {
    expect(isRoomCode(normalizeCode(' h7k9p '))).toBe(true)
    expect(isRoomCode(normalizeCode('ab-c0'))).toBe(false) // el 0 no existe en los códigos
  })
})
