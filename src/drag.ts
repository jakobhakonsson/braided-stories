// Dragging a chapter. The same payload is used everywhere, so anything that can
// be picked up can be dropped on any list.
import { useState, type DragEvent } from 'react'

const TYPE = 'application/x-braid-chapter'

/** `pick` says which chapters go along: all that are selected, or just this one. */
export const dragSource = (id: string, pick = (id: string) => [id]) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    e.stopPropagation()
    const ids = pick(id)
    e.dataTransfer.setData(TYPE, JSON.stringify(ids))
    if (ids.length > 1) {
      const label = Object.assign(document.createElement('div'), {
        className: 'drag-count',
        textContent: `${ids.length} chapters`,
      })
      document.body.append(label)
      e.dataTransfer.setDragImage(label, -12, -8)
      setTimeout(() => label.remove())
    }
    e.dataTransfer.effectAllowed = 'move'
    // A moment later: changing the layout while a drag is starting can cancel it.
    const timer = setTimeout(() => document.body.classList.add('dragging'))
    window.addEventListener(
      'dragend',
      () => {
        clearTimeout(timer)
        document.body.classList.remove('dragging')
      },
      { once: true },
    )
  },
})

/** Holding a chapter near the top or bottom of a scrolling list moves the list along. */
function scrollNearEdge(e: DragEvent, box = e.currentTarget.closest<HTMLElement>('.chapters, .shelf, .column, .scroll')) {
  if (box?.matches('.column') && getComputedStyle(box).overflowY === 'visible') box = box.closest<HTMLElement>('.scroll') // stacked in a narrow pane
  if (!box) return
  const { top, bottom } = box.getBoundingClientRect()
  const ZONE = 40
  const pull = e.clientY < top + ZONE ? e.clientY - top - ZONE : e.clientY > bottom - ZONE ? e.clientY - bottom + ZONE : 0
  if (pull) box.scrollTop += Math.max(-ZONE, Math.min(ZONE, pull)) * 0.5
}

/** In the sidebar the pointer easily ends up past the edge, on a heading or the list below. That keeps scrolling. */
export function scrollBeside(e: DragEvent) {
  if (!e.dataTransfer.types.includes(TYPE)) return
  const far = (box: HTMLElement) => {
    const { top, bottom } = box.getBoundingClientRect()
    return Math.max(top - e.clientY, e.clientY - bottom)
  }
  const boxes = [...e.currentTarget.querySelectorAll<HTMLElement>('.chapters, .shelf:not(.empty)')].filter((b) => b.offsetHeight)
  const nearest = boxes.sort((a, b) => far(a) - far(b))[0]
  if (nearest) scrollNearEdge(e, nearest)
}

/**
 * A list that accepts chapters. Put `data-row={id}` on its rows. While dragging,
 * `before` is the row the chapter would land in front of, or null for the end.
 */
export function useDropList(onDrop: (ids: string[], before: string | null) => void) {
  const [before, setBefore] = useState<string | null | undefined>(undefined)
  const find = (e: DragEvent) => {
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-row]')]
    for (const row of rows) {
      const r = row.getBoundingClientRect()
      if (e.clientY < r.top + r.height / 2) return row.dataset.row!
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
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node)) setBefore(undefined)
      },
      onDrop: (e: DragEvent) => {
        const ids = e.dataTransfer.getData(TYPE)
        if (!ids) return
        e.preventDefault()
        e.stopPropagation()
        const target = find(e)
        setBefore(undefined)
        onDrop(JSON.parse(ids), target)
      },
    },
  }
}
