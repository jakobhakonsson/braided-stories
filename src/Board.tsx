// The outline: every chapter as a card of one line, and a click unfolds what it is about. The book is
// on the left, from top to bottom, and what is not in it on the right.
// The cards are the same rows as in the sidebar and the book, so moving one here moves it everywhere.
import { EmptyPage, FirstChapter } from './EmptyPage'
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { accent } from './colours'
import { bridge, store, type Chapter } from './api'
import { Badge } from './Badge'
import { CharacterPicker } from './CharacterPicker'
import { OrderMenu } from './OrderMenu'
import { RowMenu } from './Sidebar'
import { TitleField } from './ChapterEditor'
import { useApp } from './context'
import { SelectList } from './SelectAll'
import { dragSource, useDropList } from './drag'
import { useGlance } from './glance'
import { useSelectable } from './selection'
import { Icon, IconButton, number, words } from './ui'
import { unplaced, withChapter } from './views'

export function Board({
  current,
  onCurrent,
  open,
}: {
  current: string | null
  onCurrent: (id: string) => void
  open: (id: string, aside: boolean) => void
}) {
  const { act, overview, order, byId, place, unplace, createChapter, filter, setFilter, selection } = useApp()
  const all = unplaced(overview, order)
  const { firstLine, characters } = useGlance(overview.chapters)
  const [unfolded, setUnfolded] = useState<string | null>(null) // one card at a time
  const owners = [
    ...overview.characters.map((c) => ({ id: c.id as string | null, name: c.name })),
    { id: null, name: 'No character' },
  ]
    .map((o) => ({ ...o, count: all.filter((c) => c.characterId === o.id).length }))
    .filter((o) => o.count)
  const on = filter.filter((id) => owners.some((o) => o.id === id)) // someone with nothing left here cannot hide the rest
  const loose = all.filter((c) => !on.length || on.includes(c.characterId)).map((c) => c.id)
  const book = useDropList(place)
  const shelf = useDropList(unplace)

  const choose = (next: (string | null)[]) => {
    setFilter(next)
    const hidden = all.filter((c) => next.length && !next.includes(c.characterId)).map((c) => c.id)
    selection.set(selection.ids.filter((id) => !hidden.includes(id))) // what you cannot see must not move along
  }
  // A chapter that arrives here stays in sight: its character joins the filter.
  const before = useRef(all)
  useEffect(() => {
    const came = all.filter((c) => !before.current.some((b) => b.id === c.id)).map((c) => c.characterId)
    before.current = all
    if (on.length && came.some((id) => !on.includes(id))) setFilter([...new Set([...on, ...came])])
  }, [all.map((c) => c.id).join()])

  const totals = (ids: string[]) => {
    const letters = characters(ids)
    return [
      `${number(ids.length)} ${ids.length === 1 ? 'chapter' : 'chapters'}`,
      words(ids.reduce((n, id) => n + byId.get(id)!.words, 0)),
      letters !== undefined && `${number(letters)} characters with spaces`, // "characters" alone reads as people
    ]
      .filter(Boolean)
      .join(' · ')
  }

  // Each column scrolls by itself, so a card can go from the end of one to the start of the other.
  const column = (name: string, ids: string[], list: typeof book, inBook: boolean) => (
    <section className="column" aria-label={name} data-list {...list.zone}>
      <header>
        <h2>
          {name}
          {inBook && <OrderMenu />}
          {inBook && ids.length > 0 && <small className="totals">{totals(ids)}</small>}
          <SelectList ids={ids} filtered={!inBook && on.length > 0} />
          {!inBook && (
            <button
              type="button"
              className="import"
              title="Import chapters, without putting them in the book yet"
              onClick={() => bridge.importFiles(false)}
            >
              <Icon name="import" />
              Import
            </button>
          )}
        </h2>
      </header>
      {!inBook && owners.length > 1 && (
        <div className="filter" role="group" aria-label="Show only the chapters of">
          <button type="button" aria-pressed={!on.length} onClick={() => choose([])}>
            All
          </button>
          {owners.map((o) => (
            <button
              key={o.id}
              type="button"
              style={accent(overview.characters.find((c) => c.id === o.id)?.colour)}
              aria-pressed={on.includes(o.id)}
              title={o.name}
              aria-label={`${o.name}, ${o.count}`}
              onClick={() => choose(on.includes(o.id) ? on.filter((id) => id !== o.id) : [...on, o.id])}
            >
              <span>{o.name}</span>
              <small>{o.count}</small>
            </button>
          ))}
        </div>
      )}
      <ul className={`cards ${list.mark(null) && 'drop-last'}`}>
        {ids.map((id, i) => (
          <Card
            key={id}
            chapter={byId.get(id)!}
            firstLine={firstLine(id)}
            list={ids}
            n={inBook ? i + 1 : null}
            mark={list.mark(id)}
            current={id === current}
            reachable={ids.includes(current ?? '') ? id === current : i === 0}
            unfolded={id === unfolded}
            unfold={setUnfolded}
            onCurrent={onCurrent}
            open={open}
          />
        ))}
        {!ids.length && (
          <li className="hint">
            {inBook
              ? 'Drag chapters here to put them in the book.'
              : 'Drag a chapter here to take it out of the book. Its text is kept.'}
          </li>
        )}
        <li className="new-card">
          <button
            type="button"
            onClick={() => createChapter({ placed: inBook, characterId: !inBook && on.length === 1 ? on[0] : undefined })}
          >
            <Icon name="plus" />
            New chapter
          </button>
        </li>
      </ul>
    </section>
  )
  // A new project has one blank chapter. There is nothing to put in order until that has something in it.
  const [only] = overview.chapters
  const blank = overview.chapters.length === 1 && !only.title && !only.words && !only.synopsis && !only.characterId
  if (blank || !only)
    return (
      <EmptyPage
        page="outline"
        title="Ready to get started?"
        text="Click to start writing from scratch, or import a document you have already written."
      >
        <FirstChapter
          write={() => void act(async () => open(blank ? only.id : await store.createChapter({ orderId: order.id }), false))}
        />
      </EmptyPage>
    )
  return (
    <div className="board">
      {column('In the book', order.chapterIds, book, true)}
      {column('Not in the book', loose, shelf, false)}
    </div>
  )
}

function Card({
  chapter,
  firstLine,
  list,
  n,
  mark,
  current,
  reachable,
  unfolded,
  unfold,
  onCurrent,
  open,
}: {
  chapter: Chapter
  /** Not there yet while it is being read. */
  firstLine: string | undefined
  list: string[]
  n: number | null
  mark: string
  current: boolean
  /** Tab goes to one card of each list; from there on the arrow keys do. */
  reachable: boolean
  unfolded: boolean
  unfold: (id: string | null) => void
  onCurrent: (id: string) => void
  open: (id: string, aside: boolean) => void
}) {
  const { overview, act, keep, places, selection } = useApp()
  const selectable = useSelectable()
  const { label, note, owner } = places.get(chapter.id)!
  const synopsis = useRef<HTMLTextAreaElement>(null)
  const [typing, setTyping] = useState(false) // a card you are typing in must not start a drag when you select text
  const [text, setText] = useState(chapter.synopsis)
  // The field for the summary is there when it has text, or while you write one.
  const [writing, setWriting] = useState(false)
  useEffect(() => {
    if (!unfolded) setWriting(false)
    else if (writing) synopsis.current?.focus()
  }, [unfolded, writing])
  useEffect(() => {
    if (!typing) setText(chapter.synopsis)
  }, [chapter.synopsis, typing])
  // A card can be picked up anywhere, also by its text. Browsers never start a drag in a text field, so
  // the mouse passes through the fields (see styles.css) until a click on one puts the cursor there.
  const click = (e: MouseEvent<HTMLElement>) => {
    if (e.ctrlKey || e.shiftKey || (e.target as Element).closest('button, textarea, input, .popover')) return
    const field = [...e.currentTarget.querySelectorAll('textarea')].find((t) => {
      const r = t.getBoundingClientRect()
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
    })
    if (!field) {
      e.currentTarget.focus()
      return unfold(unfolded ? null : chapter.id)
    }
    field.focus()
    const at = document.caretPositionFromPoint?.(e.clientX, e.clientY)
    if (at?.offsetNode === field) field.setSelectionRange(at.offset, at.offset)
  }
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const card = e.currentTarget
    if ((e.target as Element).closest('.popover')) return
    if (e.key === 'Escape' && unfolded) {
      unfold(null)
      card.focus()
    } else if (e.target !== card || e.ctrlKey || e.altKey || e.shiftKey) return
    else if (e.key === 'Enter' || e.key === ' ') unfold(unfolded ? null : chapter.id)
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const next = e.key === 'ArrowUp' ? card.previousElementSibling : card.nextElementSibling
      if (next instanceof HTMLElement && next.dataset.card) {
        unfold(next.dataset.card)
        next.focus()
      }
    } else return
    e.preventDefault()
  }
  // Once it is as large as it gets, all of it should be in view.
  const card = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (unfolded) card.current?.scrollIntoView({ block: 'nearest' })
  }, [unfolded])
  const colour = overview.characters.find((c) => c.id === chapter.characterId)?.colour
  return (
    <li
      ref={card}
      data-row={chapter.id}
      data-card={chapter.id}
      className={`card ${unfolded ? 'unfolded' : ''} ${mark}`}
      aria-current={current}
      aria-expanded={unfolded}
      tabIndex={reachable ? 0 : -1}
      style={accent(colour)}
      {...dragSource(chapter.id, selection.dragged)}
      {...selectable(chapter.id, list)}
      draggable={!typing}
      onClick={click}
      onKeyDown={keys}
      onFocus={(e) => {
        setTyping(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)
        onCurrent(chapter.id)
      }}
      onBlur={() => setTyping(false)}
    >
      <header>
        {n !== null && <span className="n">{n}</span>}
        <Badge id={chapter.characterId} />
        {unfolded ? (
          <>
            <CharacterPicker
              value={chapter.characterId}
              onChange={(characterId) => void act(() => store.updateChapter(chapter.id, { characterId }))}
            />
            <TitleField chapter={chapter} onEnter={() => (synopsis.current ?? card.current)?.focus()} />
          </>
        ) : (
          <>
            <b className="chip">{owner ?? label}</b>
            <span className="note">{note}</span>
          </>
        )}
        <span className="tools">
          <IconButton
            icon="open"
            label={`Open ${label} (Ctrl+click: to the side)`}
            onClick={(e) => open(chapter.id, !!e?.ctrlKey)}
          />
          <RowMenu
            id={chapter.id}
            placed={n !== null}
            writeSummary={
              text
                ? undefined
                : () => {
                    unfold(chapter.id)
                    setWriting(true)
                  }
            }
          />
        </span>
        <small title={words(chapter.words)}>{number(chapter.words)}</small>
      </header>
      {unfolded && (
        <div className="summary">
          {(text || writing) && (
            <textarea
              ref={synopsis}
              className="synopsis"
              rows={1}
              onFocus={() => setWriting(true)}
              onBlur={() => setWriting(false)}
              value={text}
              placeholder="What happens here?"
              aria-label={`Summary of ${label}`}
              onChange={(e) => {
                setText(e.target.value)
                const synopsis = e.target.value
                keep(
                  `summary ${chapter.id}`,
                  () => store.updateChapter(chapter.id, { synopsis }),
                  withChapter(chapter.id, { synopsis }),
                )
              }}
            />
          )}
          {/* Until there is a summary: how the chapter begins. That is never saved as if you wrote it. */}
          {!text && <p>{firstLine}</p>}
        </div>
      )}
    </li>
  )
}
