// What you can see of a chapter without opening it: how it begins, shown where you have not
// written anything about it yourself, and how long it is in characters.
import { useEffect, useState } from 'react'
import { store, type Chapter } from './api'

type Glance = { line: string; characters: number }
/** And when each was read. Kept here, so nothing flickers when you come back to a view. */
const known = new Map<string, Glance & { at: number }>()

/** At most this many letters, cut after a whole word, with "…" when there was more. */
export const shorten = (text: string, most: number) =>
  text.length <= most
    ? text
    : text
        .slice(0, most)
        .replace(/\s+\S*$/, '')
        .replace(/[\s,;:.–—-]+$/, '') + '…'

/** Only the chapters that changed since the last time are read again. */
export function useGlance(chapters: Chapter[]) {
  const [, redraw] = useState(0)
  useEffect(() => {
    let gone = false
    const stale = chapters.filter((c) => known.get(c.id)?.at !== c.updatedAt)
    if (!stale.length) return
    const read = async () => {
      const found = await store.glance(stale.map((c) => c.id))
      for (const c of stale) known.set(c.id, { ...(found[c.id] ?? { line: '', characters: 0 }), at: c.updatedAt })
      if (!gone) redraw((n) => n + 1)
    }
    read().catch((error) => console.error('First lines:', error)) // everything works without them
    return () => {
      gone = true
    }
  }, [chapters])
  return {
    /** Undefined until it has been read. */
    firstLine: (id: string) => {
      const line = known.get(id)?.line
      return line === '' ? 'Nothing written yet' : line
    },
    /** Of all of these together; undefined until every one has been read. */
    characters: (ids: string[]) =>
      ids.every((id) => known.has(id)) ? ids.reduce((n, id) => n + known.get(id)!.characters, 0) : undefined,
  }
}
