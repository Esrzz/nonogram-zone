import { describe, expect, it } from 'vitest'
import { included, keepOrFirst, nextTrack } from './playlist'
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings'

const T = (n: string) => ({ file: `/audio/Music/${n}.mp3`, label: n })
const list = [T('a'), T('b'), T('c')]

describe('playlist', () => {
  it('filtra las destildadas y avanza dando la vuelta', () => {
    expect(included(list, [T('b').file]).map((t) => t.label)).toEqual(['a', 'c'])
    expect(nextTrack(list, T('c').file)?.label).toBe('a')
    expect(nextTrack(list, null)?.label).toBe('a')
    expect(nextTrack([], null)).toBeNull()
    expect(nextTrack([T('a')], T('a').file)?.label).toBe('a')
  })
  it('conserva la actual o cae a la primera', () => {
    expect(keepOrFirst(list, T('b').file)?.label).toBe('b')
    expect(keepOrFirst(list, '/nada.mp3')?.label).toBe('a')
  })
  it('los ajustes de audio se validan', () => {
    const s = sanitizeSettings({ audio: { menuOff: ['x', 3, 'x'], paused: 'si', hidePlayer: true, gameLoop: false } })
    expect(s.audio.menuOff).toEqual(['x'])
    expect(s.audio.paused).toBe(false)
    expect(s.audio.hidePlayer).toBe(true)
    expect(s.audio.gameLoop).toBe(false)
    expect(sanitizeSettings(null).audio).toEqual(DEFAULT_SETTINGS.audio)
  })
})
