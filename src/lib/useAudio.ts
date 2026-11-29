import { useCallback, useEffect } from 'react'
import { initMusic, music } from './music'
import { setSfxVolume as applySfxVolume } from './sfx'
import { updateSettings, useSettings } from './settingsStore'

/** Volúmenes y arranque de la música. La música en sí vive en `music.ts`. */
export function useAudio() {
  const prefs = useSettings().audio

  useEffect(() => { initMusic() }, [])
  useEffect(() => { applySfxVolume(prefs.sfxVolume) }, [prefs.sfxVolume])

  const setMusicVolume = useCallback((v: number) => updateSettings((s) => { s.audio.musicVolume = v }), [])
  const setSfxVolume = useCallback((v: number) => updateSettings((s) => { s.audio.sfxVolume = v }), [])
  const startMusic = useCallback(() => music.arm(), [])

  return { prefs, setMusicVolume, setSfxVolume, startMusic }
}
