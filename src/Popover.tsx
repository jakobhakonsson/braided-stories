// The small panels that open from a button: menus, the character list, the zoom.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/** A button that opens a small panel. Closes on Escape or a click elsewhere. */
export function Popover({
  className = '',
  button,
  buttonClass,
  label,
  children,
  style,
}: {
  className?: string
  button: ReactNode
  buttonClass: string
  label?: string
  children: (close: () => void) => ReactNode
  style?: React.CSSProperties
}) {
  const [isOpen, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!isOpen) return
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as globalThis.Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [isOpen])
  return (
    <div
      className={`picker ${className}`}
      data-open={isOpen}
      ref={box}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && isOpen) {
          e.stopPropagation()
          setOpen(false)
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={buttonClass}
        style={style}
        title={label}
        aria-label={label}
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
      >
        {button}
      </button>
      {isOpen && <Panel source={trigger}>{children(() => setOpen(false))}</Panel>}
    </div>
  )
}

/** Uses the browser's own popover layer, so no scrolling list can cut the panel off. CSS places it by its button. */
function Panel({ source, children }: { source: React.RefObject<HTMLButtonElement | null>; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ;(ref.current as any).showPopover({ source: source.current })
  }, [])
  return (
    <div
      ref={ref}
      popover="manual"
      className="popover"
      onDragStart={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {children}
    </div>
  )
}
