// The small "i" beside a tool that needs explaining. The first time, the explanation opens by itself.
// After that it shows when you point at the "i", click it, or get to it with the keyboard.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from './context'

type Props = {
  /** What it explains. Braid remembers under this name that you have seen it. */
  id: string
  label: string
  /** Whether this is a moment to open by itself. It does so only once, ever. */
  now?: boolean
  children: ReactNode
}

export function Info({ id, label, now = true, children }: Props) {
  const { explained, setExplained } = useApp()
  // "stays" until a click or Esc; "passing" only while you point at it or the keyboard is on it.
  const [open, setOpen] = useState<'stays' | 'passing' | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const bubble = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!now || explained.includes(id)) return
    setExplained(id)
    setOpen('stays')
  }, [now])
  // The browser's own layer on top of everything, so that no scrolling part can cut it off. CSS places it.
  useLayoutEffect(() => {
    if (open) (bubble.current as any).showPopover({ source: button.current })
  }, [!open])
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (!button.current?.contains(e.target as Node)) setOpen(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault() // only this closes, not the window it is in
      e.stopPropagation()
      setOpen(null)
    }
    window.addEventListener('mousedown', away, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('mousedown', away, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [!open])
  const pass = () => setOpen((o) => o ?? 'passing')
  const leave = () => setOpen((o) => (o === 'passing' ? null : o))
  return (
    <span className="info" onMouseEnter={pass} onMouseLeave={leave}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={!!open}
        aria-describedby={open ? `info-${id}` : undefined}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && pass()}
        onBlur={leave}
        onClick={() => setOpen(open === 'stays' ? null : 'stays')}
      >
        i
      </button>
      {open && (
        <span ref={bubble} id={`info-${id}`} popover="manual" role="status" className="info-bubble">
          {children}
        </span>
      )}
    </span>
  )
}
