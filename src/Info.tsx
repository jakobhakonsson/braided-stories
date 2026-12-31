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
  /** In a dialog: open in the free area to the right of it, or else in a place of its own. Never over the dialog. */
  beside?: boolean
  children: ReactNode
}

export function Info({ id, label, now = true, beside, children }: Props) {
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
  // How far it has to move to get out of the dialog, and how wide it can be there.
  const [free, setFree] = useState({ away: 0, width: 0 })
  useLayoutEffect(() => {
    if (!open || !beside) return
    const measure = () => {
      const edge = button.current!.closest('dialog')!.getBoundingClientRect().right
      setFree({ away: edge - button.current!.getBoundingClientRect().right + 12, width: innerWidth - edge - 24 })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [!open])
  const inside = beside && free.width < 180
  // The browser's own layer on top of everything, so that no scrolling part can cut it off. CSS places it.
  useLayoutEffect(() => {
    if (open && !inside) (bubble.current as any).showPopover({ source: button.current })
  }, [!open, inside])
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
    // Not on mousedown: closing can move what is below it, and the click would then land on nothing.
    window.addEventListener('click', away, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('click', away, true)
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
        <span
          key={inside ? 'inside' : 'on top'}
          ref={bubble}
          id={`info-${id}`}
          popover={inside ? undefined : 'manual'}
          role="status"
          className={`info-bubble ${inside ? 'inside' : beside ? 'beside' : ''}`}
          style={beside && !inside ? { marginLeft: free.away, width: Math.min(270, free.width) } : undefined}
        >
          {children}
        </span>
      )}
    </span>
  )
}
