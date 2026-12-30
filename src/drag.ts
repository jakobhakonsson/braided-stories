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
    document.body.classList.add('dragging')
    window.addEventListener('dragend', () => document.body.classList.remove('dragging'), { once: true })
  },
})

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
