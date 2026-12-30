import { createContext, useContext } from 'react'
import type { Editor } from '@tiptap/react'
import type { Chapter, Order, Overview } from './api'
import type { Place } from './views'

export type Commenting = {
  active: string | null
  setActive: (id: string | null) => void
  /** A comment being written that is not stored yet. */
  draft: { id: string; editor: Editor } | null
  setDraft: (draft: Commenting['draft']) => void
  showResolved: boolean
}

export type App = {
  commenting: Commenting
  overview: Overview
  /** The book order being looked at. */
  order: Order
  byId: Map<string, Chapter>
  /** What each chapter is called, and where it is. */
  places: Map<string, Place>
  /** Do something to the store, then reload the lists. Failures are shown, never swallowed. */
  act: (work: () => Promise<unknown>) => Promise<void>
  chooseOrder: (id: string) => void
  /** What the rows of the chart in the Characters tab stand for. */
  chartBy: 'character' | 'book'
  setChartBy: (by: 'character' | 'book') => void
  toast: (text: string, undo?: () => void) => void
  /** Put a chapter in the book before another (null = last), or take it out. Both can be undone. */
  place: (id: string, before: string | null) => void
  unplace: (id: string, before?: string | null) => void
  createChapter: (options: { characterId?: string | null; placed: boolean; afterId?: string | null }) => void
  /** Show where a long chapter could be cut, if it has lines like "Chapter 1". */
  suggestSplit: (id: string) => void
  deleteChapter: (id: string) => void
}
export const AppContext = createContext<App>(null as any)
export const useApp = () => useContext(AppContext)
