// The scissors: point at a long text, see where it would be cut, click, and go on.
// A cut always falls between two paragraphs, at the one nearest to the pointer.
import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { editorFor } from './hub'
import { Icon } from './ui'

/** A cut before this block. `y` is where it is in the window, `offset` how far the text starts below the top of its page. */
export type Cut = { id: string; block: number; y: number; offset: number }
type Line = Cut & { left: number; width: number }

function nearest(editor: Editor, sheet: HTMLElement, y: number): Line | null {
  const { doc } = editor.state,
    dom = editor.view.dom,
    blocks = dom.children
  if (blocks.length !== doc.childCount) return null
  const filled = (i: number) => !!doc.child(i).textContent.trim()
  // Only in front of a paragraph with text in it, and never so that a chapter without text is left over.
  let first = 0
  while (first < blocks.length && !filled(first)) first++
  const good = (i: number) => i > first && i < blocks.length && filled(i)
  const gap = (i: number) => (blocks[i - 1].getBoundingClientRect().bottom + blocks[i].getBoundingClientRect().top) / 2
  // The first paragraph that begins below the pointer; then the closest good place on either side.
  let low = 0,
    high = blocks.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (blocks[middle].getBoundingClientRect().top < y) low = middle + 1
    else high = middle
  }
  let up = low - 1,
    down = low
  while (up > first && !good(up)) up--
  while (down < blocks.length && !good(down)) down++
  const places = [up, down]
    .filter(good)
    .map((block) => ({ block, y: gap(block) }))
    .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))
  if (!places.length) return null
  const text = dom.getBoundingClientRect()
  return {
    id: sheet.dataset.chapter!,
    ...places[0],
    offset: text.top - sheet.getBoundingClientRect().top,
    left: text.left,
    width: text.width,
  }
}

export function Scissors({ cut, close }: { cut: (at: Cut) => Promise<void>; close: () => void }) {
  const [line, setLine] = useState<Line | null>(null)
  const latest = useRef({ cut, close })
  latest.current = { cut, close }

  useEffect(() => {
    ;(document.activeElement as HTMLElement | null)?.blur() // so that keys do not type
    let at: { x: number; y: number } | null = null
    let busy = false
    const look = () => {
      const sheet = at && document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('.chapter[data-chapter]')
      const editor = sheet && editorFor(sheet.dataset.chapter!, sheet)
      const found = editor ? nearest(editor, sheet, at!.y) : null
      const pane = found && sheet!.closest('.scroll')!.getBoundingClientRect()
      const next = pane && found!.y > pane.top + 4 && found!.y < pane.bottom - 4 ? found : null
      setLine(next)
      return next
    }
    const move = (e: PointerEvent) => {
      at = { x: e.clientX, y: e.clientY }
      if (!busy) look()
    }
    const scroll = () => {
      if (!busy) look()
    }
    const onPage = (e: Event) => !!(e.target as Element).closest?.('.chapter')
    const swallow = (e: Event) => {
      if (onPage(e)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    const click = (e: MouseEvent) => {
      if (!onPage(e)) return
      swallow(e)
      if (busy || e.button) return
      at = { x: e.clientX, y: e.clientY }
      const here = look()
      if (!here) return
      busy = true
      setLine(null)
      void latest.current.cut(here).finally(() => {
        setTimeout(() => {
          busy = false
          look()
        }, 250)
      }) // by then the new page is in its place
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        latest.current.close()
      }
    }
    const swallowed = ['mousedown', 'dblclick', 'contextmenu', 'dragstart'] as const
    window.addEventListener('pointermove', move, true)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('click', click, true)
    window.addEventListener('keydown', key, true)
    for (const name of swallowed) window.addEventListener(name, swallow, true)
    return () => {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('click', click, true)
      window.removeEventListener('keydown', key, true)
      for (const name of swallowed) window.removeEventListener(name, swallow, true)
    }
  }, [])

  return (
    <>
      {line && (
        <div className="cut-line" style={{ left: line.left, width: line.width, top: line.y }}>
          <Icon name="scissors" />
        </div>
      )}
      <div className="selection-bar" role="status">
        <Icon name="scissors" />
        <span>Click where a new chapter should start. Ctrl+Z takes a cut back.</span>
        <button type="button" onClick={close}>
          Done (Esc)
        </button>
      </div>
    </>
  )
}
