// A view is a question asked of the same set of chapters: which ones, in what order?
import type { Chapter, Order, Overview } from './api'

export type View = { kind: 'book' } | { kind: 'board' } | { kind: 'characters' } | { kind: 'character'; id: string } | { kind: 'chapter'; id: string }

export const unplaced = (o: Overview, order: Order) => o.chapters.filter((c) => !order.chapterIds.includes(c.id))

/** A character's chapters follow the book's order; the ones not in the book come last. */
export function chaptersIn(view: View, o: Overview, order: Order): Chapter[] {
  const byId = new Map(o.chapters.map((c) => [c.id, c]))
  const placed = order.chapterIds.map((id) => byId.get(id)!)
  if (view.kind === 'book' || view.kind === 'board') return placed
  if (view.kind === 'characters') return []
  if (view.kind === 'character') return [...placed, ...unplaced(o, order)].filter((c) => c.characterId === view.id)
  return byId.has(view.id) ? [byId.get(view.id)!] : []
}

export function viewName(view: View, o: Overview, order: Order) {
  if (view.kind === 'book') return `Book · ${order.name}`
  if (view.kind === 'characters') return 'Characters'
  if (view.kind === 'board') return `Corkboard · ${order.name}`
  if (view.kind === 'character') return o.characters.find((c) => c.id === view.id)?.name ?? ''
  return o.chapters.find((c) => c.id === view.id)?.title.trim() || 'Untitled'
}

/** Is this view still possible? (Its character or chapter may have been deleted.) */
export const exists = (view: View, o: Overview) =>
  view.kind === 'character' ? o.characters.some((c) => c.id === view.id) : view.kind === 'chapter' ? o.chapters.some((c) => c.id === view.id) : ['book', 'board', 'characters'].includes(view.kind)
