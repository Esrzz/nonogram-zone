import { useEffect, useRef, useState } from 'react'
import AuroraBackground from './components/AuroraBackground'
import Avatar from './components/Avatar'
import Header from './components/Header'
import CreatePanel from './components/CreatePanel'
import Menu from './components/Menu'
import MultiHome from './components/MultiHome'
import RoomScreen from './components/RoomScreen'
import NonogramBoard from './components/NonogramBoard'
import type { Cell } from './components/NonogramBoard'
import RankingModal from './components/RankingModal'
import ProfileModal from './components/ProfileModal'
import SolvePanel from './components/SolvePanel'
import PasswordModal from './components/PasswordModal'
import HistoryPanel from './components/HistoryPanel'
import SettingsModal from './components/SettingsModal'
import { useMembers } from './lib/members'
import { pwHasPassword, pwLogin, pwStatus } from './lib/password'
import { checkSession, consumeLoginFragment, LOGIN_ERRORS, loginUrl, readToken, sessionFromToken, storeToken } from './lib/auth'
import { generatePuzzle, monthlyPuzzle } from './lib/generator'
import type { Puzzle } from './lib/generator'
import { gridClues } from './lib/nonogram'
import { seedToPuzzle } from './lib/seed'
import { createRoom } from './lib/roomClient'
import { CODE_LEN, COUNTDOWN_MS, normalizeCode } from './lib/roomProtocol'
import { RANK_TOP, isRankSize } from './lib/rankProtocol'
import { fmtRank, rankFinish, rankNew, rankStart } from './lib/ranking'
import { coopEntryId, loadHistoryMerged, persistHistory } from './lib/history'
import type { HistoryEntry, HistoryKind } from './lib/history'
import { legacyKeys, loadSavedMerged, persistSaved, profileKey, stringToCells } from './lib/saved'
import type { SavedNonogram } from './lib/saved'
import { findAvatar, NAME_MAX, suggest, validName } from './lib/profile'
import { play as playSfx } from './lib/sfx'
import { useAudio } from './lib/useAudio'
import MusicSlot from './components/MusicSlot'
import GameMusic from './components/GameMusic'

interface Profile {
  id: string | null
  name: string
  avatar: string | null
}

type Screen = 'menu' | 'create' | 'solve' | 'history' | 'multi'

/** Puzzle en pantalla en el modo resolver; `n` cambia con cada uno para reiniciar el tablero. */
interface Playing extends Puzzle {
  n: number
  label: string
  kind: HistoryKind
  edition?: boolean
  /** Hora (ms) en que termina la cuenta regresiva: desde ahí corre el tiempo */
  startAt: number
  /** Nonograma aleatorio (no una semilla pegada): el tiempo entra al ranking */
  ranked?: boolean
}

const SIZE_CREATE = 10
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [screen, setScreen] = useState<Screen>('menu')
  const [roomCode, setRoomCode] = useState<string | null>(null)
  const [multiBusy, setMultiBusy] = useState(false)
  const [multiErr, setMultiErr] = useState<string | null>(null)
  const [saved, setSaved] = useState<SavedNonogram[]>([])
  // Dibujo a cargar en el editor; `n` cambia para reiniciar el tablero con ese dibujo
  const [editor, setEditor] = useState<{ n: number; size: number; cells?: Uint8Array }>({ n: 0, size: SIZE_CREATE })
  const [playing, setPlaying] = useState<Playing | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  // Sesión con Discord (vía el Worker de Gaming Zone); si no hay, se puede entrar escribiendo un nombre
  const [token, setToken] = useState<string | null>(() => readToken())
  const [loginError, setLoginError] = useState<string | null>(null)
  const session = sessionFromToken(token)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Contraseña de perfil: se pide al entrar con solo el nombre de un perfil protegido; se crea tras el primer login con Discord
  const [pwStep, setPwStep] = useState(false)
  const [pw, setPw] = useState('')
  const [pwError, setPwError] = useState<string | null>(null)
  const [pwBusy, setPwBusy] = useState(false)
  const [pwModal, setPwModal] = useState<'create' | 'change' | null>(null)
  // Ranking: ventana, semilla de un récord cooperativo que se quiere intentar, y qué pasó al anotar el tiempo en solitario
  const [rankingOpen, setRankingOpen] = useState(false)
  // Perfil de un jugador (desde el buscador, el ranking o el desplegable del perfil)
  const [profileView, setProfileView] = useState<{ id: string; name: string; avatar: string | null } | null>(null)
  const openProfile = (p: { id: string; name: string; avatar?: string | null }) =>
    setProfileView({ id: p.id, name: p.name, avatar: p.avatar ?? members.find((m) => m.id === p.id)?.avatar ?? null })
  const [pendingSeed, setPendingSeed] = useState<string | null>(null)
  const [rankNote, setRankNote] = useState<string | null>(null)
  const runRef = useRef<Promise<boolean>>(Promise.resolve(false))
  const { members } = useMembers()
  const { prefs, setMusicVolume, setSfxVolume, startMusic } = useAudio()

  // Sonido de clic en cualquier botón habilitado (los botones con sonido propio lo evitan con data-nosound)
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('button, a, [role="button"], input[type="checkbox"]')
      if (!el || (el as HTMLButtonElement).disabled || el.hasAttribute('data-nosound')) return
      playSfx('click')
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  // Al volver de Discord
  useEffect(() => {
    const r = consumeLoginFragment()
    if (!r) return
    if (r.token && sessionFromToken(r.token)) {
      storeToken(r.token)
      setToken(r.token)
    } else setLoginError(LOGIN_ERRORS[r.error ?? ''] ?? LOGIN_ERRORS.exchange)
  }, [])

  // Si el Worker dice que la sesión ya no vale, se cierra
  useEffect(() => {
    if (!token) return
    let off = false
    checkSession(token).then((ok) => {
      if (!ok && !off) {
        storeToken(null)
        setToken(null)
        setLoginError('Tu sesión venció. Iniciá sesión de nuevo.')
      }
    })
    return () => {
      off = true
    }
  }, [token])

  // Con sesión, el perfil sale de Discord (el avatar llega cuando carga la lista de miembros)
  useEffect(() => {
    if (!session) return
    const m = members.find((x) => x.id === session.id)
    const p = { id: session.id, name: m?.name ?? session.name, avatar: m?.avatar ?? null }
    setProfile((cur) => (cur && cur.id === p.id && cur.name === p.name && cur.avatar === p.avatar ? cur : p))
    if (profile?.id !== session.id) setSaved(loadSavedMerged(profileKey(p), legacyKeys(profileKey(p), p.name, session.name, draft)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, session?.name, members])

  const match = findAvatar(draft, members)
  const hints = match ? [] : suggest(draft, members)

  // Si la sesión no tiene contraseña todavía, hay que crearla (obligatorio)
  useEffect(() => {
    if (!token) return
    let off = false
    pwHasPassword(token).then((set) => {
      if (!off && set === false) setPwModal('create')
    })
    return () => {
      off = true
    }
  }, [token])

  const logout = () => {
    storeToken(null)
    setToken(null)
    setProfile(null)
    setPwModal(null)
    setSettingsOpen(false)
  }

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validName(draft) || pwBusy) return
    setPwBusy(true)
    setPwError(null)
    if (pwStep) {
      // Perfil protegido: nombre + contraseña → sesión del Worker
      const r = await pwLogin(draft.trim(), pw)
      setPwBusy(false)
      if (r.ok) {
        storeToken(r.token)
        setToken(r.token)
        setPw('')
        setPwStep(false)
        setScreen('menu')
        startMusic()
        return
      }
      setPwError(
        r.why === 'locked' ? 'Demasiados intentos. Probá de nuevo en 15 minutos.'
          : r.why === 'wrong' ? `Contraseña incorrecta${r.left !== undefined ? ` (${r.left} intento${r.left === 1 ? '' : 's'} más)` : ''}.`
          : 'No se pudo comprobar ahora. Probá de nuevo en un rato.',
      )
      return
    }
    const st = await pwStatus(draft.trim())
    setPwBusy(false)
    if (st?.protected) {
      setPwStep(true)
      return
    }
    const m = findAvatar(draft, members)
    const p = { id: m?.id ?? null, name: m?.name ?? draft.trim(), avatar: m?.avatar ?? null }
    setProfile(p)
    setSaved(loadSavedMerged(profileKey(p), legacyKeys(profileKey(p), p.name, draft)))
    setScreen('menu')
    startMusic() // la música arranca con la primera interacción
  }

  const key = profile ? profileKey(profile) : ''
  useEffect(() => {
    setHistory(key ? loadHistoryMerged(key, legacyKeys(key, profile?.name ?? '', session?.name ?? '')) : [])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const addHistory = (e: Omit<HistoryEntry, 'id' | 'at'>, id?: string) => {
    if (id && history.some((h) => h.id === id)) return // esa partida ya está anotada
    const next = [{ ...e, id: id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now() }, ...history]
    persistHistory(key, next)
    setHistory(next)
  }

  const saveNonogram = (item: Omit<SavedNonogram, 'id' | 'createdAt'>): boolean => {
    const next = [{ ...item, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, createdAt: Date.now() }, ...saved]
    if (!persistSaved(key, next)) return false
    setSaved(next)
    return true
  }
  const deleteNonogram = (id: string) => {
    const next = saved.filter((s) => s.id !== id)
    persistSaved(key, next)
    setSaved(next)
  }
  const editNonogram = (item: SavedNonogram) => {
    setEditor((e) => ({ n: e.n + 1, size: item.size, cells: stringToCells(item.cells) }))
    setScreen('create')
  }
  // Generar tableros grandes tarda un rato: se muestra "Generando…" y se deja pintar antes de calcular
  // La cuenta regresiva (3, 2, 1) arranca cuando el nonograma ya está listo. `ranked`: solo los aleatorios entran al ranking.
  const start = (make: () => Puzzle, label: string, kind: HistoryKind, ranked = false) => {
    setBusy(true)
    setTimeout(() => {
      const puzzle = make()
      setPlaying((p) => ({ ...puzzle, n: (p?.n ?? 0) + 1, label, kind, edition: kind === 'monthly', startAt: Date.now() + COUNTDOWN_MS, ranked: ranked && isRankSize(puzzle.size) }))
      setScreen('solve')
      setBusy(false)
    }, 30)
  }
  // Con sesión y en un tamaño con ranking, el nonograma lo elige el servidor (así nadie puede elegir uno fácil para el
  // ranking). Si no hay sesión o el servidor no responde, se genera acá y esa partida no entra al ranking.
  const newRandom = (size: number) => {
    if (!token || !isRankSize(size)) return start(() => generatePuzzle(size), 'Aleatorio', 'random', !token)
    if (busy) return // ya se está pidiendo uno (el servidor no entrega dos seguidos)
    setBusy(true)
    void rankNew(token, size).then((seed) => {
      if (seed) start(() => seedToPuzzle(seed), 'Aleatorio', 'random', true)
      else start(() => generatePuzzle(size), 'Aleatorio', 'random', false)
    })
  }
  const loadSeed = (seed: string) => start(() => seedToPuzzle(seed), 'Semilla', 'random')
  // Volver a un nonograma en curso desde el menú: tablero nuevo, con su cuenta regresiva
  const resumeSolve = () => {
    setPlaying((p) => (p ? { ...p, n: p.n + 1, startAt: Date.now() + COUNTDOWN_MS } : p))
    setScreen('solve')
  }
  const now = new Date()
  const monthLabel = `${MONTHS[now.getMonth()]} ${now.getFullYear()}`
  const playMonthly = () => start(() => monthlyPuzzle(now.getFullYear(), now.getMonth() + 1), `Mensual · ${monthLabel}`, 'monthly')
  const playSaved = (item: SavedNonogram) => {
    const solution = stringToCells(item.cells)
    const { rows, cols } = gridClues(solution, item.size, item.size)
    setPlaying((p) => ({ size: item.size, solution, rows, cols, logic: item.logic, n: (p?.n ?? 0) + 1, label: item.name, kind: 'saved', startAt: Date.now() + COUNTDOWN_MS }))
    setScreen('solve')
  }

  // Ranking en solitario: al terminar la cuenta regresiva se le avisa al servidor, que mide el tiempo él mismo
  useEffect(() => {
    setRankNote(null)
    runRef.current = Promise.resolve(false)
    if (screen !== 'solve' || !playing?.ranked || !token) return
    const id = setTimeout(() => {
      runRef.current = rankStart(token)
    }, Math.max(0, playing.startAt - Date.now()))
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, playing?.n, playing?.startAt, token])
  // Al resolver: se manda el tablero y el servidor lo valida y anota el tiempo oficial
  const finishRanked = async (cells: Cell[]) => {
    if (!token) return setRankNote('Iniciá sesión con Discord (o con la contraseña de tu perfil) para que tus tiempos entren al ranking.')
    setRankNote('Anotando tu tiempo en el ranking…')
    const started = await runRef.current
    const r = started ? await rankFinish(token, cells) : null
    setRankNote(
      r
        ? `🏆 Tiempo oficial: ${fmtRank(r.ms)} · ${r.rank ? `puesto #${r.rank} del top ${RANK_TOP}` : `no entró al top ${RANK_TOP}`}`
        : 'No se pudo anotar tu tiempo en el ranking.',
    )
  }

  return (
    <>
      <AuroraBackground />
      {profile ? (
        <>
          <Header
            name={profile.name}
            avatar={profile.avatar}
            members={members}
            onOpenProfile={openProfile}
            onMyProfile={session ? () => openProfile({ id: session.id, name: profile.name, avatar: profile.avatar }) : undefined}
            onSettings={() => setSettingsOpen(true)}
            player={<MusicSlot />}
            onMenu={screen === 'menu' ? undefined : () => setScreen('menu')}
            onLogout={() => {
              storeToken(null)
              setToken(null)
              setProfile(null)
              setDraft('')
              setScreen('menu')
              setPlaying(null)
            }}
          />
          {screen === 'menu' && (
            <Menu
              savedCount={saved.length}
              onCreate={() => setScreen('create')}
              onSolve={() => (playing && !playing.edition ? resumeSolve() : newRandom(10))}
              onMonthly={playMonthly}
              onRanking={() => setRankingOpen(true)}
              monthLabel={monthLabel}
              onHistory={() => setScreen('history')}
              onMulti={() => {
                setMultiErr(null)
                setScreen('multi')
              }}
              solvedCount={history.length}
            />
          )}
          {screen === 'create' && (
            <main className="stage play">
              <NonogramBoard key={`c${editor.n}`} size={editor.size} initialCells={editor.cells}>
                {(ctx) => (
                  <CreatePanel
                    ctx={ctx}
                    size={editor.size}
                    saved={saved}
                    onSave={saveNonogram}
                    onLoad={editNonogram}
                    onPlay={playSaved}
                    onDelete={deleteNonogram}
                  />
                )}
              </NonogramBoard>
            </main>
          )}
          {screen === 'multi' &&
            (roomCode && token && session ? (
              <RoomScreen
                key={roomCode}
                code={roomCode}
                token={token}
                meId={session.id}
                initialSeed={pendingSeed}
                onLeave={() => {
                  setRoomCode(null)
                  setPendingSeed(null)
                }}
                onDone={(size, ms, startedAt) => addHistory({ label: `Cooperativo · sala ${roomCode}`, size, kind: 'coop', ms }, coopEntryId(roomCode, startedAt))}
              />
            ) : (
              <MultiHome
                hasSession={!!token && !!session}
                busy={multiBusy}
                error={multiErr}
                pendingSeed={pendingSeed}
                onClearSeed={() => setPendingSeed(null)}
                onCreate={async () => {
                  if (!token) return
                  setMultiBusy(true)
                  setMultiErr(null)
                  const r = await createRoom(token)
                  setMultiBusy(false)
                  if ('error' in r) setMultiErr(r.error)
                  else setRoomCode(r.code)
                }}
                onJoin={(c) => {
                  const code = normalizeCode(c)
                  if (code.length === CODE_LEN) setRoomCode(code)
                }}
              />
            ))}
          {screen === 'history' && (
            <HistoryPanel
              name={profile.name}
              list={history}
              onClear={() => {
                persistHistory(key, [])
                setHistory([])
              }}
            />
          )}
          {screen === 'solve' && playing && (
            <main className="stage play">
              <GameMusic />
              <NonogramBoard key={`s${playing.n}`} size={playing.size} target={{ rows: playing.rows, cols: playing.cols }} startAt={playing.startAt}>
                {(ctx) => (
                  <SolvePanel
                    ctx={ctx}
                    size={playing.size}
                    label={playing.label}
                    solution={playing.solution}
                    logic={playing.logic}
                    onNew={newRandom}
                    onLoadSeed={loadSeed}
                    edition={playing.edition}
                    startAt={playing.startAt}
                    ranked={playing.ranked && !!token}
                    rankNote={rankNote}
                    onSolved={(ms, cells) => {
                      addHistory({ label: playing.label, size: playing.size, kind: playing.kind, ms })
                      if (playing.ranked) void finishRanked(cells)
                    }}
                  />
                )}
              </NonogramBoard>
            </main>
          )}
        </>
      ) : (
        <main className="stage">
          <div className="brandline">
            <div className="brand-top">Gaming Zone</div>
            <h1>Nonogram Zone</h1>
          </div>
          <form className="card" onSubmit={confirm}>
            <h2>¿Quién sos?</h2>
            <a className="btn primary discord" href={loginUrl()}>Iniciar sesión con Discord</a>
            {loginError && <p className="err" role="alert">{loginError}</p>}
            <div className="or"><span>o entrá como invitado</span></div>
            <p className="muted">Escribí tu nombre de Discord para traer tu avatar, o elegí un nombre nuevo.</p>
            <div className="name-row">
              <Avatar name={draft || '?'} src={match?.avatar} size={52} />
              <input
                className="input"
                autoFocus
                maxLength={NAME_MAX}
                placeholder="Tu nombre"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value)
                  setPwStep(false)
                  setPwError(null)
                }}
                aria-label="Nombre de perfil"
              />
            </div>
            <p className="hint">
              {match ? `Perfil de Discord encontrado: ${match.name}` : ''}
            </p>
            {hints.length > 0 && (
              <ul className="suggest">
                {hints.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => setDraft(m.name)}>
                      <Avatar name={m.name} src={m.avatar} size={28} />
                      {m.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {pwStep && (
              <>
                <p className="muted">Ese perfil tiene contraseña. Escribila para entrar sin Discord.</p>
                <input
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  placeholder="Contraseña"
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                  aria-label="Contraseña del perfil"
                />
              </>
            )}
            {pwError && <p className="err" role="alert">{pwError}</p>}
            <button className="btn primary" type="submit" disabled={!validName(draft) || pwBusy || (pwStep && !pw)}>
              {pwBusy ? 'Comprobando…' : 'Entrar'}
            </button>
          </form>
        </main>
      )}
      {pwModal && token && (
        <PasswordModal
          mode={pwModal}
          token={token}
          onDone={() => setPwModal(null)}
          onCancel={pwModal === 'create' ? logout : () => setPwModal(null)}
          onSessionLost={() => {
            logout()
            setLoginError('Tu sesión venció. Iniciá sesión de nuevo.')
          }}
        />
      )}
      {busy && <div className="gen-busy" role="status">Generando nonograma…</div>}
      {rankingOpen && (
        <RankingModal
          members={members}
          onClose={() => setRankingOpen(false)}
          onOpenProfile={openProfile}
          onPlaySolo={(seed) => {
            setRankingOpen(false)
            loadSeed(seed)
          }}
          onPlayCoop={(seed) => {
            setRankingOpen(false)
            setPendingSeed(seed)
            setRoomCode(null)
            setMultiErr(null)
            setScreen('multi')
          }}
        />
      )}
      {profileView && (
        <ProfileModal
          id={profileView.id}
          name={profileView.name}
          avatar={profileView.avatar}
          localSolved={session?.id === profileView.id ? history.length : undefined}
          onClose={() => setProfileView(null)}
        />
      )}
      {settingsOpen && (
        <SettingsModal
          canChangePassword={!!token}
          onChangePassword={() => {
            setSettingsOpen(false)
            setPwModal('change')
          }}
          musicVolume={prefs.musicVolume}
          sfxVolume={prefs.sfxVolume}
          onMusicVolume={setMusicVolume}
          onSfxVolume={setSfxVolume}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </>
  )
}
