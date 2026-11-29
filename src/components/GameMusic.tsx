import { useEffect } from 'react'
import { music } from '../lib/music'

/** Mientras está montado (en partida), suena la lista de "InGame"; al salir vuelve la del menú. No dibuja nada. */
export default function GameMusic() {
  useEffect(() => {
    music.setMode('game')
    return () => music.setMode('menu')
  }, [])
  return null
}
