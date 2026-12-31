// Picking several chapters at once, in the outline or in the lists of the sidebar, to move
// them together. Ctrl+click adds one, Shift+click a range, Ctrl+A the whole list, Esc lets go.
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { useApp } from './context'

const TYPING = 'input, textarea, select, [contenteditable=true]'
const KEEPS = '.selection-bar, .select-all, .popover, .row-menu, .toast, .orders, .filter' // a click here is about the selection, or beside it

export type Selection = {
  ids: string[]
  set: (ids: string[]) => void
  /** A click with Ctrl or Shift on a chapter; `list` is what a range runs through. */
  click: (id: string, list: string[], range: boolean) => void
  /** What goes along when this one is dragged. */
  dragged: (id: string) => string[]
}

export function useSelection(exists: (id: string) => boolean): Selection {
  const [picked, setPicked] = useState<string[]>([])
  const ids = picked.filter(exists)
  const anchor = useRef<string | null>(null)
  const pressed = useRef<Element | null>(null) // the list you last clicked in, for Ctrl+A
  const now = useRef(ids)
  now.current = ids

  useEffect(() => {
    const press = (e: PointerEvent) => {
      pressed.current = (e.target as Element).closest('[data-list]')
    }
    const click = (e: globalThis.MouseEvent) => {
      if (now.current.length && !e.ctrlKey && !e.shiftKey && !(e.target as Element).closest(KEEPS)) setPicked([])
    }
    const key = (e: KeyboardEvent) => {
      const target = e.target as Element
      if (e.key === 'Escape' && now.current.length && !document.querySelector('dialog[open], :popover-open')) {
        e.stopPropagation()
        return setPicked([])
      }
      if (
        !e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        e.key.toLowerCase() !== 'a' ||
        target.closest(TYPING) ||
        !pressed.current?.isConnected
      )
        return
      e.preventDefault()
      setPicked([...pressed.current.querySelectorAll<HTMLElement>('[data-row]')].map((row) => row.dataset.row!))
    }
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('click', click)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('click', click)
      window.removeEventListener('keydown', key, true)
    }
  }, [])

  return {
    ids,
    set: setPicked,
    dragged: (id) => {
      if (ids.includes(id)) return ids
      setTimeout(() => setPicked([]))
      return [id]
    },
    click: (id, list, range) => {
      ;(document.activeElement as HTMLElement | null)?.blur()
      const from = range && anchor.current ? list.indexOf(anchor.current) : -1
      if (from >= 0) {
        const to = list.indexOf(id),
          between = list.slice(Math.min(from, to), Math.max(from, to) + 1)
        setPicked([...ids.filter((x) => !between.includes(x)), ...between])
      } else {
        anchor.current = id
        setPicked(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
      }
    },
  }
}

/** For a card or row: clicks with Ctrl or Shift pick it, wherever on it they land. All other clicks work as always. */
export function useSelectable() {
  const { selection } = useApp()
  const wanted = (e: MouseEvent) =>
    (e.ctrlKey || e.shiftKey) &&
    e.button === 0 &&
    !(e.target as Element).closest('.icon-button, .popover') &&
    !(e.target === document.activeElement && (e.target as Element).matches(TYPING))
  return (id: string, list: string[]) => ({
    'data-selected': selection.ids.includes(id) || undefined,
    // No cursor in a text field, and no text marked across the page. Otherwise leave it: a drag may follow.
    onMouseDownCapture: (e: MouseEvent) => {
      if (wanted(e) && (e.shiftKey || (e.target as Element).closest(TYPING))) e.preventDefault()
    },
    onClickCapture: (e: MouseEvent) => {
      if (!wanted(e)) return
      e.preventDefault()
      e.stopPropagation()
      selection.click(id, list, e.shiftKey)
    },
  })
}
