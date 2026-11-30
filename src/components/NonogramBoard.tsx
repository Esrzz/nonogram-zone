import { lockStep, newLock } from '../lib/strokeLock'
import { isMouseBinding, keyBinding, mouseBinding } from '../lib/hotkeys'
import type { StrokeLock } from '../lib/strokeLock'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { filledCount, gridClues } from '../lib/nonogram'
import type { Clue } from '../lib/nonogram'
import { useSettings } from '../lib/settingsStore'
import type { LastStroke } from '../lib/roomProtocol'
import type { RoomExtras } from '../lib/roomClient'

export type Cell = 0 | 1 | 2 // 0 vacío, 1 relleno, 2 marca X

const ZOOM_MIN = 1

/** Tableros grandes (más de 25): celdas diminutas, pistas con tamaño propio y dibujo más liviano */
export const BIG_FROM = 25
const zoomMaxFor = (size: number) => (size > 50 ? 16 : size > BIG_FROM ? 10 : 8)

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Mantiene el contenido ampliado dentro del recuadro visible: el desplazamiento va de (visible - contenido) a 0. */
function clampOff(o: { x: number; y: number }, z: number, w: number, h: number) {
  return { x: clamp(o.x, w - w * z, 0), y: clamp(o.y, h - h * z, 0) }
}

/** Rango de pintado (% de celdas) para que un puzzle creado suela tener solución única. Medido con scripts/density.ts. */
export const GOOD_MIN = 45
export const GOOD_MAX = 65

const sameClues = (a: Clue[], b: Clue[]) => a.length === b.length && a.every((c, i) => c.length === b[i].length && c.every((n, k) => n === b[i][k]))

/** Todo lo que un panel lateral necesita saber del tablero. */
export interface BoardCtx {
  cells: Cell[]
  /** Pistas que se muestran (las del puzzle, o las calculadas del dibujo en creación) */
  clues: { rows: Clue[]; cols: Clue[] }
  /** Pistas calculadas de lo pintado */
  painted: { rows: Clue[]; cols: Clue[] }
  filled: number
  total: number
  pct: number
  /** Solo en modo resolver: lo pintado cumple todas las pistas */
  solved: boolean
  clear: () => void
  /** Revierte mi último cambio (solo los propios) */
  undo: () => void
  canUndo: boolean
  /** Reemplaza el dibujo (celdas 0/1) */
  fill: (cells: ArrayLike<number>) => void
  zoomBlock: ReactNode
}

/** Tablero compartido (multijugador): cada celda pintada lleva el color de quien la pintó */
export interface SharedBoard {
  /** Colores (hex) por dueño: el dueño 1 usa palette[0], etc. */
  palette: string[]
  /** Mi dueño (1–8) */
  me: number
  /** Dueños iniciales: un carácter por celda ('0' nadie, '1'–'8') */
  initialOwners?: string
  /** Pistas tachadas y destachadas a mano que ya había en la partida (son de todos) */
  initialManual?: string[]
  initialAutoOff?: string[]
  /** Último trazo de cada jugador al entrar (dueño → celdas) */
  initialLast?: Record<string, LastStroke>
  /** Mis cambios, juntados por cuadro: [índice, valor], con el número del trazo al que pertenecen */
  onPaint: (changes: [number, number][], stroke: number) => void
  /** Tacho o destacho una pista: se le avisa a los demás jugadores */
  onStrike: (key: string, manual: boolean, autoOff: boolean) => void
  /** Registra la función que aplica los cambios de los demás: [índice, valor, dueño] */
  register: (apply: (changes: [number, number, number][]) => void) => void
  /** Registra lo que llega de los demás que no son celdas: pistas tachadas y su último trazo */
  registerExtras: (h: RoomExtras) => void
}

interface Props {
  size: number
  /** Dibujo inicial (celdas 0/1) */
  initialCells?: ArrayLike<number>
  /** Si se pasa, es un puzzle a resolver: las pistas son fijas y no se calculan del dibujo */
  target?: { rows: Clue[]; cols: Clue[] }
  shared?: SharedBoard
  /** Identifica el nonograma para conservar el historial de cambios aunque el tablero se vuelva a armar (reconexión) */
  historyKey?: string
  /** Hora (de este equipo, en ms) en que se puede empezar a resolver: hasta entonces el tablero queda tapado con la cuenta regresiva */
  startAt?: number
  children: (ctx: BoardCtx) => ReactNode
}

/** Un cambio deshacible: celda, valor anterior y valor que puse */
type Edit = [number, number, number]
const undoStore = new Map<string, Edit[][]>()

interface LineProps {
  clue: number[]
  /** Una letra por número: '1' si está tachado */
  mask: string
  axis: 'r' | 'c'
  idx: number
  side: 'end' | 'start'
  onToggle?: (axis: 'r' | 'c', idx: number, k: number) => void
}

/** Pistas de una fila o columna. Con `onToggle`, tocar un número lo tacha o lo destacha. */
const ClueLine = memo(function ClueLine({ clue, mask, axis, idx, side, onToggle }: LineProps) {
  return (
    <div className={`ng-clue ${axis === 'r' ? 'row' : 'col'} ${side}`}>
      {clue.length === 0 ? (
        <span className="cn zero">0</span>
      ) : (
        clue.map((n, k) => (
          <span
            key={k}
            className={`cn${mask[k] === '1' ? ' struck' : ''}${onToggle ? ' tap' : ''}`}
            onClick={onToggle ? () => onToggle(axis, idx, k) : undefined}
          >
            {n}
          </span>
        ))
      )}
    </div>
  )
})

/**
 * Indicador flotante del trazo. Su posición se mueve directo en el DOM (ver `move`): así el tablero no se vuelve a
 * dibujar en cada movimiento del mouse, solo cuando cambia el número que muestra.
 */
const StrokeTip = memo(function StrokeTip({ text, elRef, x, y }: { text: string; elRef: React.RefObject<HTMLDivElement | null>; x: number; y: number }) {
  return createPortal(
    <div ref={elRef} className="ng-tip" style={{ left: x, top: y }} aria-hidden="true">
      {text}
    </div>,
    document.body,
  )
})

/**
 * Todas las celdas. El marcado se arma una sola vez; cuando cambian las celdas solo se tocan en el DOM las que cambiaron
 * (con 22 500 celdas, volver a dibujarlas todas con React tardaba cientos de milisegundos por trazo).
 */
const Grid = memo(function Grid({ cells, size, gridRef, owners, palette, marks }: { cells: Cell[]; size: number; gridRef: React.RefObject<HTMLDivElement | null>; owners?: Uint8Array; palette?: string[]; marks?: Uint8Array }) {
  const first = useRef(cells)
  const firstOwners = useRef(owners)
  const firstMarks = useRef(marks)
  const prev = useRef<Cell[]>(cells)
  const prevOwners = useRef<Uint8Array | undefined>(owners)
  const prevMarks = useRef<Uint8Array | undefined>(marks)
  const colorOf = (v: number, o: number) => (v === 1 && o > 0 && palette ? palette[o - 1] : undefined)
  /** Estilo en línea de una celda: el color de su dueño y, si es del último trazo de un jugador, el color de su contorno */
  const styleOf = (v: number, o: number, m: number) => {
    const bg = colorOf(v, o)
    const lc = m > 0 && palette ? palette[m - 1] : undefined
    if (!bg && !lc) return undefined
    return { ...(bg ? { backgroundColor: bg } : {}), ...(lc ? { '--lc': lc } : {}) } as React.CSSProperties
  }
  const markup = useMemo(() => {
    const init = first.current
    const out = new Array<React.ReactNode>(init.length)
    for (let i = 0; i < init.length; i++) {
      const v = init[i]
      const r = (i / size) | 0
      const c = i - r * size
      const sr = (c + 1) % 5 === 0 && c !== size - 1
      const sb = (r + 1) % 5 === 0 && r !== size - 1
      out[i] = (
        <div key={i} data-i={i} style={styleOf(v, firstOwners.current?.[i] ?? 0, firstMarks.current?.[i] ?? 0)} className={`ng-cell${v === 1 ? ' on' : ''}${v === 2 ? ' x' : ''}${(firstMarks.current?.[i] ?? 0) > 0 ? ' last' : ''}${sr ? ' sep-r' : ''}${sb ? ' sep-b' : ''}`}>
          {v === 2 ? '×' : ''}
        </div>
      )
    }
    return out
  }, [size])
  useLayoutEffect(() => {
    const el = gridRef.current
    const p = prev.current
    const po = prevOwners.current
    const pm = prevMarks.current
    if (!el || (p === cells && po === owners && pm === marks)) return
    for (let i = 0; i < cells.length; i++) {
      const v = cells[i]
      const o = owners?.[i] ?? 0
      const m = marks?.[i] ?? 0
      if (p[i] === v && (po?.[i] ?? 0) === o && (pm?.[i] ?? 0) === m) continue
      const d = el.children[i] as HTMLElement
      d.classList.toggle('on', v === 1)
      d.classList.toggle('x', v === 2)
      d.classList.toggle('last', m > 0)
      d.textContent = v === 2 ? '×' : ''
      d.style.backgroundColor = colorOf(v, o) ?? ''
      if (m > 0 && palette) d.style.setProperty('--lc', palette[m - 1])
      else d.style.removeProperty('--lc')
    }
    prev.current = cells
    prevOwners.current = owners
    prevMarks.current = marks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, owners, marks, gridRef])
  return <>{markup}</>
})

/**
 * Tablero de nonogramas, para crear (las pistas salen de lo pintado) o resolver (las pistas son fijas).
 * Clic = rellenar, clic derecho = marca X, arrastrar = pintar.
 * Rueda = zoom; rueda apretada y arrastrar = mover. Las pistas viven en tiras fijas a los costados.
 */
export default function NonogramBoard({ size, initialCells, target, shared, historyKey, startAt, children }: Props) {
  const settings = useSettings().gameplay
  const { bothSideClues: both, autoStrike, lockStroke, autoCross } = settings
  const zoomMax = zoomMaxFor(size)
  const big = size > BIG_FROM
  const [cells, setCells] = useState<Cell[]>(() =>
    initialCells ? Array.from(initialCells, (c) => (c === 1 ? 1 : shared && c === 2 ? 2 : 0) as Cell) : Array<Cell>(size * size).fill(0),
  )
  // Multijugador: de quién es cada celda y envío de mis cambios (juntados por cuadro)
  const [owners, setOwners] = useState<Uint8Array | undefined>(() =>
    shared ? Uint8Array.from(shared.initialOwners ?? '', (c) => Number(c) || 0).slice(0, size * size) : undefined,
  )
  const sharedRef = useRef(shared)
  sharedRef.current = shared
  const pending = useRef<[number, number][]>([])
  const flushing = useRef(0)
  // Trazos: cada arrastre (o acción como autocompletar cruces) lleva un número, para que todos vean el último trazo de cada uno
  const strokeId = useRef((shared?.initialLast?.[String(shared.me)]?.s ?? -1) + 1)
  const flushNow = () => {
    if (flushing.current) {
      cancelAnimationFrame(flushing.current)
      flushing.current = 0
    }
    const batch = pending.current
    pending.current = []
    if (batch.length) sharedRef.current?.onPaint(batch, strokeId.current)
  }
  const beginStroke = () => {
    flushNow() // lo anterior se manda con su número antes de empezar otro trazo
    strokeId.current++
  }
  // Último trazo de cada jugador (dueño → celdas), y el mapa de celdas marcadas que se dibuja como contorno
  const lastRef = useRef(new Map<number, { s: number; set: Set<number>; t: number }>())
  const lastClock = useRef(0)
  const buildMarks = () => {
    const out = new Uint8Array(size * size)
    // el trazo más reciente tapa a los demás si se cruzan
    const all = [...lastRef.current.entries()].sort((a, b) => a[1].t - b[1].t)
    for (const [by, st] of all) for (const i of st.set) if (i >= 0 && i < out.length) out[i] = by
    return out
  }
  const noteLast = (by: number, s: number, add: number[]) => {
    const cur = lastRef.current.get(by)
    if (!cur || cur.s !== s) lastRef.current.set(by, { s, set: new Set(add), t: ++lastClock.current })
    else {
      for (const i of add) cur.set.add(i)
      cur.t = ++lastClock.current
    }
    setMarks(buildMarks())
  }
  const [marks, setMarks] = useState<Uint8Array | undefined>(() => {
    if (!shared?.initialLast) return shared ? new Uint8Array(size * size) : undefined
    for (const [by, st] of Object.entries(shared.initialLast)) lastRef.current.set(Number(by), { s: st.s, set: new Set(st.c), t: ++lastClock.current })
    return buildMarks()
  })
  useEffect(() => {
    shared?.registerExtras({
      strike: (k, m, a) => setFlags(k, m, a, false),
      last: noteLast,
    })
    shared?.register((changes) => {
      setCells((prev) => {
        const next = prev.slice()
        for (const [i, v] of changes) next[i] = v as Cell
        return next
      })
      setOwners((prev) => {
        const next = prev ? prev.slice() : new Uint8Array(size * size)
        for (const [i, , o] of changes) next[i] = o
        return next
      })
    })
    return () => cancelAnimationFrame(flushing.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Cuenta regresiva: el tablero queda tapado hasta `startAt` y no se puede pintar
  const [left, setLeft] = useState(() => (startAt ? Math.max(0, startAt - Date.now()) : 0))
  const [goFlash, setGoFlash] = useState(false)
  const startedLocked = useRef(left > 0)
  useEffect(() => {
    if (!startAt) return setLeft(0)
    let flash: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const l = Math.max(0, startAt - Date.now())
      setLeft(l)
      if (l === 0) {
        clearInterval(id)
        if (startedLocked.current) {
          setGoFlash(true) // "¡YA!" un momento, solo si de verdad hubo cuenta regresiva
          flash = setTimeout(() => setGoFlash(false), 800)
        }
      }
    }
    const id = setInterval(tick, 100)
    tick()
    return () => {
      clearInterval(id)
      clearTimeout(flash)
    }
  }, [startAt])
  const paint = useRef<Cell | null>(null)
  // Trazo en curso: celdas cambiadas con su valor anterior. Volver sobre ellas con el mouse las deja como estaban.
  const trail = useRef<{ i: number; prev: Cell }[]>([])
  const localStack = useRef<Edit[][]>([])
  const stack = historyKey ? (undoStore.get(historyKey) ?? (undoStore.set(historyKey, []), undoStore.get(historyKey)!)) : localStack.current
  const [undoCount, setUndoCount] = useState(stack.length)
  const pushEdits = (edits: Edit[]) => {
    if (!edits.length) return
    stack.push(edits)
    setUndoCount(stack.length)
  }
  const cellsRef = useRef(cells)
  cellsRef.current = cells
  const ownersRef = useRef(owners)
  ownersRef.current = owners
  // En multijugador, una celda pintada por otro jugador no se puede tocar
  const isTheirs = (i: number) => {
    const sh = sharedRef.current
    const o = ownersRef.current?.[i] ?? 0
    return !!sh && cellsRef.current[i] === 1 && o !== 0 && o !== sh.me
  }

  // Vista: zoom con la rueda y desplazamiento arrastrando con la rueda apretada (botón central)
  const boardRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [off, setOff] = useState({ x: 0, y: 0 })
  const [vs, setVs] = useState({ w: 0, h: 0 }) // tamaño del recuadro visible (px de maquetación)
  const [panning, setPanning] = useState(false)
  const pan = useRef<{ id: number; x: number; y: number } | null>(null)
  // Modo mover (como "Move mode" de otros sitios): el clic izquierdo arrastra el tablero en vez de pintar
  const [moveMode, setMoveMode] = useState(false)
  // Trazo en curso: sirve para mostrar cuántas celdas lleva la línea que se está pintando
  const [stroke, setStroke] = useState<{ start: number; cur: number; v: Cell } | null>(null)
  // Dónde está el mouse durante el trazo (para el indicador). No es estado: moverlo no redibuja el tablero.
  const tipPos = useRef({ x: 0, y: 0, k: 1 })
  const tipEl = useRef<HTMLDivElement>(null)
  // Trazo bloqueado (solo al resolver): origen, eje elegido y última celda pintada
  const lock = useRef<StrokeLock | null>(null)
  const live = useRef({ zoom: 1, off: { x: 0, y: 0 }, vs: { w: 0, h: 0 } })
  live.current = { zoom, off, vs }

  useLayoutEffect(() => {
    const el = viewRef.current
    if (!el) return
    const measure = () => setVs({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /** Relación entre píxeles de pantalla y de maquetación (cambia con el tamaño de interfaz). */
  const ratio = () => {
    const el = viewRef.current
    return el && el.clientWidth ? el.getBoundingClientRect().width / el.clientWidth : 1
  }

  // Rueda: arriba acerca, abajo aleja; el punto bajo el cursor queda fijo. Listener no pasivo para frenar el scroll.
  useEffect(() => {
    const el = boardRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const view = viewRef.current
      if (!view) return
      const { zoom: z, off: o, vs: v } = live.current
      const rect = view.getBoundingClientRect()
      const k = rect.width / (view.clientWidth || 1)
      const px = clamp((e.clientX - rect.left) / k, 0, v.w)
      const py = clamp((e.clientY - rect.top) / k, 0, v.h)
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      const nz = clamp(z * Math.exp(-dy * 0.0015), ZOOM_MIN, zoomMax)
      if (nz === z) return
      const wx = (px - o.x) / z
      const wy = (py - o.y) / z
      setZoom(nz)
      setOff(clampOff({ x: px - wx * nz, y: py - wy * nz }, nz, v.w, v.h))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomMax])

  const startPan = (e: React.PointerEvent) => {
    // Rueda apretada, o clic izquierdo en modo mover
    if (!(e.button === 1 || (moveMode && e.button === 0))) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    paint.current = null
    setStroke(null)
    setPanning(true)
  }
  // El desplazamiento se calcula con la diferencia de posición del puntero (no con movementX, que cambia
  // según la escala de pantalla del sistema) y se pasa a píxeles de maquetación: el tablero sigue al mouse 1 a 1.
  const movePan = (e: React.PointerEvent) => {
    const st = pan.current
    if (!st || st.id !== e.pointerId) return
    const k = ratio()
    const { zoom: z, off: o, vs: v } = live.current
    const dx = (e.clientX - st.x) / k
    const dy = (e.clientY - st.y) / k
    st.x = e.clientX
    st.y = e.clientY
    setOff(clampOff({ x: o.x + dx, y: o.y + dy }, z, v.w, v.h))
  }
  const endPan = (e: React.PointerEvent) => {
    if (!pan.current || pan.current.id !== e.pointerId) return
    pan.current = null
    setPanning(false)
  }
  const resetView = () => {
    setZoom(1)
    setOff({ x: 0, y: 0 })
  }
  const cur = clampOff(off, zoom, vs.w, vs.h)

  const painted = useMemo(() => gridClues(cells.map((c) => (c === 1 ? 1 : 0)), size, size), [cells, size])
  const clues = target ?? painted
  const filled = useMemo(() => cells.filter((c) => c === 1).length, [cells])
  const total = size * size
  const goal = target ? Math.max(1, filledCount(target.rows)) : total
  const pct = Math.min(100, (filled / goal) * 100)
  const solved = !!target && filled > 0 && sameClues(painted.rows, target.rows) && sameClues(painted.cols, target.cols)

  // Espacios para pistas: en un puzzle, lo que pide la pista más larga; al crear, el máximo posible
  const slots = target ? Math.max(1, ...target.rows.map((c) => c.length), ...target.cols.map((c) => c.length)) : Math.ceil(size / 2)

  // Pistas tachadas. `manual`: las que tachó la persona. Con el tachado automático, una línea completa (lo pintado coincide
  // con sus pistas) se tacha sola; `autoOff` guarda las que la persona destachó a pesar de eso. Si la línea deja de cumplirse,
  // se destachan solas las automáticas (y se olvidan los destachados) pero las manuales quedan.
  // En multijugador estas dos listas son de todos: cada cambio se le avisa a los demás (y llegan los suyos).
  const [manual, setManual] = useState<Set<string>>(() => new Set(shared?.initialManual ?? []))
  const [autoOff, setAutoOff] = useState<Set<string>>(() => new Set(shared?.initialAutoOff ?? []))
  const manualRef = useRef(manual)
  manualRef.current = manual
  const autoOffRef = useRef(autoOff)
  autoOffRef.current = autoOff
  // Cambia las dos marcas de una pista ("tachada a mano", "destachada a mano"); `emit` avisa a los demás jugadores
  const setFlags = (key: string, m: boolean, a: boolean, emit = true) => {
    const curM = manualRef.current.has(key)
    const curA = autoOffRef.current.has(key)
    if (curM === m && curA === a) return
    if (curM !== m) {
      const n = new Set(manualRef.current)
      if (m) n.add(key)
      else n.delete(key)
      manualRef.current = n
      setManual(n)
    }
    if (curA !== a) {
      const n = new Set(autoOffRef.current)
      if (a) n.add(key)
      else n.delete(key)
      autoOffRef.current = n
      setAutoOff(n)
    }
    if (emit) sharedRef.current?.onStrike(key, m, a)
  }
  // Cruces que puso solo el autocompletado al tocar una pista autotachada (línea → celdas), para poder sacarlas con otro clic
  const crossed = useRef(new Map<string, number[]>())
  // La línea pintada coincide con sus pistas (aunque no sea la solución)
  const lineMatches = (axis: 'r' | 'c', i: number) => {
    if (!target) return false
    const want = axis === 'r' ? clues.rows[i] : clues.cols[i]
    const got = axis === 'r' ? painted.rows[i] : painted.cols[i]
    return want.length > 0 && sameClues([got], [want])
  }
  const lineDone = (axis: 'r' | 'c', i: number) => autoStrike && lineMatches(axis, i)
  const emptyCells = (axis: 'r' | 'c', i: number) => {
    const out: number[] = []
    for (let j = 0; j < size; j++) {
      const idx = axis === 'r' ? i * size + j : j * size + i
      if (cellsRef.current[idx] === 0) out.push(idx)
    }
    return out
  }
  // Marca con × las celdas vacías de una fila o columna (no toca las pintadas). Con `track`, recuerda cuáles puso.
  const crossLine = (axis: 'r' | 'c', i: number, track = false) => {
    const edits: Edit[] = []
    const added = emptyCells(axis, i)
    if (added.length) beginStroke()
    for (const idx of added) {
      edits.push([idx, 0, 2])
      apply(idx, 2)
    }
    pushEdits(edits)
    if (track && added.length) crossed.current.set(`${axis}${i}`, added)
  }
  // Saca las cruces que había puesto el autocompletado (solo las que siguen siendo cruz)
  const uncrossLine = (lineKey: string) => {
    const added = crossed.current.get(lineKey) ?? []
    crossed.current.delete(lineKey)
    const edits: Edit[] = []
    for (const idx of added) if (cellsRef.current[idx] === 2) edits.push([idx, 2, 0])
    if (!edits.length) return
    beginStroke()
    for (const [idx] of edits) apply(idx, 0)
    pushEdits(edits)
  }
  const isStruck = (axis: 'r' | 'c', i: number, k: number) => {
    const key = `${axis}${i}:${k}`
    return manual.has(key) || (lineDone(axis, i) && !autoOff.has(key))
  }
  const toggleStrike = (axis: 'r' | 'c', i: number, k: number) => {
    const key = `${axis}${i}:${k}`
    const lineKey = `${axis}${i}`
    if (isStruck(axis, i, k)) {
      const autoStruck = !manual.has(key) // se tachó sola, por completar la línea
      // 1.er clic en una pista autotachada: completa las cruces de la línea y todo queda tachado
      if (autoCross && autoStruck && !crossed.current.has(lineKey) && emptyCells(axis, i).length > 0) {
        crossLine(axis, i, true)
        return
      }
      // 2.º clic: se deshace todo lo automático (las cruces y las pistas autotachadas de la línea)
      if (crossed.current.has(lineKey)) {
        uncrossLine(lineKey)
        const line = axis === 'r' ? clues.rows[i] : clues.cols[i]
        line.forEach((_, kk) => {
          const kkKey = `${axis}${i}:${kk}`
          if (kkKey === key) setFlags(kkKey, false, lineDone(axis, i) || autoOffRef.current.has(kkKey))
          else if (!manualRef.current.has(kkKey) && lineDone(axis, i)) setFlags(kkKey, false, true)
        })
        return
      }
      // clic común: se destacha esa pista
      setFlags(key, false, lineDone(axis, i) || autoOffRef.current.has(key))
    } else {
      setFlags(key, true, false)
      // Autocompletar cruces: con todas las pistas tachadas, o al tocar una pista de una línea que ya coincide
      const line = axis === 'r' ? clues.rows[i] : clues.cols[i]
      const allStruck = line.every((_, kk) => kk === k || isStruck(axis, i, kk))
      if (autoCross && (allStruck || lineMatches(axis, i))) crossLine(axis, i)
    }
  }
  // Una línea que deja de estar completa olvida sus "destachados" y las cruces que recordaba. Solo mira las pistas
  // (no el ajuste de tachado automático de cada uno), así todos los jugadores llegan al mismo resultado.
  useEffect(() => {
    for (const lineKey of [...crossed.current.keys()]) {
      if (!lineMatches(lineKey[0] as 'r' | 'c', Number(lineKey.slice(1)))) crossed.current.delete(lineKey)
    }
    if (autoOff.size === 0) return
    const keep = new Set([...autoOff].filter((k) => lineMatches(k[0] as 'r' | 'c', Number(k.slice(1).split(':')[0]))))
    if (keep.size !== autoOff.size) setAutoOff(keep)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [painted, autoStrike])
  const maskFor = (axis: 'r' | 'c', idx: number, clue: number[]) =>
    clue.map((_, k) => (isStruck(axis, idx, k) ? '1' : '0')).join('')
  // Función estable (por ref) para que las pistas no se redibujen todas en cada cambio
  const toggleRef = useRef(toggleStrike)
  toggleRef.current = toggleStrike
  const stableToggle = useCallback((axis: 'r' | 'c', i: number, k: number) => toggleRef.current(axis, i, k), [])
  const strike = target ? stableToggle : undefined
  const rowLines = (side: 'end' | 'start') =>
    clues.rows.map((c, i) => <ClueLine key={i} clue={c} axis="r" idx={i} side={side} mask={maskFor('r', i, c)} onToggle={strike} />)
  const colLines = (side: 'end' | 'start') =>
    clues.cols.map((c, i) => <ClueLine key={i} clue={c} axis="c" idx={i} side={side} mask={maskFor('c', i, c)} onToggle={strike} />)

  const apply = (i: number, v: Cell) => {
    const sh = sharedRef.current
    if (sh) {
      setOwners((prev) => {
        const next = prev ? prev.slice() : new Uint8Array(size * size)
        next[i] = v === 0 ? 0 : sh.me
        return next
      })
      pending.current.push([i, v])
      if (!flushing.current) {
        flushing.current = requestAnimationFrame(() => {
          flushing.current = 0
          flushNow()
        })
      }
    }
    setCells((prev) => {
      if (prev[i] === v) return prev
      const next = prev.slice()
      next[i] = v
      return next
    })
  }
  const cellAt = (e: React.PointerEvent) => {
    const i = (e.target as HTMLElement).dataset?.i
    return i === undefined ? null : Number(i)
  }

  // Pinta una celda del trazo; si ya era parte del trazo, deshace lo que se pintó después de ella
  const stepCell = (j: number, v: Cell) => {
    const tr = trail.current
    const k = tr.findIndex((t) => t.i === j)
    if (k >= 0) {
      while (tr.length > k + 1) {
        const t = tr.pop()!
        apply(t.i, t.prev)
      }
      return
    }
    if (isTheirs(j)) return
    tr.push({ i: j, prev: cellsRef.current[j] })
    apply(j, v)
  }

  const down = (e: React.PointerEvent, i: number) => {
    if (e.button === 1 || moveMode) return // la rueda apretada (o el modo mover) mueve la vista, no pinta
    e.preventDefault()
    if (left > 0 || isTheirs(i)) return // cuenta regresiva en curso, o celda de otro jugador
    const t: Cell = e.button === 2 ? 2 : 1
    const v: Cell = cells[i] === t ? 0 : t
    paint.current = v
    trail.current = []
    lock.current = target && lockStroke ? newLock(i, size) : null
    beginStroke()
    tipPos.current = { x: e.clientX, y: e.clientY, k: ratio() }
    setStroke({ start: i, cur: i, v })
    stepCell(i, v)
  }
  const enter = (i: number) => {
    if (paint.current === null) return
    const lk = lock.current
    if (lk) {
      const line = lockStep(lk, i, size)
      for (const j of line) stepCell(j, paint.current)
      setStroke((st) => (st ? { ...st, cur: lk.last } : st))
      return
    }
    stepCell(i, paint.current)
    setStroke((st) => (st ? { ...st, cur: i } : st))
  }
  const stop = () => {
    if (paint.current !== null && trail.current.length) {
      const v = paint.current
      pushEdits(trail.current.map((t) => [t.i, t.prev, v] as Edit))
    }
    trail.current = []
    paint.current = null
    lock.current = null
    setStroke(null)
  }
  const move = (e: React.PointerEvent) => {
    movePan(e)
    if (paint.current !== null) {
      const t = tipPos.current
      t.x = e.clientX
      t.y = e.clientY
      const el = tipEl.current
      if (el) {
        el.style.left = `${t.x / t.k}px`
        el.style.top = `${t.y / t.k}px`
      }
    }
  }

  // Indicador sobre el mouse: largo de la línea que se está pintando (en la fila o columna del trazo)
  let tip: string | null = null
  if (stroke) {
    const dr = Math.floor(stroke.cur / size) - Math.floor(stroke.start / size)
    const dc = (stroke.cur % size) - (stroke.start % size)
    const horizontal = Math.abs(dc) >= Math.abs(dr)
    const step = horizontal ? 1 : size
    const inLine = (j: number) => (horizontal ? Math.floor(j / size) === Math.floor(stroke.cur / size) : j % size === stroke.cur % size)
    if (stroke.v === 0) {
      // Al borrar se muestra lo que suma la línea que queda a cada lado de la celda (no cuánto se lleva borrado)
      const kind = trail.current[0]?.prev // lo que se está borrando: 1 (relleno) o 2 (×)
      if (kind === 1 || kind === 2) {
        let a = 0
        for (let j = stroke.cur - step; j >= 0 && inLine(j) && cells[j] === kind; j -= step) a++
        let b = 0
        for (let j = stroke.cur + step; j < total && inLine(j) && cells[j] === kind; j += step) b++
        const mark = kind === 2 ? '×' : ''
        if (a + b > 0) tip = a && b ? `${mark}${a} · ${b}` : `${mark}${a || b}`
      }
    } else {
      let n = 1
      for (let j = stroke.cur - step; j >= 0 && inLine(j) && cells[j] === stroke.v; j -= step) n++
      for (let j = stroke.cur + step; j < total && inLine(j) && cells[j] === stroke.v; j += step) n++
      if (n >= 2) tip = `${stroke.v === 2 ? '×' : ''}${n}`
    }
  }

  const undo = () => {
    const edits = stack.pop()
    setUndoCount(stack.length)
    if (!edits) return
    beginStroke()
    for (let k = edits.length - 1; k >= 0; k--) {
      const [i, prev, next] = edits[k]
      if (cellsRef.current[i] !== next || isTheirs(i)) continue // ya cambió (o es de otro jugador): no se toca
      apply(i, prev as Cell)
    }
  }
  const undoRef = useRef(undo)
  undoRef.current = undo
  const bind = settings.hotkeys.undo
  useEffect(() => {
    if (!settings.hotkeysEnabled) return
    const inField = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)
    const onKey = (e: KeyboardEvent) => {
      if (isMouseBinding(bind) || inField(e.target) || keyBinding(e) !== bind) return
      e.preventDefault()
      undoRef.current()
    }
    const onMouse = (e: MouseEvent) => {
      if (!isMouseBinding(bind) || mouseBinding(e) !== bind) return
      e.preventDefault() // evita que el botón lateral navegue hacia atrás en el navegador
      if (e.type === 'mousedown') undoRef.current()
    }
    window.addEventListener('keydown', onKey)
    for (const t of ['mousedown', 'mouseup', 'auxclick'] as const) window.addEventListener(t, onMouse)
    return () => {
      window.removeEventListener('keydown', onKey)
      for (const t of ['mousedown', 'mouseup', 'auxclick'] as const) window.removeEventListener(t, onMouse)
    }
  }, [bind, settings.hotkeysEnabled])

  const cellPx = vs.w && size ? (vs.w / size) * zoom : 0 // tamaño real de una celda en pantalla

  const ctx: BoardCtx = {
    cells,
    clues,
    painted,
    filled,
    total,
    pct,
    solved,
    undo,
    canUndo: undoCount > 0,
    clear: () => {
      const edits: Edit[] = []
      cellsRef.current.forEach((v, i) => v !== 0 && !isTheirs(i) && edits.push([i, v, 0]))
      if (edits.length) beginStroke()
      for (const [i] of edits) apply(i, 0)
      pushEdits(edits)
    },
    fill: (c) => {
      const edits: Edit[] = []
      for (let i = 0; i < total; i++) {
        const want = c[i] === 1 ? 1 : 0
        if (cellsRef.current[i] !== want && !isTheirs(i)) edits.push([i, cellsRef.current[i], want])
      }
      if (edits.length) beginStroke()
      for (const [i, , n] of edits) apply(i, n as Cell)
      pushEdits(edits)
    },
    zoomBlock: (
      <>
        <div className="ng-zoom">
          <strong>Zoom ×{zoom.toFixed(1)}</strong>
          <button className="link" onClick={resetView} disabled={zoom === 1}>Restablecer vista</button>
        </div>
        <button type="button" className={`btn ghost ng-move${moveMode ? ' on' : ''}`} aria-pressed={moveMode} onClick={() => setMoveMode((m) => !m)}>
          ✥ Modo mover: {moveMode ? 'activado' : 'apagado'}
        </button>
        <p className="ng-zoom-hint">Rueda: acercar y alejar · Rueda apretada y arrastrar: mover. Con el modo mover, el clic izquierdo también mueve el tablero.</p>
      </>
    ),
  }

  return (
    <div className="ng-layout">
      <div
        className="ng-meter"
        role="progressbar"
        aria-label={target ? 'Celdas pintadas respecto de las que pide el puzzle' : 'Porcentaje pintado del tablero'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <span className="ng-meter-pct">{pct >= 100 ? 'Completo' : `${Math.round(pct)}%`}</span>
        <div className={`ng-meter-track${pct >= 100 ? ' full' : ''}`}>
          {!target && (
            <div className="ng-meter-band" style={{ bottom: `${GOOD_MIN}%`, height: `${GOOD_MAX - GOOD_MIN}%` }} title={`Rango recomendado: ${GOOD_MIN}–${GOOD_MAX}%`} />
          )}
          <div className="ng-meter-fill" style={{ height: `${pct}%` }} />
        </div>
        <span className="ng-meter-sub">{filled}/{goal}</span>
      </div>

      <div
        ref={boardRef}
        className={`ng${big ? ' big' : ''}${big && cellPx < 7 ? ' tiny' : ''}${both ? ' both' : ''}${panning ? ' panning' : ''}${moveMode ? ' move-mode' : ''}${solved ? ' solved' : ''}`}
        style={{ ['--n' as string]: size, ['--slots' as string]: slots, ['--tracks' as string]: size + slots * (both ? 2 : 1), ['--sides' as string]: both ? 2 : 1, ['--z' as string]: zoom }}
        onPointerDown={startPan}
        onPointerMove={move}
        onPointerUp={(e) => { endPan(e); stop() }}
        onPointerCancel={endPan}
        onPointerLeave={stop}
        onMouseDown={(e) => { if (e.button === 1) e.preventDefault() }}
        onAuxClick={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Las pistas están en tiras fijas a los costados: se desplazan con la vista pero nunca salen de pantalla */}
        <div className="ng-strip top">
          <div className="ng-strip-in" style={{ transform: `translateX(${cur.x}px)` }}>
            <div className="ng-clues ng-cols">
              {colLines('end')}
            </div>
          </div>
        </div>
        <div className="ng-strip left">
          <div className="ng-strip-in" style={{ transform: `translateY(${cur.y}px)` }}>
            <div className="ng-clues ng-rows">
              {rowLines('end')}
            </div>
          </div>
        </div>
        <div className="ng-view" ref={viewRef}>
          <div
            ref={gridRef}
            className="ng-grid"
            style={{ transform: `translate(${cur.x}px, ${cur.y}px)` }}
            onPointerDown={(e) => {
              const i = cellAt(e)
              if (i !== null) down(e, i)
            }}
            onPointerOver={(e) => {
              const i = cellAt(e)
              if (i !== null) enter(i)
            }}
          >
            <Grid cells={cells} size={size} gridRef={gridRef} owners={owners} palette={shared?.palette} marks={marks} />
          </div>
        </div>
        {both && (
          <>
            <div className="ng-strip right">
              <div className="ng-strip-in" style={{ transform: `translateY(${cur.y}px)` }}>
                <div className="ng-clues ng-rows">
                  {rowLines('start')}
                </div>
              </div>
            </div>
            <div className="ng-strip bottom">
              <div className="ng-strip-in" style={{ transform: `translateX(${cur.x}px)` }}>
                <div className="ng-clues ng-cols">
                  {colLines('start')}
                </div>
              </div>
            </div>
          </>
        )}
        {(left > 0 || goFlash) && (
          <div className={`ng-countdown${left > 0 ? '' : ' go'}`} role="status" aria-live="assertive">
            <span key={left > 0 ? Math.ceil(left / 1000) : 'go'}>{left > 0 ? Math.ceil(left / 1000) : '¡YA!'}</span>
          </div>
        )}
      </div>

      <div className="ng-panel">{children(ctx)}</div>
      {stroke && tip && <StrokeTip text={tip} elRef={tipEl} x={tipPos.current.x / tipPos.current.k} y={tipPos.current.y / tipPos.current.k} />}
    </div>
  )
}
