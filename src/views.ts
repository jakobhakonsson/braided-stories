// A view is a question asked of the same set of chapters: which ones, in what order?
import type { Chapter, Order, Overview } from './api'
import { noteFrom } from './splitting'

export type View =
  | { kind: 'book' }
  | { kind: 'board' }
  | { kind: 'characters' }
  | { kind: 'character'; id: string }
  | { kind: 'chapter'; id: string }

/** The same lists with one chapter changed: what you typed shows before it is stored. */
export const withChapter =
  (id: string, fields: Partial<Chapter>) =>
  (o: Overview): Overview => ({ ...o, chapters: o.chapters.map((c) => (c.id === id ? { ...c, ...fields } : c)) })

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

export type Place = { label: string; note: string; book: number | null; own: number | null; owner: string | null }
/**
 * What a chapter is called. In the book it carries its character's name, so lists count:
 * "Anna 3". The numbers are worked out here each time and never stored, so they follow
 * every move. What you typed as title is then a note to yourself.
 */
export function places(o: Overview, order: Order) {
  const found = new Map<string, Place>()
  const book = new Map(order.chapterIds.map((id, i) => [id, i + 1]))
  for (const { id, name } of o.characters) {
    chaptersIn({ kind: 'character', id }, o, order).forEach((c, i) =>
      found.set(c.id, {
        label: `${name} ${i + 1}`,
        note: noteFrom(c.title, name),
        book: book.get(c.id) ?? null,
        own: i + 1,
        owner: name,
      }),
    )
  }
  for (const c of [...o.chapters, ...o.bin])
    if (!found.has(c.id)) {
      const owner = [...o.characters, ...o.gone].find((x) => x.id === c.characterId)?.name ?? null // only for those in the bin
      found.set(c.id, {
        label: owner ?? (c.title.trim() || 'Untitled'),
        note: owner ? noteFrom(c.title, owner) : '',
        book: book.get(c.id) ?? null,
        own: null,
        owner,
      })
    }
  return found
}

export function viewName(view: View, o: Overview, order: Order) {
  if (view.kind === 'book') return `Book · ${order.name}`
  if (view.kind === 'characters') return 'POV Characters'
  if (view.kind === 'board') return `Chapter Overview · ${order.name}`
  if (view.kind === 'character') return o.characters.find((c) => c.id === view.id)?.name ?? ''
  return places(o, order).get(view.id)?.label ?? ''
}

/** Is this view still possible? (Its character or chapter may have been deleted.) */
export const exists = (view: View, o: Overview) =>
  view.kind === 'character'
    ? o.characters.some((c) => c.id === view.id)
    : view.kind === 'chapter'
      ? o.chapters.some((c) => c.id === view.id)
      : ['book', 'board', 'characters'].includes(view.kind)
