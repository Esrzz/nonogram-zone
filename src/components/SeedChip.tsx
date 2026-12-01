import { useState } from 'react'
import { shortSeed } from '../lib/seed'

/** Semilla resumida (primeros caracteres y …); al hacer click se copia la semilla completa. */
export default function SeedChip({ seed }: { seed: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(seed)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* sin permiso para el portapapeles */
    }
  }
  return (
    <button type="button" className={`rk-seed${copied ? ' copied' : ''}`} title="Click para copiar la semilla completa" aria-label={`Copiar la semilla completa (${shortSeed(seed)})`} onClick={copy}>
      {copied ? '✓ ¡Copiada!' : <><span aria-hidden="true">⧉</span> <code>{shortSeed(seed)}</code></>}
    </button>
  )
}
