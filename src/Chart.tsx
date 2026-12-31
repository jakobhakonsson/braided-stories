// The chart in the Characters tab: a column per character, a dot per chapter, and lines
// drawn by hand between chapters that belong together. A line is stored as two chapter
// ids, not as two places in the chart, so it follows its chapters wherever they move.
import { useEffect, useRef, useState } from 'react'
import { store, type Chapter, type Link } from './api'
import { useApp } from './context'
import { OrderMenu } from './OrderMenu'
import { Icon } from './ui'
import { chaptersIn } from './views'

const COLUMN = 172,
  OPEN = 420,
  DOT = 28 // pixels; DOT matches .dot in styles.css
type Point = { x: number; y: number }
/** `row` counts within the character. */
type Spot = Point & { chapter: Chapter; column: number; row: number; name: string }

/** The curve between two dots, and its middle, where the note goes. */
function curve(a: Point, b: Point) {
  if (a.x > b.x) [a, b] = [b, a]
  const across = b.x - a.x
  if (!across)
    return {
      d: `M${a.x},${a.y} C${a.x + 64},${a.y} ${b.x + 64},${b.y} ${b.x},${b.y}`,
      middle: { x: a.x + 48, y: (a.y + b.y) / 2 },
    }
  const sag = a.y === b.y && across > 1.8 * COLUMN ? 36 : 0 // pass below the dots in between
  return {
    d: `M${a.x},${a.y} C${a.x + across / 2},${a.y + sag} ${b.x - across / 2},${b.y + sag} ${b.x},${b.y}`,
    middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag * 0.75 },
  }
}

/** `path` as a style moves smoothly to a new shape; as an attribute it would jump. */
const path = (d: string) => ({ d, style: { d: `path("${d}")` } as any })

export function Chart({
  heading,
  openId,
  add,
  openChapter,
}: {
  heading: (id: string) => React.ReactNode
  /** The character whose heading is open, so wider. */ openId: string | null
  /** The button for one more character. It stands beside the last one. */
  add: React.ReactNode
  openChapter: (id: string, aside: boolean) => void
}) {
  const { overview, order, places, act, toast, createChapter, chartBy, setChartBy } = useApp()
  const box = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<{ from: string; to: Point; over: string | null } | null>(null)
  const [dot, setDot] = useState<string | null>(null) // pointed at
  const [line, setLine] = useState<string | null>(null) // pointed at
  const [editing, setEditing] = useState<string | null>(null)

  const loose = chaptersIn({ kind: 'book' }, overview, order)
    .concat(overview.chapters.filter((c) => !order.chapterIds.includes(c.id)))
    .filter((c) => !c.characterId)
  const columns = [
    ...overview.characters.map((c) => ({
      id: c.id as string | null,
      name: c.name,
      colour: c.colour,
      chapters: chaptersIn({ kind: 'character', id: c.id }, overview, order),
    })),
    ...(loose.length && overview.characters.length
      ? [{ id: null, name: 'No character', colour: 'var(--soft)', chapters: loose }]
      : []),
  ]
  // By character, each column counts its own chapters. By book, a row is a place in the book, so
  // you see who is away for long; what is not in the book has an area of its own below that.
  const byBook = chartBy === 'book'
  const ROW = byBook ? 48 : 68,
    SIDE = byBook ? 56 : 0 // room for the numbers, and the same on the right to stay centred
  const inBook = new Map(order.chapterIds.map((id, i) => [id, i]))
  const LOOSE = inBook.size * ROW + 60 // where that area starts
  const widths = columns.map((c) =>
    c.id && c.id === openId ? Math.max(280, Math.min(OPEN, (box.current?.clientWidth ?? OPEN) - 24)) : COLUMN,
  )
  // The button for one more character stands right after the last one. Chapters without a character come after it.
  const sum = (all: number[]) => all.reduce((a, b) => a + b, 0)
  const people = overview.characters.length
  const addAt = SIDE + sum(widths.slice(0, people))
  const gap = columns.length > people ? COLUMN : 0
  const x = (column: number) => SIDE + sum(widths.slice(0, column)) + (column >= people ? gap : 0) + widths[column] / 2
  const spots = new Map<string, Spot>()
  const ends = columns.map((c, column) => {
    // where the next chapter of this column would go
    let below = 0
    c.chapters.forEach((chapter, row) => {
      const at = inBook.get(chapter.id)
      const y = !byBook ? (row + 0.5) * ROW : at !== undefined ? (at + 0.5) * ROW : LOOSE + (below++ + 0.5) * ROW
      spots.set(chapter.id, { chapter, column, row, name: c.name, x: x(column), y })
    })
    return byBook ? LOOSE + (below + 0.5) * ROW : (c.chapters.length + 0.5) * ROW
  })
  const spines = columns.flatMap((c, column) => {
    const ys = c.chapters.filter((chapter) => !byBook || inBook.has(chapter.id)).map((chapter) => spots.get(chapter.id)!.y)
    return ys.length > 1 ? [{ key: c.id ?? '', colour: c.colour, x: x(column), from: ys[0], to: ys[ys.length - 1] }] : []
  })
  const width = 2 * SIDE + sum(widths) + gap
  const height = Math.max(0, ...ends) + ROW / 2
  const links = overview.links.flatMap((link) => {
    const a = spots.get(link.a),
      b = spots.get(link.b)
    return a && b ? [{ link, a, b, ...curve(a, b) }] : []
  })

  const connect = (from: string, to: string) => {
    const a = spots.get(from),
      b = spots.get(to)
    if (!a || !b || from === to) return
    if (a.column === b.column) return toast('Lines go between chapters of different characters')
    void act(async () => setEditing(await store.createLink(from, to)))
  }

  /** A click opens the chapter. A drag draws a line. */
  const press = (e: React.PointerEvent, from: string) => {
    if (e.button !== 0) return
    e.preventDefault()
    const start = { x: e.clientX, y: e.clientY }
    let at = start,
      drawing = false
    const under = () => document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-dot]')?.dataset.dot ?? null
    const draw = () => {
      const r = body.current!.getBoundingClientRect()
      setDraft({ from, to: { x: at.x - r.left, y: at.y - r.top }, over: under() })
    }
    const move = (ev: PointerEvent) => {
      at = { x: ev.clientX, y: ev.clientY }
      if (!drawing && Math.hypot(at.x - start.x, at.y - start.y) > 5) {
        drawing = true
        setDot(null)
        setEditing(null)
      }
      if (drawing) draw()
    }
    // Near an edge, scroll, so a line can reach a dot that is out of sight.
    const timer = setInterval(() => {
      if (!drawing || !box.current) return
      const r = box.current.getBoundingClientRect(),
        edge = 40
      const x = at.x < r.left + edge ? -12 : at.x > r.right - edge ? 12 : 0
      const y =
        at.y < body.current!.previousElementSibling!.getBoundingClientRect().bottom ? -12 : at.y > r.bottom - edge ? 12 : 0
      if (x || y) {
        box.current.scrollBy(x, y)
        draw()
      }
    }, 16)
    const stop = () => {
      clearInterval(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', key, true)
      setDraft(null)
    }
    const up = (ev: PointerEvent) => {
      at = { x: ev.clientX, y: ev.clientY }
      const to = under()
      stop()
      if (!drawing) openChapter(from, ev.ctrlKey)
      else if (to) connect(from, to)
    }
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation()
        stop()
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', key, true)
  }

  const shownLine = links.find((l) => l.link.id === line && l.link.id !== editing)
  const edited = links.find((l) => l.link.id === editing)
  const shownDot = dot && !draft ? spots.get(dot) : undefined
  const near = new Set(links.filter((l) => l.link.id === (line ?? editing)).flatMap((l) => [l.a.chapter.id, l.b.chapter.id]))
  const from = draft && spots.get(draft.from)
  const target = draft?.over ? spots.get(draft.over) : undefined

  return (
    <>
      <div className="chart-bar">
        <div className="switch" role="group" aria-label="Rows">
          <button
            type="button"
            aria-pressed={!byBook}
            title="Each character’s own chapters, from the first to the last"
            onClick={() => setChartBy('character')}
          >
            By character
          </button>
          <button
            type="button"
            aria-pressed={byBook}
            title="A row for every place in the book"
            onClick={() => setChartBy('book')}
          >
            By book order
          </button>
        </div>
        <OrderMenu />
      </div>
      <div className={`chart ${draft ? 'drawing' : ''} ${gap ? 'whole' : ''}`} ref={box}>
        {!columns.length ? (
          <div className="add-first">{add}</div>
        ) : (
          <div className="canvas" style={{ width }}>
            <div className="heads" style={{ paddingLeft: SIDE }}>
              {columns.map((c, i) => (
                <div
                  key={c.id ?? ''}
                  className={`head ${c.id && c.id === openId ? 'open' : ''}`}
                  style={{ width: widths[i], marginLeft: c.id ? 0 : gap, '--accent': c.colour } as any}
                >
                  {c.id ? (
                    heading(c.id)
                  ) : (
                    <span className="person">
                      <b>{c.name}</b>
                    </span>
                  )}
                </div>
              ))}
              <div className="add-next" style={{ left: addAt, width: COLUMN }}>
                {add}
              </div>
            </div>
            <div className="body" ref={body} style={{ height }}>
              <svg width={width} height={height}>
                {byBook &&
                  order.chapterIds.map((id, i) => (
                    <path
                      key={id}
                      className="rule"
                      {...path(`M${SIDE},${(i + 0.5) * ROW} L${width - SIDE},${(i + 0.5) * ROW}`)}
                    />
                  ))}
                {spines.map((s) => (
                  <path key={s.key} className="spine" stroke={s.colour} {...path(`M${s.x},${s.from} L${s.x},${s.to}`)} />
                ))}
                {links.map(({ link, a, b, d }) => (
                  <g
                    key={link.id}
                    data-link={link.id}
                    tabIndex={0}
                    role="button"
                    className={`link ${[line, editing].includes(link.id) || dot === link.a || dot === link.b ? 'lit' : ''}`}
                    aria-label={`${places.get(link.a)!.label} is connected to ${places.get(link.b)!.label}. ${link.note}`}
                    onPointerEnter={() => setLine(link.id)}
                    onPointerLeave={() => setLine(null)}
                    onFocus={() => setLine(link.id)}
                    onBlur={() => setLine(null)}
                    onClick={() => setEditing(link.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setEditing(link.id)
                      }
                    }}
                  >
                    <path className="wide" {...path(d)} />
                    <path {...path(d)} />
                  </g>
                ))}
                {draft && from && <path className="draft" d={curve(from, target ?? draft.to).d} />}
              </svg>
              {byBook &&
                order.chapterIds.map((id, i) => (
                  <span key={id} className="place" style={{ top: i * ROW, lineHeight: `${ROW}px` }}>
                    {i + 1}
                  </span>
                ))}
              {byBook && (
                <h3 className="loose-title" style={{ top: LOOSE - 36, width }}>
                  Not in the book
                </h3>
              )}
              {columns.map((c) =>
                c.chapters.map((chapter, row) => (
                  <button
                    key={chapter.id}
                    type="button"
                    data-dot={chapter.id}
                    className={`dot ${order.chapterIds.includes(chapter.id) ? '' : 'hollow'} ${near.has(chapter.id) || draft?.from === chapter.id || draft?.over === chapter.id ? 'lit' : ''}`}
                    style={
                      {
                        '--accent': c.colour,
                        left: spots.get(chapter.id)!.x - DOT / 2,
                        top: spots.get(chapter.id)!.y - DOT / 2,
                      } as any
                    }
                    aria-label={`${c.name}, chapter ${row + 1}. ${places.get(chapter.id)!.note}`}
                    onPointerDown={(e) => press(e, chapter.id)}
                    onClick={(e) => {
                      if (e.detail === 0) openChapter(chapter.id, e.ctrlKey) /* from the keyboard */
                    }}
                    onPointerEnter={() => setDot(chapter.id)}
                    onPointerLeave={() => setDot(null)}
                    onFocus={() => setDot(chapter.id)}
                    onBlur={() => setDot(null)}
                  >
                    {row + 1}
                  </button>
                )),
              )}
              {columns.map(
                (c, i) =>
                  c.id && (
                    <button
                      key={c.id}
                      type="button"
                      className="icon-button more"
                      title={`New chapter for ${c.name}`}
                      aria-label={`New chapter for ${c.name}`}
                      style={{ left: x(i) - 14, top: ends[i] - 14 }}
                      onClick={() => createChapter({ characterId: c.id, placed: false })}
                    >
                      <Icon name="plus" />
                    </button>
                  ),
              )}
              {shownDot && (
                <div className="tip" style={{ left: shownDot.x + DOT / 2 + 8, top: shownDot.y }}>
                  <b>{places.get(shownDot.chapter.id)!.label}</b>
                  {places.get(shownDot.chapter.id)!.note && <span>{places.get(shownDot.chapter.id)!.note}</span>}
                  <small>
                    {order.chapterIds.includes(shownDot.chapter.id)
                      ? `Chapter ${order.chapterIds.indexOf(shownDot.chapter.id) + 1} in the book`
                      : 'Not in the book'}
                  </small>
                </div>
              )}
              {shownLine && !draft && (
                <div className="tip note" style={{ left: shownLine.middle.x, top: shownLine.middle.y }}>
                  {shownLine.link.note || <em>No note yet. Click to write one.</em>}
                </div>
              )}
              {edited && (
                <NoteEditor
                  key={edited.link.id}
                  link={edited.link}
                  title={`${edited.a.name} ${edited.a.row + 1} and ${edited.b.name} ${edited.b.row + 1}`}
                  left={Math.max(8, Math.min(edited.middle.x - 130, width - 268))}
                  top={edited.middle.y + 14}
                  close={() => setEditing(null)}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

function NoteEditor({
  link,
  title,
  left,
  top,
  close,
}: {
  link: Link
  title: string
  left: number
  top: number
  close: () => void
}) {
  const { act, keep, toast } = useApp()
  const [note, setNote] = useState(link.note)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current!.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    box.current!.querySelector('textarea')!.focus()
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close()
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [])
  const remove = () => {
    close()
    void act(async () => {
      await store.deleteLink(link.id)
      toast(
        'Line removed',
        () =>
          void act(async () => {
            await store.createLink(link.a, link.b, note)
            toast('The line is back')
          }),
      )
    })
  }
  return (
    <div className="note-editor" ref={box} role="dialog" aria-label={`Note on the line between ${title}`} style={{ left, top }}>
      <small>{title}</small>
      <textarea
        value={note}
        rows={2}
        placeholder="What connects them?"
        aria-label="Note"
        onChange={(e) => {
          setNote(e.target.value)
          const next = e.target.value
          keep(
            `note ${link.id}`,
            () => store.setLinkNote(link.id, next),
            (o) => ({ ...o, links: o.links.map((l) => (l.id === link.id ? { ...l, note: next } : l)) }),
          )
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
            e.preventDefault()
            e.stopPropagation()
            close()
          }
        }}
      />
      <div>
        <button type="button" className="remove" onClick={remove}>
          <Icon name="bin" />
          Delete line
        </button>
        <button type="button" className="primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  )
}
