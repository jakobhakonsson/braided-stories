// The left side while writing: the book in order, what is not in it, and the characters.
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react'
import { bridge } from './api'
import { Badge } from './Badge'
import { OrderMenu } from './OrderMenu'
import { DeleteOption } from './CharacterPicker'
import { useApp } from './context'
import { SelectList } from './SelectAll'
import { Divider, Fold, useOpenOnHold, type ListName, type Lists } from './lists'
import { shorten, useGlance } from './glance'
import { dragSource, scrollBeside, useDropList } from './drag'
import { useSelectable } from './selection'
import { Popover } from './Popover'
import { Icon } from './ui'
import { unplaced, type View } from './views'

type Props = {
  view: View
  current: string | null
  hidden: boolean
  lists: Lists
  /** `aside` opens it in the other pane. */
  open: (view: View, aside: boolean) => void
  /** Click on a chapter: scroll to it if the document on screen contains it, otherwise open it. */
  goTo: (id: string, aside: boolean) => void
}

export function Sidebar({ view, current, hidden, lists, open, goTo }: Props) {
  const { overview, order, byId, places, place, unplace, createChapter, selection } = useApp()
  const selectable = useSelectable()
  const loose = unplaced(overview, order)
  const looseIds = loose.map((c) => c.id)
  // Several chapters of one character look the same without a title, so pointing at those tells how they begin.
  const untitled = useMemo(
    () => overview.chapters.filter((c) => places.get(c.id)?.owner && !places.get(c.id)?.note),
    [overview, places],
  )
  const { firstLine } = useGlance(untitled)
  const book = useDropList(place)
  const shelf = useDropList(unplace)

  const isOpen = (name: ListName) => !lists.folded.includes(name)
  const holdBook = useOpenOnHold('chapters', lists),
    holdShelf = useOpenOnHold('shelf', lists)
  /** The open list above this one, for the line between them. */
  const above = (name: 'shelf' | 'people'): ListName | undefined => {
    if (!isOpen(name)) return
    if (name === 'people' && loose.length && isOpen('shelf')) return 'shelf'
    if (isOpen('chapters')) return 'chapters'
  }

  // One list is active at a time: this one, or the characters below it.
  const reading = view.kind === 'book' || view.kind === 'chapter'
  // In a long book, keep the chapter you are reading visible in the list.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [current, reading, lists.folded])

  const row = (
    id: string,
    n: number | null,
    list: typeof book,
    ids: string[],
    move: (ids: string[], before: string | null) => void,
  ) => {
    const c = byId.get(id)!
    const { label, note, owner } = places.get(id)!
    const begins = owner && !note ? shorten(firstLine(id) ?? '', 160) : ''
    const at = ids.indexOf(id)
    const keys = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
      e.preventDefault()
      if (e.key === 'ArrowUp' && at > 0) move([id], ids[at - 1])
      if (e.key === 'ArrowDown' && at < ids.length - 1) move([id], ids[at + 2] ?? null)
    }
    return (
      <li
        key={id}
        data-row={id}
        className={`row ${list.mark(id)}`}
        {...dragSource(id, selection.dragged)}
        {...selectable(id, ids)}
        onKeyDown={keys}
      >
        <button
          type="button"
          className="main"
          aria-current={reading && id === current}
          title={`${[label, note || begins].filter(Boolean).join(' · ')}\nDrag to move. Ctrl+click or Shift+click to select several. Double-click to open it on its own.`}
          onClick={() => goTo(id, false)}
          onDoubleClick={() => open({ kind: 'chapter', id }, false)}
        >
          {n !== null && <span className="n">{n}</span>}
          <Badge id={c.characterId} />
          <span className="label">
            <b>{owner ?? label}</b>
            {note && <small>{note}</small>}
          </span>
        </button>
        <RowMenu id={id} placed={n !== null} />
      </li>
    )
  }

  return (
    <nav
      className={`sidebar ${isOpen('chapters') ? '' : 'short'}`}
      aria-label="Chapters"
      inert={hidden}
      onDragOver={scrollBeside}
    >
      <div className="heading" {...holdBook}>
        <Fold {...lists} name="chapters" text="In the book" />
        <OrderMenu />
        {isOpen('chapters') ? <SelectList ids={order.chapterIds} /> : <span className="count">{order.chapterIds.length}</span>}
      </div>
      <div
        className="chapters"
        hidden={!isOpen('chapters')}
        data-height="chapters"
        style={lists.style('chapters')}
        data-list
        ref={list}
        {...book.zone}
      >
        <ol className={`list ${book.mark(null)}`} aria-label="Chapters in the book">
          {order.chapterIds.map((id, i) => row(id, i + 1, book, order.chapterIds, place))}
          {!order.chapterIds.length && <li className="hint">Drag chapters here to put them in the book.</li>}
        </ol>
        <div className="new">
          <button type="button" title="New chapter at the end of the book" onClick={() => createChapter({ placed: true })}>
            <Icon name="plus" />
            New chapter
          </button>
          <button type="button" title="Import chapters at the end of the book" onClick={() => bridge.importFiles(true)}>
            <Icon name="import" />
            Import
          </button>
        </div>
      </div>
      {loose.length > 0 && above('shelf') && (
        <Divider {...lists} above="chapters" below="shelf" label="Size of the book and Not in the book" />
      )}
      {/* While it is empty only its heading is there, and a chapter can be dropped on that. */}
      <section
        data-height="shelf"
        style={loose.length ? lists.style('shelf') : undefined}
        data-list
        className={`shelf ${looseIds.length ? '' : `empty ${shelf.mark(null)}`} ${isOpen('shelf') ? '' : 'folded'}`}
        {...shelf.zone}
      >
        {looseIds.length ? (
          <h3 {...holdShelf}>
            <Fold {...lists} name="shelf" text="Not in the book" />
            {isOpen('shelf') ? <SelectList ids={looseIds} /> : <span className="count">{looseIds.length}</span>}
          </h3>
        ) : (
          <h3>
            <span className="fold still">Not in the book</span>
            <span className="hint">Drop here</span>
          </h3>
        )}
        <ul hidden={!isOpen('shelf')} className={`list ${shelf.mark(null)}`} aria-label="Chapters not in the book">
          {looseIds.map((id) => row(id, null, shelf, looseIds, unplace))}
        </ul>
      </section>
      {overview.characters.length > 0 && above('people') && (
        <Divider {...lists} above={above('people')!} below="people" label="Size of POV Characters and the list above" />
      )}
      {overview.characters.length > 0 && (
        <section className={`people ${isOpen('people') ? '' : 'folded'}`} data-height="people" style={lists.style('people')}>
          <h3>
            <Fold {...lists} name="people" text="POV Characters" />
            {!isOpen('people') && <span className="count">{overview.characters.length}</span>}
          </h3>
          <ul className="list" hidden={!isOpen('people')} aria-label="POV Characters">
            {overview.characters.map((c) => (
              <li key={c.id} className="row slim">
                <button
                  type="button"
                  className="main"
                  aria-current={view.kind === 'character' && view.id === c.id}
                  onClick={(e) => open({ kind: 'character', id: c.id }, e.ctrlKey)}
                >
                  <Badge id={c.id} />
                  <span className="label">
                    <b>{c.name}</b>
                  </span>
                  <small>{overview.chapters.filter((x) => x.characterId === c.id).length}</small>
                </button>
                <Popover
                  className="row-menu"
                  buttonClass="icon-button"
                  label={`More for ${c.name}`}
                  button={<Icon name="menu" />}
                >
                  {(close) => <DeleteOption character={c} close={close} />}
                </Popover>
              </li>
            ))}
          </ul>
        </section>
      )}
    </nav>
  )
}

export function RowMenu({ id, placed, writeSummary }: { id: string; placed: boolean; writeSummary?: () => void }) {
  const {
    place,
    unplace,
    deleteChapter,
    openAside,
    joinsOnto,
    join,
    selection: { ids: selected },
  } = useApp()
  const several = selected.length > 1 && selected.includes(id)
  const ids = several ? selected : [id],
    many = several ? `${ids.length} chapters ` : ''
  const onto = several ? null : joinsOnto(id)
  const item = (icon: string, text: string, run: () => void, close: () => void) => (
    <div className="option">
      <button
        type="button"
        className="main"
        onClick={() => {
          close()
          run()
        }}
      >
        <Icon name={icon} />
        <span>{text}</span>
      </button>
    </div>
  )
  return (
    <Popover className="row-menu" buttonClass="icon-button" label="Chapter menu" button={<Icon name="menu" />}>
      {(close) => (
        <>
          {placed
            ? item('minus', many ? `Take ${many}out of the book` : 'Take out of the book', () => unplace(ids), close)
            : item(
                'plus',
                many ? `Add ${many}to the end of the book` : 'Add to the end of the book',
                () => place(ids, null),
                close,
              )}
          {writeSummary && !several && item('pencil', 'Write a summary', writeSummary, close)}
          {item('split', 'Open to the side', () => openAside(id), close)}
          {onto && item('up', `Join onto the end of ${onto}`, () => join(id), close)}
          {item('bin', several ? 'Delete only this one' : 'Delete', () => deleteChapter(id), close)}
        </>
      )}
    </Popover>
  )
}
