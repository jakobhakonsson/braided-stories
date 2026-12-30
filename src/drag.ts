// Dragging a chapter. The same payload is used everywhere, so anything that can
// be picked up can be dropped on any list.
import { useState, type DragEvent } from 'react'

const TYPE = 'application/x-braid-chapter'

export const dragSource = (id: string) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    e.stopPropagation()
    e.dataTransfer.setData(TYPE, id)
    e.dataTransfer.effectAllowed = 'move'
    // A moment later: changing the layout while a drag is starting can cancel it.
    const timer = setTimeout(() => document.body.classList.add('dragging'))
    window.addEventListener('dragend', () => { clearTimeout(timer); document.body.classList.remove('dragging') }, { once: true })
  },
})

/** Holding a chapter near the top or bottom of a scrolling list moves the list along. */
function scrollNearEdge(e: DragEvent) {
  const box = e.currentTarget.closest<HTMLElement>('.chapters, .shelf, .scroll')
  if (!box) return
  const { top, bottom } = box.getBoundingClientRect()
  const ZONE = 40
  const pull = e.clientY < top + ZONE ? e.clientY - top - ZONE : e.clientY > bottom - ZONE ? e.clientY - bottom + ZONE : 0
  if (pull) box.scrollTop += pull * 0.5
}

/**
 * A list that accepts chapters. Put `data-row={id}` on its rows. While dragging,
 * `before` is the row the chapter would land in front of, or null for the end.
 */
export function useDropList(ids: string[], onDrop: (id: string, before: string | null) => void, axis: 'y' | 'x' = 'y') {
  const [before, setBefore] = useState<string | null | undefined>(undefined)
  const find = (e: DragEvent) => {
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-row]')]
    for (const row of rows) {
      const r = row.getBoundingClientRect()
      const inFront = axis === 'y' ? e.clientY < r.top + r.height / 2 : e.clientY < r.bottom && e.clientX < r.left + r.width / 2
      if (inFront || (axis === 'x' && e.clientY < r.top)) return row.dataset.row!
    }
    return null
  }
  return {
    before,
    /** Class for the row or for the list itself, to draw the line where the chapter will land. */
    mark: (id: string | null) => (before !== undefined && before === id ? 'drop-here' : ''),
    zone: {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes(TYPE)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        scrollNearEdge(e)
        setBefore(find(e))
      },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node)) setBefore(undefined) },
      onDrop: (e: DragEvent) => {
        const id = e.dataTransfer.getData(TYPE)
        if (!id) return
        e.preventDefault()
        e.stopPropagation()
        let target = find(e)
        setBefore(undefined)
        if (target === id) target = ids[ids.indexOf(id) + 1] ?? null // dropped on itself: stays put
        onDrop(id, target)
      },
    },
  }
}
