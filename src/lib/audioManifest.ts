export interface Track {
  file: string
  label: string
}

export interface AudioManifest {
  /** Música del menú (public/audio/Music) */
  music: Track[]
  /** Música de partida (public/audio/Music/InGame) */
  game: Track[]
  sfx: Record<string, string[]>
}

let cached: Promise<AudioManifest> | null = null

/** Lista de audios generada por el plugin de Vite a partir de `public/audio`. */
export function loadManifest(): Promise<AudioManifest> {
  cached ??= fetch('/audio/manifest.json')
    .then((r) => (r.ok ? (r.json().then((m: Partial<AudioManifest>) => ({ music: m.music ?? [], game: m.game ?? [], sfx: m.sfx ?? {} })) as Promise<AudioManifest>) : { music: [], game: [], sfx: {} }))
    .catch(() => ({ music: [], game: [], sfx: {} }))
  return cached
}
