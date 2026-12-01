import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Avatar from './Avatar'
import ProfileSearch from './ProfileSearch'

interface Props {
  name: string
  avatar: string | null
  /** Perfiles de la comunidad, para el buscador */
  members: { id: string; name: string; avatar: string | null }[]
  /** Abrir el perfil de alguien elegido en el buscador */
  onOpenProfile: (m: { id: string; name: string; avatar: string | null }) => void
  /** Abrir el perfil propio (solo con sesión iniciada) */
  onMyProfile?: () => void
  onLogout: () => void
  onSettings: () => void
  /** Volver al menú (crear / resolver) */
  onMenu?: () => void
  /** Reproductor de música (discreto, a la izquierda de los botones) */
  player?: ReactNode
}

export default function Header({ name, avatar, members, onOpenProfile, onMyProfile, onLogout, onSettings, onMenu, player }: Props) {
  // Desplegable del perfil: se cierra al tocar afuera o con Escape
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <span>Nonogram Zone</span>
      </div>
      <div className="topbar-right">
        {player}
        {onMenu && (
          <button className="link" onClick={onMenu}>
            Menú
          </button>
        )}
        <ProfileSearch members={members} onOpen={onOpenProfile} />
        <button className="topbar-settings" onClick={onSettings} aria-label="Configuraciones">
          ⚙
        </button>
        <div className="profile-wrap" ref={wrap}>
          <button type="button" className="topbar-user profile-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <Avatar name={name} src={avatar} size={32} />
            <strong>{name}</strong>
            <span className="profile-caret" aria-hidden="true">▾</span>
          </button>
          {open && (
            <div className="profile-menu" role="menu">
              {onMyProfile && (
                <button type="button" role="menuitem" className="profile-item" onClick={() => { setOpen(false); onMyProfile() }}>
                  Mi perfil
                </button>
              )}
              <button type="button" role="menuitem" className="profile-item" onClick={() => { setOpen(false); onLogout() }}>
                Cambiar perfil
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
