import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { bridge, store } from './api'
import { Badge } from './Badge'
import { NameForm } from './CharacterPicker'
import { useApp } from './context'
import { dragSource, useDropList } from './drag'
import { Popover } from './Popover'
import { Icon, IconButton } from './ui'
import { unplaced, type View } from './views'

type Props = {
  view: View
  current: string | null
  hidden: boolean
  /** `aside` opens it in the other pane. */
  open: (view: View, aside: boolean) => void
  /** Click on a chapter: scroll to it if the document on screen contains it, otherwise open it. */
  goTo: (id: string, aside: boolean) => void
  chooseOrder: (id: string) => void
  project: string
}

export function Sidebar({ view, current, hidden, open, goTo, chooseOrder, project }: Props) {
  const { overview, order, byId, places, place, unplace, createChapter } = useApp()
  const loose = unplaced(overview, order)
  const looseIds = loose.map((c) => c.id)
  const book = useDropList(order.chapterIds, place)
  const shelf = useDropList(looseIds, unplace)

  // One list is active at a time: this one, or the characters below it.
  const reading = view.kind === 'book' || view.kind === 'chapter'
  // In a long book, keep the chapter you are reading visible in the list.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' }) }, [current, reading])

  const row = (id: string, n: number | null, list: typeof book, ids: string[], move: (id: string, before: string | null) => void) => {
    const c = byId.get(id)!
    const { label, note } = places.get(id)!
    const at = ids.indexOf(id)
    const keys = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
      e.preventDefault()
      if (e.key === 'ArrowUp' && at > 0) move(id, ids[at - 1])
      if (e.key === 'ArrowDown' && at < ids.length - 1) move(id, ids[at + 2] ?? null)
    }
    return (
      <li key={id} data-row={id} className={`row ${list.mark(id)}`} {...dragSource(id)} onKeyDown={keys}>
        <button type="button" className="main" aria-current={reading && id === current} title={`${[label, note].filter(Boolean).join(' · ')}\nDrag to move. Double-click to open it on its own.`}
          onClick={(e) => goTo(id, e.ctrlKey)} onDoubleClick={() => open({ kind: 'chapter', id }, false)}>
          {n !== null && <span className="n">{n}</span>}
          <Badge id={c.characterId} />
          <span className="label"><b>{label}</b>{note && <small>{note}</small>}</span>
        </button>
        <RowMenu id={id} placed={n !== null} />
      </li>
    )
  }

  return (
    <nav className="sidebar" aria-label="Chapters" inert={hidden}>
      <button type="button" className="to-projects" title="All projects (Ctrl+Shift+P)" onClick={() => bridge.showProjects()}><Icon name="back" /><span>{project}</span></button>
      <div className="heading tabs">
        <button type="button" className="main" aria-current={view.kind === 'book'} onClick={(e) => open({ kind: 'book' }, e.ctrlKey)}>Book</button>
        <button type="button" className="main" aria-current={view.kind === 'board'} onClick={(e) => open({ kind: 'board' }, e.ctrlKey)}>Outline</button>
        <button type="button" className="main" aria-current={view.kind === 'characters' || view.kind === 'character'} onClick={(e) => open({ kind: 'characters' }, e.ctrlKey)}>Characters</button>
      </div>
      <div className="heading">
        <OrderMenu choose={chooseOrder} />
      </div>
      <div className="chapters" ref={list} {...book.zone}>
        <ol className={`list ${book.mark(null)}`} aria-label="Chapters in the book">
          {order.chapterIds.map((id, i) => row(id, i + 1, book, order.chapterIds, place))}
          {!order.chapterIds.length && <li className="hint">Drag chapters here to put them in the book.</li>}
        </ol>
        <button type="button" className="new" title="New chapter at the end of the book" onClick={() => createChapter({ placed: true })}><Icon name="plus" />New chapter</button>
      </div>
      {/* Takes no space while empty, but opens up as a place to drop a chapter during a drag. */}
      <section className={`shelf ${looseIds.length ? '' : 'empty'}`} {...shelf.zone}>
        <h3>Not in the book</h3>
        <ul className={`list ${shelf.mark(null)}`} aria-label="Chapters not in the book">
          {looseIds.map((id) => row(id, null, shelf, looseIds, unplace))}
          {!looseIds.length && <li className="hint">Drop a chapter here to take it out.</li>}
        </ul>
      </section>
      {overview.characters.length > 0 && <section className="people">
        <h3>Characters</h3>
        <ul className="list" aria-label="Characters">
          {overview.characters.map((c) => (
            <li key={c.id} className="row slim">
              <button type="button" className="main" aria-current={view.kind === 'character' && view.id === c.id} onClick={(e) => open({ kind: 'character', id: c.id }, e.ctrlKey)}>
                <Badge id={c.id} /><span className="label"><b>{c.name}</b></span>
                <small>{overview.chapters.filter((x) => x.characterId === c.id).length}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>}
    </nav>
  )
}

function RowMenu({ id, placed }: { id: string; placed: boolean }) {
  const { place, unplace, deleteChapter } = useApp()
  const item = (icon: string, text: string, run: () => void, close: () => void) => (
    <div className="option"><button type="button" className="main" onClick={() => { close(); run() }}><Icon name={icon} /><span>{text}</span></button></div>
  )
  return (
    <Popover className="row-menu" buttonClass="icon-button" label="Chapter menu" button={<Icon name="menu" />}>
      {(close) => <>
        {placed ? item('minus', 'Take out of the book', () => unplace(id), close) : item('plus', 'Add to the end of the book', () => place(id, null), close)}
        {item('bin', 'Delete', () => deleteChapter(id), close)}
      </>}
    </Popover>
  )
}

function OrderMenu({ choose }: { choose: (id: string) => void }) {
  const { overview, order, act } = useApp()
  const [renaming, setRenaming] = useState<string | null>(null)
  const freshName = () => {
    for (let n = overview.orders.length + 1; ; n++) if (!overview.orders.some((o) => o.name === `Order ${n}`)) return `Order ${n}`
  }
  const create = (copy: boolean) => act(async () => {
    const id = await store.createOrder(freshName(), copy ? order.id : null)
    choose(id)
    setRenaming(id)
  })
  const remove = (id: string) => act(async () => {
    await store.deleteOrder(id)
    if (id === order.id) choose(overview.orders.find((o) => o.id !== id)!.id)
  })
  return (
    <Popover className="orders" buttonClass="order" label="Book orders" button={<><span>{order.name}</span><Icon name="down" /></>}>
      {(close) => <>
        {overview.orders.map((o) => renaming === o.id
          ? <NameForm key={o.id} name={o.name} done={() => setRenaming(null)} save={(name) => act(() => store.renameOrder(o.id, name))}
              remove={overview.orders.length > 1 ? { label: 'Delete this order (keeps the chapters)', run: () => remove(o.id) } : undefined} />
          : <div className="option" key={o.id}>
              <button type="button" className="main" onClick={() => { choose(o.id); close() }}><span>{o.name}</span>{o.id === order.id ? <Icon name="check" /> : <small>{o.chapterIds.length}</small>}</button>
              <IconButton icon="pencil" label={`Rename ${o.name}`} onClick={() => setRenaming(o.id)} />
            </div>)}
        <hr />
        <div className="option"><button type="button" className="main" onClick={() => void create(true)}><Icon name="plus" /><span>Copy this order</span></button></div>
        <div className="option"><button type="button" className="main" onClick={() => void create(false)}><Icon name="plus" /><span>New empty order</span></button></div>
      </>}
    </Popover>
  )
}
