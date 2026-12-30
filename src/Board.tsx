// The outline: every chapter as a card, as tall as what is written on it. The book is
// on the left, from top to bottom, and what is not in it on the right.
// The cards are the same rows as in the
// sidebar and the book, so moving one here moves it everywhere.
import { useEffect, useRef, useState } from 'react'
import { store, type Chapter } from './api'
import { Badge } from './Badge'
import { CharacterPicker } from './CharacterPicker'
import { OrderMenu } from './OrderMenu'
import { RowMenu } from './Sidebar'
import { TitleField } from './ChapterEditor'
import { useApp } from './context'
import { dragSource, useDropList } from './drag'
import { Icon, IconButton, words } from './ui'
import { unplaced } from './views'

export function Board({ current, onCurrent, open }: { current: string | null; onCurrent: (id: string) => void; open: (id: string, aside: boolean) => void }) {
  const { overview, order, byId, place, unplace, createChapter } = useApp()
  const loose = unplaced(overview, order).map((c) => c.id)
  const book = useDropList(order.chapterIds, place)
  const shelf = useDropList(loose, unplace)

  // Each column scrolls by itself, so a card can go from the end of one to the start of the other.
  const column = (name: string, ids: string[], list: typeof book, inBook: boolean) => (
    <section className="column" aria-label={name} {...list.zone}>
      <h2>{inBook ? <OrderMenu /> : name}</h2>
      <ul className={`cards ${list.mark(null) && 'drop-last'}`}>
        {ids.map((id, i) => <Card key={id} chapter={byId.get(id)!} n={inBook ? i + 1 : null} mark={list.mark(id)} current={id === current} onCurrent={onCurrent} open={open} />)}
        {!ids.length && <li className="hint">{inBook ? 'Drag chapters here to put them in the book.' : 'Drag a chapter here to take it out of the book. Its text is kept.'}</li>}
        <li className="new-card"><button type="button" onClick={() => createChapter({ placed: inBook })}><Icon name="plus" />New chapter</button></li>
      </ul>
    </section>
  )
  return (
    <div className="board">
      {column(order.name, order.chapterIds, book, true)}
      {column('Not in the book', loose, shelf, false)}
    </div>
  )
}

function Card({ chapter, n, mark, current, onCurrent, open }: { chapter: Chapter; n: number | null; mark: string; current: boolean; onCurrent: (id: string) => void; open: (id: string, aside: boolean) => void }) {
  const { overview, act, places } = useApp()
  const { label } = places.get(chapter.id)!
  const synopsis = useRef<HTMLTextAreaElement>(null)
  const [typing, setTyping] = useState(false) // a card you are typing in must not start a drag when you select text
  const [text, setText] = useState(chapter.synopsis)
  useEffect(() => { if (!typing) setText(chapter.synopsis) }, [chapter.synopsis, typing])
  const colour = overview.characters.find((c) => c.id === chapter.characterId)?.colour
  return (
    <li data-row={chapter.id} data-card={chapter.id} className={`card ${n === null ? 'loose' : ''} ${mark}`} aria-current={current} style={{ '--accent': colour } as any}
      {...dragSource(chapter.id)} draggable={!typing} onFocus={(e) => { setTyping(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement); onCurrent(chapter.id) }} onBlur={() => setTyping(false)}>
      <header>
        {n !== null && <span className="n">{n}</span>}
        <Badge id={chapter.characterId} />
        <CharacterPicker value={chapter.characterId} onChange={(characterId) => void act(() => store.updateChapter(chapter.id, { characterId }))} />
        <TitleField chapter={chapter} onEnter={() => synopsis.current?.focus()} />
        <span className="icon-button grip" title="Drag to move" aria-hidden="true"><Icon name="grip" /></span>
        <small>{words(chapter.words)}</small>
        <IconButton icon="open" label={`Open ${label} (Ctrl+click: to the side)`} onClick={(e) => open(chapter.id, !!e?.ctrlKey)} />
        <RowMenu id={chapter.id} placed={n !== null} />
      </header>
      <textarea ref={synopsis} className="synopsis" rows={1} value={text} placeholder="What happens here?" aria-label={`Summary of ${label}`}
        onChange={(e) => { setText(e.target.value); const synopsis = e.target.value; void act(() => store.updateChapter(chapter.id, { synopsis })) }} />
    </li>
  )
}
