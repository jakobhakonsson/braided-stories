// What every part of the screen may use, and ask for, without knowing about the others. App.tsx fills
// it in; `const { act } = useApp()` gets it. React calls this a context.
import { createContext, useContext } from 'react'
import type { Editor } from '@tiptap/react'
import type { Chapter, Order, Overview } from './api'
import type { Placed } from './proofreading'
import type { Selection } from './selection'
import type { Place } from './views'

export type ChartSort = 'custom' | 'first'

export type Commenting = {
  active: string | null
  setActive: (id: string | null) => void
  /** A comment being written that is not stored yet. */
  draft: { id: string; editor: Editor } | null
  setDraft: (draft: Commenting['draft']) => void
  /** False while all comments are hidden. */
  shown: boolean
  showResolved: boolean
  /** Starts a comment on the selected text. */
  add: () => void
}

/** What a proofreader suggests, see suggestions.ts. */
export type Suggesting = {
  /** Those that can be put in, in the order of the book. */
  open: Placed[]
  /** Those about words you have changed yourself. */
  lost: Placed[]
  active: string | null
  setActive: (id: string | null) => void
  shown: boolean
  setShown: (shown: boolean) => void
  /** Selects the next or the previous one, and shows it. */
  step: (direction: 1 | -1) => void
  accept: (id: string, editor: Editor) => void
  reject: (ids: string[]) => void
  /** Many at once, also in chapters that are not open. */
  acceptMany: (ids: string[]) => void
}

export type ChartHandle = {
  /** The zoom at which all of it is in view. */
  fit: () => number
  /** Before a change of zoom: this point stays where it is. Without one, the middle does; null goes to the start. */
  hold: (point?: { x: number; y: number } | null) => void
}

export type App = {
  commenting: Commenting
  suggesting: Suggesting
  /** Which explanations (Info.tsx) have opened by themselves already. */
  explained: string[]
  setExplained: (id: string) => void
  overview: Overview
  /** The book order being looked at. */
  order: Order
  byId: Map<string, Chapter>
  /** What each chapter is called, and where it is. */
  places: Map<string, Place>
  /** Do something to the store, then reload the lists. Failures are shown, never swallowed. */
  act: (work: () => Promise<unknown>) => Promise<void>
  /** For what you type outside the text: `change` shows it at once, `work` stores it, and is repeated until that worked. */
  keep: (key: string, work: () => Promise<unknown>, change: (overview: Overview) => Overview) => void
  refresh: () => Promise<void>
  chooseOrder: (id: string) => void
  /** What the rows of the chart in the Characters tab stand for. */
  chartBy: 'character' | 'book'
  setChartBy: (by: 'character' | 'book') => void
  /** By book order: whether a line leads from each chapter to the next one in the book. */
  chartSteps: boolean
  setChartSteps: (shown: boolean) => void
  /** From left to right in the chart by book order. It changes the order nowhere else. */
  chartSort: ChartSort
  setChartSort: (sort: ChartSort) => void
  /** The order you dragged the characters into. Who is not in it, such as someone new, comes last. */
  chartOrder: string[]
  setChartOrder: (ids: string[]) => void
  chartZoom: number
  setChartZoom: (zoom: number) => void
  /** Set by the chart while it is on screen. */
  chart: { current: ChartHandle | null }
  toast: (text: string, undo?: () => void) => void
  /** Says what was done, with a button to take it back; with `key`, Ctrl+Z does so too. */
  undoable: (text: string, undo: () => Promise<unknown>, key?: boolean) => void
  /** Put chapters in the book before another (null = last), or take them out. Together they keep their order. Both can be undone. */
  place: (ids: string[], before: string | null) => void
  unplace: (ids: string[], before?: string | null) => void
  selection: Selection
  /** The characters shown on the right of the outline; empty is everyone. */
  filter: (string | null)[]
  setFilter: (filter: (string | null)[]) => void
  /** Opens a chapter in the other pane. */
  openAside: (id: string) => void
  /** The name of the same character's chapter before this one, if there is one, and adding this one to its end. */
  joinsOnto: (id: string) => string | null
  join: (id: string) => void
  createChapter: (options: { characterId?: string | null; placed: boolean; afterId?: string | null }) => void
  /** Show where a long chapter could be cut, if it has lines like "Chapter 1". */
  suggestSplit: (id: string) => void
  /** Starts a new chapter at the cursor. */
  splitHere: (editor: Editor) => void
  deleteChapter: (id: string) => void
  /** Asks first. */
  deleteCharacter: (id: string) => void
}
export const AppContext = createContext<App>(null as any)
export const useApp = () => useContext(AppContext)
