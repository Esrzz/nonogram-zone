import { useMemo, useState } from 'react'
import Avatar from './Avatar'

interface Member {
  id: string
  name: string
  avatar: string | null
}

interface Props {
  members: Member[]
  /** Abrir el perfil de la persona elegida */
  onOpen: (m: Member) => void
}

/** Para comparar sin mayúsculas ni acentos */
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * "Buscar perfil": un buscador de jugadores. Al elegir una coincidencia (click o Enter sobre la primera) se abre su perfil.
 */
export default function ProfileSearch({ members, onOpen }: Props) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const found = useMemo(() => {
    const t = plain(q.trim())
    if (!t) return []
    return members.filter((m) => plain(m.name).includes(t)).slice(0, 6)
  }, [q, members])

  const pick = (m: Member) => {
    setOpen(false)
    setQ('')
    onOpen(m)
  }

  return (
    <div className="psearch" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <input
        className="input sm psearch-input"
        type="search"
        value={q}
        placeholder="Buscar perfil"
        aria-label="Buscar perfil"
        autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { setOpen(false); (e.target as HTMLInputElement).blur() }
          if (e.key === 'Enter' && found[0]) pick(found[0])
        }}
      />
      {open && q.trim() && (
        <ul className="psearch-list" role="listbox" aria-label="Perfiles encontrados">
          {found.length === 0 ? (
            <li className="psearch-empty muted">No hay perfiles con ese nombre.</li>
          ) : (
            found.map((m) => (
              <li key={m.id} role="option" aria-selected={false}>
                <button type="button" className="psearch-item" onClick={() => pick(m)} title={`Ver el perfil de ${m.name}`}>
                  <Avatar name={m.name} src={m.avatar} size={24} />
                  <span>{m.name}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
