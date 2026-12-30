import { createContext, useContext } from 'react'
import type { Overview } from './api'

export type App = {
  overview: Overview
  /** Do something to the store, then reload the lists. Failures are shown, never swallowed. */
  act: (work: () => Promise<unknown>) => Promise<void>
  toast: (text: string, undo?: () => void) => void
}
export const AppContext = createContext<App>(null as any)
export const useApp = () => useContext(AppContext)
