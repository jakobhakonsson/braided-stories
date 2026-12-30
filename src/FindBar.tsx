// Ctrl+F. It searches the text of every chapter on the page, also those that are not loaded yet.
import { useEffect, useRef, useState } from 'react'
import { findMatches, refreshFind, schema, setQuery } from './editing'
import { editorFor, load } from './hub'
import { IconButton } from './ui'

type Match = { chapterId: string; index: number }

/** Searches every chapter in the current view, including ones not scrolled to yet. */
export function FindBar({
  chapterIds,
  pane,
  reveal,
  onClose,
}: {
  chapterIds: string[]
  pane: () => HTMLElement | null | undefined
  reveal: (id: string) => void
  onClose: () => void
}) {
  const [query, setText] = useState('')
  const [matches, setMatches] = useState<Match[]>([])
  const [at, setAt] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const run = useRef(0)
  const key = chapterIds.join()

  const repaint = () =>
    chapterIds.forEach((id) => {
      const e = editorFor(id, pane())
      e?.view.dispatch(e.state.tr.setMeta(refreshFind, true))
    })

  async function search() {
    const mine = ++run.current
    const docs = await Promise.all(chapterIds.map(async (id) => [id, schema.nodeFromJSON(await load(id))] as const))
    if (mine !== run.current) return null
    const found = docs.flatMap(([chapterId, doc]) => findMatches(doc).map((_m, index) => ({ chapterId, index })))
    setMatches(found)
    return found
  }

  useEffect(() => {
    setQuery(query)
    repaint()
    setAt(-1)
    const timer = setTimeout(() => void search(), 120)
    return () => clearTimeout(timer)
  }, [query, key])
  useEffect(
    () => () => {
      setQuery('')
      repaint()
    },
    [key],
  )

  async function go(step: number) {
    const found = await search() // the text may have changed since the last look
    if (!found?.length) return
    const next = at < 0 ? (step > 0 ? 0 : found.length - 1) : (at + step + found.length) % found.length
    setAt(next)
    const { chapterId, index } = found[next]
    if (!editorFor(chapterId, pane())) reveal(chapterId)
    for (let tries = 0; !editorFor(chapterId, pane()) && tries < 60; tries++) await new Promise((r) => setTimeout(r, 25))
    const editor = editorFor(chapterId, pane())
    const match = editor && findMatches(editor.state.doc)[index]
    if (!editor || !match) return
    editor.commands.setTextSelection(match)
    const node = editor.view.domAtPos(match.from).node
    ;(node instanceof Element ? node : node.parentElement)?.scrollIntoView({ block: 'center' })
  }

  return (
    <form
      className="find"
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        void go(1)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
        if (e.key === 'Enter' && e.shiftKey) {
          e.preventDefault()
          void go(-1)
        }
      }}
    >
      <input
        ref={input}
        autoFocus
        value={query}
        onChange={(e) => setText(e.target.value)}
        placeholder="Find"
        aria-label="Find"
        spellCheck={false}
      />
      <span className="count">{query && (matches.length ? `${at < 0 ? '' : `${at + 1} of `}${matches.length}` : 'None')}</span>
      <IconButton icon="up" label="Previous (Shift+Enter)" onClick={() => void go(-1)} disabled={!matches.length} />
      <IconButton icon="down" label="Next (Enter)" onClick={() => void go(1)} disabled={!matches.length} />
      <IconButton icon="close" label="Close (Esc)" onClick={onClose} />
    </form>
  )
}
