// The three lists in the sidebar: how high each is, and whether it is folded away.
// Drag the line between two of them, and they share their height anew.
import { useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { bridge } from './api'

export type ListName = 'chapters' | 'shelf' | 'people'
/** Heights in pixels. A list without one takes the height that styles.css gives it. */
type Heights = Partial<Record<ListName, number>>
type Saved = { heights?: Heights; folded?: ListName[] }

const LEAST = 84 // the heading and one row, and in the first list the buttons below it

export function useLists(saved: Saved | null) {
  const [heights, setHeights] = useState<Heights>(saved?.heights ?? {})
  const [folded, setFolded] = useState<ListName[]>(saved?.folded ?? [])
  const keep = (next: Heights) => {
    setHeights(next)
    void bridge.setSetting('lists', { heights: next, folded })
  }
  return {
    folded,
    /** Only the heading of a folded list stays. Its height is kept for when it opens again. */
    fold: (name: ListName, away: boolean) => {
      const next = [...folded.filter((n) => n !== name), ...(away ? [name] : [])]
      setFolded(next)
      void bridge.setSetting('lists', { heights, folded: next })
    },
    heights,
    setHeights,
    keep,
    /** What is left over, or missing, after the window changed is shared in proportion. */
    style: (name: ListName) => {
      const h = heights[name]
      return h && !folded.includes(name) ? { flex: `${h} 1 ${h}px`, minHeight: LEAST, maxHeight: 'none' } : undefined
    },
  }
}

export type Lists = ReturnType<typeof useLists>

type Props = { above: ListName; below: ListName; label: string } & Lists

export function Divider({ above, below, label, heights, folded, setHeights, keep }: Props) {
  /** The heights as they are on screen now, and after moving this line by `by` pixels. */
  const measure = (line: HTMLElement) => {
    const now: Heights = { ...heights }
    for (const e of line.parentElement!.querySelectorAll<HTMLElement>('[data-height]'))
      if (e.offsetHeight && !folded.includes(e.dataset.height as ListName)) now[e.dataset.height as ListName] = e.offsetHeight
    return now
  }
  const moved = (from: Heights, by: number) => {
    const both = from[above]! + from[below]!
    if (both < 2 * LEAST) return from
    const next = Math.round(Math.min(both - LEAST, Math.max(LEAST, from[above]! + by)))
    return { ...from, [above]: next, [below]: both - next }
  }

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const line = e.currentTarget,
      start = e.clientY,
      from = measure(line)
    let last: Heights | null = null
    line.setPointerCapture(e.pointerId)
    const move = (e: globalThis.PointerEvent) => {
      if (!last && Math.abs(e.clientY - start) < 3) return // a click, or the first half of a double click
      last = moved(from, e.clientY - start)
      setHeights(last)
    }
    const end = () => {
      line.removeEventListener('pointermove', move)
      if (last) keep(last)
    }
    line.addEventListener('pointermove', move)
    line.addEventListener('lostpointercapture', end, { once: true })
  }
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowUp: -24, ArrowDown: 24 }[e.key]
    if (by) keep(moved(measure(e.currentTarget), by))
    else if (e.key === 'Enter') keep({})
    else return
    e.preventDefault()
  }
  return (
    <div
      className="divider"
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      tabIndex={0}
      title="Drag to make a list larger or smaller. Double-click for automatic sizes."
      onPointerDown={drag}
      onDoubleClick={() => keep({})}
      onKeyDown={keys}
    />
  )
}

/** The heading of a list, which folds it. */
export function Fold({ name, text, folded, fold }: { name: ListName; text: string } & Lists) {
  const away = folded.includes(name)
  return (
    <button
      type="button"
      className="fold"
      aria-expanded={!away}
      title={`${away ? 'Show' : 'Hide'} this list`}
      onClick={() => fold(name, !away)}
    >
      {text}
    </button>
  )
}

/** For the heading of a folded list: holding a chapter over it for a moment opens the list. */
export function useOpenOnHold(name: ListName, { folded, fold }: Lists) {
  const timer = useRef(0)
  if (!folded.includes(name)) return {}
  return {
    onDragEnter: () => {
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => fold(name, false), 500)
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node)) clearTimeout(timer.current)
    },
    onDrop: () => clearTimeout(timer.current),
  }
}
