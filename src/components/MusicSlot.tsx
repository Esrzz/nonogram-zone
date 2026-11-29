import { lazy, Suspense } from 'react'
import { useMusic } from '../lib/music'
import { useSettings } from '../lib/settingsStore'

// El reproductor se baja recién cuando hace falta (hay canciones y no está deshabilitado)
const MusicPlayer = lazy(() => import('./MusicPlayer'))

export default function MusicSlot() {
  const hide = useSettings().audio.hidePlayer
  const { lists } = useMusic()
  if (hide || lists.menu.length + lists.game.length === 0) return null
  return (
    <Suspense fallback={null}>
      <MusicPlayer />
    </Suspense>
  )
}
