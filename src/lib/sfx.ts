import { loadManifest } from './audioManifest'

/** Efectos de sonido: se leen de `public/audio/Efectos/<nombre>/`. Todavía no hay ninguno cargado. */
let volume = 0.7
let sfx: Record<string, string[]> = {}
void loadManifest().then((m) => { sfx = m.sfx })

export function setSfxVolume(v: number) {
  volume = v
}

/**
 * Reserva de reproductores: crear un `Audio` nuevo en cada clic cuesta (se vuelve a pedir y preparar el archivo).
 * Se guardan unos pocos por archivo y se reutilizan; si todos están sonando, se reinicia el que lleva más tiempo.
 */
const POOL_MAX = 4
const pool = new Map<string, HTMLAudioElement[]>()

function player(url: string): HTMLAudioElement {
  let list = pool.get(url)
  if (!list) {
    list = []
    pool.set(url, list)
  }
  const free = list.find((a) => a.paused || a.ended)
  if (free) return free
  if (list.length < POOL_MAX) {
    const a = new Audio(url)
    a.preload = 'auto'
    list.push(a)
    return a
  }
  const oldest = list.shift()!
  list.push(oldest)
  return oldest
}

export function play(name: string) {
  const urls = sfx[name]
  if (!urls || urls.length === 0) return
  const a = player(urls[Math.floor(Math.random() * urls.length)])
  a.currentTime = 0
  a.volume = volume
  void a.play().catch(() => { /* bloqueado */ })
}
