// Keeps track of a proofreader's suggestions in the whole book: which fit, which no longer do, and which
// is selected. The chapters on screen draw their own (suggestions.ts); this also looks at the others.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { store, type Overview } from './api'
import type { Suggesting } from './context'
import { load, openEditors } from './hub'
import { acceptHere, acceptIn, drawSuggestions, placeIn, setPlacesListener } from './suggestions'
import type { Placed } from './proofreading'

type Tools = {
  overview: Overview
  /** All chapters, in the order of the book. */
  order: string[]
  shownAtStart: boolean
  keepShown: (shown: boolean) => void
  act: (work: () => Promise<unknown>) => Promise<void>
  toast: (text: string) => void
  undoable: (text: string, undo: () => Promise<unknown>, key?: boolean) => void
  /** Scrolls to a place in a chapter. */
  goTo: (placed: Placed) => void
  /** Changes stored texts while nobody can type in them, and shows the result. */
  replace: <T>(ids: string[], work: () => Promise<T>) => Promise<T>
}

export function useSuggestions({
  overview,
  order,
  shownAtStart,
  keepShown,
  act,
  toast,
  undoable,
  goTo,
  replace,
}: Tools): Suggesting {
  const [active, setActive] = useState<string | null>(null)
  const [shown, setShownState] = useState(shownAtStart)
  const [placed, setPlaced] = useState<Map<string, Placed[]>>(new Map())
  const [edits, setEdits] = useState(0)
  const alive = useMemo(() => new Set(overview.chapters.map((c) => c.id)), [overview.chapters])
  const list = useMemo(() => overview.suggestions.filter((s) => alive.has(s.chapterId)), [overview.suggestions, alive])
  const known = useRef(new Map<string, string>()) // chapter id -> what it was worked out from
  const listKey = JSON.stringify(list.map((s) => [s.id, s.chapterId, s.decided]))

  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    setPlacesListener((id) => {
      clearTimeout(timers.get(id))
      timers.set(
        id,
        setTimeout(() => {
          known.current.delete(id)
          setEdits((n) => n + 1)
        }, 250),
      )
    })
    return () => setPlacesListener(() => {})
  }, [])
  useEffect(() => {
    void drawSuggestions(openEditors, list, active, shown)
  }, [listKey, active, shown])

  const times = overview.chapters.map((c) => `${c.id}${c.updatedAt}`).join()
  useEffect(() => {
    let old = false
    void (async () => {
      const next = new Map<string, Placed[]>()
      const undone: string[] = []
      for (const id of new Set(list.map((s) => s.chapterId))) {
        const mine = list.filter((s) => s.chapterId === id)
        const from = JSON.stringify([overview.chapters.find((c) => c.id === id)!.updatedAt, mine.map((s) => [s.id, s.decided])])
        const same = known.current.get(id) === from && placed.get(id)
        next.set(id, same || (await placeIn(await load(id), mine)))
        if (old) return
        known.current.set(id, from)
        for (const p of next.get(id)!) if (p.state === 'open' && p.suggestion.decided) undone.push(p.suggestion.id)
      }
      setPlaced(next)
      if (undone.length) void act(() => store.decide(undone, null)) // taken back with Ctrl+Z, so it is a question again
    })()
    return () => {
      old = true
    }
  }, [listKey, times, edits])

  const inOrder = order.flatMap((id) => placed.get(id) ?? []).filter((p) => list.some((s) => s.id === p.suggestion.id))
  const open = inOrder.filter((p) => p.state === 'open')
  const lost = inOrder.filter((p) => p.state === 'lost' && !p.suggestion.decided)
  const count = (n: number) => (n === 1 ? 'the suggestion' : `${n} suggestions`)

  const select = (p: Placed | undefined) => {
    setActive(p?.suggestion.id ?? null)
    if (p) goTo(p)
  }
  /** The one after these, for when they are dealt with. */
  const following = (ids: string[]) => {
    const last = Math.max(...ids.map((id) => open.findIndex((p) => p.suggestion.id === id)))
    const rest = open.filter((p) => !ids.includes(p.suggestion.id))
    return open.slice(last + 1).find((p) => rest.includes(p)) ?? rest[0]
  }

  return {
    open,
    lost,
    active,
    setActive,
    shown,
    setShown: (next) => {
      setShownState(next)
      keepShown(next)
    },
    step: (direction) => {
      const at = open.findIndex((p) => p.suggestion.id === active)
      select(open[at < 0 ? (direction > 0 ? 0 : open.length - 1) : (at + direction + open.length) % open.length])
    },
    accept: (id, editor: Editor) => {
      const next = following([id])
      if (!acceptHere(editor, id)) return toast('That did not fit any more')
      editor.view.focus()
      select(next)
      void act(() => store.decide([id], 'accepted'))
    },
    reject: (ids) => {
      const next = following(ids)
      const wasActive = active !== null && ids.includes(active)
      void act(async () => {
        await store.decide(ids, 'rejected')
        undoable(`Rejected ${count(ids.length)}`, () => store.decide(ids, null), true)
      })
      if (wasActive) select(ids.length === 1 ? next : undefined)
    },
    acceptMany: (ids) =>
      void act(async () => {
        const wanted = new Set(ids)
        const chapters = order.filter((c) => list.some((s) => s.chapterId === c && wanted.has(s.id)))
        let done: string[] = []
        const before = await replace(chapters, async () => {
          const results = []
          for (const id of chapters) {
            const found = await acceptIn(
              await store.content(id),
              list.filter((s) => s.chapterId === id),
              wanted,
            )
            results.push({ id, content: found.content })
            done = [...done, ...found.ids]
          }
          return store.acceptIn(results, done)
        })
        setActive(null)
        const left = ids.length - done.length
        undoable(
          `Accepted ${count(done.length)}${left ? `. ${left} ${left === 1 ? 'was' : 'were'} about the same words as another` : ''}`,
          () => replace(chapters, () => store.undoAccept(before)),
          true,
        )
      }),
  }
}
