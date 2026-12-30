// The chart in the Characters tab: a column per character, a dot per chapter, and lines
// drawn by hand between chapters that belong together. A line is stored as two chapter
// ids, not as two places in the chart, so it follows its chapters wherever they move.
import { useEffect, useRef, useState } from 'react'
import { store, type Chapter, type Link } from './api'
import { useApp } from './context'
import { Icon } from './ui'
import { chaptersIn } from './views'

const COLUMN = 150, ROW = 60, HEAD = 122, DOT = 24 // pixels; DOT matches .dot in styles.css
type Point = { x: number; y: number }
type Spot = Point & { chapter: Chapter; column: number; row: number; name: string }

/** The curve between two dots, and its middle, where the note goes. */
function curve(a: Point, b: Point) {
  if (a.x > b.x) [a, b] = [b, a]
  const across = b.x - a.x
  if (!across) return { d: `M${a.x},${a.y} C${a.x + 64},${a.y} ${b.x + 64},${b.y} ${b.x},${b.y}`, middle: { x: a.x + 48, y: (a.y + b.y) / 2 } }
  const sag = a.y === b.y && across > COLUMN ? 34 : 0 // pass below the dots in between
  return {
    d: `M${a.x},${a.y} C${a.x + across / 2},${a.y + sag} ${b.x - across / 2},${b.y + sag} ${b.x},${b.y}`,
    middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag * 0.75 },
  }
}

export function Chart({ heading, tail, openChapter }: { heading: (id: string) => React.ReactNode; tail: React.ReactNode; openChapter: (id: string, aside: boolean) => void }) {
  const { overview, order, places, act, toast, createChapter } = useApp()
  const box = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<{ from: string; to: Point; over: string | null } | null>(null)
  const [dot, setDot] = useState<string | null>(null) // pointed at
  const [line, setLine] = useState<string | null>(null) // pointed at
  const [editing, setEditing] = useState<string | null>(null)

  const loose = chaptersIn({ kind: 'book' }, overview, order).concat(overview.chapters.filter((c) => !order.chapterIds.includes(c.id))).filter((c) => !c.characterId)
  const columns = [
    ...overview.characters.map((c) => ({ id: c.id as string | null, name: c.name, colour: c.colour, chapters: chaptersIn({ kind: 'character', id: c.id }, overview, order) })),
    ...(loose.length ? [{ id: null, name: 'No character', colour: 'var(--soft)', chapters: loose }] : []),
  ]
  const spots = new Map<string, Spot>()
  columns.forEach((c, column) => c.chapters.forEach((chapter, row) => spots.set(chapter.id, { chapter, column, row, name: c.name, x: (column + 0.5) * COLUMN, y: HEAD + (row + 0.5) * ROW })))
  const width = columns.length * COLUMN
  const height = HEAD + (Math.max(0, ...columns.map((c) => c.chapters.length)) + 1) * ROW
  const links = overview.links.flatMap((link) => { const a = spots.get(link.a), b = spots.get(link.b); return a && b ? [{ link, a, b, ...curve(a, b) }] : [] })

  const connect = (from: string, to: string) => {
    const a = spots.get(from), b = spots.get(to)
    if (!a || !b || from === to) return
    if (a.column === b.column) return toast('Lines go between chapters of different characters')
    void act(async () => setEditing(await store.createLink(from, to)))
  }

  /** A click opens the chapter. A drag draws a line. */
  const press = (e: React.PointerEvent, from: string) => {
    if (e.button !== 0) return
    e.preventDefault()
    const start = { x: e.clientX, y: e.clientY }
    let at = start, drawing = false
    const under = () => document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-dot]')?.dataset.dot ?? null
    const draw = () => {
      const r = box.current!.getBoundingClientRect()
      setDraft({ from, to: { x: at.x - r.left + box.current!.scrollLeft, y: at.y - r.top + box.current!.scrollTop }, over: under() })
    }
    const move = (ev: PointerEvent) => {
      at = { x: ev.clientX, y: ev.clientY }
      if (!drawing && Math.hypot(at.x - start.x, at.y - start.y) > 5) { drawing = true; setDot(null); setEditing(null) }
      if (drawing) draw()
    }
    // Near an edge, scroll, so a line can reach a dot that is out of sight.
    const timer = setInterval(() => {
      if (!drawing || !box.current) return
      const r = box.current.getBoundingClientRect(), edge = 40
      const x = at.x < r.left + edge ? -12 : at.x > r.right - edge ? 12 : 0
      const y = at.y < r.top + HEAD ? -12 : at.y > r.bottom - edge ? 12 : 0
      if (x || y) { box.current.scrollBy(x, y); draw() }
    }, 16)
    const stop = () => { clearInterval(timer); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', stop); window.removeEventListener('keydown', key, true); setDraft(null) }
    const up = (ev: PointerEvent) => { at = { x: ev.clientX, y: ev.clientY }; const to = under(); stop(); if (!drawing) openChapter(from, ev.ctrlKey); else if (to) connect(from, to) }
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); stop() } }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', stop); window.addEventListener('keydown', key, true)
  }

  const shownLine = links.find((l) => l.link.id === line && l.link.id !== editing)
  const edited = links.find((l) => l.link.id === editing)
  const shownDot = dot && !draft ? spots.get(dot) : undefined
  const near = new Set(links.filter((l) => l.link.id === (line ?? editing)).flatMap((l) => [l.a.chapter.id, l.b.chapter.id]))
  const from = draft && spots.get(draft.from)
  const target = draft?.over ? spots.get(draft.over) : undefined

  return (
    <div className={`chart ${draft ? 'drawing' : ''}`} ref={box}>
      <div className="canvas" style={{ minWidth: width + 220, height }}>
        <div className="heads">
          {columns.map((c) => <div key={c.id ?? ''} className="head" style={{ width: COLUMN }}>{c.id ? heading(c.id) : <span className="person"><b>{c.name}</b></span>}</div>)}
          <div className="tail">{tail}</div>
        </div>
        <svg width={width} height={height}>
          {columns.map((c, i) => c.chapters.length > 1 && <line key={c.id ?? ''} className="spine" style={{ stroke: c.colour }} x1={(i + 0.5) * COLUMN} x2={(i + 0.5) * COLUMN} y1={HEAD + ROW / 2} y2={HEAD + (c.chapters.length - 0.5) * ROW} />)}
          {links.map(({ link, a, b, d }) => (
            <g key={link.id} data-link={link.id} tabIndex={0} role="button" className={`link ${[line, editing].includes(link.id) || dot === link.a || dot === link.b ? 'lit' : ''}`}
              aria-label={`${places.get(link.a)!.label} is connected to ${places.get(link.b)!.label}. ${link.note}`}
              onPointerEnter={() => setLine(link.id)} onPointerLeave={() => setLine(null)} onFocus={() => setLine(link.id)} onBlur={() => setLine(null)}
              onClick={() => setEditing(link.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditing(link.id) } }}>
              <path className="wide" d={d} /><path d={d} />
            </g>
          ))}
          {draft && from && <path className="draft" d={curve(from, target ?? draft.to).d} />}
        </svg>
        {columns.map((c, i) => c.chapters.map((chapter, row) => (
          <button key={chapter.id} type="button" data-dot={chapter.id}
            className={`dot ${order.chapterIds.includes(chapter.id) ? '' : 'hollow'} ${near.has(chapter.id) || draft?.from === chapter.id || draft?.over === chapter.id ? 'lit' : ''}`}
            style={{ '--accent': c.colour, left: (i + 0.5) * COLUMN - DOT / 2, top: HEAD + (row + 0.5) * ROW - DOT / 2 } as any}
            aria-label={`${c.name}, chapter ${row + 1}. ${places.get(chapter.id)!.note}`}
            onPointerDown={(e) => press(e, chapter.id)} onClick={(e) => { if (e.detail === 0) openChapter(chapter.id, e.ctrlKey) /* from the keyboard */ }}
            onPointerEnter={() => setDot(chapter.id)} onPointerLeave={() => setDot(null)} onFocus={() => setDot(chapter.id)} onBlur={() => setDot(null)}>{row + 1}</button>
        )))}
        {columns.map((c, i) => c.id && (
          <button key={c.id} type="button" className="icon-button more" title={`New chapter for ${c.name}`} aria-label={`New chapter for ${c.name}`} style={{ left: (i + 0.5) * COLUMN - 14, top: HEAD + (c.chapters.length + 0.5) * ROW - 14 }}
            onClick={() => createChapter({ characterId: c.id, placed: false })}><Icon name="plus" /></button>
        ))}
        {shownDot && <div className="tip" style={{ left: shownDot.x + DOT / 2 + 8, top: shownDot.y }}><b>{places.get(shownDot.chapter.id)!.label}</b>{places.get(shownDot.chapter.id)!.note && <span>{places.get(shownDot.chapter.id)!.note}</span>}
          <small>{order.chapterIds.includes(shownDot.chapter.id) ? `Chapter ${order.chapterIds.indexOf(shownDot.chapter.id) + 1} in the book` : 'Not in the book'}</small></div>}
        {shownLine && !draft && <div className="tip note" style={{ left: shownLine.middle.x, top: shownLine.middle.y }}>{shownLine.link.note || <em>No note yet. Click to write one.</em>}</div>}
        {edited && <NoteEditor key={edited.link.id} link={edited.link} title={`${edited.a.name} ${edited.a.row + 1} and ${edited.b.name} ${edited.b.row + 1}`}
          left={Math.max(8, Math.min(edited.middle.x - 130, width + 220 - 268))} top={edited.middle.y + 14} close={() => setEditing(null)} />}
      </div>
    </div>
  )
}

function NoteEditor({ link, title, left, top, close }: { link: Link; title: string; left: number; top: number; close: () => void }) {
  const { act, toast } = useApp()
  const [note, setNote] = useState(link.note)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current!.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    box.current!.querySelector('textarea')!.focus()
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close() }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [])
  const remove = () => {
    close()
    void act(async () => {
      await store.deleteLink(link.id)
      toast('Line removed', () => void act(async () => { await store.createLink(link.a, link.b, note); toast('The line is back') }))
    })
  }
  return (
    <div className="note-editor" ref={box} role="dialog" aria-label={`Note on the line between ${title}`} style={{ left, top }}>
      <small>{title}</small>
      <textarea value={note} rows={2} placeholder="What connects them?" aria-label="Note"
        onChange={(e) => { setNote(e.target.value); const next = e.target.value; void act(() => store.setLinkNote(link.id, next)) }}
        onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); e.stopPropagation(); close() } }} />
      <div><button type="button" className="remove" onClick={remove}><Icon name="bin" />Delete line</button><button type="button" className="primary" onClick={close}>Done</button></div>
    </div>
  )
}
