import type { Track } from './audioManifest'

/** Canciones incluidas: todas menos las destildadas (las nuevas entran solas) */
export const included = (tracks: Track[], off: string[]): Track[] => tracks.filter((t) => !off.includes(t.file))

/** La que sigue a `file` en la lista (da la vuelta); si no está o no hay nada, la primera */
export function nextTrack(list: Track[], file: string | null): Track | null {
  if (!list.length) return null
  const i = list.findIndex((t) => t.file === file)
  return list[(i + 1) % list.length]
}

/** Mantiene la canción actual si sigue incluida; si no, la primera de la lista */
export const keepOrFirst = (list: Track[], file: string | null): Track | null => list.find((t) => t.file === file) ?? list[0] ?? null
